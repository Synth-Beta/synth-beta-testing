import React, { useEffect, useRef, useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Pressable, ActivityIndicator, Alert } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, MessageCircle, MoreVertical, UserPlus, UserCheck, UserX } from 'lucide-react-native';
import { SynthText } from '../../src/components/SynthText';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { supabase } from '../../src/integrations/supabase/client';
import { ChatService } from '../../src/services/chatService';
import { Image as ExpoImage } from 'expo-image';
import { EventCard } from '../../src/components/Feed/EventCard';
import { ProfilePassportPanel } from '../../src/components/profile/ProfilePassportPanel';
import { ProfileMyEventsPanel, type ProfileMyEventsPanelHandle } from '../../src/components/profile/ProfileMyEventsPanel';
import { ProfileScreenSkeleton } from '../../src/components/skeletons/ProfileScreenSkeleton';
import { MyEventsService, type InterestedEventItem } from '../../src/services/myEventsService';
import { PassportService, type ProfileTimelineItem, type ProfileStats } from '../../src/services/passportService';
import { EventService } from '../../src/services/eventService';
import { NotificationService } from '../../src/services/notificationService';
import { createFriendRequest, fetchFriendStatus, type FriendStatus } from '@synth/shared';
import { LoadFailed } from '../../src/components/LoadFailed';
import { showToast } from '../../src/components/Toast';
import { leaveAfterBlock } from '../../src/components/leaveAfterBlock';
import { promptReportUser } from '../../src/components/promptReportUser';

