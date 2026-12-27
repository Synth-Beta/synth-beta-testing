import { showDate, showYmd } from '@synth/shared';
import React, { useCallback } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Heart } from 'lucide-react-native';
import { PressableScale } from '../../motion';
import { SynthTokens } from '../../tokens/SynthTokens';
import { EventService } from '../../services/eventService';
import { isEventPast } from '../../utils/eventStatusUtils';
import { useInterested } from '../../contexts/InterestedContext';

const PINK = SynthTokens.colors.brandPink500;

export interface EventRowProps {
  id: string;
  event_date: string;
  /** Main line: the venue on an artist page, the artist on a venue page. */
  title: string;
  /** Second line, e.g. "Brooklyn, NY". */
  subtitle?: string;
  artist_id?: string;
  venue_id?: string;
}

/**
 * One show as a tour-date line: date stub, room, city. Used on artist and venue
 * pages, where every full EventCard would repeat the same artist photo.
 */
export const EventRow: React.FC<EventRowProps> = ({ id, event_date, title, subtitle, artist_id, venue_id }) => {
  const router = useRouter();
  const { isInterested, toggle } = useInterested();
  const interested = isInterested(id);

  const d = showDate(event_date);
  const valid = !!d && Number.isFinite(d.getTime());
  const isPast = !!event_date && isEventPast(event_date);
  const year = valid && d!.getFullYear() !== new Date().getFullYear() ? String(d!.getFullYear()) : null;

  const open = useCallback(() => {
    void EventService.resolveEventQueryId(id).then((resolved) => {
      router.push(`/event/${resolved ?? id}` as any);
    });
  }, [id, router]);

  const writeReview = useCallback(() => {
    const params = new URLSearchParams();
    if (artist_id) params.set('prefillArtistId', artist_id);
    if (venue_id) params.set('prefillVenueId', venue_id);
    if (event_date) params.set('prefillDate', showYmd(event_date));
    router.push(`/review-compose?${params.toString()}` as any);
  }, [artist_id, venue_id, event_date, router]);

  return (
    <View style={styles.row}>
      <PressableScale onPress={open} haptic={false} style={styles.main} accessibilityRole="button">
        <View style={styles.stub} accessibilityLabel={valid ? d!.toDateString() : 'Date TBA'}>
          {valid ? (
            <>
              <Text style={styles.stubMonth}>{d!.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}</Text>
              <Text style={styles.stubDay}>{d!.getDate()}</Text>
            </>
          ) : (
            <Text style={styles.stubMonth}>TBA</Text>
          )}
        </View>
        <View style={styles.text}>
          <Text style={styles.title} numberOfLines={1}>{title || 'Venue TBA'}</Text>
          {subtitle || year || valid ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {[valid ? d!.toLocaleDateString('en-US', { weekday: 'short' }) : null, subtitle, year]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
        </View>
      </PressableScale>
      {isPast ? (
        <PressableScale onPress={writeReview} hitSlop={8} style={styles.action}>
          <Text style={styles.reviewTxt}>Review</Text>
        </PressableScale>
      ) : (
        <PressableScale
          haptic="light"
          onPress={() => void toggle(id)}
          hitSlop={8}
          style={styles.action}
          accessibilityLabel={interested ? 'Interested' : "I'm interested"}
          accessibilityState={{ selected: interested }}
        >
          <Heart size={22} color={interested ? PINK : SynthTokens.colors.neutral400} fill={interested ? PINK : 'transparent'} />
        </PressableScale>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 8,
  },
  stub: {
    width: 48,
    alignItems: 'center',
  },
  stubMonth: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: PINK,
  },
  stubDay: {
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '600',
    color: SynthTokens.colors.neutral900,
    fontVariant: ['tabular-nums'],
  },
  text: { flex: 1, minWidth: 0 },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: SynthTokens.colors.neutral900,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 14,
    color: SynthTokens.colors.neutral600,
  },
  action: {
    width: 64,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  reviewTxt: {
    fontSize: 15,
    fontWeight: '600',
    color: PINK,
  },
});
