export type TimestampValue = string | Date | null;

export type ReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'celebrate';

export type PostType = 'text' | 'image' | 'link' | 'poll';
export type FeedScope = 'public' | 'campus' | 'community';

export interface PollOption {
  id: string;
  text: string;
  votes: number;
}

export interface ReactionCounts {
  like: number;
  love: number;
  haha: number;
  wow: number;
  sad: number;
  celebrate: number;
}

export interface MentionRef {
  userId: string;
  username: string;
  displayName: string;
}

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  college: string;
  collegeVerified?: boolean;
  department: string;
  course: string;
  academicYear: string;
  interests: string[];
  isPrivate: boolean;
  isAdmin?: boolean;
  isFounder?: boolean;
  isVerified?: boolean;
  verifiedAt?: TimestampValue;
  onboardingCompleted: boolean;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface UserPrivateSettings {
  uid: string;
  email: string;
  theme: 'light' | 'dark' | 'system';
  emailNotifications: boolean;
  dmPrivacy: 'everyone' | 'following';
  blockedUserIds: string[];
  updatedAt: TimestampValue;
}

export interface AdminAccountRecord {
  userId: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  college: string;
  collegeVerified: boolean;
  department: string;
  academicYear: string;
  isAdmin: boolean;
  isPrivate: boolean;
  onboardingCompleted: boolean;
  emailConfirmed: boolean;
  authProvider: string;
  createdAt: TimestampValue;
  lastSignInAt: TimestampValue;
  totalCount: number;
}

export type ReportStatus = 'open' | 'reviewed' | 'dismissed' | 'action_taken';

export interface ReportTargetPreview {
  exists: boolean;
  authorId?: string;
  authorUsername?: string;
  authorDisplayName?: string;
  authorAvatarUrl?: string;
  content?: string;
  imageCount?: number;
  imageUrl?: string;
  postId?: string;
  college?: string;
  communityName?: string;
  ownerId?: string;
  createdAt?: TimestampValue;
}

export interface AdminReportRecord {
  id: string;
  reporterId: string;
  reporterUsername: string;
  reporterDisplayName: string;
  reporterAvatarUrl: string;
  targetType: 'post' | 'user' | 'comment' | 'community';
  targetId: string;
  reason: string;
  details: string;
  status: ReportStatus;
  adminNote: string;
  resolvedBy: string | null;
  resolvedAt: TimestampValue;
  createdAt: TimestampValue;
  targetPreview: ReportTargetPreview | null;
}

export type VerificationRequestStatus = 'pending' | 'approved' | 'rejected';

export interface VerificationRequestRecord {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  college: string;
  department: string;
  isVerified: boolean;
  isFounder: boolean;
  reason: string;
  portfolioUrl: string;
  status: VerificationRequestStatus;
  reviewerNote: string;
  reviewedBy: string | null;
  reviewedAt: TimestampValue;
  createdAt: TimestampValue;
}

