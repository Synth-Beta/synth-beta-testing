import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { guestDisplayName, type EventGuest } from '@synth/shared';
import { SynthText } from '../SynthText';
import { SynthTokens } from '../../tokens/SynthTokens';

export function GuestAvatar({ guest, size }: { guest: EventGuest; size: number }) {
    const shape = { width: size, height: size, borderRadius: size / 2 };
    return guest.avatar_url ? (
        <Image source={{ uri: guest.avatar_url }} style={shape} contentFit="cover" recyclingKey={guest.user_id} />
    ) : (
        <View style={[shape, styles.placeholder]}>
            <Text style={styles.initial}>{guestDisplayName(guest).charAt(0).toUpperCase()}</Text>
        </View>
    );
}

export function GuestRow({ guest }: { guest: EventGuest }) {
    const router = useRouter();
    const name = guestDisplayName(guest);
    const detail = [guest.username ? `@${guest.username}` : null, guest.isFriend ? 'Friend' : null].filter(Boolean).join(' · ');
    return (
        <Pressable
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
            onPress={() => router.push(`/user/${guest.user_id}` as any)}
            accessibilityRole="button"
            accessibilityLabel={`View profile: ${name}`}
        >
            <GuestAvatar guest={guest} size={44} />
            <View style={styles.info}>
                <Text style={styles.name} numberOfLines={1}>
                    {name}
                    {guest.isSelf ? ' (you)' : ''}
                </Text>
                {detail ? (
                    <SynthText variant="meta" color="secondary" numberOfLines={1}>
                        {detail}
                    </SynthText>
                ) : null}
            </View>
            <ChevronRight size={18} color={SynthTokens.colors.neutral600} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 10,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: SynthTokens.colors.neutral200,
    },
    placeholder: {
        backgroundColor: SynthTokens.colors.brandPink050,
        alignItems: 'center',
        justifyContent: 'center',
    },
    initial: { fontSize: 16, fontWeight: '700', color: SynthTokens.colors.neutral900 },
    info: { flex: 1, minWidth: 0 },
    name: { fontSize: 16, fontWeight: '600', color: SynthTokens.colors.neutral900 },
});
