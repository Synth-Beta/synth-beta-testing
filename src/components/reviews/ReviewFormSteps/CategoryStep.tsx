import React, { useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ReviewFormData } from '@/hooks/useReviewForm';
import type { UserReview } from '@/services/reviewService';
import { OPENER_FEEDBACK_MAX } from '@synth/shared';

type RatingKey =
  | 'artistPerformanceRating'
  | 'productionRating'
  | 'venueRating'
  | 'locationRating'
  | 'valueRating'
  | 'openerRating';

type FeedbackKey =
  | 'artistPerformanceFeedback'
  | 'productionFeedback'
  | 'venueFeedback'
  | 'locationFeedback'
  | 'valueFeedback'
  | 'openerFeedback';

export interface CategoryConfig {
  title: string;
  subtitle: string;
  ratingKey: RatingKey;
  feedbackKey: FeedbackKey;
  helperText?: string;
  suggestions: Array<{
    id: string;
    label: string;
    description?: string;
    sentiment: 'positive' | 'negative';
  }>;
}

interface CategoryStepProps {
  config: CategoryConfig;
  formData: ReviewFormData;
  errors: Record<string, string>;
  onUpdateFormData: (updates: Partial<ReviewFormData>) => void;
  children?: React.ReactNode;
  previousVenueReview?: UserReview | null; // Previous review at same venue (for venue/location steps)
}

