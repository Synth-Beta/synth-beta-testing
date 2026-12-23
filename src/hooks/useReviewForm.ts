import { useState, useCallback } from 'react';
import type { Artist } from '@/types/concertSearch';
import type { VenueSearchResult } from '@/services/unifiedVenueSearchService';
import type { CustomSetlistSong } from '@/services/reviewService';
import { reviewTotalSteps, reviewTotalStepsFor, toBaseStep, openerRatingError } from '@synth/shared';

export interface ReviewCustomSetlist {
  id: string;
  title: string;
  isAutoTitle: boolean;
  songs: CustomSetlistSong[];
}

export interface ReviewThumbnailCrop {
  /**
   * Relative zoom where 1 = cover the crop frame.
   * Must be >= 1.
   */
  scale: number;
  /**
   * Normalized 0..1 offset where 0.5 = centered.
   * (0 = furthest left, 1 = furthest right) within the allowed pan range.
   */
  offsetX: number;
  /**
   * Normalized 0..1 offset where 0.5 = centered.
   * (0 = furthest up, 1 = furthest down) within the allowed pan range.
   */
  offsetY: number;
  /**
   * Aspect ratio of the crop frame (width / height) used when editing.
   * Stored to preserve intent; rendering can still adapt to the actual container.
   */
  aspectRatio: number;
}

export interface ReviewImageItem {
  id: string;
  url: string; // Original uploaded image URL
  isThumbnail: boolean;
  thumbnailCrop: ReviewThumbnailCrop | null;
}

export interface ReviewFormData {
  // Step 0: Time Selection
  reviewDuration: '1min' | '3min' | '5min' | null;
  
  // Step 1: Event Details
  selectedArtist: Artist | null;
  /** Optional opening act (3 and 5 minute reviews). Adds an Opener step after Artist performance. */
  selectedOpener: Artist | null;
  openerRating: number;
  openerFeedback: string;
  selectedVenue: VenueSearchResult | null;
  eventDate: string;
  selectedSetlist: any | null; // SetlistData from setlistService (API verified)
  // Multiple user-created custom setlists for this review
  customSetlists: ReviewCustomSetlist[];
  
  // Category steps: five independent rating sections
  artistPerformanceRating: number; // Artist performance quality (0.5-5.0)
  productionRating: number; // Production quality (sound, lights, visuals)
  venueRating: number; // Venue staff, amenities, comfort
  locationRating: number; // Neighborhood, transportation, logistics
  valueRating: number; // Value for the price paid

  artistPerformanceFeedback: string;
  productionFeedback: string;
  venueFeedback: string;
  locationFeedback: string;
  valueFeedback: string;

  ticketPricePaid: string;
  recommendAtPrice: boolean | null; // would recommend at the price paid; null = unanswered
  showTicketPrice: boolean; // false = keep the price private on a public review

  rating: number; // Overall rating (calculated as average of available category ratings)
  
  // Review Content
  reviewText: string;
  images: ReviewImageItem[]; // Uploaded images + thumbnail selection + crop
  videos: string[]; // Video URLs uploaded to storage
  thumbnailIndex: number;
  thumbnailCrop: { xPct: number; yPct: number; zoom: number } | null;
  attendees: Array<{ type: 'user'; user_id: string; name: string; avatar_url?: string } | { type: 'phone'; phone: string; name?: string }>; // People who attended with the reviewer
  metOnSynth: boolean; // Track if users met/planned on Synth (for admin dashboard)
  
  // Privacy
  isPublic: boolean;
  
  // Review type
  reviewType: 'event' | 'venue' | 'artist';
}

export interface ReviewFormState {
  currentStep: number;
  formData: ReviewFormData;
  errors: Record<string, string>;
  isLoading: boolean;
  isValid: boolean;
  /**
   * Highest step the user has reached in this session.
   * Used so that when the user navigates back, we still
   * treat later steps as "completed" and allow jumping
   * back forward to them.
   */
  maxStepReached: number;
  /** Editing a saved review: detailed flow, length picker skipped, category scores optional. */
  isEditMode: boolean;
}

// Dynamic step calculation based on review duration
// 1 min: 4 steps; 3 min: 6 (7 with an opener); 5 min: 9 (10 with an opener). Shared with mobile.
export const getTotalSteps = reviewTotalSteps;

