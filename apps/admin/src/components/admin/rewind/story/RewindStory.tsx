import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Named, Slide } from './engine/rewind.ts';
import { quiz } from './engine/community.ts';
import './rewind-story.css';

export type RewindStoryProps = {
  slides: Slide[];
  mode: 'personal' | 'community';
  quizAnswers?: number[];
  onQuizAnswer?: (questionIndex: number, answerIndex: number) => void;
  onClose: () => void;
  onShareSummary: () => Promise<void>;
  onFinish: () => void;
  finishLabel?: string;
  cutoffYmd?: string;
  /** Fill a parent frame (admin preview) instead of covering the viewport. */
  embedded?: boolean;
};

const WAVE = [18, 42, 60, 30, 82, 100, 55, 38, 88, 48, 26, 70, 40, 16];
const MONTH_SHORT = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

const POSTER_IDS = new Set(['artist', 'venue', 'favorite', 'photos', 'first', 'last']);
const GEO_IDS = new Set([
  'geography', 'community-artists', 'artist-variety', 'passport', 'wishlist',
  'saved', 'streaming', 'following', 'crew',
]);
const PROMPT_IDS = new Set(['dream', 'memory', 'discovery', 'crew-prompt', 'archive-prompt', 'future']);
const HANDLED_IDS = new Set([
  'intro', 'count', 'genre', 'community-genres', 'month', 'personality', 'summary',
  ...POSTER_IDS, ...GEO_IDS, ...PROMPT_IDS,
]);

function themeFor(slide: Slide, index: number): 'pink' | 'black' | 'light' | 'paper' {
  if (slide.id === 'intro') return 'pink';
  if (slide.id === 'count' || slide.id === 'personality' || slide.id === 'summary') return 'black';
  if (slide.id.startsWith('quiz') || PROMPT_IDS.has(slide.id)) return 'pink';
  if (slide.id === 'genre' || slide.id === 'geography' || slide.id === 'community-genres') return 'light';
  if (slide.id === 'month' || slide.id === 'favorite' || slide.id === 'photos') return 'black';
  if (index % 2 === 0) return 'paper';
  return 'black';
}

function extractMega(headline: string): string | null {
  const match = headline.match(/^(\d+)/);
  return match ? match[1] : null;
}

