import { useState, useCallback, useRef } from 'react';
import type { CustomSetlistSong } from '../services/eventReviewSubmitService';
import { reviewTotalSteps, reviewTotalStepsFor, toBaseStep, openerRatingError } from '@synth/shared';

// Opener step logic is shared with web (packages/synth-shared/src/reviewOpener.ts).
export { OPENER_STEP, hasOpenerStep, toBaseStep } from '@synth/shared';

/** Matches web artist picker shape (catalog + manual). */
export interface ReviewArtist {
    id: string;
    name: string;
    is_from_database?: boolean;
    /** id is a user_created_artists row (edit mode), so save must not re-create it. */
    user_created?: boolean;
    identifier?: string;
}

/** Matches web venue picker shape. */
export interface ReviewVenue {
    id: string;
    name: string;
    is_from_database?: boolean;
    /** id is a user_created_venues row (edit mode), so save must not re-create it. */
    user_created?: boolean;
    identifier?: string;
    address?: {
        addressLocality?: string;
        addressRegion?: string;
        postalCode?: string;
        streetAddress?: string;
        addressCountry?: string;
    };
    geo?: { latitude?: number; longitude?: number };
    image_url?: string;
}

export interface ReviewCustomSetlist {
    id: string;
    title: string;
    isAutoTitle: boolean;
    songs: CustomSetlistSong[];
}

export interface ReviewThumbnailCrop {
    scale: number;
    offsetX: number;
    offsetY: number;
    aspectRatio: number;
}

export interface ReviewImageItem {
    id: string;
    url: string;
    isThumbnail: boolean;
    thumbnailCrop: ReviewThumbnailCrop | null;
}

export interface ReviewFormData {
    reviewDuration: '1min' | '3min' | '5min' | null;
    selectedArtist: ReviewArtist | null;
    /** Optional opening act (3 and 5 minute reviews). Adds an Opener step after Artist performance. */
    selectedOpener: ReviewArtist | null;
    openerRating: number;
    openerFeedback: string;
    selectedVenue: ReviewVenue | null;
    eventDate: string;
    selectedSetlist: any | null;
    customSetlists: ReviewCustomSetlist[];
    artistPerformanceRating: number;
    productionRating: number;
    venueRating: number;
    locationRating: number;
    valueRating: number;
    artistPerformanceFeedback: string;
    productionFeedback: string;
    venueFeedback: string;
    locationFeedback: string;
    valueFeedback: string;
    ticketPricePaid: string;
    recommendAtPrice: boolean | null; // would recommend at the price paid; null = unanswered
    showTicketPrice: boolean; // false = keep the price private on a public review
    rating: number;
    reviewText: string;
    /** Public photo URLs (matches web `formData.photos`). */
    photos: string[];
    images: ReviewImageItem[];
    videos: string[];
    thumbnailIndex: number;
    thumbnailCrop: { xPct: number; yPct: number; zoom: number } | null;
    attendees: Array<
        | { type: 'user'; user_id: string; name: string; avatar_url?: string }
        | { type: 'phone'; phone: string; name?: string }
    >;
    metOnSynth: boolean;
    isPublic: boolean;
    reviewType: 'event' | 'venue' | 'artist';
}

export interface ReviewFormState {
    currentStep: number;
    formData: ReviewFormData;
    errors: Record<string, string>;
    isLoading: boolean;
    isValid: boolean;
    maxStepReached: number;
}

export const getTotalSteps = reviewTotalSteps;

const totalStepsFor = reviewTotalStepsFor;

export const REVIEW_FORM_TOTAL_STEPS = 8;

