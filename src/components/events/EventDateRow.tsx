import { showDate } from '@synth/shared';
import React from 'react';
import { ChevronRight } from 'lucide-react';

interface EventDateRowProps {
  eventDate: string;
  /** Main line: the venue on an artist page, the artist on a venue page. */
  title: string;
  /** Second line, e.g. "Brooklyn, NY" or a tour name. */
  subtitle?: string;
  onClick: () => void;
}

/**
 * One show as a tour-date line: date stub, room, city. Used on artist and venue
 * pages, where a full event card per show would repeat the same photo.
 */
export function EventDateRow({ eventDate, title, subtitle, onClick }: EventDateRowProps) {
  const d = showDate(eventDate);
  const valid = !!d && Number.isFinite(d.getTime());
  const year = valid && d!.getFullYear() !== new Date().getFullYear() ? String(d!.getFullYear()) : null;
  const meta = [valid ? d!.toLocaleDateString('en-US', { weekday: 'short' }) : null, subtitle, year]
    .filter(Boolean)
    .join(' · ');

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${title}${valid ? `, ${d!.toDateString()}` : ''}`}
      className="event-date-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        width: '100%',
        minHeight: 64,
        padding: '8px 0',
        background: 'none',
        border: 'none',
        textAlign: 'left',
        cursor: 'pointer',
        color: 'inherit',
      }}
    >
      <span style={{ width: 48, flex: '0 0 48px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.05em', color: 'var(--brand-pink-500)' }}>
          {valid ? d!.toLocaleDateString('en-US', { month: 'short' }).toUpperCase() : 'TBA'}
        </span>
        {valid ? (
          <span style={{ fontSize: 24, lineHeight: '28px', fontWeight: 600, color: 'var(--neutral-900)', fontVariantNumeric: 'tabular-nums' }}>
            {d!.getDate()}
          </span>
        ) : null}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 16, fontWeight: 600, color: 'var(--neutral-900)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {title || 'Venue TBA'}
        </span>
        {meta ? (
          <span style={{ display: 'block', marginTop: 2, fontSize: 14, color: 'var(--neutral-600)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {meta}
          </span>
        ) : null}
      </span>
      <ChevronRight size={18} aria-hidden style={{ color: 'var(--neutral-400)', flex: '0 0 auto' }} />
    </button>
  );
}
