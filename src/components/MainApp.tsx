import React, { Suspense, useState, useEffect, useRef } from 'react';
import { SideMenu } from '@/components/SideMenu/SideMenu';
import { BottomNavAdapter } from './BottomNavAdapter';
import { WebAppShell } from '@/components/layout/WebAppShell';
import { WebDesktopRail } from '@/components/layout/WebDesktopRail';
import { useWebLayoutMode } from '@/hooks/useWebLayoutMode';
import { useMainNavItems, type MainNavCurrentView } from '@/hooks/useMainNavItems';
import { getWebDesktopMainContentClass, type MainAppViewForLayout } from '@/utils/webMainContentClass';
import { scrollAppToTop } from '@/utils/scrollAppToTop';
import { useMenuNotificationBadgeCount } from '@/hooks/useMenuNotificationBadgeCount';
import { useLockBodyScroll, releaseScrollLockIfUnheld } from '@/hooks/useLockBodyScroll';
import { Event as EventCardEvent } from './EventCard';
import Auth from '@/pages/Auth';
import { OnboardingReminderBanner } from './onboarding/OnboardingReminderBanner';
import { UsernameRequiredModal } from './onboarding/UsernameRequiredModal';
import { EmailRequiredModal } from './onboarding/EmailRequiredModal';
import { needsContactEmail } from '@synth/shared';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useActivityTracker } from '@/hooks/useActivityTracker';
import { useAccountType } from '@/hooks/useAccountType';
import { OnboardingService } from '@/services/onboardingService';
import { getFallbackEventImage } from '@/utils/eventImageFallbacks';
import { ConnectView } from './connect/ConnectView';
import { HomeFeed } from './home/HomeFeed';
import { streamingSyncService } from '@/services/streamingSyncService';
import { runStreamingAutoSync } from '@/services/streamingAutoSyncService';
import { getStreamingLinkStatus } from '@/services/streamingConnectionService';
import { SynthLoadingScreen, SynthStageLoader } from './ui/SynthLoader';
import type { SettingsModalView } from './SettingsModal';
import { lazyScreen, preloadScreens } from '@/utils/lazyScreen';
import { PushTokenService } from '@/services/pushTokenService';
import { UserEventService } from '@/services/userEventService';
import { MobileHeader } from '@/components/Header/MobileHeader';
import { useLocation, useNavigate } from 'react-router-dom';
import { fetchEventForModal } from '@/services/eventLookupService';
import { useEventDetailsFromVenue } from '@/hooks/useEventDetailsFromVenue';
import { useGlobalDetailModal } from '@/hooks/useGlobalDetailModal';
import { useEventReviewModals } from '@/hooks/useEventReviewModals';
import { useFriendCelebration } from '@/hooks/useFriendCelebration';
import { useShareDeepLink } from '@/hooks/useShareDeepLink';
import { GlobalDetailModals } from './GlobalDetailModals';
import { GlobalModals } from './GlobalModals';
import { toast } from '@/hooks/use-toast';
import { usePendingInviteRedeem } from '@/hooks/usePendingInviteRedeem';

// Home ships with the app; every other screen downloads when needed.
const UnifiedFeed = lazyScreen(() => import('./UnifiedFeed'), 'UnifiedFeed');
const ProfileView = lazyScreen(() => import('./profile/ProfileView'), 'ProfileView', { soon: true });
const ProfileEdit = lazyScreen(() => import('./profile/ProfileEdit'), 'ProfileEdit');
const NotificationsPage = lazyScreen(() => import('./NotificationsPage'), 'NotificationsPage', { soon: true });
const UnifiedChatView = lazyScreen(() => import('./UnifiedChatView'), 'UnifiedChatView', { soon: true });
const MyEventsManagementPanel = lazyScreen(() => import('./events/MyEventsManagementPanel'), 'MyEventsManagementPanel');
const OnboardingTour = lazyScreen(() => import('./onboarding/OnboardingTour'), 'OnboardingTour');
const OnboardingFlow = lazyScreen(() => import('./onboarding/OnboardingFlow'), 'OnboardingFlow');
const CreatorAnalyticsDashboard = lazyScreen(() => import('@/pages/Analytics/CreatorAnalyticsDashboard'), 'default');
const BusinessAnalyticsDashboard = lazyScreen(() => import('@/pages/Analytics/BusinessAnalyticsDashboard'), 'default');
const AdminAnalyticsDashboard = lazyScreen(() => import('@/pages/Analytics/AdminAnalyticsDashboard'), 'default');
const StreamingStatsPage = lazyScreen(() => import('@/pages/StreamingStatsPage'), 'StreamingStatsPage');
const CalendarPage = lazyScreen(() => import('@/pages/CalendarPage'), 'CalendarPage');
const DiscoverView = lazyScreen(() => import('./discover/DiscoverView'), 'DiscoverView', { soon: true });
const SettingsModal = lazyScreen(() => import('./SettingsModal'), 'SettingsModal');

type ViewType =
  | 'feed'
  | 'search'
  | 'streaming-stats'
  | 'calendar'
  | 'profile'
  | 'profile-edit'
  | 'settings'
  | 'notifications'
  | 'chat'
  | 'analytics'
  | 'events'
  | 'onboarding'
  | 'auth';

type ProfileTab = 'timeline' | 'interested' | 'passport';

interface MainAppProps {
  onSignOut?: () => void;
}

