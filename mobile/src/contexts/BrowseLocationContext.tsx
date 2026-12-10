import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentLatLng, reverseGeocode, geocodeCity, type LatLng } from '../services/locationService';
import { supabase } from '../integrations/supabase/client';
import { resolveLocation } from '@synth/shared';

/**
 * Shared "what location am I browsing" for Discover + Home feed.
 *
 * Deliberately NOT persisted to `public.users.location_city/location_state/
 * latitude/longitude` - those are profile identity fields (edited in
 * profile-edit.tsx, read by passportService.ts's home-city hint). Writing a
 * temporary browse pick there would silently corrupt the user's real home
 * city. This stores on-device only.
 */

export const BROWSE_LOCATION_STORAGE_KEY = '@synth/browseLocation';
const STORAGE_KEY = BROWSE_LOCATION_STORAGE_KEY;
// Same default as web (BrowseLocationContext) and the feed RPC.
const DEFAULT_RADIUS_MILES = 50;

interface StoredBrowseLocation {
  coords: LatLng;
  label: string;
  radiusMiles: number;
}

interface BrowseLocationContextValue {
  coords: LatLng | null;
  label: string;
  radiusMiles: number;
  /** True when the user picked a location manually, false when using live GPS. */
  isManual: boolean;
  /** True only during the initial resolve (stored value or first GPS fetch). */
  loading: boolean;
  setManualLocation: (coords: LatLng, label: string, radiusMiles: number) => void;
  resetToCurrentLocation: () => void;
}

const BrowseLocationContext = createContext<BrowseLocationContextValue>({
  coords: null,
  label: 'Your location',
  radiusMiles: DEFAULT_RADIUS_MILES,
  isManual: false,
  loading: true,
  setManualLocation: () => {},
  resetToCurrentLocation: () => {},
});

async function fetchProfileLocation(): Promise<{ coords: LatLng; label: string } | null> {
  try {
    const userId = (await supabase.auth.getSession()).data.session?.user?.id;
    if (!userId) return null;
    const { data: row } = await supabase
      .from('users')
      .select('latitude, longitude, location_city')
      .eq('user_id', userId)
      .maybeSingle();
    const label = row?.location_city || 'Home city';
    if (row?.latitude != null && row?.longitude != null) {
      return { coords: { latitude: Number(row.latitude), longitude: Number(row.longitude) }, label };
    }
    const coords = row?.location_city ? await geocodeCity(row.location_city) : null;
    return coords ? { coords, label } : null;
  } catch {
    return null;
  }
}

/**
 * `enabled` stays false until the user is signed in and past onboarding, so the iOS
 * location prompt never fires cold on the sign-in screen.
 */
export function BrowseLocationProvider({ children, enabled = true }: { children: React.ReactNode; enabled?: boolean }) {
  const [coords, setCoords] = useState<LatLng | null>(null);
  const [label, setLabel] = useState('Your location');
  const [radiusMiles, setRadiusMiles] = useState(DEFAULT_RADIUS_MILES);
  const [isManual, setIsManual] = useState(false);
  const [loading, setLoading] = useState(true);
  const initialized = useRef(false);

  // Signed out: forget this user's location so the next account starts fresh.
  useEffect(() => {
    if (enabled) return;
    initialized.current = false;
    setCoords(null);
    setLabel('Your location');
    setIsManual(false);
    setLoading(true);
  }, [enabled]);

  const fetchGpsLocation = useCallback(async () => {
    const live = await getCurrentLatLng();
    // Precedence here is trivially "live or nothing" (expo-location's own
    // last-known-position fast path already covers the "cached" tier) - routed
    // through resolveLocation so the decision stays defined in one shared
    // place with web's BrowseLocationContext.
    const resolved = resolveLocation({ live });
    if (!resolved) {
      // GPS denied/off: fall back to the profile's home city (same as web), not "anywhere".
      const home = await fetchProfileLocation();
      setCoords(home?.coords ?? null);
      setLabel(home?.label ?? 'Your location');
      return;
    }
    setCoords(resolved);
    const geo = await reverseGeocode(resolved.latitude, resolved.longitude);
    setLabel(geo ?? 'Current location');
  }, []);

  useEffect(() => {
    if (!enabled || initialized.current) return;
    initialized.current = true;

    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const stored: StoredBrowseLocation = JSON.parse(raw);
          if (stored?.coords) {
            setCoords(stored.coords);
            setLabel(stored.label ?? 'Custom location');
            setRadiusMiles(stored.radiusMiles ?? DEFAULT_RADIUS_MILES);
            setIsManual(true);
            setLoading(false);
            return;
          }
        }
      } catch (err) {
        console.error('[BrowseLocationContext] failed to read stored location', err);
      }
      // No manual override stored - fall back to live GPS (today's default behavior).
      await fetchGpsLocation();
      setLoading(false);
    })();
  }, [enabled, fetchGpsLocation]);

  const setManualLocation = useCallback((newCoords: LatLng, newLabel: string, newRadiusMiles: number) => {
    setCoords(newCoords);
    setLabel(newLabel);
    setRadiusMiles(newRadiusMiles);
    setIsManual(true);
    const toStore: StoredBrowseLocation = { coords: newCoords, label: newLabel, radiusMiles: newRadiusMiles };
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(toStore)).catch(err => {
      console.error('[BrowseLocationContext] failed to persist location', err);
    });
  }, []);

  const resetToCurrentLocation = useCallback(() => {
    setIsManual(false);
    setLoading(true);
    AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
    void fetchGpsLocation().finally(() => setLoading(false));
  }, [fetchGpsLocation]);

  return (
    <BrowseLocationContext.Provider
      value={{ coords, label, radiusMiles, isManual, loading, setManualLocation, resetToCurrentLocation }}
    >
      {children}
    </BrowseLocationContext.Provider>
  );
}

export function useBrowseLocation() {
  return useContext(BrowseLocationContext);
}