export const REVIEW_FORM_TOTAL_STEPS = 8; // Legacy constant for backward compatibility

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
  images: [],
  videos: [],
  thumbnailIndex: 0,
  thumbnailCrop: null,
  attendees: [],
  metOnSynth: false,
  isPublic: true,
  reviewType: 'event',
};

export function useReviewForm() {
  const [state, setState] = useState<ReviewFormState>({
    currentStep: 1,
    formData: initialFormData,
    errors: {},
    isLoading: false,
    isValid: false,
    maxStepReached: 1,
    isEditMode: false,
  });

  // Helper to get current flow based on duration
  const getCurrentFlow = (duration: '1min' | '3min' | '5min' | null): 'quick' | 'standard' | 'detailed' | null => {
    switch(duration) {
      case '1min': return 'quick';
      case '3min': return 'standard';
      case '5min': return 'detailed';
      default: return null;
    }
  };

  // Total steps for the current length, plus the Opener page when an opener is picked.
  const totalStepsFor = reviewTotalStepsFor;

  const validateStep = useCallback((screenStep: number, data: ReviewFormData, editing = false): Record<string, string> => {
    const errors: Record<string, string> = {};
    // Old reviews may lack some category scores; while editing an empty score is allowed, never invented.
    const ratingMissing = (value: number) => !editing && (!value || value < 0.5 || value > 5.0);
    const flow = getCurrentFlow(data.reviewDuration);

    // Step 0: Time selection (always first step)
    if (screenStep === 1 && !data.reviewDuration) {
      errors.reviewDuration = 'Please select how much time you want to spend';
      return errors;
    }

    // The Opener page shifts later steps by one; map back so the checks below stay per base step.
    const base = toBaseStep(screenStep, data);
    if (base === 'opener') {
      // A picked opener always needs a score, editing too (same as mobile).
      const openerError = openerRatingError(data.openerRating);
      if (openerError) errors.openerRating = openerError;
      return errors;
    }
    const step = base;

    // Map steps based on flow
    // 1min flow: Step 1 (time), Step 2 (event details), Step 3 (quick review), Step 4 (submit)
    // 3min flow: Step 1 (time), Step 2 (event details), Step 3-4 (categories), Step 5 (content), Step 6 (submit)
    // 5min flow: Step 1 (time), Step 2 (event details), Step 3-7 (categories), Step 8 (content), Step 9 (submit)

    switch (flow) {
      case 'quick': // 1min flow
        if (step === 2) {
          // Event details
        if (!data.selectedArtist) {
          errors.selectedArtist = 'Please select an artist';
        }
        if (!data.selectedVenue) {
          errors.selectedVenue = 'Please select a venue';
        }
        if (!data.eventDate) {
          errors.eventDate = 'Please select a date';
        }
        } else if (step === 3) {
          // Quick review: overall rating + text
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
      case 'standard': // 3min flow
        if (step === 2) {
          // Event details
          if (!data.selectedArtist) {
            errors.selectedArtist = 'Please select an artist';
          }
          if (!data.selectedVenue) {
            errors.selectedVenue = 'Please select a venue';
          }
          if (!data.eventDate) {
            errors.eventDate = 'Please select a date';
          }
        } else if (step === 3) {
          // Artist Performance rating
        if (!data.artistPerformanceRating || data.artistPerformanceRating < 0.5 || data.artistPerformanceRating > 5.0) {
          errors.artistPerformanceRating = 'Please rate the artist performance (0.5 - 5 stars)';
          }
        } else if (step === 4) {
          // Venue rating
          if (!data.venueRating || data.venueRating < 0.5 || data.venueRating > 5.0) {
            errors.venueRating = 'Please rate the venue (0.5 - 5 stars)';
          }
        } else if (step === 5) {
          // Review content
          if (!data.reviewText || data.reviewText.trim() === '') {
            errors.reviewText = 'Please share a description of your experience';
          } else if (data.reviewText.length > 400) {
            errors.reviewText = 'Review text must be 400 characters or less for standard review';
          }
        }
        break;
      case 'detailed': // 5min flow
        if (step === 2) {
          // Event details
          if (!data.selectedArtist) {
            errors.selectedArtist = 'Please select an artist';
          }
          if (!data.selectedVenue) {
            errors.selectedVenue = 'Please select a venue';
          }
          if (!data.eventDate) {
            errors.eventDate = 'Please select a date';
          }
        } else if (step === 3) {
          // Artist Performance rating
          if (ratingMissing(data.artistPerformanceRating)) {
            errors.artistPerformanceRating = 'Please rate the artist performance (0.5 - 5 stars)';
          }
        } else if (step === 4) {
          // Production rating
          if (ratingMissing(data.productionRating)) {
            errors.productionRating = 'Please rate the production quality (0.5 - 5 stars)';
          }
        } else if (step === 5) {
          // Venue rating
        if (ratingMissing(data.venueRating)) {
          errors.venueRating = 'Please rate the venue (0.5 - 5 stars)';
        }
        } else if (step === 6) {
          // Location rating
        if (ratingMissing(data.locationRating)) {
          errors.locationRating = 'Please rate the location & logistics (0.5 - 5 stars)';
        }
        } else if (step === 7) {
          // Value rating
        if (ratingMissing(data.valueRating)) {
          errors.valueRating = 'Please rate the value for the ticket (0.5 - 5 stars)';
        }
        } else if (step === 8) {
          // Review content
          if (!data.reviewText || data.reviewText.trim() === '') {
          errors.reviewText = 'Please share a brief description of your experience';
        } else if (data.reviewText.length > 500) {
          errors.reviewText = 'Review text must be 500 characters or less';
          }
          // Ticket price lives on the "Your story" step now.
          if (data.ticketPricePaid && Number.isNaN(Number(data.ticketPricePaid))) {
            errors.ticketPricePaid = 'Ticket price must be a valid number';
          } else if (data.ticketPricePaid && Number(data.ticketPricePaid) < 0) {
            errors.ticketPricePaid = 'Ticket price cannot be negative';
          }
        }
        break;
      default:
        // No flow selected yet or invalid flow
        break;
    }

    return errors;
  }, []);

  // Helper function to calculate overall rating from five categories
  const calculateOverallRating = useCallback((data: ReviewFormData) => {
    const parts: number[] = [];
    if (data.artistPerformanceRating && data.artistPerformanceRating > 0) parts.push(data.artistPerformanceRating);
    if (data.productionRating && data.productionRating > 0) parts.push(data.productionRating);
    if (data.venueRating && data.venueRating > 0) parts.push(data.venueRating);
    if (data.locationRating && data.locationRating > 0) parts.push(data.locationRating);
    if (data.valueRating && data.valueRating > 0) parts.push(data.valueRating);
    if (parts.length === 0) return 0;
    const avg = parts.reduce((a, b) => a + b, 0) / parts.length;
    return Math.round(avg * 10) / 10; // Round to nearest 0.1 for finer UX display
  }, []);

  const updateFormData = useCallback((updates: Partial<ReviewFormData>) => {
    console.log('🔄 useReviewForm: updateFormData called with:', updates);
    setState(prev => {
      const newFormData = { ...prev.formData, ...updates };
      
      console.log('🔄 useReviewForm: Previous formData:', prev.formData);
      console.log('🔄 useReviewForm: New formData:', newFormData);
      
      // Auto-calculate overall rating if any of the five ratings are updated
      if (
        updates.artistPerformanceRating !== undefined ||
        updates.productionRating !== undefined ||
        updates.venueRating !== undefined ||
        updates.locationRating !== undefined ||
        updates.valueRating !== undefined
      ) {
        newFormData.rating = calculateOverallRating(newFormData);
      }

      // If the review duration (flow) changes, reset the "furthest reached"
      // step so that newly introduced steps are not marked as completed.
      let newMaxStepReached = prev.maxStepReached;
      if (
        updates.reviewDuration &&
        updates.reviewDuration !== prev.formData.reviewDuration
      ) {
        const totalForNewDuration = totalStepsFor(newFormData);
        const maxForNewDuration = totalForNewDuration > 0 ? totalForNewDuration : REVIEW_FORM_TOTAL_STEPS;
        const clampedCurrent = Math.min(prev.currentStep, maxForNewDuration);
        newMaxStepReached = clampedCurrent;
      }

      const stepErrors = validateStep(prev.currentStep, newFormData, prev.isEditMode);
      const isValid = Object.keys(stepErrors).length === 0;
      
      console.log('🔄 useReviewForm: Step validation errors:', stepErrors);
      console.log('🔄 useReviewForm: Form is valid:', isValid);

      return {
        ...prev,
        formData: newFormData,
        errors: stepErrors,
        isValid,
        maxStepReached: newMaxStepReached,
      };
    });
  }, [validateStep, calculateOverallRating]);

  const nextStep = useCallback(() => {
    setState(prev => {
      const stepErrors = validateStep(prev.currentStep, prev.formData, prev.isEditMode);
      const isValid = Object.keys(stepErrors).length === 0;
      
      if (!isValid) {
        return {
          ...prev,
          errors: stepErrors,
        };
      }

      const totalSteps = totalStepsFor(prev.formData);
      const maxStep = totalSteps > 0 ? totalSteps : REVIEW_FORM_TOTAL_STEPS;
      const nextStepNumber = Math.min(prev.currentStep + 1, maxStep);
      return {
        ...prev,
        currentStep: nextStepNumber,
        // Once we've advanced, remember the furthest step reached
        maxStepReached: Math.max(prev.maxStepReached, nextStepNumber),
        errors: {},
        isValid: true,
      };
    });
  }, [validateStep]);

  const prevStep = useCallback(() => {
    setState(prev => ({
      ...prev,
      currentStep: Math.max(prev.currentStep - 1, 1),
      errors: {},
    }));
  }, []);

  const setStep = useCallback((step: number) => {
    setState(prev => {
      const totalSteps = totalStepsFor(prev.formData);
      const maxStep = totalSteps > 0 ? totalSteps : REVIEW_FORM_TOTAL_STEPS;
      return {
        ...prev,
        currentStep: Math.max(1, Math.min(step, maxStep)),
        // Do NOT change maxStepReached here; we want future steps
        // that have already been completed to remain "done" even
        // when navigating backwards.
        errors: {},
      };
    });
  }, []);

  const setLoading = useCallback((loading: boolean) => {
    setState(prev => ({ ...prev, isLoading: loading }));
  }, []);

  const resetForm = useCallback(() => {
    setState({
      currentStep: 1,
      formData: initialFormData,
      errors: {},
      isLoading: false,
      isValid: false,
      maxStepReached: 1,
      isEditMode: false,
    });
  }, []);

  // Open a saved review in the detailed flow at its first score step, every step reachable.
  const startEditing = useCallback((data: Partial<ReviewFormData>) => {
    setState(() => {
      const formData: ReviewFormData = { ...initialFormData, ...data, reviewDuration: '5min' };
      // Keep the saved overall rating when the old review has no category scores.
      formData.rating = calculateOverallRating(formData) || formData.rating || 0;
      const currentStep = 3;
      const errors = validateStep(currentStep, formData, true);
      return {
        currentStep,
        formData,
        errors,
        isLoading: false,
        isValid: Object.keys(errors).length === 0,
        maxStepReached: totalStepsFor(formData),
        isEditMode: true,
      };
    });
  }, [validateStep, calculateOverallRating]);

  const setFormData = useCallback((data: Partial<ReviewFormData>) => {
    setState(prev => {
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

      // Also handle duration / flow changes when bulk-setting form data
      let newMaxStepReached = prev.maxStepReached;
      if (
        data.reviewDuration &&
        data.reviewDuration !== prev.formData.reviewDuration
      ) {
        const totalForNewDuration = totalStepsFor(newFormData as ReviewFormData);
        const maxForNewDuration = totalForNewDuration > 0 ? totalForNewDuration : REVIEW_FORM_TOTAL_STEPS;
        const clampedCurrent = Math.min(prev.currentStep, maxForNewDuration);
        newMaxStepReached = clampedCurrent;
      }

      const stepErrors = validateStep(prev.currentStep, newFormData, prev.isEditMode);
      const isValid = Object.keys(stepErrors).length === 0;
      
      return {
        ...prev,
        formData: newFormData,
        errors: stepErrors,
        isValid,
        maxStepReached: newMaxStepReached,
      };
    });
  }, [validateStep, calculateOverallRating]);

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
    startEditing,
    canProceed: state.isValid,
    // Editing never returns to the length picker.
    canGoBack: state.currentStep > (state.isEditMode ? 2 : 1),
    isLastStep: state.currentStep === maxStep,
    totalSteps: maxStep,
    currentFlow: getCurrentFlow(state.formData.reviewDuration),
  };
}
