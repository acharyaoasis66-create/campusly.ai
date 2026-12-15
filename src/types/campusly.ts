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

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  college: string;
  department: string;
  course: string;
  academicYear: string;
  interests: string[];
  isPrivate: boolean;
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
  | 'event';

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
  createdAt: TimestampValue;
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
  creatorId: string;
  createdAt: TimestampValue;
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

export type AppRoute =
  | 'feed'
  | 'explore'
  | 'messages'
  | 'communities'
  | 'study'
  | 'opportunities'
  | 'events'
  | 'notifications'
  | 'profile'
  | 'settings';
