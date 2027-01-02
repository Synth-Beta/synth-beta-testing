import React, { CSSProperties, useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SkeletonChatMessage } from '@/components/skeleton/SkeletonChatMessage';
import { SkeletonNotificationCard } from '@/components/skeleton/SkeletonNotificationCard';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Input } from '@/components/ui/input';
import { SearchBar } from '@/components/SearchBar';
import { GenreChatEventsButton } from '@/components/discover/GenreChatEventsButton';

import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { 
  MessageCircle, 
  Plus, 
  Search, 
  Users, 
  X,
  Send,
  UserPlus,
  Trash2,
  ArrowLeft,
  Settings,
  MoreVertical,
  User,
  Shield,
  Bell,
  BellOff,
  Calendar,
  Eye,
  UserX,
  Star,
  MapPin,
  Images,
  Play,
  Heart,
  ChevronRight,
  Loader2
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { FriendsService } from '@/services/friendsService';
import { ContentModerationService } from '@/services/contentModerationService';
import { SynthLoadingScreen } from '@/components/ui/SynthLoader';
import { MobileHeader } from '@/components/Header/MobileHeader';
import { SynthButton } from '@/components/Button/SynthButton';
import { format, parseISO, differenceInMinutes, isWithinInterval, subDays } from 'date-fns';
import { UserInfo } from '@/components/profile/UserInfo';
import { SynthSLogo } from '@/components/SynthSLogo';
import { EventMessageCard } from '@/components/chat/EventMessageCard';
import { ReviewMessageCard } from '@/components/chat/ReviewMessageCard';
import { ReportContentModal } from '@/components/moderation/ReportContentModal';
import { BlockUserModal } from '@/components/moderation/BlockUserModal';
import {
  AiGuideMessageBubble,
  AiSceneGuideRoomNotice,
} from '@/components/chat/AiSceneGuideUi';
import { isAiSceneGuideMessage } from '@/components/chat/aiSceneGuideConstants';
import { AiSceneGuideMuteService } from '@/services/aiSceneGuideMuteService';
import type { JamBaseEvent } from '@/types/eventTypes';
import { EventDetailsModal } from '@/components/events/EventDetailsModal';
import { UserEventService } from '@/services/userEventService';
import {
  fetchUserChats,
  fetchChatMessages,
  sendEncryptedMessage,
  leaveChat,
} from '@/services/chatService';
import type { ReviewWithEngagement } from '@/services/reviewService';
import type { UnifiedFeedItem } from '@/services/unifiedFeedService';
import { VerifiedChatService } from '@/services/verifiedChatService';

import { useViewTracking } from '@/hooks/useViewTracking';
import { trackInteraction } from '@/services/interactionTrackingService';
import { buildChatImageStoragePath, resolveChatImageDisplayUrl } from '@/utils/chatImageStorage';
import PageShell from '@/components/layout/PageShell';
import { GenreChatsSection } from '@/components/discover/GenreChatsSection';
import { genreCommunityMark } from '@/services/genreChatService';
import { ChatMembersPage } from '@/components/chats/ChatMembersPage';
import '@/components/home/thread/thread.css';
import { MessageReactions, ReactionPicker } from '@/components/chat/MessageReactions';
import { ReplyQuote } from '@/components/chat/ReplyQuote';
import { TypingIndicator } from '@/components/chat/TypingIndicator';
import { useChatPresence } from '@/hooks/useChatPresence';
import { useChatReactions } from '@/hooks/useChatReactions';
import {
  quotePreview,
  isChatMuted,
  setChatMuted,
  muteReason,
  restoreUnsentDraft,
  peerLeftNotice,
  getOrCreateDirectChat,
  type QuotedMessage,
} from '@synth/shared';
import { getCurrentUserSettingsPreferences } from '@/services/userSettingsPreferencesService';
import { Reply } from 'lucide-react';
import { cn } from '@/lib/utils';

// Chat Review Message wrapper — renders exactly like EventMessageCard (no chrome/header)
const ChatReviewMessage: React.FC<{
  reviewId: string;
  currentUserId?: string;
  onReviewClick?: (review: ReviewWithEngagement) => void;
  metadata?: { review_text?: string; rating?: number; artist_name?: string; venue_name?: string; custom_message?: string; };
}> = ({ reviewId, currentUserId, onReviewClick, metadata }) => {
  return (
    <div style={{ width: 300 }}>
      <ReviewMessageCard
        reviewId={reviewId}
        currentUserId={currentUserId}
        onReviewClick={onReviewClick}
        customMessage={metadata?.custom_message}
        metadata={metadata}
      />
    </div>
  );
};

// Security: Private chat-images bucket — resolve signed URLs at render time.
const ChatImageMessage: React.FC<{
  imageUrl?: string;
  storagePath?: string;
  alignSelf: string;
}> = ({ imageUrl, storagePath, alignSelf }) => {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    resolveChatImageDisplayUrl(imageUrl, storagePath)
      .catch(() => null)
      .then((url) => {
        if (cancelled) return;
        setSrc(url);
        setFailed(!url);
      });
    return () => {
      cancelled = true;
    };
  }, [imageUrl, storagePath]);

  if (failed) {
    return (
      <div style={{ alignSelf, borderRadius: 12, padding: '10px 14px', fontSize: 14, background: 'var(--neutral-100)', color: 'var(--neutral-600)' }}>
        Photo could not be loaded
      </div>
    );
  }
  if (!src) return null;

  return (
    <div style={{ alignSelf, display: 'inline-block' }}>
      <img
        src={src}
        alt="Shared image"
        onError={() => setFailed(true)}
        style={{
          maxWidth: 280,
          maxHeight: 320,
          borderRadius: 12,
          display: 'block',
          objectFit: 'cover',
        }}
      />
    </div>
  );
};

interface Chat {
  id: string;
  chat_name: string;
  /** Resolved by the shared chat layer (peer name for direct chats, group name for groups). */
  display_name?: string;
  is_group_chat: boolean;
  users: string[]; // Populated by get_user_chats RPC from chat_participants (backward compatibility)
  latest_message_id: string | null;
  latest_message: string | null;
  latest_message_created_at: string | null;
  latest_message_sender_name: string | null;
  group_admin_id: string | null;
  created_at: string;
  updated_at: string;
  unread_count?: number; // Keep for backward compatibility during transition
  has_unread?: boolean;
  // Verified chat fields
  entity_type?: 'event' | 'artist' | 'venue' | 'genre' | 'scene' | null;
  entity_id?: string | null;
  entity_uuid?: string | null;
  is_verified?: boolean;
  member_count?: number; // Computed by get_user_chats RPC from chat_participants
  last_activity_at?: string | null;
  // Event image URL (for group chats)
  event_image_url?: string | null;
  /** Direct-chat peer profile photo from shared chat fetch */
  peer_avatar_url?: string | null;
  /** The other person in a direct chat, also after they left it. */
  peer_id?: string | null;
  peer_left?: boolean;
}

interface Message {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string;
  is_encrypted?: boolean;
  created_at: string;
  sender_name: string;
  sender_avatar: string | null;
  message_type?: 'text' | 'event_share' | 'review_share' | 'system' | 'image';
  shared_event_id?: string | null;
  shared_review_id?: string | null;
  metadata?: any;
  reply_to_id?: string | null;
  reply_to?: QuotedMessage | null;
  author_type?: 'human' | 'ai_scene_guide' | 'system' | null;
  persona_id?: string | null;
  plan_id?: string | null;
  cited_fact_ids?: string[] | null;
  contains_setlist_spoiler?: boolean | null;
}

type MessageActionMenuState = {
  messageId: string;
  x: number;
  y: number;
};

interface User {
  user_id: string;
  name: string;
  avatar_url: string | null;
  bio: string | null;
  account_type?: 'user' | 'creator' | 'business' | 'admin';
}

interface UnifiedChatViewProps {
  currentUserId: string;
  onBack: () => void;
  menuOpen?: boolean;
  onMenuClick?: () => void;
  hideHeader?: boolean;
  onChatSelected?: (isSelected: boolean) => void;
}

// Outlives the component (it unmounts on every tab switch) so returning to chat paints
// instantly while a refresh runs. Memory only, so decrypted text never reaches disk.
const chatViewCache = {
  userId: null as string | null,
  chats: null as Chat[] | null,
  messages: new Map<string, Message[]>(),
  eventImages: new Map<string, string | null>(),
  drafts: {} as Record<string, string>,
};

function getChatViewCache(userId: string) {
  if (chatViewCache.userId !== userId) {
    chatViewCache.userId = userId;
    chatViewCache.chats = null;
    chatViewCache.messages.clear();
    chatViewCache.eventImages.clear();
    chatViewCache.drafts = {};
  }
  return chatViewCache;
}