export function CategoryStep({ config, formData, errors, onUpdateFormData, children, previousVenueReview }: CategoryStepProps) {
  const [hoverValue, setHoverValue] = useState<number | null>(null);

  const currentRating = formData[config.ratingKey] as number;
  const currentFeedback = formData[config.feedbackKey] as string;

  const displayRating = hoverValue ?? currentRating ?? 0;

  // Check if this is a venue or location step that can copy from previous review
  const canCopyFromPrevious = previousVenueReview && (config.ratingKey === 'venueRating' || config.ratingKey === 'locationRating');
  
  const handleCopyFromPrevious = () => {
    if (!previousVenueReview || !canCopyFromPrevious) return;

    const updates: Partial<ReviewFormData> = {};

    if (config.ratingKey === 'venueRating') {
      // Copy venue rating and feedback (use only 5-category column)
      const venueRating = (previousVenueReview as any).venue_rating;
      if (venueRating) {
        const ratingValue = typeof venueRating === 'number' ? venueRating : parseFloat(String(venueRating));
        if (!isNaN(ratingValue) && ratingValue > 0) {
          updates.venueRating = ratingValue;
        }
      }
      if ((previousVenueReview as any).venue_feedback) {
        updates.venueFeedback = (previousVenueReview as any).venue_feedback;
      }
    } else if (config.ratingKey === 'locationRating') {
      // Copy location rating and feedback (use only 5-category column)
      const locationRating = (previousVenueReview as any).location_rating;
      if (locationRating) {
        const ratingValue = typeof locationRating === 'number' ? locationRating : parseFloat(String(locationRating));
        if (!isNaN(ratingValue) && ratingValue > 0) {
          updates.locationRating = ratingValue;
        }
      }
      if ((previousVenueReview as any).location_feedback) {
        updates.locationFeedback = (previousVenueReview as any).location_feedback;
      }
    }

    onUpdateFormData(updates);
  };

  const ratingLabel = useMemo(() => {
    if (!displayRating) return 'Not rated yet';
    return `${displayRating.toFixed(1)} / 5.0`;
  }, [displayRating]);

  const selectRating = (value: number) => {
    onUpdateFormData({ [config.ratingKey]: value } as Partial<ReviewFormData>);
  };

  // Chips replace the notes box: the story step is the one place to write.
  const toggleSuggestion = (suggestion: CategoryConfig['suggestions'][number]) => {
    const text = suggestion.description || suggestion.label;
    const cur = (currentFeedback || '').trim();
    const next = cur.includes(text) ? cur.replace(text, '').replace(/\s{2,}/g, ' ').trim() : cur ? `${cur} ${text}` : text;
    onUpdateFormData({ [config.feedbackKey]: next } as Partial<ReviewFormData>);
  };

  const isSelected = (suggestion: CategoryConfig['suggestions'][number]) =>
    !!currentFeedback && currentFeedback.includes(suggestion.description || suggestion.label);

  // Typed notes (older reviews, or copied from a past venue review) stay visible and editable.
  const hasTypedNotes = config.suggestions
    .reduce((rest, s) => rest.replace(s.description || s.label, ''), currentFeedback || '')
    .trim().length > 0;

  return (
    <div className="space-y-6 w-full max-w-full overflow-x-hidden">
      <header>
        <h2 className="text-xl sm:text-2xl font-semibold break-words" style={{ color: 'var(--neutral-900)' }}>{config.subtitle}</h2>
      </header>

      <section className="space-y-2 w-full max-w-full overflow-x-hidden">
        <div className="flex flex-col items-start gap-2">
          <div className="flex items-center justify-start gap-2 sm:gap-4 flex-wrap">
            <div
              className="flex items-center flex-shrink-0"
              onMouseLeave={() => setHoverValue(null)}
            >
              {Array.from({ length: 5 }, (_, index) => {
                const starIndex = index + 1;
                const fullValue = starIndex;
                const halfValue = starIndex - 0.5;
                const isFull = displayRating >= fullValue;
                const isHalf = !isFull && displayRating === halfValue;

                return (
                  <div key={index} className="relative w-8 h-8 sm:w-10 sm:h-10 cursor-pointer flex-shrink-0">
                    <Star className="w-8 h-8 sm:w-10 sm:h-10" style={{ color: 'var(--neutral-200)' }} />
                    {(isFull || isHalf) && (
                      <div className={cn('absolute left-0 top-0 h-full overflow-hidden pointer-events-none', isFull ? 'w-full' : 'w-1/2')}>
                        <Star className="w-8 h-8 sm:w-10 sm:h-10 text-pink-500 fill-current" />
                      </div>
                    )}
                    <button
                      type="button"
                      aria-label={`Set ${config.title} rating to ${(halfValue).toFixed(1)} stars`}
                      className="absolute left-0 top-0 h-full w-1/2"
                      onMouseEnter={() => setHoverValue(halfValue)}
                      onFocus={() => setHoverValue(halfValue)}
                      onBlur={() => setHoverValue(null)}
                      onClick={() => selectRating(halfValue)}
                    />
                    <button
                      type="button"
                      aria-label={`Set ${config.title} rating to ${fullValue.toFixed(1)} stars`}
                      className="absolute right-0 top-0 h-full w-1/2"
                      onMouseEnter={() => setHoverValue(fullValue)}
                      onFocus={() => setHoverValue(fullValue)}
                      onBlur={() => setHoverValue(null)}
                      onClick={() => selectRating(fullValue)}
                    />
                  </div>
                );
              })}
            </div>
            <span className="text-xl font-semibold break-words" style={{ color: 'var(--neutral-900)', fontVariantNumeric: 'tabular-nums' }}>{ratingLabel}</span>
          </div>
          {config.helperText && (
            <p className="text-xs break-words" style={{ color: 'var(--neutral-600)' }}>{config.helperText}</p>
          )}
          {errors[config.ratingKey] && (
            <p className="text-xs sm:text-sm text-red-600 break-words">{errors[config.ratingKey]}</p>
          )}
        </div>
      </section>

      {canCopyFromPrevious && (
        <button
          type="button"
          onClick={handleCopyFromPrevious}
          className="text-sm font-semibold"
          style={{ color: 'var(--brand-pink-500)', background: 'none', border: 'none', padding: 0 }}
        >
          Copy from your last review here
        </button>
      )}

      <section className="space-y-3 w-full max-w-full overflow-x-hidden">
        <p className="text-sm" style={{ color: 'var(--neutral-600)' }}>What stood out? (optional)</p>
        <div className="flex flex-wrap gap-2">
          {config.suggestions.map((suggestion) => {
            const on = isSelected(suggestion);
            return (
              <button
                key={suggestion.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleSuggestion(suggestion)}
                className="rounded-full px-3 py-1.5 text-sm font-medium transition-colors duration-150"
                style={{
                  border: `1px solid ${on ? 'var(--brand-pink-500)' : 'var(--neutral-200)'}`,
                  background: on ? 'var(--brand-pink-500)' : 'var(--neutral-0)',
                  color: on ? 'var(--on-accent)' : 'var(--neutral-900)',
                }}
              >
                {suggestion.label}
              </button>
            );
          })}
        </div>
        {hasTypedNotes && (
          <textarea
            aria-label={`${config.title} notes`}
            value={currentFeedback}
            onChange={(e) => onUpdateFormData({ [config.feedbackKey]: e.target.value } as Partial<ReviewFormData>)}
            // reviews_opener_check caps opener_feedback at 500 characters.
            maxLength={config.feedbackKey === 'openerFeedback' ? OPENER_FEEDBACK_MAX : undefined}
            rows={3}
            className="w-full rounded-lg px-3 py-2 text-sm resize-none"
            style={{ border: '1px solid var(--neutral-200)', background: 'var(--neutral-0)', color: 'var(--neutral-900)' }}
          />
        )}
      </section>

      {children && (
        <section className="space-y-4 w-full max-w-full overflow-x-hidden">
          {children}
        </section>
      )}
    </div>
  );
}

