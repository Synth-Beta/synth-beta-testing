import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ChevronRight, Users } from 'lucide-react-native';
import { filterGuests, groupGuests, guestCountsLabel, guestFriendsLabel, sortGuests, type EventGuest } from '@synth/shared';
import { SynthText } from '../SynthText';
import { SynthTokens } from '../../tokens/SynthTokens';
import { GuestAvatar } from './GuestRow';

interface EventGuestsRowProps {
    guests: EventGuest[] | null;
    failed: boolean;
    onOpen: () => void;
    onRetry: () => void;
}

/** Event page entry point to the guest list. Mirrors web `EventGuestsRow`. */
export function EventGuestsRow({ guests, failed, onOpen, onRetry }: EventGuestsRowProps) {
    const friends = sortGuests(filterGuests(guests ?? [], 'friends'));
    const title = guests ? guestCountsLabel(groupGuests(guests)) : failed ? "Couldn't load the guest list" : 'Loading guest list…';
    const subtitle = failed
        ? 'Tap to try again'
        : !guests
          ? ' '
        : guests.length === 0
          ? 'No one yet. Be the first!'
          : guestFriendsLabel(guests) ?? 'See who';

    return (
        <Pressable
            testID="event-guests-row"
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
            onPress={failed ? onRetry : onOpen}
            disabled={!guests && !failed}
            accessibilityRole="button"
            accessibilityLabel={`Guest list. ${title}. ${subtitle}`}
        >
            {friends.length > 0 ? (
                <View style={styles.faces}>
                    {friends.slice(0, 3).map((friend, i) => (
                        <View key={friend.user_id} style={[styles.face, i > 0 && styles.faceOverlap]}>
                            <GuestAvatar guest={friend} size={34} />
                        </View>
                    ))}
                </View>
            ) : (
                <Users size={24} color={SynthTokens.colors.neutral600} />
            )}
            <View style={styles.info}>
                <SynthText variant="body" color="primary" style={styles.title}>{title}</SynthText>
                <SynthText variant="meta" color="secondary" numberOfLines={1}>{subtitle}</SynthText>
            </View>
            <ChevronRight size={18} color={SynthTokens.colors.neutral600} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: SynthTokens.colors.neutral0,
        borderRadius: SynthTokens.radius.corner,
        padding: SynthTokens.spacing.md,
        marginBottom: SynthTokens.spacing.md,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
    },
    faces: { flexDirection: 'row' },
    face: { borderWidth: 2, borderColor: SynthTokens.colors.neutral0, borderRadius: 19 },
    faceOverlap: { marginLeft: -12 },
    info: { flex: 1, minWidth: 0 },
    title: { fontWeight: '600' },
});
