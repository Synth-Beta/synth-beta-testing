/**
 * Synth Rewind 2026 — session + admin operations (served via api/share.ts rewrite
 * to stay under Vercel Hobby's 12-function cap).
 */
import { createHash } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  SYNTH_REWIND_SUBJECT,
  SYNTH_REWIND_PREHEADER,
  buildSynthRewind2026Html,
  synthRewind2026ContentHash,
} from './synthRewind.js';
import { sendBrevoNewsletter } from './brevoNewsletter.js';
import {
  YEAR,
  SNAPSHOT_CUTOFF_YMD,
  sanitizeCommunityForClient,
  type Community,
} from '../../src/features/synth-rewind/rewindData.js';
import { buildRewind, type Input, type Slide } from '../../src/features/synth-rewind/engine/rewind.js';
import { communityRewind, quizResult } from '../../src/features/synth-rewind/engine/community.js';
import { loadRewindInputServer } from './loadRewindInputServer.js';
import { computeRewind2026Community, REWIND_SNAPSHOT_CUTOFF_UTC } from './rewindCommunity.js';

export const REWIND_ENGINE_VERSION = 'v1';
export const REWIND_PUBLIC_PATH = '/rewind/2026';
export const REWIND_PUBLIC_URL = `https://join.getsynth.app${REWIND_PUBLIC_PATH}`;

const ANNOUNCEMENT_TITLE = 'Your 2026 Synth Rewind is here!';
const ANNOUNCEMENT_BODY =
  'Relive your year in live music, discover your concert personality, and see where the music took you. Check out your Rewind: https://join.getsynth.app/rewind/2026';

type Db = SupabaseClient;

const serviceDb = () => {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) throw new Error('Rewind is not configured.');
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

const bearer = (req: VercelRequest) => {
  const header = String(req.headers.authorization ?? '');
  return header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
};

const bodyOf = (req: VercelRequest): Record<string, unknown> => {
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      return {};
    }
  }
  return (req.body ?? {}) as Record<string, unknown>;
};

