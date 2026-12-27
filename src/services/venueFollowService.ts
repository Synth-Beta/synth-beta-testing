import { supabase } from '@/integrations/supabase/client';
import type { VenueFollow, VenueFollowWithDetails, VenueFollowStats } from '@/types/venueFollow';

/**
 * Service for managing venue follows
 */
export class VenueFollowService {
  /**
   * Normalize venue name for consistent matching
   */
  private static normalizeVenueName(name: string): string {
    return name.trim();
  }

  /**
   * Follow or unfollow exactly this venue. Looking it up by name followed whichever venue
   * contained the text first ("The Fillmore" also matches "The Fillmore Silver Spring").
   */
  static async setVenueFollow(userId: string, venueId: string, following: boolean): Promise<void> {
    const table = supabase.from('user_venue_relationships');
    const { error } = following
      ? await table.insert({ user_id: userId, venue_id: venueId })
      : await table.delete().eq('user_id', userId).eq('venue_id', venueId);
    // 23505: already following.
    if (error && error.code !== '23505') throw error;
  }

  static async getVenueFollowStats(venueId: string, userId: string): Promise<VenueFollowStats> {
    const count = () => supabase
      .from('user_venue_relationships')
      .select('*', { count: 'exact', head: true })
      .eq('venue_id', venueId);
    const [all, mine] = await Promise.all([count(), count().eq('user_id', userId)]);
    if (all.error || mine.error) throw all.error || mine.error;
    return { follower_count: all.count ?? 0, is_following: (mine.count ?? 0) > 0 };
  }

