import { showDate } from '@synth/shared';
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { StyleSheet, View, FlatList, TextInput, Pressable, KeyboardAvoidingView, Platform, Text, ActivityIndicator, Alert, Keyboard, InteractionManager, DeviceEventEmitter, Modal, useColorScheme } from 'react-native';
import { CHAT_READ_EVENT } from '../../src/hooks/useUnreadMessageCount';
import { useLocalSearchParams, useRouter, useFocusEffect, Stack } from 'expo-router';
import { ChevronLeft, Send, Image as ImageIcon, Star, MapPin, Calendar, Music, FileText, MoreVertical, Heart } from 'lucide-react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { showToast } from '../../src/components/Toast';
import { SafeImage } from '../../src/components/SafeImage';
import { ChatImageSourceSheet } from '../../src/components/chat/ChatImageSourceSheet';
import {
    AiGuideMessageBubble,
    isAiSceneGuideMessage,
} from '../../src/components/chat/AiSceneGuideUi';
import { SynthText } from '../../src/components/SynthText';
import { launchChatImagePicker, type ChatImagePickerSource } from '../../src/utils/launchChatImagePicker';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { ChatService, Message } from '../../src/services/chatService';
import { reportAppIssue } from '../../src/services/clientIssueReporter';
import { leaveAfterBlock } from '../../src/components/leaveAfterBlock';
import { promptReportUser } from '../../src/components/promptReportUser';
import {
    MessageActionsSheet,
    MessageReactions,
    ReplyQuote,
    TypingIndicator,
} from '../../src/components/chat/ChatMessageExtras';
import { useChatPresence } from '../../src/hooks/useChatPresence';
import { useChatReactions } from '../../src/hooks/useChatReactions';
import { quotePreview, isChatMuted, setChatMuted, restoreUnsentDraft, peerLeftNotice, getOrCreateDirectChat, type QuotedMessage } from '@synth/shared';
import { EventService, type EventDetail } from '../../src/services/eventService';
import { chatOnScreen } from '../../lib/openChats';
import { supabase } from '../../src/integrations/supabase/client';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { resolveChatImageDisplayUrl } from '../../src/utils/chatImageStorage';
import {
    ContentModerationService,
    type MessageFlagReason,
} from '../../src/services/contentModerationService';

const PINK = SynthTokens.colors.brandPink500;
const MUTED_ICON = SynthTokens.colors.neutral400;
const CHAT_IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const COPY_FEEDBACK_MS = 140;

/** Unsent text by user and chat, so going back to the list does not lose it. Memory only. */
const drafts = new Map<string, string>();

type ReviewCardInfo = {
    headline: string;
    subtitle: string;
    rating: number | null;
    artist_name: string | null;
    venue_name: string | null;
    venue_city: string | null;
    event_date: string | null;
};

type ChatParticipant = {
    user_id: string;
    name: string;
    username: string | null;
};

type HeaderMenuAction = {
    key: string;
    label: string;
    destructive?: boolean;
    onPress: () => void | Promise<void>;
};

type MessageAction = {
    key: string;
    label: string;
    destructive?: boolean;
    onPress: () => void | Promise<void>;
};

function formatEventWhen(iso: string | undefined): string {
    if (!iso) return '';
    const d = showDate(iso);
    if (!d) return '';
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function isPlaceholderContent(s: string): boolean {
    const t = s.trim();
    return t === 'Message' || t === '[Unable to decrypt message]' || t === '[Encrypted message]';
}

/** Security: Private chat-images bucket — resolve signed URL at render time. */
function ChatImageBubble({ imageUrl, storagePath }: { imageUrl?: string | null; storagePath?: string | null }) {
    const [uri, setUri] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setFailed(false);
        resolveChatImageDisplayUrl(imageUrl, storagePath)
            .catch(() => null)
            .then((resolved) => {
                if (cancelled) return;
                setUri(resolved);
                setFailed(!resolved);
            });
        return () => {
            cancelled = true;
        };
    }, [imageUrl, storagePath]);

    if (failed) {
        return (
            <View style={styles.photoFailed}>
                <SynthText variant="meta" color="secondary">Photo could not be loaded</SynthText>
            </View>
        );
    }
    if (!uri) return null;

    return (
        <SafeImage
            uri={uri}
            style={styles.chatImage}
            contentFit="cover"
            recyclingKey={uri}
            cachePolicy="memory-disk"
        />
    );
}

/** Match web UnifiedChatView: column first, then metadata (web shares often use metadata.event_id only). */
function resolveEventId(m: Message): string | null {
    const meta = (m.metadata ?? {}) as Record<string, unknown>;
    const fromCol =
        m.shared_event_id != null && String(m.shared_event_id).trim() !== ''
            ? String(m.shared_event_id).trim()
            : null;
    const fromMeta = meta.event_id != null ? String(meta.event_id).trim() : null;
    const id = fromCol ?? (fromMeta || null);
    return id || null;
}

function resolveReviewId(m: Message): string | null {
    const meta = (m.metadata ?? {}) as Record<string, unknown>;
    const fromCol =
        m.shared_review_id != null && String(m.shared_review_id).trim() !== ''
            ? String(m.shared_review_id).trim()
            : null;
    const fromMeta = meta.review_id != null ? String(meta.review_id).trim() : null;
    const id = fromCol ?? (fromMeta || null);
    return id || null;
}

