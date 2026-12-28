import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { filterGuests, groupGuests, type GuestScope } from '@synth/shared';
import { SynthText } from '../../../src/components/SynthText';
import { SynthTokens } from '../../../src/tokens/SynthTokens';
import { GuestRow } from '../../../src/components/events/GuestRow';
import { useEventGuests } from '../../../src/hooks/useEventGuests';
import { supabase } from '../../../src/integrations/supabase/client';

/** Everyone going to or interested in an event. Mirrors web `EventGuestListModal`. */
export default function EventGuestsScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [viewerId, setViewerId] = useState<string | null>(null);
    const [scope, setScope] = useState<GuestScope>('everyone');
    const { guests, failed, reload } = useEventGuests(id, viewerId);

    useEffect(() => {
        void supabase.auth.getSession().then(({ data: { session } }) => setViewerId(session?.user?.id ?? null));
    }, []);

    const sections = useMemo(() => {
        const { going, interested } = groupGuests(guests ?? [], scope);
        if (going.length + interested.length === 0) return [];
        return [
            { title: 'Going', data: going },
            { title: 'Interested', data: interested },
        ];
    }, [guests, scope]);

    return (
        <View style={[styles.root, { paddingTop: insets.top }]}>
            <View style={styles.header}>
                <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
                    <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
                </Pressable>
                <SynthText variant="h2">Guest list</SynthText>
                <View style={styles.back} />
            </View>

            {failed ? (
                <View style={styles.centered}>
                    <SynthText variant="body">Couldn't load the guest list.</SynthText>
                    <Pressable onPress={() => void reload()} style={styles.retry} accessibilityRole="button">
                        <Text style={styles.retryText}>Try again</Text>
                    </Pressable>
                </View>
            ) : !guests ? (
                <View style={styles.centered}>
                    <ActivityIndicator color={SynthTokens.colors.neutral600} accessibilityLabel="Loading guest list" />
                </View>
            ) : (
                <>
                    <View style={styles.switch} accessibilityRole="tablist">
                        {(['friends', 'everyone'] as const).map((value) => {
                            const active = scope === value;
                            const label = value === 'friends' ? 'Friends' : 'Everyone';
                            return (
                                <Pressable
                                    key={value}
                                    onPress={() => setScope(value)}
                                    style={[styles.tab, active && styles.tabActive]}
                                    accessibilityRole="tab"
                                    aria-selected={active}
                                >
                                    <Text style={[styles.tabText, active && styles.tabTextActive]}>
                                        {`${label} (${filterGuests(guests, value).length})`}
                                    </Text>
                                </Pressable>
                            );
                        })}
                    </View>
                    <SectionList
                        sections={sections}
                        keyExtractor={(guest) => guest.user_id}
                        renderItem={({ item }) => <GuestRow guest={item} />}
                        renderSectionHeader={({ section }) => (
                            <SynthText variant="meta" color="secondary" style={styles.sectionHeader}>
                                {`${section.title} (${section.data.length})`}
                            </SynthText>
                        )}
                        renderSectionFooter={({ section }) =>
                            section.data.length === 0 ? <SynthText variant="meta" color="secondary">No one yet</SynthText> : null
                        }
                        ListEmptyComponent={
                            <SynthText variant="body" color="secondary" style={styles.empty}>
                                {scope === 'friends'
                                    ? 'None of your friends are on the list yet.'
                                    : 'No one is on the list yet. Be the first!'}
                            </SynthText>
                        }
                        stickySectionHeadersEnabled={false}
                        contentContainerStyle={{ paddingHorizontal: SynthTokens.spacing.md, paddingBottom: insets.bottom + 32 }}
                    />
                </>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: SynthTokens.spacing.sm,
        borderBottomWidth: 1,
        borderBottomColor: SynthTokens.colors.neutral200,
    },
    back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
    retry: {
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 20,
        borderRadius: SynthTokens.radius.corner,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
    },
    retryText: { fontSize: 16, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    switch: { flexDirection: 'row', gap: 8, padding: SynthTokens.spacing.md },
    tab: {
        flex: 1,
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: SynthTokens.radius.corner,
        backgroundColor: SynthTokens.colors.neutral100,
    },
    tabActive: { backgroundColor: SynthTokens.colors.neutral900 },
    tabText: { fontSize: 15, fontWeight: '600', color: SynthTokens.colors.neutral600 },
    tabTextActive: { color: SynthTokens.colors.neutral0 },
    sectionHeader: { fontWeight: '600', paddingTop: 12, paddingBottom: 4 },
    empty: { textAlign: 'center', paddingTop: 32 },
});