  /**
   * Get all venues that a user follows
   * @param userId - The user UUID
   */
  static async getUserFollowedVenues(userId: string): Promise<VenueFollowWithDetails[]> {
    try {
      // Query user_venue_relationships table (3NF compliant)
      const { data: follows, error: followsError } = await supabase
        .from('user_venue_relationships')
        .select('id, user_id, venue_id, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
          
      if (followsError) throw followsError;
      
      if (!follows || follows.length === 0) {
        return [];
      }

      // Extract venue IDs (all are UUIDs now)
      const venueIds = [...new Set(follows.map((f: any) => f.venue_id).filter(Boolean))];
      const venueMap = new Map<string, any>();
      
      if (venueIds.length > 0) {
        const { data: venues } = await supabase
          .from('venues')
          .select('id, name, image_url, street_address, state, country, zip')
          .in('id', venueIds);
        
        if (venues) {
          venues.forEach((venue: any) => {
            venueMap.set(venue.id, venue);
          });
        }
      }

      // Fetch user details separately
      const { data: userData } = await supabase
        .from('users')
        .select('user_id, name, avatar_url')
        .eq('user_id', userId)
        .maybeSingle();

      // Transform to match expected format
      return follows.map((follow: any) => {
        const venue = venueMap.get(follow.venue_id);
        
        return {
          id: follow.id,
          user_id: follow.user_id,
          venue_id: follow.venue_id,
          venue_name: venue?.name || '',
          venue_city: undefined, // Venues table doesn't have city column
          venue_state: venue?.state || undefined,
          venue_address: venue?.street_address || undefined,
          venue_image_url: venue?.image_url || undefined,
          num_upcoming_events: undefined, // Could be calculated separately if needed
          created_at: follow.created_at,
          user_name: userData?.name || undefined,
          user_avatar_url: userData?.avatar_url || undefined
        } as VenueFollowWithDetails;
      });
    } catch (error) {
      console.error('Error getting followed venues:', error);
      // Return empty array instead of throwing to prevent blocking the UI
      return [];
    }
  }

  /**
   * Get all users following a venue by name
   * @param venueName - The venue name
   * @param venueCity - The venue city
   * @param venueState - The venue state
   */
  static async getVenueFollowersByName(
    venueName: string,
    venueCity?: string,
    venueState?: string
  ): Promise<VenueFollowWithDetails[]> {
    try {
      const normalizedName = this.normalizeVenueName(venueName);

      // First, find venues matching the name (venues table doesn't have city column)
      let venueQuery = supabase
        .from('venues')
        .select('id, name, state')
        .ilike('name', normalizedName);

      // Only filter by state (city column doesn't exist in venues table)
      if (venueState) {
        venueQuery = venueQuery.ilike('state', venueState);
      }

      let { data: venues, error: venuesError } = await venueQuery;
      
      // If we have city filter, use events table to narrow down
      if (venueCity && venues && venues.length > 0) {
        const venueIds = venues.map((v: any) => v.id);
        const { data: matchingEvents } = await supabase
          .from('events')
          .select('venue_id')
          .in('venue_id', venueIds)
          .ilike('venue_city', `%${venueCity}%`)
          .limit(100);
        
        if (matchingEvents && matchingEvents.length > 0) {
          const matchedVenueIds = new Set(matchingEvents.map((e: any) => e.venue_id));
          venues = venues.filter((v: any) => matchedVenueIds.has(v.id));
        }
      }

      if (venuesError) throw venuesError;

      if (!venues || venues.length === 0) {
        return [];
      }

      const venueIds = venues.map((v: any) => v.id);

      // Get follows for these venues from user_venue_relationships (3NF compliant)
      const { data: follows, error: followsError } = await supabase
        .from('user_venue_relationships')
        .select('id, user_id, venue_id, created_at')
        .in('venue_id', venueIds)
        .order('created_at', { ascending: false });

      if (followsError) throw followsError;

      if (!follows || follows.length === 0) {
        return [];
      }

      // Fetch user details separately
      const userIds = [...new Set(follows.map((f: any) => f.user_id).filter(Boolean))];
      const userMap = new Map<string, any>();
      
      if (userIds.length > 0) {
        const { data: usersData } = await supabase
          .from('users')
          .select('user_id, name, avatar_url')
          .in('user_id', userIds);
        
        if (usersData) {
          usersData.forEach((user: any) => {
            userMap.set(user.user_id, user);
          });
        }
      }

      // Create venue map
      const venueMap = new Map<string, any>();
      venues.forEach((venue: any) => {
        venueMap.set(venue.id, venue);
      });

      // Transform to match expected format
      return follows.map((follow: any) => {
        const venue = venueMap.get(follow.venue_id) || {};
        const user = userMap.get(follow.user_id) || {};
        return {
          id: follow.id,
          user_id: follow.user_id,
          venue_id: follow.venue_id,
          venue_name: venue.name || '',
          venue_city: venue.city || undefined,
          venue_state: venue.state || undefined,
          venue_image_url: venue.image_url || undefined,
          num_upcoming_events: undefined,
          created_at: follow.created_at,
          user_name: user.name || undefined,
          user_avatar_url: user.avatar_url || undefined
        } as VenueFollowWithDetails;
      });
    } catch (error) {
      console.error('Error getting venue followers:', error);
      throw new Error(`Failed to get venue followers: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Subscribe to venue follow changes for real-time updates
   * 
   * IMPORTANT: Due to Supabase realtime architecture limitations, callbacks must execute synchronously.
   * Venue details are fetched asynchronously, so `onFollowChange` will be called asynchronously
   * after the database change occurs. This means:
   * - There may be a slight delay between the database change and the UI update
   * - Multiple rapid changes may be processed out of order
   * - If venue fetch fails, `onFollowChange` is still called with minimal data (null venue fields)
   * - Errors during async operations are logged but not propagated (no caller to propagate to)
   * 
   * If synchronous behavior is required, consider fetching venue details separately or
   * denormalizing venue data into the relationship table.
   * 
   * @param userId - The user UUID
   * @param onFollowChange - Callback when follow status changes (called asynchronously for INSERT events)
   */
  static subscribeToVenueFollows(
    userId: string,
    onFollowChange: (follow: VenueFollow, event: 'INSERT' | 'DELETE') => void
  ) {
    // Use user_venue_relationships table (3NF compliant)
    const channel = supabase
      // Unique per call: same-named channels are shared, so one button unmounting killed the rest.
      .channel(`venue-follows-${userId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'user_venue_relationships',
          filter: `user_id=eq.${userId}`
        },
        (payload) => {
          // NOTE: Realtime callbacks must execute synchronously and return quickly.
          // Async operations (like fetching venue details) are handled via .then()/.catch()
          // which means onFollowChange will be called asynchronously after the callback returns.
          // This is the correct pattern for Supabase realtime, but means there may be a slight
          // delay between the database change and the UI update with complete venue details.
          const fetchVenueDetails = async () => {
            try {
              const { data: venue } = await supabase
                .from('venues')
                .select('name, address:street_address, city, state')
                .eq('id', payload.new.venue_id)
                .maybeSingle();
              const follow: VenueFollow = {
                id: payload.new.id,
                user_id: payload.new.user_id,
                venue_id: payload.new.venue_id,
                venue_name: venue?.name || '',
                venue_city: venue?.city || undefined,
                venue_state: venue?.state || undefined,
                created_at: payload.new.created_at,
                updated_at: payload.new.updated_at || payload.new.created_at
              };
              onFollowChange(follow, 'INSERT');
            } catch (error) {
              console.error('Error fetching venue details in realtime callback:', error);
              // Still create follow object with minimal data when venue fetch fails
              const follow: VenueFollow = {
                id: payload.new.id,
                user_id: payload.new.user_id,
                venue_id: payload.new.venue_id,
                venue_name: '',
                created_at: payload.new.created_at,
                updated_at: payload.new.updated_at || payload.new.created_at
              };
              onFollowChange(follow, 'INSERT');
            }
          };
          
          // Execute async operation (callback returns immediately)
          fetchVenueDetails();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'user_venue_relationships',
          filter: `user_id=eq.${userId}`
        },
        (payload) => {
          // For DELETE, we only have the old payload, so venue details may not be available
          const follow: VenueFollow = {
            id: payload.old.id,
            user_id: payload.old.user_id,
            venue_name: '', // Can't fetch from deleted record
            created_at: payload.old.created_at,
            updated_at: payload.old.updated_at || payload.old.created_at
          };
          onFollowChange(follow, 'DELETE');
        }
      )
      .subscribe();

    return channel;
  }
}