function getHeartUserIds(metadata: unknown): string[] {
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [];
    const raw = (metadata as Record<string, unknown>).heart_user_ids;
    if (!Array.isArray(raw)) return [];
    return raw.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

function setHeartUserIds(metadata: unknown, nextUserIds: string[]): Record<string, unknown> {
    const base =
        metadata && typeof metadata === 'object' && !Array.isArray(metadata)
            ? { ...(metadata as Record<string, unknown>) }
            : {};
    base.heart_user_ids = nextUserIds;
    return base;
}

export default function ChatThreadScreen() {
    const { id, title: titleParam } = useLocalSearchParams<{ id: string; title?: string }>();
    const [messages, setMessages] = useState<Message[]>([]);
    const [chatTitle, setChatTitle] = useState(() => (typeof titleParam === 'string' ? titleParam.trim() : '') || '');
    const [inputText, setInputText] = useState('');
    const [userId, setUserId] = useState<string | null>(null);
    const [eventById, setEventById] = useState<Record<string, EventDetail | null>>({});
    const [reviewById, setReviewById] = useState<Record<string, ReviewCardInfo>>({});
    const [uploadingImage, setUploadingImage] = useState(false);
    const [imageSourceSheetVisible, setImageSourceSheetVisible] = useState(false);
    const [isGroupChat, setIsGroupChat] = useState(false);
    /** Null until the chat itself has loaded. */
    const [chatKind, setChatKind] = useState<'direct' | 'group' | null>(null);
    const [entityType, setEntityType] = useState<string | null>(null);
    const [entityId, setEntityId] = useState<string | null>(null);
    const [chatParticipants, setChatParticipants] = useState<ChatParticipant[]>([]);
    const [menuVisible, setMenuVisible] = useState(false);
    const [messageMenuVisible, setMessageMenuVisible] = useState(false);
    const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
    const [selectedMessageActionKey, setSelectedMessageActionKey] = useState<string | null>(null);
    const [copyFeedbackActive, setCopyFeedbackActive] = useState(false);
    const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [unavailable, setUnavailable] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const isDark = useColorScheme() === 'dark';
    const flatListRef = useRef<FlatList>(null);
    const stickToBottomRef = useRef(true);
    const sharedEventsRef = useRef<Record<string, EventDetail | null>>({});
    const sharedReviewsRef = useRef<Record<string, ReviewCardInfo>>({});

    /** Message the composer is replying to, and the one whose action sheet is open. */
    const [replyTo, setReplyTo] = useState<QuotedMessage | null>(null);
    const [actionsFor, setActionsFor] = useState<Message | null>(null);
    /** chat_participants.notifications_muted — enforced by notify_chat_message_v2. */
    const [muted, setMuted] = useState(false);
    const draftKeyRef = useRef<string | null>(null);
    /** Set when the other person has removed this direct chat: messages here reach nobody. */
    const [leftPeer, setLeftPeer] = useState<{ peerId: string | null; name: string | null } | null>(null);
    const [restarting, setRestarting] = useState(false);

    /** Inverted list: index 0 renders at the bottom — newest message first. */
    const listMessages = useMemo(() => [...messages].reverse(), [messages]);

    // Typing / presence rides Realtime broadcast — no table, works without any migration.
    const { typingUsers, setTyping } = useChatPresence(id, userId);

    // Reactions need migration 02; the hook returns an empty map until it is applied.
    const messageIds = useMemo(() => messages.map((m) => m.id), [messages]);
    const { reactions, toggleReaction } = useChatReactions(id, userId, messageIds);

    // Mute is per (user, chat) and lives in the database, so read it on open.
    useEffect(() => {
        if (!id || !userId) return;
        let cancelled = false;
        setMuted(false);
        void isChatMuted(supabase, id, userId).then(v => {
            if (!cancelled) setMuted(v);
        });
        return () => { cancelled = true; };
    }, [id, userId]);

    const handleToggleReaction = async (messageId: string, emoji: string) => {
        if (!(await toggleReaction(messageId, emoji))) {
            showToast('Please try again.', { title: 'Could not add your reaction' });
        }
    };

    // Put back what was typed here before. Never over something typed while this loaded.
    const draftKey = userId && id ? `${userId}:${id}` : null;
    useEffect(() => {
        if (!draftKey) return;
        const saved = drafts.get(draftKey) ?? '';
        const switchedChat = draftKeyRef.current !== null;
        setInputText(current => (switchedChat ? saved : current || saved));
    }, [draftKey]);
    useEffect(() => {
        if (!draftKey) return;
        if (draftKeyRef.current !== draftKey) {
            // First run for this chat: the effect above is still putting its draft back.
            draftKeyRef.current = draftKey;
            return;
        }
        if (inputText.trim()) drafts.set(draftKey, inputText);
        else drafts.delete(draftKey);
    }, [draftKey, inputText]);

    const toggleMuted = useCallback(async () => {
        if (!id || !userId) return;
        const next = !muted;
        // Optimistic, rolled back on failure — a mute that silently failed would
        // look identical to one that worked.
        setMuted(next);
        const { ok } = await setChatMuted(supabase, id, userId, next);
        if (!ok) {
            setMuted(!next);
            Alert.alert('Could not update notifications', 'Please try again.');
        }
    }, [id, userId, muted]);

    /** Starts a reply, quoting the message above the composer. */
    const startReplyTo = useCallback((message: Message) => {
        setReplyTo({
            id: message.id,
            sender_id: message.sender_id,
            sender_name: message.sender_name || 'User',
            preview: quotePreview({ content: message.content, message_type: message.message_type }),
            message_type: message.message_type,
        });
    }, []);

    const scrollToLatest = useCallback((animated = false) => {
        if (!flatListRef.current || listMessages.length === 0) return;
        flatListRef.current.scrollToOffset({ offset: 0, animated });
    }, [listMessages.length]);

    const loadSeqRef = useRef(0);
    const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const channelSuffixRef = useRef(Math.random().toString(36).slice(2, 8));
    const isFocusedRef = useRef(false);

    const loadMessages = useCallback(async () => {
        const {
            data: { session },
        } = await supabase.auth.getSession();
        const user = session?.user ?? null;
        if (!user) return;
        setUserId(user.id);

        // Only the newest request may write: overlapping refetches (every realtime event
        // triggers one) could otherwise land out of order and show an older list.
        const requestId = ++loadSeqRef.current;
        const data = await ChatService.getMessages(id, user.id);
        if (requestId !== loadSeqRef.current) return;
        setLoadFailed(!data);
        if (!data) return;
        setMessages(data);
    }, [id]);

    // The focus effect below does the first load.

    // Realtime events arrive in bursts (hearts, busy rooms); each used to trigger a full
    // refetch + decrypt of the thread. Coalesce a burst into a single trailing reload.
    const scheduleReload = useCallback(() => {
        if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
        reloadTimerRef.current = setTimeout(() => {
            reloadTimerRef.current = null;
            void loadMessages();
        }, 250);
    }, [loadMessages]);

    useEffect(() => () => {
        if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    }, []);

    useFocusEffect(
        useCallback(() => {
            isFocusedRef.current = true;
            void loadMessages();
            if (id) {
                supabase
                    .rpc('mark_chat_as_read', { p_chat_id: id })
                    .then(({ error }) => {
                        if (error) {
                            console.error('[chat] mark_chat_as_read failed:', id, error.message, error.details, error.hint, error.code);
                            void supabase.from('client_error_log').insert({
                                context: 'mark_chat_as_read',
                                error_message: error.message,
                                error_details: { chat_id: id, code: error.code, details: error.details, hint: error.hint },
                                platform: Platform.OS,
                            });
                            reportAppIssue({
                                message: error.message || 'mark_chat_as_read failed',
                                context: 'mark_chat_as_read',
                                details: { chat_id: id, code: error.code },
                            });
                        } else {
                            // Tell the tab bar's unread badge to recompute now, rather than
                            // waiting on a realtime round-trip that can silently miss events
                            // (e.g. switching tabs doesn't background the app, so the
                            // AppState foreground safety net never fires for this case).
                            DeviceEventEmitter.emit(CHAT_READ_EVENT);
                        }
                    });
            }
            const leaveScreen = id ? chatOnScreen(id) : undefined;
            return () => {
                isFocusedRef.current = false;
                leaveScreen?.();
            };
        }, [loadMessages, id])
    );

    useEffect(() => {
        if (!id) return;
        let cancelled = false;
        void supabase
            .from('chats')
            .select('is_group_chat, entity_type, entity_id')
            .eq('id', id)
            .maybeSingle()
            .then(({ data, error }) => {
                if (!cancelled) {
                    // No row and no error: the chat is hidden from us (block) or gone.
                    setUnavailable(!data && !error);
                    setIsGroupChat(!!data?.is_group_chat);
                    setChatKind(data ? (data.is_group_chat ? 'group' : 'direct') : null);
                    setEntityType(data?.entity_type ?? null);
                    setEntityId(data?.entity_id ?? null);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [id]);

    useEffect(() => {
        const fromRoute = typeof titleParam === 'string' ? titleParam.trim() : '';
        if (fromRoute) {
            setChatTitle(fromRoute);
            return;
        }
        if (!userId || !id) return;
        let cancelled = false;
        void ChatService.getChatDisplayName(id, userId).then(name => {
            if (!cancelled && name) setChatTitle(name);
        });
        return () => {
            cancelled = true;
        };
    }, [id, userId, titleParam]);

    useEffect(() => {
        if (!id || !userId) return;
        let cancelled = false;

        void (async () => {
            const { data: participants, error: participantsError } = await supabase
                .from('chat_participants')
                .select('user_id')
                .eq('chat_id', id)
                // Only the DM's other person is read from this list; a big genre room
                // doesn't need all its members loaded just to open a thread.
                .limit(50);

            if (participantsError || cancelled) return;

            const participantIds = (participants || []).map((p: { user_id: string }) => p.user_id).filter(Boolean);
            if (participantIds.length === 0) {
                setChatParticipants([]);
                return;
            }

            const { data: userRows } = await supabase
                .from('users')
                .select('user_id, name, username')
                .in('user_id', participantIds);

            if (cancelled) return;

            const byId = new Map((userRows || []).map((u: any) => [u.user_id, u]));
            const normalized = participantIds.map((pid) => {
                const row = byId.get(pid);
                const displayName =
                    (typeof row?.name === 'string' && row.name.trim()) ||
                    (typeof row?.username === 'string' && row.username.trim()
                        ? `@${row.username.trim()}`
                        : 'User');

                return {
                    user_id: pid,
                    name: displayName,
                    username: typeof row?.username === 'string' ? row.username : null,
                };
            });
            setChatParticipants(normalized);
        })();

        return () => {
            cancelled = true;
        };
    }, [id, userId]);

    // A direct chat with nobody else in it: find out who left.
    const aloneInDirectChat =
        chatKind === 'direct' && chatParticipants.length > 0 && chatParticipants.every(p => p.user_id === userId);
    useEffect(() => {
        setLeftPeer(null);
        if (!id || !userId || !aloneInDirectChat) return;
        let cancelled = false;
        void ChatService.getDirectPeer(id, userId).then(peer => {
            if (!cancelled && peer?.left) setLeftPeer({ peerId: peer.peerId, name: peer.name });
        });
        return () => { cancelled = true; };
    }, [id, userId, aloneInDirectChat]);

    /** A fresh chat with someone who removed this one; what was typed comes along. */
    const restartDirectChat = async () => {
        if (!userId || !leftPeer?.peerId || restarting) return;
        setRestarting(true);
        const { chatId, error } = await getOrCreateDirectChat(supabase, userId, leftPeer.peerId);
        setRestarting(false);
        if (!chatId) {
            showToast(
                error?.includes('dm_restricted') ? 'This person only accepts messages from friends.' : 'Please try again.',
                { title: 'Could not start the chat' }
            );
            return;
        }
        if (inputText.trim()) {
            drafts.set(`${userId}:${chatId}`, inputText);
            drafts.delete(`${userId}:${id}`);
            setInputText('');
        }
        router.replace(`/chat/${chatId}` as any);
    };

    // Open on the most recent messages (inverted list: offset 0 = newest at bottom).
    useEffect(() => {
        if (listMessages.length === 0) return;
        const task = InteractionManager.runAfterInteractions(() => {
            requestAnimationFrame(() => {
                if (stickToBottomRef.current) {
                    scrollToLatest(false);
                }
            });
        });
        return () => task.cancel();
    }, [listMessages.length, id, scrollToLatest]);

    // Realtime: append new messages as they arrive in this chat
    useEffect(() => {
        if (!userId) return;
        const channel = supabase
            // Unique per mount: the same chat can be open twice in the stack, and a shared
            // name makes the lower screen lose its subscription when the top one closes.
            .channel(`chat-thread-${id}-${channelSuffixRef.current}`)
            .on(
                'postgres_changes',
                { event: 'INSERT', schema: 'public', table: 'messages', filter: `chat_id=eq.${id}` },
                (payload: any) => {
                    scheduleReload();
                    // Seen while the thread is open, so don't leave it counted as unread.
                    if (isFocusedRef.current && payload?.new?.sender_id !== userId) {
                        void supabase.rpc('mark_chat_as_read', { p_chat_id: id }).then(({ error }) => {
                            if (!error) DeviceEventEmitter.emit(CHAT_READ_EVENT);
                        });
                    }
                    // Someone reading older messages stays where they are.
                    setTimeout(() => { if (stickToBottomRef.current) scrollToLatest(true); }, 150);
                }
            )
            .on(
                'postgres_changes',
                { event: 'UPDATE', schema: 'public', table: 'messages', filter: `chat_id=eq.${id}` },
                () => {
                    // Hearts are stored on messages.metadata, so another person's reaction
                    // arrives as an UPDATE. Refetch without touching scroll - reacting to an
                    // older message must not yank the reader to the bottom.
                    scheduleReload();
                }
            )
            .subscribe();
        return () => { supabase.removeChannel(channel); };
    }, [id, userId, loadMessages, scheduleReload, scrollToLatest]);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const evIds = [
                ...new Set(
                    messages
                        .filter(m => {
                            if (m.message_type === 'system') return false;
                            if (m.message_type === 'review_share' && resolveReviewId(m)) return false;
                            const eid = resolveEventId(m);
                            if (!eid) return false;
                            const isEventShare = m.message_type === 'event_share' || !!eid;
                            return isEventShare;
                        })
                        .map(m => resolveEventId(m) as string)
                ),
            ];
            const revIds = [
                ...new Set(
                    messages
                        .map(m => resolveReviewId(m))
                        .filter((id): id is string => typeof id === 'string' && id.length > 0)
                ),
            ];

            // Every message and heart reloads the thread, so only look up cards not seen yet.
            const events = sharedEventsRef.current;
            const reviews = sharedReviewsRef.current;
            await Promise.all(
                evIds.filter(eid => !events[eid]).map(async eid => {
                    events[eid] = await EventService.getEventById(eid);
                })
            );

            const missingRevIds = revIds.filter(rid => !reviews[rid]);
            if (missingRevIds.length > 0) {
                const { data: revRows, error: revError } = await supabase
                    .from('reviews')
                    .select(
                        `
            id,
            review_text,
            rating,
            events ( title, venue_city, event_date, artists ( name ), venues ( name ) )
          `
                    )
                    .in('id', missingRevIds);
                (revRows || []).forEach((row: any) => {
                    // events has no artist_name/venue_name columns; names come from the joins.
                    const ev = row.events
                        ? { ...row.events, artist_name: row.events.artists?.name ?? null, venue_name: row.events.venues?.name ?? null }
                        : null;
                    const headline =
                        (ev?.title as string) ||
                        (ev?.artist_name && ev?.venue_name
                            ? `${ev.artist_name} @ ${ev.venue_name}`
                            : 'Shared review');
                    const subtitle =
                        typeof row.review_text === 'string' && row.review_text.trim()
                            ? row.review_text.trim().slice(0, 120) + (row.review_text.length > 120 ? '…' : '')
                            : '';
                    reviews[row.id as string] = {
                        headline,
                        subtitle,
                        rating: typeof row.rating === 'number' ? row.rating : null,
                        artist_name: ev?.artist_name ?? null,
                        venue_name: ev?.venue_name ?? null,
                        venue_city: ev?.venue_city ?? null,
                        event_date: ev?.event_date ?? null,
                    };
                });
                // A failed lookup is left out, so the next reload tries it again.
                if (!revError) missingRevIds.forEach(rid => {
                    if (!reviews[rid]) {
                        reviews[rid] = { headline: 'Shared review', subtitle: '', rating: null, artist_name: null, venue_name: null, venue_city: null, event_date: null };
                    }
                });
            }

            if (!cancelled) {
                setEventById({ ...events });
                setReviewById({ ...reviews });
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [messages]);

    // Share/event cards change height after load — keep pinned to latest when appropriate.
    useEffect(() => {
        if (!stickToBottomRef.current || messages.length === 0) return;
        const t = setTimeout(() => scrollToLatest(false), 120);
        return () => clearTimeout(t);
    }, [eventById, reviewById, messages.length, scrollToLatest]);

    // A ref, not state: a fast double tap fires before a state update re-renders.
    const sendingRef = useRef(false);

    // The home-indicator inset is dead space while the keyboard is up.
    const [keyboardVisible, setKeyboardVisible] = useState(false);
    useEffect(() => {
        const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardVisible(true));
        const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardVisible(false));
        return () => { show.remove(); hide.remove(); };
    }, []);

    const handleSend = async () => {
        if (!inputText.trim() || !userId || sendingRef.current) return;
        sendingRef.current = true;

        try {
            const unsent = inputText;
            const quoted = replyTo;
            // Clear now, not on success: anything typed while this sends must survive.
            setInputText('');
            setReplyTo(null);
            // Stop the other side showing "typing…" the moment the message lands.
            setTyping(false);

            const success = await ChatService.sendMessage(id, userId, unsent, quoted?.id ?? null);
            if (success) {
                stickToBottomRef.current = true;
                await loadMessages();
                setTimeout(() => scrollToLatest(true), 200);
            } else {
                // Saved directly too: this screen may have been closed while it was sending.
                if (draftKey) drafts.set(draftKey, restoreUnsentDraft(unsent, drafts.get(draftKey) ?? ''));
                // Only into the chat it was written for, if another one is showing by now.
                if (draftKeyRef.current === draftKey) {
                    setInputText(typedSince => restoreUnsentDraft(unsent, typedSince));
                    setReplyTo(current => current ?? quoted);
                }
                showToast('Check your connection and try again.', { title: 'Message not sent' });
            }
        } finally {
            sendingRef.current = false;
        }
    };

    const runImagePick = async (source: ChatImagePickerSource) => {
        try {
            const result = await launchChatImagePicker(source);
            if (result == null) {
                Alert.alert(
                    'Permission required',
                    source === 'camera'
                        ? 'Camera access is needed to take photos.'
                        : 'Photo library access is needed to send images.'
                );
                return;
            }

            if (result.canceled || !result.assets?.[0]) return;

            const asset = result.assets[0];
            if (!userId || !asset.uri) return;

            if (asset.fileSize != null && asset.fileSize > CHAT_IMAGE_MAX_BYTES) {
                showToast('Images must be under 8MB.', { title: 'File too large' });
                return;
            }

            setUploadingImage(true);
            try {
                const imageMeta = await ChatService.uploadChatImage(asset.uri, userId, {
                    mimeType: asset.mimeType,
                    fileName: asset.fileName,
                });
                if (!imageMeta) {
                    showToast('Could not upload image. Please try again.', { title: 'Upload failed' });
                    return;
                }

                const { error } = await supabase.from('messages').insert({
                    chat_id: id,
                    sender_id: userId,
                    content: '[Image]',
                    message_type: 'image',
                    is_encrypted: false,
                    metadata: imageMeta,
                });

                if (!error) {
                    await supabase.from('chats').update({ updated_at: new Date().toISOString() }).eq('id', id);
                    stickToBottomRef.current = true;
                    await loadMessages();
                    setTimeout(() => scrollToLatest(true), 200);
                } else {
                    console.error('[chat] insert image message:', error);
                    showToast('Could not send image. Please try again.', { title: 'Send failed' });
                }
            } finally {
                setUploadingImage(false);
            }
        } catch (err) {
            console.error('[chat] image picker:', err);
            Alert.alert(
                'Could not open photos',
                source === 'camera'
                    ? 'The camera could not be opened. Please try again.'
                    : 'The photo library could not be opened. Please try again.'
            );
        }
    };

    const handlePickImage = () => {
        if (uploadingImage) return;
        Keyboard.dismiss();
        setImageSourceSheetVisible(true);
    };

    const openEvent = async (eventId: string) => {
        const routeId = await EventService.toEventRouteId(eventId);
        router.push(`/event/${routeId}`);
    };

    const otherParticipant = useMemo(() => {
        if (!userId) return null;
        const present = chatParticipants.find((p) => p.user_id !== userId);
        if (present) return present;
        // Their profile, Block and Report still work after they left.
        return leftPeer?.peerId ? { user_id: leftPeer.peerId, name: leftPeer.name ?? 'User', username: null } : null;
    }, [chatParticipants, userId, leftPeer]);

    const closeMenu = () => setMenuVisible(false);

    const handleRemoveChat = () => {
        Alert.alert('Remove chat', `Remove "${chatTitle || 'this chat'}" from your list?`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Remove',
                style: 'destructive',
                onPress: async () => {
                    if (!userId) return;
                    const ok = await ChatService.leaveChat(id, userId);
                    if (ok) {
                        router.replace('/(tabs)/chat');
                    } else {
                        Alert.alert('Could not remove chat', 'Please try again.');
                    }
                },
            },
        ]);
    };

    const handleBlockUser = () => {
        if (!otherParticipant || !userId) return;
        Alert.alert('Block user', `Block ${otherParticipant.name}?`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Block',
                style: 'destructive',
                onPress: async () => {
                    try {
                        // Same RPC as web; supabase-js returns errors instead of throwing.
                        const { error } = await supabase.rpc('block_user', {
                            p_blocked_user_id: otherParticipant.user_id,
                            p_block_reason: null,
                        });
                        if (error) throw error;
                        leaveAfterBlock(router);
                    } catch (err) {
                        console.error('[chat] block user failed:', err);
                        Alert.alert('Could not block user', 'Please try again.');
                    }
                },
            },
        ]);
    };

    const handleViewUsers = () => {
        if (!id) return;
        router.push(`/chat-members/${id}` as any);
    };

    const handleHeaderMenuPress = (action: HeaderMenuAction) => {
        closeMenu();
        setTimeout(() => {
            void action.onPress();
        }, 0);
    };

    const closeMessageMenu = () => {
        if (copyFeedbackTimerRef.current) {
            clearTimeout(copyFeedbackTimerRef.current);
            copyFeedbackTimerRef.current = null;
        }
        setMessageMenuVisible(false);
        setSelectedMessageId(null);
        setSelectedMessageActionKey(null);
        setCopyFeedbackActive(false);
    };

    const openMessageMenu = (message: Message) => {
        Keyboard.dismiss();
        setSelectedMessageId(message.id);
        setMessageMenuVisible(true);
    };

    const headerMenuActions = useMemo<HeaderMenuAction[]>(() => {
        const actions: HeaderMenuAction[] = [];

        if (isGroupChat) {
            actions.push({
                key: 'view-users',
                label: 'View users',
                onPress: handleViewUsers,
            });
            if (entityType === 'event' && entityId) {
                actions.push({
                    key: 'view-event',
                    label: 'View event',
                    onPress: () => void openEvent(entityId),
                });
            }
        } else if (otherParticipant) {
            actions.push({
                key: 'view-profile',
                label: 'View profile',
                onPress: () => {
                    router.push(`/user/${otherParticipant.user_id}` as any);
                },
            });
            actions.push({
                key: 'block-user',
                label: 'Block user',
                destructive: true,
                onPress: handleBlockUser,
            });
        }

        actions.push({
            key: 'toggle-mute',
            label: muted ? 'Unmute Notifications' : 'Mute Notifications',
            onPress: toggleMuted,
        });
        // Direct chats only: moderation_flags has no group type (group messages are reported one by one).
        if (!isGroupChat && otherParticipant) {
            actions.push({
                key: 'report',
                label: 'Report',
                onPress: () => promptReportUser(otherParticipant.user_id),
            });
        }
        actions.push({
            key: 'remove-chat',
            label: 'Remove chat',
            destructive: true,
            onPress: handleRemoveChat,
        });

        return actions;
    }, [isGroupChat, entityType, entityId, otherParticipant, muted, toggleMuted, router, openEvent]);

    const selectedMessage = useMemo(
        () => messages.find((m) => m.id === selectedMessageId) ?? null,
        [messages, selectedMessageId]
    );

    const copyTextForMessage = useCallback((message: Message): string => {
        if (message.message_type === 'image') return '[Image]';
        if (message.message_type === 'review_share') return message.content?.trim() || '[Shared review]';
        if (message.message_type === 'event_share') return message.content?.trim() || '[Shared event]';
        return message.content?.trim() || '';
    }, []);

    const handleToggleHeart = useCallback(async () => {
        if (!selectedMessage || !userId) return;
        const existing = getHeartUserIds(selectedMessage.metadata);
        const hasHeart = existing.includes(userId);
        const nextHeartUserIds = hasHeart ? existing.filter((id) => id !== userId) : [...existing, userId];
        const nextMetadata = setHeartUserIds(selectedMessage.metadata, nextHeartUserIds);
        const messageId = selectedMessage.id;

        setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? { ...m, metadata: nextMetadata } : m))
        );
        closeMessageMenu();

        // Must go through the RPC: messages_update_policy is sender_id = auth.uid(), so a
        // direct update can only ever heart your own messages. The function checks chat
        // participation and toggles atomically. See
        // supabase/chat-hearts-2026-09-02/01_toggle_message_heart.REVIEW.sql
        const { error } = await supabase.rpc('toggle_message_heart', {
            p_message_id: messageId,
        });

        if (error) {
            setMessages((prev) =>
                prev.map((m) =>
                    m.id === messageId
                        ? { ...m, metadata: setHeartUserIds(m.metadata, existing) }
                        : m
                )
            );
            Alert.alert('Could not react', 'Please try again.');
        }
    }, [selectedMessage, userId]);

    const handleCopyMessage = useCallback(async () => {
        if (!selectedMessage) return;
        const text = copyTextForMessage(selectedMessage);
        if (!text) return;
        setSelectedMessageActionKey('copy');
        setCopyFeedbackActive(true);
        try {
            await Clipboard.setStringAsync(text);
            copyFeedbackTimerRef.current = setTimeout(() => {
                copyFeedbackTimerRef.current = null;
                closeMessageMenu();
                Alert.alert('Copied', 'Message copied to clipboard.');
            }, COPY_FEEDBACK_MS);
        } catch {
            copyFeedbackTimerRef.current = setTimeout(() => {
                copyFeedbackTimerRef.current = null;
                closeMessageMenu();
                Alert.alert('Copy failed', 'Could not copy this message.');
            }, COPY_FEEDBACK_MS);
        }
    }, [selectedMessage, copyTextForMessage]);

    const handleReportMessage = useCallback(() => {
        const message = selectedMessage;
        closeMessageMenu();
        if (!message) return;

        const submit = async (reason: MessageFlagReason) => {
            try {
                const outcome = await ContentModerationService.reportMessage(message.id, reason);
                Alert.alert(
                    outcome === 'already_reported' ? 'Already reported' : 'Reported',
                    outcome === 'already_reported'
                        ? 'You have already reported this message.'
                        : 'Thank you. We will review this message shortly.'
                );
            } catch (err) {
                console.warn('Report message failed:', err);
                Alert.alert('Could not report', 'Please check your connection and try again.');
            }
        };

        // Reason is required: the admin queue filters on flag_reason, and a report filed as
        // 'other' with no detail is not actionable.
        Alert.alert('Report message', 'Why are you reporting this?', [
            { text: 'Spam', onPress: () => void submit('spam') },
            { text: 'Harassment', onPress: () => void submit('harassment') },
            { text: 'Inappropriate', onPress: () => void submit('inappropriate_content') },
            { text: 'Cancel', style: 'cancel' },
        // Android shows only three buttons, so Cancel is dropped there.
        ], { cancelable: true });
    }, [selectedMessage]);

    const messageMenuActions = useMemo<MessageAction[]>(() => {
        if (!selectedMessage || !userId) return [];
        const hasHeart = getHeartUserIds(selectedMessage.metadata).includes(userId);
        return [
            {
                key: 'heart',
                label: hasHeart ? 'Remove Heart' : 'Heart',
                onPress: handleToggleHeart,
            },
            {
                key: 'copy',
                label: 'Copy',
                onPress: handleCopyMessage,
            },
            {
                key: 'report',
                label: 'Report',
                destructive: true,
                onPress: handleReportMessage,
            },
        ];
    }, [selectedMessage, userId, handleToggleHeart, handleCopyMessage, handleReportMessage]);

    const selectedMessageHasHeart = useMemo(() => {
        if (!selectedMessage || !userId) return false;
        return getHeartUserIds(selectedMessage.metadata).includes(userId);
    }, [selectedMessage, userId]);

    const runMessageAction = useCallback((action: MessageAction) => {
        setSelectedMessageActionKey(action.key);
        void action.onPress();
    }, []);

    const renderHeartBadge = useCallback((item: Message) => {
        const hearts = getHeartUserIds(item.metadata);
        if (hearts.length === 0) return null;
        return (
            <View style={styles.heartBadge}>
                <Heart size={13} color="#FFFDFA" fill="#FFFDFA" />
                {hearts.length > 1 ? <Text style={styles.heartBadgeCount}>{hearts.length}</Text> : null}
            </View>
        );
    }, []);

    const renderStars = (rating: number) =>
        Array.from({ length: 5 }, (_, i) => (
            <Star
                key={i}
                size={13}
                color={'#F59E0B'}
                fill={i < Math.round(rating) ? ('#F59E0B') : 'transparent'}
            />
        ));

    const isPast = (iso?: string | null) => !!iso && new Date(iso) < new Date();

    const shouldShowSenderHeader = useCallback(
        (item: Message, listIndex: number) => {
            if (!isGroupChat || item.is_mine) return false;
            const olderAbove = listMessages[listIndex + 1];
            if (!olderAbove) return true;
            if (olderAbove.sender_id !== item.sender_id) return true;
            const groupable: Message['message_type'][] = ['text', 'review_share', 'event_share', 'image'];
            return !groupable.includes(olderAbove.message_type);
        },
        [isGroupChat, listMessages]
    );

    const renderSenderHeader = (item: Message) => {
        const name = item.sender_name || 'User';
        const initial = name.trim().charAt(0).toUpperCase() || 'U';
        return (
            <View style={styles.senderRow}>
                {item.sender_avatar ? (
                    <Image source={{ uri: item.sender_avatar }} style={styles.senderAvatar} contentFit="cover" />
                ) : (
                    <View style={styles.senderAvatarFallback}>
                        <Text style={styles.senderAvatarInitial}>{initial}</Text>
                    </View>
                )}
                <Text style={styles.senderName}>{name}</Text>
            </View>
        );
    };

    const renderMessage = ({ item, index }: { item: Message; index: number }) => {
        const showSender = shouldShowSenderHeader(item, index);
        const senderHeader = showSender ? renderSenderHeader(item) : null;
        const meta = item.metadata ?? {};
        const reviewId = resolveReviewId(item);
        const isSelected = selectedMessageId === item.id;
        const wrapperStyle = [
            styles.messageWrapper,
            item.is_mine ? styles.myMessageWrapper : styles.theirMessageWrapper,
            isSelected && styles.messageWrapperSelected,
        ];

        // ── IMAGE MESSAGE ─────────────────────────────────────────────────────
        const inlineMeta = (item.metadata ?? {}) as Record<string, unknown>;
        const imageUrl =
            (typeof inlineMeta.image_url === 'string' && inlineMeta.image_url.trim()) ||
            (typeof inlineMeta.imageUrl === 'string' && inlineMeta.imageUrl.trim()) ||
            null;
        const storagePath =
            (typeof inlineMeta.storage_path === 'string' && inlineMeta.storage_path.trim()) || null;
        if (item.message_type === 'image' && (imageUrl || storagePath)) {
            return (
                <Pressable style={wrapperStyle} onLongPress={() => openMessageMenu(item)} delayLongPress={260}>
                    {senderHeader}
                    <Pressable onLongPress={() => setActionsFor(item)} delayLongPress={300}>
                        <ChatImageBubble imageUrl={imageUrl} storagePath={storagePath} />
                    </Pressable>
                    {renderHeartBadge(item)}
                    <MessageReactions
                        reactions={reactions.get(item.id) || []}
                        isMine={item.is_mine}
                        onToggle={emoji => void handleToggleReaction(item.id, emoji)}
                    />
                    <SynthText variant="meta" color="secondary" style={styles.messageTime}>
                        {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </SynthText>
                </Pressable>
            );
        }

        // ── REVIEW SHARE ──────────────────────────────────────────────────────
        if (item.message_type === 'review_share' && reviewId) {
            const loading = !Object.prototype.hasOwnProperty.call(reviewById, reviewId);
            const rc = reviewById[reviewId];
            const customNote =
                (typeof meta.custom_message === 'string' && meta.custom_message.trim()) ||
                (!isPlaceholderContent(item.content) ? item.content.trim() : '');
            const snippet = rc?.subtitle || (typeof meta.review_text === 'string' ? meta.review_text : '');
            const headline = rc?.headline || 'Shared Review';
            const past = isPast(rc?.event_date);
            return (
                <Pressable style={wrapperStyle} onLongPress={() => openMessageMenu(item)} delayLongPress={260}>
                    {senderHeader}
                    <Pressable
                        onPress={() => router.push(`/review/${reviewId}`)}
                        onLongPress={() => setActionsFor(item)}
                        delayLongPress={300}
                        style={styles.shareCard}
                    >
                        <View style={styles.shareCardHeader}>
                            <FileText size={14} color={SynthTokens.colors.brandPink500} />
                            <Text style={styles.shareCardHeaderLabel}>Review</Text>
                            {past && (
                                <View style={styles.shareCardBadge}>
                                    <Text style={styles.shareCardBadgeText}>Past</Text>
                                </View>
                            )}
                        </View>

                        {/* Card body */}
                        <View style={styles.shareCardBody}>
                            {loading ? (
                                <ActivityIndicator color={MUTED_ICON} style={{ marginVertical: 12 }} />
                            ) : (
                                <>
                                    {customNote ? (
                                        <View style={styles.shareCustomNote}>
                                            <Text style={styles.shareCustomNoteText}>"{customNote}"</Text>
                                        </View>
                                    ) : null}
                                    <Text style={styles.shareCardTitle} numberOfLines={2}>{headline}</Text>
                                    {rc?.artist_name ? (
                                        <Text style={styles.shareCardArtist}>{rc.artist_name}</Text>
                                    ) : null}
                                    {rc?.rating != null ? (
                                        <View style={styles.ratingRow}>
                                            {renderStars(rc.rating)}
                                            <Text style={styles.ratingText}>{rc.rating.toFixed(1)}</Text>
                                        </View>
                                    ) : null}
                                    {snippet ? (
                                        <View style={styles.shareSnippetBox}>
                                            <Text style={styles.shareSnippetText} numberOfLines={4}>"{snippet}"</Text>
                                        </View>
                                    ) : null}
                                    {rc?.event_date ? (
                                        <View style={styles.shareMetaRow}>
                                            <Calendar size={13} color={MUTED_ICON} />
                                            <Text style={styles.shareMetaText}>{formatEventWhen(rc.event_date)}</Text>
                                        </View>
                                    ) : null}
                                    {rc?.venue_name ? (
                                        <View style={styles.shareMetaRow}>
                                            <MapPin size={13} color={MUTED_ICON} />
                                            <Text style={styles.shareMetaText} numberOfLines={1}>
                                                {[rc.venue_name, rc.venue_city].filter(Boolean).join(', ')}
                                            </Text>
                                        </View>
                                    ) : null}
                                </>
                            )}
                            <Text style={styles.shareViewDetails}>View Full Review →</Text>
                        </View>
                    </Pressable>
                    {renderHeartBadge(item)}
                    <MessageReactions
                        reactions={reactions.get(item.id) || []}
                        isMine={item.is_mine}
                        onToggle={emoji => void handleToggleReaction(item.id, emoji)}
                    />
                    <SynthText variant="meta" color="secondary" style={styles.messageTime}>
                        {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </SynthText>
                </Pressable>
            );
        }

        // ── EVENT SHARE ───────────────────────────────────────────────────────
        const eventId = resolveEventId(item);
        const isEventShare = item.message_type === 'event_share' || !!eventId;
        const ev = eventId ? eventById[eventId] : undefined;
        const customNote = typeof meta.custom_message === 'string' ? meta.custom_message.trim() : '';

        const eventTitle =
            ev?.title ||
            (typeof meta.title === 'string' && meta.title) ||
            (typeof meta.event_title === 'string' && meta.event_title) ||
            (typeof meta.artist_name === 'string' && typeof meta.venue_name === 'string'
                ? `${meta.artist_name} @ ${meta.venue_name}`
                : null) ||
            (ev?.artist_name && ev?.venue_name ? `${ev.artist_name} @ ${ev.venue_name}` : null) ||
            'Shared event';

        const eventWhen = formatEventWhen(ev?.event_date);
        const eventPlace = ev?.venue_city || (ev?.venue_name ?? '');
        const artistName = ev?.artist_name || (typeof meta.artist_name === 'string' ? meta.artist_name : '');
        const past = isPast(ev?.event_date);

        if (isEventShare && eventId && item.message_type !== 'review_share' && item.message_type !== 'system') {
            const loading = !Object.prototype.hasOwnProperty.call(eventById, eventId);
            const showHint =
                (customNote || (!isPlaceholderContent(item.content) ? item.content : '')).trim() || null;
            return (
                <Pressable style={wrapperStyle} onLongPress={() => openMessageMenu(item)} delayLongPress={260}>
                    {senderHeader}
                    <Pressable
                        onPress={() => void openEvent(eventId)}
                        onLongPress={() => setActionsFor(item)}
                        delayLongPress={300}
                        style={styles.shareCard}
                    >
                        <View style={styles.shareCardHeader}>
                            <Music size={14} color={SynthTokens.colors.brandPink500} />
                            <Text style={styles.shareCardHeaderLabel}>Event</Text>
                            <View style={styles.shareCardBadge}>
                                <Text style={styles.shareCardBadgeText}>{past ? 'Past' : 'Upcoming'}</Text>
                            </View>
                        </View>

                        {/* Card body */}
                        <View style={styles.shareCardBody}>
                            {loading ? (
                                <ActivityIndicator color={MUTED_ICON} style={{ marginVertical: 12 }} />
                            ) : (
                                <>
                                    {ev?.image_url ? (
                                        <Image source={{ uri: ev.image_url }} style={styles.shareImage} contentFit="cover" />
                                    ) : null}
                                    {showHint ? (
                                        <View style={styles.shareCustomNote}>
                                            <Text style={styles.shareCustomNoteText}>"{showHint}"</Text>
                                        </View>
                                    ) : null}
                                    <Text style={styles.shareCardTitle} numberOfLines={2}>{eventTitle}</Text>
                                    {artistName ? (
                                        <Text style={styles.shareCardArtist}>{artistName}</Text>
                                    ) : null}
                                    {eventWhen ? (
                                        <View style={styles.shareMetaRow}>
                                            <Calendar size={13} color={MUTED_ICON} />
                                            <Text style={styles.shareMetaText}>{eventWhen}</Text>
                                        </View>
                                    ) : null}
                                    {eventPlace ? (
                                        <View style={styles.shareMetaRow}>
                                            <MapPin size={13} color={MUTED_ICON} />
                                            <Text style={styles.shareMetaText} numberOfLines={1}>{eventPlace}</Text>
                                        </View>
                                    ) : null}
                                </>
                            )}
                            <Text style={styles.shareViewDetails}>View Full Details →</Text>
                        </View>
                    </Pressable>
                    {renderHeartBadge(item)}
                    <MessageReactions
                        reactions={reactions.get(item.id) || []}
                        isMine={item.is_mine}
                        onToggle={emoji => void handleToggleReaction(item.id, emoji)}
                    />
                    <SynthText variant="meta" color="secondary" style={styles.messageTime}>
                        {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </SynthText>
                </Pressable>
            );
        }

        // ── AI SCENE GUIDE ────────────────────────────────────────────────────
        if (isAiSceneGuideMessage(item)) {
            return (
                <Pressable style={[...wrapperStyle, styles.theirMessageWrapper]} onLongPress={() => openMessageMenu(item)} delayLongPress={260}>
                    {senderHeader}
                    <AiGuideMessageBubble
                        content={item.content}
                        containsSetlistSpoiler={Boolean(item.contains_setlist_spoiler)}
                        senderName={item.sender_name}
                    />
                    {renderHeartBadge(item)}
                    <SynthText variant="meta" color="secondary" style={styles.messageTime}>
                        {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </SynthText>
                </Pressable>
            );
        }

        // ── PLAIN TEXT MESSAGE ────────────────────────────────────────────────
        return (
            <Pressable style={wrapperStyle} onLongPress={() => openMessageMenu(item)} delayLongPress={260}>
                {senderHeader}
                {/* Long press is the touch equivalent of the web's hover controls. */}
                <Pressable
                    onLongPress={() => setActionsFor(item)}
                    delayLongPress={300}
                    style={[styles.messageBubble, item.is_mine ? styles.myBubble : styles.theirBubble]}
                >
                    {item.reply_to ? (
                        <ReplyQuote quote={item.reply_to} onSentBubble={item.is_mine} />
                    ) : null}
                    <SynthText variant="meta" color={item.is_mine ? 'white' : 'primary'}>
                        {item.content}
                    </SynthText>
                </Pressable>
                {renderHeartBadge(item)}
                <MessageReactions
                    reactions={reactions.get(item.id) || []}
                    isMine={item.is_mine}
                    onToggle={emoji => void handleToggleReaction(item.id, emoji)}
                />
                <SynthText variant="meta" color="secondary" style={styles.messageTime}>
                    {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </SynthText>
            </Pressable>
        );
    };

    if (unavailable) {
        return (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingTop: insets.top }}>
                <Stack.Screen options={{ headerShown: false }} />
                <Text>This chat is not available.</Text>
                <Pressable onPress={() => router.replace('/(tabs)/chat')} accessibilityRole="button">
                    <Text>Back to chats</Text>
                </Pressable>
            </View>
        );
    }

    return (
        <View style={styles.screenRoot}>
        <KeyboardAvoidingView
            style={styles.container}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
        >
            <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
                    <ChevronLeft size={24} color={SynthTokens.colors.neutral900} />
                </Pressable>
                <SynthText variant="h2" style={styles.headerTitle} numberOfLines={1}>
                    {chatTitle || 'Messages'}
                </SynthText>
                <View style={styles.headerRightActions}>
                    {entityType === 'genre' && entityId ? (
                        <Pressable
                            onPress={() => router.push(`/genre/${entityId}/events` as any)}
                            style={styles.genreEventsButton}
                            accessibilityLabel="View upcoming shows"
                        >
                            <Calendar size={22} color={SynthTokens.colors.neutral900} />
                        </Pressable>
                    ) : null}
                    <Pressable
                        onPress={() => setMenuVisible(true)}
                        style={styles.topActionBtn}
                        accessibilityLabel="More options"
                    >
                        <MoreVertical size={22} color={SynthTokens.colors.neutral900} />
                    </Pressable>
                </View>
            </View>

            {loadFailed && listMessages.length === 0 ? (
                <View style={styles.loadFailed} accessibilityRole="alert">
                    <SynthText variant="body">Could not load messages</SynthText>
                    <SynthText variant="meta" color="secondary">Check your connection and try again.</SynthText>
                    <Pressable onPress={() => void loadMessages()} accessibilityRole="button" style={styles.retryButton}>
                        <Text style={styles.retryText}>Try again</Text>
                    </Pressable>
                </View>
            ) : (
            <FlatList
                ref={flatListRef}
                data={listMessages}
                renderItem={({ item, index }) => renderMessage({ item, index })}
                keyExtractor={item => item.id}
                inverted
                ListFooterComponent={null}
                contentContainerStyle={styles.messageList}
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={() => {
                    if (stickToBottomRef.current) {
                        scrollToLatest(false);
                    }
                }}
                onScroll={e => {
                    const y = e.nativeEvent.contentOffset.y;
                    stickToBottomRef.current = y < 80;
                }}
                scrollEventThrottle={100}
            />
            )}

            <TypingIndicator users={typingUsers} />

            {replyTo ? (
                <View style={styles.replyBar}>
                    <ReplyQuote quote={replyTo} onDismiss={() => setReplyTo(null)} />
                </View>
            ) : null}

            {leftPeer ? (
                <View style={[styles.leftArea, { paddingBottom: insets.bottom + 12 }]}>
                    <SynthText variant="meta" color="secondary" style={styles.leftText}>
                        {peerLeftNotice(leftPeer.name ?? chatTitle)}
                    </SynthText>
                    {inputText.trim() ? (
                        <SynthText variant="meta" style={styles.leftText}>Not sent: {inputText.trim()}</SynthText>
                    ) : null}
                    {leftPeer.peerId ? (
                        <Pressable onPress={() => void restartDirectChat()} disabled={restarting} accessibilityRole="button" style={styles.retryButton}>
                            <Text style={styles.retryText}>Start a new chat</Text>
                        </Pressable>
                    ) : null}
                </View>
            ) : (
            <View style={[styles.inputArea, { paddingBottom: keyboardVisible ? 8 : insets.bottom + 8 }]}>
                <Pressable
                    style={styles.iconButton}
                    onPress={handlePickImage}
                    accessibilityRole="button"
                    accessibilityLabel="Attach image"
                    disabled={uploadingImage}
                >
                    {uploadingImage
                        ? <ActivityIndicator size="small" color={PINK} />
                        : <ImageIcon size={22} color={SynthTokens.colors.neutral600} />
                    }
                </Pressable>
                <TextInput
                    placeholder="Message..."
                    placeholderTextColor={SynthTokens.colors.neutral600}
                    keyboardAppearance={isDark ? 'dark' : 'light'}
                    style={styles.input}
                    value={inputText}
                    onChangeText={text => {
                        setInputText(text);
                        // Throttled inside the shared presence handle, so per-keystroke is fine.
                        setTyping(text.trim().length > 0);
                    }}
                    onBlur={() => setTyping(false)}
                    multiline
                />
                <Pressable
                    onPress={() => void handleSend()}
                    accessibilityRole="button"
                    accessibilityLabel="Send message"
                    style={[styles.sendButton, !inputText.trim() && styles.sendDisabled]}
                    disabled={!inputText.trim()}
                >
                    <Send size={20} color="#FFFDFA" />
                </Pressable>
            </View>
            )}
        </KeyboardAvoidingView>

        <ChatImageSourceSheet
            visible={imageSourceSheetVisible}
            onClose={() => setImageSourceSheetVisible(false)}
            onChoose={source => void runImagePick(source)}
        />

        <MessageActionsSheet
            visible={actionsFor != null}
            onClose={() => setActionsFor(null)}
            onReact={emoji => {
                if (actionsFor) void handleToggleReaction(actionsFor.id, emoji);
            }}
            onReply={() => {
                if (actionsFor) startReplyTo(actionsFor);
            }}
        />

        <Modal
            visible={menuVisible}
            transparent
            animationType="fade"
            onRequestClose={closeMenu}
        >
            <Pressable style={styles.menuBackdrop} onPress={closeMenu}>
                <View />
            </Pressable>
            <View style={[styles.menuPanel, { top: insets.top + 52 }]}>
                {headerMenuActions.map((action) => (
                    <Pressable
                        key={action.key}
                        style={({ pressed }) => [
                            styles.menuItem,
                            pressed && styles.menuItemPressed,
                        ]}
                        onPress={() => handleHeaderMenuPress(action)}
                    >
                        <Text
                            style={[
                                styles.menuItemLabel,
                                action.destructive && styles.menuItemLabelDestructive,
                            ]}
                        >
                            {action.label}
                        </Text>
                    </Pressable>
                ))}
            </View>
        </Modal>

        <Modal
            visible={messageMenuVisible}
            transparent
            animationType="fade"
            onRequestClose={closeMessageMenu}
        >
            <Pressable style={styles.menuBackdrop} onPress={closeMessageMenu}>
                <View />
            </Pressable>
            <View style={styles.messageActionPanel}>
                {messageMenuActions.map((action) => (
                    <Pressable
                        key={action.key}
                        style={({ pressed }) => [
                            styles.menuItem,
                            selectedMessageActionKey === action.key && styles.menuItemSelected,
                            pressed && styles.menuItemPressed,
                            copyFeedbackActive && styles.menuItemCopyFeedback,
                        ]}
                        onPress={() => runMessageAction(action)}
                    >
                        {action.key === 'heart' ? (
                            <View
                                style={[
                                    styles.heartMenuIconWrap,
                                    selectedMessageHasHeart && styles.heartMenuIconWrapActive,
                                ]}
                            >
                                <Heart
                                    size={20}
                                    color={selectedMessageHasHeart ? '#FFFDFA' : PINK}
                                    fill={selectedMessageHasHeart ? '#FFFDFA' : 'transparent'}
                                />
                            </View>
                        ) : (
                            <Text
                                style={[
                                    styles.menuItemLabel,
                                    action.destructive && styles.menuItemLabelDestructive,
                                ]}
                            >
                                {action.label}
                            </Text>
                        )}
                    </Pressable>
                ))}
            </View>
        </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    screenRoot: {
        flex: 1,
    },
    container: {
        flex: 1,
        backgroundColor: SynthTokens.colors.neutral50,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: SynthTokens.spacing.md,
        backgroundColor: SynthTokens.colors.neutral0,
        borderBottomWidth: 1,
        borderBottomColor: SynthTokens.colors.neutral200,
        paddingBottom: 8,
    },
    backButton: {
        padding: 8,
    },
    headerRightActions: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        minWidth: 40,
    },
    topActionBtn: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    genreEventsButton: {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        flex: 1,
        fontSize: 18,
        fontWeight: 'bold',
        textAlign: 'center',
        marginHorizontal: 4,
    },
    loadFailed: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, padding: 24 },
    retryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
    retryText: { color: PINK, fontWeight: '700', fontSize: 16 },
    messageList: {
        padding: SynthTokens.spacing.md,
    },
    messageWrapper: {
        marginBottom: SynthTokens.spacing.md,
        maxWidth: '88%',
        position: 'relative',
    },
    messageWrapperSelected: {
        transform: [{ scale: 1.03 }],
        shadowColor: '#0E0E0E',
        shadowOpacity: 0.12,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 8,
        zIndex: 2,
    },
    myMessageWrapper: {
        alignSelf: 'flex-end',
        alignItems: 'flex-end',
    },
    theirMessageWrapper: {
        alignSelf: 'flex-start',
        alignItems: 'flex-start',
    },
    messageBubble: {
        paddingHorizontal: SynthTokens.spacing.md,
        paddingVertical: 10,
        borderRadius: 20,
    },
    // Dark, not pink: pink is reserved for the Send button (isolation effect).
    myBubble: {
        backgroundColor: SynthTokens.colors.sentBubble,
        borderBottomRightRadius: 4,
    },
    theirBubble: {
        backgroundColor: SynthTokens.colors.neutral100,
        borderBottomLeftRadius: 4,
    },
    messageTime: {
        fontSize: 10,
        marginTop: 4,
    },
    leftArea: {
        alignItems: 'center',
        gap: 4,
        paddingTop: 12,
        paddingHorizontal: SynthTokens.spacing.md,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: SynthTokens.colors.neutral200,
    },
    leftText: { textAlign: 'center' },
    replyBar: {
        marginHorizontal: SynthTokens.spacing.md,
        marginBottom: 6,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: SynthTokens.radius.small,
        backgroundColor: SynthTokens.colors.neutral100,
    },
    heartBadge: {
        position: 'absolute',
        top: -6,
        right: -6,
        width: 24,
        height: 24,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: SynthTokens.colors.sentBubble,
        borderWidth: 1.5,
        borderColor: SynthTokens.colors.neutral0,
    },
    heartBadgeCount: {
        position: 'absolute',
        bottom: -6,
        right: -6,
        minWidth: 14,
        height: 14,
        borderRadius: 7,
        paddingHorizontal: 2,
        backgroundColor: SynthTokens.colors.sentBubble,
        color: '#FFFDFA',
        textAlign: 'center',
        fontSize: 9,
        lineHeight: 14,
        fontWeight: '700',
    },
    inputArea: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: SynthTokens.spacing.md,
        paddingTop: 8,
        backgroundColor: SynthTokens.colors.neutral0,
        borderTopWidth: 1,
        borderTopColor: SynthTokens.colors.neutral200,
    },
    input: {
        flex: 1,
        backgroundColor: SynthTokens.colors.neutral100,
        borderRadius: 20,
        paddingHorizontal: SynthTokens.spacing.md,
        paddingVertical: 8,
        marginHorizontal: SynthTokens.spacing.sm,
        fontSize: 16,
        maxHeight: 100,
        color: SynthTokens.colors.neutral900,
    },
    iconButton: {
        padding: 8,
    },
    sendButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: SynthTokens.colors.brandPink500,
        alignItems: 'center',
        justifyContent: 'center',
    },
    sendDisabled: {
        opacity: 0.5,
    },
    photoFailed: {
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: SynthTokens.colors.neutral100,
    },
    chatImage: {
        width: 220,
        height: 220,
        borderRadius: 16,
        backgroundColor: SynthTokens.colors.neutral100,
    },
    // ── Share cards ──────────────────────────────────────────────────────────
    shareCard: {
        maxWidth: 300,
        minWidth: 260,
        borderRadius: 16,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: SynthTokens.colors.neutral200,
        overflow: 'hidden',
        backgroundColor: SynthTokens.colors.neutral0,
    },
    shareCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingTop: 12,
        gap: 6,
    },
    shareCardHeaderLabel: {
        flex: 1,
        color: SynthTokens.colors.neutral600,
        fontSize: 12,
        fontWeight: '600',
    },
    shareCardBadge: {},
    shareCardBadgeText: {
        color: SynthTokens.colors.neutral600,
        fontSize: 12,
    },
    shareCardBody: {
        padding: 12,
        gap: 0,
    },
    shareCustomNote: {
        backgroundColor: SynthTokens.colors.neutral50,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        marginBottom: 10,
    },
    shareCustomNoteText: {
        fontSize: 13,
        color: SynthTokens.colors.neutral900,
    },
    shareCardTitle: {
        fontSize: 15,
        fontWeight: '700',
        color: SynthTokens.colors.neutral900,
        marginBottom: 2,
    },
    shareCardArtist: {
        fontSize: 13,
        fontWeight: '600',
        color: SynthTokens.colors.neutral600,
        marginBottom: 6,
    },
    shareSnippetBox: {
        backgroundColor: SynthTokens.colors.neutral100,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        marginTop: 6,
        marginBottom: 4,
    },
    shareSnippetText: {
        fontSize: 13,
        color: SynthTokens.colors.neutral900,
        fontStyle: 'italic',
    },
    shareImage: {
        width: '100%',
        height: 130,
        borderRadius: 10,
        marginBottom: 10,
        backgroundColor: SynthTokens.colors.neutral100,
    },
    shareMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 5,
    },
    shareMetaText: {
        flex: 1,
        fontSize: 12,
        color: SynthTokens.colors.neutral600,
    },
    shareViewDetails: {
        marginTop: 10,
        fontSize: 12,
        fontWeight: '600',
        color: SynthTokens.colors.neutral900,
        textAlign: 'right',
    },
    ratingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        marginTop: 4,
        marginBottom: 2,
    },
    ratingText: {
        fontSize: 13,
        fontWeight: '600',
        color: SynthTokens.colors.neutral900,
        marginLeft: 4,
    },
    senderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 6,
    },
    senderAvatar: {
        width: 32,
        height: 32,
        borderRadius: 16,
    },
    senderAvatarFallback: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: SynthTokens.colors.neutral200,
        alignItems: 'center',
        justifyContent: 'center',
    },
    senderAvatarInitial: {
        color: SynthTokens.colors.neutral600,
        fontSize: 14,
        fontWeight: '700',
    },
    senderName: {
        fontSize: 14,
        fontWeight: '700',
        color: SynthTokens.colors.neutral900,
    },
    menuBackdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.2)',
    },
    menuPanel: {
        position: 'absolute',
        right: SynthTokens.spacing.md,
        width: 220,
        backgroundColor: SynthTokens.colors.neutral0,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        shadowColor: '#0E0E0E',
        shadowOpacity: 0.14,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 6 },
        elevation: 12,
        overflow: 'hidden',
    },
    messageActionPanel: {
        position: 'absolute',
        left: SynthTokens.spacing.md,
        right: SynthTokens.spacing.md,
        bottom: 120,
        backgroundColor: SynthTokens.colors.neutral0,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        shadowColor: '#0E0E0E',
        shadowOpacity: 0.18,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 8 },
        elevation: 16,
        overflow: 'hidden',
    },
    menuItem: {
        minHeight: SynthTokens.spacing.menuItemRowHeight,
        justifyContent: 'center',
        paddingHorizontal: SynthTokens.spacing.md,
    },
    menuItemPressed: {
        backgroundColor: SynthTokens.colors.neutral50,
    },
    menuItemCopyFeedback: {
        // Mid gray under light text fails contrast in dark mode; use the dark divider tone there.
        backgroundColor: SynthTokens.themed('#9CA3AF', SynthTokens.palette.dark.neutral200),
    },
    menuItemSelected: {
        backgroundColor: 'rgba(204,36,134,0.16)',
    },
    menuItemLabel: {
        fontSize: 15,
        color: SynthTokens.colors.neutral900,
        fontWeight: '500',
    },
    menuItemLabelDestructive: {
        color: SynthTokens.colors.error,
    },
    heartMenuIconWrap: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: SynthTokens.colors.neutral0,
        alignItems: 'center',
        justifyContent: 'center',
        alignSelf: 'center',
        borderWidth: 1,
        borderColor: PINK,
    },
    heartMenuIconWrapActive: {
        backgroundColor: PINK,
    },
});
