import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, Pressable, SafeAreaView, TextInput, FlatList, Alert, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ChevronLeft, Search, Check } from 'lucide-react-native';
import { SynthText } from '../../src/components/SynthText';
import { SynthButton } from '../../src/components/SynthButton';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { OnboardingProgress } from '../../src/components/OnboardingProgress';
import { ArtistService, Artist } from '../../src/services/artistService';
import { supabase } from '../../src/integrations/supabase/client';
import { OnboardingService } from '../../src/services/onboardingService';
import { trackOnboardingStep, trackOnboardingBlock } from '../../src/services/onboardingTelemetry';
import { PushPrimerSheet } from '../../src/components/PushPrimer';
import { trackPushPrimer } from '../../src/services/onboardingTelemetry';
import { getNotificationPermissionStatus } from '../../lib/registerPushNotifications';
import { loadPrimerState, primerAllowed, recordPrimerShown } from '../../lib/pushPrimer';
import { syncExpoPushTokenWithBackend } from '../../lib/pushTokenSync';
import { InviteService } from '../../src/services/inviteService';
import { SceneRoomService } from '../../src/services/sceneRoomService';
import { awaitProfileSave, ProfileSaveError } from '../../src/services/pendingProfileSave';
import { describeProfileSaveError } from '@synth/shared';
import { showToast } from '../../src/components/Toast';

const ONBOARDING_STORAGE_KEY_PREFIX = 'HAS_COMPLETED_ONBOARDING:';
const getOnboardingStorageKey = (userId: string) => `${ONBOARDING_STORAGE_KEY_PREFIX}${userId}`;