export default function PublicUserProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'events' | 'interested' | 'passport'>('events');
  const [selfId, setSelfId] = useState<string | null>(null);
  const [profile, setProfile] = useState<{
    name: string | null;
    username: string | null;
    avatar_url: string | null;
    bio: string | null;
    is_public_profile: boolean;
  } | null>(null);
  const [interestedEvents, setInterestedEvents] = useState<InterestedEventItem[]>([]);
  const [interestedState, setInterestedState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const reviewsPanelRef = useRef<ProfileMyEventsPanelHandle>(null);
  const [timeline, setTimeline] = useState<ProfileTimelineItem[]>([]);
  const [profileStats, setProfileStats] = useState<ProfileStats | null>(null);
  const [friendStatus, setFriendStatus] = useState<FriendStatus | 'unknown'>('unknown');
  const [loadFailed, setLoadFailed] = useState(false);
  const loadIdRef = useRef(0);
  const [friendLoading, setFriendLoading] = useState(false);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const [isBlocked, setIsBlocked] = useState(false);

  const refreshFriendStatus = useCallback(async () => {
    if (!id || !selfId || id === selfId) return;
    try {
      const next = await fetchFriendStatus(supabase as any, selfId, id);
      setFriendStatus(next.status);
      setPendingRequestId(next.requestId);
      return next.status;
    } catch (e) {
      console.warn('[publicProfile] friend status', e);
      setFriendStatus('unknown');
    }
  }, [id, selfId]);

  const loadInterested = useCallback(async () => {
    if (!id) return;
    const loadId = loadIdRef.current;
    setInterestedState('loading');
    try {
      const rows = await MyEventsService.getInterestedEvents(id);
      if (loadIdRef.current !== loadId) return;
      setInterestedEvents(rows);
      setInterestedState('ready');
    } catch (e) {
      console.warn('[publicProfile] interested', e);
      if (loadIdRef.current === loadId) setInterestedState('failed');
    }
  }, [id]);

  /** Becoming friends, or stopping, changes which of their reviews you may see. */
  const reloadAfterFriendChange = useCallback(async () => {
    if (!id) return;
    const loadId = loadIdRef.current;
    void reviewsPanelRef.current?.reload();
    const [stats, reviews] = await Promise.allSettled([
      PassportService.getProfileStats(id),
      PassportService.getTimeline(id),
    ]);
    if (loadIdRef.current !== loadId) return;
    if (stats.status === 'fulfilled') setProfileStats(stats.value);
    if (reviews.status === 'fulfilled') setTimeline(reviews.value);
  }, [id]);

  const load = useCallback(async () => {
    if (!id) return;
    // A slow answer about one person must not land on the next person's screen.
    const loadId = ++loadIdRef.current;
    const current = () => loadIdRef.current === loadId;
    setLoading(true);
    setLoadFailed(false);
    setProfileStats(null);
    setFriendStatus('unknown');
    setPendingRequestId(null);
    setIsBlocked(false);
    setInterestedEvents([]);
    setTimeline([]);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const me = session?.user?.id ?? null;
      if (!current()) return;
      setSelfId(me);
      const other = me && me !== id ? me : null;

      // These fill in by themselves. None of them may hold up the page or hide it by failing.
      const optional = <T,>(what: string, work: PromiseLike<T>, use: (value: T) => void) =>
        void Promise.resolve(work).then(
          (value) => { if (current()) use(value); },
          (e) => console.warn(`[publicProfile] ${what}`, e?.message ?? e)
        );
      void loadInterested();
      optional('timeline', PassportService.getTimeline(id), setTimeline);
      optional('stats', PassportService.getProfileStats(id), setProfileStats);
      if (other) {
        optional('block status', supabase.rpc('is_user_blocked', { p_user_id: id, p_by_user_id: other }), ({ data, error }) => {
          if (error) console.warn('[publicProfile] block status', error.message);
          setIsBlocked(data === true);
        });
      }

      const [{ data, error }, friend] = await Promise.all([
        supabase
          .from('users')
          .select('name, username, avatar_url, bio, is_public_profile')
          .eq('user_id', id)
          .maybeSingle(),
        other
          ? fetchFriendStatus(supabase as any, other, id).catch((e) => {
              console.warn('[publicProfile] friend status', e);
              return null;
            })
          : null,
      ]);
      if (!current()) return;
      if (error) throw error;
      setFriendStatus(friend?.status ?? 'unknown');
      setPendingRequestId(friend?.requestId ?? null);
      setProfile(
        data
          ? {
              name: data.name ?? null,
              username: data.username ?? null,
              avatar_url: data.avatar_url ?? null,
              bio: data.bio ?? null,
              is_public_profile: Boolean(data.is_public_profile),
            }
          : null
      );
    } catch (e) {
      if (!current()) return;
      console.warn('[publicProfile] load', e);
      setProfile(null);
      setLoadFailed(true);
    } finally {
      if (current()) setLoading(false);
    }
  }, [id, loadInterested]);

  useEffect(() => {
    void load();
  }, [load]);

  const openChat = async () => {
    if (!id || !selfId || id === selfId) return;
    const chatId = await ChatService.ensureDirectChat(selfId, id);
    if (chatId) {
      router.push(`/chat/${chatId}`);
      return;
    }
    showToast('You may need to be friends first, or try again in a moment.', { title: 'Could not open chat' });
  };

  const displayName = profile?.name || profile?.username || 'this user';

  const confirmAndUnfriend = useCallback(() => {
    if (!id || !selfId || id === selfId) return;
    Alert.alert(
      `Are you sure you want to unfriend ${displayName}?`,
      undefined,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setFriendLoading(true);
              try {
                const { error } = await supabase.rpc('unfriend_user', {
                  friend_user_id: id,
                });
                if (error) {
                  showToast('Please try again.', { title: 'Could not unfriend' });
                } else {
                  setFriendStatus('none');
                  setPendingRequestId(null);
                  void reloadAfterFriendChange();
                }
              } catch (e) {
                console.warn('[publicProfile] unfriend', e);
                showToast('Please try again.', { title: 'Could not unfriend' });
              } finally {
                setFriendLoading(false);
              }
            })();
          },
        },
      ]
    );
  }, [id, selfId, displayName, reloadAfterFriendChange]);

  const confirmAndCancelRequest = useCallback(() => {
    if (!id || !selfId || id === selfId || !pendingRequestId) return;
    Alert.alert(
      `Are you sure you want to cancel your friend request to ${displayName}?`,
      undefined,
      [
        { text: 'No', style: 'cancel' },
        {
          text: 'Yes',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setFriendLoading(true);
              try {
                const { error } = await supabase.rpc('cancel_friend_request', {
                  request_id: pendingRequestId,
                });
                if (error) {
                  showToast('Please try again.', { title: 'Could not cancel request' });
                } else {
                  setFriendStatus('none');
                  setPendingRequestId(null);
                }
              } catch (e) {
                console.warn('[publicProfile] cancel friend request', e);
                showToast('Please try again.', { title: 'Could not cancel request' });
              } finally {
                setFriendLoading(false);
              }
            })();
          },
        },
      ]
    );
  }, [id, selfId, pendingRequestId, displayName]);

  const handleFriendAction = useCallback(async () => {
    if (!id || !selfId || id === selfId) return;
    if (friendStatus === 'friends') {
      confirmAndUnfriend();
      return;
    }
    if (friendStatus === 'pending_sent') {
      confirmAndCancelRequest();
      return;
    }
    setFriendLoading(true);
    try {
    if (friendStatus === 'unknown') {
      await refreshFriendStatus();
    } else if (friendStatus === 'pending_received') {
      // Same RPC as the notifications feed: it also clears the request notification, and a
      // direct update that RLS blocks would otherwise show "Friends" with nothing changed.
      const accepted = pendingRequestId
        ? await NotificationService.acceptFriendRequest(pendingRequestId)
        : { ok: false };
      if (!accepted.ok) {
        showToast('Please try again.', { title: 'Could not accept request' });
      } else {
        setFriendStatus('friends');
        setPendingRequestId(null);
        void reloadAfterFriendChange();
      }
    } else {
      // Send a new friend request
      const result = await createFriendRequest(supabase as any, id);
      if (!result.ok && result.kind === 'network') {
        showToast('Check your connection and try again.', { title: 'Could not send request' });
      } else {
        // Ask again rather than assume "sent": if they had already asked you, this made you friends.
        if ((await refreshFriendStatus()) === 'friends') void reloadAfterFriendChange();
      }
    }
    } catch (e) {
      console.warn('[publicProfile] friend action', e);
      showToast('Please try again.', { title: 'Something went wrong' });
    } finally {
      setFriendLoading(false);
    }
  }, [id, selfId, friendStatus, pendingRequestId, confirmAndUnfriend, confirmAndCancelRequest, refreshFriendStatus, reloadAfterFriendChange]);

  const setBlocked = async (block: boolean) => {
    // supabase-js returns errors instead of throwing.
    const { error } = block
      ? await supabase.rpc('block_user', { p_blocked_user_id: id, p_block_reason: null })
      : await supabase.rpc('unblock_user', { p_blocked_user_id: id });
    if (error) {
      console.warn('[publicProfile] block toggle', error.message);
      showToast('Please try again.', { title: block ? 'Could not block user' : 'Could not unblock user' });
      return;
    }
    if (block) {
      leaveAfterBlock(router);
      return;
    }
    showToast(profile ? displayName : 'You can see their profile again.', { title: 'User unblocked' });
    await load();
  };

  const confirmBlockToggle = () => {
    const verb = isBlocked ? 'Unblock' : 'Block';
    Alert.alert(`${verb} user`, `${verb} ${displayName}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: verb, style: isBlocked ? 'default' : 'destructive', onPress: () => void setBlocked(!isBlocked) },
    ]);
  };

  const openProfileMenu = () => {
    Alert.alert(
      displayName,
      undefined,
      [
        { text: isBlocked ? 'Unblock user' : 'Block user', onPress: confirmBlockToggle },
        { text: 'Report user', onPress: () => promptReportUser(String(id)) },
        { text: 'Cancel', style: 'cancel' },
      ],
      { cancelable: true }
    );
  };

  const isOwnProfile = !!selfId && !!id && id === selfId;
  // Matches web ProfileView `canViewInterested` and the rule
  // UserEventService.getUserInterestedEvents enforces: self, friends, or a public
  // profile. A PRIVATE profile stays hidden from non-friends.
  const canViewInterested =
    isOwnProfile || friendStatus === 'friends' || profile?.is_public_profile === true;
  // The Interested tab can disappear while it is open, when you unfriend a private person.
  const shownTab = tab === 'interested' && !canViewInterested ? 'events' : tab;

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.iconBtn} accessibilityLabel="Back">
            <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
          </Pressable>
          <SynthText variant="h2" numberOfLines={1} style={{ flex: 1 }}>
            Profile
          </SynthText>
          {id && selfId && id !== selfId && profile ? (
            <>
              <Pressable onPress={() => void openChat()} style={styles.iconBtn} accessibilityLabel="Message">
                <MessageCircle size={24} color={SynthTokens.colors.brandPink500} />
              </Pressable>
              <Pressable onPress={openProfileMenu} style={styles.iconBtn} accessibilityLabel="More options">
                <MoreVertical size={24} color={SynthTokens.colors.neutral900} />
              </Pressable>
            </>
          ) : (
            <View style={styles.iconBtn} />
          )}
        </View>
        {loading ? (
          <ProfileScreenSkeleton />
        ) : loadFailed ? (
          <LoadFailed message="Could not load this profile. Check your connection." onRetry={() => void load()} />
        ) : !profile ? (
          <View style={styles.centered}>
            <SynthText variant="body" color="secondary" style={styles.centeredTxt}>
              {isBlocked ? 'You blocked this person. Unblock them to see their profile again.' : 'This profile is not available.'}
            </SynthText>
            {isBlocked ? (
              <Pressable onPress={() => void setBlocked(false)} style={[styles.friendBtn, styles.friendBtnPending]} accessibilityRole="button">
                <SynthText variant="meta" style={styles.friendBtnTxtPink}>Unblock</SynthText>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
            <View style={styles.profileCard}>
              <View style={styles.cardTop}>
                <ExpoImage
                  source={
                    profile.avatar_url
                      ? { uri: profile.avatar_url }
                      : require('../../assets/placeholder-user.png')
                  }
                  style={styles.avatar}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <SynthText variant="h2" numberOfLines={2}>
                    {profile.name || 'Synth fan'}
                  </SynthText>
                  {profile.username ? (
                    <SynthText variant="meta" color="secondary" numberOfLines={1}>
                      @{profile.username}
                    </SynthText>
                  ) : null}
                  {profile.bio ? (
                    <SynthText variant="body" style={styles.bio} numberOfLines={3}>
                      {profile.bio}
                    </SynthText>
                  ) : null}
              {profileStats ? (
                <View style={styles.statsRow}>
                  <Pressable
                    style={styles.statCol}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/profile-friends', params: { userId: String(id) } } as any)}
                  >
                    <SynthText variant="h2" style={styles.statNum}>
                      {profileStats.friend_count}
                    </SynthText>
                    <SynthText variant="meta" style={styles.statLabel}>
                      Friends
                    </SynthText>
                  </Pressable>
                  <Pressable
                    style={styles.statCol}
                    accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/profile-following', params: { userId: String(id) } } as any)}
                  >
                    <SynthText variant="h2" style={styles.statNum}>
                      {profileStats.following_count}
                    </SynthText>
                    <SynthText variant="meta" style={styles.statLabel}>
                      Following
                    </SynthText>
                  </Pressable>
                  <View style={styles.statCol}>
                    <SynthText variant="h2" style={styles.statNum}>
                      {profileStats.reviewed_events_count}
                    </SynthText>
                    <SynthText variant="meta" style={styles.statLabel}>
                      Events
                    </SynthText>
                  </View>
                </View>
              ) : null}
                </View>
              </View>
              {id && selfId && id !== selfId ? (
                <Pressable
                  onPress={() => void handleFriendAction()}
                  disabled={friendLoading}
                  style={[
                    styles.friendBtn,
                    friendStatus === 'friends' && styles.friendBtnDone,
                    (friendStatus === 'pending_sent' || friendStatus === 'unknown') && styles.friendBtnPending,
                    friendStatus === 'pending_received' && styles.friendBtnReceived,
                  ]}
                  accessibilityLabel={
                    friendStatus === 'friends' ? 'Friends' :
                    friendStatus === 'pending_sent' ? 'Request sent' :
                    friendStatus === 'pending_received' ? 'Accept friend request' :
                    friendStatus === 'unknown' ? 'Load friend status again' :
                    'Add friend'
                  }
                >
                  {friendLoading ? (
                    <ActivityIndicator size="small" color={friendStatus === 'unknown' || friendStatus === 'pending_sent' ? SynthTokens.colors.brandPink500 : '#FFFDFA'} />
                  ) : friendStatus === 'unknown' ? (
                    <SynthText variant="meta" style={styles.friendBtnTxtPink}>Could not load friend status. Try again</SynthText>
                  ) : friendStatus === 'friends' ? (
                    <><UserCheck size={16} color="#FFFDFA" /><SynthText variant="meta" style={styles.friendBtnTxt}>Friends</SynthText></>
                  ) : friendStatus === 'pending_sent' ? (
                    <><UserX size={16} color={SynthTokens.colors.brandPink500} /><SynthText variant="meta" style={styles.friendBtnTxtPink}>Request sent</SynthText></>
                  ) : friendStatus === 'pending_received' ? (
                    <><UserCheck size={16} color="#FFFDFA" /><SynthText variant="meta" style={styles.friendBtnTxt}>Accept request</SynthText></>
                  ) : (
                    <><UserPlus size={16} color="#FFFDFA" /><SynthText variant="meta" style={styles.friendBtnTxt}>Add friend</SynthText></>
                  )}
                </Pressable>
              ) : null}
            </View>

            <View style={styles.tabs}>
              {(['events', ...(canViewInterested ? (['interested'] as const) : []), 'passport'] as const).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setTab(t)}
                  style={[styles.tab, shownTab === t && styles.tabOn]}
                >
                  <SynthText variant="meta" style={[styles.tabTxt, shownTab === t && styles.tabTxtOn]}>
                    {t === 'events' ? 'Events' : t === 'interested' ? 'Interested' : 'Passport'}
                  </SynthText>
                </Pressable>
              ))}
            </View>

            {shownTab === 'events' ? (
              <View style={styles.panel}>
                <ProfileMyEventsPanel
                  key={String(id)}
                  ref={reviewsPanelRef}
                  userId={String(id)}
                  isOwnProfile={isOwnProfile}
                  variant="embedded"
                  hideTitleBlock
                  showDraftsBanner={false}
                />
              </View>
            ) : null}

            {shownTab === 'interested' ? (
              <View style={styles.panel}>
                {interestedEvents.length === 0 && interestedState === 'failed' ? (
                  <LoadFailed message="Could not load these shows." onRetry={() => void loadInterested()} />
                ) : interestedEvents.length === 0 && interestedState === 'loading' ? (
                  <ActivityIndicator color={SynthTokens.colors.brandPink500} />
                ) : interestedEvents.length === 0 ? (
                  <SynthText variant="body" color="secondary">
                    No interested events yet.
                  </SynthText>
                ) : (
                  interestedEvents.map((ev) => {
                    return (
                      <EventCard
                        key={ev.event_id}
                        id={ev.event_id}
                        title={ev.title}
                        artist_name={ev.artist_name}
                        venue_name={ev.venue_name}
                        venue_city={ev.venue_city}
                        venue_state={ev.venue_state}
                        event_date={ev.event_date}
                        image_url={ev.image_url}
                        cornerLabel={ev.relationship_type === 'going' ? 'Going' : undefined}
                        ticket_url={ev.ticket_url}
                        currentUserId={selfId}
                        onPress={() => {
                          void EventService.toEventRouteId(ev.event_id).then(rid => {
                            router.push(`/event/${rid}` as any);
                          });
                        }}
                      />
                    );
                  })
                )}
              </View>
            ) : null}

            {shownTab === 'passport' && id ? (
              <View style={styles.panel}>
                <ProfilePassportPanel userId={String(id)} timeline={timeline} displayName={profile.name || 'Profile'} />
              </View>
            ) : null}
          </ScrollView>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  scroll: { padding: SynthTokens.spacing.md, paddingBottom: 100, gap: SynthTokens.spacing.md },
  profileCard: {
    backgroundColor: SynthTokens.colors.neutral0,
    borderRadius: 18,
    padding: SynthTokens.spacing.lg,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  avatar: { width: 88, height: 88, borderRadius: 44, backgroundColor: SynthTokens.colors.neutral200 },
  bio: { marginTop: 8, lineHeight: 20 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: SynthTokens.colors.neutral100,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center' },
  tabOn: { backgroundColor: SynthTokens.colors.neutral0, borderWidth: 1, borderColor: SynthTokens.colors.neutral200 },
  tabTxt: { fontWeight: '700', color: SynthTokens.colors.neutral600, fontSize: 13 },
  tabTxtOn: { color: SynthTokens.colors.neutral900 },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SynthTokens.spacing.md,
  },
  statCol: {
    alignItems: 'center',
    flex: 1,
  },
  statNum: {
    fontSize: 22,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  statLabel: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '600',
    color: SynthTokens.colors.neutral600,
  },
  panel: { gap: 10 },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  centeredTxt: { textAlign: 'center', paddingHorizontal: SynthTokens.spacing.lg },
  friendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: '#CC2486',
  },
  friendBtnDone: { backgroundColor: '#6B7280' },
  friendBtnPending: { backgroundColor: 'transparent', borderWidth: 1, borderColor: '#CC2486' },
  friendBtnReceived: { backgroundColor: '#16A34A' },
  friendBtnTxt: { color: '#FFFDFA', fontWeight: '700', fontSize: 13 },
  friendBtnTxtPink: { color: SynthTokens.colors.brandPink500, fontWeight: '700', fontSize: 13 },
});
