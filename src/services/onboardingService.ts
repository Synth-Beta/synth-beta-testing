import { supabase } from '@/integrations/supabase/client';
import { ensurePublicUserProfile } from '@/services/publicUserRecoveryService';
import { searchArtistsFuzzy, ageColumnsFromBirthday } from '@synth/shared';

export interface OnboardingStatus {
  onboarding_completed: boolean;
  onboarding_skipped: boolean;
  tour_completed: boolean;
}

export interface ArtistOption {
  id: string;
  name: string;
  image_url?: string | null;
}

export interface ProfileSetupData {
  name?: string;
  username?: string;
  location_city?: string;
  birthday?: string;
  gender?: string;
  bio?: string;
  avatar_url?: string;
  acquisition_source?: string | null;
  other_acquisition_source?: string | null;
  contact_email?: string | null;
}

export class OnboardingService {
  /**
   * Minimum artist follows required to finish onboarding. Mirrors MIN_ARTISTS in
   * mobile/app/(onboarding)/artists.tsx so the same account faces the same requirement
   * whichever platform it signs up on — the two diverging is what produced completed
   * users with zero artist signal.
   */
  // 1 to finish (3 blocked people at the last step); the copy still recommends 3+.
  static readonly MIN_ARTIST_FOLLOWS = 1;

  /**
   * Counts follows already on record, so progress carries across platforms and sessions:
   * someone who followed two artists on mobile only needs one more on web.
   */
  static async countArtistFollows(userId: string): Promise<number> {
    const { count, error } = await supabase
      .from('artist_follows')
      .select('artist_id', { count: 'exact', head: true })
      .eq('user_id', userId);

    if (error) throw error;
    return count ?? 0;
  }

  /**
   * Suggested artists for the follow step. Mirrors mobile's ArtistService.getSuggestedArtists:
   * `artists` has no `popularity` column, and num_upcoming_events is the closest real
   * signal for "worth suggesting" in a concert app.
   *
   * Throws rather than returning [] on error. An empty list and a failed query mean very
   * different things once a minimum is enforced, and swallowing the difference is exactly
   * what let a broken query lock users out of the mobile app.
   */
  /**
   * Artist step list from onboarding_suggested_artists: the user's streaming top artists,
   * then artists playing near them, then nationally.
   * Falls back to getSuggestedArtists if the RPC is missing or fails, so the step always
   * has something to browse. Callers must not auto-follow these — only explicit picks.
   */
  static async getOnboardingSuggestions(limit = 12): Promise<(ArtistOption & { preselected?: boolean })[]> {
    // Same 6s cap as mobile: a cold call took 1.6-3.4s on 2026-12-21 and used to hit the
    // statement timeout, which left the follow modal empty with no artists to pick.
    const timedOut = { data: null, error: { message: 'timed out after 6s' } };
    const { data, error } = await Promise.race([
      supabase.rpc('onboarding_suggested_artists', { p_limit: limit }),
      new Promise<typeof timedOut>((resolve) => setTimeout(() => resolve(timedOut), 6000)),
    ]);
    if (!error && Array.isArray(data) && data.length > 0) return data;
    if (error) console.warn('onboarding_suggested_artists failed, using fallback:', error.message);
    return OnboardingService.getSuggestedArtists(limit);
  }

  static async getSuggestedArtists(limit = 24): Promise<ArtistOption[]> {
    const { data, error } = await supabase
      .from('artists')
      .select('id, name, image_url')
      // Matches the partial index (WHERE image_url IS NOT NULL); without it this seq-scanned
      // 75k artists (4.8s cold, 2026-12-21).
      .not('image_url', 'is', null)
      .order('num_upcoming_events', { ascending: false, nullsFirst: false })
      .limit(limit);

    if (error) throw error;
    return data ?? [];
  }

  static async searchArtists(query: string, limit = 24): Promise<ArtistOption[]> {
    const rows = await searchArtistsFuzzy(supabase, query, limit);
    return rows.map(row => ({
      id: row.id,
      name: row.name,
      image_url: row.image_url,
    }));
  }