async function requireUser(db: Db, token: string) {
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

async function requireAdmin(db: Db, token: string) {
  const user = await requireUser(db, token);
  if (!user) return null;
  const { data: profile } = await db.from('users').select('account_type, email, username').eq('user_id', user.id).maybeSingle();
  if (profile?.account_type !== 'admin') return null;
  return { user, profile };
}

async function loadSettings(db: Db) {
  const { data } = await db.from('synth_rewind_settings').select('*').eq('year', YEAR).maybeSingle();
  return {
    year: YEAR,
    enabled: Boolean(data?.enabled),
    emergency_disabled: Boolean(data?.emergency_disabled),
    public_distribution_approved: Boolean(data?.public_distribution_approved),
    cutoff_at: String(data?.cutoff_at ?? SNAPSHOT_CUTOFF_YMD).slice(0, 10),
    engine_version: String(data?.engine_version ?? REWIND_ENGINE_VERSION),
  };
}

async function hasEarlyAccess(db: Db, userId: string) {
  const { data } = await db
    .from('synth_rewind_early_access')
    .select('user_id')
    .eq('user_id', userId)
    .eq('year', YEAR)
    .maybeSingle();
  return Boolean(data?.user_id);
}

async function canAccessRewind(db: Db, userId: string, isAdmin: boolean) {
  const settings = await loadSettings(db);
  if (settings.emergency_disabled) {
    return { ok: false as const, reason: 'emergency_disabled' as const, settings };
  }
  if (settings.enabled || isAdmin || (await hasEarlyAccess(db, userId))) {
    return { ok: true as const, settings };
  }
  return { ok: false as const, reason: 'not_released' as const, settings };
}

async function loadCommunity(db: Db): Promise<{ artists: { id: string; name: string; image?: string }[]; genres: string[] }> {
  const { data } = await db
    .from('synth_rewind_community_snapshots')
    .select('snapshot')
    .eq('year', YEAR)
    .maybeSingle();
  const community = sanitizeCommunityForClient((data?.snapshot as Community) ?? { artists: [], genres: [] });
  return {
    artists: community.artists.map((a) => ({ id: a.id, name: a.label, image: a.imageUrl })),
    genres: community.genres.map((g) => g.label),
  };
}

function fingerprintInput(input: Input) {
  const payload = {
    shows: input.shows.map((s) => ({
      id: s.id,
      date: s.date,
      artists: s.artists.map((a) => a.id),
      venue: s.venue?.id,
      city: s.city,
      genres: s.genres,
      rating: s.rating,
    })),
    friendsMade: input.friendsMade ?? 0,
    stamps: (input.stamps ?? []).map((s) => s.id),
    bucket: (input.bucketList ?? []).map((s) => s.id),
    followed: (input.followedArtists ?? []).map((s) => s.id),
    streaming: (input.topStreamingArtists ?? []).map((s) => s.id),
    cutoff: input.cutoff,
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
}

async function generateDeck(db: Db, userId: string, cutoff: string, quizAnswers: number[] = []) {
  const input = await loadRewindInputServer(db as any, userId, cutoff);
  const personal = buildRewind(input);
  if (personal) {
    const personality = personal.find((s) => s.id === 'personality')?.headline ?? null;
    return {
      mode: 'personal' as const,
      slides: personal,
      input,
      fingerprint: fingerprintInput(input),
      personality_label: personality,
      quiz_answers: null as number[] | null,
    };
  }
  const community = await loadCommunity(db);
  const slides = communityRewind(YEAR, community.artists, community.genres, quizAnswers);
  return {
    mode: 'community' as const,
    slides,
    input,
    fingerprint: fingerprintInput(input),
    personality_label: quizResult(quizAnswers),
    quiz_answers: quizAnswers,
  };
}

async function upsertUserRow(
  db: Db,
  userId: string,
  patch: Record<string, unknown>,
) {
  const { error } = await db.from('user_synth_rewind').upsert(
    {
      user_id: userId,
      year: YEAR,
      updated_at: new Date().toISOString(),
      ...patch,
    },
    { onConflict: 'user_id,year' },
  );
  if (error) throw error;
}

async function getUserRow(db: Db, userId: string) {
  const { data, error } = await db
    .from('user_synth_rewind')
    .select('*')
    .eq('user_id', userId)
    .eq('year', YEAR)
    .maybeSingle();
  if (error) throw error;
  return data;
}

const allowCors = (req: VercelRequest, res: VercelResponse) => {
  const origin = String(req.headers.origin ?? '');
  if (
    origin === 'https://getsynth.app'
    || origin === 'https://join.getsynth.app'
    || origin.startsWith('http://localhost:')
    || origin.startsWith('http://127.0.0.1:')
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  }
};

/** User session: open / complete / quiz / status */
export async function handleRewindSession(req: VercelRequest, res: VercelResponse) {
  allowCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const db = serviceDb();
    const token = bearer(req);
    if (!token) return res.status(401).json({ ok: false, error: 'Sign in to open Synth Rewind.' });
    const user = await requireUser(db, token);
    if (!user) return res.status(401).json({ ok: false, error: 'Sign in to open Synth Rewind.' });

    const { data: profile } = await db
      .from('users')
      .select('account_type, onboarding_completed, onboarding_skipped, name, username, email')
      .eq('user_id', user.id)
      .maybeSingle();
    const isAdmin = profile?.account_type === 'admin';
    const access = await canAccessRewind(db, user.id, isAdmin);
    const onboardingComplete = Boolean(profile?.onboarding_completed || profile?.onboarding_skipped);

    const body = bodyOf(req);
    const action = String(body.action ?? req.query.action ?? 'open').trim();

    if (action === 'status') {
      return res.status(200).json({
        ok: true,
        access: access.ok,
        reason: access.ok ? null : access.reason,
        settings: {
          enabled: access.settings.enabled,
          emergency_disabled: access.settings.emergency_disabled,
        },
        path: REWIND_PUBLIC_PATH,
        onboardingComplete,
      });
    }

    if (!access.ok) {
      return res.status(403).json({
        ok: false,
        error: access.reason === 'emergency_disabled'
          ? 'Synth Rewind is temporarily unavailable.'
          : 'Synth Rewind is not available yet.',
        reason: access.reason,
      });
    }

    if (action === 'complete') {
      const existing = await getUserRow(db, user.id);
      await upsertUserRow(db, user.id, {
        completed_at: existing?.completed_at ?? new Date().toISOString(),
      });
      return res.status(200).json({ ok: true });
    }

    if (action === 'quiz') {
      const answers = Array.isArray(body.answers)
        ? (body.answers as unknown[]).map((n) => Number(n))
        : [];
      const existing = await getUserRow(db, user.id);
      if (existing?.mode === 'personal' && Array.isArray(existing.slides_snapshot)) {
        return res.status(200).json({
          ok: true,
          mode: 'personal',
          slides: existing.slides_snapshot as Slide[],
          quizAnswers: existing.quiz_answers ?? [],
        });
      }
      const community = await loadCommunity(db);
      const slides = communityRewind(
        YEAR,
        community.artists,
        community.genres,
        answers,
      );
      const result = quizResult(answers);
      await upsertUserRow(db, user.id, {
        mode: 'community',
        slides_snapshot: slides,
        quiz_answers: answers,
        personality_label: result,
        personality: null,
        generation_status: 'ready',
        generation_error: null,
        engine_version: REWIND_ENGINE_VERSION,
      });
      return res.status(200).json({ ok: true, mode: 'community', slides, quizAnswers: answers, personality: result });
    }

    // default: open
    const existing = await getUserRow(db, user.id);
    const now = new Date().toISOString();
    if (
      existing?.generation_status === 'ready'
      && Array.isArray(existing.slides_snapshot)
      && existing.slides_snapshot.length === 10
      && existing.engine_version === REWIND_ENGINE_VERSION
    ) {
      await upsertUserRow(db, user.id, {
        first_opened_at: existing.first_opened_at ?? now,
      });
      return res.status(200).json({
        ok: true,
        mode: existing.mode,
        slides: existing.slides_snapshot,
        quizAnswers: existing.quiz_answers ?? [],
        personality: existing.personality_label,
        cutoff: access.settings.cutoff_at,
        onboardingComplete,
        fromSnapshot: true,
      });
    }

    try {
      const quizAnswers = Array.isArray(existing?.quiz_answers)
        ? (existing!.quiz_answers as number[])
        : [];
      const generated = await generateDeck(db, user.id, access.settings.cutoff_at, quizAnswers);
      await upsertUserRow(db, user.id, {
        mode: generated.mode,
        slides_snapshot: generated.slides,
        input_fingerprint: generated.fingerprint,
        generation_status: 'ready',
        generation_error: null,
        personality_label: generated.personality_label,
        quiz_answers: generated.quiz_answers,
        first_opened_at: existing?.first_opened_at ?? now,
        engine_version: REWIND_ENGINE_VERSION,
      });
      return res.status(200).json({
        ok: true,
        mode: generated.mode,
        slides: generated.slides,
        quizAnswers: generated.quiz_answers ?? [],
        personality: generated.personality_label,
        cutoff: access.settings.cutoff_at,
        onboardingComplete,
        fromSnapshot: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Generation failed';
      await upsertUserRow(db, user.id, {
        generation_status: 'error',
        generation_error: message.slice(0, 500),
      });
      return res.status(500).json({ ok: false, error: message });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Rewind failed';
    return res.status(500).json({ ok: false, error: message });
  }
}

/** Admin-only Rewind operations */
export async function handleRewindAdmin(req: VercelRequest, res: VercelResponse) {
  allowCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
    const db = serviceDb();
    const token = bearer(req);
    if (!token) return res.status(401).json({ ok: false, error: 'Sign in again.' });
    const admin = await requireAdmin(db, token);
    if (!admin) return res.status(403).json({ ok: false, error: 'Only admins can manage Rewind.' });

    const body = bodyOf(req);
    const action = String(body.action ?? '').trim();

    if (action === 'get_settings') {
      const settings = await loadSettings(db);
      const { count: earlyCount } = await db
        .from('synth_rewind_early_access')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR);
      const { count: opened } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .not('first_opened_at', 'is', null);
      const { count: completed } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .not('completed_at', 'is', null);
      const { count: emails } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .not('email_sent_at', 'is', null);
      const { count: notes } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .not('notification_sent_at', 'is', null);
      const { count: errors } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .eq('generation_status', 'error');
      const { count: personal } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .eq('mode', 'personal');
      const { count: community } = await db
        .from('user_synth_rewind')
        .select('*', { count: 'exact', head: true })
        .eq('year', YEAR)
        .eq('mode', 'community');
      return res.status(200).json({
        ok: true,
        settings,
        stats: {
          earlyAccess: earlyCount ?? 0,
          opened: opened ?? 0,
          completed: completed ?? 0,
          emailsSent: emails ?? 0,
          notificationsSent: notes ?? 0,
          generationErrors: errors ?? 0,
          personal: personal ?? 0,
          community: community ?? 0,
        },
        publicUrl: REWIND_PUBLIC_URL,
      });
    }

    if (action === 'update_settings') {
      const patch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
        updated_by: admin.user.id,
      };
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
      if (typeof body.emergency_disabled === 'boolean') patch.emergency_disabled = body.emergency_disabled;
      if (typeof body.public_distribution_approved === 'boolean') {
        patch.public_distribution_approved = body.public_distribution_approved;
      }
      if (typeof body.cutoff_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.cutoff_at)) {
        patch.cutoff_at = body.cutoff_at;
      }
      const { error } = await db.from('synth_rewind_settings').upsert({ year: YEAR, ...patch }, { onConflict: 'year' });
      if (error) return res.status(500).json({ ok: false, error: error.message });
      return res.status(200).json({ ok: true, settings: await loadSettings(db) });
    }

    if (action === 'list_users') {
      const mode = String(body.mode ?? 'all');
      const q = String(body.q ?? '').trim();
      const limit = Math.min(100, Math.max(1, Number(body.limit) || 50));
      const page = Math.max(1, Number(body.page) || 1);
      const from = (page - 1) * limit;
      const to = from + limit - 1;

      type RewindBits = {
        user_id: string;
        mode: string | null;
        generation_status: string | null;
        generation_error: string | null;
        first_opened_at: string | null;
        completed_at: string | null;
        personality_label: string | null;
        email_sent_at: string | null;
        notification_sent_at: string | null;
        updated_at: string | null;
        has_snapshot: boolean;
      };

      const attachRewind = async (userIds: string[]) => {
        if (!userIds.length) return new Map<string, RewindBits>();
        const { data: rows } = await db
          .from('user_synth_rewind')
          .select('user_id, mode, generation_status, generation_error, first_opened_at, completed_at, personality_label, email_sent_at, notification_sent_at, updated_at, slides_snapshot')
          .eq('year', YEAR)
          .in('user_id', userIds);
        const map = new Map<string, RewindBits>();
        for (const r of rows ?? []) {
          map.set(r.user_id, {
            user_id: r.user_id,
            mode: r.mode ?? null,
            generation_status: r.generation_status ?? null,
            generation_error: r.generation_error ?? null,
            first_opened_at: r.first_opened_at ?? null,
            completed_at: r.completed_at ?? null,
            personality_label: r.personality_label ?? null,
            email_sent_at: r.email_sent_at ?? null,
            notification_sent_at: r.notification_sent_at ?? null,
            updated_at: r.updated_at ?? null,
            has_snapshot: Array.isArray(r.slides_snapshot) && r.slides_snapshot.length === 10,
          });
        }
        return map;
      };

      // Known rewind modes / errors: page from rewind rows.
      if (mode === 'personal' || mode === 'community' || mode === 'error') {
        let query = db
          .from('user_synth_rewind')
          .select('user_id, mode, generation_status, generation_error, first_opened_at, completed_at, personality_label, email_sent_at, notification_sent_at, updated_at, slides_snapshot', { count: 'exact' })
          .eq('year', YEAR)
          .order('updated_at', { ascending: false })
          .range(from, to);
        if (mode === 'personal' || mode === 'community') query = query.eq('mode', mode);
        if (mode === 'error') query = query.eq('generation_status', 'error');
        const { data: rows, error, count } = await query;
        if (error) return res.status(500).json({ ok: false, error: error.message });
        const ids = (rows ?? []).map((r) => r.user_id);
        let usersQuery = db.from('users').select('user_id, name, username, email, account_status');
        if (ids.length) usersQuery = usersQuery.in('user_id', ids);
        const { data: users } = ids.length ? await usersQuery : { data: [] as any[] };
        const byId = new Map((users ?? []).map((u) => [u.user_id, u]));
        let list = (rows ?? []).map((r) => ({
          user_id: r.user_id,
          mode: r.mode ?? null,
          generation_status: r.generation_status ?? 'pending',
          generation_error: r.generation_error ?? null,
          first_opened_at: r.first_opened_at ?? null,
          completed_at: r.completed_at ?? null,
          personality_label: r.personality_label ?? null,
          email_sent_at: r.email_sent_at ?? null,
          notification_sent_at: r.notification_sent_at ?? null,
          updated_at: r.updated_at ?? null,
          has_snapshot: Array.isArray(r.slides_snapshot) && r.slides_snapshot.length === 10,
          user: byId.get(r.user_id) ?? null,
        }));
        if (q) {
          const needle = q.toLowerCase();
          list = list.filter((row) => {
            const u = row.user as { name?: string; username?: string; email?: string } | null;
            const hay = `${u?.name ?? ''} ${u?.username ?? ''} ${u?.email ?? ''} ${row.user_id}`.toLowerCase();
            return hay.includes(needle);
          });
        }
        return res.status(200).json({
          ok: true,
          users: list,
          page,
          limit,
          total: count ?? list.length,
        });
      }

      // Default / pending: every active user (so you can preview before anyone opens Rewind).
      let usersQuery = db
        .from('users')
        .select('user_id, name, username, email, account_status', { count: 'exact' })
        .eq('account_status', 'active')
        .order('created_at', { ascending: false });
      if (q) {
        const safe = q.replace(/[%(),]/g, '').slice(0, 80);
        if (safe) {
          usersQuery = usersQuery.or(
            `email.ilike.%${safe}%,name.ilike.%${safe}%,username.ilike.%${safe}%`,
          );
        }
      }
      if (mode === 'pending') {
        const { data: readyRows } = await db
          .from('user_synth_rewind')
          .select('user_id')
          .eq('year', YEAR)
          .eq('generation_status', 'ready');
        const readyIds = (readyRows ?? []).map((r) => r.user_id).filter(Boolean);
        if (readyIds.length && readyIds.length <= 200) {
          usersQuery = usersQuery.not(
            'user_id',
            'in',
            `(${readyIds.map((id) => `"${id}"`).join(',')})`,
          );
        }
      }
      const { data: users, error, count } = await usersQuery.range(from, to);
      if (error) return res.status(500).json({ ok: false, error: error.message });
      const ids = (users ?? []).map((u) => u.user_id);
      const rewindById = await attachRewind(ids);
      let list = (users ?? []).map((u) => {
        const rewind = rewindById.get(u.user_id);
        return {
          user_id: u.user_id,
          mode: rewind?.mode ?? null,
          generation_status: rewind?.generation_status ?? 'pending',
          generation_error: rewind?.generation_error ?? null,
          first_opened_at: rewind?.first_opened_at ?? null,
          completed_at: rewind?.completed_at ?? null,
          personality_label: rewind?.personality_label ?? null,
          email_sent_at: rewind?.email_sent_at ?? null,
          notification_sent_at: rewind?.notification_sent_at ?? null,
          updated_at: rewind?.updated_at ?? null,
          has_snapshot: rewind?.has_snapshot ?? false,
          user: { name: u.name, username: u.username, email: u.email },
        };
      });
      if (mode === 'pending') {
        list = list.filter((row) => !row.has_snapshot);
      }
      return res.status(200).json({
        ok: true,
        users: list,
        page,
        limit,
        total: count ?? list.length,
      });
    }

    if (action === 'preview_user') {
      const userId = String(body.userId ?? '').trim();
      if (!userId) return res.status(400).json({ ok: false, error: 'userId required' });
      const settings = await loadSettings(db);
      const force = Boolean(body.force);
      const existing = await getUserRow(db, userId);
      if (!force && existing?.generation_status === 'ready' && Array.isArray(existing.slides_snapshot) && existing.slides_snapshot.length === 10) {
        return res.status(200).json({
          ok: true,
          mode: existing.mode,
          slides: existing.slides_snapshot,
          personality: existing.personality_label,
          quizAnswers: Array.isArray(existing.quiz_answers) ? existing.quiz_answers : [],
          fromSnapshot: true,
        });
      }
      try {
        const generated = await generateDeck(db, userId, settings.cutoff_at, Array.isArray(existing?.quiz_answers) ? existing!.quiz_answers as number[] : []);
        await upsertUserRow(db, userId, {
          mode: generated.mode,
          slides_snapshot: generated.slides,
          input_fingerprint: generated.fingerprint,
          generation_status: 'ready',
          generation_error: null,
          personality_label: generated.personality_label,
          quiz_answers: generated.quiz_answers,
          engine_version: REWIND_ENGINE_VERSION,
        });
        return res.status(200).json({
          ok: true,
          mode: generated.mode,
          slides: generated.slides,
          personality: generated.personality_label,
          quizAnswers: generated.quiz_answers ?? [],
          fromSnapshot: false,
          showCount: generated.input.shows.length,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Generation failed';
        await upsertUserRow(db, userId, {
          generation_status: 'error',
          generation_error: message,
        });
        return res.status(500).json({ ok: false, error: message });
      }
    }

    if (action === 'generate_batch') {
      const userIds = Array.isArray(body.userIds)
        ? body.userIds.map((id: unknown) => String(id).trim()).filter(Boolean).slice(0, 25)
        : [];
      if (!userIds.length) return res.status(400).json({ ok: false, error: 'userIds required (max 25)' });
      const settings = await loadSettings(db);
      const force = Boolean(body.force);
      const results: Array<{ userId: string; ok: boolean; mode?: string; error?: string }> = [];
      for (const userId of userIds) {
        try {
          const existing = await getUserRow(db, userId);
          if (!force && existing?.generation_status === 'ready' && Array.isArray(existing.slides_snapshot) && existing.slides_snapshot.length === 10) {
            results.push({ userId, ok: true, mode: existing.mode ?? undefined });
            continue;
          }
          const generated = await generateDeck(
            db,
            userId,
            settings.cutoff_at,
            Array.isArray(existing?.quiz_answers) ? existing!.quiz_answers as number[] : [],
          );
          await upsertUserRow(db, userId, {
            mode: generated.mode,
            slides_snapshot: generated.slides,
            input_fingerprint: generated.fingerprint,
            generation_status: 'ready',
            generation_error: null,
            personality_label: generated.personality_label,
            quiz_answers: generated.quiz_answers,
            engine_version: REWIND_ENGINE_VERSION,
          });
          results.push({ userId, ok: true, mode: generated.mode });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Generation failed';
          try {
            await upsertUserRow(db, userId, {
              generation_status: 'error',
              generation_error: message,
            });
          } catch {
            // ignore secondary write failure
          }
          results.push({ userId, ok: false, error: message });
        }
      }
      return res.status(200).json({
        ok: true,
        generated: results.filter((r) => r.ok).length,
        failed: results.filter((r) => !r.ok).length,
        results,
      });
    }

    if (action === 'preview_fixture') {
      const kind = String(body.kind ?? 'personal');
      if (kind === 'community') {
        const community = await loadCommunity(db);
        const slides = communityRewind(YEAR, community.artists, community.genres, [0, 0, 0, 0]);
        return res.status(200).json({ ok: true, mode: 'community', slides });
      }
      const fixture: Input = {
        userId: 'fixture-admin',
        name: 'Fixture Fan',
        year: YEAR,
        cutoff: (await loadSettings(db)).cutoff_at,
        shows: [
          { id: '1', date: '2026-03-12', artists: [{ id: 'a1', name: 'Phish' }], genres: ['Jam'], venue: { id: 'v1', name: 'The Anthem' }, city: 'Washington', region: 'DC', rating: 5, review: 'Incredible night.', distanceKm: 4 },
          { id: '2', date: '2026-06-01', artists: [{ id: 'a1', name: 'Phish' }], genres: ['Jam', 'Rock'], venue: { id: 'v1', name: 'The Anthem' }, city: 'Washington', region: 'DC', rating: 4, distanceKm: 4 },
          { id: '3', date: '2026-08-20', artists: [{ id: 'a2', name: 'Goose' }], genres: ['Jam'], venue: { id: 'v2', name: 'Pier 17' }, city: 'New York', region: 'NY', rating: 5, distanceKm: 360, tagged: 2 },
          { id: '4', date: '2026-09-05', artists: [{ id: 'a3', name: 'Tame Impala' }], genres: ['Psych', 'Indie'], venue: { id: 'v3', name: 'Madison Square Garden' }, city: 'New York', region: 'NY', distanceKm: 360 },
        ],
        friendsMade: 2,
        followedArtists: [{ id: 'a1', name: 'Phish' }],
      };
      return res.status(200).json({ ok: true, mode: 'personal', slides: buildRewind(fixture) });
    }

    if (action === 'refresh_community') {
      const computed = await computeRewind2026Community(db as any, REWIND_SNAPSHOT_CUTOFF_UTC);
      const snapshot = sanitizeCommunityForClient(computed.community);
      const { error } = await db.from('synth_rewind_community_snapshots').upsert({
        year: YEAR,
        snapshot,
        cutoff_at: computed.cutoffAt,
        computed_at: new Date().toISOString(),
      });
      if (error) return res.status(500).json({ ok: false, error: error.message });
      return res.status(200).json({ ok: true, cutoffAt: computed.cutoffAt, snapshot });
    }

    if (action === 'grant_early_access') {
      const userId = String(body.userId ?? '').trim();
      const email = String(body.email ?? '').trim().toLowerCase();
      let target = userId;
      if (!target && email) {
        const { data } = await db.from('users').select('user_id').eq('email', email).maybeSingle();
        target = data?.user_id ?? '';
      }
      if (!target) return res.status(400).json({ ok: false, error: 'userId or email required' });
      const { error } = await db.from('synth_rewind_early_access').upsert({
        user_id: target,
        year: YEAR,
        granted_by: admin.user.id,
        note: String(body.note ?? 'admin grant'),
      }, { onConflict: 'user_id,year' });
      if (error) return res.status(500).json({ ok: false, error: error.message });
      return res.status(200).json({ ok: true, userId: target });
    }

    if (action === 'send_test_email' || action === 'send_announcement_emails') {
      const settings = await loadSettings(db);
      const isTest = action === 'send_test_email';
      if (!isTest && !settings.public_distribution_approved) {
        return res.status(403).json({
          ok: false,
          error: 'Public distribution is locked. Approve distribution in Rewind settings first.',
        });
      }
      if (!isTest && (!settings.enabled || settings.emergency_disabled)) {
        return res.status(403).json({ ok: false, error: 'Enable Rewind (and clear emergency disable) before public email.' });
      }

      const apiKey = process.env.BREVO_API_KEY;
      if (!apiKey) return res.status(500).json({ ok: false, error: 'BREVO_API_KEY is not configured.' });

      const html = buildSynthRewind2026Html({ rewindUrl: REWIND_PUBLIC_URL });
      const hash = await synthRewind2026ContentHash(html);

      let recipients: { user_id: string; email: string }[] = [];
      if (isTest) {
        const email = String(body.email ?? admin.profile?.email ?? '').trim().toLowerCase();
        if (!email) return res.status(400).json({ ok: false, error: 'email required for test send' });
        const { data } = await db.from('users').select('user_id, email').eq('email', email).maybeSingle();
        if (!data?.user_id) return res.status(404).json({ ok: false, error: 'No user with that email.' });
        recipients = [{ user_id: data.user_id, email: data.email }];
      } else {
        const { data: users } = await db
          .from('users')
          .select('user_id, email, delivery_email, newsletter_subscription, account_status, is_bot')
          .eq('account_status', 'active')
          .eq('newsletter_subscription', 'subscribed')
          .or('is_bot.is.false,is_bot.is.null')
          .not('email', 'is', null)
          .limit(5000);
        const { data: unsubs } = await db.from('newsletter_unsubscribes').select('email');
        const blocked = new Set((unsubs ?? []).map((u) => String(u.email).toLowerCase()));
        recipients = (users ?? [])
          .filter((u) => u.email && !blocked.has(String(u.email).toLowerCase()))
          // delivery_email: a confirmed contact email, else the sign-in email.
          .map((u) => ({ user_id: u.user_id, email: String(u.delivery_email || u.email) }));
      }

      let sent = 0;
      let skipped = 0;
      let failed = 0;
      for (const recipient of recipients) {
        const row = await getUserRow(db, recipient.user_id);
        if (row?.email_sent_at) {
          skipped += 1;
          continue;
        }
        try {
          const messageId = await sendBrevoNewsletter(apiKey, {
            to: recipient.email,
            subject: SYNTH_REWIND_SUBJECT,
            html,
            unsubscribeUrl: 'https://getsynth.app',
            deliveryKey: `rewind-2026:${recipient.user_id}:${hash.slice(0, 12)}`,
            senderName: 'Synth',
            tag: 'synth-rewind-2026',
          });
          await upsertUserRow(db, recipient.user_id, {
            email_sent_at: new Date().toISOString(),
            email_message_id: messageId,
          });
          sent += 1;
        } catch {
          failed += 1;
          if (isTest) break;
        }
      }
      return res.status(200).json({ ok: true, sent, skipped, failed, preheader: SYNTH_REWIND_PREHEADER, test: isTest });
    }

    if (action === 'send_test_notification' || action === 'send_announcement_notifications') {
      const settings = await loadSettings(db);
      const isTest = action === 'send_test_notification';
      if (!isTest && !settings.public_distribution_approved) {
        return res.status(403).json({
          ok: false,
          error: 'Public distribution is locked. Approve distribution in Rewind settings first.',
        });
      }
      if (!isTest && (!settings.enabled || settings.emergency_disabled)) {
        return res.status(403).json({ ok: false, error: 'Enable Rewind before public notifications.' });
      }

      let userIds: string[] = [];
      if (isTest) {
        const userId = String(body.userId ?? admin.user.id).trim();
        userIds = [userId];
      } else {
        const { data } = await db
          .from('users')
          .select('user_id, account_status, is_bot')
          .eq('account_status', 'active')
          .or('is_bot.is.false,is_bot.is.null')
          .limit(5000);
        userIds = (data ?? []).map((u) => u.user_id);
      }

      let sent = 0;
      let skipped = 0;
      for (const userId of userIds) {
        const row = await getUserRow(db, userId);
        if (row?.notification_sent_at) {
          skipped += 1;
          continue;
        }
        // Use reengagement type so the released iOS app renders a known icon.
        // Message body includes the hosted URL (copy/paste works; chat linkify is not in the released app).
        const { error } = await db.from('notifications').insert({
          user_id: userId,
          type: 'reengagement',
          title: ANNOUNCEMENT_TITLE,
          message: ANNOUNCEMENT_BODY,
          data: {
            synth_rewind: true,
            year: YEAR,
            path: REWIND_PUBLIC_PATH,
            url: REWIND_PUBLIC_URL,
          },
          is_read: false,
        });
        if (error) continue;
        await upsertUserRow(db, userId, {
          notification_sent_at: new Date().toISOString(),
        });
        sent += 1;
      }
      return res.status(200).json({ ok: true, sent, skipped, test: isTest, note: 'Released iOS opens Home on reengagement tap; URL is in the notification body for Safari.' });
    }

    return res.status(400).json({ ok: false, error: `Unsupported action: ${action}` });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Admin Rewind failed';
    return res.status(500).json({ ok: false, error: message });
  }
}
