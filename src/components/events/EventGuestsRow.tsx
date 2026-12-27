import { ChevronRight, Users } from 'lucide-react';
import { filterGuests, groupGuests, guestCountsLabel, guestDisplayName, guestFriendsLabel, sortGuests, type EventGuest } from '@synth/shared';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

interface EventGuestsRowProps {
  guests: EventGuest[] | null;
  failed: boolean;
  onOpen: () => void;
  onRetry: () => void;
}

/** Event page entry point to the guest list: friend faces, then "3 going · 12 interested". */
export function EventGuestsRow({ guests, failed, onOpen, onRetry }: EventGuestsRowProps) {
  const friends = sortGuests(filterGuests(guests ?? [], 'friends'));
  const friendsLabel = guestFriendsLabel(guests ?? []);
  const title = guests ? guestCountsLabel(groupGuests(guests)) : failed ? "Couldn't load the guest list" : 'Loading guest list…';
  const subtitle = failed
    ? 'Tap to try again'
    : !guests
      ? ' '
    : guests.length === 0
      ? 'No one yet. Be the first!'
      : friendsLabel ?? 'See who';

  return (
    <button
      type="button"
      data-testid="event-guests-row"
      onClick={failed ? onRetry : onOpen}
      disabled={!guests && !failed}
      className="w-full text-left flex items-center gap-3 mb-4 transition-colors bg-[color:var(--neutral-0)] enabled:hover:bg-[color:var(--neutral-100)]"
      style={{
        borderRadius: 'var(--radius-corner, 10px)',
        border: '1px solid var(--neutral-200)',
        padding: 'var(--spacing-small, 12px)',
        fontFamily: 'var(--font-family)',
      }}
    >
      {friends.length > 0 ? (
        <span className="flex -space-x-3 flex-shrink-0" aria-hidden="true">
          {friends.slice(0, 3).map((friend) => (
            <Avatar key={friend.user_id} className="w-9 h-9 border-2 border-[color:var(--neutral-0)]">
              {friend.avatar_url ? <AvatarImage src={friend.avatar_url} alt="" /> : null}
              <AvatarFallback className="bg-[var(--brand-pink-050)] text-[color:var(--neutral-900)]">
                {guestDisplayName(friend).charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          ))}
        </span>
      ) : (
        <Users size={24} aria-hidden="true" style={{ color: 'var(--neutral-600)', flexShrink: 0 }} />
      )}
      <span className="flex-1 min-w-0">
        <span className="block font-semibold" style={{ color: 'var(--neutral-900)', fontSize: 'var(--typography-meta-size, 16px)' }}>
          {title}
        </span>
        <span className="block text-sm truncate" style={{ color: 'var(--neutral-600)' }}>
          {subtitle}
        </span>
      </span>
      <ChevronRight size={18} aria-hidden="true" style={{ color: 'var(--neutral-600)', flexShrink: 0 }} />
    </button>
  );
}
