import React, { useCallback, useEffect, useState } from 'react';
import { showToast } from '../../src/components/Toast';
import {
    View,
    StyleSheet,
    ScrollView,
    Pressable,
    ActivityIndicator,
    Text,
    Dimensions,
    Modal,
    KeyboardAvoidingView,
    Platform,
    TextInput,
    Alert,
    FlatList,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { ShareToChatModal } from '../../src/components/share/ShareToChatModal';
import { ReviewVideoPlayer } from '../../src/components/review/ReviewVideoPlayer';
import { Image } from 'expo-image';
import {
    ChevronLeft,
    Star,
    Share2,
    ThumbsUp,
    MessageCircle,
    MoreVertical,
    X,
    Send,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { overlaySheetBottomPadding } from '../../src/components/navigation/SynthTabBar';
import {
    buildCommentTree,
    flattenVisibleComments,
    visibleCountsForFocus,
    mergeVisibleReplyCounts,
    DEFAULT_VISIBLE_REPLIES,
    nextVisibleReplyCount,
    parseCommentMentionSegments,
    commentTextToPlain,
    buildReplyMentionPrefill,
    materializeReplyMention,
    extractMentionedUserIds,
    reviewCategoryRows,
    reviewOverallScore,
    withOpenerCategoryRow,
    showLocalDate,
} from '@synth/shared';
import { SynthText } from '../../src/components/SynthText';
import { SynthTokens } from '../../src/tokens/SynthTokens';
import { leaveAfterBlock } from '../../src/components/leaveAfterBlock';
import { supabase } from '../../src/integrations/supabase/client';
import { EventService } from '../../src/services/eventService';
import { ReviewEngagementService } from '../../src/services/reviewEngagementService';
import { reportContent, REPORT_REASONS, type ReportReason } from '../../src/services/reportContentService';

/*
 * Review detail (Expo) — behavioral parity with web `ReviewDetailView` as of 2026-05-01:
 * separate queries for review / author / event / artist+venue names, category breakdown,
 * photos, attendees, setlist, helpful, comments (entity + RPC), share-to-chat, delete/block.
 * No major sections intentionally omitted vs web.
 */

const PINK = SynthTokens.colors.brandPink500;
const MUTED_ICON = SynthTokens.colors.neutral400;
const SCREEN_W = Dimensions.get('window').width;
const PHOTO_SIZE = (SCREEN_W - 40 - 16) / 3;

/** Matches web [ReviewDetailView](src/components/reviews/ReviewDetailView.tsx) — avoids optional columns missing on some DBs. */
const REVIEW_SELECT_WEB_PARITY = `
            id,
            user_id,
            review_text,
            rating,
            photos,
            videos,
            custom_setlist,
            met_on_synth,
            ticket_price_paid,
            recommend_at_price,
            created_at,
            artist_performance_rating,
            production_rating,
            venue_rating,
            location_rating,
            value_rating,
            artist_performance_feedback,
            production_feedback,
            venue_feedback,
            location_feedback,
            value_feedback,
            opener_artist_id,
            opener_rating,
            opener_feedback,
            setlist,
            Event_date,
            likes_count,
            comments_count,
            event_id,
            artist_id,
            venue_id,
            attendees,
            is_public
        `;

/** Last resort when web-parity list still hits undefined_column (e.g. feedback columns missing). */
const REVIEW_SELECT_MINIMAL = `
            id,
            user_id,
            review_text,
            rating,
            photos,
            created_at,
            setlist,
            likes_count,
            comments_count,
            event_id,
            artist_id,
            venue_id
        `;

function isUndefinedColumnPostgrestError(e: unknown): boolean {
    const code = (e as { code?: string })?.code;
    const msg = String((e as { message?: string })?.message ?? '');
    return code === '42703' || /column .* does not exist/i.test(msg);
}

// ─── Types ────────────────────────────────────────────────────────────────────

type EventSummary = {
    id: string;
    title: string | null;
    event_date: string | null;
    artist_name: string | null;
    venue_name: string | null;
    artist_id?: string | null;
    venue_id?: string | null;
    images?: { url?: string }[] | null;
};

type ReviewRow = {
    id: string;
    user_id: string;
    event_id: string | null;
    rating: number | null;
    review_text: string | null;
    photos: string[] | null;
    videos?: string[] | null;
    ticket_price_paid?: number | null;
    recommend_at_price?: boolean | null;
    created_at: string;
    is_public: boolean;
    // Category ratings
    artist_performance_rating: number | null;
    production_rating: number | null;
    venue_rating: number | null;
    location_rating: number | null;
    value_rating: number | null;
    // Category feedback
    artist_performance_feedback: string | null;
    production_feedback: string | null;
    venue_feedback: string | null;
    location_feedback: string | null;
    value_feedback: string | null;
    // Optional opening act, scored separately from the headliner
    opener_rating?: number | null;
    opener_feedback?: string | null;
    opener_name?: string | null;
    // Direct artist/venue FKs on the review itself
    artist_id?: string | null;
    venue_id?: string | null;
    // Author
    author: { user_id: string; name: string; avatar_url: string | null } | null;
    // Event
    events: EventSummary | null;
    // Engagement
    likes_count: number;
    comments_count: number;
    is_liked_by_user: boolean;
    // Attendees & extras
    attendees?: any[] | null;
    met_on_synth?: boolean | null;
    setlist?: any | null;
    custom_setlist?: any[] | null;
};

type CommentRow = {
    id: string;
    user_id: string;
    comment_text: string;
    created_at: string;
    parent_comment_id?: string | null;
    mentioned_user_ids?: string[] | null;
    author_name?: string;
    author_username?: string | null;
    author_avatar?: string | null;
};

// ─── Comments Sheet ────────────────────────────────────────────────────────────

function mentionHandle(user: { author_username?: string | null; author_name?: string }) {
    const fromUsername = user.author_username?.replace(/^@/, '').trim();
    if (fromUsername) return fromUsername;
    const fromName = (user.author_name || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 30);
    return fromName || 'user';
}

function CommentBodyText({ text }: { text: string }) {
    const segments = parseCommentMentionSegments(text || '');
    return (
        <Text style={cmtStyles.cmtText}>
            {segments.map((seg, i) =>
                seg.type === 'mention' ? (
                    <Text key={i} style={cmtStyles.cmtMention}>@{seg.username}</Text>
                ) : (
                    <Text key={i}>{seg.value}</Text>
                )
            )}
        </Text>
    );
}

function CommentsSheet({
    reviewId,
    sessionUserId,
    visible,
    onClose,
    onCommentAdded,
    focusCommentId,
}: {
    reviewId: string;
    sessionUserId: string | null;
    visible: boolean;
    onClose: () => void;
    onCommentAdded: () => void;
    focusCommentId?: string | null;
}) {
    const insets = useSafeAreaInsets();
    const [comments, setComments] = useState<CommentRow[]>([]);
    const [loadingComments, setLoadingComments] = useState(false);
    const [newComment, setNewComment] = useState('');
    const [posting, setPosting] = useState(false);
    const [replyTo, setReplyTo] = useState<{
        commentId: string;
        userId: string;
        username: string;
        preview: string;
    } | null>(null);
    const [visibleReplies, setVisibleReplies] = useState<Record<string, number>>({});
    const inputRef = React.useRef<TextInput>(null);
    const listRef = React.useRef<FlatList>(null);
    const pendingScrollId = React.useRef<string | null>(null);
    const appliedFocusId = React.useRef<string | null>(null);

    useEffect(() => {
        if (!visible) return;
        void fetchComments();
    }, [visible, reviewId]);

    const listItems = React.useMemo(
        () => flattenVisibleComments(buildCommentTree(comments), visibleReplies),
        [comments, visibleReplies]
    );

    useEffect(() => {
        if (!focusCommentId || comments.length === 0) return;
        if (appliedFocusId.current === focusCommentId) return;
        if (!comments.some((c) => c.id === focusCommentId)) return;
        appliedFocusId.current = focusCommentId;
        const needed = visibleCountsForFocus(buildCommentTree(comments), focusCommentId);
        setVisibleReplies((prev) => mergeVisibleReplyCounts(prev, needed));
        pendingScrollId.current = focusCommentId;
    }, [focusCommentId, comments]);

    const fetchComments = async () => {
        setLoadingComments(true);
        try {
            const { data: entityData, error: entityDataError } = await supabase
                .from('entities')
                .select('id')
                .eq('entity_type', 'review')
                .eq('entity_uuid', reviewId)
                .maybeSingle();
            if (entityDataError) console.warn('[[id]] entityData query failed', entityDataError);

            if (!entityData?.id) {
                setComments([]);
                return [];
            }

            // Do not select mentioned_user_ids: that column is not on production yet,
            // and requesting it makes PostgREST fail the whole read (empty sheet).
            const { data: commentsData, error: commentsDataError } = await supabase
                .from('comments')
                .select('id, user_id, comment_text, created_at, parent_comment_id')
                .eq('entity_id', entityData.id)
                .order('created_at', { ascending: true });
            if (commentsDataError) {
                console.warn('[[id]] commentsData query failed', commentsDataError);
                return undefined;
            }

            if (!commentsData?.length) {
                setComments([]);
                return [];
            }

            const userIds = [...new Set(commentsData.map(c => c.user_id))];
            const { data: profiles, error: profilesError } = await supabase
                .from('users')
                .select('user_id, name, username, avatar_url')
                .in('user_id', userIds);
            if (profilesError) console.warn('[[id]] profiles query failed', profilesError);

            const profileMap = new Map((profiles || []).map(p => [p.user_id, p]));

            const rows = commentsData.map(c => ({
                id: c.id,
                user_id: c.user_id,
                comment_text: c.comment_text,
                created_at: c.created_at,
                parent_comment_id: c.parent_comment_id ?? null,
                mentioned_user_ids: [],
                author_name: profileMap.get(c.user_id)?.name || 'User',
                author_username: profileMap.get(c.user_id)?.username || null,
                author_avatar: profileMap.get(c.user_id)?.avatar_url || null,
            }));
            setComments(rows);
            return rows;
        } catch (err) {
            console.error('Error fetching comments:', err);
            return undefined;
        } finally {
            setLoadingComments(false);
        }
    };

    const startReply = (item: CommentRow) => {
        if (!sessionUserId) return;
        const username = mentionHandle(item);
        const preview = commentTextToPlain(item.comment_text || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 140);
        setReplyTo({
            commentId: item.id,
            userId: item.user_id,
            username,
            preview,
        });
        setNewComment(buildReplyMentionPrefill(username));
        pendingScrollId.current = item.id;
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    const postComment = async () => {
        if (!sessionUserId || !newComment.trim() || posting) return;
        setPosting(true);
        const preparedText = materializeReplyMention(newComment.trim(), replyTo);
        const mentionedUserIds = extractMentionedUserIds(preparedText);
        if (replyTo?.userId && !mentionedUserIds.includes(replyTo.userId)) {
            mentionedUserIds.unshift(replyTo.userId);
        }
        const parentCommentId = replyTo?.commentId;
        const replySnapshot = replyTo;
        const draft = newComment;
        try {
            const { data: entityId, error: entityIdError } = await supabase.rpc('get_or_create_entity', {
                p_entity_type: 'review',
                p_entity_uuid: reviewId,
                p_entity_text_id: null,
            });
            if (entityIdError || !entityId) {
                console.warn('[[id]] entityId query failed', entityIdError);
                setNewComment(draft);
                showToast('Please try again.', { title: 'Could not post comment' });
                return;
            }

            const insertPayload: Record<string, unknown> = {
                user_id: sessionUserId,
                entity_id: entityId,
                comment_text: preparedText,
                parent_comment_id: parentCommentId ?? null,
            };
            if (mentionedUserIds.length > 0) {
                insertPayload.mentioned_user_ids = mentionedUserIds;
            }

            let { error: insertError } = await supabase.from('comments').insert(insertPayload);
            const missingMentions =
                !!insertError &&
                (insertError.code === 'PGRST204' || insertError.code === '42703') &&
                /mentioned_user_ids/i.test(insertError.message || '');
            if (missingMentions) {
                delete insertPayload.mentioned_user_ids;
                ({ error: insertError } = await supabase.from('comments').insert(insertPayload));
            }
            if (insertError) {
                console.warn('[[id]] comment insert failed', insertError);
                setNewComment(draft);
                showToast('Please try again.', { title: 'Could not post comment' });
                return;
            }
            setNewComment('');
            setReplyTo(null);

            // comments_count is maintained by a database trigger on comments. (This used to call
            // increment_review_count with wrong param names, so it always failed silently;
            // calling it correctly would double-count, like likes_count.)
            onCommentAdded();
            const rows = await fetchComments();
            if (replySnapshot?.commentId) {
                pendingScrollId.current = replySnapshot.commentId;
                const tree = buildCommentTree(rows ?? comments);
                const newestChild = [...(rows ?? [])]
                    .filter((row) => row.parent_comment_id === replySnapshot.commentId)
                    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
                    .at(-1);
                setVisibleReplies((prev) =>
                    mergeVisibleReplyCounts(
                        prev,
                        visibleCountsForFocus(tree, newestChild?.id ?? replySnapshot.commentId)
                    )
                );
            }
        } catch (err) {
            console.error('Error posting comment:', err);
        } finally {
            setPosting(false);
        }
    };

    const formatTime = (iso: string) => {
        const d = new Date(iso);
        const now = new Date();
        const diffMs = now.getTime() - d.getTime();
        const diffMin = Math.floor(diffMs / 60000);
        if (diffMin < 1) return 'just now';
        if (diffMin < 60) return `${diffMin}m ago`;
        const diffH = Math.floor(diffMin / 60);
        if (diffH < 24) return `${diffH}h ago`;
        const diffD = Math.floor(diffH / 24);
        return `${diffD}d ago`;
    };

    const renderComment = (item: CommentRow, depth: number) => (
        <View
            key={item.id}
            style={[
                cmtStyles.commentRow,
                depth > 0 && {
                    marginLeft: depth * 22,
                    paddingLeft: 8,
                    borderLeftWidth: 2,
                    borderLeftColor: SynthTokens.colors.neutral200,
                },
            ]}
        >
            {item.author_avatar ? (
                <Image source={{ uri: item.author_avatar }} style={cmtStyles.cmtAvatar} contentFit="cover" />
            ) : (
                <View style={[cmtStyles.cmtAvatar, cmtStyles.cmtAvatarFallback]}>
                    <Text style={cmtStyles.cmtAvatarLetter}>
                        {(item.author_name || '?').charAt(0).toUpperCase()}
                    </Text>
                </View>
            )}
            <View style={cmtStyles.commentBubble}>
                <View style={cmtStyles.cmtNameRow}>
                    <Text style={cmtStyles.cmtAuthor}>{item.author_name}</Text>
                    <Text style={cmtStyles.cmtTime}>{formatTime(item.created_at)}</Text>
                </View>
                <CommentBodyText text={item.comment_text} />
                {sessionUserId ? (
                    <Pressable onPress={() => startReply(item)} hitSlop={8}>
                        <Text style={cmtStyles.replyBtn}>Reply</Text>
                    </Pressable>
                ) : null}
            </View>
        </View>
    );

    useEffect(() => {
        const id = pendingScrollId.current;
        if (!id || !listRef.current) return;
        const index = listItems.findIndex(
            (item) => item.kind === 'comment' && item.comment.id === id
        );
        if (index < 0) return;
        pendingScrollId.current = null;
        requestAnimationFrame(() => {
            listRef.current?.scrollToIndex({ index, viewPosition: 0, animated: true });
        });
    }, [listItems]);

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            onRequestClose={onClose}
        >
            <Pressable style={cmtStyles.overlay} onPress={onClose} />
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={cmtStyles.sheetWrapper}
            >
                <View style={[cmtStyles.sheet, { paddingBottom: overlaySheetBottomPadding(insets.bottom) }]}>
                    <View style={cmtStyles.handle} />
                    <View style={cmtStyles.header}>
                        <SynthText variant="h2" style={cmtStyles.headerTitle}>Comments</SynthText>
                        <Pressable onPress={onClose} style={cmtStyles.closeBtn}>
                            <X size={22} color={SynthTokens.colors.neutral600} />
                        </Pressable>
                    </View>

                    {loadingComments ? (
                        <View style={cmtStyles.centered}>
                            <ActivityIndicator size="small" color={PINK} />
                        </View>
                    ) : comments.length === 0 ? (
                        <View style={cmtStyles.centered}>
                            <SynthText variant="meta" color="secondary">No comments yet</SynthText>
                        </View>
                    ) : (
                        <FlatList
                            ref={listRef}
                            data={listItems}
                            keyExtractor={(item, index) =>
                                item.kind === 'seeMore'
                                    ? `more-${item.parentId}`
                                    : item.comment.id || String(index)
                            }
                            style={cmtStyles.list}
                            contentContainerStyle={{ padding: 16, gap: 12 }}
                            onScrollToIndexFailed={({ index }) => {
                                setTimeout(() => {
                                    listRef.current?.scrollToIndex({ index, viewPosition: 0, animated: true });
                                }, 80);
                            }}
                            renderItem={({ item }) => {
                                if (item.kind === 'seeMore') {
                                    return (
                                        <Pressable
                                            onPress={() =>
                                                setVisibleReplies((prev) => {
                                                    const shown = prev[item.parentId] ?? DEFAULT_VISIBLE_REPLIES;
                                                    return {
                                                        ...prev,
                                                        [item.parentId]: nextVisibleReplyCount(
                                                            shown,
                                                            shown + item.hiddenCount
                                                        ),
                                                    };
                                                })
                                            }
                                            style={[cmtStyles.seeMoreWrap, { marginLeft: item.depth * 22 }]}
                                        >
                                            <Text style={cmtStyles.seeMore}>See more</Text>
                                        </Pressable>
                                    );
                                }
                                return renderComment(item.comment, item.depth);
                            }}
                        />
                    )}

                    {sessionUserId ? (
                        <View>
                            {replyTo ? (
                                <View style={cmtStyles.replyBanner}>
                                    <Text style={cmtStyles.replyBannerText} numberOfLines={2}>
                                        Replying to <Text style={cmtStyles.cmtMention}>@{replyTo.username}</Text>
                                        {replyTo.preview ? `\n${replyTo.preview}` : ''}
                                    </Text>
                                    <Pressable onPress={() => { setReplyTo(null); setNewComment(''); }}>
                                        <Text style={cmtStyles.replyBannerCancel}>Cancel</Text>
                                    </Pressable>
                                </View>
                            ) : null}
                            <View style={cmtStyles.inputRow}>
                                <TextInput
                                    ref={inputRef}
                                    style={cmtStyles.input}
                                    placeholder={
                                        replyTo ? `Reply to @${replyTo.username}…` : 'Add a comment…'
                                    }
                                    placeholderTextColor={SynthTokens.colors.neutral400}
                                    value={newComment}
                                    onChangeText={setNewComment}
                                    multiline
                                    returnKeyType="send"
                                    onSubmitEditing={postComment}
                                />
                                <Pressable
                                    onPress={postComment}
                                    disabled={!newComment.trim() || posting}
                                    style={[cmtStyles.sendBtn, (!newComment.trim() || posting) && cmtStyles.sendBtnDisabled]}
                                >
                                    {posting ? (
                                        <ActivityIndicator size="small" color={SynthTokens.colors.onAccent} />
                                    ) : (
                                        <Send size={18} color={SynthTokens.colors.onAccent} />
                                    )}
                                </Pressable>
                            </View>
                        </View>
                    ) : null}
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const cmtStyles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.4)',
    },
    sheetWrapper: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        maxHeight: '75%',
    },
    sheet: {
        backgroundColor: SynthTokens.colors.neutral0,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        overflow: 'hidden',
        maxHeight: '100%',
    },
    handle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: SynthTokens.colors.neutral200,
        alignSelf: 'center',
        marginTop: 10,
        marginBottom: 4,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: SynthTokens.colors.neutral200,
    },
    headerTitle: { fontWeight: '700' },
    closeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    centered: { padding: 32, alignItems: 'center' },
    list: { flexGrow: 0, maxHeight: 380 },
    commentRow: {
        flexDirection: 'row',
        gap: 10,
        alignItems: 'flex-start',
    },
    cmtAvatar: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: SynthTokens.colors.neutral200,
        flexShrink: 0,
    },
    cmtAvatarFallback: {
        backgroundColor: SynthTokens.colors.neutral200,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cmtAvatarLetter: {
        color: SynthTokens.colors.neutral600,
        fontWeight: '700',
        fontSize: 13,
    },
    commentBubble: {
        flex: 1,
        backgroundColor: SynthTokens.colors.neutral50,
        borderRadius: 12,
        padding: 10,
        gap: 4,
    },
    cmtNameRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    cmtAuthor: {
        fontWeight: '700',
        fontSize: 13,
        color: SynthTokens.colors.neutral900,
    },
    cmtTime: {
        fontSize: 11,
        color: SynthTokens.colors.neutral400,
    },
    cmtText: {
        fontSize: 14,
        color: SynthTokens.colors.neutral900,
        lineHeight: 20,
    },
    cmtMention: {
        color: SynthTokens.colors.brandPink500,
        fontWeight: '600',
    },
    replyRow: {
        marginLeft: 28,
        paddingLeft: 8,
        borderLeftWidth: 2,
        borderLeftColor: SynthTokens.colors.neutral200,
    },
    replyBtn: {
        marginTop: 4,
        fontSize: 12,
        color: SynthTokens.colors.neutral400,
        fontWeight: '600',
    },
    seeMoreWrap: {
        marginLeft: 28,
        paddingVertical: 2,
    },
    seeMore: {
        fontSize: 12,
        color: SynthTokens.colors.neutral400,
        fontWeight: '600',
    },
    replyBanner: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    replyBannerText: {
        fontSize: 12,
        color: SynthTokens.colors.neutral400,
    },
    replyBannerCancel: {
        fontSize: 12,
        color: SynthTokens.colors.neutral600,
        fontWeight: '600',
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 8,
        paddingHorizontal: 16,
        paddingTop: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: SynthTokens.colors.neutral200,
    },
    input: {
        flex: 1,
        backgroundColor: SynthTokens.colors.neutral100,
        borderRadius: 20,
        paddingHorizontal: 14,
        paddingVertical: 10,
        fontSize: 15,
        color: SynthTokens.colors.neutral900,
        maxHeight: 100,
    },
    sendBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: PINK,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    sendBtnDisabled: {
        backgroundColor: SynthTokens.colors.neutral400,
    },
});

