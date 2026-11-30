import React from 'react';
import { useRouter } from 'expo-router';
import { EventReviewFlow } from '../../src/components/review/EventReviewFlow';
import { reportTourAction } from '../../lib/tourProgress';

export default function PostScreen() {
  const router = useRouter();

  return (
    <EventReviewFlow
      initialEventId={null}
      prefill={null}
      reserveTabBar
      onClose={() => router.replace('/(tabs)')}
      onSubmitted={(eid) => {
        // App tutorial's review step: back to Home, where the tutorial says thanks and moves on.
        if (reportTourAction('review')) {
          router.replace('/(tabs)');
          return;
        }
        // The ticket stub (EventReviewFlow) is the confirmation; go straight to the show.
        router.replace(eid ? `/event/${eid}` : '/(tabs)');
      }}
    />
  );
}
