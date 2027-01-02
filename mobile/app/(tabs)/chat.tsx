import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  StyleSheet,
  View,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  Alert,
  AppState,
  TouchableOpacity,
} from 'react-native';
import { Image } from 'expo-image';
import { SynthText } from '../../src/components/SynthText';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { ChatService, ChatThread } from '../../src/services/chatService';
import { supabase } from '../../src/integrations/supabase/client';
import { useRouter, useFocusEffect } from 'expo-router';
import { useTabNavigation } from '../../lib/useTabNavigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Menu, Trash2 } from 'lucide-react-native';
import { bottomSafeContentPadding } from '../../src/components/navigation/SynthTabBar';
import { GenreChatsSection } from '../../src/components/discover/GenreChatsSection';
import { genreCommunityMark } from '../../src/services/genreChatService';

const PINK = SynthTokens.colors.brandPink500;

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map(p => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export default function ChatListScreen() {
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const router = useRouter();
  const navigation = useTabNavigation();
  const listRef = useRef<FlatList<ChatThread>>(null);
  const insets = useSafeAreaInsets();

  // Only the newest load may write, so a slow older list can't replace a newer one.
  const loadSeq = useRef(0);

  const loadChats = useCallback(async () => {
    const seq = ++loadSeq.current;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    setUserId(user?.id ?? null);
    if (!user) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const data = await ChatService.getChats(user.id);
    if (seq !== loadSeq.current) return;
    setLoadFailed(!data);
    if (data) setChats(data);
    setLoading(false);
    setRefreshing(false);
  }, []);

  // Also runs on first open, so there is no separate mount load.
  useFocusEffect(
    useCallback(() => {
      void loadChats();
    }, [loadChats])
  );

  // New messages show up while the list is open, as on web.
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const reloadSoon = () => {
        if (timer) return; // one reload per burst
        timer = setTimeout(() => {
          timer = null;
          void loadChats();
        }, 500);
      };
      const channel = supabase
        .channel(`chat-list-${userId}-${Math.random().toString(36).slice(2, 8)}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, reloadSoon)
        .subscribe();
      // Live updates stop while the app is in the background.
      const appState = AppState.addEventListener('change', (next) => {
        if (next === 'active') reloadSoon();
      });
      return () => {
        if (timer) clearTimeout(timer);
        appState.remove();
        void supabase.removeChannel(channel);
      };
    }, [userId, loadChats])
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadChats();
  }, [loadChats]);

  // Messages tab tap: scroll to top and refresh.
  useEffect(() => {
    const unsub = navigation.addListener('tabPress', () => {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
      onRefresh();
    });
    return unsub;
  }, [navigation, onRefresh]);

  const confirmDelete = (item: ChatThread) => {
    Alert.alert('Remove chat', `Remove "${item.chat_name}" from your list?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const {
            data: { session: leaveSession },
          } = await supabase.auth.getSession();
          const user = leaveSession?.user ?? null;
          if (!user) return;
          const ok = await ChatService.leaveChat(item.id, user.id);
          if (ok) setChats(prev => prev.filter(c => c.id !== item.id));
          else Alert.alert('Could not remove chat', 'Please try again.');
        },
      },
    ]);
  };

  const renderItem = ({ item }: { item: ChatThread }) => {
    const preview =
      item.latest_message && item.latest_message !== 'No messages yet'
        ? item.latest_message
        : 'No messages yet';
    const genreMark = genreCommunityMark(item.entity_type, item.entity_id);

    return (
      <Pressable
        onPress={() =>
            router.push({
                pathname: '/chat/[id]',
                params: { id: item.id, title: item.chat_name },
            })
        }
        style={({ pressed }) => [styles.chatItem, pressed && styles.pressed]}
      >
        {item.image_url ? (
          <Image source={{ uri: item.image_url }} style={styles.avatarImg} contentFit="cover" />
        ) : genreMark ? (
          <View
            style={[
              styles.avatarImg,
              styles.genreAvatar,
              { backgroundColor: genreMark.background, borderColor: genreMark.outline },
            ]}
          >
            <Text style={styles.genreEmoji}>{genreMark.emoji}</Text>
          </View>
        ) : (
          <View style={[styles.avatarImg, styles.avatarPlaceholder]}>
            <Text style={styles.avatarInitials}>{initials(item.chat_name)}</Text>
          </View>
        )}
        <View style={styles.chatInfo}>
          <SynthText variant="meta" style={styles.name}>
            {item.chat_name}
          </SynthText>
          <SynthText
            variant="meta"
            color={item.unread_count > 0 ? 'primary' : 'secondary'}
            numberOfLines={1}
            style={[styles.preview, item.unread_count > 0 && styles.previewUnread]}
          >
            {preview}
          </SynthText>
        </View>
        {item.unread_count > 0 ? (
          <View
            style={styles.unreadDot}
            accessibilityLabel={`${item.unread_count} unread`}
          />
        ) : null}
        <Pressable
          onPress={e => {
            e.stopPropagation();
            confirmDelete(item);
          }}
          style={styles.trashBtn}
          hitSlop={8}
        >
          <Trash2 size={20} color={SynthTokens.colors.neutral400} />
        </Pressable>
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <SynthText variant="h1" style={styles.title}>
          Messages
        </SynthText>
        <Pressable
          style={styles.menuBtn}
          onPress={() => router.push('/app-menu')}
          accessibilityRole="button"
          accessibilityLabel="Open app menu"
        >
          <Menu size={24} color={SynthTokens.colors.neutral900} />
        </Pressable>
      </View>

      <TouchableOpacity
        style={styles.newChat}
        activeOpacity={0.9}
        onPress={() => router.push('/new-chat' as any)}
      >
        <SynthText variant="meta" style={styles.newChatText}>
          New Chat +
        </SynthText>
      </TouchableOpacity>

      <FlatList
        ref={listRef}
        data={chats}
        renderItem={renderItem}
        keyExtractor={item => item.id}
        // Genre communities sit above the chat list (moved from Discover, same as web Messages).
        ListHeaderComponent={userId ? <View style={styles.genres}><GenreChatsSection currentUserId={userId} /></View> : null}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: bottomSafeContentPadding(insets.bottom) },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={PINK} />
        }
        ListEmptyComponent={
          !loading ? (
            <View style={styles.empty}>
              <SynthText variant="body" color="secondary">
                {loadFailed ? 'Could not load your chats.' : 'No conversations yet.'}
              </SynthText>
              {loadFailed ? (
                <Pressable onPress={onRefresh} accessibilityRole="button" style={styles.retryBtn}>
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  retryBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  retryText: { color: PINK, fontWeight: '700', fontSize: 16 },
  container: {
    flex: 1,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SynthTokens.spacing.md,
    paddingVertical: SynthTokens.spacing.sm,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  menuBtn: {
    padding: 8,
  },
  newChat: {
    marginHorizontal: SynthTokens.spacing.md,
    marginBottom: SynthTokens.spacing.md,
    backgroundColor: PINK,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: PINK,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  newChatText: {
    color: '#FFFDFA',
    fontWeight: '700',
    fontSize: 17,
  },
  listContent: {},
  genres: {
    paddingHorizontal: SynthTokens.spacing.md,
    marginBottom: SynthTokens.spacing.md,
  },
  chatItem: {
    flexDirection: 'row',
    paddingHorizontal: SynthTokens.spacing.md,
    paddingVertical: 14,
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  pressed: {
    backgroundColor: SynthTokens.colors.neutral50,
  },
  avatarImg: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: SynthTokens.colors.neutral100,
  },
  avatarPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(204, 36, 134, 0.12)',
  },
  avatarInitials: {
    fontSize: 18,
    fontWeight: '700',
    color: PINK,
  },
  genreAvatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  genreEmoji: {
    fontSize: 26,
    lineHeight: 30,
  },
  chatInfo: {
    flex: 1,
    marginLeft: SynthTokens.spacing.md,
  },
  name: {
    fontWeight: '700',
    fontSize: 16,
    color: SynthTokens.colors.neutral900,
    marginBottom: 4,
  },
  preview: {
    fontSize: 14,
  },
  previewUnread: {
    fontWeight: '600',
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: SynthTokens.colors.brandPink500,
    marginLeft: 8,
  },
  trashBtn: {
    padding: 8,
  },
  empty: {
    padding: SynthTokens.spacing.xl,
    alignItems: 'center',
  },
});
