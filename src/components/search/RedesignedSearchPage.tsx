import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SearchBar } from '@/components/SearchBar';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { Button } from '@/components/ui/button';
import { Loader2, Music, Users, Calendar, MapPin, Search, Grid3x3 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { UnifiedArtistSearchService, ArtistSearchResult } from '@/services/unifiedArtistSearchService';
import { UnifiedVenueSearchService, VenueSearchResult } from '@/services/unifiedVenueSearchService';
import { searchEventsFuzzy, searchUsersFuzzy, showDate } from '@synth/shared';
import { format, parseISO } from 'date-fns';
import { EventMap } from '@/components/events/EventMap';
import { trackInteraction } from '@/services/interactionTrackingService';
import { isEventPast } from '@/utils/eventStatusUtils';

interface RedesignedSearchPageProps {
  userId: string;
  allowedTabs?: TabKey[];
  showMap?: boolean;
  layout?: 'full' | 'compact';
  mode?: 'full' | 'embedded';
  showResults?: boolean;
  headerTitle?: string;
  headerDescription?: string;
  headerAccessory?: React.ReactNode;
  showHelperText?: boolean;
  initialSearchQuery?: string;
  hideSearchInput?: boolean;
  onSearchStateChange?: (state: { query: string; debouncedQuery: string }) => void;
  onNavigateToProfile?: (userId: string) => void;
  onNavigateToChat?: (userId: string) => void;
  onEventClick?: (event: EventSearchResult) => void;
  onArtistClick?: (artistId: string, artistName: string) => void;
  onVenueClick?: (venueId: string, venueName: string) => void;
}

type TabKey = 'all' | 'users' | 'artists' | 'events' | 'venues';
const ALL_TAB_KEYS: TabKey[] = ['all', 'users', 'artists', 'events', 'venues'];

type UserSearchResult = {
  id: string;
  name: string;
  username?: string | null;
  avatar_url?: string | null;
  bio?: string | null;
  verified?: boolean | null;
  account_type?: string | null;
};

export type EventSearchResult = {
  id: string;
  title: string | null;
  artistName?: string | null;
  venueName?: string | null;
  eventDate?: string | null;
  imageUrl?: string | null;
};

type MapVenue = {
  id: string;
  name: string;
  city?: string | null;
  state?: string | null;
  latitude: number;
  longitude: number;
  count: number;
};

const MIN_QUERY_LENGTH = 2;
const ITEMS_PER_PAGE = 20;

type ResultKey = Exclude<TabKey, 'all'>;
const RESULT_KEYS: ResultKey[] = ['users', 'artists', 'events', 'venues'];
const forEveryTab = <T,>(value: T): Record<TabKey, T> => ({ all: value, users: value, artists: value, events: value, venues: value });

const createEmptyResults = () => ({
  users: [] as UserSearchResult[],
  artists: [] as ArtistSearchResult[],
  events: [] as EventSearchResult[],
  venues: [] as VenueSearchResult[],
});

const TAB_CONFIG: Array<{
  key: TabKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  emptyMessage: string;
}> = [
  {
    key: 'all',
    label: 'All',
    icon: Grid3x3,
    emptyMessage: 'No results found.',
  },
  {
    key: 'users',
    label: 'Users',
    icon: Users,
    emptyMessage: 'No users match that search yet.',
  },
  {
    key: 'artists',
    label: 'Artists',
    icon: Music,
    emptyMessage: 'No artists found. Try a different spelling?',
  },
  {
    key: 'events',
    label: 'Events',
    icon: Calendar,
    emptyMessage: 'No events match that search.',
  },
  {
    key: 'venues',
    label: 'Venues',
    icon: MapPin,
    emptyMessage: 'No venues found. Try another location or name.',
  },
];

export const RedesignedSearchPage: React.FC<RedesignedSearchPageProps> = ({
  userId,
  allowedTabs,
  showMap = true,
  layout = 'full',
  mode = 'full',
  showResults = true,
  headerTitle,
  headerDescription,
  headerAccessory,
  showHelperText = true,
  initialSearchQuery = '',
  hideSearchInput = false,
  onSearchStateChange,
  onNavigateToProfile: _onNavigateToProfile,
  onNavigateToChat: _onNavigateToChat,
  onEventClick,
  onArtistClick,
  onVenueClick,
}) => {
  const isCompact = layout === 'compact';
  const isEmbedded = mode === 'embedded';
  const shouldShowResults = showResults;
  const sanitizedTabs = useMemo<TabKey[]>(() => {
    if (!allowedTabs || allowedTabs.length === 0) {
      return ALL_TAB_KEYS;
    }
    const filtered = allowedTabs.filter((tab): tab is TabKey => ALL_TAB_KEYS.includes(tab));
    return filtered.length > 0 ? filtered : ALL_TAB_KEYS;
  }, [allowedTabs]);

  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>(() => sanitizedTabs[0] ?? 'all');
  const [results, setResults] = useState(createEmptyResults);
  const [loading, setLoading] = useState<Record<TabKey, boolean>>(() => forEveryTab(false));
  const [failed, setFailed] = useState<Record<TabKey, boolean>>(() => forEveryTab(false));
  // Until someone picks a tab, a search that only matches venues should not open on "No artists found".
  const pickedTabRef = useRef(false);

  const handleArtistClick = (artistId: string, artistName: string) => {
    onArtistClick?.(artistId, artistName);
  };

  const handleVenueClick = (venueId: string, venueName: string) => {
    onVenueClick?.(venueId, venueName);
  };

  const [pagination, setPagination] = useState<Record<TabKey, { page: number; hasMore: boolean }>>(() => forEveryTab({ page: 1, hasMore: false }));
  const [mapVenues, setMapVenues] = useState<MapVenue[]>([]);
  const [mapCenter, setMapCenter] = useState<[number, number]>([39.8283, -98.5795]);
  const [mapLoading, setMapLoading] = useState(false);
  const filteredTabConfig = useMemo(
    () => TAB_CONFIG.filter(({ key }) => sanitizedTabs.includes(key)),
    [sanitizedTabs]
  );
  const tabCount = filteredTabConfig.length;
  const tabGridClass =
    tabCount >= 4 ? 'grid-cols-4' :
    tabCount === 3 ? 'grid-cols-3' :
    tabCount === 2 ? 'grid-cols-2' :
    'grid-cols-1';

  useEffect(() => {
    if (!sanitizedTabs.includes(activeTab)) {
      setActiveTab(sanitizedTabs[0] ?? 'users');
    }
  }, [sanitizedTabs, activeTab]);

  // Sync with initialSearchQuery prop
  useEffect(() => {
    if (initialSearchQuery !== searchQuery) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery]);

  useEffect(() => {
    const handler = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 300);
    return () => clearTimeout(handler);
  }, [searchQuery]);

  // Drops answers to an older query, whichever order they arrive in.
  const searchSeqRef = useRef(0);

  const loadPage = useCallback(
    async (key: ResultKey, query: string, page: number) => {
      const seq = searchSeqRef.current;
      setLoading(prev => ({ ...prev, [key]: true }));
      setFailed(prev => ({ ...prev, [key]: false }));
      try {
        const { rows, hasMore } = await fetchPage(key, query, userId, page);
        if (seq !== searchSeqRef.current) return;
        setResults(prev => ({ ...prev, [key]: page === 1 ? rows : [...prev[key], ...rows] }));
        setPagination(prev => ({ ...prev, [key]: { page, hasMore } }));
      } catch (error) {
        console.error(`Error searching ${key}:`, error);
        if (seq !== searchSeqRef.current) return;
        setFailed(prev => ({ ...prev, [key]: true }));
      }
      setLoading(prev => ({ ...prev, [key]: false }));
    },
    [userId]
  );

  // Each category shows as soon as it arrives instead of waiting for the slowest one.
  useEffect(() => {
    searchSeqRef.current++;
    setResults(createEmptyResults());
    setFailed(forEveryTab(false));
    setPagination(forEveryTab({ page: 1, hasMore: false }));
    if (debouncedQuery.length < MIN_QUERY_LENGTH) {
      setLoading(forEveryTab(false));
      return;
    }
    try {
      trackInteraction.search(debouncedQuery, 'search', 'search_query', {
        query_length: debouncedQuery.length,
        source: 'search_page'
      });
    } catch (error) {
      console.error('Error tracking search query:', error);
    }
    for (const key of RESULT_KEYS) void loadPage(key, debouncedQuery, 1);
    return () => {
      searchSeqRef.current++;
    };
  }, [debouncedQuery, loadPage]);

  useEffect(() => {
    if (pickedTabRef.current || activeTab === 'all') return;
    if (loading[activeTab] || failed[activeTab] || results[activeTab].length > 0) return;
    // In tab order: wait for an earlier tab that is still loading rather than jump to the fastest one.
    const next = sanitizedTabs.find((tab): tab is ResultKey => tab !== 'all' && (loading[tab] || results[tab].length > 0));
    if (next && !loading[next]) setActiveTab(next);
  }, [activeTab, loading, failed, results, sanitizedTabs]);

  const retry = (tab: TabKey) => {
    for (const key of tab === 'all' ? RESULT_KEYS : [tab as ResultKey]) {
      if (failed[key]) void loadPage(key, debouncedQuery, results[key].length > 0 ? pagination[key].page + 1 : 1);
    }
  };

  const tabCountLabel = (key: TabKey) =>
    key === 'all' || results[key].length === 0 ? '' : ` (${results[key].length}${pagination[key].hasMore ? '+' : ''})`;

  useEffect(() => {
    if (showMap) {
    loadInitialMapVenues();
    }
  }, [showMap]);

  const loadInitialMapVenues = async () => {
    try {
      setMapLoading(true);
      const { data, error } = await supabase
        .from('events')
        .select('venue_id, venue_city, venue_state, latitude, longitude, venues(name)')
        .not('latitude', 'is', null)
        .not('longitude', 'is', null)
        .limit(1000);

      if (error) {
        console.error('Error loading venues for map:', error);
        return;
      }

      if (data) {
        const venueMap = new Map<string, MapVenue>();

        data.forEach((row) => {
          const lat = typeof row.latitude === 'number' ? row.latitude : Number(row.latitude);
          const lng = typeof row.longitude === 'number' ? row.longitude : Number(row.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

          const key = (row.venue_id as string | null) ?? (row as any).venues?.name ?? `venue-${lat}-${lng}`;
          const existing = venueMap.get(key);
          if (existing) {
            existing.count += 1;
            return;
          }

          venueMap.set(key, {
            id: key,
            name: ((row as any).venues?.name as string) ?? 'Unknown Venue',
            city: row.venue_city as string | null,
            state: row.venue_state as string | null,
            latitude: lat,
            longitude: lng,
            count: 1,
          });
        });

        const venuesArray = Array.from(venueMap.values()).slice(0, 500);
        setMapVenues(venuesArray);

        const first = venuesArray[0];
        if (first) {
          setMapCenter([first.latitude, first.longitude]);
        }
      }
    } finally {
      setMapLoading(false);
    }
  };

  const activeResults = activeTab === 'all' 
    ? [...results.users.slice(0, 3), ...results.artists.slice(0, 3), ...results.events.slice(0, 3), ...results.venues.slice(0, 3)]
    : results[activeTab];
  const isTabLoading = activeTab === 'all'
    ? activeResults.length === 0 && RESULT_KEYS.some(key => loading[key])
    : loading[activeTab] && activeResults.length === 0;
  const tabFailed = activeTab === 'all' ? RESULT_KEYS.some(key => failed[key]) : failed[activeTab];

  const helperText = useMemo(() => {
    if (!showHelperText) {
      return null;
    }
    if (!searchQuery) {
      return 'Search for artists, events, venues, or people.';
    }
    if (searchQuery.trim().length < MIN_QUERY_LENGTH) {
      return 'Type at least 2 characters to see results.';
    }
    return null;
  }, [searchQuery, showHelperText]);

  useEffect(() => {
    onSearchStateChange?.({
      query: searchQuery,
      debouncedQuery,
    });
  }, [searchQuery, debouncedQuery, onSearchStateChange]);

  const outerClassName = isEmbedded ? 'w-full' : `${isCompact ? '' : 'min-h-screen'} bg-background`;
  const innerClassName = isEmbedded
    ? `w-full ${isCompact ? 'space-y-2' : 'space-y-4'}`
    : `max-w-5xl mx-auto px-4 ${isCompact ? 'py-4 space-y-6' : 'py-8 space-y-8'}`;
  const resolvedTitle = headerTitle ?? 'Search';
  const normalizedTitle = resolvedTitle.trim();
  const shouldShowTitle = normalizedTitle.length > 0;
  const resolvedDescription =
    headerDescription ?? 'Find friends, discover artists, and track upcoming shows — all in one place.';
  const normalizedDescription = resolvedDescription.trim();
  const shouldShowDescription = !isCompact && normalizedDescription.length > 0;

  return (
    <div className={outerClassName}>
      <div className={innerClassName}>
        <div className={isEmbedded && isCompact ? 'space-y-1' : `${isCompact ? 'space-y-2' : 'space-y-4'}`}>
          {shouldShowTitle && (
            <h1 className={`${isCompact ? 'text-2xl font-semibold' : 'text-3xl font-bold'} text-foreground`}>
              {normalizedTitle}
            </h1>
          )}
          {shouldShowDescription && (
            <p className="text-muted-foreground">
              {normalizedDescription}
            </p>
          )}
          {!hideSearchInput && (
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <SearchBar
                  value={searchQuery}
                  onChange={(value) => setSearchQuery(value)}
                  placeholder='Try "Radiohead"'
                  widthVariant="flex"
                  id="global-search"
                />
              </div>
              {headerAccessory && <div className="flex-shrink-0">{headerAccessory}</div>}
            </div>
          )}
          {helperText && (
            <p className={`${isCompact ? 'text-xs' : 'text-sm'} text-muted-foreground`} aria-live="polite">
              {helperText}
            </p>
          )}
        </div>

        {shouldShowResults && showMap && debouncedQuery.length < MIN_QUERY_LENGTH && (
          <Card className="border border-dashed border-muted-foreground/40 bg-muted/10">
            <CardContent className="p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-muted-foreground">
                  Explore venues on the map
                </h2>
                <span style={{ display: 'inline-flex', alignItems: 'center', height: '25px', padding: '0 var(--spacing-small, 12px)', gap: 'var(--spacing-inline, 6px)', backgroundColor: 'var(--brand-pink-050)', color: 'var(--brand-pink-500)', border: '2px solid var(--brand-pink-500)', borderRadius: '999px', fontSize: 'var(--typography-meta-size, 16px)', fontWeight: 'var(--typography-meta-weight, 500)', lineHeight: 'var(--typography-meta-line-height, 1.5)' }}>
                  {mapLoading ? 'Loading…' : `${mapVenues.length.toLocaleString()} venues`}
                </span>
              </div>

              {mapLoading && mapVenues.length === 0 ? (
                <div className="flex h-[360px] items-center justify-center text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin mr-2" />
                  Loading venues…
                </div>
              ) : mapVenues.length === 0 ? (
                <div className="flex h-[360px] items-center justify-center text-muted-foreground text-sm">
                  No venues with map data yet. Add some favorites or try searching above.
                </div>
              ) : (
                <div className="h-[420px] rounded-2xl overflow-hidden">
                  <EventMap
                    center={mapCenter}
                    zoom={4}
                    events={mapVenues.map((venue) => ({
                      id: venue.id,
                      jambase_event_id: venue.id,
                      title: venue.name,
                      artist_name: venue.city ? `${venue.name}` : venue.name,
                      artist_id: '',
                      venue_name: venue.name,
                      venue_id: venue.id,
                      event_date: new Date().toISOString(),
                      latitude: venue.latitude,
                      longitude: venue.longitude,
                    }))}
                    onEventClick={() => {}}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {shouldShowResults && debouncedQuery.length >= MIN_QUERY_LENGTH && filteredTabConfig.length > 0 && (
        <Tabs value={activeTab} onValueChange={(value) => {
          // Track tab switch
          try {
            trackInteraction.click('search', `search_tab_${value}`, { tab: value, query: debouncedQuery });
          } catch (error) {
            console.error('Error tracking tab switch:', error);
          }
          pickedTabRef.current = true;
          setActiveTab(value as TabKey);
        }}>
            <TabsList className={`grid w-full md:w-auto md:inline-flex bg-muted/60 ${tabGridClass}`}>
              {filteredTabConfig.map(({ key, label, icon: Icon }) => (
              <TabsTrigger key={key} value={key} className="flex items-center gap-2">
                <Icon className="hidden h-4 w-4 sm:block" />
                <span>{label}<span className="hidden md:inline">{tabCountLabel(key)}</span></span>
              </TabsTrigger>
            ))}
          </TabsList>

            {filteredTabConfig.map(({ key, emptyMessage }) => (
            <TabsContent key={key} value={key} className="mt-6 space-y-4">
              {activeTab === key && (
                <>
                  {isTabLoading && (
                    <div 
                      aria-busy="true"
                      aria-live="polite"
                      className="flex items-center justify-center py-16 text-muted-foreground"
                    >
                      <Loader2 className="h-6 w-6 animate-spin mr-2" aria-hidden="true" />
                      <span>Searching {key}...</span>
                      <span className="sr-only">Loading search results for {key}...</span>
                    </div>
                  )}

                  {!isTabLoading && !tabFailed && debouncedQuery.length >= MIN_QUERY_LENGTH && 
                   (activeTab === 'all' 
                     ? results.users.length === 0 && results.artists.length === 0 && results.events.length === 0 && results.venues.length === 0
                     : activeResults.length === 0) && (
                    <div className="flex flex-col gap-[6px] items-center justify-center p-12 text-center">
                      {/* Large icon (60px), dark grey - using Search icon */}
                      <Search className="w-[60px] h-[60px]" style={{ color: 'var(--neutral-600, var(--neutral-600))' }} />
                      {/* Description - Meta typography, dark grey */}
                      <p style={{ 
                        fontFamily: 'var(--font-family)',
                        fontSize: 'var(--typography-meta-size, 16px)',
                        fontWeight: 'var(--typography-meta-weight, 500)',
                        lineHeight: 'var(--typography-meta-line-height, 1.5)',
                        color: 'var(--neutral-600)',
                        margin: 0,
                        textAlign: 'center'
                      }}>{emptyMessage}</p>
                    </div>
                  )}

                  {!isTabLoading && (activeTab === 'all' 
                    ? (results.users.length > 0 || results.artists.length > 0 || results.events.length > 0 || results.venues.length > 0)
                    : activeResults.length > 0) && (
                    <div className="space-y-4">
                      {key === 'all' && (
                        <AllResults 
                          results={results} 
                          onNavigateToProfile={_onNavigateToProfile} 
                          onEventClick={onEventClick} 
                          onTabChange={setActiveTab} 
                          debouncedQuery={debouncedQuery}
                          onArtistClick={handleArtistClick}
                          onVenueClick={handleVenueClick}
                        />
                      )}
                      {key === 'users' && (
                        <>
                          <UserResults results={results.users} onNavigateToProfile={_onNavigateToProfile} debouncedQuery={debouncedQuery} />
                          <LoadMore show={pagination.users.hasMore && !failed.users} loading={loading.users} onClick={() => void loadPage('users', debouncedQuery, pagination.users.page + 1)} />
                        </>
                      )}
                      {key === 'artists' && (
                        <>
                          <ArtistResults 
                            results={results.artists}
                            onArtistClick={handleArtistClick}
                          />
                          <LoadMore show={pagination.artists.hasMore && !failed.artists} loading={loading.artists} onClick={() => void loadPage('artists', debouncedQuery, pagination.artists.page + 1)} />
                        </>
                      )}
                      {key === 'events' && (
                        <>
                          <EventResults results={results.events} onEventClick={onEventClick} debouncedQuery={debouncedQuery} />
                          <LoadMore show={pagination.events.hasMore && !failed.events} loading={loading.events} onClick={() => void loadPage('events', debouncedQuery, pagination.events.page + 1)} />
                        </>
                      )}
                      {key === 'venues' && (
                        <>
                          <VenueResults 
                            results={results.venues}
                            onVenueClick={handleVenueClick}
                          />
                          <LoadMore show={pagination.venues.hasMore && !failed.venues} loading={loading.venues} onClick={() => void loadPage('venues', debouncedQuery, pagination.venues.page + 1)} />
                        </>
                      )}
                    </div>
                  )}

                  {!isTabLoading && tabFailed && (
                    <div role="alert" className="flex flex-col items-center gap-3 py-8 text-center">
                      <p className="text-muted-foreground m-0">
                        {activeResults.length > 0 ? 'Some results did not load.' : 'Search is not working right now. Check your connection.'}
                      </p>
                      <Button variant="outline" onClick={() => retry(activeTab)}>Try again</Button>
                    </div>
                  )}
                </>
              )}
            </TabsContent>
          ))}
        </Tabs>
        )}
      </div>

    </div>
  );
};

/** One page of one category. Throws when the search fails, so "could not search" never reads as "no results". */
async function fetchPage(key: ResultKey, query: string, userId: string, page: number): Promise<{ rows: any[]; hasMore: boolean }> {
  const offset = (page - 1) * ITEMS_PER_PAGE;
  if (key === 'users' || key === 'events') {
    const rows = key === 'users'
      ? await fetchUsers(query, userId, ITEMS_PER_PAGE, offset)
      : await fetchEvents(query, ITEMS_PER_PAGE, offset);
    return { rows, hasMore: rows.length === ITEMS_PER_PAGE };
  }
  // These two have no offset: ask for everything up to this page plus one row to see if there is more.
  const upTo = page * ITEMS_PER_PAGE;
  const rows = key === 'artists'
    ? await UnifiedArtistSearchService.searchArtists(query, upTo + 1)
    : await UnifiedVenueSearchService.searchVenues(query, upTo + 1);
  return { rows: rows.slice(offset, upTo), hasMore: rows.length > upTo };
}

const LoadMore: React.FC<{ show: boolean; loading: boolean; onClick: () => void }> = ({ show, loading, onClick }) =>
  show ? (
    <div className="flex justify-center pt-4">
      <Button variant="outline" onClick={onClick} disabled={loading}>
        {loading ? (
          <>
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Loading...
          </>
        ) : (
          'Load More'
        )}
      </Button>
    </div>
  ) : null;

/** A result row. A plain click, so scrolling with a finger on it never opens it, and Enter works too. */
const ResultCard: React.FC<{ onOpen: () => void; children: React.ReactNode }> = ({ onOpen, children }) => (
  <Card
    role="button"
    tabIndex={0}
    className="hover:shadow-sm transition-shadow cursor-pointer"
    onClick={onOpen}
    onKeyDown={(e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      onOpen();
    }}
  >
    {children}
  </Card>
);

const fetchUsers = async (query: string, currentUserId: string, limit: number = 25, offset: number = 0): Promise<UserSearchResult[]> => {
  const rows = await searchUsersFuzzy(supabase, query, {
    limit,
    offset,
    excludeUserId: currentUserId,
  });

  return rows.map((profile) => ({
    id: profile.user_id,
    name: profile.name,
    username: profile.username,
    avatar_url: profile.avatar_url,
    bio: profile.bio,
    verified: false,
    account_type: profile.account_type,
  }));
};

const fetchEvents = async (query: string, limit: number = 25, offset: number = 0): Promise<EventSearchResult[]> => {
  const rows = await searchEventsFuzzy(supabase, query, { limit, offset });

  return rows.map((event) => {
    let imageUrl: string | null = event.event_media_url;
    if (!imageUrl && Array.isArray(event.images) && event.images.length > 0) {
      const firstImage = event.images.find((img: any) => img?.url);
      imageUrl = firstImage?.url ?? null;
    }

    return {
      id: event.id,
      title: event.title,
      artistName: event.artist_name,
      venueName: event.venue_name,
      eventDate: event.event_date,
      imageUrl,
    };
  });
};

const UserResults: React.FC<{ 
  results: UserSearchResult[];
  onNavigateToProfile?: (userId: string) => void;
  debouncedQuery?: string;
}> = ({ results, onNavigateToProfile, debouncedQuery = '' }) => (
  <>
    {results.map((user) => (
      <ResultCard key={user.id} onOpen={() => {
          // Track user search result click
          try {
            trackInteraction.click('user', user.id, { 
              source: 'search',
              query: debouncedQuery,
              result_type: 'user'
            }, user.id);
          } catch (error) {
            console.error('Error tracking user search click:', error);
          }
          onNavigateToProfile?.(user.id);
        }}
      >
        <CardContent className="p-4 flex items-center gap-4">
          <Avatar className="h-12 w-12">
            {user.avatar_url ? (
              <AvatarImage src={user.avatar_url} alt={user.name} />
            ) : (
              <AvatarFallback>{user.name?.slice(0, 2).toUpperCase()}</AvatarFallback>
            )}
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold truncate">{user.name}</span>
              {user.verified && <span style={{ display: 'inline-flex', alignItems: 'center', height: '25px', padding: '0 var(--spacing-small, 12px)', gap: 'var(--spacing-inline, 6px)', backgroundColor: 'var(--brand-pink-050)', color: 'var(--brand-pink-500)', border: '2px solid var(--brand-pink-500)', borderRadius: '999px', fontSize: 'var(--typography-meta-size, 16px)', fontWeight: 'var(--typography-meta-weight, 500)', lineHeight: 'var(--typography-meta-line-height, 1.5)' }}>Verified</span>}
            </div>
            {user.username && (
              <p className="text-sm text-muted-foreground truncate">@{user.username}</p>
            )}
            {user.bio && (
              <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{user.bio}</p>
            )}
          </div>
        </CardContent>
      </ResultCard>
    ))}
  </>
);
const ArtistResults: React.FC<{ 
  results: ArtistSearchResult[];
  onArtistClick: (artistId: string, artistName: string) => void;
}> = ({ results, onArtistClick }) => {
  return (
    <>
      {results.map((artist) => {
        const hasImage = artist.image_url && artist.image_url.trim().length > 0;
        
        return (
        <ResultCard key={artist.id} onOpen={() => {
            onArtistClick(artist.id, artist.name);
          }}
        >
          <CardContent className="p-4 flex items-center gap-4">
            <div className="flex-shrink-0 relative">
              {hasImage ? (
                <>
              <img
                src={artist.image_url}
                alt={artist.name}
                className="h-12 w-12 rounded-full object-cover"
                onError={(event) => {
                      const target = event.currentTarget;
                      target.style.display = 'none';
                      // Show fallback
                      const fallback = target.nextElementSibling as HTMLElement;
                      if (fallback) {
                        fallback.classList.remove('hidden');
                      }
                    }}
                  />
                  <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center hidden">
              <Music className="h-5 w-5 text-muted-foreground" />
                              </div>
                </>
              ) : (
                <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center">
                  <Music className="h-5 w-5 text-muted-foreground" />
                </div>
              )}
                                  </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold truncate">{artist.name}</h3>
            {artist.genres && artist.genres.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {artist.genres.slice(0, 3).map((genre) => (
                  <span style={{ display: 'inline-flex', alignItems: 'center', height: '25px', padding: '0 var(--spacing-small, 12px)', gap: 'var(--spacing-inline, 6px)', backgroundColor: 'var(--brand-pink-050)', color: 'var(--brand-pink-500)', border: '2px solid var(--brand-pink-500)', borderRadius: '999px', fontSize: 'var(--typography-meta-size, 16px)', fontWeight: 'var(--typography-meta-weight, 500)', lineHeight: 'var(--typography-meta-line-height, 1.5)' }}>
                                          {genre}
                                        </span>
                                      ))}
                                    </div>
                                  )}
            {typeof artist.num_upcoming_events === 'number' && (
              <p className="text-xs text-muted-foreground mt-1">
                {artist.num_upcoming_events} upcoming {artist.num_upcoming_events === 1 ? 'show' : 'shows'}
              </p>
            )}
          </div>
        </CardContent>
      </ResultCard>
        );
      })}
  </>
  );
};

const EventResults: React.FC<{ results: EventSearchResult[]; onEventClick?: (event: EventSearchResult) => void; debouncedQuery?: string }> = ({ results, onEventClick, debouncedQuery = '' }) => {
  return (
    <>
      {results.map((event, index) => {
      const formattedDate = (() => {
        if (!event.eventDate) return null;
        try {
          return format(showDate(event.eventDate) ?? parseISO(event.eventDate), 'MMM d, yyyy • h:mm a');
        } catch {
          return event.eventDate;
        }
      })();

      return (
        <ResultCard key={event.id} onOpen={() => {
            if (onEventClick) {
              // Track search result click
              try {
                trackInteraction.click('event', event.id, { 
                  source: 'search',
                  query: debouncedQuery,
                  result_type: 'event',
                  position: index
                }, event.id);
              } catch (error) {
                console.error('Error tracking search result click:', error);
              }
              onEventClick(event);
            } else {
              // Fallback: navigate to event if we have the ID
              if (event.id) {
                // Try to open event details modal via custom event
                window.dispatchEvent(new CustomEvent('open-event-details', { 
                  detail: { 
                    event: event,
                    eventId: event.id
                  }
                }));
              }
            }
          }}
        >
          <CardContent className="p-4 flex items-center gap-4">
            <div className="flex-shrink-0">
              {event.imageUrl ? (
                <img
                  src={event.imageUrl}
                  alt={event.title ?? event.artistName ?? 'Event'}
                  className="h-16 w-16 rounded-lg object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    e.currentTarget.nextElementSibling?.classList.remove('hidden');
                  }}
                />
              ) : null}
              <div
                className={`h-16 w-16 rounded-lg bg-muted flex items-center justify-center ${
                  event.imageUrl ? 'hidden' : ''
                }`}
              >
                <Calendar className="h-5 w-5 text-muted-foreground" />
                                </div>
                              </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-semibold truncate">{event.title ?? event.artistName ?? 'Untitled Event'}</h3>
              <div className="text-sm text-muted-foreground mt-1 space-y-0.5">
                {event.artistName && <p>{event.artistName}</p>}
                {event.venueName && <p>{event.venueName}</p>}
                {formattedDate && <p>{formattedDate}{event.eventDate && isEventPast(event.eventDate) ? ' • Past show' : ''}</p>}
                            </div>
                            </div>
          </CardContent>
        </ResultCard>
      );
    })}
  </>
  );
};

const venuePlace = ({ address }: VenueSearchResult) =>
  [address?.addressLocality, address?.addressRegion, address?.addressCountry].filter(Boolean).join(', ');

const VenueResults: React.FC<{ 
  results: VenueSearchResult[];
  onVenueClick: (venueId: string, venueName: string) => void;
}> = ({ results, onVenueClick }) => {
  return (
    <>
      {results.map((venue) => (
        <ResultCard key={venue.id} onOpen={() => {
            onVenueClick(venue.id, venue.name);
          }}
        >
          <CardContent className="p-4 flex items-start gap-4">
          <div className="flex-shrink-0">
            {venue.image_url ? (
              <img
                src={venue.image_url}
                alt={venue.name}
                className="h-12 w-12 rounded-lg object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  e.currentTarget.nextElementSibling?.classList.remove('hidden');
                }}
              />
            ) : null}
            <div className={`h-12 w-12 rounded-lg bg-muted flex items-center justify-center ${venue.image_url ? 'hidden' : ''}`}>
            <MapPin className="h-5 w-5 text-muted-foreground" />
            </div>
                          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-semibold truncate">{venue.name}</h3>
            {venuePlace(venue) && (
              <p className="text-sm text-muted-foreground">
                {venuePlace(venue)}
              </p>
            )}
            {typeof venue.num_upcoming_events === 'number' && (
              <p className="text-xs text-muted-foreground mt-1">
                {venue.num_upcoming_events} upcoming {venue.num_upcoming_events === 1 ? 'show' : 'shows'}
              </p>
            )}
          </div>
        </CardContent>
      </ResultCard>
    ))}
  </>
  );
};

