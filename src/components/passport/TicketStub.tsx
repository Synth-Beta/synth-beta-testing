/**
 * "Review posted" moment: the show drops into your passport as a ticket stub, holds, then lifts away.
 * Call showTicketStub({ artist, venue, date }) from anywhere; <TicketStubHost /> is mounted once in App.
 */
import { useEffect, useState } from 'react';
import './TicketStub.css';

export type TicketStubData = { artist: string; venue?: string; date?: string };
type Shown = TicketStubData & { id: number; leaving: boolean };

let listener: ((t: TicketStubData) => void) | null = null;
let nextId = 1;

/** Long enough to read the stub; tapping it dismisses sooner. */
const HOLD_MS = 2200;
const EXIT_MS = 220;

export function showTicketStub(data: TicketStubData) {
  listener?.(data);
}

function formatShowDate(value?: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function TicketStubHost() {
  const [stub, setStub] = useState<Shown | null>(null);

  useEffect(() => {
    listener = (t) => setStub({ ...t, id: nextId++, leaving: false });
    return () => {
      listener = null;
    };
  }, []);

  useEffect(() => {
    if (!stub || stub.leaving) return;
    const t = setTimeout(() => setStub((s) => (s ? { ...s, leaving: true } : s)), HOLD_MS);
    return () => clearTimeout(t);
  }, [stub]);

  useEffect(() => {
    if (!stub?.leaving) return;
    const t = setTimeout(() => setStub(null), EXIT_MS);
    return () => clearTimeout(t);
  }, [stub]);

  if (!stub) return null;
  const date = formatShowDate(stub.date);
  return (
    <div className="ticket-stub-layer" role="status" aria-live="polite">
      <button
        key={stub.id}
        type="button"
        className={`ticket-stub${stub.leaving ? ' ticket-stub--leaving' : ''}`}
        onClick={() => setStub((s) => (s ? { ...s, leaving: true } : s))}
        aria-label={`Review posted for ${stub.artist}. Added to your passport.`}
      >
        <span className="ticket-stub__label">Added to your passport</span>
        <span className="ticket-stub__artist">{stub.artist}</span>
        {stub.venue || date ? (
          <span className="ticket-stub__meta">{[stub.venue, date].filter(Boolean).join(' · ')}</span>
        ) : null}
        <span className="ticket-stub__tear" aria-hidden="true" />
        <span className="ticket-stub__admit">Review posted</span>
      </button>
    </div>
  );
}
