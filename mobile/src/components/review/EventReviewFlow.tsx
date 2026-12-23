import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    mobileReviewDraftStorageKey,
    searchPastEventsForReview,
    withOpenerStepLabel,
    OPENER_SUGGESTIONS,
    OPENER_FEEDBACK_MAX,
} from '@synth/shared';
import {
    View,
    StyleSheet,
    ScrollView,
    TextInput,
    Pressable,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    FlatList,
    Alert,
    Switch,
} from 'react-native';
import { CalendarDays, ChevronLeft, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SynthText } from '../SynthText';
import { SynthTokens } from '../../tokens/SynthTokens';
import { supabase } from '../../integrations/supabase/client';
import { TAB_BAR_HEIGHT } from '../navigation/SynthTabBar';
import {
    useReviewForm,
    REVIEW_FORM_INITIAL_DATA,
    reviewRowToFormData,
    toBaseStep,
    type CategoryRatingKey,
    type ReviewFormData,
    type ReviewArtist,
    type ReviewVenue,
} from '../../hooks/useReviewForm';
import { SearchService } from '../../services/searchService';
import { MobileAttendeeSelector } from './MobileAttendeeSelector';
import { ReviewPhotoField } from './ReviewPhotoField';
import { ReviewVideoField } from './ReviewVideoField';
import { MobileImageCropper, type CropResult } from './MobileImageCropper';
import { PastDatePicker, formatEventDateLabel } from './PastDatePicker';
import { EventService } from '../../services/eventService';
import { submitEventReviewFromForm } from '../../review/submitEventReviewFromForm';
import type { UserReview } from '../../services/eventReviewSubmitService';
import { EventReviewSubmitService } from '../../services/eventReviewSubmitService';
import { showTicketStub } from '../TicketStub';
import { showToast } from '../Toast';

type Flow = 'quick' | 'standard' | 'detailed' | null;

type CategoryConfig = {
    title: string;
    subtitle: string;
    ratingKey: keyof Pick<
        ReviewFormData,
        | 'artistPerformanceRating'
        | 'productionRating'
        | 'venueRating'
        | 'locationRating'
        | 'valueRating'
        | 'openerRating'
    >;
    feedbackKey: keyof Pick<
        ReviewFormData,
        | 'artistPerformanceFeedback'
        | 'productionFeedback'
        | 'venueFeedback'
        | 'locationFeedback'
        | 'valueFeedback'
        | 'openerFeedback'
    >;
    suggestions: Array<{ id: string; label: string; description?: string }>;
};

const ARTIST_SUGGESTIONS = [
    { id: 'a1', label: 'Electric energy', description: 'The band fed off the crowd with nonstop energy.' },
    { id: 'a2', label: 'Tight musicianship', description: 'Flawless set and tight transitions all night.' },
    { id: 'a3', label: 'Vocals struggled', description: 'Vocals were off pitch for most of the night.' },
    { id: 'a4', label: 'Short setlist', description: 'Felt too quick—left wanting a few more songs.' },
];
const PRODUCTION_SUGGESTIONS = [
    { id: 'p1', label: 'Insane light show', description: 'Lighting design elevated every drop.' },
    { id: 'p2', label: 'Crystal clear mix', description: 'Sound mix was balanced and immersive.' },
    { id: 'p3', label: 'Feedback issues', description: 'Persistent sound issues distracted from songs.' },
    { id: 'p4', label: 'Stage delays', description: 'Long pauses between songs killed the momentum.' },
];
const VENUE_SUGGESTIONS = [
    { id: 'v1', label: 'Staff was incredible', description: 'Friendly staff kept lines moving smoothly.' },
    { id: 'v2', label: 'Comfortable layout', description: 'Plenty of space and easy sightlines.' },
    { id: 'v3', label: 'Overcrowded', description: 'Packed to the brim with no room to breathe.' },
    { id: 'v4', label: 'Muddy house sound', description: 'Venue acoustics made everything sound muffled.' },
];
const LOCATION_SUGGESTIONS = [
    { id: 'l1', label: 'Easy transit', description: 'Quick rideshare + plenty of parking nearby.' },
    { id: 'l2', label: 'Great pre-show spots', description: 'Awesome food and bars in walking distance.' },
    { id: 'l3', label: 'Nightmare traffic', description: 'Getting there and back took forever.' },
    { id: 'l4', label: 'Felt unsafe', description: 'Area felt sketchy walking back to the car.' },
];
const VALUE_SUGGESTIONS = [
    { id: 'val1', label: 'Worth every dollar', description: 'Totally justified the ticket price.' },
    { id: 'val2', label: 'Steal of a night', description: 'Felt like we paid half of what it was worth.' },
    { id: 'val3', label: 'Overpriced', description: 'Fun night, but tickets were overpriced.' },
    { id: 'val4', label: 'Too many fees', description: 'Fees and merch prices added up fast.' },
];

function baseStepLabels(flow: Flow): string[] {
    if (!flow) return ['Review length'];
    switch (flow) {
        case 'quick':
            return ['Review length', 'The show', 'Your rating', 'Share'];
        case 'standard':
            return [
                'Review length',
                'The show',
                'Artist performance',
                'Venue',
                'Your story',
                'Share',
            ];
        case 'detailed':
            return [
                'Review length',
                'The show',
                'Artist performance',
                'Production',
                'Venue',
                'Location',
                'Value',
                'Your story',
                'Share',
            ];
        default:
            return [];
    }
}

