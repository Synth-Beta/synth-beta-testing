export { secureRandomString, constantTimeEqual } from './secureRandom';
export {
  parseShareUrl,
  buildShareLandingUrl,
  buildWebAppUrlFromShare,
  buildWebAppUrlFromShareCanonical,
  PENDING_SHARE_STORAGE_KEY,
  type ShareContentType,
  type PendingShareLink,
} from './shareUrl';
export {
  GOOGLE_CALENDAR_DEFAULT_DURATION_MS,
  buildGoogleCalendarUrl,
  buildGoogleCalendarTitle,
  buildGoogleCalendarLocation,
  buildGoogleCalendarDetails,
  isDateOnlyEventDate,
  type GoogleCalendarEventInput,
  type GoogleCalendarBuildResult,
} from './googleCalendar';
export { showDate, showYmd } from './showDate';
export { getAuthRedirectOrigin } from './siteOrigin';
export type { SynthSupabaseClient } from './supabaseClientType';
export {
  FRIEND_ACCEPTED_RETENTION_MS,
  FRIENDS_HUB_NOTIFICATION_TYPES,
  type FriendsHubNotificationType,
  isFriendsHubNotificationType,
  requestIdFromFriendRequestData,
  deleteExpiredFriendAcceptedNotifications,
  deleteFriendRequestNotificationsByRequestId,
  pruneStaleFriendRequestNotifications,
  acceptFriendRequest,
  declineFriendRequest,
  type MinimalFriendRequestNotification,
} from './friendNotifications';
export { fetchFriendStatus, type FriendStatus, type FriendStatusResult } from './friendStatus';
export {
  type SharedFriendSuggestion,
  getRecommendedFriendsFallback,
  getSimilarUsersToFriend,
  rankFriendSuggestionsForRail,
  createFriendRequest,
  type CreateFriendRequestOutcome,
} from './friendSuggestions';
export {
  type PassportUnlockEntry,
  type PassportUnlockProgress,
  fetchPassportUnlockProgress,
} from './passportProgress';
export { type ProfileStatsSummary, fetchProfileStatsSummary } from './profileStatsCore';
export {
  type ProfileReviewTimelineItem,
  fetchProfileReviewTimeline,
  namesById,
} from './reviewTimelineCore';
export {
  type UserStreamingStatsSnapshot,
  fetchUserStreamingStatsSnapshot,
} from './streamingStatsCore';
export {
  type StreamingProvider,
  type StreamingLinkStatus,
  getStreamingLinkStatus,
  STREAMING_PROVIDER_LABELS,
} from './streamingLinkStatus';
export {
  type SpotifyTimeRange,
  type TopGenreEntry,
  hasPerRangeData,
  hasNonEmptyPerRangeData,
  countPerRangeItems,
  streamingProfileNeedsTrackResync,
  getSpotifyTimeRangeList,
  computeTopGenresFromArtists,
  computeTopGenresFromArtistList,
  computeTopGenresForTimeRange,
  pickTopGenresSnapshot,
  enrichProfileDataWithGenres,
  formatTopGenresForDisplay,
  SPOTIFY_TIME_RANGE_LABELS,
} from './streamingProfileData';
export {
  buildAppleMusicProfile,
  type AppleMusicProfileArtist,
  type AppleMusicProfileTrack,
} from './appleMusicProfile';
export { expoPathForShareTarget } from './expoEntityRoutes';
export {
  resolveNotificationExpoPath,
  type NotificationNavResult,
  type NotificationNavContext,
  type ReviewInvite,
  reviewInviteFromData,
  notificationIdFromPushData,
  isStoredNotificationId,
  isRewindNotification,
  friendIdFromNotification,
  fallbackNotificationTarget,
  NOTIFICATIONS_PAGE_SIZE,
} from './notificationNavigation';
export {
  COMMENT_MENTION_TOKEN_RE,
  buildCommentMentionToken,
  buildReplyMentionPrefill,
  extractMentionedUserIds,
  materializeReplyMention,
  parseCommentMentionSegments,
  commentTextToPlain,
  type CommentMentionSegment,
} from './commentMentions';
export {
  buildCommentThreads,
  buildCommentTree,
  flattenVisibleComments,
  visibleCountsForFocus,
  mergeVisibleReplyCounts,
  resolveThreadRootId,
  visibleReplyCountForFocus,
  nextVisibleReplyCount,
  DEFAULT_VISIBLE_REPLIES,
  SEE_MORE_REPLY_BATCH,
  type ThreadableComment,
  type CommentThread,
  type CommentNode,
  type FlatCommentItem,
} from './commentThreads';
export { getOrCreateDirectChat } from './directChat';
export { getOrCreateGenreChat } from './genreChat';
export {
  createChatCrypto,
  isEncrypted,
  isMessageEncrypted,
  type ChatCrypto,
  type ChatCryptoDeps,
  type ChatKeyStorage,
  type EncryptedMessageRef,
} from './chatCrypto';
export {
  createChatCore,
  looksLikeOpaquePreview,
  normalizeChatSenderProfile,
  resolveSenderDisplayName,
  parseMessageMetadata,
  CHAT_SENDER_NAME_FALLBACK,
  DEFAULT_MESSAGE_LIMIT,
  type ChatCore,
  type ChatCoreDeps,
  type ChatMessageType,
  type ChatAuthorType,
  type ChatSenderProfile,
  type SharedChatMessage,
  type SharedUserChat,
  type FetchUserChatsOptions,
  quotePreview,
  peerLeftNotice,
  __resetReplyColumnProbe,
  type QuotedMessage,
} from './chatCore';
export {
  joinChatPresence,
  formatTypingIndicator,
  TYPING_TIMEOUT_MS,
  TYPING_BROADCAST_INTERVAL_MS,
  type ChatPresenceHandle,
  type ChatPresenceOptions,
  type TypingUser,
} from './chatPresence';
export {
  createChatReactions,
  summarizeReactions,
  __resetReactionsTableProbe,
  DEFAULT_REACTION_EMOJIS,
  type ChatReactions,
  type MessageReactionRow,
  type ReactionSummary,
  type ReactionsByMessage,
} from './chatReactions';
export {
  CHAT_NOTIFICATION_TYPES,
  ENTITY_CHAT_TYPES,
  DEFAULT_CHAT_NOTIFICATION_SETTINGS,
  isChatNotificationType,
  isEntityChatType,
  wouldNotify,
  muteReason,
  type ChatNotificationType,
  type EntityChatType,
  type ChatNotificationSettings,
} from './chatNotificationPolicy';
export {
  loadMemberFriendStatuses,
  type ChatMemberFriendStatus,
} from './chatMembers';
export {
  isChatMuted,
  setChatMuted,
  fetchMutedChatIds,
} from './chatMute';
export {
  SCENE_ROOM_STORAGE_ENTITY_TYPE,
  SCENE_ROOM_IDS,
  SCENE_ROOMS,
  REQUIRED_SCENE_ROOM,
  OPTIONAL_SCENE_ROOM,
  ONBOARDING_MAX_ROOM_JOINS,
  OPTIONAL_SCENE_ROOM_2_ENABLED,
  ONBOARDING_PREFERENCE_IDS,
  ONBOARDING_PREFERENCE_OPTIONS,
  isDcCity,
  isReservedSceneRoomId,
  buildOnboardingJoinPlan,
  pickFeaturedShowForPreference,
  type SceneRoomId,
  type SceneRoomDefinition,
  type OnboardingPreferenceId,
  type OnboardingJoinPlan,
  type FeaturedShowCandidate,
} from './sceneRooms';
export {
  applyOnboardingRoomJoins,
  type ApplyOnboardingRoomJoinsInput,
  type ApplyOnboardingRoomJoinsResult,
} from './onboardingRoomJoin';
export {
  type InAppBrowserHost,
  isIOS,
  isAndroid,
  detectInAppBrowser,
  escapeInAppBrowser,
} from './inAppBrowserEscape';

