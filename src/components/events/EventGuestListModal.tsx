import { useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { filterGuests, groupGuests, guestDisplayName, type EventGuest, type GuestScope } from '@synth/shared';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** Rows drawn at once per group; the rest stay one labelled tap away. */
const BATCH = 100;

interface EventGuestListModalProps {
  isOpen: boolean;
  onClose: () => void;
  guests: EventGuest[] | null;
  failed: boolean;
  onRetry: () => void;
  onOpenProfile: (userId: string) => void;
}

export function GuestRow({ guest, onOpenProfile }: { guest: EventGuest; onOpenProfile: (userId: string) => void }) {
  const name = guestDisplayName(guest);
  return (
    <button
      type="button"
      onClick={() => onOpenProfile(guest.user_id)}
      className="flex items-center gap-3 py-2 px-1 w-full text-left rounded-lg transition-colors hover:bg-[color:var(--neutral-100)]"
    >
      <Avatar className="w-11 h-11 flex-shrink-0">
        {guest.avatar_url ? <AvatarImage src={guest.avatar_url} alt="" /> : null}
        <AvatarFallback className="bg-[var(--brand-pink-050)] text-[color:var(--neutral-900)]">
          {name.charAt(0).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold truncate" style={{ color: 'var(--neutral-900)' }}>
          {name}
          {guest.isSelf ? ' (you)' : ''}
        </span>
        <span className="block text-sm truncate" style={{ color: 'var(--neutral-600)' }}>
          {[guest.username ? `@${guest.username}` : null, guest.isFriend ? 'Friend' : null].filter(Boolean).join(' · ')}
        </span>
      </span>
      <ChevronRight size={18} aria-hidden="true" style={{ color: 'var(--neutral-600)', flexShrink: 0 }} />
    </button>
  );
}

function GuestGroup({ title, guests, onOpenProfile }: { title: string; guests: EventGuest[]; onOpenProfile: (userId: string) => void }) {
  const [shown, setShown] = useState(BATCH);
  const left = guests.length - shown;
  return (
    <section aria-label={title} className="mb-4">
      <h3 className="font-semibold text-sm py-1" style={{ color: 'var(--neutral-600)' }}>
        {title} ({guests.length})
      </h3>
      {guests.length === 0 ? (
        <p className="text-sm py-2 px-1" style={{ color: 'var(--neutral-600)' }}>No one yet</p>
      ) : (
        guests.slice(0, shown).map((guest) => <GuestRow key={guest.user_id} guest={guest} onOpenProfile={onOpenProfile} />)
      )}
      {left > 0 && (
        <Button type="button" variant="ghost" className="w-full" onClick={() => setShown(shown + BATCH)}>
          Show more ({left} left)
        </Button>
      )}
    </section>
  );
}

export function EventGuestListModal({ isOpen, onClose, guests, failed, onRetry, onOpenProfile }: EventGuestListModalProps) {
  const [scope, setScope] = useState<GuestScope>('everyone');

  const renderScope = (value: GuestScope) => {
    const { going, interested } = groupGuests(guests ?? [], value);
    if (going.length + interested.length === 0) {
      return (
        <p className="text-center py-8" style={{ color: 'var(--neutral-600)' }}>
          {value === 'friends' ? 'None of your friends are on the list yet.' : 'No one is on the list yet. Be the first!'}
        </p>
      );
    }
    return (
      <>
        <GuestGroup title="Going" guests={going} onOpenProfile={onOpenProfile} />
        <GuestGroup title="Interested" guests={interested} onOpenProfile={onOpenProfile} />
      </>
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="p-0"
        hideCloseButton={true}
        // DialogContent adds its own hidden "Dialog" title, which would win as the name.
        aria-label="Guest list"
        aria-labelledby={undefined}
        aria-describedby={undefined}
        style={{ height: 'min(80vh, 640px)', maxWidth: 480 }}
      >
        <h2 className="px-5 pt-5 pr-16 font-semibold" style={{ fontSize: 'var(--typography-body-size, 18px)', color: 'var(--neutral-900)' }}>
          Guest list
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close guest list"
          className="absolute top-2 right-2 flex items-center justify-center w-11 h-11"
          style={{ color: 'var(--neutral-900)' }}
        >
          <X size={24} aria-hidden="true" />
        </button>

        {failed ? (
          <div className="flex flex-col items-center gap-3 px-5 py-8" role="alert">
            <p style={{ color: 'var(--neutral-900)' }}>Couldn't load the guest list.</p>
            <Button type="button" variant="outline" onClick={onRetry}>Try again</Button>
          </div>
        ) : !guests ? (
          <p className="text-center py-8" role="status" style={{ color: 'var(--neutral-600)' }}>Loading…</p>
        ) : (
          <Tabs value={scope} onValueChange={(value) => setScope(value as GuestScope)} className="flex-1 flex flex-col min-h-0">
            <TabsList className="grid grid-cols-2 mx-5 mt-2">
              <TabsTrigger value="friends">Friends ({filterGuests(guests, 'friends').length})</TabsTrigger>
              <TabsTrigger value="everyone">Everyone ({guests.length})</TabsTrigger>
            </TabsList>
            <div className="flex-1 overflow-y-auto min-h-0 px-5 py-3">
              <TabsContent value="friends" className="mt-0">{renderScope('friends')}</TabsContent>
              <TabsContent value="everyone" className="mt-0">{renderScope('everyone')}</TabsContent>
            </div>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
