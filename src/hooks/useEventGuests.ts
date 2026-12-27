import { useCallback, useEffect, useRef, useState } from 'react';
import { loadEventGuests, type EventGuest } from '@synth/shared';
import { supabase } from '@/integrations/supabase/client';

/** Guest list for one event. `guests` is null until the first load finishes, and after a failed load. */
export function useEventGuests(eventId: string | undefined, viewerId: string | undefined, enabled: boolean) {
  const [guests, setGuests] = useState<EventGuest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const latestRequest = useRef(0);
  const key = `${eventId}|${viewerId}`;
  const currentKey = useRef(key);
  currentKey.current = key;

  const load = useCallback(async () => {
    if (currentKey.current !== key) return; // an RSVP saved after moving to another event
    const request = ++latestRequest.current;
    if (!eventId || !viewerId) return;
    setFailed(false);
    try {
      const next = await loadEventGuests(supabase, eventId, viewerId);
      if (request === latestRequest.current) setGuests(next);
    } catch (error) {
      console.error('Error loading event guests:', error);
      if (request !== latestRequest.current) return;
      setGuests(null);
      setFailed(true);
    }
  }, [eventId, viewerId, key]);

  useEffect(() => {
    if (!enabled) return;
    setGuests(null);
    void load();
    return () => {
      latestRequest.current++; // drop an answer that arrives after the event changed or closed
    };
  }, [enabled, load]);

  return { guests, failed, reload: load };
}
