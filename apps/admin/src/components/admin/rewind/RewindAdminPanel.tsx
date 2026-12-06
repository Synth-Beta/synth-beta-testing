import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Search,
  Send,
  ShieldOff,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import RewindStory from './story/RewindStory';
import type { Slide } from './story/engine/rewind.ts';

type Settings = {
  year: number;
  enabled: boolean;
  emergency_disabled: boolean;
  public_distribution_approved: boolean;
  cutoff_at: string;
  engine_version: string;
};

type Stats = {
  earlyAccess: number;
  opened: number;
  completed: number;
  emailsSent: number;
  notificationsSent: number;
  generationErrors: number;
  personal: number;
  community: number;
};

type UserRow = {
  user_id: string;
  mode: string | null;
  generation_status: string;
  generation_error: string | null;
  first_opened_at: string | null;
  completed_at: string | null;
  personality_label: string | null;
  email_sent_at: string | null;
  notification_sent_at: string | null;
  has_snapshot?: boolean;
  user: { name?: string; username?: string; email?: string } | null;
};

type ModeFilter = 'all' | 'personal' | 'community' | 'pending' | 'error';

async function adminRewind(action: string, body: Record<string, unknown> = {}) {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Sign in again.');
  const base = (import.meta as any).env?.VITE_JOIN_ORIGIN || 'https://join.getsynth.app';
  const response = await fetch(`${base}/api/admin/rewind`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, ...body }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `Request failed (${response.status})`);
  return json;
}

function userLabel(row: UserRow | null | undefined) {
  if (!row) return '—';
  return row.user?.name || row.user?.username || row.user?.email || row.user_id.slice(0, 8);
}

function PhonePreview({
  slides,
  mode,
  quizAnswers,
  onQuizAnswer,
  storyKey,
}: {
  slides: Slide[];
  mode: 'personal' | 'community';
  quizAnswers: number[];
  onQuizAnswer: (q: number, a: number) => void;
  storyKey: string;
}) {
  return (
    <div className="mx-auto w-full max-w-[390px]">
      <div
        className="relative mx-auto overflow-hidden rounded-[28px] border border-black/15 shadow-xl bg-[#0E0E0E]"
        style={{ width: 390, height: 780, maxWidth: '100%' }}
      >
        <div className="absolute inset-0">
          <RewindStory
            key={storyKey}
            slides={slides}
            mode={mode}
            quizAnswers={quizAnswers}
            onQuizAnswer={onQuizAnswer}
            onClose={() => undefined}
            onShareSummary={async () => undefined}
            onFinish={() => undefined}
            finishLabel="End of preview"
            embedded
          />
        </div>
      </div>
    </div>
  );
}

