import React, { useCallback, useState } from 'react';
import { View, StyleSheet, ScrollView, Pressable, Text, ActivityIndicator } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { SynthText } from '../../src/components/SynthText';
import { showToast } from '../../src/components/Toast';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { supabase } from '../../src/integrations/supabase/client';

type BlockedUser = { block_id: string; blocked_user_id: string; blocked_user_name: string | null; blocked_user_avatar_url: string | null };

export default function BlockedUsersScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void supabase.rpc('get_blocked_users').then(({ data, error }) => {
        setFailed(!!error);
        if (!error) setUsers((data ?? []) as BlockedUser[]);
      });
    }, [])
  );

  const unblock = async (id: string) => {
    setBusyId(id);
    const { error } = await supabase.rpc('unblock_user', { p_blocked_user_id: id });
    setBusyId(null);
    if (error) {
      showToast('Please try again.', { title: 'Could not unblock user' });
      return;
    }
    setUsers(prev => (prev ?? []).filter(u => u.blocked_user_id !== id));
    showToast('You can see each other again.', { title: 'User unblocked' });
  };

  const message = failed
    ? 'Could not load blocked users. Please try again.'
    : users && !users.length
      ? 'You have not blocked anyone.'
      : null;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} accessibilityLabel="Back">
          <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
        </Pressable>
        <Text style={styles.title}>Blocked users</Text>
        <View style={styles.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        {message ? (
          <SynthText variant="body" color="secondary">{message}</SynthText>
        ) : !users ? (
          <ActivityIndicator color={SynthTokens.colors.brandPink500} />
        ) : (
          users.map(u => (
            <View key={u.block_id} style={styles.row}>
              <ExpoImage
                source={u.blocked_user_avatar_url ? { uri: u.blocked_user_avatar_url } : require('../../assets/placeholder-user.png')}
                style={styles.avatar}
              />
              <SynthText variant="body" numberOfLines={1} style={{ flex: 1 }}>
                {u.blocked_user_name || 'Synth user'}
              </SynthText>
              <Pressable
                onPress={() => void unblock(u.blocked_user_id)}
                disabled={busyId === u.blocked_user_id}
                style={styles.unblockBtn}
                accessibilityRole="button"
                accessibilityLabel={`Unblock ${u.blocked_user_name || 'user'}`}
              >
                <Text style={styles.unblockTxt}>Unblock</Text>
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  iconBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '700', color: SynthTokens.colors.neutral900 },
  body: { padding: SynthTokens.spacing.md, gap: 8, paddingBottom: 48 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    backgroundColor: SynthTokens.colors.neutral0,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: SynthTokens.colors.neutral200 },
  unblockBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14 },
  unblockTxt: { color: SynthTokens.colors.brandPink500, fontWeight: '700', fontSize: 14 },
});
