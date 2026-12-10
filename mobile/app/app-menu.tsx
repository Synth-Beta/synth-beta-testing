import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  ScrollView,
  Image,
  Text,
  Alert,
  Switch,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  X,
  Users,
  Bell,
  Music2,
  Settings,
  Shield,
  Sparkles,
  Check,
  CalendarDays,
  LogOut,
  Moon,
  Sun,
} from 'lucide-react-native';
import Animated, { Keyframe, useReducedMotion } from 'react-native-reanimated';
import { isSecretAdminMenuAllowed } from '@synth/shared';
import { unregisterExpoPushToken } from '../lib/pushTokenSync';
import { supabase } from '../src/integrations/supabase/client';
import { SynthTokens } from '../src/tokens/SynthTokens';
import { useDarkMode } from '../src/theme/themePreference';
import { canShowRewindMenu } from '../src/features/synth-rewind/rewindAccess';

export default function AppMenuScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [accountType, setAccountType] = useState<string | null>(null);
  // TOP SECRET: Lauren-only Admin tab. Default false — never flash for others.
  const [showSecretAdmin, setShowSecretAdmin] = useState(false);
  const [showRewind, setShowRewind] = useState(false);
  const [friendReqUnread, setFriendReqUnread] = useState(0);
  const [notifUnread, setNotifUnread] = useState(0);

  const loadMenuCounts = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    if (!user) return;

    const { data: row } = await supabase
      .from('users')
      .select('name, username, avatar_url, account_type')
      .eq('user_id', user.id)
      .maybeSingle();

    setName(row?.name || 'User');
    setUsername(row?.username ? `@${row.username}` : user.email?.split('@')[0] || '');
    setAvatarUrl(row?.avatar_url ?? null);
    setAccountType((row as { account_type?: string } | null)?.account_type ?? null);
    setShowSecretAdmin(
      isSecretAdminMenuAllowed({
        email: user.email,
        username: (row as { username?: string } | null)?.username,
        accountType: (row as { account_type?: string } | null)?.account_type,
      }),
    );
    setShowRewind(await canShowRewindMenu(supabase, user.id));

    // Count actual pending requests, not notifications: the database writes two
    // notifications per request, which showed "2" for one request.
    const { count: frCount } = await supabase
      .from('user_relationships')
      .select('id', { count: 'exact', head: true })
      .eq('related_user_id', user.id)
      .eq('relationship_type', 'friend')
      .eq('status', 'pending');

    const { count: notifCount } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_read', false)
      .neq('type', 'friend_request');

    setFriendReqUnread(frCount ?? 0);
    setNotifUnread(notifCount ?? 0);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadMenuCounts();
    }, [loadMenuCounts])
  );

  const close = () => router.back();

  const isVerifiedAdmin = accountType === 'admin';

  // Same sign-out as Settings; the root auth listener routes to login.
  const [signingOut, setSigningOut] = useState(false);
  const onLogout = async () => {
    setSigningOut(true);
    try {
      await unregisterExpoPushToken().catch(() => {});
      // Offline, signOut returns an error and keeps the session; clear it on this device anyway.
      const { error } = await supabase.auth.signOut();
      if (error) await supabase.auth.signOut({ scope: 'local' });
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.topBar}>
        <View style={{ width: 40 }} />
        <Pressable onPress={close} style={styles.closeBtn} accessibilityLabel="Close menu">
          <X size={26} color={SynthTokens.colors.neutral900} />
        </Pressable>
      </View>

      <View style={styles.profileBlock}>
        {avatarUrl ? (
          <Image source={{ uri: avatarUrl }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarLetter}>{name.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={styles.profileText}>
          <Text style={styles.profileName}>{name}</Text>
          <Text style={styles.profileHandle}>{username}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <MenuRow
          icon={<Users size={22} color={SynthTokens.colors.neutral900} />}
          label="Friend requests"
          badge={friendReqUnread}
          onPress={() => {
            close();
            router.push('/friend-requests');
          }}
        />
        <MenuRow
          icon={<Bell size={22} color={SynthTokens.colors.neutral900} />}
          label="Notifications"
          badge={notifUnread}
          onPress={() => {
            close();
            router.push('/notifications');
          }}
        />
        <MenuRow
          icon={<CalendarDays size={22} color={SynthTokens.colors.neutral900} />}
          label="Calendar"
          onPress={() => {
            close();
            router.push('/calendar' as any); // typed routes regenerate on next expo start
          }}
        />
        <MenuRow
          icon={<Music2 size={22} color={SynthTokens.colors.neutral900} />}
          label="Streaming stats"
          onPress={() => {
            close();
            router.push('/stats');
          }}
        />
        {showRewind ? (
          <MenuRow
            icon={<Sparkles size={22} color={SynthTokens.colors.neutral900} />}
            label="Synth Rewind 2026"
            onPress={() => {
              close();
              router.push('/rewind' as any);
            }}
          />
        ) : null}
        {/*
          TOP SECRET — Admin tab for pesceelauren@gmail.com / @lauren ONLY.
          Do not show for other admins or users. See secretAdminAccess.ts.
        */}
        {showSecretAdmin ? (
          <MenuRow
            icon={<Shield size={22} color={SynthTokens.colors.neutral900} />}
            label="Admin"
            onPress={() => {
              close();
              router.push('/admin' as any);
            }}
          />
        ) : null}
        <MenuRow
          icon={<Settings size={22} color={SynthTokens.colors.neutral900} />}
          label="Settings"
          onPress={() => {
            close();
            router.push('/settings');
          }}
        />

        {/* Pick5 linking lives on Community and in Settings → Connected Apps (same as web). */}

        {isVerifiedAdmin ? (
          <View style={styles.verifiedCard}>
            <View style={styles.verifiedCheck}>
              <Check size={14} color="#FFFDFA" strokeWidth={3} />
            </View>
            <Sparkles size={16} color={SynthTokens.colors.brandPink500} />
            <Text style={styles.verifiedTitle}>Verified account</Text>
          </View>
        ) : null}

        <DarkModeRow />

        <Pressable
          style={[styles.logoutBtn, signingOut && { opacity: 0.6 }]}
          disabled={signingOut}
          accessibilityRole="button"
          onPress={() => {
            Alert.alert('Log out', 'Are you sure you want to log out?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Log out', style: 'destructive', onPress: () => void onLogout() },
            ]);
          }}
        >
          <LogOut size={20} color={SynthTokens.colors.onAccent} />
          <Text style={styles.logoutTxt}>{signingOut ? 'Logging out…' : 'Log out'}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

/** The whole row is the target; the switch slides with the native spring. */
// Sun and moon trade places with a quarter turn (matches web DarkModeToggle).
const GlyphIn = new Keyframe({
  0: { opacity: 0, transform: [{ rotate: '-90deg' }, { scale: 0.6 }] },
  100: { opacity: 1, transform: [{ rotate: '0deg' }, { scale: 1 }] },
}).duration(320);

function DarkModeRow() {
  const { isDark, setDark } = useDarkMode();
  const reduceMotion = useReducedMotion();
  // Only animate after a toggle, not when the menu opens with the icon at rest.
  const [toggled, setToggled] = useState(false);
  const toggle = (on: boolean) => {
    setToggled(true);
    setDark(on);
  };
  const Glyph = isDark ? Moon : Sun;
  return (
    <Pressable
      style={[styles.menuRow, styles.themeRow]}
      onPress={() => toggle(!isDark)}
      accessibilityRole="switch"
      accessibilityState={{ checked: isDark }}
      accessibilityLabel="Dark mode"
    >
      <View style={styles.menuIconWrap}>
        <Animated.View key={isDark ? 'moon' : 'sun'} entering={toggled && !reduceMotion ? GlyphIn : undefined}>
          <Glyph size={22} color={SynthTokens.colors.neutral900} />
        </Animated.View>
      </View>
      <Text style={[styles.menuLabel, styles.themeLabel]}>Dark mode</Text>
      <Switch
        value={isDark}
        onValueChange={toggle}
        trackColor={{ false: SynthTokens.colors.neutral200, true: SynthTokens.colors.brandPink500 }}
        ios_backgroundColor={SynthTokens.colors.neutral200}
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

function MenuRow({
  icon,
  label,
  badge,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.menuRow} onPress={onPress}>
      <View style={styles.menuIconWrap}>
        {icon}
        {badge != null && badge > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.menuLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: SynthTokens.spacing.md,
    paddingBottom: 8,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SynthTokens.spacing.lg,
    paddingBottom: SynthTokens.spacing.xl,
    gap: 14,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: SynthTokens.colors.neutral100,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 22,
    fontWeight: '700',
    color: SynthTokens.colors.brandPink500,
  },
  profileText: {
    flex: 1,
  },
  profileName: {
    fontSize: 18,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  profileHandle: {
    fontSize: 15,
    fontWeight: '500',
    color: SynthTokens.colors.neutral600,
    marginTop: 2,
  },
  scroll: {
    paddingHorizontal: SynthTokens.spacing.md,
    paddingBottom: 48,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SynthTokens.colors.neutral200,
  },
  themeRow: { marginTop: 12, paddingVertical: 10, borderBottomWidth: 0 },
  themeLabel: { flex: 1 },
  menuIconWrap: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    position: 'relative',
    overflow: 'visible',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: SynthTokens.colors.neutral0,
  },
  badgeText: {
    color: '#FFFDFA',
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 12,
    includeFontPadding: false,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  menuLabel: {
    fontSize: 17,
    fontWeight: '500',
    color: SynthTokens.colors.neutral900,
  },
  pickFiveCard: {
    marginTop: SynthTokens.spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  pickFiveIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: SynthTokens.colors.brandPink050,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickFiveTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  pickFiveBody: {
    fontSize: 13,
    fontWeight: '500',
    color: SynthTokens.colors.neutral600,
    marginTop: 2,
  },
  verifiedCard: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  logoutBtn: {
    marginTop: SynthTokens.spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: SynthTokens.colors.brandPink500,
    paddingVertical: 14,
    borderRadius: 14,
  },
  logoutTxt: { fontSize: 16, fontWeight: '700', color: SynthTokens.colors.onAccent },
  verifiedTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  verifiedCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#22C55E',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
