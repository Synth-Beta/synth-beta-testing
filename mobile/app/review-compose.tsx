import React, { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { EventReviewFlow, type ReviewPrefill } from '../src/components/review/EventReviewFlow';
import { reportTourAction } from '../lib/tourProgress';

export default function ReviewComposeScreen() {
    const { eventId, prefillArtistId, prefillVenueId, prefillDate, reviewId: editReviewId } = useLocalSearchParams<{
        eventId?: string;
        reviewId?: string;
        prefillArtistId?: string;
        prefillVenueId?: string;
        prefillDate?: string;
    }>();
    const router = useRouter();

    const prefill = useMemo((): ReviewPrefill | null => {
        if (!prefillArtistId && !prefillVenueId && !prefillDate) return null;
        return {
            artistId: prefillArtistId,
            venueId: prefillVenueId,
            eventDate: prefillDate,
        };
    }, [prefillArtistId, prefillVenueId, prefillDate]);

    return (
        <EventReviewFlow
            initialEventId={editReviewId ? null : eventId ?? null}
            existingReviewId={editReviewId ?? null}
            prefill={prefill}
            onClose={() => router.back()}
            onSubmitted={(eid, reviewId) => {
                // App tutorial's review step: back to the tabs, where the tutorial moves on.
                if (editReviewId) {
                    router.replace(`/review/${reviewId ?? editReviewId}` as any);
                } else if (reportTourAction('review')) {
                    router.back();
                } else if (reviewId) {
                    router.replace(`/review/${reviewId}` as any);
                } else if (eid) {
                    router.replace(`/event/${eid}` as any);
                } else {
                    router.back();
                }
            }}
        />
    );
}
