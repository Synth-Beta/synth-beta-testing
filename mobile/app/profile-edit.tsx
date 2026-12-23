import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Text,
  Pressable,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Bell, ChevronLeft, Music } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SynthText } from '../src/components/SynthText';
import { SynthTokens } from '../src/tokens/SynthTokens';
import { supabase } from '../src/integrations/supabase/client';
import { launchChatImagePicker } from '../src/utils/launchChatImagePicker';
import { uploadProfileAvatarFromUri } from '../src/services/profileAvatarUpload';
import { validateOnboardingProfile } from '@synth/shared';
import { showToast } from '../src/components/Toast';

const PINK = SynthTokens.colors.brandPink500;

const MUSIC_GENRES = [
  'Rock', 'Pop', 'Hip Hop', 'Rap', 'Electronic', 'Jazz', 'Classical', 'Indie',
  'R&B', 'Soul', 'Country', 'Metal', 'Folk', 'Punk', 'Blues', 'Reggae',
  'EDM', 'House', 'Techno', 'Dubstep', 'Trance', 'Drum & Bass', 'Ambient',
  'Alternative', 'Grunge', 'Hard Rock', 'Progressive Rock', 'Psychedelic Rock',
  'Trap', 'Grime', 'Afrobeat', 'Disco', 'Funk', 'Dance',
  'Latin', 'Reggaeton', 'K-Pop', 'Gospel', 'Bluegrass', 'Ska', 'Emo',
  'Lo-Fi', 'Shoegaze', 'Post-Rock', 'Experimental', 'Other',
] as const;

const GENRE_SIGNAL_TYPE = 'genre_manual_preference';