/** AsyncStorage / SecureStore key for mobile review wizard drafts (parity with web local draft concept). */
export function mobileReviewDraftStorageKey(userId: string): string {
  return `synth.reviewDraft.v1.${userId}`;
}

export {
  ACQUISITION_SOURCE_CANONICAL_ORDER,
  type AcquisitionSource,
  guessAcquisitionSource,
  GENDER_OPTIONS,
} from './acquisitionSources';
export {
  type BucketListFeedEvent,
  type BucketListFeedOptions,
  type RankedBucketArtist,
  getEventsFromRankedArtists,
  weaveBucketListIntoFeed,
  BUCKET_LIST_SPACING,
  BUCKET_LIST_TOP_LIMIT,
} from './bucketListFeed';
export {
  type RatingHighlight,
  type ReviewHighlights,
  type HighlightReviewRow,
  summarizeReviewHighlights,
  fetchReviewHighlights,
  EMPTY_REVIEW_HIGHLIGHTS,
  QUOTE_MIN_RATING,
  type ReviewCategoryRow,
  reviewCategoryRows,
  reviewOverallScore,
} from './reviewHighlights';
export {
  type WovenEntry,
  type NaturalWeaveOptions,
  weaveNaturally,
  planNaturalWeave,
  seededRandom,
  dailySeed,
} from './naturalWeave';
export { shareInFlight, withDeadline } from './shareInFlight';
export { type ReviewMatch, reviewEventMatch, reviewQuoteFor } from './reviewMatch';
export {
  weaveJustAnnouncedIntoFeed,
  JUST_ANNOUNCED_LABEL,
  JUST_ANNOUNCED_PIN_LIMIT,
  JUST_ANNOUNCED_SPACING,
  logJustAnnounced,
} from './justAnnouncedFeed';
export {
  type ArtistAffinity,
  getUserArtistAffinity,
  boostEventsByArtistAffinity,
  __resetArtistAffinityCache,
} from './artistAffinity';
export {
  getUpcomingEventsForGenreChat,
  type NearbyParams,
  type GenreChatEventRow,
} from './genreEvents';
export { GENRE_CHAT_TAG_MAP } from './genreChatTagMap';
export { fetchCalendarRows, CALENDAR_PAGE_ROWS, type CalendarRowsQuery } from './calendarRows';
export { restoreUnsentDraft } from './unsentDraft';
export {
  needsContactEmail,
  contactEmailError,
  deliveryEmail,
  requestContactEmailConfirmation,
  CONTACT_EMAIL_COPY,
} from './contactEmailGate';
export {
  resolveLocation,
  type Coordinates,
  type ResolvedLocation,
  type LocationResolutionInputs,
} from './locationResolution';
export {
  groupTravelPinsByLocation,
  type TravelPinLocation,
  type TravelLocationGroup,
} from './travelMapGrouping';
export {
  searchArtistsFuzzy,
  searchVenuesFuzzy,
  searchUsersFuzzy,
  searchEventsFuzzy,
  searchPastEventsForReview,
  clearCatalogSearchCache,
  scoreNameMatch,
  forgivingIlikePatterns,
  type FuzzyArtistRow,
  type FuzzyVenueRow,
  type FuzzyUserRow,
  type FuzzyEventRow,
  type ReviewEventSearchRow,
} from './forgivingNameSearch';
export {
  PICK5_ORIGIN,
  PICK5_BANDS,
  pick5BandUrl,
  findPick5Band,
  type Pick5Band,
} from './pick5';
export { venueScore } from './venueScore';
export { type ProfileSaveError, describeProfileSaveError } from './profileSaveError';
export { type OnboardingProfileInput, type OnboardingField, ONBOARDING_MIN_AGE, ONBOARDING_BIO_MAX, ONBOARDING_UNDER_AGE_ERROR, AGE_GATE_LOCK_KEY, AGE_GATE_LOCKED_ERROR, ageFromBirthday, ageColumnsFromBirthday, RESERVED_USERNAMES, validateOnboardingProfile, USERNAME_RULE_HINT, isValidUsernameFormat, cleanUsernameInput, normalizeBirthday, isPlaceholderName, isPlaceholderUsername } from './onboardingRules';
export { isEmptySpotifySync, streamingRowHasData, SPOTIFY_EMPTY_SYNC_MESSAGE } from './spotifySyncGuard';
export { checkReviewVideo, REVIEW_VIDEO_MAX_SECONDS, REVIEW_VIDEO_MAX_MB } from './reviewVideo';
export {
  clearEmptiedReviewFields, isDuplicateReview, OtherNightReviewError, photosLeftOutMessage, REVIEW_MAX_PHOTOS, REVIEW_NOT_SAVED,
  ReviewConflictError, SameNightReviewError, showLocalDate,
} from './reviewSave';
export { loadReviewShow, resolveReviewPick, reviewShowColumns, type ReviewPick } from './reviewShow';
export {
  type MusicImportSource,
  type MusicImportArtist,
  type MusicImportTrack,
  type SpotifyExportSummary,
  type MusicImportResult,
  type MusicImportRequest,
  SPOTIFY_EXPORT_URL,
  SPOTIFY_EXPORT_STEPS,
  LASTFM_SPOTIFY_TIP,
  isSpotifyHistoryFile,
  readSpotifyExportFiles,
  summarizeSpotifyExport,
  postMusicImport,
} from './musicImports';
export {
  SECRET_ADMIN_PORTAL_URL,
  SECRET_ADMIN_ALLOWLIST,
  isSecretAdminMenuAllowed,
  type SecretAdminAccessInput,
} from './secretAdminAccess';
export {
  distanceMiles,
  eventLatLng,
  isUsableLatLng,
  sortEventsNearestFirst,
  fetchArtistUpcomingEvents,
  type LatLng,
  type FetchArtistUpcomingOptions,
} from './artistEventsNearby';
export {
  EMPTY_CALENDAR_TASTE,
  genreSlug,
  calendarTasteScore,
  rankCalendarDayEvents,
  loadCalendarTaste,
  type CalendarTaste,
} from './calendarDayRank';
export { spotifyArtistUrl } from './spotifyArtistLink';
export { type FeedHidden, NOTHING_HIDDEN, fetchFeedHidden, isHiddenFromFeed } from './feedHidden';
export { type FeedArea, FRIEND_EVENT_WEAVE, appendFeedPage, isSameFeedArea } from './feedPages';
export {
  SYNTH_REWIND_YEAR,
  SYNTH_REWIND_PATH,
  SYNTH_REWIND_SCHEME,
  JOIN_SYNTH_ORIGIN,
  PENDING_REWIND_STORAGE_KEY,
  type PendingRewind,
  defaultRewindYear,
  buildRewindAppUrl,
  buildRewindSchemeUrl,
  parseRewindUrl,
} from './synthRewind';
export {
  SYNTH_PROFILE_PATH_PREFIX,
  PENDING_PROFILE_STORAGE_KEY,
  SYNTH_WELCOME_PROFILE_USERNAME,
  type PendingProfileLink,
  normalizeProfileUsername,
  buildProfileAppUrl,
  buildWelcomeLaurenProfileUrl,
  parseProfileUrl,
} from './profileDeepLink';
export {
  RESEND_COOLDOWN_SECONDS,
  PASSWORD_MIN_LENGTH,
  PASSWORD_RULES_HINT,
  signupFormError,
  type SignupErrorKind,
  type DescribedAuthError,
  type EmailLinkError,
  type MailboxShortcut,
  retryAfterSecondsFromMessage,
  isEmailNotConfirmedError,
  describeSignupAuthError,
  describeEmailLinkError,
  readEmailLinkErrorFromUrl,
  mailboxShortcutForEmail,
  formatCooldown,
} from './emailVerification';
export {
  type ReviewDuration,
  type OpenerStepInput,
  type OpenerReviewFields,
  OPENER_STEP,
  OPENER_FEEDBACK_MAX,
  OPENER_STEP_LABEL,
  OPENER_SUGGESTIONS,
  reviewTotalSteps,
  reviewTotalStepsFor,
  hasOpenerStep,
  toBaseStep,
  withOpenerStepLabel,
  openerRatingError,
  openerReviewFields,
  openedForLabel,
  asOpenerReviewRow,
  withOpenerCategoryRow,
} from './reviewOpener';
export { FEED_HORIZON_DAYS } from './feedHorizon';
export {
  type EventGuest,
  type GuestGroups,
  type GuestRsvp,
  type GuestScope,
  filterGuests,
  groupGuests,
  guestCountsLabel,
  guestDisplayName,
  guestFriendsLabel,
  guestRsvpFromRelationship,
  loadEventGuests,
  sortGuests,
} from './eventGuests';