/** Chat list timestamp: time today, weekday this week, otherwise a short date. */
function formatChatListTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const UnifiedChatView = ({ currentUserId, onBack, menuOpen = false, onMenuClick, hideHeader = false, onChatSelected }: UnifiedChatViewProps) => {
  const COPY_FEEDBACK_MS = 140;
  // Track chat view
  useViewTracking('view', 'chat', { source: 'messages' });

  // Single source of truth for gap above composer safety box
  // Messages end 6px above the safety box (the safety box itself accounts for all its own space)
  const composerReservedSpace = `var(--spacing-grouped, 24px)`;

  const [chats, setChats] = useState<Chat[]>(() => getChatViewCache(currentUserId).chats ?? []);
  const [chatFetchError, setChatFetchError] = useState(false);
  const [selectedChat, setSelectedChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  // One draft per chat: the list stays clickable next to the thread, so a single draft
  // would follow you into the next chat and could be sent to the wrong person.
  const [drafts, setDrafts] = useState<Record<string, string>>(() => getChatViewCache(currentUserId).drafts);
  const newMessage = (selectedChat && drafts[selectedChat.id]) || '';
  const setDraft = (chatId: string, next: (current: string) => string) =>
    setDrafts((prev) => ({ ...prev, [chatId]: next(prev[chatId] ?? '') }));
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [sendFailed, setSendFailed] = useState(false);
  const [messagesFailed, setMessagesFailed] = useState(false);
  /** Message the composer is currently replying to, if any. */
  const [replyTo, setReplyTo] = useState<QuotedMessage | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [showUserSearch, setShowUserSearch] = useState(false);
  // Map of chat_id -> other_user_id for direct chats (to fix Bug 1)
  const [chatToOtherUserMap, setChatToOtherUserMap] = useState<Map<string, string>>(new Map());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUsers, setSelectedUsers] = useState<User[]>([]);
  const [groupName, setGroupName] = useState('');
  const [loading, setLoading] = useState(() => !getChatViewCache(currentUserId).chats);
  const [isFetchingMessages, setIsFetchingMessages] = useState(false);
  const [didLoadMessages, setDidLoadMessages] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [aiGuidesMuted, setAiGuidesMuted] = useState(false);
  const [isEditingGroupName, setIsEditingGroupName] = useState(false);
  const [editedGroupName, setEditedGroupName] = useState('');
const lastAnnouncedMessageIdRef = useRef<string | null>(null);

  // Typing / presence rides Realtime broadcast — no table, works without any migration.
  const { typingUsers, setTyping } = useChatPresence(selectedChat?.id, currentUserId);

  // Reactions need migration 02; the hook returns an empty map until it is applied.
  const { reactions, toggleReaction } = useChatReactions(
    selectedChat?.id,
    currentUserId,
    messages.map((m) => m.id)
  );

  // A reply target from one chat must never follow you into another.
  useEffect(() => {
    setReplyTo(null);
  }, [selectedChat?.id]);

  // Mute state is per (user, chat) and lives in the database, so it has to be
  // read when the thread opens rather than assumed false.
  useEffect(() => {
    if (!selectedChat?.id || !currentUserId) return;
    let cancelled = false;

    setIsMuted(false);
    void isChatMuted(supabase, selectedChat.id, currentUserId).then((muted) => {
      if (!cancelled) setIsMuted(muted);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedChat?.id, currentUserId]);

  // Scene Guide mute is saved per room, so show the saved choice rather than the last room's.
  const guideRoomId = selectedChat?.entity_type === 'genre' ? selectedChat.id : null;
  useEffect(() => {
    setAiGuidesMuted(false);
    if (!guideRoomId) return;
    let cancelled = false;
    void AiSceneGuideMuteService.isMuted(currentUserId, guideRoomId).then((muted) => {
      if (!cancelled) setAiGuidesMuted(muted);
    });
    return () => {
      cancelled = true;
    };
  }, [guideRoomId, currentUserId]);

  // Settings are needed to explain WHY a chat is silent (global switch vs room
  // opt-in vs this chat), not to gate delivery — the trigger decides that.
  useEffect(() => {
    let cancelled = false;
    void getCurrentUserSettingsPreferences().then((prefs) => {
      if (!cancelled && prefs) setNotificationPrefs(prefs);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  /** Starts a reply to `message`, quoting it above the composer. */
  const startReplyTo = useCallback((message: Message) => {
    setReplyTo({
      id: message.id,
      sender_id: message.sender_id,
      sender_name: message.sender_name,
      preview: quotePreview({
        content: message.content,
        message_type: message.message_type || 'text',
      }),
      message_type: message.message_type || 'text',
    });
    document.getElementById('chat-message-input')?.focus();
  }, []);

  // Total unread messages across all chats (for Messages header)
  // Prefer unread_count (message count). Fall back to has_unread (treated as 1) when counts aren't available.
  const unreadMessagesCount = chats.reduce((acc, chat) => {
    if (typeof chat.unread_count === 'number') return acc + chat.unread_count;
    return acc + (chat.has_unread ? 1 : 0);
  }, 0);

  // Event details modal state
  const [eventDetailsOpen, setEventDetailsOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<JamBaseEvent | null>(null);
  const [selectedEventInterested, setSelectedEventInterested] = useState<boolean>(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  
  // Review detail modal state
  const [showReviewDetailModal, setShowReviewDetailModal] = useState(false);
  const [selectedReviewDetail, setSelectedReviewDetail] = useState<UnifiedFeedItem | null>(null);
  const [loadingReviewDetails, setLoadingReviewDetails] = useState(false);
  const [isDeleteChatModalOpen, setIsDeleteChatModalOpen] = useState(false);
  const [chatPendingDeletion, setChatPendingDeletion] = useState<Chat | null>(null);
  const [removeChatError, setRemoveChatError] = useState(false);
  const [reviewDetailData, setReviewDetailData] = useState<{
    photos: string[];
    videos: string[];
    categoryRatings: {
      performance?: number;
      venue?: number;
      overallExperience?: number;
    };
    categoryTexts: {
      performance?: string;
      venue?: string;
      overallExperience?: string;
    };
    moodTags?: string[];
    genreTags?: string[];
    contextTags?: string[];
    venueTags?: string[];
    artistTags?: string[];
    reactionEmoji?: string;
  } | null>(null);
  
  // Track which group chats are event-created
  const [eventCreatedChats, setEventCreatedChats] = useState<Set<string>>(new Set());
  
  // Settings menu state
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  // Backed by chat_participants.notifications_muted and enforced by the
  // notify_chat_message_v2 trigger. Before 2026-08-26 this was local-only state
  // that showed "Muted" and did nothing.
  const [isMuted, setIsMuted] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState<{
    enable_push_notifications?: boolean;
    enable_chat_notifications?: boolean;
    enable_entity_chat_notifications?: boolean;
  } | null>(null);
  const [linkedEvent, setLinkedEvent] = useState<any>(null);
  const [showUsersModal, setShowUsersModal] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [messageActionMenu, setMessageActionMenu] = useState<MessageActionMenuState | null>(null);
  const [selectedMessageActionKey, setSelectedMessageActionKey] = useState<string | null>(null);
  const [copyFeedbackActive, setCopyFeedbackActive] = useState(false);
  const [blockTarget, setBlockTarget] = useState<{ id: string; name: string } | null>(null);
  const [reportMessageTarget, setReportMessageTarget] = useState<{ id: string; title: string } | null>(null);

  // Auto-scroll ref for messages
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const openChatIdRef = useRef<string | null>(null);
  const chatListRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  /** False while reading older messages, so a new one doesn't pull the reader away. */
  const nearBottomRef = useRef(true);
  /** Inline message above the composer; toasts are not drawn on the web app. */
  const [chatNotice, setChatNotice] = useState('');
  /** Same place, for something that worked ("Message copied"). Clears itself. */
  const [chatConfirmation, setChatConfirmation] = useState('');
  const [newChatError, setNewChatError] = useState('');
  const [creatingChat, setCreatingChat] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const messageLongPressTimerRef = useRef<number | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const horizontalSwipeTriggeredRef = useRef(false);

  useEffect(() => {
    if (!chatConfirmation) return;
    const timer = window.setTimeout(() => setChatConfirmation(''), 4000);
    return () => window.clearTimeout(timer);
  }, [chatConfirmation]);

  const scrollMessagesToBottom = useCallback(() => {
    const el = messagesScrollRef.current;
    if (!el) return;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          el.scrollTop = el.scrollHeight;
        });
      });
    });
  }, []);

  const resetSwipeState = () => {
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    horizontalSwipeTriggeredRef.current = false;
  };

  const handleChatTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchStartXRef.current = touch.clientX;
    touchStartYRef.current = touch.clientY;
    horizontalSwipeTriggeredRef.current = false;
  };

  const handleChatTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    const startX = touchStartXRef.current;
    const startY = touchStartYRef.current;
    if (startX === null || startY === null) return;

    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    const isHorizontalSwipe = Math.abs(dx) > Math.abs(dy) && dx > 0;

    if (!isHorizontalSwipe) return;

    if (startX < 24) {
      if (!horizontalSwipeTriggeredRef.current && dx > 90) {
        horizontalSwipeTriggeredRef.current = true;
        setSelectedChat(null);
        window.scrollTo(0, 0);
      }
      event.preventDefault();
    }
  };

  const handleChatTouchEnd = () => {
    resetSwipeState();
  };

  const handleChatTouchCancel = () => {
    resetSwipeState();
  };

  const closeDeleteChatModal = () => {
    setIsDeleteChatModalOpen(false);
    setChatPendingDeletion(null);
  };

  const getHeartUserIds = useCallback((metadata: any): string[] => {
    const raw = metadata?.heart_user_ids;
    if (!Array.isArray(raw)) return [];
    return raw.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
  }, []);

  const setHeartUserIds = useCallback((metadata: any, nextUserIds: string[]) => {
    const base = metadata && typeof metadata === 'object' ? { ...metadata } : {};
    base.heart_user_ids = nextUserIds;
    return base;
  }, []);

  const closeMessageActionMenu = useCallback(() => {
    if (copyFeedbackTimerRef.current != null) {
      window.clearTimeout(copyFeedbackTimerRef.current);
      copyFeedbackTimerRef.current = null;
    }
    setMessageActionMenu(null);
    setSelectedMessageActionKey(null);
    setCopyFeedbackActive(false);
  }, []);

  const openMessageActionMenu = useCallback((messageId: string, x: number, y: number) => {
    setMessageActionMenu({ messageId, x, y });
  }, []);

  const selectedActionMessage = messageActionMenu
    ? messages.find((m) => m.id === messageActionMenu.messageId) ?? null
    : null;
  const selectedActionHasHeart = selectedActionMessage
    ? getHeartUserIds(selectedActionMessage.metadata).includes(currentUserId)
    : false;
  const messageMenuLeft = messageActionMenu
    ? Math.max(
        12,
        Math.min(
          messageActionMenu.x,
          (typeof window !== 'undefined' ? window.innerWidth : 320) - 232
        )
      )
    : 12;
  const messageMenuTop = messageActionMenu
    ? Math.max(
        12,
        Math.min(
          messageActionMenu.y,
          (typeof window !== 'undefined' ? window.innerHeight : 640) - 188
        )
      )
    : 12;

  const copyTextForMessage = useCallback((message: Message): string => {
    if (message.message_type === 'image') return '[Image]';
    if (message.message_type === 'review_share') return message.content?.trim() || '[Shared review]';
    if (message.message_type === 'event_share') return message.content?.trim() || '[Shared event]';
    return message.content?.trim() || '';
  }, []);

  const handleToggleMessageHeart = useCallback(async () => {
    if (!selectedActionMessage) return;
    const existing = getHeartUserIds(selectedActionMessage.metadata);
    const hasHearted = existing.includes(currentUserId);
    const nextHeartUserIds = hasHearted
      ? existing.filter((id) => id !== currentUserId)
      : [...existing, currentUserId];
    const nextMetadata = setHeartUserIds(selectedActionMessage.metadata, nextHeartUserIds);
    const messageId = selectedActionMessage.id;

    setMessages((prev) =>
      prev.map((msg) => (msg.id === messageId ? { ...msg, metadata: nextMetadata } : msg))
    );
    closeMessageActionMenu();

    // Must go through the RPC: messages_update_policy is sender_id = auth.uid(), so a
    // direct update can only ever heart your own messages. The function checks chat
    // participation and toggles atomically. See
    // supabase/chat-hearts-2026-09-02/01_toggle_message_heart.REVIEW.sql
    const { error } = await supabase.rpc('toggle_message_heart', {
      p_message_id: messageId,
    });

    if (error) {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === messageId
            ? { ...msg, metadata: setHeartUserIds(msg.metadata, existing) }
            : msg
        )
      );
      setChatNotice('Could not add your reaction. Please try again.');
    }
  }, [selectedActionMessage, getHeartUserIds, currentUserId, setHeartUserIds, closeMessageActionMenu]);

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    const chatId = openChatIdRef.current;
    const ok = await toggleReaction(messageId, emoji);
    if (openChatIdRef.current !== chatId) return;
    setChatNotice(ok ? '' : 'Could not add your reaction. Please try again.');
  };

  const handleCopyMessage = useCallback(async () => {
    if (!selectedActionMessage) return;
    const text = copyTextForMessage(selectedActionMessage);
    if (!text) return;
    setSelectedMessageActionKey('copy');
    setCopyFeedbackActive(true);
    try {
      await navigator.clipboard.writeText(text);
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        copyFeedbackTimerRef.current = null;
        closeMessageActionMenu();
        setChatNotice('');
        setChatConfirmation('Message copied.');
      }, COPY_FEEDBACK_MS);
    } catch {
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        copyFeedbackTimerRef.current = null;
        closeMessageActionMenu();
        setChatNotice('Could not copy this message.');
      }, COPY_FEEDBACK_MS);
    }
  }, [selectedActionMessage, copyTextForMessage, closeMessageActionMenu]);

  const handleReportMessage = useCallback(() => {
    const message = selectedActionMessage;
    closeMessageActionMenu();
    if (!message) return;

    const title = message.message_type === 'image'
      ? 'Image message'
      : message.content?.trim()
        ? message.content.trim().slice(0, 120)
        : 'Chat message';
    setReportMessageTarget({ id: message.id, title });
  }, [closeMessageActionMenu, selectedActionMessage]);

  const runMessageAction = useCallback((actionKey: string, action: () => void | Promise<void>) => {
    setSelectedMessageActionKey(actionKey);
    void action();
  }, []);

  useEffect(() => {
    if (!messageActionMenu) return;
    const onPointerDown = () => closeMessageActionMenu();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeMessageActionMenu();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [messageActionMenu, closeMessageActionMenu]);

  useEffect(() => {
    if (!isDeleteChatModalOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDeleteChatModal();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDeleteChatModalOpen]);

  useEffect(() => {
    fetchChats();
    fetchUsers();
  }, [currentUserId]);

  useEffect(() => {
    console.log('🔍 users changed:', users);
    console.log('🔍 users length:', users.length);
  }, [users]);

  useEffect(() => {
    console.log('🔍 selectedChat changed:', selectedChat);
    console.log('🔍 selectedChat exists:', !!selectedChat);
    console.log('🔍 selectedChat id:', selectedChat?.id);
    // Notify parent when chat selection changes
    if (onChatSelected) {
      onChatSelected(!!selectedChat);
    }
  }, [selectedChat, onChatSelected]);

  useEffect(() => {
    openChatIdRef.current = selectedChat?.id ?? null;
    nearBottomRef.current = true;
    setChatNotice('');
    setChatConfirmation('');
    setLinkedEvent(null);
    if (selectedChat) {
      setDidLoadMessages(false);
      setMessagesFailed(false);
      setSendFailed(false);
      setMessages(getChatViewCache(currentUserId).messages.get(selectedChat.id) ?? []);
      fetchMessages(selectedChat.id);
      if (selectedChat.is_group_chat) fetchLinkedEvent(selectedChat.id);
      // Mark messages as read when chat is opened
      markChatAsRead(selectedChat.id);
    }
  }, [selectedChat]);

  useEffect(() => {
    if (!selectedChat) return;
    if (!didLoadMessages) return;
    scrollMessagesToBottom();
  }, [didLoadMessages, selectedChat?.id, scrollMessagesToBottom]);

  // Both realtime channels fire for one message; refresh the list once.
  const scheduleChatListRefresh = () => {
    if (chatListRefreshTimer.current) clearTimeout(chatListRefreshTimer.current);
    chatListRefreshTimer.current = setTimeout(() => void fetchChats(), 250);
  };

  useEffect(() => {
    getChatViewCache(currentUserId).drafts = drafts;
  }, [drafts, currentUserId]);

  // Keep the cache current, including local changes such as marking a chat read.
  useEffect(() => {
    if (!loading && !chatFetchError) getChatViewCache(currentUserId).chats = chats;
  }, [chats, loading, chatFetchError, currentUserId]);

  // Real-time subscription for messages in selected chat
  useEffect(() => {
    if (!selectedChat) return;

    const channel = supabase
      .channel(`chat-messages-${selectedChat.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `chat_id=eq.${selectedChat.id}`
        },
        async (payload) => {
          console.log('📨 Real-time message update:', payload);
          
          // Small delay for INSERT events to ensure database transaction is fully committed
          // This is especially important for event_share messages with metadata
          if (payload.eventType === 'INSERT') {
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          
          // Refresh messages when new ones arrive
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE' || payload.eventType === 'DELETE') {
            fetchMessages(selectedChat.id);
            // Read as it arrives, otherwise the open chat counts as unread.
            const fromSomeoneElse = payload.eventType === 'INSERT' && (payload.new as { sender_id?: string }).sender_id !== currentUserId;
            if (fromSomeoneElse && document.visibilityState === 'visible') await markChatAsRead(selectedChat.id);
            // Refresh chat list to update latest message
            scheduleChatListRefresh();
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('✅ Subscribed to messages for chat:', selectedChat.id);
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Error subscribing to messages');
        }
      });

    // Messages that arrived while the tab was in the background are read on return.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void markChatAsRead(selectedChat.id);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
  }, [selectedChat?.id]);

  // Real-time subscription for chat list updates
  useEffect(() => {
    if (!currentUserId) return;

    const channel = supabase
      .channel('chat-list-updates')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chats'
        },
        (payload) => {
          console.log('💬 Real-time chat update:', payload);
          // Check if this chat involves the current user
          const newChat = payload.new as any;
          const oldChat = payload.old as any;
          const chatUsers = (newChat?.users || oldChat?.users || []) as string[];
          if (Array.isArray(chatUsers) && chatUsers.includes(currentUserId)) {
            // Refresh chat list when user's chats change
            fetchChats();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages'
        },
        (payload) => {
          console.log('📨 New message in any chat:', payload);
          // Refresh chat list to update latest message timestamps
          // This will be handled by the get_user_chats function which updates latest_message fields
          scheduleChatListRefresh();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('✅ Subscribed to chat list updates');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('❌ Error subscribing to chat list');
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  // Fetch users when user search modal opens
  useEffect(() => {
    setNewChatError('');
    if (showUserSearch) {
      fetchUsers();
    }
  }, [showUserSearch]);

  // Event handlers
  const handleEventClick = async (event: JamBaseEvent) => {
    setSelectedEvent(event);
    
    // Check if user is interested in this event
    try {
      const interested = await UserEventService.isUserInterested(currentUserId, event.id);
      setSelectedEventInterested(interested);
    } catch (error) {
      console.error('Error checking interest:', error);
      setSelectedEventInterested(false);
    }
    
    setEventDetailsOpen(true);
  };

  const handleInterestToggle = async (eventId: string, interested: boolean) => {
    try {
      await UserEventService.setEventInterest(currentUserId, eventId, interested);
      setSelectedEventInterested(interested);
      setRefreshTrigger(prev => prev + 1);
      
      } catch (error) {
      console.error('Error toggling interest:', error);
      }
  };

  const handleReviewClick = async (review: ReviewWithEngagement) => {
    // Fetch author information first
    let authorName = 'User';
    let authorAvatar: string | undefined = undefined;
    
    if (review.user_id) {
      try {
        const { data: userData, error: userError } = await supabase
          .from('users')
          .select('user_id, name, avatar_url')
          .eq('user_id', review.user_id)
          .maybeSingle();
        
        if (!userError && userData) {
          authorName = userData.name || 'User';
          authorAvatar = userData.avatar_url || undefined;
        }
      } catch (error) {
        console.error('Error fetching author information:', error);
        // Continue with default values if fetch fails
      }
    }
    
    // Convert ReviewWithEngagement to UnifiedFeedItem format for the modal
    const reviewItem: UnifiedFeedItem = {
      id: review.id,
      type: 'review',
      review_id: review.id,
      title: review.artist_name && review.venue_name 
        ? `${review.artist_name} at ${review.venue_name}`
        : review.artist_name || review.venue_name || 'Concert Review',
      content: review.review_text || '',
      author: {
        id: review.user_id,
        name: authorName,
        avatar_url: authorAvatar
      },
      created_at: review.created_at,
      rating: review.rating,
      photos: review.photos || [],
      likes_count: review.likes_count || 0,
      comments_count: review.comments_count || 0,
      shares_count: review.shares_count || 0,
      is_liked: review.is_liked_by_user || false,
      event_info: {
        artist_name: review.artist_name,
        venue_name: review.venue_name,
        artist_id: review.artist_id,
        venue_id: review.venue_id
      },
      relevance_score: 0
    };

    setSelectedReviewDetail(reviewItem);
    setShowReviewDetailModal(true);
    setLoadingReviewDetails(true);
    setReviewDetailData(null);

      // Fetch full review details using the 5-category rating system
      try {
        const { data, error } = await (supabase as any)
          .from('reviews')
          .select(`
            photos,
            videos,
            artist_performance_rating,
            production_rating,
            venue_rating,
            venue_rating,
            location_rating,
            value_rating,
            artist_performance_feedback,
            production_feedback,
            venue_feedback,
            location_feedback,
            value_feedback,
            mood_tags,
            genre_tags,
            context_tags,
            venue_tags,
            artist_tags,
            review_text
          `)
        .eq('id', review.id)
        .maybeSingle();

      if (error) {
        console.error('Error fetching review details:', error);
        setReviewDetailData(null);
        setLoadingReviewDetails(false);
        return;
      }

      if (data) {
        setReviewDetailData({
          photos: Array.isArray(data.photos) ? data.photos : [],
          videos: Array.isArray(data.videos) ? data.videos : [],
          categoryRatings: {
            performance: typeof data.performance_rating === 'number' ? data.performance_rating : undefined,
            venue: typeof data.venue_rating === 'number' ? data.venue_rating : undefined,
            overallExperience: typeof data.overall_experience_rating === 'number' ? data.overall_experience_rating : undefined,
          },
          categoryTexts: {
            performance: data.performance_review_text || undefined,
            venue: data.venue_review_text || undefined,
            overallExperience: data.overall_experience_review_text || undefined,
          },
          moodTags: Array.isArray(data.mood_tags) && data.mood_tags.length > 0 ? data.mood_tags : undefined,
          genreTags: Array.isArray(data.genre_tags) && data.genre_tags.length > 0 ? data.genre_tags : undefined,
          contextTags: Array.isArray(data.context_tags) && data.context_tags.length > 0 ? data.context_tags : undefined,
          venueTags: Array.isArray(data.venue_tags) && data.venue_tags.length > 0 ? data.venue_tags : undefined,
          artistTags: Array.isArray(data.artist_tags) && data.artist_tags.length > 0 ? data.artist_tags : undefined,
          reactionEmoji: data.reaction_emoji || undefined,
        });
      }
    } catch (error) {
      console.error('Error fetching review details:', error);
      setReviewDetailData(null);
    } finally {
      setLoadingReviewDetails(false);
    }
  };

  const handleAttendanceToggle = async (eventId: string, attended: boolean) => {
    try {
      await UserEventService.markUserAttendance(currentUserId, eventId, attended);
      
      } catch (error) {
      console.error('Error toggling attendance:', error);
      }
  };

  const fetchChats = async (): Promise<Chat[] | null> => {
    try {
      // Together, so the list paints once with its final unread order.
      const [{ data, error }, { data: unreadRows, error: unreadError }] = await Promise.all([
        fetchUserChats(currentUserId),
        (supabase as any).rpc('get_my_chat_unread_counts'),
      ]);

      if (error) {
        console.error('Error fetching chats:', error);
        setChatFetchError(true);
        setLoading(false);
        return null;
      }
      if (unreadError) console.error('Error fetching unread counts:', unreadError);

      const unreadByChat = new Map<string, number>(
        ((unreadRows || []) as Array<{ chat_id: string; unread_count: number }>).map(r => [r.chat_id, Number(r.unread_count)])
      );
      const chatsWithUnread = (data || []).map(chat => {
        const unreadCount = unreadByChat.get(chat.id) ?? 0;
        return { ...chat, has_unread: unreadCount > 0, unread_count: unreadCount };
      });

      // Sort: unread messages first, then by latest message time
      const sortedChats = chatsWithUnread.sort((a, b) => {
        // First sort by has_unread (unread first)
        if (a.has_unread && !b.has_unread) return -1;
        if (!a.has_unread && b.has_unread) return 1;

        // Then sort by latest message time
        const aTime = a.latest_message_created_at ? new Date(a.latest_message_created_at).getTime() : 0;
        const bTime = b.latest_message_created_at ? new Date(b.latest_message_created_at).getTime() : 0;
        return bTime - aTime; // Descending order
      });

      const eventImages = getChatViewCache(currentUserId).eventImages;

      // Ensure all required fields are present
      const normalizedChats: Chat[] = sortedChats.map(chat => {
        const chatAny = chat as any;
        return {
        ...chat,
        latest_message_id: chat.latest_message_id ?? null,
        latest_message: chat.latest_message ?? null,
        latest_message_created_at: chat.latest_message_created_at ?? null,
        latest_message_sender_name: chat.latest_message_sender_name ?? null,
        group_admin_id: chat.group_admin_id ?? null,
          member_count: chatAny.member_count ?? null, // member_count from RPC
          event_image_url: eventImages.get(chat.id) ?? null,
        created_at: chat.created_at ?? new Date().toISOString(),
        updated_at: chat.updated_at ?? new Date().toISOString(),
        };
      });

      setChatFetchError(false);
      setChats(normalizedChats);
      setLoading(false);

      // Build map of chat_id -> other_user_id for direct chats (Bug 1 fix)
      const chatToUserMap = new Map<string, string>();
      normalizedChats.forEach(chat => {
        const otherUserId = chat.is_group_chat ? undefined : chat.peer_id ?? chat.users.find(id => id !== currentUserId);
        if (otherUserId) chatToUserMap.set(chat.id, otherUserId);
      });
      setChatToOtherUserMap(chatToUserMap);

      // Images and extra profiles fill in after the list is on screen.
      void loadEventChatImages(normalizedChats);
      void loadDirectChatProfiles([...chatToUserMap.values()]);

      return normalizedChats;
    } catch (error) {
      console.error('Error fetching chats:', error);
      setLoading(false);
      return null;
    }
  };

  // Event group chats show the artist's image. Looked up once per chat per session.
  const loadEventChatImages = async (list: Chat[]) => {
    const eventImages = getChatViewCache(currentUserId).eventImages;
    const eventChats = list.filter(c => c.is_group_chat && c.entity_type === 'event' && c.entity_uuid && !eventImages.has(c.id));
    if (eventChats.length === 0) return;

    const { data: events, error: eventsError } = await supabase
      .from('events')
      .select('id, artist_id')
      .in('id', eventChats.map(c => c.entity_uuid as string));
    if (eventsError) return;

    const artistUuids = [...new Set((events || []).map(e => e.artist_id).filter(Boolean) as string[])];
    const { data: artists, error: artistsError } = artistUuids.length > 0
      ? await supabase.from('artists').select('id, image_url').in('id', artistUuids)
      : { data: [], error: null };
    if (artistsError) return;

    const imageByArtist = new Map((artists || []).map(a => [a.id, a.image_url]));
    const artistByEvent = new Map((events || []).map(e => [e.id, e.artist_id]));
    eventChats.forEach(c => {
      const artistId = artistByEvent.get(c.entity_uuid as string);
      eventImages.set(c.id, (artistId && imageByArtist.get(artistId)) || null);
    });
    setChats(prev => prev.map(c => (eventImages.get(c.id) ? { ...c, event_image_url: eventImages.get(c.id) } : c)));
  };

  // Fetch profiles for direct chat users if not already in users state
  const loadDirectChatProfiles = async (userIds: string[]) => {
    const userIdsToFetch = userIds.filter(userId => !users.some(u => u.user_id === userId));
    if (userIdsToFetch.length === 0) return;

    const { data: profiles } = await supabase
      .from('users')
      .select('user_id, name, avatar_url, bio')
      .in('user_id', userIdsToFetch);

    if (profiles && profiles.length > 0) {
      // Add to users state if not already present
      setUsers(prev => {
        const existingIds = new Set(prev.map(u => u.user_id));
        const newUsers = profiles.filter(p => !existingIds.has(p.user_id));
        return [...prev, ...newUsers];
      });
    }
  };

  const fetchUsers = async () => {
    try {
      console.log('🔍 Current user ID:', currentUserId);
      console.log('🔍 User ID type:', typeof currentUserId);
      
      // Use FriendsService to get friends (deduplicated)
      const friendsList = await FriendsService.getFriends(currentUserId);

      console.log('✅ Friends fetched successfully:', friendsList);
      console.log('✅ Number of friends:', friendsList.length);
      // Keep direct-chat peers that loaded first; they may not be friends.
      setUsers(prev => {
        const friendIds = new Set(friendsList.map(f => f.user_id));
        return [...friendsList, ...prev.filter(u => !friendIds.has(u.user_id))];
      });
    } catch (error) {
      console.error('Error fetching friends:', error);
      setUsers([]);
    }
  };

  const fetchMessages = async (chatId: string) => {
    try {
      setIsFetchingMessages(true);
      setLiveAnnouncement('Loading messages…');

      // Query, decryption, event_shares fallback and message_type derivation all live
      // in @synth/shared so this screen and the mobile thread stay in step.
      const { data, error } = await fetchChatMessages(chatId, currentUserId);
      if (!error) getChatViewCache(currentUserId).messages.set(chatId, data);
      // The user moved to another chat while this was loading.
      if (openChatIdRef.current !== chatId) return;
      setMessagesFailed(!!error);
      if (error) {
        setLiveAnnouncement('Failed to load messages.');
        return;
      }

      setMessages(data);
      setLiveAnnouncement('Messages loaded.');
    } catch (error) {
      console.error('Error fetching messages:', error);
      if (openChatIdRef.current === chatId) setMessagesFailed(true);
      setLiveAnnouncement('Failed to load messages.');
    } finally {
      if (openChatIdRef.current === chatId) {
        setDidLoadMessages(true);
        setIsFetchingMessages(false);
      }
    }
  };
  
  // Auto-scroll when messages change
  useEffect(() => {
    if (!selectedChat) return;
    if (messages.length === 0) return;
    if (!nearBottomRef.current && messages[messages.length - 1].sender_id !== currentUserId) return;
    scrollMessagesToBottom();
  }, [messages.length, selectedChat?.id, scrollMessagesToBottom]);

  // Polite announcements when new messages arrive
  useEffect(() => {
    if (!selectedChat) return;
    if (messages.length === 0) return;

    const last = messages[messages.length - 1];
    if (!last?.id) return;

    // Avoid announcing the same message repeatedly
    if (lastAnnouncedMessageIdRef.current === last.id) return;
    lastAnnouncedMessageIdRef.current = last.id;

    // Avoid announcing the user's own sent message (toast already covers it)
    if (last.sender_id === currentUserId) return;

    // Keep the announcement short to reduce verbosity
    const preview = (last.content || '').trim().slice(0, 80);
    setLiveAnnouncement(`${last.sender_name}: ${preview || 'New message'}`);
  }, [messages, selectedChat, currentUserId]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedChat) return;
    const chatId = selectedChat.id;
    const showPhotoFailed = () => {
      // Don't show it in a different chat opened meanwhile.
      if (openChatIdRef.current === chatId) setChatNotice('Photo not sent. Please try again.');
    };
    setChatNotice('');
    // Reset so the same file can be re-selected
    e.target.value = '';

    const MAX_MB = 8;
    if (file.size > MAX_MB * 1024 * 1024) {
      setChatNotice(`Photo not sent. Photos must be under ${MAX_MB}MB.`);
      return;
    }

    setIsUploadingImage(true);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg';
      const fileName = buildChatImageStoragePath(currentUserId, ext);
      const { data, error } = await supabase.storage
        .from('chat-images')
        .upload(fileName, file, { contentType: file.type, upsert: false });

      if (error || !data) {
        console.error('[chat] image upload:', error);
        showPhotoFailed();
        return;
      }

      // Security: Bucket is private — store path + short-lived signed URL in metadata.
      const { data: signedData, error: signError } = await supabase.storage
        .from('chat-images')
        .createSignedUrl(data.path, 60 * 60);

      if (signError || !signedData?.signedUrl) {
        console.error('[chat] signed URL:', signError);
        showPhotoFailed();
        return;
      }

      const { error: msgError } = await supabase.from('messages').insert({
        chat_id: selectedChat.id,
        sender_id: currentUserId,
        content: '[Image]',
        message_type: 'image',
        is_encrypted: false,
        metadata: { storage_path: data.path, image_url: signedData.signedUrl },
      });

      if (!msgError) {
        await supabase.from('chats').update({ updated_at: new Date().toISOString() }).eq('id', selectedChat.id);
        await fetchMessages(selectedChat.id);
      } else {
        console.error('[chat] insert image message:', msgError);
        showPhotoFailed();
      }
    } catch (err) {
      console.error('[chat] handleImageUpload:', err);
      showPhotoFailed();
    } finally {
      setIsUploadingImage(false);
    }
  };

  const sendMessage = async () => {
    // Track message send will be added after message is sent successfully
    if (!newMessage.trim() || !selectedChat) return;

    const messageText = newMessage.trim();
    const quoted = replyTo;
    const replyToId = quoted?.id ?? null;
    const chatId = selectedChat.id;
    setDraft(chatId, () => '');
    setReplyTo(null);
    setSendFailed(false);
    const onFailed = () => {
      if (!mountedRef.current) {
        // Messages was closed meanwhile: leave the text where the next visit picks it up.
        const cache = getChatViewCache(currentUserId);
        cache.drafts = { ...cache.drafts, [chatId]: restoreUnsentDraft(messageText, cache.drafts[chatId] ?? '') };
        return;
      }
      setDraft(chatId, (typedSince) => restoreUnsentDraft(messageText, typedSince));
      // The reply and the error belong to this chat, not one opened meanwhile.
      if (openChatIdRef.current !== chatId) return;
      setReplyTo((current) => current ?? quoted);
      setSendFailed(true);
    };
    // Stop the other side showing "typing…" the moment the message lands.
    setTyping(false);

    try {
      // Encrypt and send message
      const { data, error } = await sendEncryptedMessage(
        selectedChat.id,
        currentUserId,
        messageText,
        replyToId
      );

      if (error) {
        console.error('Error sending message:', error);
        onFailed();
        return;
      }

      // Real-time subscription will automatically update messages
      // But we can also manually refresh to ensure immediate update
      fetchMessages(selectedChat.id);
      // Also refresh chat list to update latest message immediately
      fetchChats();
      
      // Track message send
      try {
        const otherUserId = selectedChat.users?.find((id: string) => id !== currentUserId);
        trackInteraction.click('user', otherUserId || selectedChat.id, {
          action: 'send_message',
          message_length: messageText.length,
          is_group_chat: selectedChat.is_group_chat,
          source: 'chat'
        }, otherUserId || undefined);
      } catch (error) {
        console.error('Error tracking message send:', error);
      }
      
      } catch (error) {
      console.error('Error sending message:', error);
      onFailed();
      }
  };

  const createDirectChat = async (userId: string) => {
    try {
      // Validate inputs
      if (!currentUserId || !userId) {
        console.error('Missing user IDs:', { currentUserId, userId });
        return;
      }

      // Validate UUID format
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(currentUserId) || !uuidRegex.test(userId)) {
        console.error('Invalid UUID format:', { currentUserId, userId });
        return;
      }

      console.log('Creating direct chat between:', currentUserId, 'and', userId);
      
      // First check if this user is actually a friend
      const isFriend = users.some(user => user.user_id === userId);
      if (!isFriend) {
        return;
      }
      
      // Use the database function to create or get existing direct chat
      const { data: chatId, error } = await supabase.rpc('create_direct_chat', {
        user1_id: currentUserId,
        user2_id: userId
      });

      if (error) {
        console.error('❌ Error creating direct chat:', error);
        console.error('Error details:', {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
          ...((error as any).status ? { status: (error as any).status } : {})
        });
        
        setNewChatError(
          error.message?.includes('dm_restricted')
            ? 'This person only accepts messages from friends.'
            : 'Could not start the chat. Please try again.'
        );
        return;
      }

      // Refresh chats and open the created/existing chat
      const updatedChats = await fetchChats();
      setShowUserSearch(false);
      setSelectedUsers([]);
      setSearchQuery('');
      const createdChat = updatedChats?.find(c => c.id === chatId) || null;
      if (createdChat) {
        setSelectedChat(createdChat);
      } else {
        // If the list hasn't refreshed yet for any reason, at least force a refresh and keep UX moving.
        fetchChats();
      }
      
      } catch (error) {
      console.error('Error creating direct chat:', error);
      setNewChatError('Could not start the chat. Please try again.');
      }
  };

  // The list row is refetched after every message, so it knows first when the other person has left.
  const peerLeft = Boolean((chats.find((c) => c.id === selectedChat?.id) ?? selectedChat)?.peer_left);

  /** A fresh chat with someone who removed this one; what was typed comes along. */
  const restartDirectChat = async () => {
    if (!selectedChat) return;
    const from = selectedChat.id;
    const unsent = newMessage;
    setChatNotice('');
    setCreatingChat(true);
    const { chatId, error } = await getOrCreateDirectChat(supabase as any, currentUserId, getOtherUserId(selectedChat));
    const fresh = chatId ? (await fetchChats())?.find((c) => c.id === chatId) : undefined;
    setCreatingChat(false);
    if (fresh && unsent.trim()) {
      setDraft(fresh.id, (typed) => restoreUnsentDraft(unsent, typed));
      setDraft(from, () => '');
    }
    if (openChatIdRef.current !== from) return;
    if (fresh) setSelectedChat(fresh);
    else {
      setChatNotice(
        error?.includes('dm_restricted')
          ? 'This person only accepts messages from friends.'
          : 'Could not start the chat. Please try again.'
      );
    }
  };

  const createGroupChat = async (autoGeneratedName?: string): Promise<string | null> => {
    const groupNameToUse = groupName.trim() || autoGeneratedName || selectedUsers.map(u => u.name).join(', ');
    
    if (selectedUsers.length < 2) {
      return null;
    }

    // Validate all selected users are regular users (not artists/venues)
    const invalidUsers = selectedUsers.filter(user => 
      user.account_type && user.account_type !== 'user' && user.account_type !== 'admin'
    );
    if (invalidUsers.length > 0) {
      setNewChatError('Artists and venues cannot be in group chats. Remove them to create a group.');
      return null;
    }

    try {
      const userIds = selectedUsers.map(user => user.user_id);
      
      const { data: chatId, error } = await supabase.rpc('create_group_chat', {
        chat_name: groupNameToUse,
        user_ids: userIds,
        admin_id: currentUserId
      });

      if (error) {
        console.error('Error creating group chat:', error);
        setNewChatError('Could not create the group chat. Please try again.');
        return null;
      }

      setGroupName('');
      setSelectedUsers([]);
      setShowUserSearch(false);
      
      const updatedChats = await fetchChats();
      if (updatedChats && chatId) {
        const newChat = updatedChats.find(c => c.id === chatId);
        if (newChat) {
          setSelectedChat(newChat);
        }
      }
      
      return chatId;
      } catch (error) {
      console.error('Error creating group chat:', error);
      setNewChatError('Could not create the group chat. Please try again.');
      return null;
      }
  };

  const addUserToGroup = (user: User) => {
    setNewChatError('');
    // Check if this user is actually a friend
    const isFriend = users.some(u => u.user_id === user.user_id);
    if (!isFriend) {
      return;
    }
    
    // When adding 2nd+ user (building a group), only regular users allowed - artists/venues can't be in groups
    const isBuildingGroup = selectedUsers.length >= 1;
    if (isBuildingGroup) {
      const canAddToGroup = !user.account_type || user.account_type === 'user' || user.account_type === 'admin';
      if (!canAddToGroup) {
        setNewChatError('Artists and venues cannot be added to group chats.');
        return;
      }
      // Validate existing selection - if first user is artist/venue, block adding more
      const hasInvalidExisting = selectedUsers.some(
        u => u.account_type && u.account_type !== 'user' && u.account_type !== 'admin'
      );
      if (hasInvalidExisting) {
        setNewChatError('Artists and venues cannot be in group chats. Remove them to create a group.');
        return;
      }
    }
    
    if (!selectedUsers.find(u => u.user_id === user.user_id)) {
      setSelectedUsers([...selectedUsers, user]);
    }
  };

  const removeUserFromGroup = (userId: string) => {
    setNewChatError('');
    setSelectedUsers(selectedUsers.filter(u => u.user_id !== userId));
  };

  // Remove the clearAllMockChats function - we don't want mock chats

  // Filter users by search. For group chats we validate account_type at create time.
  const filteredUsers = users.filter(user =>
    user.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const getOtherUserId = (chat: Chat) => {
    if (chat.is_group_chat) {
      return '';
    }

    if (chat.peer_id) return chat.peer_id;

    const mappedUserId = chatToOtherUserMap.get(chat.id);
    if (mappedUserId) {
      return mappedUserId;
    }

    if (!Array.isArray(chat.users)) {
      return '';
    }

    return chat.users.find(id => id !== currentUserId) || '';
  };

  // Strip a legacy " Group Chat" suffix some rows still carry. Display polish only.
  const stripGroupSuffix = (name: string) => name.replace(/\s+Group\s+Chat\s*$/, '');

  const getChatDisplayName = (chat: Chat) => {
    // The shared chat layer already resolved this from a batched peer lookup, and
    // mobile renders the same value. Prefer it so the two platforms cannot disagree;
    // the local resolution below stays as a fallback for chats fetched elsewhere.
    const shared = typeof chat.display_name === 'string' ? chat.display_name.trim() : '';
    if (shared) return chat.is_group_chat ? stripGroupSuffix(shared) : shared;

    if (chat.is_group_chat) {
      return stripGroupSuffix(chat.chat_name || 'Group Chat');
    }

    // For direct chats, find the specific other user for this chat (Bug 1 fix)
    const otherUserId = getOtherUserId(chat);
    if (!otherUserId) {
      const raw = typeof chat.chat_name === 'string' ? chat.chat_name.trim() : '';
      if (raw && raw.toLowerCase() !== 'direct chat') return raw;
      return 'Unknown User';
    }

    const otherUser = users.find(u => u.user_id === otherUserId);
    return otherUser?.name || 'Unknown User';
  };

  // Check if a group chat is event-created by looking for event_groups relationship
  // NOTE: event_groups table does not exist in 3NF schema - return false immediately
  const isEventCreatedGroupChat = async (chatId: string): Promise<boolean> => {
    // event_groups table doesn't exist in 3NF schema - feature not available
    return false;
    
    // Disabled code - event_groups table removed in 3NF consolidation
    /*
    try {
      const { data, error } = await supabase
        .from('event_groups')
        .select('id')
        .eq('chat_id', chatId)
        .maybeSingle();
      
      // If we get a 406 or other error, just return false (not an event group)
      if (error) {
        // 406 Not Acceptable usually means RLS or table doesn't exist
        if (error.code === 'PGRST116' || error.code === '42P01') {
          return false;
        }
        console.warn('Error checking if chat is event-created:', error);
        return false;
      }
      
      return !!data;
    } catch (error) {
      // Silently fail - not an event group
      return false;
    }
    */
  };

  const getChatAvatar = (chat: Chat) => {
    if (chat.is_group_chat) {
      // For group chats, use event image if available (same logic as home feed)
      const imageUrl = chat.event_image_url;
      console.log('🔍 getChatAvatar for group chat:', {
        chatId: chat.id,
        chatName: chat.chat_name,
        event_image_url: imageUrl,
        entity_type: chat.entity_type,
        entity_uuid: chat.entity_uuid
      });
      return imageUrl || null;
    }

    // Prefer avatar from the chat fetch so list rows don't depend on friends state
    if (chat.peer_avatar_url) {
      return chat.peer_avatar_url;
    }
    
    // For direct chats, find the specific other user for this chat (Bug 1 fix)
    const otherUserId = getOtherUserId(chat);
    if (!otherUserId) {
      return null;
    }
    
    const otherUser = users.find(u => u.user_id === otherUserId);
    return otherUser?.avatar_url || null;
  };

  // Mark chat messages as read when chat is opened
  const markChatAsRead = async (chatId: string) => {
    try {
      // Use RPC function to update last_read_at (avoids RLS recursion issues)
      const { error } = await supabase
        .rpc('mark_chat_as_read', { p_chat_id: chatId });
      
      if (error) {
        console.error('Error updating last_read_at:', error);
        return;
      }

      // Update has_unread to false for this chat in local state
      setChats(prev => prev.map(chat => 
        chat.id === chatId ? { ...chat, has_unread: false, unread_count: 0 } : chat
      ));

      // Update iOS badge count after marking chat as read
      const { BadgeService } = await import('@/services/badgeService');
      await BadgeService.updateBadgeCount();
    } catch (error) {
      console.error('Error marking chat as read:', error);
    }
  };

  // Format timestamp to show "today", "yesterday", or date
  const formatChatTimestamp = (timestamp: string | null): string => {
    if (!timestamp) return '';
    
    const messageDate = parseISO(timestamp);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const messageDateOnly = new Date(messageDate.getFullYear(), messageDate.getMonth(), messageDate.getDate());
    
    if (messageDateOnly.getTime() === today.getTime()) {
      // Today - show time only
      return format(messageDate, 'h:mm a');
    } else if (messageDateOnly.getTime() === yesterday.getTime()) {
      // Yesterday - show "Yesterday" and time
      return `Yesterday ${format(messageDate, 'h:mm a')}`;
    } else {
      // Older - show date and time
      const daysDiff = Math.floor((today.getTime() - messageDateOnly.getTime()) / (1000 * 60 * 60 * 24));
      if (daysDiff < 7) {
        // Within a week - show day name and time
        return `${format(messageDate, 'EEEE')} ${format(messageDate, 'h:mm a')}`;
      } else {
        // Older - show date and time
        return format(messageDate, 'MMM d, h:mm a');
      }
    }
  };

  // Settings menu functions
  const fetchLinkedEvent = async (chatId: string) => {
    // NOTE: event_groups table does not exist in 3NF schema - feature not available
    // Check if chat has a shared_event_id in messages instead
    try {
      // Try to get event ID from messages table (for event shares)
      // Check both shared_event_id and metadata.event_id (fallback for FK constraint issues)
      const { data: messageData, error: messageError } = await supabase
        .from('messages')
        .select('shared_event_id, metadata')
        .eq('chat_id', chatId)
        .eq('message_type', 'event_share')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      // Get event ID from shared_event_id or metadata fallback
      const eventId = messageData?.shared_event_id || (messageData?.metadata as any)?.event_id;

      if (!messageError && eventId) {
        // Fetch full event data from helper view to get normalized artist/venue names
        const { data: eventData, error: eventError } = await supabase
          .from('events_with_artist_venue')
          .select('id, title, event_date, images, artist_name_normalized, venue_name_normalized')
          .eq('id', eventId)
          .maybeSingle();

        if (!eventError && eventData) {
          // Map normalized column names for backward compatibility
          if (openChatIdRef.current !== chatId) return;
          setLinkedEvent({
            ...eventData,
            artist_name: (eventData as any).artist_name_normalized,
            venue_name: (eventData as any).venue_name_normalized
          });
          return;
        }
      }
    } catch (error) {
      // Silently handle - event groups feature not available in 3NF schema
    }
    
    // Original event_groups query - disabled as table doesn't exist in 3NF
    /*
    try {
      const { data, error } = await supabase
        .from('event_groups')
        .select(`
          event_id,
          events!inner(
            id,
            title,
            artist_name,
            venue_name,
            event_date,
            poster_image_url
          )
        `)
        .eq('chat_id', chatId)
        .single();

      if (!error && data) {
        setLinkedEvent(data.events);
      }
    } catch (error) {
      console.error('Error fetching linked event:', error);
    }
    */
  };

  const handleViewUsers = () => {
    if (!selectedChat || !selectedChat.is_group_chat) return;
    setShowSettingsMenu(false);
    setShowUsersModal(true);
  };

  const handleViewProfile = (userId: string) => {
    // Navigate to user's profile using custom event (same pattern as ChatView)
    const event = new CustomEvent('open-user-profile', {
      detail: { userId }
    });
    window.dispatchEvent(event);
  };

  const handleMuteNotifications = async () => {
    if (!selectedChat) return;
    const next = !isMuted;

    // Optimistic, rolled back if the write is rejected — a mute that silently
    // failed would look identical to one that worked.
    setIsMuted(next);
    const { ok } = await setChatMuted(supabase, selectedChat.id, currentUserId, next);
    if (!ok) {
      setIsMuted(!next);
      setChatNotice('Could not update notifications for this chat. Please try again.');
    }
  };

  const handleViewEvent = () => {
    if (linkedEvent) {
      setSelectedEvent(linkedEvent);
      setEventDetailsOpen(true);
    }
  };

  const handleHeaderIdentityClick = () => {
    if (!selectedChat) return;

    // Direct chat → user's profile
    if (!selectedChat.is_group_chat) {
      const otherUserId = getOtherUserId(selectedChat);
      if (otherUserId) {
        handleViewProfile(otherUserId);
      }
      return;
    }

    // Group chats → route based on verified entity type
    if (selectedChat.entity_type === 'event') {
      const eventId = selectedChat.entity_uuid || selectedChat.entity_id || undefined;
      if (eventId) {
        // Use MainApp listener to open event details modal
        window.dispatchEvent(new CustomEvent('open-event-details', { detail: { eventId } }));
        setSelectedChat(null);
        window.scrollTo(0, 0);
        return;
      }
      // Fallback to linked event if we have it
      handleViewEvent();
      return;
    }

    if (selectedChat.entity_type === 'artist') {
      const artistId = selectedChat.entity_uuid || selectedChat.entity_id || undefined;
      if (artistId) {
        // UnifiedFeed listens on document for this event and navigates to /artist/:id
        document.dispatchEvent(new CustomEvent('open-artist-card', {
          detail: { artistId, artistName: selectedChat.chat_name || getChatDisplayName(selectedChat) }
        }));
        setSelectedChat(null);
        window.scrollTo(0, 0);
      }
    }
  };

  const showChatHeader = !hideHeader && !eventDetailsOpen && !showReviewDetailModal;

  // Chat list view keeps the boxed MobileHeader (hamburger + "Messages" title, app-level chrome).
  // Thread view does not — see threadTopBar below, which renders inline in the scrolling panel instead.
  const openChatById = async (chatId: string) => {
    setShowUsersModal(false);
    const current = chats.find((chat) => chat.id === chatId);
    if (current) {
      setSelectedChat(current);
      return;
    }
    const fresh = await fetchChats();
    const match = fresh?.find((chat) => chat.id === chatId);
    if (match) setSelectedChat(match);
  };

  const chatHeader = showChatHeader && !selectedChat ? (
    <MobileHeader className="home-brand-bar" menuOpen={menuOpen} onMenuClick={onMenuClick}>
      <h1 className="messages-title">
        Messages
        {unreadMessagesCount > 0 && <span>{unreadMessagesCount}</span>}
      </h1>
    </MobileHeader>
  ) : undefined;

  // Thread view's top bar: back arrow, a small subtle chat-name label (no avatar, no boxed
  // bar), and the "more options" menu — flows as part of the scrolling panel instead of a
  // separate fixed header, per the same treatment applied to NotificationsPage.
  const threadTopBar = showChatHeader && selectedChat ? (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 'var(--spacing-inline, 6px)',
        padding: '12px var(--spacing-screen-margin-x, 20px)',
        paddingTop: 'calc(var(--onboarding-banner-height, 0px) + env(safe-area-inset-top, 0px) + 12px)',
        flexShrink: 0,
      }}
    >
      <button
        onClick={() => {
          setShowUsersModal(false);
          setSelectedChat(null);
          window.scrollTo(0, 0);
        }}
        className="flex items-center justify-center cursor-pointer synth-focus rounded"
        style={{ width: 32, height: 32, flexShrink: 0, padding: 0, margin: 0, background: 'none', border: 'none' }}
        type="button"
        aria-label="Back to chats"
      >
        <ArrowLeft className="w-5 h-5" style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={handleHeaderIdentityClick}
        className="synth-focus rounded"
        style={{
          flex: 1,
          minWidth: 0,
          padding: 0,
          margin: 0,
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'center',
        }}
        aria-label={selectedChat.is_group_chat ? 'Open chat info' : 'Open user profile'}
      >
        <span
          style={{
            fontFamily: 'var(--font-family)',
            fontSize: 14,
            fontWeight: 600,
            color: 'var(--neutral-600)',
            display: 'block',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {getChatDisplayName(selectedChat)}
        </span>
      </button>
      <DropdownMenu open={showSettingsMenu} onOpenChange={setShowSettingsMenu}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex items-center justify-center cursor-pointer synth-focus rounded"
            style={{ width: 32, height: 32, flexShrink: 0, padding: 0, margin: 0, background: 'none', border: 'none' }}
            aria-label="More options"
          >
            <MoreVertical className="w-5 h-5" style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" style={{ zIndex: 50 }}>
          {selectedChat.is_group_chat && (
            <DropdownMenuItem onClick={handleViewUsers}>
              <Users className="mr-2 h-4 w-4" />
              <span>View Users</span>
            </DropdownMenuItem>
          )}

          {!selectedChat.is_group_chat && getOtherUserId(selectedChat) && (
            <>
              <DropdownMenuItem onClick={() => handleViewProfile(getOtherUserId(selectedChat))}>
                <User className="mr-2 h-4 w-4" />
                <span>View Profile</span>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={() => setBlockTarget({ id: getOtherUserId(selectedChat), name: selectedChat.display_name || selectedChat.chat_name })}>
                <UserX className="mr-2 h-4 w-4" />
                <span>Block User</span>
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuItem onClick={handleMuteNotifications}>
            {isMuted ? (
              <Bell className="mr-2 h-4 w-4" />
            ) : (
              <BellOff className="mr-2 h-4 w-4" />
            )}
            <span>{isMuted ? 'Unmute Notifications' : 'Mute Notifications'}</span>
          </DropdownMenuItem>

          {/* If the chat is already silent for a reason other than this toggle,
              say so — otherwise unmuting here appears to do nothing. */}
          {(() => {
            const reason = muteReason(notificationPrefs, selectedChat, isMuted);
            if (!reason || isMuted) return null;
            return (
              <div
                style={{
                  padding: '4px 8px 6px 32px',
                  fontSize: 12,
                  lineHeight: 1.3,
                  color: 'var(--neutral-600)',
                }}
              >
                {reason}
              </div>
            );
          })()}

          {selectedChat.is_group_chat && linkedEvent && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleViewEvent}>
                <Calendar className="mr-2 h-4 w-4" />
                <span>View Event</span>
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault();
              requestDeleteChat();
            }}
            className="text-red-600 focus:text-red-600"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            <span>Remove Chat</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ) : null;

  const handleSaveGroupName = async () => {
    if (!editedGroupName.trim() || !selectedChat) return;
    
    const { error } = await supabase
      .from('chats')
      .update({ chat_name: editedGroupName.trim() })
      .eq('id', selectedChat.id);
    
    if (error) {
      return;
    }
    
    setIsEditingGroupName(false);
    fetchChats(); // Refresh to show new name
    };

  const requestDeleteChat = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!selectedChat) return;
    setChatPendingDeletion(selectedChat);
    setRemoveChatError(false);
    // Close the dropdown menu first
    setShowSettingsMenu(false);
    // Small delay to ensure dropdown closes before dialog opens
    setTimeout(() => {
      setIsDeleteChatModalOpen(true);
    }, 100);
  };

  // Same as mobile: removes the chat from your list only. Everyone else keeps it.
  const confirmDeleteChat = async () => {
    const chatToRemove = chatPendingDeletion ?? selectedChat;
    if (!chatToRemove) return;

    setRemoveChatError(false);
    if (!(await leaveChat(chatToRemove.id, currentUserId))) {
      setRemoveChatError(true);
      return;
    }

    setChats(prev => prev.filter(chat => chat.id !== chatToRemove.id));
    setSelectedChat(null);
    closeDeleteChatModal();
    fetchChats();
  };

  const renderGroupedMessages = () => {
    // Group consecutive messages from the same sender
    const messageGroups: Array<Array<typeof messages[0]>> = [];
    let currentGroup: Array<typeof messages[0]> = [];

    messages.forEach((message, index) => {
      const prevMessage = index > 0 ? messages[index - 1] : null;

      if (
        prevMessage &&
        prevMessage.sender_id === message.sender_id &&
        prevMessage.message_type === message.message_type &&
        (message.message_type === 'text' ||
          message.message_type === 'event_share' ||
          message.message_type === 'review_share')
      ) {
        currentGroup.push(message);
      } else {
        if (currentGroup.length > 0) {
          messageGroups.push(currentGroup);
        }
        currentGroup = [message];
      }
    });

    if (currentGroup.length > 0) {
      messageGroups.push(currentGroup);
    }

    // Determine session breaks (30 minute gaps or screen load)
    const sessions: Array<Array<typeof messageGroups[0]>> = [];
    let currentSession: Array<typeof messageGroups[0]> = [];

    messageGroups.forEach((group, groupIndex) => {
      const firstMessage = group[0];
      const prevGroup = groupIndex > 0 ? messageGroups[groupIndex - 1] : null;
      const prevLastMessage = prevGroup ? prevGroup[prevGroup.length - 1] : null;

      if (prevLastMessage) {
        const timeDiff = differenceInMinutes(
          parseISO(firstMessage.created_at),
          parseISO(prevLastMessage.created_at)
        );

        if (timeDiff >= 30) {
          if (currentSession.length > 0) {
            sessions.push(currentSession);
          }
          currentSession = [group];
        } else {
          currentSession.push(group);
        }
      } else {
        currentSession.push(group);
      }
    });

    if (currentSession.length > 0) {
      sessions.push(currentSession);
    }

    return sessions.map((session, sessionIndex) => {
      const firstGroupInSession = session[0];
      const firstMessageInSession = firstGroupInSession[0];
      const sessionDate = parseISO(firstMessageInSession.created_at);
      const now = new Date();
      const weekAgo = subDays(now, 7);
      const isWithinWeek = isWithinInterval(sessionDate, { start: weekAgo, end: now });

      return (
        <div key={`session-${sessionIndex}`} className="flex flex-col">
          {/* Session timestamp */}
          <div
            className="flex justify-center w-full"
            style={{
              marginTop: sessionIndex > 0 ? 'var(--spacing-grouped, 24px)' : 0,
              marginBottom: 'var(--spacing-grouped, 24px)',
            }}
          >
            <p
              style={{
                fontFamily: 'var(--font-family)',
                fontSize: 'var(--typography-meta-size, 16px)',
                fontWeight: 'var(--typography-meta-weight, 500)',
                color: 'var(--neutral-600)',
                lineHeight: 'var(--typography-meta-line-height, 1.5)'
              }}
            >
              {isWithinWeek ? (
                <>
                  {format(sessionDate, 'EEEE')} at {format(sessionDate, 'h:mm a')}
                </>
              ) : (
                <>
                  {format(sessionDate, 'MMM d')} at {format(sessionDate, 'h:mm a')}
                </>
              )}
            </p>
          </div>

          {/* Message groups in session */}
          {session.map((group, groupIndex) => {
            const firstMessage = group[0];
            const prevGroup = groupIndex > 0 ? session[groupIndex - 1] : null;
            const prevMessage = prevGroup ? prevGroup[prevGroup.length - 1] : null;
            const showSenderInfo =
              selectedChat?.is_group_chat &&
              firstMessage.sender_id !== currentUserId &&
              (prevMessage === null ||
                prevMessage.sender_id !== firstMessage.sender_id ||
                (prevMessage.message_type !== 'text' &&
                  prevMessage.message_type !== 'review_share' &&
                  prevMessage.message_type !== 'event_share' &&
                  prevMessage.message_type !== 'image'));

            const isSent = firstMessage.sender_id === currentUserId;

            return (
              <div
                key={`group-${sessionIndex}-${groupIndex}`}
                className="flex flex-col"
                style={{
                  alignItems: isSent ? 'flex-end' : 'flex-start',
                  marginTop: prevGroup ? 'var(--spacing-grouped, 24px)' : '0',
                  // The responsive cap lives here, not on the bubble. This div's
                  // parent has a definite width, so the percentage resolves; on the
                  // bubble it resolved against a shrink-to-fit parent and collapsed.
                  // Floored at 300px so the fixed-width event/review cards below
                  // never get clipped on a narrow pane.
                  maxWidth: 'max(85%, 300px)',
                }}
              >
                {/* Group chat user info (6px above first bubble) */}
                {showSenderInfo && (
                  <div style={{ marginBottom: 'var(--spacing-inline, 6px)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <UserInfo
                      variant="chat"
                      name={firstMessage.sender_name}
                      initial={firstMessage.sender_name.split(' ').map(n => n[0]).join('').substring(0, 1)}
                      imageUrl={firstMessage.sender_avatar || null}
                    />
                  </div>
                )}

                {/* Messages in group */}
                <div
                  className="flex flex-col"
                  style={{
                    gap: 'var(--spacing-inline, 6px)',
                    maxWidth: '100%',
                    alignItems: isSent ? 'flex-end' : 'flex-start',
                  }}
                >
                  {group.map((message, msgIndex) => {
                    const isLastInGroup = msgIndex === group.length - 1;
                    const heartUserIds = getHeartUserIds(message.metadata);
                    const heartCount = heartUserIds.length;
                    const hasHearted = heartUserIds.includes(currentUserId);
                    const isMessageSelected = messageActionMenu?.messageId === message.id;

                    return (
                      <div
                        key={message.id}
                        className="flex flex-col chat-msg-row"
                        style={{
                          gap: isLastInGroup ? 'var(--spacing-small, 12px)' : '0',
                          maxWidth: '100%',
                          alignItems: isSent ? 'flex-end' : 'flex-start',
                          position: 'relative',
                          transform: isMessageSelected ? 'scale(1.03)' : 'scale(1)',
                          transformOrigin: isSent ? 'right bottom' : 'left bottom',
                          transition: 'transform 140ms ease',
                          filter: isMessageSelected ? 'drop-shadow(0 6px 14px rgba(0,0,0,0.14))' : 'none',
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          openMessageActionMenu(message.id, event.clientX, event.clientY);
                        }}
                        onTouchStart={(event) => {
                          const touch = event.touches[0];
                          if (!touch) return;
                          if (messageLongPressTimerRef.current != null) {
                            window.clearTimeout(messageLongPressTimerRef.current);
                          }
                          messageLongPressTimerRef.current = window.setTimeout(() => {
                            openMessageActionMenu(message.id, touch.clientX, touch.clientY);
                          }, 450);
                        }}
                        onTouchMove={() => {
                          if (messageLongPressTimerRef.current != null) {
                            window.clearTimeout(messageLongPressTimerRef.current);
                            messageLongPressTimerRef.current = null;
                          }
                        }}
                        onTouchEnd={() => {
                          if (messageLongPressTimerRef.current != null) {
                            window.clearTimeout(messageLongPressTimerRef.current);
                            messageLongPressTimerRef.current = null;
                          }
                        }}
                      >
                        {/* Determine what to render: review card, event card, or text - mutually exclusive */}
                        {(() => {
                          // Priority 0: Image message
                          const inlineImageUrl = message.metadata?.image_url as string | undefined;
                          const inlineStoragePath = message.metadata?.storage_path as string | undefined;
                          if (message.message_type === 'image' && (inlineImageUrl || inlineStoragePath)) {
                            return (
                              <ChatImageMessage
                                imageUrl={inlineImageUrl}
                                storagePath={inlineStoragePath}
                                alignSelf={isSent ? 'flex-end' : 'flex-start'}
                              />
                            );
                          }

                          // Priority 1: Review share
                          if (message.message_type === 'review_share' && (message.shared_review_id || message.metadata?.review_id)) {
                            return (
                              <ChatReviewMessage
                                reviewId={message.shared_review_id || message.metadata?.review_id}
                                onReviewClick={handleReviewClick}
                                currentUserId={currentUserId}
                                metadata={message.metadata}
                              />
                            );
                          }
                          
                          // Priority 2: Event share - check message_type FIRST, then event_id
                          const eventId = message.shared_event_id || (message.metadata as any)?.event_id;
                          const isEventShare = message.message_type === 'event_share' || !!eventId;
                          
                          if (isEventShare && eventId) {
                            return (
                              <div style={{ width: 300 }}>
                                <EventMessageCard
                                  eventId={eventId}
                                  customMessage={message.metadata?.custom_message}
                                  onEventClick={handleEventClick}
                                  onInterestToggle={handleInterestToggle}
                                  onAttendanceToggle={handleAttendanceToggle}
                                  currentUserId={currentUserId}
                                  refreshTrigger={refreshTrigger}
                                />
                              </div>
                            );
                          }
                          
                          // Priority 3: AI Scene Guide text (disclosed)
                          if (isAiSceneGuideMessage(message)) {
                            const metaFacts = Array.isArray(message.metadata?.source_facts)
                              ? message.metadata.source_facts
                              : [];
                            return (
                              <AiGuideMessageBubble
                                content={message.content}
                                containsSetlistSpoiler={Boolean(message.contains_setlist_spoiler)}
                                sourceFacts={metaFacts}
                                isSent={isSent}
                              />
                            );
                          }

                          // Priority 4: Text content (only if not review or event share)
                          return (
                            <div
                              style={{
                                display: 'inline-block',
                                width: 'fit-content',
                                alignSelf: isSent ? 'flex-end' : 'flex-start',
                                // Absolute cap only — the percentage cap moved to the
                                // group wrapper, which has a resolvable parent width.
                                maxWidth: 340,
                                padding: 'var(--spacing-small, 12px)',
                                borderRadius: 'var(--radius-corner, 10px)',
                                border: message.sender_id === currentUserId ? 'none' : '1px solid var(--neutral-200)',
                                backgroundColor: message.sender_id === currentUserId ? 'var(--sent-bubble)' : 'var(--neutral-100)',
                                overflowWrap: 'anywhere',
                                wordWrap: 'break-word',
                                whiteSpace: 'pre-wrap'
                              }}
                            >
                              {message.reply_to && (
                                <ReplyQuote
                                  quote={message.reply_to}
                                  onSentBubble={message.sender_id === currentUserId}
                                />
                              )}
                              <p
                                style={{
                                  fontFamily: 'var(--font-family)',
                                  fontSize: '14px',
                                  fontWeight: 'var(--typography-body-weight, 500)',
                                  lineHeight: 1.4,
                                  margin: 0,
                                  color: message.sender_id === currentUserId ? 'var(--on-accent)' : 'var(--neutral-900)'
                                }}
                              >
                                {message.content}
                              </p>
                            </div>
                          );
                        })()}

                        {heartCount > 0 && (
                          <div
                            style={{
                              position: 'absolute',
                              top: -8,
                              right: -8,
                              width: 24,
                              height: 24,
                              borderRadius: 999,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: 'var(--neutral-900)',
                              border: '1.5px solid var(--neutral-0)',
                              zIndex: 2,
                            }}
                          >
                            <Heart size={13} style={{ color: 'var(--neutral-0)' }} fill="currentColor" />
                            {heartCount > 1 ? (
                              <span
                                style={{
                                  position: 'absolute',
                                  right: -6,
                                  bottom: -6,
                                  minWidth: 14,
                                  height: 14,
                                  borderRadius: 7,
                                  padding: '0 2px',
                                  backgroundColor: 'var(--neutral-900)',
                                  color: 'var(--neutral-0)',
                                  textAlign: 'center',
                                  fontFamily: 'var(--font-family)',
                                  fontSize: 9,
                                  fontWeight: 700,
                                  lineHeight: '14px',
                                }}
                              >
                                {heartCount}
                              </span>
                            ) : null}
                          </div>
                        )}

                        {/* Reactions and the reply / react controls. System messages get neither. */}
                        {message.message_type !== 'system' && (
                          <>
                            <MessageReactions
                              reactions={reactions.get(message.id) || []}
                              align={isSent ? 'flex-end' : 'flex-start'}
                              onToggle={(emoji) => void handleToggleReaction(message.id, emoji)}
                            />
                            <div
                              className="chat-msg-actions"
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 2,
                                marginTop: 2,
                                alignSelf: isSent ? 'flex-end' : 'flex-start',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => startReplyTo(message)}
                                aria-label={`Reply to ${message.sender_name}`}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: 24,
                                  height: 24,
                                  border: 'none',
                                  background: 'transparent',
                                  cursor: 'pointer',
                                  color: 'var(--neutral-600)',
                                }}
                              >
                                <Reply size={14} />
                              </button>
                              <ReactionPicker
                                align={isSent ? 'flex-end' : 'flex-start'}
                                onPick={(emoji) => void handleToggleReaction(message.id, emoji)}
                              />
                            </div>
                          </>
                        )}

                        {/* Timestamp (only on last message in group) */}
                        {isLastInGroup && (
                          <p
                            style={{
                              fontFamily: 'var(--font-family)',
                              fontSize: '12px',
                              fontWeight: 'var(--typography-meta-weight, 500)',
                              color: 'var(--neutral-600)',
                              lineHeight: 1.3,
                              textAlign: isSent ? 'right' : 'left',
                              margin: 0
                            }}
                          >
                            {format(parseISO(message.created_at), 'h:mm a')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      );
    });
  };

  if (loading) {
    return (
      <div aria-busy="true" aria-live="polite">
        <div role="status" className="sr-only">Loading messages…</div>
        <SynthLoadingScreen text="Loading messages..." />
      </div>
    );
  }

  const pageContentStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    paddingBottom: 0,
    overflowY: 'hidden',
  };

  return (
    <PageShell
      header={chatHeader}
      includeBottomNavPadding={false}
      contentHorizontalPadding={false}
      contentPaddingTop={selectedChat ? '0px' : undefined}
      contentStyle={pageContentStyle}
    >
      <div className="grouped-canvas flex w-full flex-1 min-h-0">
      {/* Left Sidebar - Chat List (always mounted; hidden on mobile when a chat is open) */}
      <div
        className="flex flex-col flex-shrink-0 min-h-0"
        style={{
          width: selectedChat ? undefined : '100%',
          display: selectedChat ? 'none' : 'flex',
          borderRight: '1px solid var(--neutral-200)',
        }}
        // On ≥768px show as a fixed-width sidebar alongside the thread
        // We use an inline media-query workaround via a companion style tag below
        id="chat-list-panel"
      >
        <div className="flex-1 min-h-0 overflow-y-auto" style={{ padding: '12px var(--spacing-screen-margin-x, 20px) calc(var(--spacing-bottom-nav, 32px) + env(safe-area-inset-bottom, 0px))' }}>
          <GenreChatsSection currentUserId={currentUserId} onNavigateToChat={(chatId) => void openChatById(chatId)} />

          <div className="flex items-center justify-between pb-1" style={{ paddingLeft: 2 }}>
            <h2 className="m-0 text-[13px] font-semibold leading-8 text-[var(--neutral-600)]">Your chats</h2>
            <button
              type="button"
              className="-mr-2 inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-[var(--brand-pink-500)] transition-colors hover:bg-[var(--brand-pink-050)]"
              onClick={(e) => {
                e.preventDefault();
                setShowUserSearch(true);
                setSelectedUsers([]);
                setGroupName('');
                setSearchQuery('');
              }}
            >
              <Plus size={16} />
              New chat
            </button>
          </div>

          {chats.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-10 text-center">
              <MessageCircle size={32} strokeWidth={1.75} style={{ color: chatFetchError ? 'var(--status-error-500)' : 'var(--neutral-400)' }} />
              <h3 className="mt-3 text-[15px] font-semibold text-[var(--neutral-900)]">
                {chatFetchError ? 'Could not load conversations' : 'No conversations yet'}
              </h3>
              <p className="mt-1 max-w-[260px] text-sm leading-5 text-[var(--neutral-600)]">
                {chatFetchError ? 'Check your connection and try again.' : 'Once a friend accepts your request, you can message them here.'}
              </p>
              {!chatFetchError && (
                <button
                  type="button"
                  className="mt-4 h-9 rounded-full bg-[var(--brand-pink-500)] px-4 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[var(--brand-pink-600)] active:scale-[0.96]"
                  onClick={() => {
                    setShowUserSearch(true);
                    setSelectedUsers([]);
                    setGroupName('');
                    setSearchQuery('');
                  }}
                >
                  Start a chat
                </button>
              )}
            </div>
          ) : (
            <div className="-mx-2 flex flex-col">
              {chats.map((chat) => {
                const genreMark = genreCommunityMark(chat.entity_type, chat.entity_id);
                const isSelected = selectedChat?.id === chat.id;
                return (
                <div
                  key={chat.id}
                  role="button"
                  tabIndex={0}
                  className={cn(
                    'group flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-colors duration-150',
                    isSelected ? 'bg-[var(--neutral-100)]' : 'hover:bg-[var(--neutral-50)]'
                  )}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      e.currentTarget.click();
                    }
                  }}
                  onClick={() => {
                    // Track chat open
                    try {
                      const otherUserId = chat.users?.find((id: string) => id !== currentUserId);
                      trackInteraction.click('user', otherUserId || chat.id, {
                        action: 'open_chat',
                        is_group_chat: chat.is_group_chat,
                        source: 'chat_list'
                      }, otherUserId || undefined);
                    } catch (error) {
                      console.error('Error tracking chat open:', error);
                    }
                    setShowUsersModal(false);
                    setSelectedChat(chat);
                  }}
                >
                  <div className="relative shrink-0">
                    {genreMark ? (
                      <div
                        className="flex h-12 w-12 items-center justify-center rounded-full text-[22px] leading-none"
                        style={{ backgroundColor: genreMark.background }}
                        aria-hidden="true"
                      >
                        {genreMark.emoji}
                      </div>
                    ) : (
                      <Avatar className="h-12 w-12">
                        <AvatarImage src={getChatAvatar(chat) || undefined} alt="" />
                        <AvatarFallback className="bg-[var(--brand-pink-050)] text-sm font-medium text-[var(--brand-pink-500)]">
                          {chat.is_group_chat ? (
                            <Users className="h-5 w-5" />
                          ) : (
                            getChatDisplayName(chat).split(' ').map(n => n[0]).join('').slice(0, 2)
                          )}
                        </AvatarFallback>
                      </Avatar>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <h3 className={cn('m-0 min-w-0 flex-1 truncate text-[15px] leading-5 text-[var(--neutral-900)]', chat.has_unread ? 'font-semibold' : 'font-medium')}>
                        {getChatDisplayName(chat)}
                      </h3>
                      {chat.latest_message_created_at && (
                        <span className={cn('shrink-0 text-xs tabular-nums', chat.has_unread ? 'font-semibold text-[var(--brand-pink-500)]' : 'text-[var(--neutral-400)]')}>
                          {formatChatListTime(chat.latest_message_created_at)}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <p className={cn('m-0 min-w-0 flex-1 truncate text-sm leading-5', chat.has_unread ? 'text-[var(--neutral-900)]' : 'text-[var(--neutral-600)]')}>
                        {chat.is_group_chat && chat.is_verified && (
                          <Shield className="mr-1 inline h-3.5 w-3.5 -translate-y-px text-[var(--neutral-400)]" aria-label="Verified chat" />
                        )}
                        {chat.latest_message || 'No messages yet'}
                      </p>
                      {chat.has_unread && (
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--brand-pink-500)]" aria-label="Unread" />
                      )}
                    </div>
                  </div>

                  {/* Delete stays out of sight until the row is hovered or focused; touch screens always show it. */}
                  <button
                    type="button"
                    aria-label={`Delete chat with ${getChatDisplayName(chat)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      // Do not delete immediately — open confirmation modal
                      setChatPendingDeletion(chat);
                      setIsDeleteChatModalOpen(true);
                    }}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--neutral-400)] transition-[opacity,color,background-color] duration-150 hover:bg-red-50 hover:text-red-500 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:hover)]:opacity-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Side - Messages (always mounted on desktop; hidden on mobile when no chat selected) */}
      <div
        className="flex flex-col flex-1 min-h-0"
        id="chat-thread-panel"
        style={{
          display: selectedChat ? 'flex' : 'none',
          backgroundColor: 'var(--neutral-50)',
          overflow: 'hidden',
        }}
        onTouchStart={handleChatTouchStart}
        onTouchMove={handleChatTouchMove}
        onTouchEnd={handleChatTouchEnd}
        onTouchCancel={handleChatTouchCancel}
      >{selectedChat ? (
          showUsersModal && selectedChat.is_group_chat ? (
            <ChatMembersPage
              key={selectedChat.id}
              chatId={selectedChat.id}
              currentUserId={currentUserId}
              onBack={() => setShowUsersModal(false)}
              onOpenProfile={(userId) => {
                handleViewProfile(userId);
              }}
            />
          ) : (
          <>
            {threadTopBar}
            {selectedChat.entity_type === 'genre' && selectedChat.entity_id && (
              <GenreChatEventsButton genreChatId={selectedChat.entity_id} currentUserId={currentUserId} />
            )}
            {/* Messages */}
              <div
                ref={messagesScrollRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
                }}
                className="overflow-y-auto"
                aria-busy={isFetchingMessages}
                aria-label="Chat messages"
                style={{
                  flexGrow: 1,
                  flexShrink: 1,
                  flexBasis: 0,
                  minHeight: 0,
                  width: '100%',
                  paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
                  paddingRight: 'var(--spacing-screen-margin-x, 20px)',
                  paddingTop: 'var(--spacing-small, 12px)',
                  paddingBottom: 'var(--spacing-small, 12px)',
                }}
              >
              <div className="sr-only" aria-live="polite" aria-atomic="true">{liveAnnouncement}</div>
              {selectedChat?.is_group_chat && selectedChat.entity_type === 'genre' && (
                <AiSceneGuideRoomNotice
                  muted={aiGuidesMuted}
                  onMute={async () => {
                    if (!selectedChat) return;
                    const next = !aiGuidesMuted;
                    setAiGuidesMuted(next);
                    const roomId = selectedChat.id;
                    try {
                      await AiSceneGuideMuteService.setMuted(currentUserId, roomId, next);
                    } catch {
                      if (openChatIdRef.current !== roomId) return;
                      setAiGuidesMuted(!next);
                      setChatNotice('Could not update Scene Guides for this chat. Please try again.');
                    }
                  }}
                />
              )}
              {messages.length === 0 && messagesFailed ? (
                <div role="alert" className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <p className="text-[15px] font-semibold text-[var(--neutral-900)]">Could not load messages</p>
                  <p className="text-sm text-[var(--neutral-600)]">Check your connection and try again.</p>
                  <Button variant="outline" size="sm" disabled={isFetchingMessages} onClick={() => selectedChat && void fetchMessages(selectedChat.id)}>
                    Try again
                  </Button>
                </div>
              ) : messages.length === 0 && didLoadMessages ? (
                <div className="flex flex-col items-center justify-center h-full" style={{ gap: 'var(--spacing-inline, 6px)' }}>
                  {/* Large icon (60px), dark grey */}
                  <MessageCircle size={60} strokeWidth={2} style={{ color: 'var(--neutral-600)' }} />
                  {/* Heading - Body typography, off black */}
                  <p style={{ 
                    fontFamily: 'var(--font-family)',
                    fontSize: 'var(--typography-body-size, 20px)',
                    fontWeight: 'var(--typography-body-weight, 500)',
                    lineHeight: 'var(--typography-body-line-height, 1.5)',
                    color: 'var(--neutral-900)',
                    margin: 0,
                    textAlign: 'center'
                  }}>No Messages Yet</p>
                  {/* Description - Meta typography, dark grey */}
                  <p style={{ 
                    fontFamily: 'var(--font-family)',
                    fontSize: 'var(--typography-meta-size, 16px)',
                    fontWeight: 'var(--typography-meta-weight, 500)',
                    lineHeight: 'var(--typography-meta-line-height, 1.5)',
                    color: 'var(--neutral-600)',
                    margin: 0,
                    textAlign: 'center'
                  }}>Start the conversation!</p>
                </div>
              ) : (
                  <div
                    className="flex flex-col"
                    role="log"
                    aria-live="polite"
                    aria-relevant="additions text"
                    aria-atomic="false"
                    style={{ paddingTop: 'var(--spacing-grouped, 24px)', paddingBottom: 0 }}
                  >
                {renderGroupedMessages()}
                <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {chatNotice && (
              <p role="alert" className="px-5 pt-2 text-sm font-medium text-[var(--status-error-500)]">{chatNotice}</p>
            )}

            {chatConfirmation && (
              <p role="status" className="px-5 pt-2 text-sm font-medium text-[var(--neutral-600)]">{chatConfirmation}</p>
            )}

            {/* Message Input */}
            {peerLeft ? (
              <div
                className="flex flex-col items-center gap-3 px-5 pt-3 text-center"
                style={{
                  flexShrink: 0,
                  borderTop: '1px solid var(--neutral-200)',
                  paddingBottom: 'calc(var(--spacing-small, 12px) + env(safe-area-inset-bottom, 0px))',
                }}
              >
                <p className="m-0 text-sm text-[var(--neutral-600)]">{peerLeftNotice(getChatDisplayName(selectedChat))}</p>
                {newMessage.trim() && (
                  <p className="m-0 text-sm text-[var(--neutral-900)]" style={{ overflowWrap: 'anywhere' }}>Not sent: {newMessage.trim()}</p>
                )}
                {getOtherUserId(selectedChat) && (
                  <Button size="sm" variant="outline" disabled={creatingChat} onClick={() => void restartDirectChat()}>
                    Start a new chat
                  </Button>
                )}
              </div>
            ) : (
            <div 
            style={{
              flexShrink: 0,
              paddingTop: 'var(--spacing-small, 12px)',
              paddingBottom: 'calc(var(--spacing-small, 12px) + env(safe-area-inset-bottom, 0px))',
              backgroundColor: 'var(--neutral-50)',
              borderTop: '1px solid var(--neutral-200)',
              }}
              >
                <div
                  style={{
                    paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
                    paddingRight: 'var(--spacing-screen-margin-x, 20px)'
                  }}
                >
                  {/* Hidden image file input */}
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/jpeg,image/jpg,image/png,image/webp,image/heic"
                    style={{ display: 'none' }}
                    onChange={handleImageUpload}
                  />
                  <style>{`
                    /* Reply / react buttons stay out of the way until you hover the message. */
                    .chat-msg-actions {
                      opacity: 0;
                      transition: opacity 0.12s ease;
                      pointer-events: none;
                    }
                    .chat-msg-row:hover .chat-msg-actions,
                    .chat-msg-row:focus-within .chat-msg-actions {
                      opacity: 1;
                      pointer-events: auto;
                    }
                    /* Touch devices have no hover — always show them there. */
                    @media (hover: none) {
                      .chat-msg-actions { opacity: 1; pointer-events: auto; }
                    }
                    #chat-message-input-container {
                      border-color: rgba(236, 72, 153, 0.2) !important;
                      border-width: 2px !important;
                    }
                    #chat-message-input {
                      outline: none !important;
                      box-shadow: none !important;
                      border: none !important;
                      height: 44px !important;
                      min-height: 44px !important;
                      max-height: 44px !important;
                    }
                    #chat-message-input:focus {
                      outline: none !important;
                      box-shadow: none !important;
                      border: none !important;
                      height: 44px !important;
                      min-height: 44px !important;
                      max-height: 44px !important;
                    }
                  `}</style>

                  <TypingIndicator users={typingUsers} />

                  {sendFailed && (
                    <p role="alert" className="mb-1.5 px-1 text-sm font-medium text-[var(--status-error-500)]">
                      Message not sent. Check your connection and try again.
                    </p>
                  )}

                  {replyTo && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        marginBottom: 6,
                        padding: '6px 8px',
                        borderRadius: 8,
                        background: 'var(--neutral-100)',
                      }}
                    >
                      <ReplyQuote quote={replyTo} onDismiss={() => setReplyTo(null)} />
                    </div>
                  )}

                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                  >
                  {/* Image attach button */}
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    disabled={isUploadingImage}
                    aria-label="Attach image"
                    style={{
                      flexShrink: 0,
                      width: 40,
                      height: 40,
                      borderRadius: '10px',
                      border: '1.5px solid var(--neutral-200)',
                      background: 'var(--neutral-50)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: isUploadingImage ? 'default' : 'pointer',
                      opacity: isUploadingImage ? 0.6 : 1,
                      transition: 'background 0.15s',
                    }}
                    onMouseEnter={e => { if (!isUploadingImage) e.currentTarget.style.background = 'var(--neutral-100)'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'var(--neutral-50)'; }}
                  >
                    {isUploadingImage
                      ? <Loader2 size={18} className="animate-spin" style={{ color: 'var(--neutral-400)' }} />
                      : <Images size={18} style={{ color: 'var(--neutral-600)' }} />
                    }
                  </button>

                  <div
                    id="chat-message-input-container"
                    className="border-2 rounded-[10px] flex items-center justify-between h-[44px] pl-5 pr-[1px] flex-1"
                    style={{
                      // Theme surface, not white: the typed text is light in dark mode.
                      backgroundColor: 'var(--neutral-0)',
                      backdropFilter: 'blur(20px)',
                      WebkitBackdropFilter: 'blur(20px)',
                      borderColor: 'rgba(236, 72, 153, 0.2)',
                      borderWidth: '2px',
                      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)'
                    }}
                  >
                  <Input
                    value={newMessage}
                    onChange={(e) => {
                      setDraft(selectedChat.id, () => e.target.value);
                      // Throttled inside the shared presence handle, so per-keystroke is fine.
                      setTyping(e.target.value.trim().length > 0);
                    }}
                    placeholder="Type a message..."
                    onBlur={() => setTyping(false)}
                    onKeyPress={(e) => e.key === 'Enter' && sendMessage()}
                    className="bg-transparent border-0 flex-1 text-[16px] px-0"
                    style={{ 
                      color: 'var(--neutral-900)',
                      height: '44px',
                      minHeight: '44px',
                      maxHeight: '44px',
                      outline: 'none',
                      boxShadow: 'none'
                    }}
                    onFocus={(e) => {
                      e.currentTarget.style.outline = 'none';
                      e.currentTarget.style.boxShadow = 'none';
                    }}
                    id="chat-message-input"
                    aria-label="Type a message"
                    aria-describedby="chat-send-button"
                  />
                  <Button 
                    onClick={sendMessage} 
                    disabled={!newMessage.trim()}
                    className="h-[44px] w-[44px] p-0 rounded-br-[10px] rounded-tr-[10px] rounded-bl-0 rounded-tl-0 disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0" 
                    style={{ 
                      backgroundColor: 'var(--brand-pink-500)', 
                      color: 'var(--on-accent)'
                    }}
                    onMouseEnter={(e) => { if (!e.currentTarget.disabled) e.currentTarget.style.backgroundColor = 'var(--brand-pink-600)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--brand-pink-500)'; }}
                    id="chat-send-button"
                    aria-label="Send message"
                    aria-describedby={!newMessage.trim() ? "chat-send-disabled-hint" : undefined}
                  >
                    <Send className="w-[22px] h-[22px]" style={{ color: 'var(--on-accent)' }} aria-hidden="true" />
                  </Button>
                  {!newMessage.trim() && (
                    <span id="chat-send-disabled-hint" className="sr-only">Message input is empty</span>
                  )}
                  </div>
                  </div>{/* end flex row (image btn + input) */}
                </div>
              </div>
            )}
          </>
          )
        ) : (
          /* Desktop empty state when no chat is selected */
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: '12px', color: 'var(--neutral-500)' }}>
            <MessageCircle size={40} strokeWidth={1.5} style={{ color: 'var(--neutral-400)' }} />
            <p style={{ fontFamily: 'var(--font-family)', fontSize: '15px', fontWeight: 400, margin: 0, color: 'var(--neutral-600)' }}>
              Select a chat to start messaging
            </p>
          </div>
        )}
      </div>

      {/* Responsive sidebar CSS */}
      <style>{`
        @media (min-width: 640px) {
          #chat-list-panel {
            display: flex !important;
            width: 340px !important;
            flex-shrink: 0 !important;
          }
          #chat-thread-panel {
            display: flex !important;
          }
        }
        @media (min-width: 1024px) {
          #chat-list-panel {
            width: 380px !important;
          }
        }
      `}</style>

      {/* User Search Modal - Direct Message Selection */}
      {showUserSearch && (
        <div className="fixed inset-0 flex items-center justify-center z-[9999] p-4" style={{ backgroundColor: 'var(--overlay-50)' }}>
          <div className="border rounded-2xl flex flex-col p-5 relative max-h-[85vh] w-full max-w-lg" style={{ backgroundColor: 'var(--neutral-50)', borderColor: 'var(--neutral-200)', boxShadow: '0px 4px 4px 0px var(--shadow-color)' }}>
            {/* Close Button */}
            <button
                  onClick={() => {
                    setShowUserSearch(false);
                    setSelectedUsers([]);
                    setSearchQuery('');
                  }}
              className="absolute top-3 right-3 w-6 h-6 flex items-center justify-center cursor-pointer rounded transition-colors synth-focus"
              style={{ color: 'var(--neutral-900)' }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--neutral-100)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
              type="button"
              aria-label="Close dialog"
                >
              <X className="w-5 h-5" style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
            </button>
            
            {/* Main Content - min-h-0 needed so friends list can shrink/scroll within max-h-[85vh] modal */}
            <div className="flex flex-col flex-1 min-h-0 gap-3 w-full">
              {/* Title */}
              <h2 className="font-bold text-[20px] leading-[normal]" style={{ color: 'var(--neutral-900)' }}>
                New Chat
              </h2>
              
              <SearchBar
                placeholder="Search friends..."
                value={searchQuery}
                onChange={(value) => setSearchQuery(value)}
                widthVariant="full"
              />

              {selectedUsers.length >= 2 && (
                <div>
                  <label htmlFor="group-name-unified" className="block text-sm font-medium mb-2" style={{ color: 'var(--neutral-900)' }}>
                    Group name (optional)
                  </label>
                  <Input
                    id="group-name-unified"
                    type="text"
                    placeholder="Enter group name..."
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    className="w-full"
                    style={{ backgroundColor: 'var(--neutral-50)', borderColor: 'var(--neutral-200)', color: 'var(--neutral-900)' }}
                  />
                </div>
              )}

              {/* Friends List */}
              <div className="flex flex-col flex-1 min-h-0 overflow-y-auto" style={{ gap: 'var(--spacing-small, 12px)' }}>
              {filteredUsers.length === 0 ? (
                  <div className="flex flex-col items-center justify-center" style={{ gap: 'var(--spacing-inline, 6px)', paddingTop: 'var(--spacing-grouped, 24px)', paddingBottom: 'var(--spacing-grouped, 24px)' }}>
                    {/* Large icon (60px), dark grey */}
                    <Users className="w-[60px] h-[60px] mx-auto" style={{ color: 'var(--neutral-600)' }} />
                    {/* Heading - Body typography, off black */}
                    <p style={{ 
                      fontFamily: 'var(--font-family)',
                      fontSize: 'var(--typography-body-size, 20px)',
                      fontWeight: 'var(--typography-body-weight, 500)',
                      lineHeight: 'var(--typography-body-line-height, 1.5)',
                      color: 'var(--neutral-900)',
                      margin: 0,
                      textAlign: 'center'
                    }}>No friends to chat with yet</p>
                    {/* Description - Meta typography, dark grey */}
                    <p style={{ 
                      fontFamily: 'var(--font-family)',
                      fontSize: 'var(--typography-meta-size, 16px)',
                      fontWeight: 'var(--typography-meta-weight, 500)',
                      lineHeight: 'var(--typography-meta-line-height, 1.5)',
                      color: 'var(--neutral-600)',
                      margin: 0,
                      textAlign: 'center'
                    }}>
                    You need to be friends with someone before you can chat with them.
                  </p>
                </div>
              ) : (
                filteredUsers.map((user) => {
                  const isSelected = selectedUsers.some(u => u.user_id === user.user_id);
                  return (
                    <div
                      key={user.user_id}
                        className={`border rounded-[10px] shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] h-[60px] cursor-pointer flex items-center px-[7px] gap-[45px] transition-all ${
                          ''
                      }`}
                      style={{ 
                        borderColor: isSelected ? 'var(--neutral-900)' : 'var(--neutral-200)',
                        backgroundColor: isSelected ? 'var(--neutral-100)' : 'var(--neutral-50)'
                      }}
                      onClick={() => {
                          if (isSelected) {
                            removeUserFromGroup(user.user_id);
                          } else {
                            addUserToGroup(user);
                          }
                        }}
                      >
                        {/* Profile Picture and Name */}
                        <div className="flex items-center gap-[6px] flex-1 min-w-0">
                          <Avatar className="w-10 h-10 flex-shrink-0">
                        <AvatarImage 
                          src={user.avatar_url || undefined} 
                          alt={`${user.name}'s profile picture`} 
                        />
                            <AvatarFallback className="bg-synth-beige/50 text-synth-black font-medium text-sm">
                          {user.name.split(' ').map(n => n[0]).join('')}
                        </AvatarFallback>
                      </Avatar>
                          <div className="flex flex-col gap-[6px] justify-center min-w-0 flex-1">
                            <p className="font-bold text-[20px] leading-[normal] truncate" style={{ color: 'var(--neutral-900)' }}>
                              {user.name}
                            </p>
                        {user.bio && (
                              <p className="font-normal text-[16px] leading-[normal] truncate" style={{ color: 'var(--neutral-600)' }}>
                                {user.bio}
                              </p>
                        )}
                      </div>
                        </div>
                        
                        {/* Arrow Icon */}
                        <ChevronRight className="w-6 h-6 flex-shrink-0" style={{ color: 'var(--neutral-900)' }} />
                    </div>
                  );
                })
              )}
              </div>

              {newChatError && (
                <p role="alert" className="text-sm font-medium text-[var(--status-error-500)]">{newChatError}</p>
              )}

              <Button
                onClick={async () => {
                  setNewChatError('');
                  setCreatingChat(true);
                  if (selectedUsers.length === 1) {
                    await createDirectChat(selectedUsers[0].user_id);
                  } else if (selectedUsers.length >= 2) {
                    const chatId = await createGroupChat();
                    if (chatId) {
                      setSelectedUsers([]);
                      setGroupName('');
                      setSearchQuery('');
                    }
                  }
                  setCreatingChat(false);
                }}
                disabled={selectedUsers.length === 0 || creatingChat}
                className="w-full mt-4 py-6 font-semibold rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--brand-pink-500)', color: 'var(--on-accent)' }}
              >
                {selectedUsers.length === 0 ? 'Select friends to chat with' : selectedUsers.length === 1 ? 'Start Chat' : 'Create Group Chat'}
              </Button>
            </div>
          </div>
        </div>
      )}


      {/* Review Detail Modal */}
      {showReviewDetailModal && selectedReviewDetail && (
        <Dialog 
          open={showReviewDetailModal} 
          onOpenChange={(open) => {
            setShowReviewDetailModal(open);
            if (!open) {
              setSelectedReviewDetail(null);
              setReviewDetailData(null);
              setLoadingReviewDetails(false);
            }
          }}
        >
          <DialogContent className="max-w-6xl w-[95vw] h-[95vh] max-h-[95vh] p-0 overflow-hidden flex flex-col" hideCloseButton>
            <DialogTitle className="sr-only">Review Details</DialogTitle>
            <DialogDescription className="sr-only">Review details</DialogDescription>
            
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b" style={{ borderColor: 'var(--neutral-200)', backgroundColor: 'var(--neutral-50)' }}>
              <div className="flex items-center gap-3">
                <Avatar className="w-10 h-10">
                  <AvatarImage 
                    src={selectedReviewDetail.author?.avatar_url || undefined} 
                    alt={selectedReviewDetail.author?.name ? `${selectedReviewDetail.author.name}'s profile picture` : "User profile picture"} 
                  />
                  <AvatarFallback style={{ backgroundImage: 'var(--gradient-brand)', color: 'var(--on-accent)' }}>
                    {selectedReviewDetail.author?.name?.charAt(0) || 'U'}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">{selectedReviewDetail.author?.name || 'User'}</span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--neutral-600)' }}>
                    {new Date(selectedReviewDetail.created_at).toLocaleDateString('en-US', { 
                      year: 'numeric', 
                      month: 'long', 
                      day: 'numeric' 
                    })}
                  </div>
                </div>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={() => setShowReviewDetailModal(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 flex overflow-hidden">
              {/* Left side - Hero Image */}
              <div className="flex-1 flex items-center justify-center min-h-0 relative" style={{ background: 'var(--neutral-900)' }}>
                {(reviewDetailData?.photos && reviewDetailData.photos.length > 0) || (selectedReviewDetail.photos && selectedReviewDetail.photos.length > 0) ? (
                  <img 
                    src={reviewDetailData?.photos[0] || selectedReviewDetail.photos?.[0]} 
                    alt="Review photo"
                    className="max-w-full max-h-full object-contain"
                  />
                ) : (
                  <div className="text-center px-8" style={{ color: 'var(--on-accent)' }}>
                    <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1, marginBottom: 16, letterSpacing: '-2px' }}>
                      <span style={{ opacity: 0.6 }}>S</span>ynth
                    </div>
                    <div style={{ width: 48, height: 2, background: 'rgba(255,255,255,0.4)', margin: '0 auto 16px' }} />
                    <div style={{ fontSize: 14, fontWeight: 600, opacity: 0.8, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                      {selectedReviewDetail.event_info?.artist_name || 'Concert Review'}
                    </div>
                    {selectedReviewDetail.event_info?.venue_name && (
                      <div style={{ fontSize: 12, opacity: 0.6, marginTop: 4 }}>
                        {selectedReviewDetail.event_info.venue_name}
                      </div>
                    )}
                    {selectedReviewDetail.rating != null && (
                      <div style={{ marginTop: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                        <span style={{ fontSize: 40, fontWeight: 800 }}>{selectedReviewDetail.rating}</span>
                        <span style={{ fontSize: 18, opacity: 0.6 }}>/5</span>
                      </div>
                    )}
                  </div>
                )}
                {reviewDetailData?.reactionEmoji && (
                  <div className="absolute top-4 right-4 text-4xl flex items-center justify-center" style={{ width: 64, height: 64, borderRadius: '50%', backgroundColor: 'rgba(0,0,0,0.3)' }}>
                    {reviewDetailData.reactionEmoji}
                  </div>
                )}
              </div>
              
              {/* Right side - Content */}
              <div className="flex-1 flex flex-col overflow-y-auto" style={{ backgroundColor: 'var(--neutral-50)' }}>
                {loadingReviewDetails ? (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center">
                      <Loader2 className="h-8 w-8 animate-spin mx-auto mb-2" style={{ color: 'var(--neutral-400)' }} />
                      <p className="text-sm" style={{ color: 'var(--neutral-500)' }}>Loading review details...</p>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 space-y-6">
                    {/* Event Info */}
                    <div>
                      <h2 className="text-2xl font-bold mb-2">
                        {selectedReviewDetail.event_info?.event_name || selectedReviewDetail.title || 'Concert Review'}
                      </h2>
                      <div className="flex flex-wrap items-center gap-2 mb-3" style={{ fontSize: 'var(--typography-meta-size)', color: 'var(--neutral-600)' }}>
                        {selectedReviewDetail.event_info?.artist_name && (
                          <span style={{ display: 'inline-flex', alignItems: 'center', height: '25px', padding: '0 var(--spacing-small, 12px)', gap: 'var(--spacing-inline, 6px)', backgroundColor: 'var(--neutral-100)', color: 'var(--neutral-900)', border: '2px solid var(--neutral-200)', borderRadius: '999px', fontSize: 'var(--typography-meta-size, 16px)', fontWeight: 'var(--typography-meta-weight, 500)', lineHeight: 'var(--typography-meta-line-height, 1.5)' }}>
                            {selectedReviewDetail.event_info.artist_name}
                          </span>
                        )}
                      </div>
                      {selectedReviewDetail.event_info?.venue_name && (
                        <div className="flex items-center gap-1 text-sm" style={{ color: 'var(--neutral-500)' }}>
                          <MapPin className="w-4 h-4" />
                          <span>{selectedReviewDetail.event_info.venue_name}</span>
                        </div>
                      )}
                    </div>
                    
                    {/* Overall Rating */}
                    {selectedReviewDetail.rating && (
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1">
                          {Array.from({ length: 5 }, (_, i) => {
                            const starValue = i + 1;
                            const rating = selectedReviewDetail.rating || 0;
                            const isFull = starValue <= Math.floor(rating);
                            const isHalf = !isFull && starValue - 0.5 <= rating;
                            return (
                              <div key={i} className="relative w-6 h-6">
                                <Star className="w-6 h-6" style={{ color: 'var(--neutral-300)' }} />
                                {(isHalf || isFull) && (
                                  <div className={`absolute left-0 top-0 h-full overflow-hidden pointer-events-none ${isFull ? 'w-full' : 'w-1/2'}`}>
                                    <Star className="w-6 h-6 text-yellow-500 fill-yellow-500" />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        <span className="text-lg font-semibold">{selectedReviewDetail.rating}/5</span>
                      </div>
                    )}

                    {/* Review Text */}
                    {selectedReviewDetail.content && (
                      <div className="p-4" style={{ backgroundColor: 'var(--neutral-0)', border: 'var(--border-default)', borderRadius: 'var(--radius-corner, 10px)' }}>
                        <h3 className="font-semibold mb-2" style={{ color: 'var(--neutral-900)' }}>Review</h3>
                        <p className="leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--neutral-700)' }}>
                          {selectedReviewDetail.content}
                        </p>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex items-center gap-6 pt-4" style={{ borderTop: 'var(--border-default)', color: 'var(--neutral-700)' }}>
                      <div className="flex items-center gap-2">
                        <Heart className="w-5 h-5" />
                        <span className="font-medium">{selectedReviewDetail.likes_count || 0}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <MessageCircle className="w-5 h-5" />
                        <span className="font-medium">{selectedReviewDetail.comments_count || 0}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Event Details Modal — rendered via portal to escape the CSS transform containing block
          created by the view-enter-right animation on the chat view's parent container */}
      {selectedEvent && createPortal(
        <EventDetailsModal
          event={selectedEvent}
          currentUserId={currentUserId}
          isOpen={eventDetailsOpen}
          onClose={() => {
            setEventDetailsOpen(false);
            setSelectedEvent(null);
            setRefreshTrigger(prev => prev + 1);
          }}
          onEventChange={(newEvent, isInterested) => {
            setSelectedEvent(newEvent);
            setSelectedEventInterested(isInterested ?? false);
          }}
          onInterestToggle={handleInterestToggle}
          isInterested={selectedEventInterested}
          onReview={() => {
            const ev = selectedEvent;
            setEventDetailsOpen(false);
            window.dispatchEvent(new CustomEvent('open-review-modal', { detail: { event: ev } }));
          }}
        />,
        document.body
      )}

      {/* Message actions (desktop right-click + touch long-press) */}
      {messageActionMenu && selectedActionMessage && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div
            style={{
              position: 'fixed',
              left: messageMenuLeft,
              top: messageMenuTop,
              width: 220,
              backgroundColor: 'var(--neutral-0)',
              border: '1px solid var(--neutral-200)',
              borderRadius: 12,
              boxShadow: '0 10px 28px rgba(0,0,0,0.18)',
              overflow: 'hidden',
            }}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => runMessageAction('heart', handleToggleMessageHeart)}
              style={{
                width: '100%',
                height: 46,
                padding: '0 14px',
                border: 'none',
                textAlign: 'center',
                background: 'transparent',
                cursor: 'pointer',
                fontFamily: 'var(--font-family)',
                fontSize: 15,
                fontWeight: 500,
                color: 'var(--neutral-900)',
                backgroundColor:
                  copyFeedbackActive
                    ? 'color-mix(in srgb, var(--neutral-900) 30%, var(--neutral-0))'
                    : selectedMessageActionKey === 'heart'
                      ? 'rgba(204,36,134,0.16)'
                      : 'transparent',
              }}
              aria-label={selectedActionHasHeart ? 'Remove heart reaction' : 'Add heart reaction'}
            >
              <span
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 999,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: selectedActionHasHeart ? 'var(--brand-pink-500)' : 'var(--neutral-0)',
                  border: '1px solid var(--brand-pink-500)',
                }}
              >
                <Heart
                  size={16}
                  style={{ color: selectedActionHasHeart ? 'var(--neutral-0)' : 'var(--brand-pink-500)' }}
                  fill={selectedActionHasHeart ? 'currentColor' : 'none'}
                />
              </span>
            </button>
            <button
              type="button"
              onClick={() => runMessageAction('copy', handleCopyMessage)}
              style={{
                width: '100%',
                height: 46,
                padding: '0 14px',
                border: 'none',
                textAlign: 'left',
                background: 'transparent',
                cursor: 'pointer',
                fontFamily: 'var(--font-family)',
                fontSize: 15,
                fontWeight: 500,
                color: 'var(--neutral-900)',
                backgroundColor:
                  copyFeedbackActive
                    ? 'color-mix(in srgb, var(--neutral-900) 30%, var(--neutral-0))'
                    : selectedMessageActionKey === 'copy'
                      ? 'rgba(204,36,134,0.16)'
                      : 'transparent',
              }}
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => runMessageAction('report', handleReportMessage)}
              style={{
                width: '100%',
                height: 46,
                padding: '0 14px',
                border: 'none',
                textAlign: 'left',
                background: 'transparent',
                cursor: 'pointer',
                fontFamily: 'var(--font-family)',
                fontSize: 15,
                fontWeight: 600,
                color: 'var(--status-error-500)',
                backgroundColor:
                  copyFeedbackActive
                    ? 'color-mix(in srgb, var(--neutral-900) 30%, var(--neutral-0))'
                    : selectedMessageActionKey === 'report'
                      ? 'rgba(220,38,38,0.14)'
                      : 'transparent',
              }}
            >
              Report
            </button>
          </div>
        </div>
      )}

      {blockTarget && (
        <BlockUserModal
          open
          onClose={() => setBlockTarget(null)}
          user={blockTarget}
          onBlockToggled={() => {
            setBlockTarget(null);
            setSelectedChat(null);
            void fetchChats();
          }}
        />
      )}

      <ReportContentModal
        open={Boolean(reportMessageTarget)}
        onClose={() => setReportMessageTarget(null)}
        contentType="message"
        contentId={reportMessageTarget?.id ?? ''}
        contentTitle={reportMessageTarget?.title}
        onReportSubmitted={() => {
          setChatNotice('');
          setChatConfirmation('Message reported. Thank you, we will review it.');
        }}
      />

      {/* Remove Chat Confirmation Modal (custom, fixed + centered to guarantee visibility) */}
      {isDeleteChatModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'var(--overlay-50, var(--overlay-50))',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
            paddingRight: 'var(--spacing-screen-margin-x, 20px)',
          }}
          role="presentation"
          onMouseDown={(e) => {
            // Click outside modal closes it
            if (e.target === e.currentTarget) {
              closeDeleteChatModal();
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Remove chat confirmation"
            style={{
              width: '100%',
              maxWidth: 'min(480px, var(--size-popup-width, calc(100vw - 40px)))',
              backgroundColor: 'var(--neutral-50)',
              border: '1px solid var(--neutral-200)',
              borderRadius: 'var(--radius-corner, 10px)',
              boxShadow: '0 4px 12px 0 var(--shadow-color)',
              position: 'relative',
              paddingLeft: 'var(--spacing-screen-margin-x, 20px)',
              paddingRight: 'var(--spacing-screen-margin-x, 20px)',
              paddingTop: 'var(--spacing-grouped, 24px)',
              paddingBottom: 'var(--spacing-grouped, 24px)',
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Close X button in top right */}
            <button
              onClick={() => {
                closeDeleteChatModal();
              }}
              style={{
                position: 'absolute',
                top: 'var(--spacing-grouped, 24px)',
                right: 'var(--spacing-screen-margin-x, 20px)',
                width: '44px',
                height: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                margin: 0,
                background: 'none',
                border: 'none',
                cursor: 'pointer',
              }}
              aria-label="Close dialog"
              type="button"
            >
              <X size={24} style={{ color: 'var(--neutral-900)' }} aria-hidden="true" />
            </button>

            {/* Title */}
            <h2
              style={{
                fontFamily: 'var(--font-family)',
                fontSize: 'var(--typography-body-size, 20px)',
                fontWeight: 'var(--typography-bold-weight, 700)',
                lineHeight: 'var(--typography-body-line-height, 1.5)',
                color: 'var(--neutral-900)',
                margin: 0,
                marginBottom: 'var(--spacing-small, 12px)',
                paddingRight: '44px', // Account for X button space
              }}
            >
              Remove this chat?
            </h2>

            {/* Subtitle */}
            <p
              style={{
                fontFamily: 'var(--font-family)',
                fontSize: 'var(--typography-meta-size, 16px)',
                fontWeight: 'var(--typography-meta-weight, 500)',
                lineHeight: 'var(--typography-meta-line-height, 1.5)',
                color: 'var(--neutral-600)',
                margin: 0,
                marginBottom: 'var(--spacing-small, 12px)',
              }}
            >
              It will be removed from your list. Other people in the chat keep it.
            </p>

            {removeChatError && (
              <p
                role="alert"
                style={{
                  fontFamily: 'var(--font-family)',
                  fontSize: 'var(--typography-meta-size, 16px)',
                  color: 'var(--status-error-500)',
                  margin: 0,
                  marginBottom: 'var(--spacing-small, 12px)',
                }}
              >
                Could not remove this chat. Please try again.
              </p>
            )}

            {/* Remove Button */}
            <SynthButton
              variant="primary"
              size="standard"
              icon="trash"
              iconPosition="left"
              onClick={confirmDeleteChat}
              style={{ width: '100%' }}
            >
              Remove
            </SynthButton>
          </div>
        </div>
      )}
      </div>
    </PageShell>
  );
};
