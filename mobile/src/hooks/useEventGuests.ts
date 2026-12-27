import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { loadEventGuests, type EventGuest } from '@synth/shared';
import { supabase } from '../integrations/supabase/client';

/**
 * Guest list for one event. `guests` is null until the first load finishes, and after a failed load.
 * Reloads whenever the screen comes back into view, so someone you just blocked or befriended is up to date.
 */
export function useEventGuests(eventId: string | undefined, viewerId: string | null) {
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
            console.warn('[event] guest list failed', error);
            if (request !== latestRequest.current) return;
            setGuests(null);
            setFailed(true);
        }
    }, [eventId, viewerId, key]);

    useEffect(() => {
        setGuests(null);
    }, [eventId, viewerId]);

    useFocusEffect(
        useCallback(() => {
            void load();
            return () => {
                latestRequest.current++; // drop an answer that arrives after leaving the screen
            };
        }, [load])
    );

    return { guests, failed, reload: load };
}