// ─── Main screen ──────────────────────────────────────────────────────────────

export default function ReviewDetailScreen() {
    // comments=1: opened from a card's comment button, so start with the comments sheet up.
    const { id, comments, commentId } = useLocalSearchParams<{
        id: string;
        comments?: string;
        commentId?: string;
    }>();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [review, setReview] = useState<ReviewRow | null>(null);
    const [loading, setLoading] = useState(true);
    const [forbidden, setForbidden] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);
    const [reloadKey, setReloadKey] = useState(0);
    const [sessionUserId, setSessionUserId] = useState<string | null>(null);
    const [likesCount, setLikesCount] = useState(0);
    const [commentsCount, setCommentsCount] = useState(0);
    const [isLiked, setIsLiked] = useState(false);
    const [liking, setLiking] = useState(false);
    const [commentsOpen, setCommentsOpen] = useState(comments === '1' || Boolean(commentId));
    const [focusCommentId, setFocusCommentId] = useState<string | null>(
        typeof commentId === 'string' ? commentId : null
    );
    const [shareToChatOpen, setShareToChatOpen] = useState(false);
    const [reportOpen, setReportOpen] = useState(false);
    const [reporting, setReporting] = useState(false);
    const [lastError, setLastError] = useState<{ code?: string; message?: string } | null>(null);

    useEffect(() => {
        if (typeof commentId === 'string' && commentId.trim()) {
            setFocusCommentId(commentId.trim());
            setCommentsOpen(true);
        }
    }, [commentId]);

    // Refetch on every focus so coming Back from an edit never shows the old review.
    useFocusEffect(useCallback(() => {
        let cancelled = false;
        void (async () => {
            setLastError(null);
            try {
                if (!id) {
                    if (__DEV__) setLastError({ message: 'Missing review id in route' });
                    setLoading(false);
                    return;
                }
                // On React Native, getSession() may return null on cold launch while
                // AsyncStorage is still hydrating. Refresh the token if needed so
                // RLS sees an authenticated request and doesn't hide public reviews.
                let { data: { session } } = await supabase.auth.getSession();
                if (!session) {
                    const { data: refreshed, error: refreshedError } = await supabase.auth.refreshSession();
                    if (refreshedError) console.warn('[[id]] refreshed query failed', refreshedError);
                    session = refreshed.session;
                }
                const user = session?.user ?? null;
                if (user) setSessionUserId(user.id);

                // Query the review itself — NO inline joins. Column list matches web ReviewDetailView first;
                // on 42703 (missing column) fall back to minimal select (see reviewService.ts ~672).
                const fetchReview = (selectList: string) =>
                    supabase.from('reviews').select(selectList).eq('id', id).maybeSingle();

                let { data, error } = await fetchReview(REVIEW_SELECT_WEB_PARITY);

                // Cold launch: session can hydrate after first tick — one retry after refresh
                if (!data && !error) {
                    await supabase.auth.refreshSession();
                    const second = await fetchReview(REVIEW_SELECT_WEB_PARITY);
                    data = second.data;
                    error = second.error;
                }

                // A single missing column must not hide the whole breakdown (custom_setlist did
                // exactly that): drop just the column the error names and retry.
                let selectList = REVIEW_SELECT_WEB_PARITY;
                for (let i = 0; i < 3 && error && isUndefinedColumnPostgrestError(error); i++) {
                    const missing = /column reviews\.(\w+) does not exist/.exec(error.message ?? '')?.[1];
                    if (!missing) break;
                    selectList = selectList
                        .split(',')
                        .map(c => c.trim())
                        .filter(c => c && c !== missing)
                        .join(', ');
                    const retry = await fetchReview(selectList);
                    data = retry.data;
                    error = retry.error;
                }

                if (error && isUndefinedColumnPostgrestError(error)) {
                    const fb = await fetchReview(REVIEW_SELECT_MINIMAL);
                    data = fb.data;
                    error = fb.error;
                }

                if (cancelled) return;

                if (error || !data) {
                    // A malformed link is a missing review, not a connection problem.
                    setLoadFailed(!!error && (error as { code?: string }).code !== '22P02');
                    const errObj = error as { code?: string; message?: string } | null;
                    setLastError({
                        code: errObj?.code,
                        message:
                            errObj?.message ??
                            (!data && !error ? 'No row returned (check RLS or id)' : undefined),
                    });
                    if (__DEV__) {
                        console.warn('[review detail] query returned null', {
                            id,
                            message: errObj?.message,
                            code: errObj?.code,
                            details: (error as { details?: string } | null)?.details,
                            hint: (error as { hint?: string } | null)?.hint,
                            error,
                        });
                    } else {
                        console.warn('[review detail] query returned null', { id, error });
                    }
                    setReview(null);
                    setLoading(false);
                    return;
                }

                const row = data as unknown as Record<string, unknown>;

                // Fetch author separately (avoids inner-join exclusion if user row missing)
                let author: ReviewRow['author'] = null;
                try {
                    const { data: authorData, error: authorDataError } = await supabase
                        .from('users')
                        .select('user_id, name, avatar_url')
                        .eq('user_id', String(row.user_id))
                        .maybeSingle();
                    if (authorDataError) console.warn('[[id]] authorData query failed', authorDataError);
                    if (authorData) author = authorData as ReviewRow['author'];
                } catch { /* non-fatal */ }

                // Fetch event separately (avoids inner-join exclusion if event deleted)
                let evOne: EventSummary | null = null;
                if (row.event_id != null) {
                    try {
                        const { data: evData, error: evDataError } = await supabase
                            .from('events')
                            .select('id, title, event_date, artist_id, venue_id, images')
                            .eq('id', String(row.event_id))
                            .maybeSingle();
                        if (evDataError) console.warn('[[id]] evData query failed', evDataError);
                        if (evData) evOne = evData as EventSummary;
                    } catch { /* non-fatal */ }
                }

                if (cancelled) return;

                // Check helpful status for current user (errors are non-fatal, skip if not logged in)
                let likedSet = new Set<string>();
                if (user) {
                    try {
                        likedSet = await ReviewEngagementService.getReviewIdsLikedByUser(user.id, [String(id)]);
                    } catch {
                        // not critical — continue with unliked state
                    }
                }

                if (cancelled) return;

                // Resolve artist/venue names from direct FKs if the event lookup returned nothing
                let resolvedArtistName: string | null = evOne?.artist_name ?? null;
                let resolvedVenueName: string | null = evOne?.venue_name ?? null;
                const directArtistId = row.artist_id != null ? String(row.artist_id) : evOne?.artist_id ?? null;
                const directVenueId = row.venue_id != null ? String(row.venue_id) : evOne?.venue_id ?? null;
                if (!resolvedArtistName && directArtistId) {
                    try {
                        const { data: a, error: aError } = await supabase.from('artists').select('name').eq('id', directArtistId).maybeSingle();
                        if (aError) console.warn('[[id]] a query failed', aError);
                        if (a?.name) resolvedArtistName = a.name;
                    } catch { /* non-fatal */ }
                }
                if (!resolvedVenueName && directVenueId) {
                    try {
                        const { data: v, error: vError } = await supabase.from('venues').select('name').eq('id', directVenueId).maybeSingle();
                        if (vError) console.warn('[[id]] v query failed', vError);
                        if (v?.name) resolvedVenueName = v.name;
                    } catch { /* non-fatal */ }
                }
                let openerName: string | null = null;
                if (row.opener_artist_id) {
                    try {
                        const { data: o } = await supabase.from('artists').select('name').eq('id', String(row.opener_artist_id)).maybeSingle();
                        openerName = o?.name ?? null;
                    } catch { /* non-fatal */ }
                }
                // Most reviews have no event_id; the show date lives on the review itself.
                const reviewShowDate = row.Event_date != null ? String(row.Event_date) : null;
                // Inject resolved names back into evOne so existing render code uses them
                if (evOne) {
                    evOne = { ...evOne, event_date: evOne.event_date ?? reviewShowDate, artist_name: resolvedArtistName, venue_name: resolvedVenueName, artist_id: directArtistId, venue_id: directVenueId };
                } else if (resolvedArtistName || resolvedVenueName || reviewShowDate) {
                    evOne = { id: '', title: null, event_date: reviewShowDate, artist_name: resolvedArtistName, venue_name: resolvedVenueName, artist_id: directArtistId, venue_id: directVenueId };
                }

                const normalized: ReviewRow = {
                    id: String(row.id),
                    user_id: String(row.user_id),
                    event_id: row.event_id != null ? String(row.event_id) : null,
                    artist_id: directArtistId,
                    venue_id: directVenueId,
                    rating: row.rating != null ? Number(row.rating) : null,
                    review_text: row.review_text != null ? String(row.review_text) : null,
                    photos: Array.isArray(row.photos) ? (row.photos as string[]) : null,
                    videos: Array.isArray(row.videos) ? (row.videos as string[]) : null,
                    ticket_price_paid: row.ticket_price_paid != null ? Number(row.ticket_price_paid) : null,
                    recommend_at_price: typeof row.recommend_at_price === 'boolean' ? row.recommend_at_price : null,
                    created_at: String(row.created_at),
                    // Treat null/undefined is_public as public (only block explicit false)
                    is_public: row.is_public !== false,
                    artist_performance_rating: row.artist_performance_rating != null ? Number(row.artist_performance_rating) : null,
                    production_rating: row.production_rating != null ? Number(row.production_rating) : null,
                    venue_rating: row.venue_rating != null ? Number(row.venue_rating) : null,
                    location_rating: row.location_rating != null ? Number(row.location_rating) : null,
                    value_rating: row.value_rating != null ? Number(row.value_rating) : null,
                    artist_performance_feedback: row.artist_performance_feedback != null ? String(row.artist_performance_feedback) : null,
                    production_feedback: row.production_feedback != null ? String(row.production_feedback) : null,
                    venue_feedback: row.venue_feedback != null ? String(row.venue_feedback) : null,
                    location_feedback: row.location_feedback != null ? String(row.location_feedback) : null,
                    value_feedback: row.value_feedback != null ? String(row.value_feedback) : null,
                    opener_rating: row.opener_rating != null ? Number(row.opener_rating) : null,
                    opener_feedback: row.opener_feedback != null ? String(row.opener_feedback) : null,
                    opener_name: openerName,
                    author,
                    events: evOne,
                    likes_count: typeof row.likes_count === 'number' ? row.likes_count : 0,
                    comments_count: typeof row.comments_count === 'number' ? row.comments_count : 0,
                    is_liked_by_user: likedSet.has(String(id)),
                    attendees: Array.isArray(row.attendees) ? row.attendees : null,
                    met_on_synth: typeof row.met_on_synth === 'boolean' ? row.met_on_synth : null,
                    setlist: row.setlist ?? null,
                    custom_setlist: Array.isArray(row.custom_setlist) ? row.custom_setlist : null,
                };

                // No client-side is_public gate: the reviews_select RLS policy already
                // only returns this row if the viewer is allowed to see it (owner,
                // public, a direct friend of the author, or admin) - if the query
                // above returned a row at all, it's visible to this viewer.
                setForbidden(false);
                setLastError(null);
                setReview(normalized);
                setLikesCount(normalized.likes_count);
                setCommentsCount(normalized.comments_count);
                setIsLiked(normalized.is_liked_by_user);
                setLoading(false);
            } catch (err) {
                console.error('[review] load error', err);
                if (!cancelled) {
                    setLastError({
                        message: err instanceof Error ? err.message : String(err),
                    });
                    setLoadFailed(true);
                    setReview(null);
                    setLoading(false);
                }
            }
        })();
        return () => { cancelled = true; };
    }, [id, reloadKey]));

    const onHelpful = async () => {
        if (!sessionUserId || !review || liking) return;
        setLiking(true);
        const wasLiked = isLiked;
        setIsLiked(!wasLiked);
        setLikesCount(c => Math.max(0, wasLiked ? c - 1 : c + 1));
        try {
            await ReviewEngagementService.toggleHelpful(sessionUserId, review.id, wasLiked);
        } catch {
            setIsLiked(wasLiked);
            setLikesCount(c => Math.max(0, wasLiked ? c + 1 : c - 1));
        } finally {
            setLiking(false);
        }
    };

    const onShare = () => {
        if (!review) return;
        if (sessionUserId) {
            setShareToChatOpen(true);
        } else {
            const ev = review.events;
            const headline = ev?.artist_name
                ? `${ev.artist_name}${ev.venue_name ? ` at ${ev.venue_name}` : ''}`
                : 'Concert Review';
            void EventService.shareReviewLink(review.id, { headline, snippet: review.review_text ?? undefined });
        }
    };

    // Success is shown only after the flag row is written.
    const submitReport = async (reason: ReportReason) => {
        if (!review) return;
        setReporting(true);
        try {
            const outcome = await reportContent({ contentType: 'review', contentId: review.id, reason });
            setReportOpen(false);
            showToast(
                outcome === 'already_reported' ? 'You have already reported this review.' : 'Thank you. We will review it shortly.',
                { title: outcome === 'already_reported' ? 'Already reported' : 'Reported' }
            );
        } catch (err) {
            console.warn('Report review failed:', err);
            setReportOpen(false);
            showToast('Please try again.', { title: 'Could not send report' });
        } finally {
            setReporting(false);
        }
    };

    const onOptions = () => {
        if (!review || !sessionUserId) return;
        const isOwner = review.user_id === sessionUserId;
        if (isOwner) {
            Alert.alert(
                'Review options',
                undefined,
                [
                    {
                        text: 'Edit review',
                        onPress: () => router.push(`/review-compose?reviewId=${review.id}` as any),
                    },
                    {
                        text: 'Delete review',
                        style: 'destructive',
                        onPress: () => {
                            Alert.alert('Delete review', 'Are you sure you want to delete this review?', [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                    text: 'Delete',
                                    style: 'destructive',
                                    onPress: async () => {
                                        try {
                                            // supabase-js returns errors instead of throwing.
                                            const { error } = await supabase.from('reviews').delete().eq('id', review.id);
                                            if (error) throw error;
                                            router.back();
                                        } catch (err) {
                                            console.error('Delete failed:', err);
                                            Alert.alert('Could not delete review', 'Please try again.');
                                        }
                                    },
                                },
                            ]);
                        },
                    },
                    { text: 'Cancel', style: 'cancel' },
                ]
            );
        } else {
            Alert.alert(
                'Review options',
                undefined,
                [
                    {
                        text: 'Report review',
                        onPress: () => setReportOpen(true),
                    },
                    {
                        text: 'Block user',
                        style: 'destructive',
                        onPress: () => {
                            Alert.alert('Block user', 'Are you sure you want to block this user?', [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                    text: 'Block',
                                    style: 'destructive',
                                    onPress: async () => {
                                        try {
                                            // Same RPC as web and the chat screen.
                                            const { error } = await supabase.rpc('block_user', {
                                                p_blocked_user_id: review.user_id,
                                                p_block_reason: null,
                                            });
                                            if (error) throw error;
                                            leaveAfterBlock(router);
                                        } catch (err) {
                                            console.error('Block failed:', err);
                                            Alert.alert('Could not block user', 'Please try again.');
                                        }
                                    },
                                },
                            ]);
                        },
                    },
                    { text: 'Cancel', style: 'cancel' },
                ]
            );
        }
    };

    // ─── Loading / error states ───────────────────────────────────────────────

    if (loading) {
        return (
            <>
                <Stack.Screen options={{ headerShown: false }} />
                <View style={[styles.root, styles.centered, { paddingTop: insets.top }]}>
                    <ActivityIndicator size="large" color={MUTED_ICON} />
                </View>
            </>
        );
    }

    if (!review || forbidden) {
        return (
            <>
                <Stack.Screen options={{ headerShown: false }} />
                <View style={[styles.root, { paddingTop: insets.top }]}>
                    <View style={styles.topBar}>
                        <Pressable onPress={() => router.back()} style={styles.back}>
                            <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
                        </Pressable>
                    </View>
                    <View style={styles.centered}>
                        <SynthText variant="h2" style={{ marginBottom: 8 }}>
                            {forbidden ? 'Friends-only review' : loadFailed ? 'Could not load this review' : 'Review not found'}
                        </SynthText>
                        <SynthText variant="body" color="secondary" style={{ textAlign: 'center' }}>
                            {forbidden
                                ? 'You do not have access to this review.'
                                : loadFailed
                                  ? 'Check your connection and try again.'
                                  : 'This review may have been removed or the link is invalid.'}
                        </SynthText>
                        {loadFailed && !forbidden ? (
                            <Pressable
                                onPress={() => {
                                    setLoading(true);
                                    setReloadKey((k) => k + 1);
                                }}
                                accessibilityRole="button"
                                accessibilityLabel="Try again"
                                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, marginTop: 8 }}
                            >
                                <SynthText variant="body" style={{ color: SynthTokens.colors.brandPink500 }}>Try again</SynthText>
                            </Pressable>
                        ) : null}
                        {__DEV__ && lastError && (lastError.code || lastError.message) ? (
                            <SynthText
                                variant="meta"
                                color="secondary"
                                style={{ marginTop: 16, textAlign: 'center', paddingHorizontal: 16 }}
                            >
                                DEBUG: {lastError.code ? `${lastError.code} — ` : ''}
                                {lastError.message ?? '(no message)'}
                            </SynthText>
                        ) : null}
                    </View>
                </View>
            </>
        );
    }

    const ev = review.events;
    const headline =
        ev?.artist_name && ev?.venue_name
            ? `${ev.artist_name} at ${ev.venue_name}`
            : ev?.artist_name || ev?.venue_name || ev?.title?.trim() || 'Concert review';
    const titleText = ev?.artist_name || ev?.venue_name || ev?.title?.trim() || 'Concert review';
    const venueLine = ev?.artist_name && ev?.venue_name ? ev.venue_name : null;
    const eventDate = showLocalDate(ev?.event_date);
    const dateLine =
        eventDate
            ? eventDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
            : null;

    const heroImageUrl =
        (review.photos && review.photos.length > 0 ? review.photos[0] : null) ||
        ev?.images?.[0]?.url ||
        null;

    // The opener sits right under the headliner's row (same as web).
    const categoryRows = withOpenerCategoryRow(reviewCategoryRows(review as unknown as Record<string, unknown>), {
        name: review.opener_name,
        rating: review.opener_rating,
        feedback: review.opener_feedback,
    });
    const overallScore = reviewOverallScore(review as unknown as Record<string, unknown>);
    const reviewText = review.review_text && review.review_text !== 'ATTENDANCE_ONLY' ? review.review_text : null;
    const price = review.ticket_price_paid != null && review.ticket_price_paid > 0 ? review.ticket_price_paid : null;
    const priceLine = [
        price != null ? `Paid $${price.toFixed(2)}` : null,
        review.recommend_at_price == null
            ? null
            : `${price != null ? 'w' : 'W'}orth it at that price: ${review.recommend_at_price ? 'yes' : 'no'}`,
    ]
        .filter(Boolean)
        .join(' · ');

    const photos = review.photos ?? [];
    const morePhotos = heroImageUrl && photos[0] === heroImageUrl ? photos.slice(1) : photos;

    // Attendees may be stored as TEXT[] of JSON strings — normalize first
    const attendeesNormalized: any[] = (review.attendees || []).map((a: any) => {
        if (typeof a === 'string') {
            try { return JSON.parse(a); } catch { return null; }
        }
        return a;
    }).filter(Boolean);
    const taggedAttendees = attendeesNormalized.filter(
        (a: any) => a?.type === 'user' && (a?.name || a?.user_id)
    );

    const songs: any[] = (() => {
        if (review.custom_setlist?.length) {
            const first = review.custom_setlist[0];
            return Array.isArray(first?.songs) ? first.songs : [];
        }
        if (review.setlist?.sets?.set) {
            const sets = review.setlist.sets.set;
            return Array.isArray(sets)
                ? sets.flatMap((s: any) => Array.isArray(s.song) ? s.song : [])
                : [];
        }
        return [];
    })();

    const isOwner = sessionUserId != null && review.user_id === sessionUserId;

    return (
        <>
            <Stack.Screen options={{ headerShown: false }} />
            <View style={[styles.root, { paddingTop: insets.top }]}>
                {/* Header: who wrote it */}
                <View style={styles.topBar}>
                    <Pressable onPress={() => router.back()} style={styles.back} accessibilityLabel="Back">
                        <ChevronLeft size={28} color={SynthTokens.colors.neutral900} />
                    </Pressable>
                    <Pressable
                        style={styles.authorHeaderRow}
                        onPress={() => router.push(`/user/${review.user_id}` as any)}
                        accessibilityRole="link"
                    >
                        {review.author?.avatar_url ? (
                            <Image source={{ uri: review.author.avatar_url }} style={styles.headerAvatar} contentFit="cover" />
                        ) : (
                            <View style={[styles.headerAvatar, styles.avatarFallback]}>
                                <Text style={styles.avatarLetter}>
                                    {(review.author?.name || '?').charAt(0).toUpperCase()}
                                </Text>
                            </View>
                        )}
                        <Text style={styles.headerAuthorName} numberOfLines={1}>
                            {review.author?.name || 'User'}
                        </Text>
                        {!review.is_public ? <Text style={cmtStyles.cmtTime}>Friends only</Text> : null}
                    </Pressable>
                    {isOwner ? (
                        <Pressable
                            onPress={() => router.push(`/review-compose?reviewId=${review.id}` as any)}
                            style={styles.editBtn}
                            accessibilityRole="button"
                            accessibilityLabel="Edit review"
                        >
                            <Text style={styles.editTxt}>Edit</Text>
                        </Pressable>
                    ) : null}
                    <Pressable onPress={onOptions} style={styles.topActionBtn} accessibilityLabel="More options">
                        <MoreVertical size={22} color={SynthTokens.colors.neutral900} />
                    </Pressable>
                </View>

                <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
                    <View style={styles.body}>
                        {/* The show: artist, then venue and date. Both names open their pages. */}
                        <View style={styles.showBlock}>
                            <Text
                                style={styles.title}
                                onPress={ev?.artist_id && ev?.artist_name ? () => router.push(`/artist/${ev.artist_id}` as any) : undefined}
                                accessibilityRole={ev?.artist_id && ev?.artist_name ? 'link' : 'header'}
                            >
                                {titleText}
                            </Text>
                            {venueLine || dateLine ? (
                                <Text style={styles.showMeta}>
                                    {venueLine ? (
                                        <Text
                                            onPress={ev?.venue_id ? () => router.push(`/venue/${ev.venue_id}` as any) : undefined}
                                            accessibilityRole="link"
                                        >
                                            {venueLine}
                                        </Text>
                                    ) : null}
                                    {venueLine && dateLine ? ' · ' : ''}
                                    {dateLine ?? ''}
                                </Text>
                            ) : null}
                        </View>

                        {/* The moment: their score and their words */}
                        {overallScore != null || reviewText ? (
                            <View style={styles.momentBlock}>
                                {overallScore != null ? (
                                    <View style={styles.scoreRow} accessibilityLabel={`Rated ${overallScore.toFixed(1)} out of 5`}>
                                        <Text style={styles.scoreNum}>{overallScore.toFixed(1)}</Text>
                                        <View style={styles.starsRow}>
                                            {[1, 2, 3, 4, 5].map(n => {
                                                const on = overallScore >= n - 0.25;
                                                return (
                                                    <Star
                                                        key={n}
                                                        size={18}
                                                        strokeWidth={on ? 0 : 1.5}
                                                        color={MUTED_ICON}
                                                        fill={on ? SynthTokens.colors.stars : 'transparent'}
                                                    />
                                                );
                                            })}
                                        </View>
                                    </View>
                                ) : null}
                                {reviewText ? <Text style={styles.reviewBody}>{reviewText}</Text> : null}
                            </View>
                        ) : null}

                        {/* Tagged friends */}
                        {taggedAttendees.length > 0 ? (
                            <View style={styles.attendeesRow}>
                                <Text style={styles.withTxt}>With</Text>
                                {taggedAttendees.map((a: any, i: number) => (
                                    <View key={i} style={styles.attendeeChip}>
                                        {a.avatar_url ? (
                                            <Image source={{ uri: a.avatar_url }} style={styles.attendeeAvatar} contentFit="cover" />
                                        ) : (
                                            <View style={[styles.attendeeAvatar, styles.avatarFallback]}>
                                                <Text style={styles.attendeeAvatarLetter}>
                                                    {(a.name || '?').charAt(0).toUpperCase()}
                                                </Text>
                                            </View>
                                        )}
                                        <Text style={styles.attendeeName} numberOfLines={1}>{a.name || 'User'}</Text>
                                    </View>
                                ))}
                                {review.met_on_synth ? <Text style={styles.withTxt}>· met on Synth</Text> : null}
                            </View>
                        ) : null}

                        {/* Photos and videos */}
                        {heroImageUrl ? (
                            <Image source={{ uri: heroImageUrl }} style={styles.hero} contentFit="cover" accessibilityLabel="Photo from the show" />
                        ) : null}
                        {morePhotos.length > 0 ? (
                            <View style={styles.photoGrid}>
                                {morePhotos.map((uri, i) => (
                                    <Image key={i} source={{ uri }} style={styles.photo} contentFit="cover" />
                                ))}
                            </View>
                        ) : null}
                        {review.videos?.length ? (
                            <View style={styles.videos}>
                                {review.videos.map((uri) => (
                                    <ReviewVideoPlayer key={uri} uri={uri} />
                                ))}
                            </View>
                        ) : null}

                        {/* Category breakdown: only what they actually scored or wrote */}
                        {categoryRows.length > 0 ? (
                            <View style={styles.section}>
                                <Text style={styles.sectionHeading}>How it rated</Text>
                                <View style={styles.surface}>
                                    {categoryRows.map(row => (
                                        <View key={row.key} style={styles.catRow}>
                                            <View style={styles.catTop}>
                                                <Text style={styles.catLabel}>{row.label}</Text>
                                                {row.score != null ? (
                                                    <Text style={styles.catScore}>{row.score.toFixed(1)}</Text>
                                                ) : null}
                                            </View>
                                            {row.note ? <Text style={styles.catNote}>{row.note}</Text> : null}
                                        </View>
                                    ))}
                                </View>
                            </View>
                        ) : null}

                        {priceLine ? <Text style={styles.priceLine}>{priceLine}</Text> : null}

                        {/* Setlist */}
                        {songs.length > 0 ? (
                            <View style={styles.section}>
                                <Text style={styles.sectionHeading}>
                                    Setlist <Text style={styles.sectionCount}>· {songs.length} {songs.length === 1 ? 'song' : 'songs'}</Text>
                                </Text>
                                <View style={[styles.surface, styles.setlistSurface]}>
                                    {songs.map((song: any, i: number) => (
                                        <View key={i} style={styles.setlistRow}>
                                            <Text style={styles.setlistNum}>{i + 1}</Text>
                                            <Text style={styles.setlistSong} numberOfLines={1}>
                                                {song.name || song.song_name || 'Unknown'}
                                                {song.cover_artist ? ` (${song.cover_artist})` : ''}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            </View>
                        ) : null}

                        {/* Actions */}
                        <View style={styles.engagementRow}>
                            <Pressable
                                onPress={() => void onHelpful()}
                                style={[styles.engagementBtn, isLiked && styles.engagementBtnOn]}
                                disabled={!sessionUserId || liking}
                                accessibilityState={{ selected: isLiked }}
                            >
                                {liking ? (
                                    <ActivityIndicator size="small" color={PINK} />
                                ) : (
                                    <>
                                        <ThumbsUp
                                            size={16}
                                            color={isLiked ? PINK : SynthTokens.colors.neutral900}
                                            fill={isLiked ? PINK : 'transparent'}
                                        />
                                        <Text style={[styles.engagementBtnTxt, isLiked && styles.engagementBtnTxtOn]}>
                                            {likesCount > 0 ? `${likesCount} helpful` : 'Helpful'}
                                        </Text>
                                    </>
                                )}
                            </Pressable>

                            <Pressable onPress={() => setCommentsOpen(true)} style={styles.engagementBtn}>
                                <MessageCircle size={16} color={SynthTokens.colors.neutral900} />
                                <Text style={styles.engagementBtnTxt}>
                                    {commentsCount > 0 ? `${commentsCount} ${commentsCount === 1 ? 'comment' : 'comments'}` : 'Comment'}
                                </Text>
                            </Pressable>

                            <Pressable onPress={onShare} style={styles.shareBtn} accessibilityLabel="Share review">
                                <Share2 size={18} color={SynthTokens.colors.neutral900} />
                            </Pressable>
                        </View>

                        {ev?.id ? (
                            <Pressable style={styles.eventLink} onPress={() => router.push(`/event/${ev.id}` as any)} accessibilityRole="link">
                                <Text style={styles.eventLinkTxt}>View event</Text>
                            </Pressable>
                        ) : null}
                    </View>
                </ScrollView>
            </View>

            {/* Comments Sheet */}
            <CommentsSheet
                reviewId={review.id}
                sessionUserId={sessionUserId}
                visible={commentsOpen}
                onClose={() => {
                    setCommentsOpen(false);
                    setFocusCommentId(null);
                }}
                onCommentAdded={() => setCommentsCount(c => c + 1)}
                focusCommentId={focusCommentId}
            />

            <Modal visible={reportOpen} transparent animationType="slide" onRequestClose={() => setReportOpen(false)}>
                <Pressable style={cmtStyles.overlay} onPress={() => setReportOpen(false)} accessibilityLabel="Close report" />
                <View style={[cmtStyles.sheetWrapper, styles.reportSheet, { paddingBottom: overlaySheetBottomPadding(insets.bottom) }]}>
                    <SynthText variant="h2">Why are you reporting this review?</SynthText>
                    {REPORT_REASONS.map((r) => (
                        <Pressable
                            key={r.value}
                            accessibilityRole="button"
                            disabled={reporting}
                            onPress={() => void submitReport(r.value)}
                            style={styles.reportRow}
                        >
                            <SynthText variant="body">{r.label}</SynthText>
                        </Pressable>
                    ))}
                </View>
            </Modal>

            {/* Share to Chat */}
            {sessionUserId ? (
                <ShareToChatModal
                    visible={shareToChatOpen}
                    onClose={() => setShareToChatOpen(false)}
                    type="review"
                    entityId={review.id}
                    title={headline}
                    currentUserId={sessionUserId}
                />
            ) : null}
        </>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    reportSheet: { backgroundColor: SynthTokens.colors.neutral50, padding: 16, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
    reportRow: { paddingVertical: 12 },
    root: { flex: 1, backgroundColor: SynthTokens.colors.neutral50 },
    centered: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingLeft: 4,
        paddingRight: 8,
        paddingVertical: 8,
        backgroundColor: SynthTokens.colors.neutral50,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: SynthTokens.colors.neutral200,
    },
    back: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
    topActionBtn: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
    editBtn: { height: 44, paddingHorizontal: 12, justifyContent: 'center' },
    editTxt: { fontSize: 16, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    authorHeaderRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
    headerAvatar: { width: 40, height: 40, borderRadius: 20, flexShrink: 0 },
    headerAuthorName: { flex: 1, fontSize: 16, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    avatarFallback: { backgroundColor: SynthTokens.colors.neutral200, alignItems: 'center', justifyContent: 'center' },
    avatarLetter: { color: SynthTokens.colors.neutral600, fontWeight: '600', fontSize: 15 },
    scroll: {},
    body: { paddingHorizontal: 20, paddingTop: 20, gap: 24 },
    showBlock: { gap: 4 },
    title: { fontSize: 24, lineHeight: 30, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    showMeta: { fontSize: 15, lineHeight: 20, color: SynthTokens.colors.neutral600 },
    momentBlock: { gap: 12 },
    scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    scoreNum: {
        fontSize: 40,
        lineHeight: 44,
        fontWeight: '600',
        letterSpacing: -0.8,
        fontVariant: ['tabular-nums'],
        color: SynthTokens.colors.neutral900,
    },
    starsRow: { flexDirection: 'row', gap: 2 },
    reviewBody: { fontSize: 17, lineHeight: 26, color: SynthTokens.colors.neutral900 },
    withTxt: { fontSize: 15, color: SynthTokens.colors.neutral600 },
    attendeesRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    attendeeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: SynthTokens.colors.neutral100,
        paddingLeft: 4,
        paddingRight: 10,
        paddingVertical: 4,
        borderRadius: 999,
        maxWidth: '100%',
    },
    attendeeAvatar: { width: 24, height: 24, borderRadius: 12 },
    attendeeAvatarLetter: { color: SynthTokens.colors.neutral600, fontWeight: '600', fontSize: 11 },
    attendeeName: { fontSize: 15, fontWeight: '500', color: SynthTokens.colors.neutral900, flexShrink: 1 },
    hero: { width: '100%', aspectRatio: 353 / 250, borderRadius: 12, backgroundColor: SynthTokens.colors.neutral100 },
    photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    photo: { width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: 8, backgroundColor: SynthTokens.colors.neutral100 },
    videos: { gap: 8 },
    section: { gap: 12 },
    sectionHeading: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    sectionCount: { fontWeight: '400', color: SynthTokens.colors.neutral600 },
    surface: {
        backgroundColor: SynthTokens.colors.neutral0,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        padding: 16,
        gap: 16,
    },
    catRow: { gap: 4 },
    catTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
    catLabel: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: SynthTokens.colors.neutral900 },
    catScore: {
        fontSize: 15,
        lineHeight: 20,
        fontWeight: '600',
        fontVariant: ['tabular-nums'],
        color: SynthTokens.colors.neutral900,
    },
    catNote: { fontSize: 15, lineHeight: 22, color: SynthTokens.colors.neutral600 },
    priceLine: { fontSize: 15, lineHeight: 20, color: SynthTokens.colors.neutral600, fontVariant: ['tabular-nums'] },
    setlistSurface: { gap: 8 },
    setlistRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    setlistNum: {
        width: 24,
        fontSize: 15,
        color: SynthTokens.colors.neutral600,
        textAlign: 'right',
        fontVariant: ['tabular-nums'],
    },
    setlistSong: { flex: 1, fontSize: 15, color: SynthTokens.colors.neutral900 },
    engagementRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    engagementBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        height: 44,
        paddingHorizontal: 12,
        borderRadius: SynthTokens.radius.corner,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        backgroundColor: SynthTokens.colors.neutral0,
    },
    engagementBtnOn: { borderColor: PINK },
    engagementBtnTxt: { fontSize: 15, fontWeight: '500', color: SynthTokens.colors.neutral900, fontVariant: ['tabular-nums'] },
    engagementBtnTxtOn: { color: PINK },
    shareBtn: {
        width: 44,
        height: 44,
        borderRadius: SynthTokens.radius.corner,
        borderWidth: 1,
        borderColor: SynthTokens.colors.neutral200,
        backgroundColor: SynthTokens.colors.neutral0,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    eventLink: { alignSelf: 'flex-start', paddingVertical: 12 },
    eventLinkTxt: { fontSize: 15, fontWeight: '600', color: SynthTokens.colors.neutral900, textDecorationLine: 'underline' },
});