export const MainApp = ({ onSignOut }: MainAppProps) => {
  const [currentView, setCurrentView] = useState<ViewType>('feed');
  const prevViewRef = useRef<ViewType>('feed');
  const [events, setEvents] = useState<EventCardEvent[]>([]);
  const [profileUserId, setProfileUserId] = useState<string | undefined>(undefined);
  const [notificationFilter, setNotificationFilter] = useState<'friends_only' | 'exclude_friends' | undefined>(undefined);
  const [chatUserId, setChatUserId] = useState<string | undefined>(undefined);
  const [chatId, setChatId] = useState<string | undefined>(undefined);
  const [showOnboardingReminder, setShowOnboardingReminder] = useState(false);
  const [usernameRequired, setUsernameRequired] = useState<string | null>(null);
  const [emailRequired, setEmailRequired] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<{ type: 'artist' | 'venue'; id: string; name: string } | null>(null);
  const [runTour, setRunTour] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0); // Trigger to refresh views when review is submitted
  // Remount the active tab's view on bottom-nav / rail re-tap (soft refresh).
  const [homeFeedKey, setHomeFeedKey] = useState(0);
  const [reviewToOpen, setReviewToOpen] = useState<{ reviewId: string; commentId?: string } | null>(null);
  const [discoverKey, setDiscoverKey] = useState(0);
  const [chatKey, setChatKey] = useState(0);
  const [profileKey, setProfileKey] = useState(0);
  const [isChatSelected, setIsChatSelected] = useState(false); // Track if a chat is selected in UnifiedChatView
  const { user, session, loading, sessionExpired, signOut, resetSessionExpired } = useAuth();
  // Invite saved on join.getsynth.app/i/CODE ("Join on the web"): redeem once past onboarding.
  usePendingInviteRedeem(user?.id, currentView !== 'onboarding' && currentView !== 'auth');
  const layoutMode = useWebLayoutMode();
  const menuNotificationBadgeCount = useMenuNotificationBadgeCount(user?.id);
  const webDesktopChrome = layoutMode === 'web-desktop';

  useEffect(() => {
    if (loading || !user) return;

    const checkUsername = async () => {
      try {
        const { data, error } = await supabase
          .from('users')
          .select('username')
          .eq('user_id', user.id)
          .maybeSingle();
        // A transient/RLS error leaves data null, which used to read as "no username" and
        // locked the user behind a full-screen modal.
        if (error || !data) return;
        const username: string = data.username ?? '';
        const { isAutoGeneratedUsername } = await import('@/utils/usernameUtils');

        if (isAutoGeneratedUsername(username, user.email)) {
          setUsernameRequired(username || '(none)');
        }
      } catch (err) {
        console.warn('Username check failed:', err);
      }
    };

    // Separate query (and separate try/catch) from the username check above —
    // if `contact_email` doesn't exist yet (migration not applied), that failure
    // must not affect the unrelated username check.
    const checkContactEmail = async () => {
      try {
        const { data } = await supabase
          .from('users')
          .select('contact_email')
          .eq('user_id', user.id)
          .maybeSingle();

        if (needsContactEmail(user, data?.contact_email)) {
          setEmailRequired(true);
        }
      } catch (err) {
        console.warn('Contact email check failed:', err);
      }
    };

    checkUsername();
    checkContactEmail();
  }, [user?.id, loading]);

  // Fetch the other main tabs once Home has had the network to itself.
  useEffect(() => {
    if (!user?.id) return;
    const timer = setTimeout(() => void preloadScreens(), 3000);
    return () => clearTimeout(timer);
  }, [user?.id]);

  const { accountInfo } = useAccountType();
  const navigate = useNavigate();
  const location = useLocation();

  // Whenever the route changes — in-app back arrow, browser back, any navigation — drop a
  // scroll lock that nothing is holding any more. Overlays torn down by navigation rather
  // than by their own close button are how a stuck `overflow: hidden` used to survive,
  // which left the feed unscrollable with no visible cause. No-ops while an overlay is
  // genuinely open.
  useEffect(() => {
    releaseScrollLockIfUnheld();
  }, [location.pathname, location.search]);

  // Guard to prevent redirecting back into onboarding after skip/complete
  const onboardingExitInProgressRef = useRef(false);
  const onboardingDoneForRef = useRef<string | null>(null);

  // Track user activity (updates last_active_at periodically)
  useActivityTracker();

  // --- Extracted hooks ---
  const {
    handleEventClickFromVenue,
    selectedEventFromVenue,
    setSelectedEventFromVenue,
    eventDetailsFromVenueOpen,
    setEventDetailsFromVenueOpen,
    selectedEventFromVenueInterested,
    setSelectedEventFromVenueInterested,
  } = useEventDetailsFromVenue(user?.id);

  const {
    detailModal,
    manualArtistDetail,
    isEventDetailsOpen,
    handleCloseGlobalDetail,
    handleShareGlobalDetail,
    closeManualArtistDetail,
    toggleManualArtistFollow,
  } = useGlobalDetailModal(user?.id, handleEventClickFromVenue);

  const {
    showEventReviewModal,
    setShowEventReviewModal,
    eventReviewPrefill,
    setEventReviewPrefill,
    friendTaggedInviteNotification,
    setFriendTaggedInviteNotification,
    showFriendTaggedInviteModal,
    setShowFriendTaggedInviteModal,
  } = useEventReviewModals(user?.id, loading);

  const { friendCelebration, setFriendCelebration } = useFriendCelebration();

  const hideNavigation = showEventReviewModal;
  const navViewForBottomNav: ViewType =
    detailModal.open && (detailModal.type === 'artist' || detailModal.type === 'venue')
      ? 'onboarding'
      : currentView;

  // Listen for streaming sync completion and show notification
  useEffect(() => {
    // Restore sync state on mount (in case page was reloaded during sync)
    streamingSyncService.restoreState();

    const unsubscribe = streamingSyncService.subscribe((syncState) => {
      if (syncState.status === 'completed' && syncState.serviceType) {
        // Clear sync state after completion
        setTimeout(() => {
          streamingSyncService.clearSync();
        }, 1000);
      }
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Background streaming refresh when linked (weekly stale data + one-time migrations)
  useEffect(() => {
    if (!user?.id) return;

    void (async () => {
      try {
        const linkStatus = await getStreamingLinkStatus(user.id);
        if (!linkStatus.linked || linkStatus.provider === 'unknown') return;

        const serviceType = linkStatus.provider;
        // Last.fm resyncs from Settings; an uploaded export can't refresh itself.
        if (serviceType !== 'spotify' && serviceType !== 'apple-music') return;
        const { data: row } = await supabase
          .from('streaming_profiles')
          .select('profile_data, last_updated')
          .eq('user_id', user.id)
          .eq('service_type', serviceType)
          .maybeSingle();

        await runStreamingAutoSync({
          userId: user.id,
          serviceType,
          profileData: (row?.profile_data as Record<string, unknown> | null) ?? null,
          lastSynced: row?.last_updated ?? null,
          linked: true,
        });
      } catch (error) {
        console.warn('Background streaming auto-sync skipped:', error);
      }
    })();
  }, [user?.id]);

  // Check onboarding status on mount
  useEffect(() => {
    const checkOnboardingStatus = async () => {
      if (!user) return;

      // Don't redirect to onboarding if exit is in progress
      if (onboardingExitInProgressRef.current) {
        return;
      }
      // Finished both for good: this runs on every screen change, so stop asking.
      if (onboardingDoneForRef.current === user.id) return;

      const status = await OnboardingService.checkOnboardingStatus(user.id);
      if (status) {
        if (status.onboarding_completed && status.tour_completed) onboardingDoneForRef.current = user.id;
        // If onboarding_skipped is true, reset the guard after confirming it's persisted
        if (status.onboarding_skipped === true) {
          // Reset guard after confirming skip is persisted
          setTimeout(() => {
            onboardingExitInProgressRef.current = false;
          }, 2000);
        }

        // If user hasn't completed onboarding and hasn't skipped it, redirect to onboarding.
        if (!status.onboarding_completed && !status.onboarding_skipped) {
          setCurrentView('onboarding');
        }
        if (status.onboarding_skipped && !status.onboarding_completed) {
          // Show reminder banner if they skipped
          setShowOnboardingReminder(true);
          // Start tour if not completed (tour should start after skip too)
          if (!status.tour_completed && currentView === 'feed') {
            setTimeout(() => setRunTour(true), 1500);
          }
        } else if (status.onboarding_completed && !status.tour_completed) {
          // Onboarding done but tour not yet seen.
          if (currentView === 'feed') {
            setTimeout(() => setRunTour(true), 1500);
          }
        }
      }
    };

    if (!loading && user) {
      checkOnboardingStatus();
    }
  }, [user, loading, currentView]);

  // Initialize push notifications when user is authenticated
  useEffect(() => {
    if (!loading && user) {
      // Initialize push notifications (only on native platforms)
      PushTokenService.initialize().catch((error) => {
        console.error('Failed to initialize push notifications:', error);
      });
    }

    // Cleanup on unmount or logout
    return () => {
      if (!user) {
        PushTokenService.cleanup().catch((error) => {
          console.error('Failed to cleanup push notifications:', error);
        });
      }
    };
  }, [user, loading]);

  // Handle hash-based entry (e.g. /#onboarding) without hard navigation
  useEffect(() => {
    const hash = location.hash;
    if (hash === '#onboarding') {
      setCurrentView('onboarding');
      // Clear the hash to prevent re-triggering on refresh
      navigate(`${location.pathname}${location.search}`, { replace: true });
    } else if (hash === '#profile') {
      setCurrentView('profile');
      // Clear the hash to prevent re-triggering on refresh
      navigate(`${location.pathname}${location.search}`, { replace: true });
    }
  }, [location.hash, location.pathname, location.search, navigate]);

  // ── Deep-link + share referral handling ─────────────────────────────────
  // useShareDeepLink handles: URL param capture, auto-friend the referrer,
  // and routing to the shared content once the user is authenticated.
  // It is wired up below (after nav helpers are defined) via shareDeepLinkNavRef.

  useEffect(() => {
    // MainApp useEffect starting
    loadEvents();

    // Check for intended view from localStorage (for navigation from other pages)
    const intendedView = localStorage.getItem('intendedView');
    if (intendedView) {
      if (intendedView === 'onboarding') {
        setCurrentView('onboarding');
        localStorage.removeItem('intendedView');
      } else if (['feed', 'search', 'profile'].includes(intendedView)) {
        setCurrentView(intendedView as ViewType);
        // Clear the intended view to prevent re-triggering
        localStorage.removeItem('intendedView');
      }
    }

    // Add keyboard shortcut for testing login (Ctrl/Cmd + L)
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'l') {
        event.preventDefault();
        // Login shortcut triggered
        setShowAuth(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    // Listen for unified search user-profile navigation
    const handleOpenUserProfile = (e: Event) => {
      const detail = (e as CustomEvent).detail as { userId?: string };
      if (detail?.userId) {
        setProfileUserId(detail.userId);
        setCurrentView('profile');
      }
    };

    // Listen for event details navigation
    const handleOpenEventDetails = async (e: Event) => {
      const detail = (e as CustomEvent).detail as { event?: any; eventId?: string };
      if (detail?.event) {
        // Store the event data in localStorage for the feed to pick up
        localStorage.setItem('selectedEvent', JSON.stringify(detail.event));
        // Navigate to feed where the event modal will open
        setCurrentView('feed');
      } else if (detail?.eventId) {
        // If only eventId is provided, fetch the event first
        try {
          const { data: eventData, error } = await supabase
            .from('events')
            .select('*')
            .eq('id', detail.eventId)
            .single();

          if (eventData && !error) {
            localStorage.setItem('selectedEvent', JSON.stringify(eventData));
            setCurrentView('feed');
          }
        } catch (error) {
          console.error('Error fetching event:', error);
        }
      }
    };

    const handleSynthNavigate = (e: Event) => {
      const detail = (e as CustomEvent).detail as { view?: string; chatId?: string };
      if (!detail?.view) return;

      switch (detail.view) {
        case 'notifications':
          setCurrentView('notifications');
          break;
        case 'discover':
          setCurrentView('search');
          break;
        case 'chat':
          if (detail.chatId) {
            setChatId(detail.chatId);
          }
          setCurrentView('chat');
          break;
        default:
          setCurrentView('feed');
      }
    };

    window.addEventListener('open-user-profile', handleOpenUserProfile as EventListener);
    window.addEventListener('open-event-details', handleOpenEventDetails as EventListener);
    window.addEventListener('synth-navigate', handleSynthNavigate as EventListener);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('open-user-profile', handleOpenUserProfile as EventListener);
      window.removeEventListener('open-event-details', handleOpenEventDetails as EventListener);
      window.removeEventListener('synth-navigate', handleSynthNavigate as EventListener);
    };
  }, []);

  // Handle session expiration
  useEffect(() => {
    if (sessionExpired) {
      setCurrentView('feed');
      setShowAuth(true); // Force show auth modal
    }
  }, [sessionExpired]);

  // Defensive auth-state sync: if a signed-in session transitions to signed-out,
  // force an auth-safe view to prevent rendering authenticated screens with null user.
  useEffect(() => {
    if (!loading && !user?.id) {
      setCurrentView('auth');
      setMenuOpen(false);
    }
  }, [loading, user?.id]);

  // A session that arrives any other way (another tab, deep link) must not leave a signed-in
  // user parked on the Auth screen.
  useEffect(() => {
    if (!loading && user?.id && currentView === 'auth' && !onboardingExitInProgressRef.current) {
      setCurrentView('feed');
    }
  }, [loading, user?.id, currentView]);

  // Handle API key errors as session expiration
  useEffect(() => {
    const handleApiError = (event: CustomEvent) => {
      if (event.detail?.message?.includes('Invalid API key')) {
        setShowAuth(true);
      }
    };

    window.addEventListener('api-error', handleApiError as EventListener);
    return () => window.removeEventListener('api-error', handleApiError as EventListener);
  }, []);

  useEffect(() => {
    const handlePushReceived = (e: Event) => {
      const detail = (e as CustomEvent).detail as { title?: string; body?: string };
      toast({
        title: detail?.title ?? 'New notification',
        description: detail?.body,
        duration: 5000,
      });
    };

    window.addEventListener('synth-push-received', handlePushReceived as EventListener);
    return () => window.removeEventListener('synth-push-received', handlePushReceived as EventListener);
  }, []);

  const [showAuth, setShowAuth] = useState(false);
  const [settingsInitialView, setSettingsInitialView] = useState<SettingsModalView>('menu');
  const settingsReturnViewRef = useRef<ViewType>('profile');
  // hasCheckedFriendCelebration removed — celebration is now triggered manually via buttons
  const [menuOpen, setMenuOpen] = useState(false);

  // Lock body scroll when menu is open
  useLockBodyScroll(menuOpen);

  const handleForceLogin = () => {
    setShowAuth(true);
  };

  const handleAuthSuccess = async () => {
    setShowAuth(false);
    resetSessionExpired(); // Reset session expired state on successful login
    onboardingExitInProgressRef.current = false; // Re-enable onboarding redirects after auth
    if (currentView === 'auth') {
      setCurrentView('feed');
    }
  };

  const loadEvents = async () => {
    // Loading events
    try {
      // Check if session is expired before making any requests
      if (sessionExpired || !user) {
        // Session expired or no user, skipping events load
        return;
      }

      const { data, error } = await supabase
        .from('events')
        .select('*')
        .order('event_date', { ascending: true });

      if (error) throw error;
      // Events loaded

      // Transform database events to EventCard format
      const transformedEvents: EventCardEvent[] = (data || []).map((event: any) => ({
        id: event.id,
        title: event.title || event.event_name || 'Untitled Event',
        venue: event.venue || event.location || 'Unknown Venue',
        date: event.event_date || event.date || new Date().toISOString().split('T')[0],
        time: event.event_time || event.time || 'TBD',
        category: 'music' as const, // Default to music for now
        description: event.description || 'No description available',
        image: event.image || getFallbackEventImage(event.id || event.title || event.event_name || 'synth-event'),
        price: event.event_price || undefined,
        attendeeCount: Math.floor(Math.random() * 100) + 1 // Mock attendee count
      }));

      setEvents(transformedEvents);
    } catch (error) {
      // Error loading events
    }
  };

  const handleEventSwipe = async (eventId: string, direction: 'like' | 'pass') => {
    if (!user?.id) return;

    try {
      if (direction === 'like') {
        await UserEventService.setEventInterest(user.id, eventId, true);
      }
    } catch (error) {
      // Error handling event swipe
    }
  };

  // Scroll to top whenever the view changes
  useEffect(() => {
    scrollAppToTop('auto');
    // Update prevView ref AFTER the render cycle so it reflects the just-left view
    return () => { prevViewRef.current = currentView; };
  }, [currentView]);

  const getViewTransitionClass = (prev: ViewType, next: ViewType): string => {
    if (prev === next) return '';
    if (next === 'notifications' || next === 'streaming-stats') return 'view-enter-up';
    if (next === 'feed') return 'view-enter-left';
    return 'view-enter-right';
  };
  const transitionClass = getViewTransitionClass(prevViewRef.current, currentView);

  const handleViewChange = (view: ViewType) => {
    // View changing
    setCurrentView(view);

    // Special handling for profile navigation
    if (view === 'profile') {
      // If we're already on profile and clicking profile again, go to own profile
      if (currentView === 'profile') {
        setProfileUserId(undefined); // Clear to show own profile
      }
    } else {
      // Clear profileUserId when navigating away from profile
      setProfileUserId(undefined);
    }

    // Clear chatUserId when navigating away from chat
    if (view !== 'chat') {
      setChatUserId(undefined);
    }
  };

  // Hide bottom nav / rail when a chat thread is open on phone-style layouts only.
  // On web-desktop, keep the rail mounted so WebAppShell does not remount and wipe chat selection.
  const showPrimaryNav =
    !hideNavigation &&
    currentView !== 'profile-edit' &&
    currentView !== 'settings' &&
    (currentView !== 'chat' || !isChatSelected || layoutMode === 'web-desktop');

  const showBottomNavChrome =
    showPrimaryNav && layoutMode !== 'web-desktop' && !(currentView === 'chat' && isChatSelected);
  const showDesktopRail = showPrimaryNav && layoutMode === 'web-desktop';
  const webDesktopContentClass = showDesktopRail
    ? getWebDesktopMainContentClass(currentView as MainAppViewForLayout)
    : '';
  const sideMenuAnchor: 'left' | 'right' = layoutMode === 'web-desktop' ? 'left' : 'right';
  const isGlobalArtistOrVenueOpen =
    detailModal.open && (detailModal.type === 'artist' || detailModal.type === 'venue');

  const { items: mainNavItems, handleItemClick: handleMainNavItemClick } = useMainNavItems({
    currentView: navViewForBottomNav as MainNavCurrentView,
    onViewChange: (v) => handleViewChange(v as ViewType),
    onOpenEventReview: () => setShowEventReviewModal(true),
    profileUserId,
    interactionSource: layoutMode === 'web-desktop' ? 'web_rail' : 'bottom_nav',
    onTabRefresh: (tabId) => {
      if (tabId === 'home') setHomeFeedKey((prev) => prev + 1);
      else if (tabId === 'discover') setDiscoverKey((prev) => prev + 1);
      else if (tabId === 'messages') {
        setIsChatSelected(false);
        setChatKey((prev) => prev + 1);
      } else if (tabId === 'profile') setProfileKey((prev) => prev + 1);
    },
  });

  const handleProfileEdit = () => {
    // Navigate to profile edit view
    // Navigating to profile edit
    setCurrentView('profile-edit');
  };

  const openSettingsPage = (view: SettingsModalView = 'menu') => {
    settingsReturnViewRef.current = currentView;
    setSettingsInitialView(view);
    setCurrentView('settings');
  };

  // Set by the /connect/pickfive route (Pick Five's Connect button).
  useEffect(() => {
    let pending: string | null = null;
    try {
      pending = sessionStorage.getItem('synth:openSettingsView');
      sessionStorage.removeItem('synth:openSettingsView');
    } catch {
      return;
    }
    if (pending === 'pickfive') openSettingsPage('pickfive');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loading || !user?.id) return;
    let pending: string | null = null;
    let pendingProfileId: string | null = null;
    try {
      pending = sessionStorage.getItem('synth:openView');
      if (pending === 'profile-edit') sessionStorage.removeItem('synth:openView');
      pendingProfileId = sessionStorage.getItem('synth:openUserProfileId');
      if (pendingProfileId) {
        sessionStorage.removeItem('synth:openUserProfileId');
        sessionStorage.removeItem('synth:openUserProfileUsername');
      }
    } catch {
      return;
    }
    if (pending === 'profile-edit') setCurrentView('profile-edit');
    if (pendingProfileId) {
      setProfileUserId(pendingProfileId);
      setCurrentView('profile');
    }
  }, [loading, user?.id]);

  const handleProfileSettings = () => {
    openSettingsPage('menu');
  };

  const handleProfileSave = () => {
    // Navigate back to profile view after saving
    // Profile saved, navigating back to profile view
    setCurrentView('profile');
  };

  const handleSignOut = async () => {
    try {
      setCurrentView('auth');
      setMenuOpen(false);
      await signOut();
      setShowAuth(false); // Hide auth modal
    } catch (error: any) {
      // Error signing out
    }
  };

  const handleBack = () => {
    // Check if we came from profile when in chat
    if (currentView === 'chat') {
      const chatFromProfile = sessionStorage.getItem('chatFromProfile');
      const chatFromProfileUserId = sessionStorage.getItem('chatFromProfileUserId');
      if (chatFromProfile === 'true' && chatFromProfileUserId) {
        // Return to profile
        sessionStorage.removeItem('chatFromProfile');
        sessionStorage.removeItem('chatFromProfileUserId');
        setProfileUserId(chatFromProfileUserId);
        setCurrentView('profile');
        setChatUserId(undefined);
        return;
      }
    }

    // Use browser history navigation if available, otherwise fallback to feed
    // This allows back button to return to previous screen instead of always going to feed
    if (window.history.length > 1) {
      window.history.back();
    } else {
    setCurrentView('feed');
    // Clear chatUserId when going back to feed
    setChatUserId(undefined);
    }
  };

  const handleNavigateToNotifications = (filter?: 'friends_only' | 'exclude_friends') => {
    setNotificationFilter(filter);
    setCurrentView('notifications');
  };

  const handleNavigateToEvent = async (eventId: string): Promise<'opened' | 'missing' | 'failed'> => {
    try {
      const { event: normalizedEvent, error } = await fetchEventForModal(eventId);
      if (error) {
        console.error('Error fetching event:', error);
        return 'failed';
      }

      if (!normalizedEvent) {
        console.warn('Event not found for id:', eventId);
        return 'missing';
      }

      localStorage.setItem('selectedEvent', JSON.stringify(normalizedEvent));
      setCurrentView('feed');

      const open = () => {
        window.dispatchEvent(
          new CustomEvent('open-event-details', {
            detail: { event: normalizedEvent },
          })
        );
      };
      open();
      setTimeout(open, 300);
      setTimeout(open, 1000);
      return 'opened';
    } catch (error) {
      console.error('Error navigating to event:', error);
      return 'failed';
    }
  };

  const handleNavigateToArtist = (artistId: string) => {
    // Dispatch custom event to open artist detail modal (works in both web and mobile)
    window.dispatchEvent(new CustomEvent('open-artist-card', {
      detail: {
        artistId: artistId,
        artistName: artistId // Will be resolved by the modal
      }
    }));
  };

  const handleNavigateToVenue = (venueName: string) => {
    // Dispatch custom event to open venue detail modal (works in both web and mobile)
    window.dispatchEvent(new CustomEvent('open-venue-card', {
      detail: {
        venueId: venueName,
        venueName: venueName
      }
    }));
  };

  const handleNavigateToReview = (reviewId: string, commentId?: string) => {
    setReviewToOpen({ reviewId, commentId });
    setCurrentView('feed');
  };

  // Home opens the review, and only listens while it is on screen: wait until it is.
  useEffect(() => {
    if (!reviewToOpen || currentView !== 'feed') return;
    window.dispatchEvent(new CustomEvent('open-review-by-id', { detail: reviewToOpen }));
    setReviewToOpen(null);
  }, [reviewToOpen, currentView]);

  // ── Share deep-link hook ────────────────────────────────────────────────────
  // Handles: URL param capture, Universal Links, native SynthDeepLinkRouter events,
  // auto-friend the referrer, route to shared content + welcome toast.
  useShareDeepLink({
    userId:  user?.id,
    loading,
    onNavigate: (instruction) => {
      if (instruction.type === 'event') {
        handleNavigateToEvent(instruction.id);
      } else if (instruction.type === 'review' && instruction.reviewId) {
        handleNavigateToReview(instruction.reviewId);
      } else if (instruction.type === 'artist') {
        handleNavigateToArtist(instruction.id);
      } else if (instruction.type === 'venue') {
        handleNavigateToVenue(instruction.id);
      }
    },
  });

  const handleNavigateToProfile = (userId?: string, tab?: ProfileTab) => {
    setCurrentView('profile');
    if (tab) {
      sessionStorage.setItem('profileTab', tab);
    } else {
      sessionStorage.removeItem('profileTab');
    }
    setProfileUserId(userId);
  };

  const handleNavigateToChat = (userIdOrChatId: string) => {
    // Check if this is a chatId (UUID format) or userId
    const isChatId = userIdOrChatId.includes('-') && userIdOrChatId.length === 36;

    if (isChatId) {
      // This is a group chat ID
      setChatId(userIdOrChatId);
      setChatUserId(undefined); // Clear direct chat
    } else {
      // This is a user ID for direct chat
      setChatUserId(userIdOrChatId);
      setChatId(undefined); // Clear group chat
    }
    setCurrentView('chat');
    setIsChatSelected(false); // Reset chat selected state when navigating to chat view
  };

  const handleMenuToggle = () => {
    setMenuOpen(!menuOpen);
  };

  const handleMenuClose = () => {
    setMenuOpen(false);
  };

  const handleOnboardingComplete = async () => {
    // Set guard to prevent immediate redirect back to onboarding
    onboardingExitInProgressRef.current = true;

    // Onboarding just saved a username; don't leave a stale "pick a username" modal up.
    setUsernameRequired(null);
    setCurrentView('feed');
    setShowOnboardingReminder(false);
    // Ensure we're on home route without full reload (also clears any lingering hash)
    navigate('/', { replace: true });

    // Check if user should see the tour (works for both completed and skipped)
    if (user) {
      const status = await OnboardingService.checkOnboardingStatus(user.id);
      if (status && !status.tour_completed) {
        // Delay tour start slightly so feed loads first
        setTimeout(() => setRunTour(true), 1000);
      }

      // Reset guard after 3 seconds or after confirming status is persisted
      setTimeout(() => {
        onboardingExitInProgressRef.current = false;
      }, 3000);
    }
  };

  const handleOnboardingReminderComplete = () => {
    setCurrentView('onboarding');
  };

  const handleTourFinish = () => {
    setRunTour(false);
  };

  if (loading) {
    return <SynthStageLoader text="Loading Synth" />;
  }

  // Show auth if no user, session expired, or auth requested
  if (showAuth || sessionExpired || !user?.id) {
    return <Auth onAuthSuccess={handleAuthSuccess} />;
  }

  // Show API key error banner only when there are actual API key issues
  const showApiKeyError = false; // Set to true if you want to force show the API key error banner

  const renderCurrentView = () => {
    // Rendering current view
    switch (currentView) {
      case 'auth':
        return <Auth onAuthSuccess={handleAuthSuccess} />;
      case 'onboarding':
        return (
          <OnboardingFlow
            onComplete={handleOnboardingComplete}
            onExit={() => {
              // Exiting onboarding must sign out, or <Auth/> renders to a user who is
              // still signed in and the ONLY things that clear the guard below are a
              // successful sign-in or completing onboarding - neither reachable from
              // that screen, so they were stranded until a page reload.
              //
              // The sign-out itself lives in OnboardingFlow.handleExit, which runs before
              // calling this. Doing it here too fired two sign-out round-trips on one
              // Back press. Keeping it in the component means it holds for every caller,
              // not just this one.
              onboardingExitInProgressRef.current = true;
              setCurrentView('auth');
            }}
          />
        );
      case 'feed':
        return (
          <HomeFeed
            key={homeFeedKey}
            currentUserId={user.id}
            onNavigateToNotifications={handleNavigateToNotifications}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToEvent={handleNavigateToEvent}
            onNavigateToArtist={handleNavigateToArtist}
            onNavigateToVenue={handleNavigateToVenue}
            onNavigateToChat={handleNavigateToChat}
            onViewChange={handleViewChange}
            menuOpen={menuOpen}
            onMenuClick={handleMenuToggle}
            hideHeader={
              (detailModal.open &&
                (detailModal.type === 'artist' || detailModal.type === 'venue')) ||
              isEventDetailsOpen
            }
            refreshTrigger={refreshTrigger}
            webDesktopChrome={webDesktopChrome}
          />
        );
      case 'search':
        return (
          <DiscoverView
            key={discoverKey}
            currentUserId={user.id}
            onBack={handleBack}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToChat={handleNavigateToChat}
            onNavigateToNotifications={handleNavigateToNotifications}
            onViewChange={handleViewChange}
            menuOpen={menuOpen}
            onMenuClick={handleMenuToggle}
            webDesktopChrome={webDesktopChrome}
          />
        );
      case 'profile':
        return (
          <ProfileView
            // A new screen per person: a slow answer about the last one must not land on this one.
            key={`${profileKey}:${profileUserId ?? 'me'}`}
            currentUserId={user.id}
            profileUserId={profileUserId}
            onBack={handleBack}
            onEdit={handleProfileEdit}
            onSettings={handleProfileSettings}
            onSignOut={handleSignOut}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToChat={handleNavigateToChat}
            onNavigateToNotifications={handleNavigateToNotifications}
            onNavigateToDiscover={profileUserId ? () => { setProfileUserId(undefined); setCurrentView('search'); } : undefined}
            menuOpen={menuOpen}
            onMenuClick={handleMenuToggle}
            hideHeader={
              (detailModal.open &&
                (detailModal.type === 'artist' || detailModal.type === 'venue')) ||
              isEventDetailsOpen
            }
            refreshTrigger={refreshTrigger}
            webDesktopChrome={webDesktopChrome}
          />
        );
      case 'profile-edit':
        return (
          <ProfileEdit
            currentUserId={user.id}
            onBack={() => setCurrentView('profile')}
            onSave={handleProfileSave}
          />
        );
      case 'settings':
        return (
          <SettingsModal
            variant="page"
            isOpen
            initialView={settingsInitialView}
            userEmail={user.email}
            onSignOut={handleSignOut}
            onClose={() => {
              setCurrentView(settingsReturnViewRef.current);
              setSettingsInitialView('menu');
            }}
          />
        );
      case 'notifications':
        return (
          <NotificationsPage
            currentUserId={user.id}
            onBack={() => setCurrentView('feed')}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToEvent={handleNavigateToEvent}
            onNavigateToArtist={handleNavigateToArtist}
            onNavigateToVenue={handleNavigateToVenue}
            onNavigateToChat={handleNavigateToChat}
            onNavigateToReview={handleNavigateToReview}
            // Event-less notifications fall back to browsing shows, which live on Home now (not Community).
            onNavigateToDiscover={() => setCurrentView('feed')}
            onNavigateToVerification={() => openSettingsPage('verification')}
            filter={notificationFilter}
          />
        );
      case 'chat':
        return (
          <UnifiedChatView
            key={chatKey}
            currentUserId={user.id}
            onBack={handleBack}
            menuOpen={menuOpen}
            onMenuClick={handleMenuToggle}
            hideHeader={hideNavigation}
            onChatSelected={setIsChatSelected}
            webDesktopChrome={webDesktopChrome}
          />
        );
      case 'streaming-stats':
        return <StreamingStatsPage onBack={() => setCurrentView('feed')} />;
      case 'calendar':
        return (
          <CalendarPage
            currentUserId={user.id}
            onBack={() => setCurrentView('feed')}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToChat={handleNavigateToChat}
          />
        );
      case 'analytics':
        // Render the appropriate analytics dashboard based on account type
        if (!accountInfo) {
            return (
              <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: 'var(--neutral-50)', paddingBottom: 'var(--spacing-bottom-nav, 32px)' }}>
                <div className="text-center">
                  <p style={{ color: 'var(--neutral-600)' }}>Loading account information...</p>
                </div>
              </div>
            );
        }

        console.log('🔍 MainApp: Account info for analytics:', accountInfo);
        console.log('🔍 MainApp: Account type:', accountInfo.account_type);

        switch (accountInfo.account_type) {
          case 'creator':
            console.log('🔍 MainApp: Rendering CreatorAnalyticsDashboard');
            return <CreatorAnalyticsDashboard />;
          case 'business':
            console.log('🔍 MainApp: Rendering BusinessAnalyticsDashboard');
            return <BusinessAnalyticsDashboard />;
          case 'admin':
            console.log('🔍 MainApp: Rendering AdminAnalyticsDashboard');
            return <AdminAnalyticsDashboard />;
          default:
            console.log('🔍 MainApp: Unknown account type, showing not available message');
            return (
              <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: 'var(--neutral-50)', paddingBottom: 'var(--spacing-bottom-nav, 32px)' }}>
                <div className="text-center">
                  <p style={{ color: 'var(--neutral-600)' }}>Analytics not available for your account type.</p>
                  <p style={{
                    fontFamily: 'var(--font-family)',
                    fontSize: 'var(--typography-meta-size, 16px)',
                    fontWeight: 'var(--typography-meta-weight, 500)',
                    lineHeight: 'var(--typography-meta-line-height, 1.5)',
                    color: 'var(--neutral-600)',
                    marginTop: 'var(--spacing-small, 12px)'
                  }}>Account type: {accountInfo.account_type}</p>
                </div>
              </div>
            );
        }
      case 'events':
        return (
          <div className="min-h-screen p-6" style={{ backgroundColor: 'var(--neutral-50)', paddingBottom: 'var(--spacing-bottom-nav, 32px)' }}>
            <MyEventsManagementPanel />
          </div>
        );
      default:
        return (
          <UnifiedFeed
            currentUserId={user.id}
            onBack={handleBack}
            onViewChange={handleViewChange}
            onNavigateToNotifications={handleNavigateToNotifications}
            onNavigateToProfile={handleNavigateToProfile}
            onNavigateToChat={handleNavigateToChat}
          />
        );
    }
  };

  // Don't show normal UI if in onboarding/auth landing
  if (currentView === 'onboarding' || currentView === 'auth') {
    return <Suspense fallback={<SynthStageLoader text="Loading Synth" />}>{renderCurrentView()}</Suspense>;
  }

  if (usernameRequired !== null) {
    return (
      <UsernameRequiredModal
        currentUsername={usernameRequired}
        onComplete={() => setUsernameRequired(null)}
      />
    );
  }

  if (emailRequired) {
    return (
      <EmailRequiredModal
        onComplete={() => setEmailRequired(false)}
      />
    );
  }

  return (
    <div
      className="flex h-full flex-col"
      style={{
        height: '100%',
        minHeight: 0,
        overflow: 'hidden',
        paddingBottom: showBottomNavChrome
          ? 'max(5rem, calc(5rem + env(safe-area-inset-bottom, 0px)))'
          : 0,
        backgroundColor: 'var(--neutral-50)',
        // Set CSS variable for top banner height so MobileHeader positions below it
        '--onboarding-banner-height': !hideNavigation
          ? `${showOnboardingReminder ? 60 : 0}px`
          : '0px',
        // Set CSS variable for header padding-top: when banner is visible, no safe area padding needed
        // (banner already accounts for it); when banner is not visible, header needs safe area padding
        '--mobile-header-padding-top': showOnboardingReminder && !hideNavigation ? '0px' : 'env(safe-area-inset-top, 0px)',
      } as React.CSSProperties}
    >
      {/* Onboarding Reminder Banner */}
      {showOnboardingReminder && !hideNavigation && (
        <OnboardingReminderBanner
          onComplete={handleOnboardingReminderComplete}
          onDismiss={() => setShowOnboardingReminder(false)}
        />
      )}
      {/* Header for artist/venue pages opened from anywhere. On desktop the page draws its own. */}
      {isGlobalArtistOrVenueOpen && layoutMode !== 'web-desktop' && (
        <MobileHeader
          alignLeft={true}
          leftIcon="left"
          onLeftIconClick={handleCloseGlobalDetail}
          rightButton={
            <button
              className="mobile-header__menu-button"
              onClick={handleShareGlobalDetail}
              aria-label="Share"
              type="button"
            >
              <span
                style={{
                  display: 'inline-flex',
                  width: 24,
                  height: 24,
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--neutral-900)',
                }}
              >
                {/* Using an inline SVG here to avoid additional icon imports */}
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="18" cy="5" r="3" />
                  <circle cx="6" cy="12" r="3" />
                  <circle cx="18" cy="19" r="3" />
                  <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                  <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                </svg>
              </span>
            </button>
          }
        >
          <h1
            className="font-bold truncate"
            style={{
              fontFamily: 'var(--font-family)',
              fontSize: 'var(--typography-h2-size, 24px)',
              fontWeight: 'var(--typography-h2-weight, 700)',
              lineHeight: 'var(--typography-h2-line-height, 1.3)',
              color: 'var(--neutral-900)',
            }}
          >
            {detailModal.type === 'artist'
              ? detailModal.artistName
              : detailModal.type === 'venue'
              ? detailModal.venueName
              : ''}
          </h1>
        </MobileHeader>
      )}

      {/* API Key Error Banner - Only show if there's actually an API key issue */}
      {showApiKeyError && !hideNavigation && (
        <div
          className="border-l-4 p-4 mb-4"
          style={{
            backgroundColor: 'var(--status-error-050)',
            borderColor: 'var(--status-error-500)',
            color: 'var(--status-error-500)',
            marginTop: 'env(safe-area-inset-top, 0px)'
          }}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold">API Key Error Detected</p>
              <p className="text-sm">Your Supabase API key is invalid. Please check your configuration.</p>
            </div>
            <button
              onClick={handleForceLogin}
              className="px-4 py-2 rounded"
              style={{ backgroundColor: 'var(--status-error-500)', color: 'var(--on-accent)' }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--status-error-500)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--status-error-500)'; }}
            >
              Go to Login
            </button>
          </div>
        </div>
      )}

      <WebAppShell
        enabled={showDesktopRail}
        rail={
          <WebDesktopRail
            items={mainNavItems}
            onItemClick={handleMainNavItemClick}
            onOpenMenu={handleMenuToggle}
            menuBadgeCount={menuNotificationBadgeCount}
          />
        }
        mainContentClassName={webDesktopContentClass}
        mainKey={currentView}
        transitionClass={transitionClass}
      >
        <Suspense fallback={<SynthLoadingScreen />}>{renderCurrentView()}</Suspense>
      </WebAppShell>

      <GlobalDetailModals
        userId={user?.id ?? ''}
        detailModal={detailModal}
        manualArtistDetail={manualArtistDetail}
        eventDetailsFromVenueOpen={eventDetailsFromVenueOpen}
        selectedEventFromVenue={selectedEventFromVenue}
        selectedEventFromVenueInterested={selectedEventFromVenueInterested}
        onCloseDetailModal={handleCloseGlobalDetail}
        onCloseEventDetailsFromVenue={() => {
          setEventDetailsFromVenueOpen(false);
          setSelectedEventFromVenue(null);
        }}
        onEventFromVenueChange={(newEvent, isInterested) => {
          setSelectedEventFromVenue(newEvent);
          setSelectedEventFromVenueInterested(isInterested ?? false);
        }}
        onInterestToggle={async (_eventId, interested) => {
          setSelectedEventFromVenueInterested(interested);
        }}
        onNavigateToProfile={handleNavigateToProfile}
        onNavigateToChat={handleNavigateToChat}
        onEventClickFromVenue={handleEventClickFromVenue}
        closeManualArtistDetail={closeManualArtistDetail}
        toggleManualArtistFollow={toggleManualArtistFollow}
      />

      {showBottomNavChrome && !menuOpen ? (
        <BottomNavAdapter items={mainNavItems} onItemClick={handleMainNavItemClick} />
      ) : null}

      {/* New Side Menu */}
      <SideMenu
        isOpen={menuOpen}
        onClose={handleMenuClose}
        onToggle={handleMenuToggle}
        onNavigateToNotifications={handleNavigateToNotifications}
        onNavigateToProfile={handleNavigateToProfile}
        onNavigateToSettings={() => openSettingsPage()}
        onNavigateToCalendar={() => setCurrentView('calendar')}
        onNavigateToStreamingStats={() => setCurrentView('streaming-stats')}
        onNavigateToVerification={() => {
          handleNavigateToProfile(undefined, 'passport');
        }}
        onSignOut={handleSignOut}
        anchor={sideMenuAnchor}
      />

      <GlobalModals
        userId={user?.id ?? ''}
        userEmail={user?.email}
        friendMatchSelfDisplayName={
          (user?.user_metadata?.full_name as string | undefined) ??
          (user?.user_metadata?.name as string | undefined) ??
          user?.email?.split('@')[0] ??
          null
        }
        onSignOut={handleSignOut}
        showEventReviewModal={showEventReviewModal}
        eventReviewPrefill={eventReviewPrefill}
        onCloseEventReview={() => {
          setShowEventReviewModal(false);
          setEventReviewPrefill(null);
        }}
        onReviewSubmitted={() => {
          setShowEventReviewModal(false);
          setEventReviewPrefill(null);
          setRefreshTrigger((prev) => prev + 1);
        }}
        showFriendTaggedInviteModal={showFriendTaggedInviteModal}
        friendTaggedInviteNotification={friendTaggedInviteNotification}
        onCloseFriendTaggedInviteModal={() => {
          setShowFriendTaggedInviteModal(false);
          setFriendTaggedInviteNotification(null);
        }}
        onWriteReview={(prefillEvent) => {
          setEventReviewPrefill(prefillEvent);
          setShowEventReviewModal(true);
          setShowFriendTaggedInviteModal(false);
          setFriendTaggedInviteNotification(null);
        }}
        friendCelebration={friendCelebration}
        onCloseFriendCelebration={() => setFriendCelebration(null)}
        onCelebrationEventClick={(eventId) => {
          window.dispatchEvent(new CustomEvent('open-event-details', { detail: { eventId } }));
        }}
        onCelebrationArtistClick={(artistId, artistName) => {
          window.dispatchEvent(new CustomEvent('open-artist-card', { detail: { artistId, artistName } }));
        }}
        onCelebrationVenueClick={(venueId, venueName) => {
          window.dispatchEvent(new CustomEvent('open-venue-card', { detail: { venueId, venueName } }));
        }}
      />

      {/* Onboarding Tour */}
      {runTour ? (
        <Suspense fallback={null}>
          <OnboardingTour run={runTour} onFinish={handleTourFinish} onViewChange={handleViewChange} />
        </Suspense>
      ) : null}
    </div>
  );
};