const AllResults: React.FC<{ 
  results: ReturnType<typeof createEmptyResults>;
  onNavigateToProfile?: (userId: string) => void;
  onEventClick?: (event: EventSearchResult) => void;
  onTabChange: (tab: TabKey) => void;
  debouncedQuery?: string;
  onArtistClick?: (artistId: string, artistName: string) => void;
  onVenueClick?: (venueId: string, venueName: string) => void;
}> = ({ results, onNavigateToProfile, onEventClick, onTabChange, debouncedQuery, onArtistClick, onVenueClick }) => {
  const totalCount = results.users.length + results.artists.length + results.events.length + results.venues.length;
  
  return (
    <div className="space-y-6">
      {/* Summary Section */}
      <Card>
        <CardContent className="p-4">
          <h3 className="font-semibold mb-4">Search Results</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div 
              className="cursor-pointer hover:bg-muted/50 p-3 rounded-lg transition-colors"
              onClick={() => onTabChange('users')}
            >
              <div className="text-2xl font-bold">{results.users.length}</div>
              <div className="text-sm text-muted-foreground">Users</div>
            </div>
            <div 
              className="cursor-pointer hover:bg-muted/50 p-3 rounded-lg transition-colors"
              onClick={() => onTabChange('artists')}
            >
              <div className="text-2xl font-bold">{results.artists.length}</div>
              <div className="text-sm text-muted-foreground">Artists</div>
            </div>
            <div 
              className="cursor-pointer hover:bg-muted/50 p-3 rounded-lg transition-colors"
              onClick={() => onTabChange('events')}
            >
              <div className="text-2xl font-bold">{results.events.length}</div>
              <div className="text-sm text-muted-foreground">Events</div>
            </div>
            <div 
              className="cursor-pointer hover:bg-muted/50 p-3 rounded-lg transition-colors"
              onClick={() => onTabChange('venues')}
            >
              <div className="text-2xl font-bold">{results.venues.length}</div>
              <div className="text-sm text-muted-foreground">Venues</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Preview Cards */}
      {results.users.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-semibold">Users</h4>
            <Button variant="ghost" size="sm" onClick={() => onTabChange('users')}>
              View all ({results.users.length})
            </Button>
          </div>
          <div className="space-y-2">
            {results.users.slice(0, 3).map((user) => (
              <ResultCard key={user.id} onOpen={() => {
                  // Track user search result click
                  try {
                    trackInteraction.click('user', user.id, { 
                      source: 'search',
                      query: debouncedQuery,
                      result_type: 'user'
                    }, user.id);
                  } catch (error) {
                    console.error('Error tracking user search click:', error);
                  }
                  onNavigateToProfile?.(user.id);
                }}
              >
                <CardContent className="p-3 flex items-center gap-3">
                  <Avatar className="h-10 w-10">
                    {user.avatar_url ? (
                      <AvatarImage src={user.avatar_url} alt={user.name} />
                    ) : (
                      <AvatarFallback>{user.name?.slice(0, 2).toUpperCase()}</AvatarFallback>
                    )}
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm truncate">{user.name}</span>
                      {user.verified && <span style={{ display: 'inline-flex', alignItems: 'center', height: '25px', padding: '0 var(--spacing-small, 12px)', gap: 'var(--spacing-inline, 6px)', backgroundColor: 'var(--brand-pink-050)', color: 'var(--brand-pink-500)', border: '2px solid var(--brand-pink-500)', borderRadius: '999px', fontSize: 'var(--typography-meta-size, 16px)', fontWeight: 'var(--typography-meta-weight, 500)', lineHeight: 'var(--typography-meta-line-height, 1.5)' }}>Verified</span>}
                    </div>
                    {user.bio && (
                      <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{user.bio}</p>
                    )}
                  </div>
                </CardContent>
              </ResultCard>
            ))}
          </div>
        </div>
      )}

      {results.artists.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-semibold">Artists</h4>
            <Button variant="ghost" size="sm" onClick={() => onTabChange('artists')}>
              View all ({results.artists.length})
            </Button>
          </div>
          <div className="space-y-2">
            {results.artists.slice(0, 3).map((artist) => (
              <ResultCard key={artist.id} onOpen={() => {
                  if (onArtistClick) {
                    onArtistClick(artist.id, artist.name);
                  } else {
                    onTabChange('artists');
                  }
                }}
              >
                <CardContent className="p-3 flex items-center gap-3">
                  <div className="flex-shrink-0">
                    {artist.image_url ? (
                      <img
                        src={artist.image_url}
                        alt={artist.name}
                        className="h-10 w-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center">
                        <Music className="h-5 w-5 text-muted-foreground" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h5 className="font-semibold text-sm truncate">{artist.name}</h5>
                    {artist.genres && artist.genres.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {artist.genres.slice(0, 2).map((genre) => (
                          <span style={{ display: 'inline-flex', alignItems: 'center', height: '25px', padding: '0 var(--spacing-small, 12px)', gap: 'var(--spacing-inline, 6px)', backgroundColor: 'var(--brand-pink-050)', color: 'var(--brand-pink-500)', border: '2px solid var(--brand-pink-500)', borderRadius: '999px', fontSize: 'var(--typography-meta-size, 16px)', fontWeight: 'var(--typography-meta-weight, 500)', lineHeight: 'var(--typography-meta-line-height, 1.5)' }}>
                            {genre}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </CardContent>
              </ResultCard>
            ))}
          </div>
        </div>
      )}

      {results.events.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-semibold">Events</h4>
            <Button variant="ghost" size="sm" onClick={() => onTabChange('events')}>
              View all ({results.events.length})
            </Button>
          </div>
          <div className="space-y-2">
            {results.events.slice(0, 3).map((event) => {
              const formattedDate = (() => {
                if (!event.eventDate) return null;
                try {
                  return format(showDate(event.eventDate) ?? parseISO(event.eventDate), 'MMM d, yyyy');
                } catch {
                  return event.eventDate;
                }
              })();

              return (
                <ResultCard key={event.id} onOpen={() => onEventClick?.(event)}
                >
                  <CardContent className="p-3 flex items-center gap-3">
                    <div className="flex-shrink-0">
                      {event.imageUrl ? (
                        <img
                          src={event.imageUrl}
                          alt={event.title ?? event.artistName ?? 'Event'}
                          className="h-12 w-12 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="h-12 w-12 rounded-lg bg-muted flex items-center justify-center">
                          <Calendar className="h-5 w-5 text-muted-foreground" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h5 className="font-semibold text-sm truncate">{event.title ?? event.artistName ?? 'Untitled Event'}</h5>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {event.artistName && <p className="truncate">{event.artistName}</p>}
                        {formattedDate && <p>{formattedDate}{event.eventDate && isEventPast(event.eventDate) ? ' • Past show' : ''}</p>}
                      </div>
                    </div>
                  </CardContent>
                </ResultCard>
              );
            })}
          </div>
        </div>
      )}

      {results.venues.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-semibold">Venues</h4>
            <Button variant="ghost" size="sm" onClick={() => onTabChange('venues')}>
              View all ({results.venues.length})
            </Button>
          </div>
          <div className="space-y-2">
            {results.venues.slice(0, 3).map((venue) => (
              <ResultCard key={venue.id} onOpen={() => {
                  if (onVenueClick) {
                    onVenueClick(venue.id, venue.name);
                  } else {
                    onTabChange('venues');
                  }
                }}
              >
                <CardContent className="p-3 flex items-center gap-3">
                  <div className="flex-shrink-0">
                    {venue.image_url ? (
                      <img
                        src={venue.image_url}
                        alt={venue.name}
                        className="h-10 w-10 rounded-lg object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          e.currentTarget.nextElementSibling?.classList.remove('hidden');
                        }}
                      />
                    ) : null}
                    <div className={`h-10 w-10 rounded-lg bg-muted flex items-center justify-center ${venue.image_url ? 'hidden' : ''}`}>
                      <MapPin className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h5 className="font-semibold text-sm truncate">{venue.name}</h5>
                    {venuePlace(venue) && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                {venuePlace(venue)}
                      </p>
                    )}
                  </div>
                </CardContent>
              </ResultCard>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};