export default function RewindAdminPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [publicUrl, setPublicUrl] = useState('https://join.getsynth.app/rewind/2026');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [page, setPage] = useState(1);
  const [modeFilter, setModeFilter] = useState<ModeFilter>('all');
  const [query, setQuery] = useState('');
  const [queryDraft, setQueryDraft] = useState('');
  const [testEmail, setTestEmail] = useState('pesceelauren@gmail.com');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewSlides, setPreviewSlides] = useState<Slide[] | null>(null);
  const [previewMode, setPreviewMode] = useState<'personal' | 'community'>('personal');
  const [previewQuiz, setPreviewQuiz] = useState<number[]>([]);
  const [previewMeta, setPreviewMeta] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const limit = 50;

  const selected = users.find((u) => u.user_id === selectedId) ?? null;
  const totalPages = Math.max(1, Math.ceil(totalUsers / limit) || 1);

  const refreshList = useCallback(async () => {
    setListLoading(true);
    setError(null);
    try {
      const list = await adminRewind('list_users', {
        mode: modeFilter,
        q: query,
        limit,
        page,
      });
      const nextUsers: UserRow[] = Array.isArray(list.users) ? list.users : [];
      setUsers(nextUsers);
      setTotalUsers(Number(list.total) || nextUsers.length);
      setSelectedId((current) => {
        if (current && nextUsers.some((u) => u.user_id === current)) return current;
        // Keep selection empty until click — avoids auto-generating everyone’s Rewind.
        if (current && !nextUsers.some((u) => u.user_id === current)) return null;
        return current;
      });
    } catch (err) {
      setUsers([]);
      setTotalUsers(0);
      setError(err instanceof Error ? err.message : 'Failed to load recipients');
    } finally {
      setListLoading(false);
    }
  }, [modeFilter, query, page]);

  const refreshSettings = useCallback(async () => {
    try {
      const data = await adminRewind('get_settings');
      setSettings(data.settings ?? null);
      setStats(data.stats ?? null);
      if (data.publicUrl) setPublicUrl(data.publicUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Rewind settings');
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
  }, [refreshSettings]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    setPage(1);
  }, [modeFilter, query]);

  const loadPreview = async (row: UserRow, force = false) => {
    setSelectedId(row.user_id);
    setPreviewLoading(true);
    setError(null);
    try {
      const data = await adminRewind('preview_user', { userId: row.user_id, force });
      const slides = (data.slides as Slide[]) ?? null;
      if (!slides || slides.length !== 10) {
        throw new Error(`Rewind returned ${slides?.length ?? 0} slides (need 10).`);
      }
      setPreviewSlides(slides);
      setPreviewMode(data.mode === 'community' ? 'community' : 'personal');
      setPreviewQuiz(Array.isArray(data.quizAnswers) ? data.quizAnswers : []);
      setPreviewMeta(
        `${userLabel(row)} · ${data.mode}${data.fromSnapshot ? ' · saved snapshot' : ' · freshly generated'}${
          typeof data.showCount === 'number' ? ` · ${data.showCount} shows` : ''
        }`,
      );
      // Refresh row badges without clearing the preview.
      void refreshList();
    } catch (err) {
      setPreviewSlides(null);
      setPreviewMeta(userLabel(row));
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setPreviewLoading(false);
    }
  };

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const result = await fn();
      setMessage(`${label} OK${typeof result === 'object' && result ? `: ${JSON.stringify(result).slice(0, 180)}` : ''}`);
      await Promise.all([refreshSettings(), refreshList()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const updateSetting = async (patch: Partial<Settings>) => {
    await run('Settings updated', () => adminRewind('update_settings', patch));
  };

  const generatePage = async () => {
    const ids = users.filter((u) => !u.has_snapshot).map((u) => u.user_id).slice(0, 25);
    if (!ids.length) {
      setMessage('Everyone on this page already has a snapshot.');
      return;
    }
    await run('Generate page', () => adminRewind('generate_batch', { userIds: ids, force: false }));
  };

  const loadFixture = async (kind: 'personal' | 'community') => {
    setBusy(true);
    setError(null);
    setSelectedId(null);
    setPreviewLoading(true);
    try {
      const data = await adminRewind('preview_fixture', { kind });
      const slides = data.slides as Slide[];
      if (!slides || slides.length !== 10) throw new Error('Fixture did not return 10 slides.');
      setPreviewSlides(slides);
      setPreviewMode(kind);
      setPreviewQuiz(kind === 'community' ? [0, 0, 0, 0] : []);
      setPreviewMeta(`Fixture · ${kind}`);
    } catch (err) {
      setPreviewSlides(null);
      setError(err instanceof Error ? err.message : 'Fixture failed');
    } finally {
      setPreviewLoading(false);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" />
            Synth Rewind 2026
          </CardTitle>
          <CardDescription>
            Hosted at <a className="underline" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a>.
            Proofread like the newsletter: pick a recipient on the left, see their live Rewind on the right.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>
          ) : null}
          {message ? (
            <div className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground break-all">{message}</div>
          ) : null}

          {!settings ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading settings… (recipients still load below)
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <Label>Global enable</Label>
                  <p className="text-xs text-muted-foreground">When off, only early-access + admins can open Rewind.</p>
                </div>
                <Switch
                  checked={settings.enabled}
                  disabled={busy || settings.emergency_disabled}
                  onCheckedChange={(enabled) => void updateSetting({ enabled })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-destructive/30 p-4">
                <div>
                  <Label className="flex items-center gap-1"><ShieldOff className="h-3.5 w-3.5" /> Emergency disable</Label>
                  <p className="text-xs text-muted-foreground">Blocks everyone, including testers.</p>
                </div>
                <Switch
                  checked={settings.emergency_disabled}
                  disabled={busy}
                  onCheckedChange={(emergency_disabled) => void updateSetting({ emergency_disabled })}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div>
                  <Label>Approve public distribution</Label>
                  <p className="text-xs text-muted-foreground">Required before mass email or notifications.</p>
                </div>
                <Switch
                  checked={settings.public_distribution_approved}
                  disabled={busy}
                  onCheckedChange={(public_distribution_approved) => void updateSetting({ public_distribution_approved })}
                />
              </div>
              <div className="rounded-lg border p-4 space-y-2">
                <Label htmlFor="cutoff">Cutoff date (YTD)</Label>
                <Input
                  id="cutoff"
                  type="date"
                  value={settings.cutoff_at}
                  disabled={busy}
                  onChange={(e) => setSettings({ ...settings, cutoff_at: e.target.value })}
                  onBlur={() => void updateSetting({ cutoff_at: settings.cutoff_at })}
                />
              </div>
            </div>
          )}

          {stats ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ['Opened', stats.opened],
                ['Completed', stats.completed],
                ['Personal', stats.personal],
                ['Community', stats.community],
                ['Emails', stats.emailsSent],
                ['Notifications', stats.notificationsSent],
                ['Errors', stats.generationErrors],
                ['Early access', stats.earlyAccess],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border p-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="text-2xl font-semibold">{value}</div>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Tabs defaultValue="proofread">
        <TabsList>
          <TabsTrigger value="proofread">Proofread</TabsTrigger>
          <TabsTrigger value="tools">Fixtures & tools</TabsTrigger>
          <TabsTrigger value="distribute">Distribute</TabsTrigger>
        </TabsList>

        <TabsContent value="proofread" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <Card className="min-h-[640px]">
              <CardHeader className="space-y-3">
                <CardTitle className="text-base">Recipients</CardTitle>
                <CardDescription>Click a person to load their Rewind preview.</CardDescription>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={queryDraft}
                    onChange={(e) => setQueryDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setQuery(queryDraft.trim());
                    }}
                    placeholder="Search email or name"
                    className="pl-9"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {(['all', 'personal', 'community', 'pending', 'error'] as const).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      size="sm"
                      variant={modeFilter === m ? 'default' : 'outline'}
                      onClick={() => setModeFilter(m)}
                    >
                      {m}
                    </Button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={busy || listLoading} onClick={() => setQuery(queryDraft.trim())}>
                    Search
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy || listLoading} onClick={() => void refreshList()}>
                    <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void generatePage()}>
                    Generate page
                  </Button>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{totalUsers.toLocaleString()} · page {page}/{totalPages}</span>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" variant="ghost" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="max-h-[720px] space-y-2 overflow-y-auto">
                {listLoading ? (
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading recipients
                  </p>
                ) : null}
                {!listLoading && users.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No users in this view. If this persists, apply the Rewind migrations and confirm `/api/admin/rewind` is reachable.
                  </p>
                ) : null}
                {users.map((row) => {
                  const active = row.user_id === selectedId;
                  return (
                    <button
                      key={row.user_id}
                      type="button"
                      onClick={() => void loadPreview(row, false)}
                      className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                        active ? 'border-pink-600 bg-pink-50' : 'hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{userLabel(row)}</p>
                          <p className="truncate text-xs text-muted-foreground">{row.user?.email}</p>
                        </div>
                        <Badge variant="secondary">
                          {row.mode || (row.has_snapshot ? 'ready' : 'pending')}
                        </Badge>
                      </div>
                      {row.generation_error ? (
                        <p className="mt-1 flex items-center gap-1 text-xs text-destructive">
                          <AlertTriangle className="h-3 w-3" /> {row.generation_error.slice(0, 60)}
                        </p>
                      ) : null}
                    </button>
                  );
                })}
              </CardContent>
            </Card>

            <Card className="min-h-[640px]">
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle className="text-base">
                    {selected ? userLabel(selected) : previewMeta.includes('Fixture') ? 'Fixture preview' : 'Pick a recipient'}
                  </CardTitle>
                  <CardDescription>
                    {previewMeta || 'Choose someone on the left to see their Rewind the way they will.'}
                  </CardDescription>
                </div>
                {selected ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={previewLoading || busy}
                    onClick={() => void loadPreview(selected, true)}
                  >
                    Regenerate
                  </Button>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-4">
                {previewLoading ? (
                  <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Building Rewind…
                  </div>
                ) : previewSlides?.length === 10 ? (
                  <div className="overflow-hidden rounded-md border bg-[#F5F5F5] p-3">
                    <PhonePreview
                      storyKey={`${selectedId ?? 'fixture'}-${previewMode}-${previewSlides.map((s) => s.id).join('-')}`}
                      slides={previewSlides}
                      mode={previewMode}
                      quizAnswers={previewQuiz}
                      onQuizAnswer={(q, a) => {
                        setPreviewQuiz((prev) => {
                          const next = [...prev];
                          next[q] = a;
                          return next;
                        });
                      }}
                    />
                  </div>
                ) : (
                  <p className="py-16 text-center text-sm text-muted-foreground">
                    {previewSlides
                      ? `Expected 10 slides, got ${previewSlides.length}.`
                      : 'Select a recipient to proofread their Rewind.'}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="tools" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Fixtures & tools</CardTitle>
              <CardDescription>Load a fixture into the Proofread preview pane.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void loadFixture('personal')}>
                Preview personal fixture
              </Button>
              <Button disabled={busy} variant="outline" onClick={() => void loadFixture('community')}>
                Preview community fixture
              </Button>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void run('Community snapshot refresh', () => adminRewind('refresh_community'))}
              >
                Refresh community snapshot
              </Button>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => void run('Grant Lauren early access', () =>
                  adminRewind('grant_early_access', { email: 'pesceelauren@gmail.com', note: 'admin panel' }))}
              >
                Grant Lauren early access
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="distribute" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Test sends only until approved</CardTitle>
              <CardDescription>
                Public mass send buttons stay blocked until “Approve public distribution” is on.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="test-email">Test email</Label>
                  <Input id="test-email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} className="w-72" />
                </div>
                <Button
                  disabled={busy}
                  onClick={() => void run('Test email', () => adminRewind('send_test_email', { email: testEmail }))}
                >
                  <Send className="mr-1 h-3.5 w-3.5" /> Send test email
                </Button>
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => void run('Test notification', () => adminRewind('send_test_notification', {}))}
                >
                  Send test in-app notification
                </Button>
              </div>

              <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-4 space-y-3">
                <p className="text-sm font-medium">Public distribution (disabled until approved)</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy || !settings?.public_distribution_approved}
                    variant="destructive"
                    onClick={() => {
                      if (!window.confirm('Send the Rewind announcement email to all eligible subscribers?')) return;
                      void run('Public emails', () => adminRewind('send_announcement_emails'));
                    }}
                  >
                    Send announcement emails
                  </Button>
                  <Button
                    disabled={busy || !settings?.public_distribution_approved}
                    variant="destructive"
                    onClick={() => {
                      if (!window.confirm('Send in-app notifications to all active users?')) return;
                      void run('Public notifications', () => adminRewind('send_announcement_notifications'));
                    }}
                  >
                    Send announcement notifications
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
