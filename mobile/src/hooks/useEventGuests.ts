import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { loadEventGuests, type EventGuest } from '@synth/shared';
import { supabase } from '../integrations/supabase/client';

/**
 * Guest list for one event. `guests` is null until the first load finishes, and after a failed load.
 * Reloads whenever the screen comes back into view, so someone you just blocked or befriended is up to date.
 */
export function useEventGuests(eventId: string | undefined, viewerId: string | null) {
    const key = `${eventId}|${viewerId}`;
    // Tagged with its event and viewer, so one event's list or error is never shown on another.
    const [result, setResult] = useState<{ key: string; guests: EventGuest[] | null } | null>(null);
    const latestRequest = useRef(0);
    const currentKey = useRef(key);
    currentKey.current = key;

    const load = useCallback(async () => {
        if (currentKey.current !== key) return; // an RSVP saved after moving to another event
        const request = ++latestRequest.current;
        if (!eventId || !viewerId) return;
        setResult((previous) => (previous?.guests ? previous : null)); // a retry shows loading, a refresh keeps the list
        let guests: EventGuest[] | null = null;
        try {
            guests = await loadEventGuests(supabase, eventId, viewerId);
        } catch (error) {
            console.warn('[event] guest list failed', error);
        }
        if (request === latestRequest.current) setResult({ key, guests });
    }, [eventId, viewerId, key]);

    useFocusEffect(
        useCallback(() => {
            void load();
            return () => {
                latestRequest.current++; // drop an answer that arrives after leaving the screen
            };
        }, [load])
    );

    const current = result?.key === key ? result : null;
    return { guests: current?.guests ?? null, failed: current !== null && current.guests === null, reload: load };
}