export default function ArtistsScreen() {
    const router = useRouter();
    const [searchQuery, setSearchQuery] = useState('');
    const [artists, setArtists] = useState<Artist[]>([]);
    // Separate from suggestions: a slow suggestions load used to overwrite search results.
    const [searchResults, setSearchResults] = useState<Artist[] | null>(null);
    const [selectedArtists, setSelectedArtists] = useState<Artist[]>([]);
    const selectedArtistIds = selectedArtists.map(a => a.id);
    const [isLoading, setIsLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [showPushAsk, setShowPushAsk] = useState(false);

    useEffect(() => {
        trackOnboardingStep('artists');
        loadSuggestedArtists();
    }, []);

    const finishing = useRef(false);
    const searchSeq = useRef(0);
    const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (searchTimer.current) clearTimeout(searchTimer.current); }, []);

    const loadSuggestedArtists = async () => {
        setIsLoading(true);
        let data: Awaited<ReturnType<typeof ArtistService.getOnboardingSuggestions>> = [];
        try {
            data = await ArtistService.getOnboardingSuggestions();
        } catch {
            data = [];
        }
        setArtists(data);
        // Suggestions are for browsing only — never auto-check taste/ranking picks.
        // Follows on Continue are exactly what the user tapped.
        // getSuggestedArtists swallows its own error and returns [] (artistService.ts:23),
        // and `artists` is never legitimately empty, so an empty suggested list means the
        // query failed. This screen is the last step, has no skip and no back-out, and its
        // button is gated on picking artists — so a failed load used to lock the user out of the
        // app permanently with a blank list. That shipped once already, when this query
        // ordered by a `popularity` column that does not exist.
        if (data.length === 0) {
            // Not a block (the minimum is relaxed below when this happens), but it means
            // the last step offered nothing to pick - worth seeing in the data.
            trackOnboardingBlock('artists_load_failed_nonfatal');
        }
        setLoadFailed(data.length === 0);
        setIsLoading(false);
    };

    // Debounced, and only the latest request may update the list: a slow earlier search used to
    // overwrite newer results, and a rejected one was an unhandled rejection.
    const handleSearch = (text: string) => {
        setSearchQuery(text);
        if (searchTimer.current) clearTimeout(searchTimer.current);
        const seq = ++searchSeq.current;
        if (text.length > 2) {
            searchTimer.current = setTimeout(async () => {
                try {
                    const results = await ArtistService.searchArtists(text);
                    if (seq !== searchSeq.current) return;
                    setSearchResults(results);
                } catch {
                    // Keep the current list; the user can keep typing or pick from it.
                }
            }, 300);
        } else {
            setSearchResults(null);
            if (text.length === 0 && loadFailed) void loadSuggestedArtists();
        }
    };

    const toggleArtist = (artist: Artist) => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setSelectedArtists(prev =>
            prev.some(a => a.id === artist.id)
                ? prev.filter(a => a.id !== artist.id)
                : [...prev, artist]
        );
    };

    // 1 to finish (people quit at this step); the copy still recommends 3+.
    const MIN_ARTISTS = 1;
    const enoughArtists = selectedArtistIds.length >= MIN_ARTISTS;
    // The 3-artist minimum holds whenever the list actually loaded. It is relaxed only
    // when the app itself failed to produce artists to pick from — a weak first feed is
    // recoverable from inside the app, being unable to reach the app at all is not.
    const canContinue = enoughArtists || (loadFailed && !searchResults?.length);

    const handleContinue = async () => {
        // Require a minimum so the personalized feed has real signal to work with.
        // Ref, not state: two taps in one frame both saw saving=false. Released only on failure.
        if (!canContinue || finishing.current) return;
        finishing.current = true;
        setSaving(true);
        try {
            const { data: { user } } = await supabase.auth.getUser();
            // Was `if (user) { ... }` with no else: a null user (expired token) skipped the
            // whole block silently and still fell through to router.replace('/(tabs)'),
            // so onboarding never completed and routing bounced them back to the wizard
            // with no error shown. Throw into the catch below instead.
            if (!user) {
                throw new Error('No authenticated user when finishing onboarding');
            }
            // The profile screen saved in the background; make sure it landed before finishing.
            await awaitProfileSave();
            // One retry: an empty follow list means an empty first feed.
            if (
                !(await OnboardingService.followArtists(user.id, selectedArtistIds)) &&
                !(await OnboardingService.followArtists(user.id, selectedArtistIds))
            ) {
                showToast('You can follow them from Discover.', { title: "Couldn't follow those artists" });
            }
            // The old scene step asked DC users to pick a "vibe" just to join the DC room. Join it
            // automatically here instead, in the background: a failure must never block finishing
            // (the room can still be joined from inside the app). No-op for non-DC users.
            void (async () => {
                try {
                    const { data: row } = await supabase
                        .from('users')
                        .select('location_city')
                        .eq('user_id', user.id)
                        .maybeSingle();
                    await SceneRoomService.applyOnboardingJoins({
                        userId: user.id,
                        locationCity: row?.location_city ?? null,
                        preference: null,
                        joinOptionalRoom2: false,
                        markFeaturedInterested: false,
                    });
                } catch {
                    /* best-effort */
                }
            })();
            // Final onboarding step. Server write first — swallowing this is what left
            // finished users with onboarding_completed = false server-side, so they got
            // sent back through onboarding on any reinstall. Local flag only after it
            // lands, so the two can never disagree.
            await OnboardingService.completeOnboarding(user.id);
            // The root layout reads this flag to leave the wizard, so retry once before
            // falling back to the server state the boot gate reads.
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    await AsyncStorage.setItem(getOnboardingStorageKey(user.id), 'true');
                    break;
                } catch {
                    // fall through to retry / server fallback
                }
            }
        } catch (error) {
            if (error instanceof ProfileSaveError) {
                const { message } = describeProfileSaveError(error.cause);
                Alert.alert('Could not save your profile', message, [
                    { text: 'Try again', style: 'cancel' },
                    { text: 'Edit profile', onPress: () => router.replace('/(onboarding)/profile') },
                ]);
                finishing.current = false;
                return;
            }
            // The last gate. Anyone here did EVERYTHING and still has no account - the
            // most expensive failure in the funnel, and previously invisible on mobile.
            trackOnboardingBlock('completion_write');
            console.warn('Artist follow / onboarding-complete write failed:', error);
            showToast('Check your connection and try again.', { title: 'Could not finish setting up' });
            finishing.current = false;
            return;
        } finally {
            setSaving(false);
        }

        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        // Push ask right as onboarding ends (their artists are picked, so "hear when they
        // announce" is concrete). Only when iOS can still ask; any failure goes straight
        // to Home. Counts toward the primer cap (3-day cooldown before the tabs ask can show).
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (user && (await getNotificationPermissionStatus()) === 'undetermined') {
                const state = await loadPrimerState(user.id);
                if (primerAllowed(state, Date.now())) {
                    await recordPrimerShown(user.id, state);
                    trackPushPrimer('shown', 'onboarding');
                    setShowPushAsk(true);
                    return;
                }
            }
        } catch {
            // Fall through to Home.
        }
        void goHome();
    };

    const goHome = async () => {
        // Joined with a friend's invite code: land on "Tej invited you" first.
        const inviteCode = await InviteService.getPending();
        if (inviteCode) {
            router.replace(`/i/${inviteCode}?welcome=1` as any);
            return;
        }
        // Welcome-email CTA: open Lauren's profile after onboarding.
        try {
            const { loadPendingProfileLink, clearPendingProfileLink } = await import('../../lib/profileDeepLinkStorage');
            const pending = await loadPendingProfileLink();
            if (pending?.username) {
                const { data } = await supabase
                    .from('users')
                    .select('user_id')
                    .eq('username', pending.username)
                    .maybeSingle();
                if (data?.user_id) {
                    await clearPendingProfileLink();
                    router.replace(`/user/${data.user_id}` as any);
                    return;
                }
            }
        } catch {
            // Fall through to Home.
        }
        // End onboarding on Home (feed), not Discover.
        // No trailing slash — '/(tabs)/' is not a valid typed route and every other
        // call site in the app uses this form (_layout, share, email-required, post).
        router.replace('/(tabs)');
    };

    return (
        <SafeAreaView style={styles.container}>
            {showPushAsk ? (
                <PushPrimerSheet
                    reason="onboarding"
                    title={pushAskTitle(selectedArtists.map(a => a.name))}
                    onEnable={() => {
                        trackPushPrimer('accepted', 'onboarding');
                        setShowPushAsk(false);
                        // Home now; the system prompt still shows over it. Not awaited: the token fetch has no
                        // timeout and can hang on a bad network, which left them on this screen.
                        void syncExpoPushTokenWithBackend({ prompt: true }).catch(() => undefined);
                        void goHome();
                    }}
                    onDismiss={() => {
                        trackPushPrimer('declined', 'onboarding');
                        setShowPushAsk(false);
                        void goHome();
                    }}
                />
            ) : null}
            <View style={styles.header}>
                <Pressable onPress={() => router.back()} style={styles.backButton}>
                    <ChevronLeft color={SynthTokens.colors.neutral900} size={28} />
                </Pressable>
                <OnboardingProgress totalSteps={3} currentStep={3} />
                {/* No skip — at least 1 artist is required so the feed has some signal. */}
                <View style={styles.skipButton} />
            </View>

            <View style={styles.searchContainer}>
                <Search color={SynthTokens.colors.neutral400} size={20} style={styles.searchIcon} />
                <TextInput
                    style={styles.searchInput}
                    placeholder="Search artists..."
                    placeholderTextColor={SynthTokens.colors.neutral400}
                    value={searchQuery}
                    onChangeText={handleSearch}
                />
            </View>

            <FlatList
                data={searchResults ?? artists}
                keyExtractor={item => item.id}
                contentContainerStyle={styles.listContent}
                renderItem={({ item }) => (
                    <ArtistCard
                        artist={item}
                        selected={selectedArtistIds.includes(item.id)}
                        onPress={() => toggleArtist(item)}
                    />
                )}
                ListHeaderComponent={
                    <View style={styles.textContent}>
                        <SynthText variant="h1" style={styles.title}>Follow your favorites</SynthText>
                        <SynthText variant="meta" color="secondary" style={styles.subtitle}>
                            Pick artists you actually like — 3 or more makes your feed much better
                        </SynthText>
                    </View>
                }
                ListEmptyComponent={
                    isLoading && !searchResults ? (<ActivityIndicator style={styles.emptyState} color={SynthTokens.colors.brandPink500} />) : (
                        <View style={styles.emptyState}>
                            <SynthText variant="meta" color="secondary" style={styles.emptyText}>
                                {searchQuery.length > 2
                                    ? 'No artists matched that search.'
                                    : "We couldn't load artists right now. You can retry, or continue and follow artists later from Discover."}
                            </SynthText>
                            {searchQuery.length > 2 ? null : (
                                <Pressable onPress={loadSuggestedArtists} hitSlop={8}>
                                    <SynthText variant="accent" style={styles.retryLink}>Retry</SynthText>
                                </Pressable>
                            )}
                        </View>
                    )
                }
            />

            <View style={styles.footer}>
                <SynthButton
                    title={
                        saving
                            ? 'Finishing…'
                            : enoughArtists
                                ? `Follow ${selectedArtistIds.length} Artist${selectedArtistIds.length === 1 ? '' : 's'}`
                                : canContinue
                                    ? 'Continue'
                                    : 'Pick at least 1 artist'
                    }
                    onPress={handleContinue}
                    disabled={!canContinue || saving}
                />
            </View>
        </SafeAreaView>
    );
}

