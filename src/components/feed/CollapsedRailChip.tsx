import { useEffect, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import type { FriendSuggestion } from './FriendSuggestionsRail';
import './CollapsedRailChip.css';

/**
 * Once "People you may know" scrolls up out of view, it folds into a small avatar chip that
 * stays pinned at the top of the feed; tapping it scrolls back to the rail.
 */
export function CollapsedRailChip({
  rail,
  suggestions,
}: {
  rail: HTMLElement | null;
  suggestions: FriendSuggestion[];
}) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = rail;
    if (!el) {
      setShown(false);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        // Only when the rail is above the viewport (scrolled past), not when it is still below.
        const top = entry.rootBounds?.top ?? 0;
        setShown(!entry.isIntersecting && entry.boundingClientRect.bottom < top + 80);
      },
      { rootMargin: '-64px 0px 0px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rail]);

  const faces = suggestions.slice(0, 3);
  if (faces.length === 0) return null;

  return (
    <div className="rail-chip-dock" aria-hidden={!shown}>
      <button
        type="button"
        tabIndex={shown ? 0 : -1}
        className={`rail-chip${shown ? ' rail-chip--shown' : ''}`}
        onClick={() => rail?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
      >
        <span className="rail-chip__faces">
          {faces.map((s) =>
            s.avatar_url ? (
              <img key={s.user_id} src={s.avatar_url} alt="" />
            ) : (
              <span key={s.user_id} className="rail-chip__initial">
                {s.name.trim().charAt(0).toUpperCase()}
              </span>
            ),
          )}
        </span>
        People you may know
        <ChevronUp size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
