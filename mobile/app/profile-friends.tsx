import React, { useCallback, useState } from 'react';
import {
  View,
  StyleSheet,
  FlatList,
  Pressable,
  Text,
  Image,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SynthText } from '../src/components/SynthText';
import { LoadFailed } from '../src/components/LoadFailed';
import { SynthTokens } from '../src/tokens/SynthTokens';
import { supabase } from '../src/integrations/supabase/client';
import { getFriendsForProfile, type ProfileFriend } from '../src/services/friendsService';

const PINK = SynthTokens.colors.brandPink500;

export default function ProfileFriendsScreen() {
  // Someone else's list when opened from their profile, otherwise your own. A new list per
  // person, so one person's rows never show under another.
  const { userId } = useLocalSearchParams<{ userId?: string }>();
  return <List key={userId ?? 'me'} userId={userId} />;
}

function List({ userId }: { userId?: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [friends, setFriends] = useState<ProfileFriend[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    if (!user) {
      setFriends([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      setFriends(await getFriendsForProfile(userId || user.id));
      setFailed(false);
    } catch (e) {
      console.warn('[profileFriends]', e);
      setFailed(true);
    }
    setLoading(false);
    setRefreshing(false);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityLabel="Back">
          <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
        </Pressable>
        <SynthText variant="h2">Friends</SynthText>
        <View style={styles.back} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={PINK} />
        </View>
      ) : (
        <FlatList
          data={friends}
          ListHeaderComponent={
            failed && friends.length > 0 ? (
              <LoadFailed message="Could not refresh. This list may be out of date." onRetry={() => void load()} />
            ) : null
          }
          keyExtractor={(item) => item.user_id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} tintColor={PINK} />
          }
          ListEmptyComponent={
            failed ? (
              <LoadFailed message="Could not load your friends." onRetry={() => { setLoading(true); void load(); }} />
            ) : (
              <SynthText variant="body" color="secondary" style={styles.empty}>
                {userId
                  ? 'No friends yet.'
                  : 'No friends yet. Search for people you know, or use the suggestions on your profile.'}
              </SynthText>
            )
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() => router.push(`/user/${item.user_id}`)}
            >
              <Image
                source={
                  item.avatar_url
                    ? { uri: item.avatar_url }
                    : require('../assets/placeholder-user.png')
                }
                style={styles.avatar}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                {item.username ? (
                  <SynthText variant="meta" color="secondary" numberOfLines={1}>
                    @{item.username}
                  </SynthText>
                ) : null}
              </View>
            </Pressable>
          )}
        />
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
    paddingHorizontal: SynthTokens.spacing.sm,
    paddingVertical: SynthTokens.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: SynthTokens.colors.neutral200,
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  list: { padding: SynthTokens.spacing.md, paddingBottom: 40 },
  empty: { paddingTop: 24, textAlign: 'center' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
  },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: SynthTokens.colors.neutral200 },
  name: { fontSize: 16, fontWeight: '600', color: SynthTokens.colors.neutral900, marginBottom: 2 },
});