export default function RewindStory({
  slides,
  mode,
  quizAnswers = [],
  onQuizAnswer,
  onClose,
  onShareSummary,
  onFinish,
  finishLabel = 'Find my next show',
  cutoffYmd,
  embedded = false,
}: RewindStoryProps) {
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const slide = slides[Math.min(index, slides.length - 1)];
  const theme = themeFor(slide, index);
  const quizMatch = slide.id.match(/^quiz-(\d+)$/);
  const quizIndex = quizMatch ? Number(quizMatch[1]) : -1;
  const cutoffMonth = cutoffYmd && /^\d{4}-\d{2}-\d{2}$/.test(cutoffYmd)
    ? Number(cutoffYmd.slice(5, 7)) - 1
    : 11;

  useEffect(() => {
    headingRef.current?.focus();
    setStatus('');
  }, [index, slide.id]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    if (!embedded) document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
      if (event.key === 'ArrowRight') {
        if (quizIndex >= 0 && !Number.isInteger(quizAnswers[quizIndex])) {
          setStatus('Pick an answer to continue.');
          return;
        }
        setIndex((i) => Math.min(i + 1, slides.length - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      if (!embedded) document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose, slides.length, quizIndex, quizAnswers, embedded]);

  const canAdvanceQuiz = useMemo(() => {
    if (quizIndex < 0) return true;
    return Number.isInteger(quizAnswers[quizIndex]);
  }, [quizAnswers, quizIndex]);

  const next = () => {
    if (quizIndex >= 0 && !canAdvanceQuiz) {
      setStatus('Pick an answer to continue.');
      return;
    }
    if (index >= slides.length - 1) {
      onFinish();
      return;
    }
    setIndex((i) => Math.min(i + 1, slides.length - 1));
  };

  const back = () => setIndex((i) => Math.max(i - 1, 0));

  const share = async () => {
    setBusy(true);
    try {
      await onShareSummary();
      setStatus('Shared.');
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        setStatus('Could not share. Try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const mega = slide.id === 'count' ? extractMega(slide.headline) : null;
  const maxBar = Math.max(1, ...(slide.stats ?? []).map((s) => Number(s.value) || 0));
  const maxMonth = Math.max(1, ...(slide.chart ?? [1]));

  return (
    <section
      className={`srw2 srw2--${theme}${embedded ? ' srw2--embedded' : ''}`}
      role="dialog"
      aria-modal={!embedded}
      aria-label="Synth Rewind 2026"
    >
      <div className="srw2-shell">
        <header className="srw2-top">
          <img src="https://getsynth.app/Logos/Main%20logo%20black%20background.png" alt="Synth" width={40} height={40} />
          <span>REWIND / 2026</span>
          <button type="button" className="srw2-icon" onClick={onClose} aria-label="Close Rewind">×</button>
        </header>

        <div className="srw2-progress" aria-label={`Slide ${index + 1} of ${slides.length}`}>
          {slides.map((s, i) => (
            <span key={s.id} className={i <= index ? 'on' : ''} />
          ))}
        </div>

        <main className="srw2-main" key={slide.id}>
          <div className="srw2-kicker">{slide.title}</div>

          {slide.id === 'intro' && (
            <div className="srw2-intro">
              <div className="srw2-kinetic">
                SYNTH<br />REWIND<br />
                <span style={{ color: theme === 'pink' ? '#0E0E0E' : '#CC2486' }}>2026.</span>
              </div>
              <div className="srw2-wave" aria-hidden="true">
                {WAVE.map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}
              </div>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
            </div>
          )}

          {slide.id === 'count' && (
            <div className="srw2-count">
              <div className="srw2-mega" aria-hidden="true">{mega ?? slide.headline}</div>
              <h1 ref={headingRef} tabIndex={-1} className="srw2-sr-only">{slide.headline}</h1>
              <h2>{slide.headline.replace(/^\d+\s*/, '') || 'logged live'}</h2>
              <p>{slide.body}</p>
              <StatsList stats={slide.stats} />
            </div>
          )}

          {POSTER_IDS.has(slide.id) && (
            <PosterSlide slide={slide} headingRef={headingRef} />
          )}

          {(slide.id === 'genre' || slide.id === 'community-genres') && (
            <div>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
              {slide.stats?.length ? (
                <div className="srw2-bars" role="list">
                  {slide.stats.map((stat) => (
                    <div className="srw2-bar" key={stat.label} role="listitem">
                      <strong>{stat.label}</strong>
                      <em>{stat.value}</em>
                      <div className="srw2-bar-track">
                        <div
                          className="srw2-bar-fill"
                          style={{ width: `${Math.max(8, (Number(stat.value) / maxBar) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="srw2-geo-list" aria-label="Genres">
                  {(slide.items ?? []).map((item) => <span key={item.id}>{item.name}</span>)}
                </div>
              )}
            </div>
          )}

          {GEO_IDS.has(slide.id) && (
            <div className={slide.id === 'geography' ? 'srw2-geo' : 'srw2-stack'}>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
              <StatsList stats={slide.stats} />
              {slide.id === 'geography' && slide.items?.length ? (
                <div className="srw2-geo-list" aria-label="Cities">
                  {slide.items.map((item) => <span key={item.id}>{item.name}</span>)}
                </div>
              ) : (
                <ItemList items={slide.items} large={slide.id === 'community-artists' || slide.id === 'artist-variety'} />
              )}
            </div>
          )}

          {slide.id === 'month' && (
            <div>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
              <div className="srw2-months" role="img" aria-label="Shows by month">
                {(slide.chart ?? Array(12).fill(0)).map((value, i) => (
                  <div key={`${MONTH_SHORT[i]}-${i}`}>
                    <b
                      className={i > cutoffMonth ? 'future' : undefined}
                      style={{ height: `${Math.max(4, (Number(value) / maxMonth) * 100)}%` }}
                    />
                    <small>{MONTH_SHORT[i]}</small>
                  </div>
                ))}
              </div>
              <StatsList stats={slide.stats} />
            </div>
          )}

          {slide.id === 'personality' && (
            <div className="srw2-personality">
              <div className="srw2-badge">Concert personality</div>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
              <div className="srw2-personality-mark" aria-hidden="true">♪</div>
            </div>
          )}

          {PROMPT_IDS.has(slide.id) && (
            <div className="srw2-prompt">
              <div className="srw2-prompt-mark" aria-hidden="true">
                {slide.id === 'dream' || slide.id === 'discovery' ? '◎' : slide.id === 'memory' ? '◈' : '→'}
              </div>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
            </div>
          )}

          {quizIndex >= 0 && (
            <div>
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
              <div className="srw2-options" role="listbox" aria-label={slide.headline}>
                {(slide.items ?? quiz[quizIndex]?.answers.map((name, j) => ({ id: String(j), name })) ?? []).map((item, answerIndex) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    className="srw2-option"
                    aria-selected={quizAnswers[quizIndex] === answerIndex}
                    aria-pressed={quizAnswers[quizIndex] === answerIndex}
                    onClick={() => onQuizAnswer?.(quizIndex, answerIndex)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {slide.id === 'summary' && (
            <div className="srw2-summary">
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              <p>{slide.body}</p>
              <StatsList stats={slide.stats} />
              <button type="button" className="srw2-secondary" style={{ marginTop: 18 }} disabled={busy} onClick={() => void share()}>
                Share my Rewind
              </button>
              <button
                type="button"
                className="srw2-secondary"
                style={{ marginTop: 10 }}
                onClick={() => setIndex(0)}
              >
                Replay
              </button>
            </div>
          )}

          {!HANDLED_IDS.has(slide.id) && quizIndex < 0 && (
            <div className="srw2-stack">
              <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
              {slide.image ? (
                <div className="srw2-poster" style={{ minHeight: 240, marginTop: 16 }}>
                  <img src={slide.image} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  <div className="srw2-poster-copy"><p>{slide.body}</p></div>
                </div>
              ) : (
                <p>{slide.body}</p>
              )}
              <StatsList stats={slide.stats} />
              <ItemList items={slide.items} />
              {slide.quote ? <blockquote className="srw2-quote">{slide.quote}</blockquote> : null}
            </div>
          )}

          <div className="srw2-status" role="status">{status}</div>
        </main>

        <footer className="srw2-bottom">
          <button
            type="button"
            className="srw2-primary"
            disabled={busy || (quizIndex >= 0 && !canAdvanceQuiz)}
            onClick={next}
          >
            {index === 0 ? 'Let’s rewind →' : index >= slides.length - 1 ? finishLabel : 'Continue →'}
          </button>
          <div className="srw2-nav">
            <button type="button" onClick={back} disabled={index === 0}>Back</button>
            {mode === 'community' && index < slides.length - 1 && quizIndex < 0 ? (
              <button type="button" onClick={() => setIndex((i) => Math.min(i + 1, slides.length - 1))}>
                Skip for now
              </button>
            ) : null}
            <span>{String(index + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}</span>
          </div>
        </footer>
      </div>
    </section>
  );
}

function StatsList({ stats }: { stats?: Slide['stats'] }) {
  if (!stats?.length) return null;
  return (
    <ul className="srw2-stats">
      {stats.map((stat) => (
        <li key={`${stat.label}-${stat.value}`}>
          <span>{stat.label}</span>
          <strong>{stat.value}</strong>
        </li>
      ))}
    </ul>
  );
}

function ItemList({ items, large = false }: { items?: Named[]; large?: boolean }) {
  if (!items?.length) return null;
  return (
    <ul className={`srw2-items${large ? ' srw2-items--large' : ''}`}>
      {items.slice(0, 5).map((item, i) => (
        <li key={item.id}>
          <span className="srw2-rank">{String(i + 1).padStart(2, '0')}</span>
          {item.image ? (
            <img src={item.image} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
          ) : null}
          <strong>{item.name}</strong>
        </li>
      ))}
    </ul>
  );
}

function PosterSlide({
  slide,
  headingRef,
}: {
  slide: Slide;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const ticket = slide.id === 'venue';
  return (
    <div>
      <div className={ticket ? 'srw2-ticket' : 'srw2-poster'}>
        {slide.image ? (
          <img src={slide.image} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        ) : null}
        <div className={ticket ? 'srw2-ticket-copy' : 'srw2-poster-copy'}>
          <h1 ref={headingRef} tabIndex={-1}>{slide.headline}</h1>
          <p>{slide.body}</p>
          {slide.quote ? <blockquote className="srw2-quote">{slide.quote}</blockquote> : null}
        </div>
      </div>
      <StatsList stats={slide.stats} />
      <ItemList items={slide.items} />
    </div>
  );
}
