import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { SynthLoader } from '@/components/ui/SynthLoader';
import { YEAR } from '@/features/synth-rewind/rewindData';
import type { Slide } from '@/features/synth-rewind/engine/rewind.ts';
import RewindStory from '@/features/synth-rewind/RewindStory';
import { shareRewindSummary } from '@/features/synth-rewind/shareSummaryCard';
import Auth from '@/pages/Auth';

const REWIND_PATH = `/rewind/${YEAR}`;

type OpenResponse = {
  ok: boolean;
  mode?: 'personal' | 'community';
  slides?: Slide[];
  quizAnswers?: number[];
  personality?: string | null;
  cutoff?: string;
  onboardingComplete?: boolean;
  fromSnapshot?: boolean;
  error?: string;
  reason?: string;
};

async function rewindApi(action: string, body: Record<string, unknown> = {}): Promise<OpenResponse & Record<string, unknown>> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) return { ok: false, error: 'Sign in to open Synth Rewind.' };
  const response = await fetch('/api/rewind', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action, ...body }),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    return { ok: false, error: json.error || 'Could not load Rewind.', reason: json.reason };
  }
  return json;
}

/**
 * Hosted Synth Rewind 2026 — mobile-first web experience at /rewind and /rewind/2026.
 * Works in Safari / in-app browsers without an App Store update.
 */
export default function RewindPage() {
  const navigate = useNavigate();
  const params = useParams();
  const yearParam = params.year ? Number(params.year) : YEAR;
  const [userId, setUserId] = useState<string | null>(null);
  const [onboardingComplete, setOnboardingComplete] = useState(true);
  const [mode, setMode] = useState<'personal' | 'community'>('community');
  const [slides, setSlides] = useState<Slide[] | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<number[]>([]);
  const [cutoffYmd, setCutoffYmd] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAuth, setShowAuth] = useState(false);

  useEffect(() => {
    if (yearParam && yearParam !== YEAR) {
      navigate(REWIND_PATH, { replace: true });
    }
  }, [yearParam, navigate]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const code = hashParams.get('bridge');
    if (!code) return;
    const stripHash = () => {
      if (window.history?.replaceState) {
        const cleaned = new URL(window.location.href);
        cleaned.hash = '';
        window.history.replaceState({}, '', cleaned.toString());
      }
    };
    void (async () => {
      try {
        const response = await fetch('/api/auth/redeem-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        if (!response.ok) return;
        const data: { access_token?: string; refresh_token?: string } = await response.json();
        if (!data.access_token || !data.refresh_token) return;
        await supabase.auth.setSession({
          access_token: data.access_token,
          refresh_token: data.refresh_token,
        });
      } finally {
        stripHash();
      }
    })();
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setBlockedReason(null);
    try {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id ?? null;
      if (!uid) {
        setUserId(null);
        setSlides(null);
        setShowAuth(false);
        setError('Sign in to open Synth Rewind.');
        return;
      }
      setUserId(uid);
      setShowAuth(false);

      const opened = await rewindApi('open');
      if (!opened.ok) {
        setBlockedReason(opened.reason ?? null);
        setError(opened.error || 'Could not load Rewind.');
        setSlides(null);
        return;
      }
      if (!opened.slides || opened.slides.length !== 10) {
        setError('Rewind could not build a complete story.');
        setSlides(null);
        return;
      }
      setSlides(opened.slides);
      setMode(opened.mode === 'personal' ? 'personal' : 'community');
      setQuizAnswers(Array.isArray(opened.quizAnswers) ? opened.quizAnswers : []);
      setCutoffYmd(opened.cutoff);
      setOnboardingComplete(opened.onboardingComplete !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Rewind.');
      setSlides(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'SIGNED_OUT') {
        void load();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const onClose = useCallback(() => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  }, [navigate]);

  const onFinish = useCallback(() => {
    void rewindApi('complete');
    if (!onboardingComplete) {
      navigate('/#onboarding');
      return;
    }
    navigate('/');
  }, [navigate, onboardingComplete]);

  const onShareSummary = useCallback(async () => {
    if (!slides) return;
    const summary = slides.find((s) => s.id === 'summary') ?? slides[slides.length - 1];
    await shareRewindSummary(summary, YEAR);
  }, [slides]);

  const onQuizAnswer = useCallback(async (questionIndex: number, answerIndex: number) => {
    setQuizAnswers((prev) => {
      const next = [...prev];
      next[questionIndex] = answerIndex;
      return next;
    });
  }, []);

  // Persist quiz answers + refresh personality/summary when all four are answered.
  useEffect(() => {
    if (mode !== 'community') return;
    if (quizAnswers.filter((a) => Number.isInteger(a)).length < 4) return;
    let cancelled = false;
    void (async () => {
      const result = await rewindApi('quiz', { answers: quizAnswers });
      if (cancelled || !result.ok || !result.slides) return;
      setSlides(result.slides as Slide[]);
    })();
    return () => { cancelled = true; };
  }, [mode, quizAnswers]);

  // Do not key on personality/headline — quiz completion must not remount to slide 1.
  const stableKey = useMemo(() => `${userId}-${mode}-${YEAR}`, [userId, mode]);

  if (loading) {
    return (
      <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#CC2486]">
        <SynthLoader size="lg" variant="spinner" />
      </div>
    );
  }

  if (!userId || showAuth) {
    if (showAuth) {
      return (
        <div className="fixed inset-0 z-[1000] overflow-auto bg-[#0E0E0E]">
          <Auth
            onAuthSuccess={() => {
              setShowAuth(false);
              void load();
            }}
          />
        </div>
      );
    }
    return (
      <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-4 bg-[#0E0E0E] px-6 text-center text-white">
        <img
          src="https://getsynth.app/Logos/Main%20logo%20black%20background.png"
          alt="Synth"
          width={56}
          height={56}
          className="rounded-[12px]"
        />
        <h1 className="text-3xl font-bold tracking-tight">Synth Rewind 2026</h1>
        <p className="max-w-sm text-[#dedede]">
          {error || 'Sign in to open your year in live music.'}
        </p>
        <button
          type="button"
          className="mt-2 min-h-[52px] rounded-[10px] bg-[#CC2486] px-6 font-bold text-white"
          onClick={() => setShowAuth(true)}
        >
          Sign in
        </button>
      </div>
    );
  }

  if (blockedReason || (error && !slides)) {
    return (
      <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-4 bg-[#0E0E0E] px-6 text-center text-white">
        <h1 className="text-2xl font-bold">Synth Rewind 2026</h1>
        <p className="max-w-sm text-[#dedede]">{error || 'Synth Rewind is not available yet.'}</p>
        <button type="button" className="underline" onClick={() => void load()}>Try again</button>
        <button type="button" className="text-sm text-[#dedede] underline" onClick={onClose}>Close</button>
      </div>
    );
  }

  if (!slides || slides.length !== 10) {
    return (
      <div className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-4 bg-[#0E0E0E] px-6 text-center text-white">
        <p>Rewind could not build a complete story.</p>
        <button type="button" className="underline" onClick={() => void load()}>Try again</button>
      </div>
    );
  }

  return (
    <RewindStory
      key={stableKey}
      slides={slides}
      mode={mode}
      quizAnswers={quizAnswers}
      onQuizAnswer={(q, a) => { void onQuizAnswer(q, a); }}
      onClose={onClose}
      onShareSummary={onShareSummary}
      onFinish={onFinish}
      finishLabel={onboardingComplete ? 'Find my next show' : 'Get started on Synth'}
      cutoffYmd={cutoffYmd}
    />
  );
}