const initialFormData: ReviewFormData = {
    reviewDuration: null,
    selectedArtist: null,
    selectedOpener: null,
    openerRating: 0,
    openerFeedback: '',
    selectedVenue: null,
    eventDate: '',
    selectedSetlist: null,
    customSetlists: [],
    artistPerformanceRating: 0,
    productionRating: 0,
    venueRating: 0,
    locationRating: 0,
    valueRating: 0,
    artistPerformanceFeedback: '',
    productionFeedback: '',
    venueFeedback: '',
    locationFeedback: '',
    valueFeedback: '',
    ticketPricePaid: '',
    recommendAtPrice: null,
    showTicketPrice: true,
    rating: 0,
    reviewText: '',
    photos: [],
    images: [],
    videos: [],
    thumbnailIndex: 0,
    thumbnailCrop: null,
    attendees: [],
    metOnSynth: false,
    isPublic: true,
    reviewType: 'event',
};

export const REVIEW_FORM_INITIAL_DATA: ReviewFormData = initialFormData;

export const CATEGORY_RATING_KEYS = [
    'artistPerformanceRating',
    'productionRating',
    'venueRating',
    'locationRating',
    'valueRating',
] as const;
export type CategoryRatingKey = (typeof CATEGORY_RATING_KEYS)[number];

const CATEGORY_RATING_COLUMNS: Record<CategoryRatingKey, string> = {
    artistPerformanceRating: 'artist_performance_rating',
    productionRating: 'production_rating',
    venueRating: 'venue_rating',
    locationRating: 'location_rating',
    valueRating: 'value_rating',
};

const positive = (v: unknown): number => (Number(v) > 0 ? Number(v) : 0);

/**
 * Edit mode: a `reviews` row as detailed-flow form data (mirrors web EventReviewForm's edit load).
 * Unlike web, a category the old review never rated stays 0: scores are never invented.
 */
export function reviewRowToFormData(
    row: Record<string, any>,
    artist: ReviewArtist | null,
    venue: ReviewVenue | null
): { formData: Partial<ReviewFormData>; unratedCategories: CategoryRatingKey[] } {
    const attendees = Array.isArray(row.attendees)
        ? row.attendees
              .map((a: unknown) => {
                  if (typeof a !== 'string') return a;
                  try {
                      return JSON.parse(a);
                  } catch {
                      return null;
                  }
              })
              .filter(Boolean)
        : [];
    const ratings = Object.fromEntries(
        CATEGORY_RATING_KEYS.map((k) => [k, positive(row[CATEGORY_RATING_COLUMNS[k]])])
    ) as Record<CategoryRatingKey, number>;
    return {
        formData: {
            reviewDuration: '5min',
            reviewType: 'event',
            selectedArtist: artist,
            selectedOpener:
                row.opener_artist_id && row.opener?.name
                    ? { id: row.opener_artist_id, name: row.opener.name, is_from_database: true }
                    : null,
            openerRating: positive(row.opener_rating),
            openerFeedback: row.opener_feedback ?? '',
            selectedVenue: venue,
            eventDate: String(row.Event_date ?? row.created_at ?? '').slice(0, 10),
            ...ratings,
            rating: positive(row.rating),
            artistPerformanceFeedback: row.artist_performance_feedback ?? '',
            productionFeedback: row.production_feedback ?? '',
            venueFeedback: row.venue_feedback ?? '',
            locationFeedback: row.location_feedback ?? '',
            valueFeedback: row.value_feedback ?? '',
            ticketPricePaid: row.ticket_price_paid != null ? String(row.ticket_price_paid) : '',
            recommendAtPrice: typeof row.recommend_at_price === 'boolean' ? row.recommend_at_price : null,
            showTicketPrice: row.show_ticket_price ?? true,
            reviewText: row.review_text ?? '',
            photos: Array.isArray(row.photos) ? row.photos : [],
            videos: Array.isArray(row.videos) ? row.videos : [],
            selectedSetlist: row.setlist ?? null,
            customSetlists: Array.isArray(row.custom_setlist) ? row.custom_setlist : [],
            isPublic: row.is_public ?? true,
            attendees,
            metOnSynth: row.met_on_synth ?? false,
        },
        unratedCategories: CATEGORY_RATING_KEYS.filter((k) => ratings[k] === 0),
    };
}