  /**
   * Check the onboarding status for a user
   */
  static async checkOnboardingStatus(userId: string): Promise<OnboardingStatus | null> {
    try {
      // Try to get onboarding fields, but handle gracefully if they don't exist
      const { data, error } = await supabase
        .from('users')
        .select('onboarding_completed, onboarding_skipped, tour_completed')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        // If columns don't exist, return default values
        if (error.code === '42703' || error.message?.includes('does not exist')) {
          console.warn('Onboarding columns not found in users table, returning defaults');
          return {
            onboarding_completed: false,
            onboarding_skipped: false,
            tour_completed: false,
          };
        }
        throw error;
      }

      // No row yet (new user): return defaults without logging noisy "no rows" errors.
      if (!data) {
        return {
          onboarding_completed: false,
          onboarding_skipped: false,
          tour_completed: false,
        };
      }

      // If data exists but fields are null, return defaults
      return {
        onboarding_completed: data?.onboarding_completed ?? false,
        onboarding_skipped: data?.onboarding_skipped ?? false,
        tour_completed: data?.tour_completed ?? false,
      };
    } catch (error) {
      console.error('Error checking onboarding status:', error);
      // Return null, NOT a defaulted "not onboarded" status. Callers treat
      // onboarding_completed:false as "send them through onboarding", so defaulting on a
      // transient network error threw already-onboarded users back into the wizard.
      // MainApp guards on `if (status)`, so null correctly means "unknown, change nothing".
      return null;
    }
  }

  /**
   * Save profile setup data (Step 1)
   */
  /**
   * Best-effort partial save of what the user has typed so far, so abandoning web
   * onboarding half-finished does not mean retyping everything on mobile. Mobile's
   * loadProfileDraft() already reads exactly these columns, so a draft written here shows
   * up prefilled there with no mobile change at all.
   *
   * `name` and a format-valid `username` are saved too, so a user who leaves right after the
   * first fields keeps them. A taken username fails the unique constraint; that is retried
   * without it so the rest of the draft still saves.
   *
   * Never throws and never blocks the form — a failed draft save just means no prefill.
   */
  static async saveProfileDraft(
    userId: string,
    draft: Pick<
      ProfileSetupData,
      'name' | 'username' | 'location_city' | 'birthday' | 'gender' | 'bio' | 'acquisition_source' | 'other_acquisition_source' | 'contact_email'
    >
  ): Promise<void> {
    const update: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(draft)) {
      if (typeof value === 'string' && value.trim() !== '') {
        update[key] = value.trim();
      }
    }
    // The draft skips the final age check, so never store a birthday under 13 from it.
    if (typeof update.birthday === 'string') {
      const born = new Date(`${update.birthday}T00:00:00`);
      const cutoff = new Date();
      cutoff.setFullYear(cutoff.getFullYear() - 13);
      // 2000-02-31 parses as Mar 2, so the day must survive the round trip.
      const realDay = !Number.isNaN(born.getTime()) && born.getDate() === Number(update.birthday.slice(8, 10));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(update.birthday) || !realDay || born > cutoff) delete update.birthday;
    }
    if (Object.keys(update).length === 0) return;

    update.updated_at = new Date().toISOString();

    try {
      if (typeof update.username === 'string') update.username = update.username.toLowerCase();
      let { error } = await supabase.from('users').update(update).eq('user_id', userId);
      if (error && error.code === '23505' && 'username' in update) {
        const { username: _taken, ...rest } = update;
        ({ error } = await supabase.from('users').update(rest).eq('user_id', userId));
      }
      if (error) console.warn('saveProfileDraft: could not persist draft:', error.message);
    } catch (error) {
      console.warn('saveProfileDraft: could not persist draft:', error);
    }
  }

  static async saveProfileSetup(userId: string, data: ProfileSetupData): Promise<boolean> {
    try {
      // Ensure user exists in public.users before updating (row may not exist for new users)
      await OnboardingService.ensureUserExists(userId);

      // Build update object with only fields that exist
      const updateData: any = {
        updated_at: new Date().toISOString(),
      };

      // Only include fields that are provided and exist in the schema
      if (data.name !== undefined) {
        updateData.name = String(data.name).trim();
      }
      if (data.username !== undefined) {
        // Username should be lowercase and trimmed, stored as TEXT
        updateData.username = String(data.username).toLowerCase().trim();
      }
      if (data.birthday !== undefined) {
        updateData.birthday = data.birthday;
        
        // Same age columns as iOS (@synth/shared): self-declared, minors get parental controls.
        if (data.birthday) Object.assign(updateData, ageColumnsFromBirthday(data.birthday));
      }
      if (data.gender !== undefined) updateData.gender = data.gender;
      if (data.bio !== undefined) updateData.bio = data.bio;
      if (data.avatar_url !== undefined) updateData.avatar_url = data.avatar_url;
      
      // Handle location_city gracefully if column doesn't exist
      if (data.location_city !== undefined) {
        updateData.location_city = data.location_city;
      }
      if (data.acquisition_source !== undefined) {
        updateData.acquisition_source = data.acquisition_source;
      }
      if (data.other_acquisition_source !== undefined) {
        updateData.other_acquisition_source = data.other_acquisition_source;
      }
      if (data.contact_email !== undefined) {
        updateData.contact_email = data.contact_email;
      }

      // UPDATE, not upsert. `upsert` compiles to INSERT ... ON CONFLICT DO UPDATE, and
      // Postgres validates NOT NULL on the proposed insert tuple before it arbitrates the
      // conflict - so a payload missing users.name or users.username failed 23502 even
      // though the row always exists (ensureUserExists ran above).
      const { data: updated, error } = await supabase
        .from('users')
        .update(updateData)
        .eq('user_id', userId)
        .select('user_id');

      if (error) {
        // There used to be a retry here that re-ran the update WITHOUT username,
        // location_city, acquisition_source, other_acquisition_source and contact_email,
        // and then returned true. Every one of those columns exists in production, so the
        // retry could only ever fire on an unrelated error - and when it did, it silently
        // discarded mandatory answers, wrote a half-filled row, and reported success to a
        // caller that had no way to know. Fail loudly instead.
        // Throw the original error so its code survives: the caller turns it into a
        // clear message (describeProfileSaveError) and logs the code. Wrapping it, or
        // returning false, showed users a generic error they retried until they quit.
        throw error;
      }
      // RLS blocks an update silently (no error, 0 rows): don't report a save that didn't happen.
      if (!updated?.length) throw new Error('users profile save: no rows updated');

      return true;
    } catch (error: any) {
      console.error('Error saving profile setup:', error);
      throw error;
    }
  }

  /**
   * Targeted update for the existing-user "contact email required" retrofit gate.
   * Does not touch any other profile field, unlike saveProfileSetup.
   */
  static async updateContactEmail(userId: string, email: string | null): Promise<boolean> {
    try {
      const { data: saved, error } = await supabase
        .from('users')
        .update({ contact_email: email, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .select('user_id');
      if (error) throw error;
      // RLS can match zero rows without an error; that is not a save.
      return Boolean(saved?.length);
    } catch (error) {
      console.error('Error updating contact email:', error);
      return false;
    }
  }

  /**
   * Create an account upgrade request (Step 2)
   */
  static async requestAccountUpgrade(
    userId: string,
    accountType: 'creator' | 'business',
    businessInfo: Record<string, any>
  ): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('account_upgrade_requests')
        .insert({
          user_id: userId,
          requested_account_type: accountType,
          business_info: businessInfo,
          status: 'pending',
        });

      if (error) throw error;

      return true;
    } catch (error) {
      console.error('Error requesting account upgrade:', error);
      return false;
    }
  }

  /**
   * Mark onboarding as skipped
   * Row is guaranteed by ensureUserExists(); a plain UPDATE avoids the NOT NULL check
   * that INSERT ... ON CONFLICT runs on the proposed tuple.
   */
  static async skipOnboarding(userId: string): Promise<boolean> {
    try {
      // Ensure user exists in public.users before updating (row may not exist for new users)
      await OnboardingService.ensureUserExists(userId);

      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('users')
        .update({
          onboarding_skipped: true,
          onboarding_completed: false,
          updated_at: now,
        })
        .eq('user_id', userId)
        .select('onboarding_completed,onboarding_skipped,tour_completed')
        .maybeSingle();

      if (error) {
        // If column doesn't exist, just log and return true (graceful degradation)
        if (error.code === '42703' || error.message?.includes('does not exist')) {
          console.warn('onboarding_skipped column not found, skipping update');
          return true;
        }
        throw error;
      }

      // Verify the write actually happened
      if (!data) {
        console.error('skipOnboarding: No data returned from update');
        return false;
      }

      // Verify onboarding_skipped is actually true
      if (data.onboarding_skipped !== true) {
        console.error('skipOnboarding: onboarding_skipped is not true after update', data);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error skipping onboarding:', error);
      return false;
    }
  }

  /**
   * Mark onboarding as completed
   * Row is guaranteed by ensureUserExists(); a plain UPDATE avoids the NOT NULL check
   * that INSERT ... ON CONFLICT runs on the proposed tuple.
   */
  static async completeOnboarding(userId: string): Promise<boolean> {
    try {
      // Ensure user exists in public.users before updating (row may not exist for new users)
      await OnboardingService.ensureUserExists(userId);

      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('users')
        .update({
          onboarding_completed: true,
          onboarding_skipped: false,
          updated_at: now,
        })
        .eq('user_id', userId)
        .select('onboarding_completed,onboarding_skipped,tour_completed')
        .maybeSingle();

      if (error) {
        // If column doesn't exist, just log and return true (graceful degradation)
        if (error.code === '42703' || error.message?.includes('does not exist')) {
          console.warn('onboarding_completed column not found, skipping update');
          return true;
        }
        throw error;
      }

      // Verify the write actually happened
      if (!data) {
        console.error('completeOnboarding: No data returned from update');
        return false;
      }

      // Verify onboarding_completed is actually true
      if (data.onboarding_completed !== true) {
        console.error('completeOnboarding: onboarding_completed is not true after update', data);
        return false;
      }

      return true;
    } catch (error) {
      console.error('Error completing onboarding:', error);
      return false;
    }
  }

  /**
   * Mark tour as completed
   */
  static async completeTour(userId: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('users')
        .update({
          tour_completed: true,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId);

      if (error) {
        // If column doesn't exist, just log and return true (graceful degradation)
        if (error.code === '42703' || error.message?.includes('does not exist')) {
          console.warn('tour_completed column not found, skipping update');
          return true;
        }
        throw error;
      }

      return true;
    } catch (error) {
      console.error('Error completing tour:', error);
      return false;
    }
  }

  /**
   * Check if user has pending account upgrade request
   */
  static async hasPendingUpgradeRequest(userId: string): Promise<boolean> {
    try {
      const { data, error } = await supabase
        .from('account_upgrade_requests')
        .select('id, status')
        .eq('user_id', userId)
        .eq('status', 'pending')
        .maybeSingle();

      if (error) throw error;

      return data !== null;
    } catch (error) {
      console.error('Error checking pending upgrade request:', error);
      return false;
    }
  }

  /**
   * Ensure user exists in public.users table
   * Creates a user row if it doesn't exist (for cases where trigger didn't fire)
   */
  static async ensureUserExists(userId: string): Promise<boolean> {
    try {
      const {
        data: { user: authUser },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) {
        throw authError;
      }
      if (!authUser) {
        throw new Error('Authenticated user not found');
      }
      if (authUser.id !== userId) {
        throw new Error('Authenticated user does not match requested user_id');
      }

      const result = await ensurePublicUserProfile();
      if (!result.success) {
        throw new Error(result.error || 'Could not ensure public.users row exists');
      }

      return true;
    } catch (error: any) {
      console.error('Error ensuring user exists:', error);
      throw new Error(`Failed to ensure user record: ${error?.message ?? 'unknown error'}`);
    }
  }

  /**
   * Save onboarding music preferences as preference signals.
   *
   * IMPORTANT:
   * - Do NOT write to user_preferences.preferred_artists / preferred_genres (columns do not exist)
   * - Do ONE bulk insert into public.user_preference_signals
   * - Do NOT modify onboarding flags or navigate views
   */
  static async saveMusicPreferences(
    userId: string,
    genres: string[],
    artists: { name: string; id?: string }[]
  ): Promise<void> {
    try {
      // Ensure user exists in public.users before saving preferences
      await OnboardingService.ensureUserExists(userId);

      // IMPORTANT: use existing DB enum values; do not invent new strings
      const PREFERENCE_ENTITY_TYPE = {
        ARTIST: 'artist',
        GENRE: 'genre',
      } as const;

      const PREFERENCE_SIGNAL_TYPE = {
        ARTIST_MANUAL_PREFERENCE: 'artist_manual_preference',
        GENRE_MANUAL_PREFERENCE: 'genre_manual_preference',
      } as const;

      const now = new Date().toISOString();

      // Normalize genre for taxonomy: lowercase, trim, collapse spaces/dashes (matches DB normalize_genre_key)
      const normalizeGenre = (raw: string) =>
        raw
          .trim()
          .toLowerCase()
          .replace(/[\s\-_]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim() || raw.trim();

      const insertRows = [
        ...genres
          .filter((g) => typeof g === 'string' && g.trim().length > 0)
          .map((genre) => ({
            user_id: userId,
            signal_type: PREFERENCE_SIGNAL_TYPE.GENRE_MANUAL_PREFERENCE,
            entity_type: PREFERENCE_ENTITY_TYPE.GENRE,
            entity_id: null as string | null,
            entity_name: null as string | null,
            genre: normalizeGenre(genre),
            signal_weight: 1.0,
            context: { source: 'onboarding' },
            occurred_at: now,
          })),
        ...artists
          .filter((a) => typeof a?.name === 'string' && a.name.trim().length > 0)
          .map((artist) => ({
            user_id: userId,
            signal_type: PREFERENCE_SIGNAL_TYPE.ARTIST_MANUAL_PREFERENCE,
            entity_type: PREFERENCE_ENTITY_TYPE.ARTIST,
            entity_id: artist.id ?? null,
            entity_name: artist.id ? null : artist.name,
            genre: null as string | null,
            signal_weight: 1.0,
            context: { source: 'onboarding' },
            occurred_at: now,
          })),
      ];

      if (insertRows.length === 0) return;

      const { error } = await supabase.from('user_preference_signals').insert(insertRows);
      if (error) throw error;

      // Best-effort: immediately refresh aggregated preferences so top_genres/top_artists
      // are available to the personalization engine and settings UI without waiting
      // for a scheduled job.
      try {
        const { error: refreshError } = await supabase.rpc('refresh_user_preferences_v5', {
          p_user_id: userId,
        });
        if (refreshError) {
          console.warn(
            'OnboardingService.saveMusicPreferences: refresh_user_preferences_v5 failed (preferences may lag until the next scheduled refresh):',
            refreshError
          );
        }
      } catch (refreshErr) {
        console.warn(
          'OnboardingService.saveMusicPreferences: unexpected error calling refresh_user_preferences_v5:',
          refreshErr
        );
      }
    } catch (error: any) {
      console.error('Error saving music preferences:', error);
      // Re-throw with a more descriptive message
      if (error?.code === '23503') {
        throw new Error('User not found. Please try logging in again.');
      } else if (error?.code === '23505') {
        throw new Error('Some signals already exist. This is okay - continuing...');
      } else if (error?.message) {
        throw new Error(`Failed to save music preferences: ${error.message}`);
      }
      throw new Error('Failed to save music preferences. Please try again.');
    }
  }
}