export default function ProfileEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomPadding = SynthTokens.spacing.bottomNav + insets.bottom;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);

  // Profile fields
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [savedUsername, setSavedUsername] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [bio, setBio] = useState('');
  const [instagramHandle, setInstagramHandle] = useState('');
  const [gender, setGender] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Genre preferences
  const [selectedGenres, setSelectedGenres] = useState<Set<string>>(new Set());

  // Notification preferences
  const [similarUsersNotifications, setSimilarUsersNotifications] = useState(true);

  const normalizeGenre = (g: string) =>
    g.trim().toLowerCase().replace(/[\s\-_]+/g, ' ').trim();

  const load = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user ?? null;
      if (!user) return;
      setUserId(user.id);

      const [profileResult, signalsResult] = await Promise.all([
        supabase
          .from('users')
        .select('name, username, location_city, bio, instagram_handle, gender, similar_users_notifications, avatar_url')
          .eq('user_id', user.id)
          .single(),
        supabase
          .from('user_preference_signals')
          .select('genre, entity_name')
          .eq('user_id', user.id)
          .eq('signal_type', GENRE_SIGNAL_TYPE),
      ]);

      if (profileResult.data) {
        const d = profileResult.data as any;
        setName(d.name || '');
        setUsername(d.username || '');
        setSavedUsername(d.username || '');
        setLocationCity(d.location_city || '');
        setBio(d.bio || '');
        setInstagramHandle(d.instagram_handle || '');
        setGender(d.gender || '');
        setSimilarUsersNotifications(d.similar_users_notifications !== false);
        setAvatarUrl(d.avatar_url || null);
      }

      if (signalsResult.data) {
        const genres = new Set<string>();
        for (const row of signalsResult.data as any[]) {
          const g: string | null = row.genre ?? row.entity_name ?? null;
          if (g) {
            const norm = normalizeGenre(g);
            const match = MUSIC_GENRES.find(mg => normalizeGenre(mg) === norm);
            if (match) genres.add(match);
          }
        }
        setSelectedGenres(genres);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAvatarUpload = async (
    uri: string,
    meta?: { mimeType?: string | null; fileName?: string | null }
  ) => {
    if (!userId) return;
    setUploadingAvatar(true);
    try {
      const url = await uploadProfileAvatarFromUri(userId, uri, meta);
      if (!url) throw new Error('Failed to upload avatar');
      const { data, error } = await supabase
        .from('users')
        .update({ avatar_url: url, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .select('avatar_url')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Avatar upload did not save to your profile');
      setAvatarUrl(url);
    } catch (error) {
      console.warn('[profile-edit] avatar upload failed', error);
      showToast('Could not upload your profile photo. Please try again.', { title: 'Upload failed' });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!userId) return;
    setUploadingAvatar(true);
    try {
      const { error } = await supabase
        .from('users')
        .update({ avatar_url: null, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) throw error;
      setAvatarUrl(null);
    } catch (error) {
      console.warn('[profile-edit] remove avatar failed', error);
      showToast('Please try again.', { title: 'Could not remove photo' });
    } finally {
      setUploadingAvatar(false);
    }
  };

  const pickAvatarSource = async (source: 'camera' | 'library') => {
    const result = await launchChatImagePicker(source);
    if (!result || result.canceled) return;
    const asset = result.assets?.[0];
    if (!asset?.uri) return;
    await handleAvatarUpload(asset.uri, {
      mimeType: asset.mimeType,
      fileName: asset.fileName,
    });
  };

  const promptAvatarAction = () => {
    const buttons: { text: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' }[] = [
      { text: 'Take photo', onPress: () => void pickAvatarSource('camera') },
      { text: 'Choose from library', onPress: () => void pickAvatarSource('library') },
    ];
    if (avatarUrl) {
      buttons.push({ text: 'Remove photo', style: 'destructive', onPress: () => void handleRemoveAvatar() });
    }
    buttons.push({ text: 'Cancel', style: 'cancel' });
    Alert.alert('Profile photo', 'Add or update your profile picture.', buttons);
  };

  const toggleGenre = (genre: string) => {
    setSelectedGenres(prev => {
      const next = new Set(prev);
      if (next.has(genre)) next.delete(genre); else next.add(genre);
      return next;
    });
  };

  const onSave = async () => {
    if (!userId) return;
    // Username is the unique handle (tags, search); never let an edit blank it.
    if (!username.trim()) {
      showToast('Pick a username so friends can find and tag you.', { title: 'Username required' });
      return;
    }
    // Only a new pick is checked, so an older account's handle never blocks other edits.
    const usernameError =
      username.trim() !== savedUsername && validateOnboardingProfile({ username }).errors.username;
    if (usernameError) {
      showToast(usernameError, { title: 'Check your username' });
      return;
    }
    setSaving(true);
    try {
      // Save profile
      const { error: profileError } = await supabase
        .from('users')
        .update({
          name: name.trim() || null,
          username: username.trim(),
          location_city: locationCity.trim() || null,
          avatar_url: avatarUrl?.trim() || null,
          bio: bio.trim() || null,
          instagram_handle: instagramHandle.trim() || null,
          gender: gender.trim() || null,
          similar_users_notifications: similarUsersNotifications,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId);
      if (profileError) throw profileError;

      // Save genre preferences: replace old manual signals. Keep the old rows so a failed
      // insert can put them back instead of leaving the user with no genres.
      const { data: oldSignals, error: readError } = await supabase
        .from('user_preference_signals')
        .select('*')
        .eq('user_id', userId)
        .eq('signal_type', GENRE_SIGNAL_TYPE);
      if (readError) throw readError;

      const { error: deleteError } = await supabase
        .from('user_preference_signals')
        .delete()
        .eq('user_id', userId)
        .eq('signal_type', GENRE_SIGNAL_TYPE);
      if (deleteError) throw deleteError;

      if (selectedGenres.size > 0) {
        const now = new Date().toISOString();
        const rows = Array.from(selectedGenres).map(genre => ({
          user_id: userId,
          signal_type: GENRE_SIGNAL_TYPE,
          entity_type: 'genre',
          entity_id: null,
          entity_name: genre,
          genre: genre.toLowerCase().replace(/\s+/g, '-'),
          signal_weight: 1.0,
          context: { source: 'manual_settings' },
          occurred_at: now,
        }));
        const { error: insertError } = await supabase.from('user_preference_signals').insert(rows);
        if (insertError) {
          if (oldSignals?.length) await supabase.from('user_preference_signals').insert(oldSignals);
          throw insertError;
        }
      }

      showToast('Profile updated.', { title: 'Saved' });
      router.back();
    } catch (e: any) {
      showToast(e?.code === '23505' ? 'That username is taken. Try another.' : e?.message || 'Could not save profile', { title: 'Error' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.back}>
            <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
          </TouchableOpacity>
          <SynthText variant="h2">Edit profile</SynthText>
          <View style={styles.back} />
        </View>
        <View style={styles.centered}><ActivityIndicator color={PINK} size="large" /></View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.back} accessibilityLabel="Back">
          <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
        </TouchableOpacity>
        <SynthText variant="h2">Edit profile</SynthText>
        <View style={styles.back} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: bottomPadding }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Profile photo ─────────────────────────────────────── */}
        <View style={styles.card}>
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle}>Profile photo</Text>
          </View>
          <SynthText variant="meta" color="secondary" style={styles.avatarHint}>
            Tap to add or change your avatar (max 8MB, JPG/PNG/WEBP/HEIC).
          </SynthText>
          <Pressable
            style={[
              styles.avatarActionRow,
              uploadingAvatar && styles.avatarActionDisabled,
            ]}
            onPress={promptAvatarAction}
            disabled={uploadingAvatar}
          >
            <View style={styles.avatarFrame}>
              {avatarUrl ? (
                <Image source={{ uri: avatarUrl }} style={styles.avatarImg} contentFit="cover" />
              ) : (
                <View style={styles.avatarFallback}>
                  <Text style={styles.avatarInitial}>
                    {((name || username || 'S').trim().charAt(0) || 'S').toUpperCase()}
                  </Text>
                </View>
              )}
              {uploadingAvatar && (
                <View style={styles.avatarOverlay}>
                  <ActivityIndicator size="small" color={SynthTokens.colors.onAccent} />
                </View>
              )}
            </View>
            <View style={styles.avatarDetails}>
              <SynthText variant="body" style={styles.avatarTitle}>
                {avatarUrl ? 'Change photo' : 'Add profile photo'}
              </SynthText>
              <SynthText variant="meta" color="secondary">
                {uploadingAvatar ? 'Uploading…' : 'Tap to choose a new photo'}
              </SynthText>
            </View>
          </Pressable>
        </View>

        {/* ── Profile fields ──────────────────────────────────────── */}
        <View style={styles.card}>
          <FieldLabel>Display name</FieldLabel>
          <TextInput value={name} onChangeText={setName} style={styles.input} placeholder="Your name" placeholderTextColor={SynthTokens.colors.neutral400} />
          <FieldLabel>Username</FieldLabel>
          <TextInput value={username} onChangeText={(t) => setUsername(t.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 30))} style={styles.input} placeholder="username" placeholderTextColor={SynthTokens.colors.neutral400} autoCapitalize="none" />
          <FieldLabel>Instagram</FieldLabel>
          <TextInput value={instagramHandle} onChangeText={setInstagramHandle} style={styles.input} placeholder="@handle" placeholderTextColor={SynthTokens.colors.neutral400} autoCapitalize="none" />
          <FieldLabel>Gender (optional)</FieldLabel>
          <TextInput value={gender} onChangeText={setGender} style={styles.input} placeholder="How you identify" placeholderTextColor={SynthTokens.colors.neutral400} />
          <FieldLabel>City</FieldLabel>
          <TextInput value={locationCity} onChangeText={setLocationCity} style={styles.input} placeholder="Los Angeles, CA" placeholderTextColor={SynthTokens.colors.neutral400} />
          <FieldLabel>Bio</FieldLabel>
          <TextInput
            value={bio}
            onChangeText={setBio}
            style={[styles.input, styles.bio]}
            multiline
            placeholder="Tell people about your music taste"
            placeholderTextColor={SynthTokens.colors.neutral400}
          />
        </View>

        {/* ── Music taste ─────────────────────────────────────────── */}
        <View style={styles.card}>
          <View style={styles.sectionHead}>
            <Music size={18} color={PINK} />
            <Text style={styles.sectionTitle}>Music taste</Text>
          </View>
          <SynthText variant="meta" color="secondary" style={styles.sectionSub}>
            Select genres you love — helps personalize your event feed.
          </SynthText>
          <View style={styles.genreGrid}>
            {MUSIC_GENRES.map(genre => {
              const selected = selectedGenres.has(genre);
              return (
                <Pressable
                  key={genre}
                  onPress={() => toggleGenre(genre)}
                  style={[styles.genreChip, selected && styles.genreChipSelected]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                >
                  <Text style={[styles.genreChipTxt, selected && styles.genreChipTxtSelected]}>
                    {genre}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {selectedGenres.size > 0 ? (
            <SynthText variant="meta" color="secondary" style={styles.selectedCount}>
              {selectedGenres.size} genre{selectedGenres.size !== 1 ? 's' : ''} selected
            </SynthText>
          ) : null}
        </View>

        {/* ── Notifications ───────────────────────────────────────── */}
        <View style={styles.card}>
          <View style={styles.sectionHead}>
            <Bell size={18} color={PINK} />
            <Text style={styles.sectionTitle}>Notifications</Text>
          </View>
          <View style={styles.notifRow}>
            <View style={styles.notifText}>
              <Text style={styles.notifLabel}>Similar users notifications</Text>
              <SynthText variant="meta" color="secondary" style={styles.notifDesc}>
                Get notified when similar users (age, gender, interests) show interest in events
              </SynthText>
            </View>
            <Switch
              value={similarUsersNotifications}
              onValueChange={setSimilarUsersNotifications}
              trackColor={{ false: SynthTokens.colors.neutral200, true: 'rgba(204,36,134,0.25)' }}
              thumbColor={similarUsersNotifications ? PINK : SynthTokens.colors.onAccent}
              ios_backgroundColor={SynthTokens.colors.neutral200}
            />
          </View>
        </View>

        <TouchableOpacity
          onPress={() => void onSave()}
          style={[styles.saveButton, (saving || loading) && styles.saveButtonDisabled]}
          disabled={saving || loading}
        >
          {saving
            ? <ActivityIndicator color={SynthTokens.colors.onAccent} />
            : <Text style={styles.saveButtonText}>Save changes</Text>}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <SynthText variant="meta" color="secondary" style={{ marginBottom: -2 }}>{children}</SynthText>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SynthTokens.spacing.sm,
    paddingVertical: SynthTokens.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { padding: SynthTokens.spacing.lg, gap: SynthTokens.spacing.lg },
  card: {
    backgroundColor: SynthTokens.colors.neutral0,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
    borderRadius: SynthTokens.radius.large,
    padding: SynthTokens.spacing.md,
    gap: 8,
  },
  avatarActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatarActionDisabled: {
    opacity: 0.6,
  },
  avatarFrame: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral100,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarInitial: {
    fontSize: 32,
    fontWeight: '700',
    color: SynthTokens.colors.neutral600,
  },
  avatarDetails: {
    flex: 1,
    minHeight: 88,
    justifyContent: 'center',
  },
  avatarTitle: {
    fontWeight: '700',
    marginBottom: 4,
  },
  avatarHint: {
    marginBottom: 8,
  },
  avatarOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  input: {
    backgroundColor: SynthTokens.colors.neutral0,
    borderWidth: 1,
    borderColor: SynthTokens.colors.neutral200,
    borderRadius: SynthTokens.radius.medium,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: SynthTokens.colors.neutral900,
    marginBottom: 8,
  },
  bio: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: SynthTokens.colors.neutral900,
  },
  sectionSub: {
    marginBottom: 8,
    lineHeight: 18,
  },
  genreGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  genreChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: SynthTokens.colors.neutral200,
    backgroundColor: SynthTokens.colors.neutral0,
  },
  genreChipSelected: {
    borderColor: PINK,
    backgroundColor: 'rgba(204,36,134,0.08)',
  },
  genreChipTxt: {
    fontSize: 13,
    fontWeight: '600',
    color: SynthTokens.colors.neutral600 ?? SynthTokens.colors.neutral600,
  },
  genreChipTxtSelected: {
    color: PINK,
  },
  selectedCount: {
    marginTop: 4,
    textAlign: 'right',
    fontWeight: '600',
  },
  notifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  notifText: { flex: 1, minWidth: 0 },
  notifLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: SynthTokens.colors.neutral900,
    marginBottom: 2,
  },
  notifDesc: { lineHeight: 18 },
  saveButton: {
    backgroundColor: PINK,
    minHeight: 48,
    borderRadius: SynthTokens.radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: { opacity: 0.6 },
  saveButtonText: {
    color: SynthTokens.colors.onAccent,
    fontWeight: '700',
    fontSize: 16,
  },
});