// Name what they just picked: "Know when Phoebe Bridgers and 4 others announce shows".
function pushAskTitle(names: string[]): string | undefined {
    if (names.length === 0) return undefined;
    const rest = names.length - 1;
    if (rest === 0) return `Know when ${names[0]} announces shows`;
    return `Know when ${names[0]} and ${rest} other${rest === 1 ? '' : 's'} announce shows`;
}

function ArtistCard({ artist, selected, onPress }: { artist: Artist, selected: boolean, onPress: () => void }) {
    return (
        <Pressable onPress={onPress}>
            <View style={[styles.artistRow, selected && styles.artistRowSelected]}>
                <View style={styles.artistTextWrap}>
                    <SynthText variant="accent" style={styles.artistName} numberOfLines={1}>
                        {artist.name}
                    </SynthText>
                    <SynthText variant="meta" color="secondary" numberOfLines={1}>
                        {artist.genres?.[0] || 'Artist'}
                    </SynthText>
                </View>
                <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                    {selected ? <Check color="#FFFDFA" size={16} strokeWidth={3} /> : null}
                </View>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: SynthTokens.colors.neutral50,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: SynthTokens.spacing.md,
    },
    backButton: {
        padding: 8,
    },
    skipButton: {
        padding: 8,
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: SynthTokens.colors.neutral100,
        marginHorizontal: SynthTokens.spacing.xl,
        marginTop: SynthTokens.spacing.md,
        marginBottom: SynthTokens.spacing.lg,
        paddingHorizontal: SynthTokens.spacing.md,
        borderRadius: SynthTokens.radius.medium,
        height: 48,
    },
    searchIcon: {
        marginRight: 8,
    },
    searchInput: {
        flex: 1,
        color: SynthTokens.colors.neutral900,
        fontSize: 16,
        fontFamily: 'Inter-Medium',
    },
    listContent: {
        paddingHorizontal: SynthTokens.spacing.xl,
        paddingBottom: 20,
    },
    textContent: {
        marginBottom: 24,
    },
    title: {
        marginBottom: 4,
    },
    subtitle: {
        opacity: 0.8,
    },
    emptyState: {
        alignItems: 'center',
        paddingVertical: 32,
        gap: 12,
    },
    emptyText: {
        textAlign: 'center',
        opacity: 0.8,
    },
    retryLink: {
        color: SynthTokens.colors.brandPink500,
    },
    artistRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: SynthTokens.colors.neutral0,
        borderRadius: SynthTokens.radius.large,
        padding: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
    },
    artistRowSelected: {
        borderColor: SynthTokens.colors.brandPink500,
    },
    artistTextWrap: {
        flex: 1,
        gap: 2,
    },
    artistName: {
        fontWeight: '600',
    },
    checkbox: {
        width: 26,
        height: 26,
        borderRadius: 13,
        borderWidth: 2,
        borderColor: SynthTokens.colors.neutral200,
        alignItems: 'center',
        justifyContent: 'center',
    },
    checkboxSelected: {
        backgroundColor: SynthTokens.colors.brandPink500,
        borderColor: SynthTokens.colors.brandPink500,
    },
    footer: {
        padding: SynthTokens.spacing.xl,
        paddingBottom: SynthTokens.spacing.xl + 20,
        backgroundColor: SynthTokens.colors.neutral50,
    },
});