/** "Mar 1, 2025" — shorter than a raw ISO date in a one-line result row. */
function formatRowDate(raw: unknown): string {
    const s = String(raw ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
}

/** Add or remove one suggestion sentence from a category's feedback text. */
export function toggleSentence(current: string | undefined, text: string): string {
    const cur = (current || '').trim();
    if (cur.includes(text)) return cur.replace(text, '').replace(/\s{2,}/g, ' ').trim();
    return cur ? `${cur} ${text}` : text;
}

const STAR_SIZE = 46;

function StarPicker({
    value,
    onChange,
}: {
    value: number;
    onChange: (v: number) => void;
}) {
    const rounded = Math.floor(value * 2) / 2;
    return (
        <View accessibilityRole="adjustable" accessibilityLabel={`Rating: ${rounded} out of 5 stars`}>
        <View style={styles.starRow}>
            {[1, 2, 3, 4, 5].map((i) => {
                const full = rounded >= i;
                const half = !full && rounded >= i - 0.5;
                return (
                    <View key={i} style={styles.starSlot}>
                        <SynthText
                            variant="body"
                            style={[styles.starGlyph, { color: SynthTokens.colors.neutral400 }]}
                            maxFontSizeMultiplier={1.2}
                        >
                            ★
                        </SynthText>
                        {full || half ? (
                            <View style={[styles.starFill, half && styles.starFillHalf]}>
                                <SynthText variant="body" style={styles.starGlyph} maxFontSizeMultiplier={1.2}>
                                    ★
                                </SynthText>
                            </View>
                        ) : null}
                        <Pressable
                            style={[styles.starHit, { left: 0 }]}
                            onPress={() => onChange(i - 0.5)}
                            accessibilityRole="button"
                            accessibilityLabel={`${i - 0.5} stars`}
                        />
                        <Pressable
                            style={[styles.starHit, { right: 0 }]}
                            onPress={() => onChange(i)}
                            accessibilityRole="button"
                            accessibilityLabel={`${i} stars`}
                        />
                    </View>
                );
            })}
            </View>
            <SynthText variant="meta" color="secondary" style={styles.starValue}>
                {rounded > 0 ? `${rounded.toFixed(1)} of 5` : 'Tap a star — left half for a half star'}
            </SynthText>
        </View>
    );
}

export type ReviewPrefill = {
    artistId?: string;
    venueId?: string;
    eventDate?: string;
};

interface EventReviewFlowProps {
    initialEventId?: string | null;
    prefill?: ReviewPrefill | null;
    onClose: () => void;
    onSubmitted?: (eventIdForReturn?: string, reviewId?: string) => void;
    /** Post tab draws the tab bar over this screen. The pushed compose screen does not. */
    reserveTabBar?: boolean;
    /** Edit this review (must belong to the signed-in user) instead of writing a new one. */
    existingReviewId?: string | null;
}

/** Breathing room between the last field and the footer or screen edge. */
const CONTENT_END_GAP = 32;

export function EventReviewFlow({
    initialEventId,
    prefill,
    onClose,
    onSubmitted,
    reserveTabBar = false,
    existingReviewId,
}: EventReviewFlowProps) {
    const insets = useSafeAreaInsets();
    const editing = !!existingReviewId;
    const [editLoading, setEditLoading] = useState(editing);
    const [unratedCategories, setUnratedCategories] = useState<CategoryRatingKey[]>([]);
    // Callers pass an inline onClose; a ref keeps the one-time edit load from re-running on every render.
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const tabBarOffset = reserveTabBar ? TAB_BAR_HEIGHT + insets.bottom : 0;
    const [footerHeight, setFooterHeight] = useState(0);
    const {
        formData,
        errors,
        currentStep,
        currentFlow,
        totalSteps,
        updateFormData,
        nextStep,
        prevStep,
        isLoading,
        setLoading,
        setFormData,
        setStep,
    } = useReviewForm(unratedCategories);

    const [userId, setUserId] = useState<string | null>(null);
    const draftChecked = useRef(false);
    const scrollRef = useRef<ScrollView>(null);
    // Media still uploading would be dropped if the step changed or the review submitted.
    const [videoUploading, setVideoUploading] = useState(false);
    const [photoUploading, setPhotoUploading] = useState(false);
    const mediaUploading = videoUploading || photoUploading;
    const skipDraft = editing || !!(initialEventId || prefill?.artistId || prefill?.venueId || prefill?.eventDate);
    // Writing from an event page used to skip drafts entirely, so backing out or an app kill
    // lost every step. Those get their own per-event draft; artist/venue/date prefills still skip.
    const draftKey = userId
        ? initialEventId
            ? `${mobileReviewDraftStorageKey(userId)}:event:${initialEventId}`
            : mobileReviewDraftStorageKey(userId)
        : null;
    const draftsEnabled = !editing && (!skipDraft || !!initialEventId);
    const [previousVenueReview, setPreviousVenueReview] = useState<UserReview | null>(null);
    const [eventQuery, setEventQuery] = useState('');
    const [eventRows, setEventRows] = useState<any[]>([]);
    const [eventSearching, setEventSearching] = useState(false);
    const [artistQ, setArtistQ] = useState('');
    const [artistRows, setArtistRows] = useState<ReviewArtist[]>([]);
    const [openerQ, setOpenerQ] = useState('');
    const [openerRows, setOpenerRows] = useState<ReviewArtist[]>([]);
    const [venueQ, setVenueQ] = useState('');
    const [venueRows, setVenueRows] = useState<ReviewVenue[]>([]);
    const [cropperVisible, setCropperVisible] = useState(false);
    const [cropPhotoIndex, setCropPhotoIndex] = useState(0);
    const [datePickerOpen, setDatePickerOpen] = useState(false);
    // Separate from formData.eventDate so picking a result doesn't silently filter the next search.
    const [searchDate, setSearchDate] = useState('');
    const [searchDatePickerOpen, setSearchDatePickerOpen] = useState(false);

    const selectArtist = useCallback((a: ReviewArtist) => {
        updateFormData({ selectedArtist: a });
        setArtistQ('');
        setArtistRows([]);
    }, [updateFormData]);

    const clearArtist = useCallback(() => {
        updateFormData({ selectedArtist: null });
    }, [updateFormData]);

    const selectOpener = useCallback((a: ReviewArtist) => {
        updateFormData({ selectedOpener: a });
        setOpenerQ('');
        setOpenerRows([]);
    }, [updateFormData]);

    const clearOpener = useCallback(() => {
        updateFormData({ selectedOpener: null, openerRating: 0, openerFeedback: '' });
    }, [updateFormData]);

    const selectVenue = useCallback((v: ReviewVenue) => {
        updateFormData({ selectedVenue: v });
        setVenueQ('');
        setVenueRows([]);
    }, [updateFormData]);

    const clearVenue = useCallback(() => {
        updateFormData({ selectedVenue: null });
    }, [updateFormData]);

    useEffect(() => {
        void supabase.auth.getSession().then(({ data }) => {
            const id = data.session?.user?.id ?? null;
            setUserId(id);
            // Signed out: the edit load never starts, so close instead of spinning forever.
            if (!id && editing) {
                showToast('Sign in to edit your review.', { title: 'Could not open review' });
                onCloseRef.current();
            }
        });
    }, [editing]);

    useEffect(() => {
        if (!existingReviewId || !userId) return;
        let cancelled = false;
        void (async () => {
            const { data: row, error } = await supabase
                .from('reviews')
                .select('*')
                .eq('id', existingReviewId)
                .maybeSingle();
            if (cancelled) return;
            if (error || !row || (row as any).user_id !== userId) {
                showToast('You can only edit your own reviews.', { title: 'Could not open review' });
                onCloseRef.current();
                return;
            }
            const r = row as Record<string, any>;
            // A hidden ticket price lives in the author-only table; load it so saving keeps it.
            if (r.show_ticket_price === false && r.ticket_price_paid == null) {
                const { data: hidden } = await supabase
                    .from('review_ticket_prices' as any)
                    .select('ticket_price_paid')
                    .eq('review_id', r.id)
                    .maybeSingle();
                if ((hidden as any)?.ticket_price_paid != null) r.ticket_price_paid = (hidden as any).ticket_price_paid;
            }
            const nameOf = async (table: string, id: unknown): Promise<string | null> => {
                if (typeof id !== 'string' || !id) return null;
                const { data } = await supabase.from(table as any).select('name').eq('id', id).maybeSingle();
                return (data as any)?.name ?? null;
            };
            let artist: ReviewArtist | null = null;
            let venue: ReviewVenue | null = null;
            const openerName = await nameOf('artists', r.opener_artist_id);
            if (openerName) r.opener = { name: openerName };
            const artistName = await nameOf('artists', r.artist_id);
            if (artistName) artist = { id: r.artist_id, name: artistName, is_from_database: true };
            else {
                const n = await nameOf('user_created_artists', r.user_created_artist_id);
                if (n) artist = { id: r.user_created_artist_id, name: n, user_created: true };
            }
            const venueName = await nameOf('venues', r.venue_id);
            if (venueName) venue = { id: r.venue_id, name: venueName, is_from_database: true };
            else {
                const n = await nameOf('user_created_venues', r.user_created_venue_id);
                if (n) venue = { id: r.user_created_venue_id, name: n, user_created: true };
            }
            if ((!artist || !venue) && r.event_id) {
                const ev = await EventService.getEventById(r.event_id);
                if (!artist && ev?.artist_name) {
                    artist = { id: ev.artist_id || `manual-${ev.artist_name}`, name: ev.artist_name, is_from_database: !!ev.artist_id };
                }
                if (!venue && ev?.venue_name) {
                    venue = { id: ev.venue_id || `manual-${ev.venue_name}`, name: ev.venue_name, is_from_database: !!ev.venue_id };
                }
            }
            if (cancelled) return;
            const mapped = reviewRowToFormData(r, artist, venue);
            setUnratedCategories(mapped.unratedCategories);
            setFormData(mapped.formData);
            // The show is already chosen: open on the first score; Back still reaches it.
            setStep(3);
            setEditLoading(false);
        })();
        return () => {
            cancelled = true;
        };
    }, [existingReviewId, userId, setFormData, setStep]);

    useEffect(() => {
        if (!prefill) return;
        const run = async () => {
            let artist: ReviewArtist | null = null;
            let venue: ReviewVenue | null = null;
            if (prefill.artistId) {
                const { data: a } = await supabase
                    .from('artists')
                    .select('id, name')
                    .eq('id', prefill.artistId)
                    .maybeSingle();
                if (a?.id && a?.name) {
                    artist = { id: a.id, name: a.name, is_from_database: true };
                } else {
                    artist = { id: prefill.artistId, name: 'Artist', is_from_database: true };
                }
            }
            if (prefill.venueId) {
                const { data: v } = await supabase
                    .from('venues')
                    .select('id, name')
                    .eq('id', prefill.venueId)
                    .maybeSingle();
                if (v?.id && v?.name) {
                    venue = { id: v.id, name: v.name, is_from_database: true };
                } else {
                    venue = { id: prefill.venueId, name: 'Venue', is_from_database: true };
                }
            }
            const dt = prefill.eventDate ? String(prefill.eventDate).split('T')[0] : '';
            if (artist || venue || dt) {
                setFormData({
                    ...(artist ? { selectedArtist: artist } : {}),
                    ...(venue ? { selectedVenue: venue } : {}),
                    ...(dt ? { eventDate: dt } : {}),
                    reviewType: 'event',
                });
            }
        };
        void run();
    }, [prefill, setFormData]);

    useEffect(() => {
        if (!draftKey || !draftsEnabled || draftChecked.current) return;
        void (async () => {
            draftChecked.current = true;
            try {
                const raw = await AsyncStorage.getItem(draftKey);
                if (!raw) return;
                const parsed = JSON.parse(raw) as { v?: number; currentStep?: number; formData?: Partial<ReviewFormData> };
                if (parsed.v !== 1 || !parsed.formData) return;
                Alert.alert('Resume draft?', 'You have an unsaved review in progress.', [
                    {
                        text: 'Start fresh',
                        style: 'destructive',
                        onPress: () => void AsyncStorage.removeItem(draftKey),
                    },
                    {
                        text: 'Continue',
                        onPress: () => {
                            setFormData({
                                ...REVIEW_FORM_INITIAL_DATA,
                                ...parsed.formData,
                            });
                            if (typeof parsed.currentStep === 'number' && parsed.currentStep >= 1) {
                                setStep(parsed.currentStep);
                            }
                        },
                    },
                ]);
            } catch {
                /* ignore corrupt draft */
            }
        })();
    }, [draftKey, draftsEnabled, setFormData, setStep]);

    useEffect(() => {
        if (!draftKey || !draftsEnabled) return;
        if (currentStep <= 1 && !formData.reviewDuration) return;
        const t = setTimeout(() => {
            const payload = JSON.stringify({
                v: 1 as const,
                currentStep,
                formData,
            });
            void AsyncStorage.setItem(draftKey, payload);
        }, 700);
        return () => clearTimeout(t);
    }, [draftKey, draftsEnabled, currentStep, formData]);

    useEffect(() => {
        if (!initialEventId) return;
        void EventService.getEventById(initialEventId).then((ev) => {
            if (!ev) return;
            const dt = ev.event_date ? String(ev.event_date).split('T')[0] : '';
            const artist: ReviewArtist | null =
                ev.artist_name && ev.artist_id
                    ? { id: ev.artist_id, name: ev.artist_name, is_from_database: true }
                    : ev.artist_name
                      ? { id: `manual-${ev.artist_name}`, name: ev.artist_name, is_from_database: !!ev.artist_id }
                      : null;
            const venue: ReviewVenue | null =
                ev.venue_name && ev.venue_id
                    ? { id: ev.venue_id, name: ev.venue_name, is_from_database: true }
                    : ev.venue_name
                      ? { id: `manual-${ev.venue_name}`, name: ev.venue_name, is_from_database: !!ev.venue_id }
                      : null;
            setFormData({
                selectedArtist: artist,
                selectedVenue: venue,
                eventDate: dt,
                reviewType: 'event',
            });
        });
    }, [initialEventId, setFormData]);

    useEffect(() => {
        const run = async () => {
            if (!userId || !formData.selectedVenue?.is_from_database || !formData.selectedVenue.id) {
                setPreviousVenueReview(null);
                return;
            }
            const vid = formData.selectedVenue.id;
            const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
            if (!uuid.test(vid)) {
                setPreviousVenueReview(null);
                return;
            }
            const prev = await EventReviewSubmitService.getPreviousVenueReview(userId, vid, existingReviewId ?? undefined);
            setPreviousVenueReview(prev);
        };
        void run();
    }, [userId, formData.selectedVenue?.id, formData.selectedVenue?.is_from_database, existingReviewId]);

    useEffect(() => {
        let cancelled = false;
        const t = setTimeout(async () => {
            if (eventQuery.trim().length < 2) {
                setEventSearching(false);
                setEventRows([]);
                return;
            }
            setEventSearching(true);
            try {
                const rows = await searchPastEventsForReview(supabase, eventQuery, {
                    limit: 12,
                    date: searchDate || undefined,
                });
                if (!cancelled) setEventRows(rows);
            } catch (err) {
                console.warn('[EventReviewFlow] past event search failed', err);
            } finally {
                if (!cancelled) setEventSearching(false);
            }
        }, 320);
        return () => {
            cancelled = true;
            clearTimeout(t);
        };
    }, [eventQuery, searchDate]);

    // `cancelled` drops a slow earlier response so it can't overwrite the newer query's list.
    useEffect(() => {
        let cancelled = false;
        const t = setTimeout(() => {
            void SearchService.searchArtists(artistQ, 25)
                .then((rows) => {
                    if (cancelled) return;
                    setArtistRows(
                        rows.map((r) => ({
                            id: r.id,
                            name: r.name,
                            is_from_database: true,
                        }))
                    );
                })
                .catch((err) => console.warn('[EventReviewFlow] artist search failed', err));
        }, 200);
        return () => { cancelled = true; clearTimeout(t); };
    }, [artistQ]);

    useEffect(() => {
        if (!openerQ.trim()) {
            setOpenerRows([]);
            return;
        }
        let cancelled = false;
        const t = setTimeout(() => {
            void SearchService.searchArtists(openerQ, 25)
                .then((rows) => {
                    if (cancelled) return;
                    setOpenerRows(rows.map((r) => ({ id: r.id, name: r.name, is_from_database: true })));
                })
                .catch((err) => console.warn('[EventReviewFlow] opener search failed', err));
        }, 200);
        return () => { cancelled = true; clearTimeout(t); };
    }, [openerQ]);

    useEffect(() => {
        let cancelled = false;
        const t = setTimeout(() => {
            void SearchService.searchVenues(venueQ, 25)
                .then((rows) => {
                    if (cancelled) return;
                    setVenueRows(
                        rows.map((r) => ({
                            id: r.id,
                            name: r.name,
                            is_from_database: true,
                            address: r.city ? { addressLocality: r.city } : undefined,
                        }))
                    );
                })
                .catch((err) => console.warn('[EventReviewFlow] venue search failed', err));
        }, 200);
        return () => { cancelled = true; clearTimeout(t); };
    }, [venueQ]);

    const categoryConfigs = useMemo(() => {
        const artistName = formData.selectedArtist?.name;
        const m: Record<number, CategoryConfig> = {
            2: {
                title: 'Artist performance',
                subtitle: artistName
                    ? `How did ${artistName} deliver live?`
                    : 'How did the artist deliver live?',
                ratingKey: 'artistPerformanceRating',
                feedbackKey: 'artistPerformanceFeedback',
                suggestions: ARTIST_SUGGESTIONS,
            },
            3: {
                title: 'Production quality',
                subtitle: 'Lights, visuals, sound mix — did production elevate the night?',
                ratingKey: 'productionRating',
                feedbackKey: 'productionFeedback',
                suggestions: PRODUCTION_SUGGESTIONS,
            },
            4: {
                title: 'Venue experience',
                subtitle: formData.selectedVenue?.name
                    ? `What was ${formData.selectedVenue.name} like?`
                    : 'Staff, comfort, lines, vibe inside the venue.',
                ratingKey: 'venueRating',
                feedbackKey: 'venueFeedback',
                suggestions: VENUE_SUGGESTIONS,
            },
            5: {
                title: 'Location & Logistics',
                subtitle: 'Getting there, parking, transit, nearby spots.',
                ratingKey: 'locationRating',
                feedbackKey: 'locationFeedback',
                suggestions: LOCATION_SUGGESTIONS,
            },
            6: {
                title: 'Value for Ticket Price',
                subtitle: 'Given what you paid, did it feel worth it?',
                ratingKey: 'valueRating',
                feedbackKey: 'valueFeedback',
                suggestions: VALUE_SUGGESTIONS,
            },
        };
        return m;
    }, [formData.selectedArtist?.name, formData.selectedVenue?.name]);

    const openerConfig: CategoryConfig = {
        title: 'Opener',
        subtitle: formData.selectedOpener?.name
            ? `How was ${formData.selectedOpener.name}?`
            : 'How was the opener?',
        ratingKey: 'openerRating',
        feedbackKey: 'openerFeedback',
        suggestions: OPENER_SUGGESTIONS,
    };

    const applyPastEvent = async (ev: any) => {
        const eventDate = ev?.event_date ? String(ev.event_date).split('T')[0] : '';
        const artistName = ev?.artist_name_normalized || ev?.artist_name;
        const artist: ReviewArtist | null = artistName
            ? {
                  id: ev.artist_id || `manual-${artistName}`,
                  name: artistName,
                  is_from_database: !!ev.artist_id,
              }
            : null;
        let venue: ReviewVenue | null = null;
        const venueName = ev?.venue_name_normalized || ev?.venue_name;
        if (venueName && ev.venue_id) {
            const { data: venueData } = await supabase
                .from('venues')
                .select('id, name, identifier')
                .eq('id', ev.venue_id)
                .single();
            if (venueData) {
                venue = {
                    id: venueData.id,
                    name: venueData.name,
                    identifier: venueData.identifier,
                    is_from_database: true,
                };
            }
        }
        if (!venue && venueName) {
            venue = { id: ev.venue_id || `manual-${venueName}`, name: venueName, is_from_database: !!ev.venue_id };
        }
        setFormData({
            selectedArtist: artist,
            selectedVenue: venue,
            eventDate,
            reviewType: 'event',
        });
        setEventQuery('');
        setEventRows([]);
    };

    const flow = currentFlow || 'detailed';
    const stepLabels = withOpenerStepLabel(baseStepLabels(currentFlow), formData);

    const averageRatingForSummary = useMemo(() => {
        if (flow === 'quick') return formData.rating;
        if (flow === 'standard') {
            if (formData.artistPerformanceRating > 0 && formData.venueRating > 0) {
                return Number(((formData.artistPerformanceRating + formData.venueRating) / 2).toFixed(1));
            }
            return formData.rating;
        }
        const parts = [
            formData.artistPerformanceRating,
            formData.productionRating,
            formData.venueRating,
            formData.locationRating,
            formData.valueRating,
        ].filter((n): n is number => typeof n === 'number' && n > 0);
        if (!parts.length) return formData.rating;
        return Number((parts.reduce((a, b) => a + b, 0) / parts.length).toFixed(1));
    }, [flow, formData]);

    const categoryBreakdown = useMemo(() => {
        const opener =
            formData.selectedOpener && formData.openerRating > 0
                ? [{ label: 'Opener', rating: formData.openerRating }]
                : [];
        if (flow === 'standard') {
            return [
                { label: 'Artist', rating: formData.artistPerformanceRating },
                ...opener,
                { label: 'Venue', rating: formData.venueRating },
            ];
        }
        if (flow === 'detailed') {
            return [
                { label: 'Artist', rating: formData.artistPerformanceRating },
                ...opener,
                { label: 'Production', rating: formData.productionRating },
                { label: 'Venue', rating: formData.venueRating },
                { label: 'Location', rating: formData.locationRating },
                { label: 'Value', rating: formData.valueRating },
            ];
        }
        return [];
    }, [flow, formData]);

    const sharingExtras = [
        formData.reviewText ? 'your story' : null,
        formData.photos.length ? `${formData.photos.length} photo${formData.photos.length !== 1 ? 's' : ''}` : null,
        formData.attendees.length ? `${formData.attendees.length} tagged` : null,
        formData.ticketPricePaid ? `$${formData.ticketPricePaid} ticket` : null,
    ].filter(Boolean) as string[];

    /** Final step: matches web `PrivacySubmitStep` — summary + public/private choice. */
    const renderPrivacySubmitSection = () => (
        <View style={styles.section}>

            {/* Rating summary card */}
            <View style={styles.summaryCard}>
                {formData.selectedArtist?.name && formData.selectedVenue?.name ? (
                    <SynthText variant="accent" style={[styles.center, { color: '#FFFDFA' }]}>
                        {formData.selectedArtist.name} @ {formData.selectedVenue.name}
                    </SynthText>
                ) : null}
                {formData.eventDate ? (
                    <SynthText variant="meta" style={[styles.center, { color: 'rgba(255,255,255,0.8)' }]}>
                        {formData.eventDate}
                    </SynthText>
                ) : null}
                <SynthText variant="h2" style={[styles.center, styles.mt8, { color: '#FFFDFA' }]}>
                    {averageRatingForSummary > 0 ? `${averageRatingForSummary.toFixed(1)} / 5` : '—'}
                </SynthText>
                {categoryBreakdown.length > 0 ? (
                    <View style={styles.categoryGrid}>
                        {categoryBreakdown.map(c => (
                            <View key={c.label} style={styles.categoryItem}>
                                <SynthText variant="meta" style={{ color: 'rgba(255,255,255,0.8)' }}>{c.label}</SynthText>
                                <SynthText variant="accent" style={{ color: '#FFFDFA' }}>{c.rating ? c.rating.toFixed(1) : '—'}</SynthText>
                            </View>
                        ))}
                    </View>
                ) : null}
            </View>

            {/* Artist, venue and date are already on the card; list only the extras. */}
            {sharingExtras.length > 0 ? (
                <SynthText variant="meta" color="secondary" style={styles.mt8}>
                    Also included: {sharingExtras.join(' · ')}
                </SynthText>
            ) : null}

            <SynthText variant="body" style={styles.privacySectionTitle}>
                Who can see this review?
            </SynthText>
            <View style={styles.privacyGroup}>
                <Pressable
                    style={[styles.privacyCard, formData.isPublic && styles.privacyCardOn]}
                    onPress={() => updateFormData({ isPublic: true })}
                >
                    <SynthText variant="body" style={styles.privacyCardTitle}>
                        Public {'  '}
                        <SynthText variant="meta" style={styles.recommendedBadge}>Recommended</SynthText>
                    </SynthText>
                    <SynthText variant="meta" color="secondary">
                        Everyone can see your review. Help the community decide where to go.
                    </SynthText>
                </Pressable>
                <Pressable
                    style={[styles.privacyCard, !formData.isPublic && styles.privacyCardOn]}
                    onPress={() => updateFormData({ isPublic: false })}
                >
                    <SynthText variant="body" style={styles.privacyCardTitle}>
                        Private
                    </SynthText>
                    <SynthText variant="meta" color="secondary">
                        Only you can see this review. You can always share it later.
                    </SynthText>
                </Pressable>
            </View>

            {formData.isPublic && formData.ticketPricePaid ? (
                <View style={styles.priceToggleRow}>
                    <View style={{ flex: 1 }}>
                        <SynthText variant="body" style={styles.privacyCardTitle}>
                            Show what I paid (${formData.ticketPricePaid})
                        </SynthText>
                        <SynthText variant="meta" color="secondary">
                            Off keeps the price private. Your ratings and "worth it" answer stay public.
                        </SynthText>
                    </View>
                    <Switch
                        value={formData.showTicketPrice}
                        onValueChange={(v) => updateFormData({ showTicketPrice: v })}
                        trackColor={{ true: SynthTokens.colors.brandPink500 }}
                        accessibilityLabel="Show what I paid on my review"
                    />
                </View>
            ) : null}

            {/* Privacy info bullets (matches web) */}
            <View style={styles.privacyInfo}>
                <SynthText variant="meta" color="secondary" style={{ fontWeight: '600', marginBottom: 4 }}>About privacy:</SynthText>
                {[
                    'Public reviews help the community discover amazing shows',
                    'You can change the privacy setting any time in your profile',
                    'Private reviews are only visible to you',
                    "All reviews follow Synth's community guidelines",
                ].map((line, i) => (
                    <SynthText key={i} variant="meta" color="secondary">• {line}</SynthText>
                ))}
            </View>

            <SynthText variant="meta" color="secondary" style={[styles.center, styles.mt12]}>
                By submitting, you agree to our terms of service and community guidelines.
            </SynthText>
        </View>
    );

    // A ref, not isLoading: a fast double tap lands before the state update re-renders.
    const submittingRef = useRef(false);

    const handleSubmit = useCallback(async () => {
        if (!userId || submittingRef.current) return;
        submittingRef.current = true;
        setLoading(true);
        let res: Awaited<ReturnType<typeof submitEventReviewFromForm>>;
        try {
            res = await submitEventReviewFromForm(userId, formData, currentFlow, existingReviewId ?? undefined);
        } finally {
            submittingRef.current = false;
            setLoading(false);
        }
        if (!res.ok) {
            showToast(res.message, { title: 'Could not save' });
            return;
        }
        if (draftKey) void AsyncStorage.removeItem(draftKey);
        const outEvent = res.eventId ?? initialEventId ?? undefined;
        if (editing) {
            showToast('Your review is updated.');
        } else {
            // The end of the main flow gets a moment: the show lands in the passport as a ticket stub.
            showTicketStub({
                artist: formData.selectedArtist?.name || formData.selectedVenue?.name || 'Your show',
                venue: formData.selectedArtist?.name ? formData.selectedVenue?.name : undefined,
                date: formData.eventDate,
            });
        }
        onSubmitted?.(outEvent, res.submittedReview?.id ?? existingReviewId ?? undefined);
    }, [userId, formData, currentFlow, setLoading, onSubmitted, initialEventId, draftKey, editing, existingReviewId]);

    const renderMediaFields = () =>
        userId ? (
            <>
                <ReviewPhotoField
                    value={formData.photos}
                    onChange={(photos) => updateFormData({ photos })}
                    userId={userId}
                    thumbnailIndex={formData.thumbnailIndex}
                    onThumbnailIndexChange={(thumbnailIndex) => updateFormData({ thumbnailIndex })}
                    onRequestCrop={(index) => {
                        setCropPhotoIndex(index);
                        setCropperVisible(true);
                    }}
                    onUploadingChange={setPhotoUploading}
                />
                <ReviewVideoField
                    value={formData.videos}
                    onChange={(videos) => updateFormData({ videos })}
                    userId={userId}
                    onUploadingChange={setVideoUploading}
                />
            </>
        ) : null;

    const renderEventDetailsStep = () => (
        <View style={styles.section}>
            <SynthText variant="h2">Event details</SynthText>
            <SynthText variant="meta" color="secondary" style={styles.mb8}>
                Search a past show or fill in artist + venue
            </SynthText>

            <SynthText variant="meta">Past event</SynthText>
            <TextInput
                style={styles.input}
                placeholder="Artist, venue, or both — e.g. gracie anthem"
                placeholderTextColor={SynthTokens.colors.neutral600}
                value={eventQuery}
                onChangeText={setEventQuery}
            />
            <View style={styles.dateFilterRow}>
                <Pressable
                    style={[styles.dateFilterChip, !!searchDate && styles.dateFilterChipOn]}
                    onPress={() => setSearchDatePickerOpen(true)}
                    accessibilityRole="button"
                    accessibilityLabel={
                        searchDate
                            ? `Showing shows on ${formatEventDateLabel(searchDate)}. Tap to change.`
                            : 'Filter past shows by date'
                    }
                >
                    <CalendarDays size={14} color={SynthTokens.colors.neutral900} />
                    <SynthText variant="meta">
                        {searchDate ? formatEventDateLabel(searchDate) : 'Any date'}
                    </SynthText>
                </Pressable>
                {!!searchDate && (
                    <Pressable onPress={() => setSearchDate('')} hitSlop={8} accessibilityLabel="Clear date filter">
                        <X size={14} color={SynthTokens.colors.neutral600} />
                    </Pressable>
                )}
            </View>
            <PastDatePicker
                visible={searchDatePickerOpen}
                value={searchDate || formData.eventDate}
                onSelect={(d) => {
                    setSearchDate(d);
                    if (!formData.eventDate) updateFormData({ eventDate: d });
                }}
                onClose={() => setSearchDatePickerOpen(false)}
            />
            {eventSearching ? (
                <SynthText variant="meta" color="secondary" style={styles.listNote}>
                    Searching…
                </SynthText>
            ) : eventQuery.trim().length >= 2 && eventRows.length === 0 ? (
                <SynthText variant="meta" color="secondary" style={styles.listNote}>
                    {searchDate
                        ? 'No past shows that day — try another date or clear it.'
                        : 'No past shows found — add the artist and venue below instead.'}
                </SynthText>
            ) : null}
            <FlatList
                data={eventRows.slice(0, 8)}
                keyExtractor={(it) => it.id}
                scrollEnabled={false}
                renderItem={({ item }) => (
                    <Pressable style={styles.listRow} onPress={() => void applyPastEvent(item)}>
                        <SynthText variant="meta" style={styles.rowTitle} numberOfLines={1}>
                            {item.artist_name_normalized || item.title || 'Unknown artist'}
                        </SynthText>
                        <SynthText variant="meta" color="secondary" style={styles.rowSub} numberOfLines={1}>
                            {[item.venue_name_normalized, formatRowDate(item.event_date)]
                                .filter(Boolean)
                                .join(' · ')}
                        </SynthText>
                    </Pressable>
                )}
            />

            <SynthText variant="meta" style={styles.mt12}>Artist</SynthText>
            {formData.selectedArtist ? (
                <View style={styles.selectedChip}>
                    <SynthText variant="body" style={styles.selectedChipText} numberOfLines={1}>
                        {formData.selectedArtist.name}
                    </SynthText>
                    <Pressable onPress={clearArtist} style={styles.selectedChipClear} hitSlop={8}>
                        <X size={14} color={SynthTokens.colors.neutral600} />
                    </Pressable>
                </View>
            ) : (
                <>
                    <TextInput
                        style={styles.input}
                        value={artistQ}
                        onChangeText={setArtistQ}
                        placeholder="Search artist…"
                        placeholderTextColor={SynthTokens.colors.neutral600}
                    />
                    {artistRows.slice(0, 6).map((a) => (
                        <Pressable key={a.id} style={styles.listRow} onPress={() => selectArtist(a)}>
                            <SynthText variant="meta" style={styles.rowTitle} numberOfLines={1}>
                                {a.name}
                            </SynthText>
                        </Pressable>
                    ))}
                </>
            )}

            {flow !== 'quick' ? (
                <>
                    <SynthText variant="meta" style={styles.mt12}>Opener (optional)</SynthText>
                    {formData.selectedOpener ? (
                        <View style={styles.selectedChip}>
                            <SynthText variant="body" style={styles.selectedChipText} numberOfLines={1}>
                                {formData.selectedOpener.name}
                            </SynthText>
                            <Pressable
                                onPress={clearOpener}
                                style={styles.selectedChipClear}
                                hitSlop={8}
                                accessibilityLabel="Remove opener"
                            >
                                <X size={14} color={SynthTokens.colors.neutral600} />
                            </Pressable>
                        </View>
                    ) : (
                        <>
                            <TextInput
                                style={styles.input}
                                value={openerQ}
                                onChangeText={setOpenerQ}
                                placeholder="Who opened? Search artist…"
                                placeholderTextColor={SynthTokens.colors.neutral600}
                                accessibilityLabel="Search opener"
                            />
                            {openerRows
                                .filter((a) => a.id !== formData.selectedArtist?.id)
                                .slice(0, 6)
                                .map((a) => (
                                    <Pressable key={a.id} style={styles.listRow} onPress={() => selectOpener(a)}>
                                        <SynthText variant="meta" style={styles.rowTitle} numberOfLines={1}>
                                            {a.name}
                                        </SynthText>
                                    </Pressable>
                                ))}
                        </>
                    )}
                </>
            ) : null}

            <SynthText variant="meta" style={styles.mt12}>Venue</SynthText>
            {formData.selectedVenue ? (
                <View style={styles.selectedChip}>
                    <SynthText variant="body" style={styles.selectedChipText} numberOfLines={1}>
                        {formData.selectedVenue.name}
                    </SynthText>
                    <Pressable onPress={clearVenue} style={styles.selectedChipClear} hitSlop={8}>
                        <X size={14} color={SynthTokens.colors.neutral600} />
                    </Pressable>
                </View>
            ) : (
                <>
                    <TextInput
                        style={styles.input}
                        value={venueQ}
                        onChangeText={setVenueQ}
                        placeholder="Search venue…"
                        placeholderTextColor={SynthTokens.colors.neutral600}
                    />
                    {venueRows.slice(0, 6).map((v) => (
                        <Pressable key={v.id} style={styles.listRow} onPress={() => selectVenue(v)}>
                            <SynthText variant="meta" style={styles.rowTitle} numberOfLines={1}>
                                {v.name}
                            </SynthText>
                            {v.address?.addressLocality ? (
                                <SynthText variant="meta" color="secondary" style={styles.rowSub} numberOfLines={1}>
                                    {v.address.addressLocality}
                                </SynthText>
                            ) : null}
                        </Pressable>
                    ))}
                </>
            )}

            <SynthText variant="meta" style={styles.mt12}>Date</SynthText>
            <Pressable
                style={styles.input}
                onPress={() => setDatePickerOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={
                    formData.eventDate
                        ? `Show date: ${formatEventDateLabel(formData.eventDate)}. Tap to change.`
                        : 'Pick the show date'
                }
            >
                <SynthText
                    variant="body"
                    style={formData.eventDate ? undefined : styles.inputPlaceholder}
                >
                    {formData.eventDate ? formatEventDateLabel(formData.eventDate) : 'Pick a date'}
                </SynthText>
            </Pressable>
            <PastDatePicker
                visible={datePickerOpen}
                value={formData.eventDate}
                onSelect={(d) => updateFormData({ eventDate: d })}
                onClose={() => setDatePickerOpen(false)}
            />
            {!!errors.selectedArtist && (
                <SynthText variant="meta" style={styles.err}>{errors.selectedArtist}</SynthText>
            )}
            {!!errors.selectedVenue && (
                <SynthText variant="meta" style={styles.err}>{errors.selectedVenue}</SynthText>
            )}
            {!!errors.eventDate && (
                <SynthText variant="meta" style={styles.err}>{errors.eventDate}</SynthText>
            )}
        </View>
    );

    const renderCategory = (config: CategoryConfig, extras?: React.ReactNode) => {
        const rVal = formData[config.ratingKey] as number;
        const fbVal = formData[config.feedbackKey] as string;
        return (
            <View style={styles.section}>
                <SynthText variant="h2">{config.subtitle}</SynthText>
                <StarPicker value={rVal} onChange={(v) => updateFormData({ [config.ratingKey]: v } as any)} />
                {(errors as any)[config.ratingKey] ? (
                    <SynthText variant="meta" style={styles.err}>
                        {(errors as any)[config.ratingKey]}
                    </SynthText>
                ) : null}
                {/* Taps instead of a notes box: the story step is the one place to write. */}
                <SynthText variant="meta" color="secondary" style={styles.mt12}>
                    What stood out? (optional)
                </SynthText>
                <View style={styles.chipWrap}>
                    {config.suggestions.map((s) => {
                        const text = s.description || s.label;
                        const on = !!fbVal && fbVal.includes(text);
                        return (
                            <Pressable
                                key={s.id}
                                style={[styles.chip, on && styles.chipOn]}
                                accessibilityRole="button"
                                accessibilityState={{ selected: on }}
                                onPress={() =>
                                    updateFormData({ [config.feedbackKey]: toggleSentence(fbVal, text) } as any)
                                }
                            >
                                <SynthText variant="meta" style={on ? styles.chipOnTxt : undefined}>{s.label}</SynthText>
                            </Pressable>
                        );
                    })}
                </View>
                {/* Typed notes (e.g. copied from a past venue review) stay visible and editable. */}
                {config.suggestions
                    .reduce((rest, s) => rest.replace(s.description || s.label, ''), fbVal || '')
                    .trim() ? (
                    <TextInput
                        style={[styles.input, styles.mt12]}
                        multiline
                        scrollEnabled={false}
                        value={fbVal}
                        onChangeText={(t) => updateFormData({ [config.feedbackKey]: t } as any)}
                        // reviews_opener_check caps opener_feedback at 500 characters.
                        maxLength={config.feedbackKey === 'openerFeedback' ? OPENER_FEEDBACK_MAX : undefined}
                        accessibilityLabel={`${config.title} notes`}
                    />
                ) : null}
                {config.ratingKey === 'venueRating' || config.ratingKey === 'locationRating' ? (
                    previousVenueReview ? (
                        <Pressable
                            style={styles.chip}
                            onPress={() => {
                                const u: Partial<ReviewFormData> = {};
                                if (config.ratingKey === 'venueRating') {
                                    const vr = (previousVenueReview as any).venue_rating;
                                    if (vr) u.venueRating = Number(vr);
                                    if ((previousVenueReview as any).venue_feedback) {
                                        u.venueFeedback = (previousVenueReview as any).venue_feedback;
                                    }
                                } else {
                                    const lr = (previousVenueReview as any).location_rating;
                                    if (lr) u.locationRating = Number(lr);
                                    if ((previousVenueReview as any).location_feedback) {
                                        u.locationFeedback = (previousVenueReview as any).location_feedback;
                                    }
                                }
                                updateFormData(u);
                            }}
                        >
                            <SynthText variant="meta">Copy from your last review here</SynthText>
                        </Pressable>
                    ) : null
                ) : null}
                {extras}
            </View>
        );
    };

    const renderStep = () => {
        if (currentStep === 1) {
            return (
                <View style={styles.section}>
                    <SynthText variant="h2">How much time do you have?</SynthText>
                    {(
                        [
                            { v: '1min' as const, minutes: '1', t: 'Quick', d: 'A star rating and a few words' },
                            { v: '3min' as const, minutes: '3', t: 'Standard', d: 'Rate the artist and venue, add photos' },
                            { v: '5min' as const, minutes: '5', t: 'Detailed', d: 'Rate five parts of the night, add photos and ticket price' },
                        ] as const
                    ).map((opt) => {
                        const sel = formData.reviewDuration === opt.v;
                        return (
                            <Pressable
                                key={opt.v}
                                style={[styles.durationCard, sel && styles.durationCardOn]}
                                accessibilityRole="button"
                                accessibilityLabel={`${opt.t}, ${opt.minutes} minute${opt.minutes === '1' ? '' : 's'}. ${opt.d}`}
                                onPress={() => {
                                    updateFormData({ reviewDuration: opt.v });
                                    setTimeout(() => nextStep(), 120);
                                }}
                            >
                                <View style={styles.durationStub}>
                                    <SynthText variant="h2" style={styles.durationNum}>{opt.minutes}</SynthText>
                                    <SynthText variant="meta" color="secondary">min</SynthText>
                                </View>
                                <View style={styles.durationTextCol}>
                                    <SynthText variant="accent">{opt.t}</SynthText>
                                    <SynthText variant="meta" color="secondary">{opt.d}</SynthText>
                                </View>
                            </Pressable>
                        );
                    })}
                    {errors.reviewDuration ? (
                        <SynthText variant="meta" style={styles.err}>
                            {errors.reviewDuration}
                        </SynthText>
                    ) : null}
                </View>
            );
        }

        switch (flow) {
            case 'quick':
                if (currentStep === 2) {
                    return renderEventDetailsStep();
                }
                if (currentStep === 3) {
                    const max = 200;
                    return (
                        <View style={styles.section}>
                            <SynthText variant="h2">How was the show?</SynthText>
                            <StarPicker
                                value={formData.rating}
                                onChange={(v) => updateFormData({ rating: v })}
                            />
                            {errors.rating ? (
                                <SynthText variant="meta" style={styles.err}>
                                    {errors.rating}
                                </SynthText>
                            ) : null}
                            <TextInput
                                style={styles.area}
                                multiline
                                placeholder="What stood out?"
                                placeholderTextColor={SynthTokens.colors.neutral600}
                                value={formData.reviewText}
                                maxLength={max}
                                onChangeText={(t) => updateFormData({ reviewText: t })}
                            />
                            <SynthText variant="meta" color="secondary">
                                {formData.reviewText.length}/{max}
                            </SynthText>
                            {errors.reviewText ? (
                                <SynthText variant="meta" style={styles.err}>
                                    {errors.reviewText}
                                </SynthText>
                            ) : null}
                            {renderMediaFields()}
                            {userId ? (
                                <MobileAttendeeSelector
                                    value={formData.attendees}
                                    onChange={(attendees) => updateFormData({ attendees })}
                                    userId={userId}
                                    metOnSynth={formData.metOnSynth}
                                    onMetOnSynthChange={(v) => updateFormData({ metOnSynth: v })}
                                    onSearchFocus={scrollPickerIntoView}
                                />
                            ) : null}
                        </View>
                    );
                }
                if (currentStep === 4) {
                    return (
                        <View>
                            {renderPrivacySubmitSection()}
                            {errors.reviewText ? (
                                <SynthText variant="meta" style={styles.err}>
                                    {errors.reviewText}
                                </SynthText>
                            ) : null}
                        </View>
                    );
                }
                break;
            default:
                break;
        }

        const baseStep = toBaseStep(currentStep, formData);
        if (baseStep === 'opener') return renderCategory(openerConfig);

        if (flow === 'standard') {
            if (baseStep === 2) {
                return renderEventDetailsStep();
            }
            if (baseStep === 3) return renderCategory(categoryConfigs[2]!);
            if (baseStep === 4)
                return renderCategory(categoryConfigs[4]!, previousVenueReview ? undefined : undefined);
            if (baseStep === 5) {
                const max = 400;
                return (
                    <View style={styles.section}>
                        <SynthText variant="h2">What should the next fan know?</SynthText>
                        <TextInput
                            style={styles.area}
                            multiline
                            value={formData.reviewText}
                            maxLength={max}
                            onChangeText={(t) => updateFormData({ reviewText: t })}
                            // Grow with the text instead of scrolling inside the box, so a swipe
                            // that starts on it scrolls the page.
                            scrollEnabled={false}
                            placeholder="The moment you\u2019ll remember, the song that hit, what to skip"
                            placeholderTextColor={SynthTokens.colors.neutral600}
                        />
                        <SynthText variant="meta" color="secondary">
                            {formData.reviewText.length}/{max}
                        </SynthText>
                        {errors.reviewText ? (
                            <SynthText variant="meta" style={styles.err}>
                                {errors.reviewText}
                            </SynthText>
                        ) : null}
                        {renderMediaFields()}
                        {userId ? (
                            <MobileAttendeeSelector
                                value={formData.attendees}
                                onChange={(attendees) => updateFormData({ attendees })}
                                userId={userId}
                                metOnSynth={formData.metOnSynth}
                                onMetOnSynthChange={(v) => updateFormData({ metOnSynth: v })}
                                onSearchFocus={scrollPickerIntoView}
                            />
                        ) : null}
                    </View>
                );
            }
            if (baseStep === 6) {
                return renderPrivacySubmitSection();
            }
        }

        if (flow === 'detailed') {
            if (baseStep === 2) {
                return renderEventDetailsStep();
            }
            if (baseStep === 3) return renderCategory(categoryConfigs[2]!);
            if (baseStep === 4) return renderCategory(categoryConfigs[3]!);
            if (baseStep === 5) return renderCategory(categoryConfigs[4]!);
            if (baseStep === 6) return renderCategory(categoryConfigs[5]!);
            if (baseStep === 7) return renderCategory(categoryConfigs[6]!);
            if (baseStep === 8) {
                const max = 500;
                return (
                    <View style={styles.section}>
                        <SynthText variant="h2">What should the next fan know?</SynthText>
                        <TextInput
                            style={styles.area}
                            multiline
                            value={formData.reviewText}
                            maxLength={max}
                            onChangeText={(t) => updateFormData({ reviewText: t })}
                            // Grow with the text instead of scrolling inside the box, so a swipe
                            // that starts on it scrolls the page.
                            scrollEnabled={false}
                            placeholder="The moment you\u2019ll remember, the song that hit, what to skip"
                            placeholderTextColor={SynthTokens.colors.neutral600}
                        />
                        <SynthText variant="meta" color="secondary">
                            {formData.reviewText.length}/{max}
                        </SynthText>
                        {errors.reviewText ? (
                            <SynthText variant="meta" style={styles.err}>
                                {errors.reviewText}
                            </SynthText>
                        ) : null}
                        {renderMediaFields()}
                        <View style={styles.mt12}>
                            <SynthText variant="meta">What did you pay? (optional)</SynthText>
                            <TextInput
                                style={styles.input}
                                keyboardType="decimal-pad"
                                value={formData.ticketPricePaid}
                                onChangeText={(t) => updateFormData({ ticketPricePaid: t })}
                                placeholder="e.g. 78.50"
                                placeholderTextColor={SynthTokens.colors.neutral600}
                            />
                            {errors.ticketPricePaid ? (
                                <SynthText variant="meta" style={styles.err}>
                                    {errors.ticketPricePaid}
                                </SynthText>
                            ) : null}
                            <SynthText variant="meta" style={styles.mt12}>
                                Would you recommend it at this price?
                            </SynthText>
                            <View style={styles.recommendRow}>
                                {([true, false] as const).map((value) => {
                                    const on = formData.recommendAtPrice === value;
                                    return (
                                        <Pressable
                                            key={String(value)}
                                            style={[styles.chip, on && styles.durationCardOn]}
                                            accessibilityRole="button"
                                            accessibilityState={{ selected: on }}
                                            onPress={() => updateFormData({ recommendAtPrice: on ? null : value })}
                                        >
                                            <SynthText variant="body">{value ? 'Yes' : 'No'}</SynthText>
                                        </Pressable>
                                    );
                                })}
                            </View>
                        </View>
                        {userId ? (
                            <MobileAttendeeSelector
                                value={formData.attendees}
                                onChange={(attendees) => updateFormData({ attendees })}
                                userId={userId}
                                metOnSynth={formData.metOnSynth}
                                onMetOnSynthChange={(v) => updateFormData({ metOnSynth: v })}
                                onSearchFocus={scrollPickerIntoView}
                            />
                        ) : null}
                    </View>
                );
            }
            if (baseStep === 9) {
                return renderPrivacySubmitSection();
            }
        }

        return null;
    };

    // Search results render under the input; after the keyboard opens, bring them into view.
    const scrollPickerIntoView = () => {
        setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 300);
    };

    const stepContent = editLoading ? <ActivityIndicator style={styles.mt12} /> : renderStep();

    const onBack = () => {
        // Editing never shows the length picker, so Back from the show leaves.
        if (currentStep <= (editing ? 2 : 1)) onClose();
        else prevStep();
    };

    const onLastStep = !!currentFlow && currentStep === totalSteps;
    const showContinue = !editLoading && currentStep > 1 && !onLastStep;
    const showSubmit = !editLoading && onLastStep;

    const hasFooterAction = showContinue || showSubmit;
    const footerBottomPad = reserveTabBar ? 12 : insets.bottom + 12;
    // Measured footer includes its own padding. Until layout, estimate the button row
    // so the first frame can already scroll past it.
    const effectiveFooterHeight = hasFooterAction ? Math.max(footerHeight, 12 + 56 + footerBottomPad) : 0;
    const scrollPaddingBottom =
        tabBarOffset +
        effectiveFooterHeight +
        CONTENT_END_GAP +
        (hasFooterAction || reserveTabBar ? 0 : insets.bottom);

    return (
        <>
        {formData.photos[cropPhotoIndex] ? (
            <MobileImageCropper
                visible={cropperVisible}
                imageUri={formData.photos[cropPhotoIndex]}
                initial={cropPhotoIndex === formData.thumbnailIndex ? formData.thumbnailCrop : null}
                onDone={(crop: CropResult) => {
                    updateFormData({ thumbnailIndex: cropPhotoIndex, thumbnailCrop: crop });
                    setCropperVisible(false);
                }}
                onCancel={() => setCropperVisible(false)}
            />
        ) : null}
        <KeyboardAvoidingView
            style={styles.root}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
                <Pressable onPress={onBack} style={styles.back} accessibilityLabel="Back">
                    <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
                </Pressable>
                <View style={styles.headerMid}>
                    <SynthText variant="body" style={[styles.center, styles.headerTitle]}>
                        {editing ? 'Edit review' : currentFlow ? `${stepLabels[currentStep - 1] ?? 'Review'}` : 'Review'}
                    </SynthText>
                </View>
                <View style={styles.back} />
                <View
                    style={styles.progressTrack}
                    accessibilityRole="progressbar"
                    accessibilityLabel={`Step ${currentStep} of ${totalSteps}`}
                >
                    <View style={[styles.progressFill, { width: `${(currentStep / Math.max(totalSteps, 1)) * 100}%` }]} />
                </View>
            </View>
            <ScrollView
                ref={scrollRef}
                style={styles.scrollView}
                contentContainerStyle={[styles.scroll, { paddingBottom: scrollPaddingBottom }]}
                keyboardShouldPersistTaps="handled"
                // Dragging the page dismisses the keyboard so the rest of the step is reachable.
                keyboardDismissMode="on-drag"
            >
                {stepContent}
            </ScrollView>
            {hasFooterAction ? (
            <View
                onLayout={(e) => {
                    const next = Math.round(e.nativeEvent.layout.height);
                    setFooterHeight((prev) => (prev === next ? prev : next));
                }}
                style={[styles.footer, { bottom: tabBarOffset, paddingBottom: footerBottomPad }]}
            >
                {showContinue ? (
                    <Pressable
                        style={[styles.primaryBtn, mediaUploading && styles.primaryBtnDisabled]}
                        onPress={() => nextStep()}
                        disabled={mediaUploading}
                    >
                        <SynthText variant="body" style={styles.primaryBtnText}>
                            Continue
                        </SynthText>
                    </Pressable>
                ) : null}
                {showSubmit ? (
                    <Pressable
                        style={[styles.primaryBtn, (isLoading || mediaUploading) && styles.primaryBtnDisabled]}
                        onPress={() => void handleSubmit()}
                        disabled={isLoading || mediaUploading}
                    >
                        {isLoading ? (
                            <ActivityIndicator color="#FFFDFA" />
                        ) : (
                            <SynthText variant="body" style={styles.primaryBtnText}>
                                {editing ? 'Save changes' : 'Submit review'}
                            </SynthText>
                        )}
                    </Pressable>
                ) : null}
            </View>
            ) : null}
        </KeyboardAvoidingView>
        </>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
    scrollView: { flex: 1 },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingBottom: 6,
    },
    headerMid: { flex: 1 },
    back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
    center: { textAlign: 'center' },
    scroll: { padding: 20 },
    section: { gap: 8 },
    mt8: { marginTop: 8 },
    mt12: { marginTop: 12 },
    mb8: { marginBottom: 8 },
    inputPlaceholder: { color: SynthTokens.colors.neutral600 },
    starValue: { marginTop: 6, fontSize: 13 },
    input: {
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        minHeight: 48,
        justifyContent: 'center',
        fontSize: 16,
        backgroundColor: SynthTokens.colors.neutral0,
        color: SynthTokens.colors.neutral900,
    },
    area: {
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        borderRadius: 12,
        padding: 14,
        minHeight: 120,
        textAlignVertical: 'top',
        fontSize: 16,
        backgroundColor: SynthTokens.colors.neutral0,
        color: SynthTokens.colors.neutral900,
    },
    listRow: {
        paddingVertical: 9,
        paddingHorizontal: 2,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: SynthTokens.colors.neutral200,
    },
    listNote: { marginTop: 8 },
    dateFilterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    dateFilterChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        borderRadius: 999,
        paddingHorizontal: 12,
        paddingVertical: 7,
    },
    dateFilterChipOn: {
        borderColor: SynthTokens.colors.brandPink500,
        backgroundColor: SynthTokens.colors.brandPink050,
    },
    rowTitle: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
    rowSub: { fontSize: 12, lineHeight: 16, marginTop: 1 },
    starRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
    starSlot: { width: STAR_SIZE, height: STAR_SIZE, position: 'relative', marginRight: 2 },
    starGlyph: { fontSize: STAR_SIZE - 6, lineHeight: STAR_SIZE, color: '#EAB308', textAlign: 'center', width: STAR_SIZE },
    starFill: { position: 'absolute', left: 0, top: 0, width: STAR_SIZE, height: STAR_SIZE, overflow: 'hidden' },
    starFillHalf: { width: STAR_SIZE / 2 },
    starHit: { position: 'absolute', top: 0, bottom: 0, width: STAR_SIZE / 2 },
    chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    chipOn: { borderColor: SynthTokens.colors.brandPink500, backgroundColor: SynthTokens.colors.brandPink500 },
    chipOnTxt: { color: '#FFFDFA' },
    headerTitle: { fontSize: 16, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    progressTrack: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: SynthTokens.colors.neutral200 },
    progressFill: { height: 2, backgroundColor: SynthTokens.colors.brandPink500 },
    recommendRow: { flexDirection: 'row', marginTop: 8 },
    chip: {
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        borderRadius: 20,
        paddingHorizontal: 12,
        paddingVertical: 8,
        backgroundColor: SynthTokens.colors.neutral0,
    },
    durationCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        borderRadius: 16,
        padding: 16,
        marginTop: 12,
        backgroundColor: SynthTokens.colors.neutral0,
    },
    durationCardOn: {
        borderColor: SynthTokens.colors.brandPink500,
        backgroundColor: SynthTokens.colors.brandPink050,
    },
    durationStub: { width: 44, alignItems: 'center' },
    durationNum: {
        fontSize: 28,
        lineHeight: 32,
        fontWeight: '600',
        color: SynthTokens.colors.brandPink500,
        fontVariant: ['tabular-nums'],
    },
    durationTextCol: {
        flex: 1,
        minWidth: 0,
    },
    err: { color: SynthTokens.colors.error },
    privacySectionTitle: {
        marginTop: 16,
        fontSize: 16,
        fontWeight: '600',
        color: SynthTokens.colors.neutral900,
    },
    privacyGroup: { gap: 12, marginTop: 8 },
    priceToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
    privacyCard: {
        borderWidth: 2,
        borderColor: SynthTokens.colors.neutral200,
        borderRadius: 12,
        padding: 14,
        backgroundColor: SynthTokens.colors.neutral0,
    },
    privacyCardOn: {
        borderColor: SynthTokens.colors.brandPink500,
        backgroundColor: SynthTokens.colors.brandPink050,
    },
    privacyCardTitle: { fontWeight: '600', marginBottom: 4, color: SynthTokens.colors.neutral900 },
    summaryCard: {
        backgroundColor: SynthTokens.colors.brandPink500,
        borderRadius: 16,
        padding: 16,
        gap: 6,
    },
    categoryGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 8,
    },
    categoryItem: {
        backgroundColor: 'rgba(255,255,255,0.15)',
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 6,
        alignItems: 'center',
        minWidth: 80,
    },
    recommendedBadge: {
        color: SynthTokens.colors.brandPink500,
        fontSize: 11,
    },
    privacyInfo: {
        backgroundColor: SynthTokens.colors.neutral100,
        borderRadius: 12,
        padding: 12,
        gap: 4,
        marginTop: 8,
    },
    rowBetween: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 16,
    },
    footer: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: 20,
        paddingTop: 12,
        backgroundColor: SynthTokens.colors.neutral50,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: SynthTokens.colors.neutral200,
    },
    primaryBtn: {
        backgroundColor: SynthTokens.colors.brandPink500,
        borderRadius: 14,
        paddingVertical: 16,
        alignItems: 'center',
    },
    primaryBtnText: { color: '#FFFDFA', fontWeight: '600' },
    primaryBtnDisabled: { opacity: 0.7 },
    selectedChip: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: SynthTokens.colors.brandPink050,
        borderWidth: 1,
        borderColor: SynthTokens.colors.brandPink500,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
    },
    selectedChipText: {
        flex: 1,
        color: SynthTokens.colors.neutral900,
        fontWeight: '500' as const,
    },
    selectedChipClear: {
        marginLeft: 8,
    },
});