export interface FollowEdge {
  id: string;
  followerId: string;
  targetId: string;
  status: 'pending' | 'accepted';
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface Post {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  authorCollege: string;
  communityId: string | null;
  communityName: string | null;
  feedScope: FeedScope;
  type: PostType;
  content: string;
  imageUrls: string[];
  linkUrl: string;
  linkTitle: string;
  pollOptions: PollOption[];
  pollTotalVotes: number;
  reactionCounts: ReactionCounts;
  commentsCount: number;
  mentions?: MentionRef[];
  isEdited: boolean;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface CommentItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  parentId: string | null;
  depth: number;
  content: string;
  mentions?: MentionRef[];
  likesCount: number;
  isEdited: boolean;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface ParticipantMiniProfile {
  displayName: string;
  username: string;
  avatarUrl: string;
}

export interface Conversation {
  id: string;
  isGroup?: boolean;
  groupName?: string;
  groupAvatarUrl?: string;
  createdBy?: string | null;
  participantIds: string[];
  participantProfiles: Record<string, ParticipantMiniProfile>;
  lastMessageText: string;
  lastMessageSenderId?: string;
  lastMessageAt?: TimestampValue;
  unreadCounts: Record<string, number>;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  text: string;
  imageUrl?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  replyToId?: string | null;
  replyToText?: string;
  replyToSenderName?: string;
  mentions?: MentionRef[];
  reactions?: Record<string, string>;
  isEdited?: boolean;
  isDeleted?: boolean;
  updatedAt?: TimestampValue;
  readBy: string[];
  createdAt: TimestampValue;
  // Client-only optimistic state
  clientTempId?: string;
  pending?: boolean;
  failed?: boolean;
}

export interface ConversationUserPref {
  conversationId: string;
  userId: string;
  isPinned: boolean;
  isMuted: boolean;
  updatedAt: TimestampValue;
}

export type StoryMediaType = 'image' | 'video';
export type EphemeralPrivacy = 'everyone' | 'followers';

export interface StoryItem {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  mediaUrl: string;
  mediaType: StoryMediaType;
  caption: string;
  privacy: EphemeralPrivacy;
  viewsCount: number;
  createdAt: TimestampValue;
  expiresAt: TimestampValue;
}

export interface StoryView {
  storyId: string;
  viewerId: string;
  viewerName: string;
  viewerUsername: string;
  viewerAvatarUrl: string;
  viewedAt: TimestampValue;
}

export interface StoryReaction {
  storyId: string;
  userId: string;
  emoji: string;
  createdAt: TimestampValue;
}

export interface CampusNote {
  id: string;
  authorId: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  content: string;
  privacy: EphemeralPrivacy;
  createdAt: TimestampValue;
  expiresAt: TimestampValue;
}

export type NotificationType =
  | 'follow'
  | 'follow_request'
  | 'reaction'
  | 'comment'
  | 'reply'
  | 'message'
  | 'story'
  | 'note'
  | 'community'
  | 'opportunity'
  | 'event'
  | 'quest'
  | 'quest_invite'
  | 'call'
  | 'mention'
  | 'lost_found'
  | 'arena';

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  actorAvatarUrl: string;
  type: NotificationType;
  title: string;
  body: string;
  targetType: string;
  targetId: string;
  isRead: boolean;
  createdAt: TimestampValue;
}

export interface Community {
  id: string;
  name: string;
  description: string;
  category: string;
  college: string;
  coverUrl: string;
  isPrivate: boolean;
  ownerId: string;
  memberCount: number;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface CommunityMember {
  userId: string;
  role: 'owner' | 'moderator' | 'member';
  displayName: string;
  username: string;
  avatarUrl: string;
  joinedAt: TimestampValue;
}

export interface StudySpace {
  id: string;
  subject: string;
  courseCode: string;
  title: string;
  description: string;
  college: string;
  creatorId: string;
  creatorName: string;
  createdAt: TimestampValue;
}

export interface StudyResource {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  description: string;
  type: 'notes' | 'guide' | 'past_paper' | 'link';
  topic: string;
  url: string;
  createdAt: TimestampValue;
}

export interface StudyQuestion {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  resolved: boolean;
  answersCount: number;
  createdAt: TimestampValue;
}

export interface StudyAnswer {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  isAccepted: boolean;
  createdAt: TimestampValue;
}

export interface StudyRoomMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  mentions?: MentionRef[];
  createdAt: TimestampValue;
}

export type GroupInviteTargetType = 'community' | 'group_chat';

export interface GroupInviteRecord {
  id: string;
  token: string;
  targetType: GroupInviteTargetType;
  targetId: string;
  createdBy: string;
  expiresAt: TimestampValue;
  usesCount: number;
  createdAt: TimestampValue;
}

export interface GroupInvitePreview {
  valid: boolean;
  reason?: string;
  targetType?: GroupInviteTargetType;
  targetId?: string | null;
  name?: string;
  description?: string;
  category?: string;
  college?: string;
  coverUrl?: string;
  memberCount?: number;
  isPrivate?: boolean;
  inviterName?: string;
  inviterAvatarUrl?: string;
  alreadyMember?: boolean;
  expiresAt?: TimestampValue;
}

export interface GroupInviteAcceptResult {
  joined: boolean;
  alreadyMember: boolean;
  targetType: GroupInviteTargetType;
  targetId: string;
  name: string;
}

export type OpportunityCategory =
  | 'internship'
  | 'hackathon'
  | 'scholarship'
  | 'job'
  | 'competition'
  | 'workshop'
  | 'campus_event'
  | 'program';

export type OpportunitySource = 'campusly' | 'unstop';
export type OpportunityStatus = 'open' | 'expired' | 'unavailable';
export type OpportunityWorkMode = '' | 'online' | 'offline' | 'hybrid';
export type OpportunityParticipationType = '' | 'individual' | 'team' | 'both';

export interface Opportunity {
  id: string;
  title: string;
  organization: string;
  category: OpportunityCategory;
  description: string;
  eligibility: string;
  deadline: string;
  applyUrl: string;
  location: string;
  isRemote: boolean;
  isSampleListing: boolean;
  creatorId: string | null;
  createdAt: TimestampValue;
  source: OpportunitySource;
  externalId?: string | null;
  sourceUrl?: string | null;
  status: OpportunityStatus;
  logoUrl?: string;
  startsAt?: TimestampValue;
  endsAt?: TimestampValue;
  deadlineAt?: TimestampValue;
  eligibleCourses?: string[];
  eligibleYears?: string[];
  workMode?: OpportunityWorkMode;
  rewardText?: string;
  participationType?: OpportunityParticipationType;
  skills?: string[];
  lastVerifiedAt?: TimestampValue;
}

export interface OpportunitySyncErrorDetail {
  scope: string;
  message: string;
  itemId?: string;
}

export interface OpportunitySyncConfig {
  source: string;
  enabled: boolean;
  scheduleHours: number;
  lockAcquiredAt: TimestampValue;
  lastSuccessfulSyncAt: TimestampValue;
  lastAttemptedSyncAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface OpportunitySyncRun {
  id: string;
  source: string;
  triggerType: 'scheduled' | 'manual';
  triggeredBy: string | null;
  status: 'running' | 'completed' | 'partial' | 'failed' | 'skipped_disabled' | 'skipped_locked';
  startedAt: TimestampValue;
  completedAt: TimestampValue;
  discoveredCount: number;
  insertedCount: number;
  updatedCount: number;
  expiredCount: number;
  failedCount: number;
  categoriesSynced: string[];
  errorSummary: string;
  errorDetails: OpportunitySyncErrorDetail[];
}

export interface OpportunitySyncTriggerResult {
  ok: boolean;
  runId?: string;
  status: string;
  discoveredCount: number;
  insertedCount: number;
  updatedCount: number;
  expiredCount: number;
  failedCount: number;
  categoriesSynced: string[];
  errorSummary?: string;
  message?: string;
}

export interface SavedOpportunityRecord {
  opportunityId: string;
  userId: string;
  status: 'saved' | 'applied' | 'interviewing' | 'accepted';
  notes: string;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface CampusEvent {
  id: string;
  title: string;
  description: string;
  category: string;
  college: string;
  location: string;
  isVirtual: boolean;
  startsAt: string;
  endsAt: string;
  organizerId: string;
  organizerName: string;
  communityId: string | null;
  rsvpCount: number;
  createdAt: TimestampValue;
}

export interface EventRsvp {
  userId: string;
  displayName: string;
  status: 'going' | 'interested';
  createdAt: TimestampValue;
}

export type QuestCategory =
  | 'brain_rush'
  | 'build_something'
  | 'campus_missions'
  | 'creative_chaos'
  | 'career_xp'
  | 'social_quests'
  | 'mystery_quests';

export type QuestType = 'solo' | 'team' | 'timed' | 'multi_stage' | 'weekly' | 'event';
export type QuestDifficulty = 'starter' | 'medium' | 'hard' | 'legendary';
export type QuestSubmissionMode = 'auto_puzzle' | 'review';
export type QuestParticipantStatus =
  | 'saved'
  | 'joined'
  | 'in_progress'
  | 'submitted'
  | 'completed'
  | 'rejected';

export interface QuestStage {
  id: string;
  title: string;
  prompt: string;
  hint?: string;
  placeholder?: string;
}

export interface Quest {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: QuestCategory;
  questType: QuestType;
  difficulty: QuestDifficulty;
  estimatedMinutes: number;
  timeLimitMinutes: number | null;
  xpReward: number;
  instructions: string[];
  stages: QuestStage[];
  submissionMode: QuestSubmissionMode;
  submissionTypes: string[];
  minTeamSize: number;
  maxTeamSize: number;
  deadline: string | null;
  isFeatured: boolean;
  isPublished: boolean;
  badgeCode: string;
  badgeLabel: string;
  creatorId: string | null;
  participantsCount: number;
  completionsCount: number;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface QuestParticipant {
  questId: string;
  userId: string;
  status: QuestParticipantStatus;
  teamId: string | null;
  completedStageIds: string[];
  startedAt: TimestampValue;
  completedAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface QuestTeamMember {
  teamId: string;
  questId: string;
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  role: 'leader' | 'member';
  joinedAt: TimestampValue;
}

export interface QuestTeam {
  id: string;
  questId: string;
  name: string;
  leaderId: string;
  inviteCode: string;
  createdAt: TimestampValue;
  members: QuestTeamMember[];
}

export type QuestSubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface QuestSubmission {
  id: string;
  questId: string;
  userId: string;
  teamId: string | null;
  authorDisplayName: string;
  authorUsername: string;
  authorAvatarUrl: string;
  summary: string;
  artifactUrl: string;
  mediaUrl: string;
  fileUrl: string;
  fileName: string;
  status: QuestSubmissionStatus;
  reviewerId: string | null;
  reviewFeedback: string;
  reviewedAt: TimestampValue;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface QuestBadge {
  code: string;
  label: string;
  questId: string;
  awardedAt: string;
}

export interface QuestXpEntry {
  id: string;
  userId: string;
  questId: string;
  xpAmount: number;
  reason: string;
  badgeCode: string;
  badgeLabel: string;
  awardedAt: TimestampValue;
}

export interface UserQuestStats {
  userId: string;
  totalXp: number;
  completedCount: number;
  level: number;
  badges: QuestBadge[];
  showOnLeaderboard: boolean;
  updatedAt: TimestampValue;
}

export interface QuestLeaderboardEntry {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  college: string;
  xp: number;
  completedCount: number;
  level: number;
  badgesCount: number;
}

export interface FriendQuestActivity {
  userId: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  questId: string;
  questTitle: string;
  status: QuestParticipantStatus;
  updatedAt: TimestampValue;
}

export type CallType = 'audio' | 'video';

export type CallStatus =
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'declined'
  | 'missed'
  | 'busy'
  | 'ended'
  | 'failed';

export interface CallSession {
  id: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  callerName: string;
  callerAvatarUrl: string;
  calleeName: string;
  calleeAvatarUrl: string;
  callType: CallType;
  status: CallStatus;
  endedReason: string;
  createdAt: TimestampValue;
  answeredAt: TimestampValue;
  endedAt: TimestampValue;
  expiresAt: TimestampValue;
}

export type CallSignalType = 'offer' | 'answer' | 'ice' | 'hangup' | 'media_state';

export interface CallSignal {
  id: string;
  callId: string;
  senderId: string;
  recipientId: string;
  signalType: CallSignalType;
  payload: Record<string, unknown>;
  createdAt: TimestampValue;
}

export type LostFoundType = 'lost' | 'found';

export type LostFoundStatus = 'active' | 'resolved' | 'closed';

export type LostFoundCategory =
  | 'electronics'
  | 'wallets_money'
  | 'id_cards_documents'
  | 'books_stationery'
  | 'clothing_accessories'
  | 'keys'
  | 'bags'
  | 'jewellery'
  | 'other';

export interface LostFoundMediaItem {
  id: string;
  listingId: string;
  userId: string;
  imageUrl: string;
  storagePath: string;
  sortOrder: number;
  createdAt: TimestampValue;
}

export interface LostFoundListing {
  id: string;
  userId: string;
  listingType: LostFoundType;
  itemName: string;
  category: LostFoundCategory;
  collegeName: string;
  collegeVerified: boolean;
  location: string;
  eventDate: string;
  description: string;
  additionalDetails: string;
  status: LostFoundStatus;
  ownerDisplayName: string;
  ownerUsername: string;
  ownerAvatarUrl: string;
  media: LostFoundMediaItem[];
  resolvedAt: TimestampValue;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export type AppRoute =
  | 'feed'
  | 'arena'
  | 'lost_found'
  | 'explore'
  | 'quests'
  | 'messages'
  | 'communities'
  | 'study'
  | 'opportunities'
  | 'events'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'flip';