/** `optionalRatings`: category ratings that may stay empty (editing an older review that never had them). */
export function useReviewForm(optionalRatings: readonly string[] = []) {
    const optionalRatingsRef = useRef(optionalRatings);
    optionalRatingsRef.current = optionalRatings;
    const [state, setState] = useState<ReviewFormState>({
        currentStep: 1,
        formData: initialFormData,
        errors: {},
        isLoading: false,
        isValid: false,
        maxStepReached: 1,
    });

    const getCurrentFlow = (duration: '1min' | '3min' | '5min' | null): 'quick' | 'standard' | 'detailed' | null => {
        switch (duration) {
            case '1min':
                return 'quick';
            case '3min':
                return 'standard';
            case '5min':
                return 'detailed';
            default:
                return null;
        }
    };

    const validateStep = useCallback((screenStep: number, data: ReviewFormData): Record<string, string> => {
        const errors: Record<string, string> = {};
        const flow = getCurrentFlow(data.reviewDuration);

        if (screenStep === 1 && !data.reviewDuration) {
            errors.reviewDuration = 'Please select how much time you want to spend';
            return errors;
        }

        const base = toBaseStep(screenStep, data);
        if (base === 'opener') {
            const openerError = openerRatingError(data.openerRating);
            if (openerError) errors.openerRating = openerError;
            return errors;
        }
        const step = base;

        switch (flow) {
            case 'quick':
                if (step === 2) {
                    if (!data.selectedArtist) errors.selectedArtist = 'Please select an artist';
                    if (!data.selectedVenue) errors.selectedVenue = 'Please select a venue';
                    if (!data.eventDate) errors.eventDate = 'Please select a date';
                } else if (step === 3) {
                    if (!data.rating || data.rating < 0.5 || data.rating > 5.0) {
                        errors.rating = 'Please provide an overall rating (0.5 - 5 stars)';
                    }
                    if (!data.reviewText || data.reviewText.trim() === '') {
                        errors.reviewText = 'Please share a brief description of your experience';
                    } else if (data.reviewText.length > 200) {
                        errors.reviewText = 'Review text must be 200 characters or less for quick review';
                    }
                }
                break;
            case 'standard':
                if (step === 2) {
                    if (!data.selectedArtist) errors.selectedArtist = 'Please select an artist';
                    if (!data.selectedVenue) errors.selectedVenue = 'Please select a venue';
                    if (!data.eventDate) errors.eventDate = 'Please select a date';
                } else if (step === 3) {
                    if (!data.artistPerformanceRating || data.artistPerformanceRating < 0.5 || data.artistPerformanceRating > 5.0) {
                        errors.artistPerformanceRating = 'Please rate the artist performance (0.5 - 5 stars)';
                    }
                } else if (step === 4) {
                    if (!data.venueRating || data.venueRating < 0.5 || data.venueRating > 5.0) {
                        errors.venueRating = 'Please rate the venue (0.5 - 5 stars)';
                    }
                } else if (step === 5) {
                    if (!data.reviewText || data.reviewText.trim() === '') {
                        errors.reviewText = 'Please share a description of your experience';
                    } else if (data.reviewText.length > 400) {
                        errors.reviewText = 'Review text must be 400 characters or less for standard review';
                    }
                }
                break;
            case 'detailed':
                if (step === 2) {
                    if (!data.selectedArtist) errors.selectedArtist = 'Please select an artist';
                    if (!data.selectedVenue) errors.selectedVenue = 'Please select a venue';
                    if (!data.eventDate) errors.eventDate = 'Please select a date';
                } else if (step === 3) {
                    if (!data.artistPerformanceRating || data.artistPerformanceRating < 0.5 || data.artistPerformanceRating > 5.0) {
                        errors.artistPerformanceRating = 'Please rate the artist performance (0.5 - 5 stars)';
                    }
                } else if (step === 4) {
                    if (!data.productionRating || data.productionRating < 0.5 || data.productionRating > 5.0) {
                        errors.productionRating = 'Please rate the production quality (0.5 - 5 stars)';
                    }
                } else if (step === 5) {
                    if (!data.venueRating || data.venueRating < 0.5 || data.venueRating > 5.0) {
                        errors.venueRating = 'Please rate the venue (0.5 - 5 stars)';
                    }
                } else if (step === 6) {
                    if (!data.locationRating || data.locationRating < 0.5 || data.locationRating > 5.0) {
                        errors.locationRating = 'Please rate the location & logistics (0.5 - 5 stars)';
                    }
                } else if (step === 7) {
                    if (!data.valueRating || data.valueRating < 0.5 || data.valueRating > 5.0) {
                        errors.valueRating = 'Please rate the value for the ticket (0.5 - 5 stars)';
                    }
                } else if (step === 8) {
                    if (!data.reviewText || data.reviewText.trim() === '') {
                        errors.reviewText = 'Please share a brief description of your experience';
                    } else if (data.reviewText.length > 500) {
                        errors.reviewText = 'Review text must be 500 characters or less';
                    }
                    if (data.ticketPricePaid && Number.isNaN(Number(data.ticketPricePaid))) {
                        errors.ticketPricePaid = 'Ticket price must be a valid number';
                    } else if (data.ticketPricePaid && Number(data.ticketPricePaid) < 0) {
                        errors.ticketPricePaid = 'Ticket price cannot be negative';
                    }
                }
                break;
            case null:
                if (step > 1) {
                    errors.reviewDuration =
                        'Please select how much time you want to spend (or go back to step 1)';
                }
                break;
        }

        // Only an empty optional rating is let through; a set one still gets range-checked above.
        for (const key of optionalRatingsRef.current) {
            if (!(data as any)[key]) delete errors[key];
        }
        return errors;
    }, []);

    const calculateOverallRating = useCallback((data: ReviewFormData) => {
        const parts: number[] = [];
        if (data.artistPerformanceRating && data.artistPerformanceRating > 0) parts.push(data.artistPerformanceRating);
        if (data.productionRating && data.productionRating > 0) parts.push(data.productionRating);
        if (data.venueRating && data.venueRating > 0) parts.push(data.venueRating);
        if (data.locationRating && data.locationRating > 0) parts.push(data.locationRating);
        if (data.valueRating && data.valueRating > 0) parts.push(data.valueRating);
        // No category scores (e.g. editing an old quick review): keep the overall rating it already had.
        if (parts.length === 0) return data.rating || 0;
        const avg = parts.reduce((a, b) => a + b, 0) / parts.length;
        return Math.round(avg * 10) / 10;
    }, []);

    const updateFormData = useCallback(
        (updates: Partial<ReviewFormData>) => {
            setState((prev) => {
                const newFormData = { ...prev.formData, ...updates };
                if (
                    updates.artistPerformanceRating !== undefined ||
                    updates.productionRating !== undefined ||
                    updates.venueRating !== undefined ||
                    updates.locationRating !== undefined ||
                    updates.valueRating !== undefined
                ) {
                    newFormData.rating = calculateOverallRating(newFormData);
                }
                let newMaxStepReached = prev.maxStepReached;
                if (updates.reviewDuration && updates.reviewDuration !== prev.formData.reviewDuration) {
                    const totalForNewDuration = totalStepsFor(newFormData);
                    const maxForNewDuration = totalForNewDuration > 0 ? totalForNewDuration : REVIEW_FORM_TOTAL_STEPS;
                    const clampedCurrent = Math.min(prev.currentStep, maxForNewDuration);
                    newMaxStepReached = clampedCurrent;
                }
                const stepErrors = validateStep(prev.currentStep, newFormData);
                const isValid = Object.keys(stepErrors).length === 0;
                return {
                    ...prev,
                    formData: newFormData,
                    errors: stepErrors,
                    isValid,
                    maxStepReached: newMaxStepReached,
                };
            });
        },
        [validateStep, calculateOverallRating]
    );

    const nextStep = useCallback(() => {
        setState((prev) => {
            const stepErrors = validateStep(prev.currentStep, prev.formData);
            const isValid = Object.keys(stepErrors).length === 0;
            if (!isValid) {
                return { ...prev, errors: stepErrors };
            }
            const totalSteps = totalStepsFor(prev.formData);
            const maxStep = totalSteps > 0 ? totalSteps : REVIEW_FORM_TOTAL_STEPS;
            const nextStepNumber = Math.min(prev.currentStep + 1, maxStep);
            return {
                ...prev,
                currentStep: nextStepNumber,
                maxStepReached: Math.max(prev.maxStepReached, nextStepNumber),
                errors: {},
                isValid: true,
            };
        });
    }, [validateStep]);

    const prevStep = useCallback(() => {
        setState((prev) => ({
            ...prev,
            currentStep: Math.max(prev.currentStep - 1, 1),
            errors: {},
        }));
    }, []);

    const setStep = useCallback((step: number) => {
        setState((prev) => {
            const totalSteps = totalStepsFor(prev.formData);
            const maxStep = totalSteps > 0 ? totalSteps : REVIEW_FORM_TOTAL_STEPS;
            return {
                ...prev,
                currentStep: Math.max(1, Math.min(step, maxStep)),
                errors: {},
            };
        });
    }, []);

    const setLoading = useCallback((loading: boolean) => {
        setState((prev) => ({ ...prev, isLoading: loading }));
    }, []);

    const resetForm = useCallback(() => {
        setState({
            currentStep: 1,
            formData: initialFormData,
            errors: {},
            isLoading: false,
            isValid: false,
            maxStepReached: 1,
        });
    }, []);

    const setFormData = useCallback(
        (data: Partial<ReviewFormData>) => {
            setState((prev) => {
                const newFormData = { ...prev.formData, ...data };
                if (
                    data.artistPerformanceRating !== undefined ||
                    data.productionRating !== undefined ||
                    data.venueRating !== undefined ||
                    data.locationRating !== undefined ||
                    data.valueRating !== undefined
                ) {
                    newFormData.rating = calculateOverallRating(newFormData as ReviewFormData);
                }
                let newMaxStepReached = prev.maxStepReached;
                if (data.reviewDuration && data.reviewDuration !== prev.formData.reviewDuration) {
                    const totalForNewDuration = totalStepsFor(newFormData);
                    const maxForNewDuration = totalForNewDuration > 0 ? totalForNewDuration : REVIEW_FORM_TOTAL_STEPS;
                    const clampedCurrent = Math.min(prev.currentStep, maxForNewDuration);
                    newMaxStepReached = clampedCurrent;
                }
                const stepErrors = validateStep(prev.currentStep, newFormData);
                const isValid = Object.keys(stepErrors).length === 0;
                return {
                    ...prev,
                    formData: newFormData,
                    errors: stepErrors,
                    isValid,
                    maxStepReached: newMaxStepReached,
                };
            });
        },
        [validateStep, calculateOverallRating]
    );

    const totalSteps = totalStepsFor(state.formData);
    const maxStep = totalSteps > 0 ? totalSteps : REVIEW_FORM_TOTAL_STEPS;

    return {
        ...state,
        updateFormData,
        nextStep,
        prevStep,
        setStep,
        setLoading,
        resetForm,
        setFormData,
        canProceed: state.isValid,
        canGoBack: state.currentStep > 1,
        isLastStep: state.currentStep === maxStep,
        totalSteps: maxStep,
        currentFlow: getCurrentFlow(state.formData.reviewDuration),
    };
}
