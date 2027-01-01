import { EMPTY_REACTIONS } from '../lib/constants';
import { convertImageToWebp, presetForFolder } from '../lib/imageOptimizer';
import { extractMentionUsernames, resolveMentionsFromText } from '../lib/mentions';
import { formatSupabaseError, MEDIA_BUCKET, supabase } from '../lib/supabase';
import type {
  AdminAccountRecord,
  AdminReportRecord,
  CallSession,
  CallStatus,
  CallType,
  ReportStatus,
  VerificationRequestRecord,
  VerificationRequestStatus,
  CampusEvent,
  CampusNote,
  CommentItem,
  Community,
  CommunityMember,
  Conversation,
  ConversationUserPref,
  DirectMessage,
  EphemeralPrivacy,
  EventRsvp,
  FeedScope,
  FollowEdge,
  MentionRef,
  NotificationItem,
  NotificationType,
  Opportunity,
  OpportunitySyncConfig,
  OpportunitySyncErrorDetail,
  OpportunitySyncRun,
  OpportunitySyncTriggerResult,
  ParticipantMiniProfile,
  PollOption,
  Post,
  PostType,
  ReactionCounts,
  ReactionType,
  SavedOpportunityRecord,
  StoryItem,
  StoryMediaType,
  StoryView,
  StudyAnswer,
  StudyQuestion,
  StudyResource,
  StudyRoomMessage,
  StudySpace,
  UserPrivateSettings,
  UserProfile,
} from '../types/campusly';

export type Unsubscribe = () => void;

function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export interface LiveProfileSnapshot {
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
}

const profileIdentityListeners = new Set<() => void>();
let sharedProfilesChannel: ReturnType<typeof supabase.channel> | null = null;

function ensureProfilesRealtimeBus() {
  if (sharedProfilesChannel) return;
  sharedProfilesChannel = supabase
    .channel('campusly_live_profiles_identity')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, () => {
      for (const listener of profileIdentityListeners) {
        listener();
      }
    })
    .subscribe();
}

export function onProfileIdentityChange(listener: () => void): Unsubscribe {
  ensureProfilesRealtimeBus();
  profileIdentityListeners.add(listener);
  return () => {
    profileIdentityListeners.delete(listener);
  };
}

export function emitLocalProfileIdentityChange(): void {
  for (const listener of profileIdentityListeners) {
    listener();
  }
}

export async function fetchLiveProfileSnapshots(
  userIds: string[],
): Promise<Map<string, LiveProfileSnapshot>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, LiveProfileSnapshot>();
  if (uniqueIds.length === 0) return map;

  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, username, avatar_url')
    .in('id', uniqueIds.slice(0, 150));

  if (error || !data) return map;
  for (const row of data) {
    map.set(String(row.id), {
      uid: String(row.id),
      displayName: row.display_name || 'Campus Student',
      username: row.username || '',
      avatarUrl: row.avatar_url || '',
    });
  }
  return map;
}

async function hydratePostsWithLiveProfiles(posts: Post[]): Promise<Post[]> {
  if (posts.length === 0) return posts;
  const live = await fetchLiveProfileSnapshots(posts.map((p) => p.authorId));
  if (live.size === 0) return posts;
  return posts.map((post) => {
    const p = live.get(post.authorId);
    if (!p) return post;
    return {
      ...post,
      authorAvatarUrl: p.avatarUrl,
      authorDisplayName: p.displayName,
      authorUsername: p.username,
    };
  });
}

async function hydrateCommentsWithLiveProfiles(items: CommentItem[]): Promise<CommentItem[]> {
  if (items.length === 0) return items;
  const live = await fetchLiveProfileSnapshots(items.map((c) => c.authorId));
  if (live.size === 0) return items;
  return items.map((c) => {
    const p = live.get(c.authorId);
    if (!p) return c;
    return {
      ...c,
      authorAvatarUrl: p.avatarUrl,
      authorDisplayName: p.displayName,
      authorUsername: p.username,
    };
  });
}

async function hydrateConversationsWithLiveProfiles(
  conversations: Conversation[],
): Promise<Conversation[]> {
  if (conversations.length === 0) return conversations;
  const allIds: string[] = [];
  for (const c of conversations) {
    for (const id of c.participantIds) allIds.push(id);
  }
  const live = await fetchLiveProfileSnapshots(allIds);
  if (live.size === 0) return conversations;

  return conversations.map((conv) => {
    const nextProfiles: Record<string, ParticipantMiniProfile> = {
      ...(conv.participantProfiles || {}),
    };
    for (const pid of conv.participantIds) {
      const p = live.get(pid);
      if (p) {
        nextProfiles[pid] = {
          displayName: p.displayName,
          username: p.username,
          avatarUrl: p.avatarUrl,
        };
      }
    }
    return { ...conv, participantProfiles: nextProfiles };
  });
}

async function hydrateNotificationsWithLiveProfiles(
  items: NotificationItem[],
): Promise<NotificationItem[]> {
  if (items.length === 0) return items;
  const live = await fetchLiveProfileSnapshots(items.map((n) => n.actorId));
  if (live.size === 0) return items;
  return items.map((n) => {
    const p = live.get(n.actorId);
    if (!p) return n;
    return {
      ...n,
      actorAvatarUrl: p.avatarUrl,
      actorName: p.displayName,
      actorUsername: p.username,
    };
  });
}

async function hydrateStoriesWithLiveProfiles(stories: StoryItem[]): Promise<StoryItem[]> {
  if (stories.length === 0) return stories;
  const live = await fetchLiveProfileSnapshots(stories.map((s) => s.authorId));
  if (live.size === 0) return stories;
  return stories.map((s) => {
    const p = live.get(s.authorId);
    if (!p) return s;
    return {
      ...s,
      authorAvatarUrl: p.avatarUrl,
      authorDisplayName: p.displayName,
      authorUsername: p.username,
    };
  });
}

async function hydrateStoryViewsWithLiveProfiles(views: StoryView[]): Promise<StoryView[]> {
  if (views.length === 0) return views;
  const live = await fetchLiveProfileSnapshots(views.map((v) => v.viewerId));
  if (live.size === 0) return views;
  return views.map((v) => {
    const p = live.get(v.viewerId);
    if (!p) return v;
    return {
      ...v,
      viewerAvatarUrl: p.avatarUrl,
      viewerName: p.displayName,
      viewerUsername: p.username,
    };
  });
}

async function hydrateNotesWithLiveProfiles(notes: CampusNote[]): Promise<CampusNote[]> {
  if (notes.length === 0) return notes;
  const live = await fetchLiveProfileSnapshots(notes.map((n) => n.authorId));
  if (live.size === 0) return notes;
  return notes.map((n) => {
    const p = live.get(n.authorId);
    if (!p) return n;
    return {
      ...n,
      authorAvatarUrl: p.avatarUrl,
      authorDisplayName: p.displayName,
      authorUsername: p.username,
    };
  });
}

async function hydrateCommunityMembersWithLiveProfiles(
  members: CommunityMember[],
): Promise<CommunityMember[]> {
  if (members.length === 0) return members;
  const live = await fetchLiveProfileSnapshots(members.map((m) => m.userId));
  if (live.size === 0) return members;
  return members.map((m) => {
    const p = live.get(m.userId);
    if (!p) return m;
    return {
      ...m,
      avatarUrl: p.avatarUrl,
      displayName: p.displayName,
      username: p.username,
    };
  });
}

/**
 * Best-effort client-side fallback propagation for a user's own denormalized rows
 * (complements the server-side AFTER UPDATE trigger in 20261215_sync_profile_avatar_everywhere.sql).
 */
export async function propagateOwnProfileIdentity(updated: UserProfile): Promise<void> {
  const uid = updated.uid;
  const authorPatch = {
    author_avatar_url: updated.avatarUrl || '',
    author_display_name: updated.displayName,
    author_username: updated.username,
  };

  await Promise.allSettled([
    supabase.from('posts').update(authorPatch).eq('author_id', uid),
    supabase.from('post_comments').update(authorPatch).eq('author_id', uid),
    supabase.from('stories').update(authorPatch).eq('author_id', uid),
    supabase.from('notes').update(authorPatch).eq('author_id', uid),
    supabase
      .from('community_members')
      .update({
        avatar_url: updated.avatarUrl || '',
        display_name: updated.displayName,
        username: updated.username,
      })
      .eq('user_id', uid),
    (async () => {
      const { data: convs } = await supabase
        .from('conversations')
        .select('id, participant_profiles')
        .contains('participant_ids', [uid])
        .limit(60);
      if (!convs || convs.length === 0) return;
      await Promise.allSettled(
        convs.map((c) => {
          const nextProfiles = {
            ...((c.participant_profiles || {}) as Record<string, ParticipantMiniProfile>),
            [uid]: {
              displayName: updated.displayName,
              username: updated.username,
              avatarUrl: updated.avatarUrl || '',
            },
          };
          return supabase
            .from('conversations')
            .update({ participant_profiles: nextProfiles })
            .eq('id', c.id);
        }),
      );
    })(),
  ]);

  emitLocalProfileIdentityChange();
}

function subscribeTable(
  channelName: string,
  table: string,
  filter: string | undefined,
  fetcher: () => Promise<void>,
  refreshOnProfileChange = false,
): Unsubscribe {
  let active = true;
  const safeFetch = () => {
    if (!active) return;
    void fetcher().catch((err) => {
      console.warn(`Supabase refresh skipped (${table}):`, err);
    });
  };

  safeFetch();

  const channel = supabase.channel(`${channelName}_${Math.random().toString(36).slice(2, 8)}`);
  if (filter) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter },
      () => safeFetch(),
    );
  } else {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => safeFetch());
  }
  channel.subscribe();

  const unsubProfile = refreshOnProfileChange ? onProfileIdentityChange(safeFetch) : null;

  return () => {
    active = false;
    unsubProfile?.();
    void supabase.removeChannel(channel);
  };
}

// ============================================================================
// Row Mappers (PostgreSQL snake_case -> TypeScript camelCase)
// ============================================================================
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapProfile(row: any): UserProfile {
  return {
    uid: row.id,
    username: row.username || '',
    displayName: row.display_name || 'Campus Student',
    avatarUrl: row.avatar_url || '',
    coverUrl: row.cover_url || '',
    bio: row.bio || '',
    college: row.college || '',
    collegeVerified: Boolean(row.college_verified),
    department: row.department || '',
    course: row.course || '',
    academicYear: row.academic_year || '',
    interests: Array.isArray(row.interests) ? row.interests : [],
    isPrivate: Boolean(row.is_private),
    isAdmin: Boolean(row.is_admin),
    isFounder: Boolean(row.is_founder),
    isVerified: Boolean(row.is_verified || row.is_founder),
    verifiedAt: row.verified_at ?? null,
    onboardingCompleted: Boolean(row.onboarding_completed),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapPrivateSettings(row: any): UserPrivateSettings {
  return {
    uid: row.user_id,
    email: row.email || '',
    theme: (row.theme || 'light') as UserPrivateSettings['theme'],
    emailNotifications: row.email_notifications ?? true,
    dmPrivacy: (row.dm_privacy || 'everyone') as UserPrivateSettings['dmPrivacy'],
    blockedUserIds: Array.isArray(row.blocked_user_ids) ? row.blocked_user_ids : [],
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapFollow(row: any): FollowEdge {
  return {
    id: row.id,
    followerId: row.follower_id,
    targetId: row.target_id,
    status: row.status,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapPost(row: any): Post {
  const counts = row.reaction_counts && typeof row.reaction_counts === 'object'
    ? { ...EMPTY_REACTIONS, ...row.reaction_counts }
    : { ...EMPTY_REACTIONS };
  return {
    id: row.id,
    authorId: row.author_id,
    authorUsername: row.author_username || '',
    authorDisplayName: row.author_display_name || 'Student',
    authorAvatarUrl: row.author_avatar_url || '',
    authorCollege: row.author_college || '',
    communityId: row.community_id ?? null,
    communityName: row.community_name ?? null,
    feedScope: (row.feed_scope || 'public') as FeedScope,
    type: (row.type || 'text') as PostType,
    content: row.content || '',
    imageUrls: Array.isArray(row.image_urls) ? row.image_urls : [],
    linkUrl: row.link_url || '',
    linkTitle: row.link_title || '',
    pollOptions: Array.isArray(row.poll_options) ? row.poll_options : [],
    pollTotalVotes: Number(row.poll_total_votes || 0),
    reactionCounts: counts,
    commentsCount: Number(row.comments_count || 0),
    mentions: parseMentions(row.mentions),
    isEdited: Boolean(row.is_edited),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseMentions(raw: any): MentionRef[] {
  if (!Array.isArray(raw)) return [];
  const out: MentionRef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const userId = String(item.userId || item.user_id || '').trim();
    const username = String(item.username || '').trim();
    if (!userId || !username || seen.has(userId)) continue;
    seen.add(userId);
    out.push({
      userId,
      username,
      displayName: String(item.displayName || item.display_name || username),
    });
  }
  return out;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapComment(row: any): CommentItem {
  return {
    id: row.id,
    authorId: row.author_id,
    authorUsername: row.author_username || '',
    authorDisplayName: row.author_display_name || 'Student',
    authorAvatarUrl: row.author_avatar_url || '',
    parentId: row.parent_id ?? null,
    depth: Number(row.depth || 0),
    content: row.content || '',
    mentions: parseMentions(row.mentions),
    likesCount: Number(row.likes_count || 0),
    isEdited: Boolean(row.is_edited),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

const GROUP_META_KEY = '__group_meta';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapConversation(row: any): Conversation {
  const rawProfiles =
    row.participant_profiles && typeof row.participant_profiles === 'object'
      ? (row.participant_profiles as Record<string, unknown>)
      : {};
  const meta =
    rawProfiles[GROUP_META_KEY] && typeof rawProfiles[GROUP_META_KEY] === 'object'
      ? (rawProfiles[GROUP_META_KEY] as {
          name?: string;
          avatarUrl?: string;
          createdBy?: string | null;
        })
      : null;

  const participantProfiles: Record<string, ParticipantMiniProfile> = {};
  for (const [key, val] of Object.entries(rawProfiles)) {
    if (key === GROUP_META_KEY || !val || typeof val !== 'object') continue;
    participantProfiles[key] = val as ParticipantMiniProfile;
  }

  const participantIds = Array.isArray(row.participant_ids) ? row.participant_ids : [];
  const isGroup =
    Boolean(row.is_group) ||
    Boolean(meta) ||
    String(row.id || '').startsWith('grp_') ||
    participantIds.length > 2;

  return {
    id: row.id,
    isGroup,
    groupName: String(row.group_name || meta?.name || '').trim(),
    groupAvatarUrl: String(row.group_avatar_url || meta?.avatarUrl || '').trim(),
    createdBy: (row.created_by ?? meta?.createdBy ?? null) as string | null,
    participantIds,
    participantProfiles,
    lastMessageText: row.last_message_text || '',
    lastMessageSenderId: row.last_message_sender_id ?? undefined,
    lastMessageAt: row.last_message_at ?? null,
    unreadCounts: (row.unread_counts || {}) as Record<string, number>,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapDirectMessage(row: any): DirectMessage {
  return {
    id: row.id,
    senderId: row.sender_id,
    text: row.text || '',
    imageUrl: row.image_url || '',
    fileUrl: row.file_url || '',
    fileName: row.file_name || '',
    fileSize: Number(row.file_size || 0),
    fileType: row.file_type || '',
    replyToId: row.reply_to_id ?? null,
    replyToText: row.reply_to_text || '',
    replyToSenderName: row.reply_to_sender_name || '',
    reactions:
      row.reactions && typeof row.reactions === 'object'
        ? (row.reactions as Record<string, string>)
        : {},
    isEdited: Boolean(row.is_edited),
    isDeleted: Boolean(row.is_deleted),
    mentions: parseMentions(row.mentions),
    updatedAt: row.updated_at ?? null,
    readBy: Array.isArray(row.read_by) ? row.read_by : [],
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStory(row: any): StoryItem {
  return {
    id: row.id,
    authorId: row.author_id,
    authorUsername: row.author_username || '',
    authorDisplayName: row.author_display_name || 'Student',
    authorAvatarUrl: row.author_avatar_url || '',
    mediaUrl: row.media_url || '',
    mediaType: (row.media_type === 'video' ? 'video' : 'image') as StoryMediaType,
    caption: row.caption || '',
    privacy: (row.privacy === 'followers' ? 'followers' : 'everyone') as EphemeralPrivacy,
    viewsCount: Number(row.views_count || 0),
    createdAt: row.created_at ?? null,
    expiresAt: row.expires_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStoryView(row: any): StoryView {
  return {
    storyId: row.story_id,
    viewerId: row.viewer_id,
    viewerName: row.viewer_name || 'Student',
    viewerUsername: row.viewer_username || '',
    viewerAvatarUrl: row.viewer_avatar_url || '',
    viewedAt: row.viewed_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapNote(row: any): CampusNote {
  return {
    id: row.id,
    authorId: row.author_id,
    authorUsername: row.author_username || '',
    authorDisplayName: row.author_display_name || 'Student',
    authorAvatarUrl: row.author_avatar_url || '',
    content: row.content || '',
    privacy: (row.privacy === 'followers' ? 'followers' : 'everyone') as EphemeralPrivacy,
    createdAt: row.created_at ?? null,
    expiresAt: row.expires_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapNotification(row: any): NotificationItem {
  return {
    id: row.id,
    recipientId: row.recipient_id,
    actorId: row.actor_id,
    actorName: row.actor_name || '',
    actorUsername: row.actor_username || '',
    actorAvatarUrl: row.actor_avatar_url || '',
    type: row.type as NotificationType,
    title: row.title || '',
    body: row.body || '',
    targetType: row.target_type || '',
    targetId: row.target_id || '',
    isRead: Boolean(row.is_read),
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapCommunity(row: any): Community {
  return {
    id: row.id,
    name: row.name || '',
    description: row.description || '',
    category: row.category || '',
    college: row.college || '',
    coverUrl: row.cover_url || '',
    isPrivate: Boolean(row.is_private),
    ownerId: row.owner_id,
    memberCount: Number(row.member_count || 0),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapCommunityMember(row: any): CommunityMember {
  return {
    userId: row.user_id,
    role: row.role,
    displayName: row.display_name || '',
    username: row.username || '',
    avatarUrl: row.avatar_url || '',
    joinedAt: row.joined_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStudySpace(row: any): StudySpace {
  return {
    id: row.id,
    subject: row.subject || '',
    courseCode: row.course_code || '',
    title: row.title || '',
    description: row.description || '',
    college: row.college || '',
    creatorId: row.creator_id,
    creatorName: row.creator_name || '',
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStudyResource(row: any): StudyResource {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name || '',
    title: row.title || '',
    description: row.description || '',
    type: row.type,
    topic: row.topic || '',
    url: row.url || '',
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStudyQuestion(row: any): StudyQuestion {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name || '',
    title: row.title || '',
    body: row.body || '',
    resolved: Boolean(row.resolved),
    answersCount: Number(row.answers_count || 0),
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStudyAnswer(row: any): StudyAnswer {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name || '',
    body: row.body || '',
    isAccepted: Boolean(row.is_accepted),
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStudyRoomMessage(row: any): StudyRoomMessage {
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name || '',
    text: row.text || '',
    mentions: parseMentions(row.mentions),
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapOpportunity(row: any): Opportunity {
  const source = row.source === 'unstop' ? 'unstop' : 'campusly';
  const status =
    row.status === 'expired' || row.status === 'unavailable' ? row.status : 'open';
  const workMode =
    row.work_mode === 'online' || row.work_mode === 'offline' || row.work_mode === 'hybrid'
      ? row.work_mode
      : '';
  const participationType =
    row.participation_type === 'individual' ||
    row.participation_type === 'team' ||
    row.participation_type === 'both'
      ? row.participation_type
      : '';

  return {
    id: row.id,
    title: row.title || '',
    organization: row.organization || '',
    category: row.category,
    description: row.description || '',
    eligibility: row.eligibility || '',
    deadline: row.deadline || '',
    applyUrl: row.apply_url || row.source_url || '',
    location: row.location || '',
    isRemote: Boolean(row.is_remote),
    isSampleListing: Boolean(row.is_sample_listing),
    creatorId: row.creator_id ?? null,
    createdAt: row.created_at ?? null,
    source,
    externalId: row.external_id ?? null,
    sourceUrl: row.source_url ?? null,
    status,
    logoUrl: row.logo_url || '',
    startsAt: row.starts_at ?? null,
    endsAt: row.ends_at ?? null,
    deadlineAt: row.deadline_at ?? null,
    eligibleCourses: Array.isArray(row.eligible_courses) ? row.eligible_courses.map(String) : [],
    eligibleYears: Array.isArray(row.eligible_years) ? row.eligible_years.map(String) : [],
    workMode,
    rewardText: row.reward_text || '',
    participationType,
    skills: Array.isArray(row.skills) ? row.skills.map(String) : [],
    lastVerifiedAt: row.last_verified_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSavedOpportunity(row: any): SavedOpportunityRecord {
  return {
    opportunityId: row.opportunity_id,
    userId: row.user_id,
    status: row.status,
    notes: row.notes || '',
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapEvent(row: any): CampusEvent {
  return {
    id: row.id,
    title: row.title || '',
    description: row.description || '',
    category: row.category || '',
    college: row.college || '',
    location: row.location || '',
    isVirtual: Boolean(row.is_virtual),
    startsAt: row.starts_at || '',
    endsAt: row.ends_at || '',
    organizerId: row.organizer_id,
    organizerName: row.organizer_name || '',
    communityId: row.community_id ?? null,
    rsvpCount: Number(row.rsvp_count || 0),
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapEventRsvp(row: any): EventRsvp {
  return {
    userId: row.user_id,
    displayName: row.display_name || '',
    status: row.status,
    createdAt: row.created_at ?? null,
  };
}

// ============================================================================
// Media Upload (Supabase Storage)
// ============================================================================
export async function uploadMediaFile(uid: string, folder: string, file: File): Promise<string> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Image must be smaller than 20 MB.');
  }
  const optimizedFile = file.type.startsWith('image/')
    ? await convertImageToWebp(file, presetForFolder(folder))
    : file;
  if (optimizedFile.size > 5 * 1024 * 1024) {
    throw new Error('Image must be smaller than 5 MB.');
  }
  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
  const fallbackExt = optimizedFile.type === 'image/webp' ? 'webp' : 'jpg';
  const safeExt =
    optimizedFile.type === 'image/webp'
      ? 'webp'
      : (optimizedFile.name.split('.').pop() || fallbackExt)
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 6) || fallbackExt;
  const path = `${uid}/${safeFolder}/${makeId('media')}.${safeExt}`;

  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, optimizedFile, {
    cacheControl: '3600',
    upsert: false,
    contentType: optimizedFile.type || undefined,
  });
  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to upload image.'));
  }

  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export async function uploadStoryMediaFile(
  uid: string,
  file: File,
): Promise<{ url: string; mediaType: StoryMediaType }> {
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  if (!isVideo && !isImage) {
    throw new Error('Please choose an image (JPG, PNG, WebP) or video (MP4, WebM, MOV) file.');
  }
  const rawMaxBytes = isVideo ? 25 * 1024 * 1024 : 20 * 1024 * 1024;
  if (file.size > rawMaxBytes) {
    throw new Error(isVideo ? 'Story video must be under 25 MB.' : 'Story image must be under 20 MB.');
  }
  const optimizedFile = isImage ? await convertImageToWebp(file, 'story') : file;
  const maxBytes = isVideo ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
  if (optimizedFile.size > maxBytes) {
    throw new Error(isVideo ? 'Story video must be under 25 MB.' : 'Story image must be under 8 MB.');
  }
  const fallbackExt = isVideo ? 'mp4' : optimizedFile.type === 'image/webp' ? 'webp' : 'jpg';
  const safeExt =
    !isVideo && optimizedFile.type === 'image/webp'
      ? 'webp'
      : (optimizedFile.name.split('.').pop() || fallbackExt)
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 6) || fallbackExt;
  const path = `${uid}/stories/${makeId('story')}.${safeExt}`;

  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, optimizedFile, {
    cacheControl: '3600',
    upsert: false,
    contentType: optimizedFile.type || undefined,
  });
  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to upload story media.'));
  }

  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, mediaType: isVideo ? 'video' : 'image' };
}

export async function uploadAttachmentFile(
  uid: string,
  file: File,
): Promise<{ url: string; name: string; size: number; type: string }> {
  const isImage = file.type.startsWith('image/');
  if (file.size > (isImage ? 20 : 10) * 1024 * 1024) {
    throw new Error(isImage ? 'Image attachment must be smaller than 20 MB.' : 'File attachment must be smaller than 10 MB.');
  }
  const blockedExts = new Set(['exe', 'bat', 'cmd', 'sh', 'msi', 'js', 'html', 'htm', 'svg']);
  const origRawExt = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (blockedExts.has(origRawExt)) {
    throw new Error('This file type cannot be sent for security reasons.');
  }
  const optimizedFile = isImage ? await convertImageToWebp(file, 'message') : file;
  if (optimizedFile.size > 10 * 1024 * 1024) {
    throw new Error('File attachment must be smaller than 10 MB.');
  }
  const safeExt =
    isImage && optimizedFile.type === 'image/webp'
      ? 'webp'
      : (optimizedFile.name.split('.').pop() || 'bin')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 8) || 'bin';
  const path = `${uid}/attachments/${makeId('file')}.${safeExt}`;

  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, optimizedFile, {
    cacheControl: '3600',
    upsert: false,
    contentType: optimizedFile.type || 'application/octet-stream',
  });
  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to upload attachment.'));
  }

  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return {
    url: data.publicUrl,
    name: optimizedFile.name.slice(0, 120),
    size: optimizedFile.size,
    type: optimizedFile.type || 'application/octet-stream',
  };
}

export function extractStoragePathFromUrl(rawUrl: string): string | null {
  const cleaned = String(rawUrl || '')
    .trim()
    .split('?')[0]
    .split('#')[0];
  if (!cleaned) return null;

  let extracted: string | null = null;
  if (/^https?:\/\//i.test(cleaned)) {
    const markers = [
      `/storage/v1/object/public/${MEDIA_BUCKET}/`,
      `/storage/v1/object/sign/${MEDIA_BUCKET}/`,
      `/storage/v1/object/authenticated/${MEDIA_BUCKET}/`,
      `/storage/v1/object/${MEDIA_BUCKET}/`,
    ];
    const lower = cleaned.toLowerCase();
    for (const marker of markers) {
      const idx = lower.indexOf(marker);
      if (idx >= 0) {
        extracted = cleaned.slice(idx + marker.length);
        break;
      }
    }
    if (!extracted) return null;
  } else {
    extracted = cleaned.startsWith(`${MEDIA_BUCKET}/`)
      ? cleaned.slice(`${MEDIA_BUCKET}/`.length)
      : cleaned;
  }

  try {
    extracted = decodeURIComponent(extracted);
  } catch {
    extracted = extracted.replace(/%2F/gi, '/').replace(/%20/g, ' ');
  }

  const normalized = extracted.replace(/^\/+/, '');
  if (
    !normalized ||
    normalized.includes('..') ||
    normalized.includes('\\') ||
    !normalized.includes('/')
  ) {
    return null;
  }
  return normalized;
}

export async function cleanupMediaPathsAfterDbChange(
  urlsOrPaths: Array<string | null | undefined>,
): Promise<void> {
  const paths = Array.from(
    new Set(
      urlsOrPaths
        .map((item) => extractStoragePathFromUrl(String(item || '')))
        .filter((p): p is string => Boolean(p)),
    ),
  );
  if (paths.length === 0) return;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    const headers: Record<string, string> = {};
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    } else {
      return;
    }

    await supabase.functions.invoke('storage-cleanup', {
      body: { action: 'process_paths', paths },
      headers,
    });
  } catch {
    // Database triggers have already persisted paths in storage_deletion_queue for retry
  }
}

export async function cleanupDiscardedMediaUrl(url: string): Promise<void> {
  const path = extractStoragePathFromUrl(url);
  if (!path) return;
  try {
    const { data, error } = await supabase.rpc('request_discarded_media_cleanup', {
      p_urls: [url],
    });
    if (!error) {
      const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
        ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
        : [path];
      await cleanupMediaPathsAfterDbChange(queuedPaths);
    }
  } catch {
    // Non-fatal; unposted uploads are rejected if not owner or still referenced
  }
}


// ============================================================================
// Notifications
// ============================================================================
export async function createNotification(input: {
  recipientId: string;
  actor: Pick<UserProfile, 'uid' | 'displayName' | 'username' | 'avatarUrl'>;
  type: NotificationType;
  title: string;
  body: string;
  targetType: string;
  targetId: string;
}): Promise<void> {
  if (!input.recipientId || input.recipientId === input.actor.uid) return;
  const { error } = await supabase.from('notifications').insert({
    id: makeId('notif'),
    recipient_id: input.recipientId,
    actor_id: input.actor.uid,
    actor_name: input.actor.displayName.slice(0, 80),
    actor_username: input.actor.username.slice(0, 30),
    actor_avatar_url: (input.actor.avatarUrl || '').slice(0, 1024),
    type: input.type,
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 280),
    target_type: input.targetType,
    target_id: input.targetId,
    is_read: false,
  });
  if (error) {
    console.warn('Notification write skipped:', error.message);
  }
}

export function subscribeNotifications(
  uid: string,
  onData: (items: NotificationItem[]) => void,
): Unsubscribe {
  return subscribeTable(
    `notifications_${uid}`,
    'notifications',
    `recipient_id=eq.${uid}`,
    async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('recipient_id', uid)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!error && data) {
        onData(await hydrateNotificationsWithLiveProfiles(data.map(mapNotification)));
      }
    },
    true,
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to mark notification read.'));
}

export async function markAllNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .in('id', ids.slice(0, 400));
  if (error) throw new Error(formatSupabaseError(error, 'Unable to mark notifications read.'));
}

// ============================================================================
// Profiles & Social Graph
// ============================================================================
export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw new Error(formatSupabaseError(error, 'Unable to load profile.'));
  return data ? mapProfile(data) : null;
}

export async function fetchAllProfiles(maxResults = 40): Promise<UserProfile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(maxResults);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to load student directory.'));
  return (data || []).map(mapProfile);
}

export async function getFollowCounts(uid: string): Promise<{ followers: number; following: number }> {
  const [followersRes, followingRes] = await Promise.all([
    supabase
      .from('follows')
      .select('id', { count: 'exact', head: true })
      .eq('target_id', uid)
      .eq('status', 'accepted'),
    supabase
      .from('follows')
      .select('id', { count: 'exact', head: true })
      .eq('follower_id', uid)
      .eq('status', 'accepted'),
  ]);
  return {
    followers: followersRes.count || 0,
    following: followingRes.count || 0,
  };
}

export async function fetchFollowersAndFollowing(uid: string): Promise<{
  followers: FollowEdge[];
  following: FollowEdge[];
  pendingRequests: FollowEdge[];
}> {
  const [targetRes, followerRes] = await Promise.all([
    supabase.from('follows').select('*').eq('target_id', uid).limit(200),
    supabase.from('follows').select('*').eq('follower_id', uid).eq('status', 'accepted').limit(200),
  ]);
  if (targetRes.error) throw new Error(formatSupabaseError(targetRes.error, 'Unable to load followers.'));
  if (followerRes.error) throw new Error(formatSupabaseError(followerRes.error, 'Unable to load following.'));

  const followers: FollowEdge[] = [];
  const pendingRequests: FollowEdge[] = [];
  for (const row of targetRes.data || []) {
    const edge = mapFollow(row);
    if (edge.status === 'accepted') followers.push(edge);
    else pendingRequests.push(edge);
  }
  const following = (followerRes.data || []).map(mapFollow);
  return { followers, following, pendingRequests };
}

export async function toggleFollowUser(
  actor: UserProfile,
  target: UserProfile,
  currentlyFollowingOrPending: boolean,
): Promise<'none' | 'pending' | 'accepted'> {
  const followId = `${actor.uid}_${target.uid}`;
  if (currentlyFollowingOrPending) {
    const { error } = await supabase.from('follows').delete().eq('id', followId);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to unfollow user.'));
    return 'none';
  }

  const status: 'pending' | 'accepted' = target.isPrivate ? 'pending' : 'accepted';
  const { error } = await supabase.from('follows').upsert(
    {
      id: followId,
      follower_id: actor.uid,
      target_id: target.uid,
      status,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'follower_id,target_id' },
  );
  if (error) throw new Error(formatSupabaseError(error, 'Unable to follow user.'));

  await createNotification({
    recipientId: target.uid,
    actor,
    type: status === 'pending' ? 'follow_request' : 'follow',
    title: status === 'pending' ? 'New follow request' : 'New follower',
    body:
      status === 'pending'
        ? `${actor.displayName} requested to follow you.`
        : `${actor.displayName} started following you.`,
    targetType: 'profile',
    targetId: actor.uid,
  });
  return status;
}

export async function respondToFollowRequest(
  followId: string,
  accept: boolean,
  actor: UserProfile,
  requesterId: string,
): Promise<void> {
  if (accept) {
    const { error } = await supabase
      .from('follows')
      .update({ status: 'accepted', updated_at: new Date().toISOString() })
      .eq('id', followId);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to accept follow request.'));
    await createNotification({
      recipientId: requesterId,
      actor,
      type: 'follow',
      title: 'Follow request accepted',
      body: `${actor.displayName} accepted your follow request.`,
      targetType: 'profile',
      targetId: actor.uid,
    });
  } else {
    const { error } = await supabase.from('follows').delete().eq('id', followId);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to decline follow request.'));
  }
}

// ============================================================================
// Posts, Reactions, Polls, Comments, Bookmarks, Reports
// ============================================================================
async function recordContentMentions(params: {
  sourceType: 'post' | 'comment' | 'message' | 'study_message';
  sourceId: string;
  parentId?: string | null;
  authorId: string;
  mentions: MentionRef[];
}): Promise<void> {
  if (!params.mentions.length) return;
  try {
    const rows = params.mentions
      .filter((m) => m.userId && m.userId !== params.authorId && m.userId !== 'followers' && m.userId !== 'all_followers')
      .map((m) => ({
        id: makeId('mnt'),
        source_type: params.sourceType,
        source_id: params.sourceId,
        parent_id: params.parentId || null,
        author_id: params.authorId,
        mentioned_user_id: m.userId,
        mentioned_username: m.username,
      }));
    if (rows.length === 0) return;
    await supabase
      .from('content_mentions')
      .upsert(rows, { onConflict: 'source_type,source_id,mentioned_user_id' });
  } catch {
    // Non-fatal if content_mentions migration hasn't been applied yet
  }
}

export async function fetchPostById(postId: string): Promise<Post | null> {
  if (!postId) return null;
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .eq('id', postId)
    .maybeSingle();
  if (error || !data) return null;
  const hydrated = await hydratePostsWithLiveProfiles([mapPost(data)]);
  return hydrated[0] || null;
}

export async function createPost(input: {
  author: UserProfile;
  feedScope: FeedScope;
  type: PostType;
  content: string;
  imageUrls?: string[];
  linkUrl?: string;
  linkTitle?: string;
  pollOptions?: string[];
  communityId?: string | null;
  communityName?: string | null;
  mentions?: MentionRef[];
}): Promise<Post> {
  const id = makeId('post');
  const trimmedContent = input.content.trim().slice(0, 2000);
  const pollOpts: PollOption[] = (input.pollOptions || [])
    .filter((t) => t.trim().length > 0)
    .slice(0, 6)
    .map((text, idx) => ({ id: `opt_${idx}`, text: text.trim().slice(0, 80), votes: 0 }));

  const resolvedMentions = await resolveMentionsFromText(
    trimmedContent,
    input.mentions || [],
    input.author.uid,
  );

  const baseRow = {
    id,
    author_id: input.author.uid,
    author_username: input.author.username,
    author_display_name: input.author.displayName,
    author_avatar_url: input.author.avatarUrl || '',
    author_college: input.author.college || '',
    community_id: input.communityId || null,
    community_name: input.communityName || null,
    feed_scope: input.feedScope,
    type: input.type,
    content: trimmedContent,
    image_urls: (input.imageUrls || []).slice(0, 4),
    link_url: (input.linkUrl || '').trim().slice(0, 1024),
    link_title: (input.linkTitle || '').trim().slice(0, 160),
    poll_options: pollOpts,
    poll_total_votes: 0,
    reaction_counts: { ...EMPTY_REACTIONS },
    comments_count: 0,
    is_edited: false,
  };

  let { data, error } = await supabase
    .from('posts')
    .insert({ ...baseRow, mentions: resolvedMentions })
    .select('*')
    .single();

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallback = await supabase.from('posts').insert(baseRow).select('*').single();
    data = fallback.data;
    error = fallback.error;
  }

  if (error) throw new Error(formatSupabaseError(error, 'Unable to publish post.'));

  const hasFollowersMention =
    resolvedMentions.some((m) => m.username.toLowerCase() === 'followers') ||
    extractMentionUsernames(trimmedContent).includes('followers');

  const directMentionUserIds = new Set(
    resolvedMentions
      .filter((m) => m.userId !== 'followers' && m.userId !== input.author.uid)
      .map((m) => m.userId),
  );

  let followerRecipients: string[] = [];
  if (hasFollowersMention) {
    try {
      const { data: followRows } = await supabase
        .from('follows')
        .select('follower_id')
        .eq('target_id', input.author.uid)
        .eq('status', 'accepted')
        .limit(1000);
      if (followRows) {
        followerRecipients = followRows
          .map((r) => String(r.follower_id))
          .filter((fid) => fid && fid !== input.author.uid && !directMentionUserIds.has(fid));
      }
    } catch {
      // Non-fatal if follows lookup fails
    }
  }

  if (resolvedMentions.length > 0 || followerRecipients.length > 0) {
    void recordContentMentions({
      sourceType: 'post',
      sourceId: id,
      parentId: input.communityId || null,
      authorId: input.author.uid,
      mentions: resolvedMentions,
    });
    const snippet = trimmedContent.slice(0, 90);
    const notificationPromises: Promise<void>[] = [];

    for (const uid of directMentionUserIds) {
      notificationPromises.push(
        createNotification({
          recipientId: uid,
          actor: input.author,
          type: 'mention',
          title: `${input.author.displayName} mentioned you in a post`,
          body: snippet || 'Tagged you in a campus post',
          targetType: 'post',
          targetId: id,
        }).catch(() => {}),
      );
    }

    for (const fid of followerRecipients) {
      notificationPromises.push(
        createNotification({
          recipientId: fid,
          actor: input.author,
          type: 'mention',
          title: `${input.author.displayName} mentioned you in a post`,
          body: snippet || 'Tagged you in a campus post',
          targetType: 'post',
          targetId: id,
        }).catch(() => {}),
      );
    }

    if (notificationPromises.length > 0) {
      await Promise.all(notificationPromises);
    }
  }

  return mapPost(data);
}

export async function updatePostContent(
  postId: string,
  updates: { content: string; linkUrl?: string; linkTitle?: string; mentions?: MentionRef[] },
): Promise<void> {
  const cleaned = updates.content.trim().slice(0, 2000);
  const resolvedMentions = await resolveMentionsFromText(cleaned, updates.mentions || []);
  const basePatch = {
    content: cleaned,
    link_url: (updates.linkUrl || '').trim().slice(0, 1024),
    link_title: (updates.linkTitle || '').trim().slice(0, 160),
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  let { error } = await supabase
    .from('posts')
    .update({ ...basePatch, mentions: resolvedMentions })
    .eq('id', postId);

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallback = await supabase.from('posts').update(basePatch).eq('id', postId);
    error = fallback.error;
  }

  if (error) throw new Error(formatSupabaseError(error, 'Unable to update post.'));
}

export async function deletePost(postId: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_post_permanently', {
    p_post_id: postId,
  });

  if (!error) {
    const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
      ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
      : [];
    if (queuedPaths.length > 0) {
      void cleanupMediaPathsAfterDbChange(queuedPaths);
    }
    return;
  }

  const msg = formatSupabaseError(error, 'Unable to delete post.');
  if (!msg.toLowerCase().includes('delete_post_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  // Fallback if 20261217_complete_deletion_system.sql hasn't been applied yet
  const { data: postRow } = await supabase
    .from('posts')
    .select('image_urls')
    .eq('id', postId)
    .maybeSingle();

  const { error: delErr } = await supabase.from('posts').delete().eq('id', postId);
  if (delErr) throw new Error(formatSupabaseError(delErr, 'Unable to delete post.'));

  const urls = Array.isArray(postRow?.image_urls) ? (postRow.image_urls as string[]) : [];
  if (urls.length > 0) {
    void cleanupMediaPathsAfterDbChange(urls);
  }
}

export async function fetchFeedPosts(options: {
  pageSize?: number;
  cursor?: string | null;
  authorId?: string;
  communityId?: string;
  campusCollege?: string;
}): Promise<{ posts: Post[]; lastDoc: string | null }> {
  const pageSize = options.pageSize ?? 30;
  let q = supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(pageSize);

  if (options.authorId) {
    q = q.eq('author_id', options.authorId);
  } else if (options.communityId) {
    q = q.eq('community_id', options.communityId);
  } else if (options.campusCollege) {
    q = q.eq('author_college', options.campusCollege);
  }
  if (options.cursor) {
    q = q.lt('created_at', options.cursor);
  }

  const { data, error } = await q;
  if (error) throw new Error(formatSupabaseError(error, 'Unable to load posts.'));
  const posts = await hydratePostsWithLiveProfiles((data || []).map(mapPost));
  const lastDoc = posts.length > 0 ? String(posts[posts.length - 1].createdAt || '') || null : null;
  return { posts, lastDoc };
}

export function subscribeRecentPosts(
  onData: (posts: Post[]) => void,
  options?: { communityId?: string; maxCount?: number },
): Unsubscribe {
  const maxCount = options?.maxCount ?? 40;
  const filter = options?.communityId ? `community_id=eq.${options.communityId}` : undefined;
  return subscribeTable(
    `posts_${options?.communityId || 'global'}`,
    'posts',
    filter,
    async () => {
      let q = supabase.from('posts').select('*').order('created_at', { ascending: false }).limit(maxCount);
      if (options?.communityId) {
        q = q.eq('community_id', options.communityId);
      }
      const { data, error } = await q;
      if (!error && data) {
        onData(await hydratePostsWithLiveProfiles(data.map(mapPost)));
      }
    },
    true,
  );
}

export async function getUserPostReaction(postId: string, uid: string): Promise<ReactionType | null> {
  const { data } = await supabase
    .from('post_reactions')
    .select('type')
    .eq('post_id', postId)
    .eq('user_id', uid)
    .maybeSingle();
  return data ? (data.type as ReactionType) : null;
}

export async function togglePostReaction(input: {
  post: Post;
  actor: UserProfile;
  prevReaction: ReactionType | null;
  nextReaction: ReactionType | null;
  nextCounts: ReactionCounts;
}): Promise<void> {
  if (input.nextReaction === null) {
    const { error } = await supabase
      .from('post_reactions')
      .delete()
      .eq('post_id', input.post.id)
      .eq('user_id', input.actor.uid);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to remove reaction.'));
  } else {
    const { error } = await supabase.from('post_reactions').upsert(
      {
        post_id: input.post.id,
        user_id: input.actor.uid,
        type: input.nextReaction,
      },
      { onConflict: 'post_id,user_id' },
    );
    if (error) throw new Error(formatSupabaseError(error, 'Unable to save reaction.'));
  }

  if (input.nextReaction && input.nextReaction !== input.prevReaction) {
    await createNotification({
      recipientId: input.post.authorId,
      actor: input.actor,
      type: 'reaction',
      title: `New ${input.nextReaction} reaction`,
      body: `${input.actor.displayName} reacted to your post: "${input.post.content.slice(0, 60)}"`,
      targetType: 'post',
      targetId: input.post.id,
    });
  }
}

export async function getUserPollVote(postId: string, uid: string): Promise<string | null> {
  const { data } = await supabase
    .from('poll_votes')
    .select('option_id')
    .eq('post_id', postId)
    .eq('user_id', uid)
    .maybeSingle();
  return data ? String(data.option_id) : null;
}

export async function castPollVote(postId: string, _uid: string, optionId: string): Promise<void> {
  const { error } = await supabase.rpc('cast_poll_vote', {
    p_post_id: postId,
    p_option_id: optionId,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to submit poll vote.'));
}

export async function toggleBookmark(uid: string, postId: string, isBookmarked: boolean): Promise<void> {
  if (isBookmarked) {
    const { error } = await supabase
      .from('bookmarks')
      .delete()
      .eq('user_id', uid)
      .eq('post_id', postId);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to remove bookmark.'));
  } else {
    const { error } = await supabase.from('bookmarks').upsert({
      user_id: uid,
      post_id: postId,
    });
    if (error) throw new Error(formatSupabaseError(error, 'Unable to save bookmark.'));
  }
}

export async function fetchBookmarkedPosts(postIds: string[]): Promise<Post[]> {
  if (!postIds.length) return [];
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .in('id', postIds.slice(0, 30))
    .order('created_at', { ascending: false });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to load saved posts.'));
  return hydratePostsWithLiveProfiles((data || []).map(mapPost));
}

export function subscribeComments(postId: string, onData: (items: CommentItem[]) => void): Unsubscribe {
  return subscribeTable(
    `comments_${postId}`,
    'post_comments',
    `post_id=eq.${postId}`,
    async () => {
      const { data, error } = await supabase
        .from('post_comments')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: true })
        .limit(500);
      if (!error && data) {
        onData(await hydrateCommentsWithLiveProfiles(data.map(mapComment)));
      }
    },
    true,
  );
}

export async function addComment(input: {
  post: Post;
  actor: UserProfile;
  content: string;
  parentId?: string | null;
  parentAuthorId?: string | null;
  depth?: number;
  mentions?: MentionRef[];
}): Promise<void> {
  const id = makeId('cmt');
  const trimmed = input.content.trim().slice(0, 1000);
  const clampedDepth = Math.min(2, Math.max(0, input.depth ?? 0));
  const resolvedMentions = await resolveMentionsFromText(
    trimmed,
    input.mentions || [],
    input.actor.uid,
  );

  const baseRow = {
    id,
    post_id: input.post.id,
    author_id: input.actor.uid,
    author_username: input.actor.username,
    author_display_name: input.actor.displayName,
    author_avatar_url: input.actor.avatarUrl || '',
    parent_id: input.parentId || null,
    depth: clampedDepth,
    content: trimmed,
    likes_count: 0,
    is_edited: false,
  };

  let { error } = await supabase
    .from('post_comments')
    .insert({ ...baseRow, mentions: resolvedMentions });

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallback = await supabase.from('post_comments').insert(baseRow);
    error = fallback.error;
  }

  if (error) throw new Error(formatSupabaseError(error, 'Unable to add comment.'));

  const hasFollowersMention =
    resolvedMentions.some((m) => m.username.toLowerCase() === 'followers') ||
    extractMentionUsernames(trimmed).includes('followers');

  const mentionedIds = new Set(
    resolvedMentions
      .filter((m) => m.userId !== 'followers' && m.userId !== input.actor.uid)
      .map((m) => m.userId),
  );

  let followerRecipients: string[] = [];
  if (hasFollowersMention) {
    try {
      const { data: followRows } = await supabase
        .from('follows')
        .select('follower_id')
        .eq('target_id', input.actor.uid)
        .eq('status', 'accepted')
        .limit(1000);
      if (followRows) {
        followerRecipients = followRows
          .map((r) => String(r.follower_id))
          .filter((fid) => fid && fid !== input.actor.uid && !mentionedIds.has(fid));
      }
    } catch {
      // Non-fatal if follows lookup fails
    }
  }

  const deepTargetId = `${input.post.id}::${id}`;

  if (resolvedMentions.length > 0 || followerRecipients.length > 0) {
    void recordContentMentions({
      sourceType: 'comment',
      sourceId: id,
      parentId: input.post.id,
      authorId: input.actor.uid,
      mentions: resolvedMentions,
    });

    const mentionTitle = input.parentId
      ? `${input.actor.displayName} mentioned you in a reply`
      : `${input.actor.displayName} mentioned you in a comment`;
    const mentionBody = `"${trimmed.slice(0, 85)}"`;

    const commentMentionPromises: Promise<void>[] = [];
    for (const uid of mentionedIds) {
      commentMentionPromises.push(
        createNotification({
          recipientId: uid,
          actor: input.actor,
          type: 'mention',
          title: mentionTitle,
          body: mentionBody,
          targetType: 'post',
          targetId: deepTargetId,
        }).catch(() => {}),
      );
    }
    for (const fid of followerRecipients) {
      commentMentionPromises.push(
        createNotification({
          recipientId: fid,
          actor: input.actor,
          type: 'mention',
          title: mentionTitle,
          body: mentionBody,
          targetType: 'post',
          targetId: deepTargetId,
        }).catch(() => {}),
      );
    }

    if (commentMentionPromises.length > 0) {
      await Promise.all(commentMentionPromises);
    }
  }

  // Send standard comment/reply notification unless that recipient already received a mention notification
  const recipientId = input.parentAuthorId || input.post.authorId;
  const allNotifiedIds = new Set([...mentionedIds, ...followerRecipients]);
  if (recipientId && !allNotifiedIds.has(recipientId)) {
    await createNotification({
      recipientId,
      actor: input.actor,
      type: input.parentId ? 'reply' : 'comment',
      title: input.parentId ? 'New reply' : 'New comment on your post',
      body: `${input.actor.displayName}: "${trimmed.slice(0, 80)}"`,
      targetType: 'post',
      targetId: deepTargetId,
    });
  }
}

export async function editComment(
  _postId: string,
  commentId: string,
  content: string,
  mentions?: MentionRef[],
): Promise<void> {
  const cleaned = content.trim().slice(0, 1000);
  const resolvedMentions = await resolveMentionsFromText(cleaned, mentions || []);
  const basePatch = {
    content: cleaned,
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  let { error } = await supabase
    .from('post_comments')
    .update({ ...basePatch, mentions: resolvedMentions })
    .eq('id', commentId);

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallback = await supabase
      .from('post_comments')
      .update(basePatch)
      .eq('id', commentId);
    error = fallback.error;
  }

  if (error) throw new Error(formatSupabaseError(error, 'Unable to update comment.'));
}

export async function deleteComment(_postId: string, commentId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_comment_permanently', {
    p_comment_id: commentId,
  });
  if (!error) return;

  const msg = formatSupabaseError(error, 'Unable to delete comment.');
  if (!msg.toLowerCase().includes('delete_comment_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  const { error: delErr } = await supabase.from('post_comments').delete().eq('id', commentId);
  if (delErr) throw new Error(formatSupabaseError(delErr, 'Unable to delete comment.'));
}

export async function fetchUserCommentLikes(
  commentIds: string[],
  uid: string,
): Promise<Set<string>> {
  if (!commentIds.length || !uid) return new Set();
  const { data, error } = await supabase
    .from('comment_likes')
    .select('comment_id')
    .eq('user_id', uid)
    .in('comment_id', commentIds.slice(0, 200));
  if (error || !data) return new Set();
  return new Set(data.map((row) => String(row.comment_id)));
}

export async function toggleCommentLike(
  commentId: string,
): Promise<{ liked: boolean; likesCount: number }> {
  const { data, error } = await supabase.rpc('toggle_comment_like', {
    p_comment_id: commentId,
  });
  if (error) {
    throw new Error(
      formatSupabaseError(
        error,
        'Unable to update comment like. Ensure the Phase 2 SQL migration has been applied.',
      ),
    );
  }
  const parsed = (data || {}) as { liked?: boolean; likesCount?: number };
  return {
    liked: Boolean(parsed.liked),
    likesCount: Number(parsed.likesCount ?? 0),
  };
}

export async function likeComment(_postId: string, commentId: string): Promise<void> {
  await toggleCommentLike(commentId);
}

export async function submitReport(input: {
  reporterId: string;
  targetType: 'post' | 'user' | 'comment' | 'community';
  targetId: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const { error } = await supabase.from('reports').insert({
    id: makeId('rep'),
    reporter_id: input.reporterId,
    target_type: input.targetType,
    target_id: input.targetId,
    reason: input.reason.trim().slice(0, 120),
    details: (input.details || '').trim().slice(0, 600),
    status: 'open',
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to submit report.'));
}

// ============================================================================
// Real-Time 1-to-1 Messaging
// ============================================================================
export function getConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export async function ensureConversation(actor: UserProfile, peer: UserProfile): Promise<string> {
  const convId = getConversationId(actor.uid, peer.uid);
  const { data: existing, error: fetchErr } = await supabase
    .from('conversations')
    .select('id')
    .eq('id', convId)
    .maybeSingle();
  if (fetchErr) throw new Error(formatSupabaseError(fetchErr, 'Unable to open conversation.'));

  if (!existing) {
    const profilesMap = {
      [actor.uid]: {
        displayName: actor.displayName,
        username: actor.username,
        avatarUrl: actor.avatarUrl || '',
      },
      [peer.uid]: {
        displayName: peer.displayName,
        username: peer.username,
        avatarUrl: peer.avatarUrl || '',
      },
    };
    const { error } = await supabase.from('conversations').insert({
      id: convId,
      participant_ids: [actor.uid, peer.uid].sort(),
      participant_profiles: profilesMap,
      last_message_text: '',
      unread_counts: { [actor.uid]: 0, [peer.uid]: 0 },
    });
    if (error) throw new Error(formatSupabaseError(error, 'Unable to create conversation.'));
  }
  return convId;
}

export async function createGroupConversation(input: {
  creator: UserProfile;
  members: UserProfile[];
  groupName: string;
  groupAvatarUrl?: string;
}): Promise<string> {
  const cleanName = input.groupName.trim().slice(0, 60);
  if (cleanName.length < 2) {
    throw new Error('Enter a group name (at least 2 characters).');
  }
  const uniqueOthers = Array.from(
    new Map(
      input.members
        .filter((m) => m.uid && m.uid !== input.creator.uid)
        .map((m) => [m.uid, m]),
    ).values(),
  );
  if (uniqueOthers.length < 1) {
    throw new Error('Select at least 1 classmate to create a group.');
  }

  const convId = makeId('grp');
  const now = new Date().toISOString();
  const cleanAvatar = (input.groupAvatarUrl || '').trim().slice(0, 1024);

  const participantIds = [input.creator.uid, ...uniqueOthers.map((m) => m.uid)];
  const profilesMap: Record<string, unknown> = {
    [input.creator.uid]: {
      displayName: input.creator.displayName,
      username: input.creator.username,
      avatarUrl: input.creator.avatarUrl || '',
    },
  };
  const unreadCounts: Record<string, number> = { [input.creator.uid]: 0 };

  for (const member of uniqueOthers) {
    profilesMap[member.uid] = {
      displayName: member.displayName,
      username: member.username,
      avatarUrl: member.avatarUrl || '',
    };
    unreadCounts[member.uid] = 1;
  }

  const groupMeta = {
    name: cleanName,
    avatarUrl: cleanAvatar,
    createdBy: input.creator.uid,
  };

  // Always embed __group_meta as fallback metadata so group details survive even if native columns are added later
  const profilesWithMeta = { ...profilesMap, [GROUP_META_KEY]: groupMeta };

  let { error } = await supabase.from('conversations').insert({
    id: convId,
    is_group: true,
    group_name: cleanName,
    group_avatar_url: cleanAvatar,
    created_by: input.creator.uid,
    participant_ids: participantIds,
    participant_profiles: profilesWithMeta,
    last_message_text: `${input.creator.displayName} created "${cleanName}"`,
    last_message_sender_id: input.creator.uid,
    last_message_at: now,
    unread_counts: unreadCounts,
  });

  // Seamless fallback if 20261215_group_chats.sql columns haven't been run yet
  if (error && error.message?.toLowerCase().includes('column')) {
    const fallbackRes = await supabase.from('conversations').insert({
      id: convId,
      participant_ids: participantIds,
      participant_profiles: profilesWithMeta,
      last_message_text: `${input.creator.displayName} created "${cleanName}"`,
      last_message_sender_id: input.creator.uid,
      last_message_at: now,
      unread_counts: unreadCounts,
    });
    error = fallbackRes.error;
  }

  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to create group chat.'));
  }

  await Promise.all(
    uniqueOthers.map((member) =>
      createNotification({
        recipientId: member.uid,
        actor: input.creator,
        type: 'message',
        title: `Added to ${cleanName}`,
        body: `${input.creator.displayName} added you to a Campusly group chat.`,
        targetType: 'conversation',
        targetId: convId,
      }).catch(() => {}),
    ),
  );

  return convId;
}

export async function updateGroupConversation(input: {
  conversation: Conversation;
  actor: UserProfile;
  groupName?: string;
  groupAvatarUrl?: string;
  addMembers?: UserProfile[];
}): Promise<void> {
  const nextName = (input.groupName ?? input.conversation.groupName ?? '').trim().slice(0, 60);
  if (nextName.length < 2) {
    throw new Error('Group name must be at least 2 characters.');
  }
  const nextAvatar = (input.groupAvatarUrl ?? input.conversation.groupAvatarUrl ?? '')
    .trim()
    .slice(0, 1024);

  const existingIds = new Set(input.conversation.participantIds);
  const newMembers = (input.addMembers || []).filter((m) => m.uid && !existingIds.has(m.uid));
  const nextParticipantIds = [
    ...input.conversation.participantIds,
    ...newMembers.map((m) => m.uid),
  ];

  const nextProfiles: Record<string, unknown> = {
    ...input.conversation.participantProfiles,
    [GROUP_META_KEY]: {
      name: nextName,
      avatarUrl: nextAvatar,
      createdBy: input.conversation.createdBy || input.actor.uid,
    },
  };
  const nextUnread: Record<string, number> = { ...input.conversation.unreadCounts };

  for (const m of newMembers) {
    nextProfiles[m.uid] = {
      displayName: m.displayName,
      username: m.username,
      avatarUrl: m.avatarUrl || '',
    };
    nextUnread[m.uid] = nextUnread[m.uid] || 0;
  }

  const now = new Date().toISOString();
  let { error } = await supabase
    .from('conversations')
    .update({
      group_name: nextName,
      group_avatar_url: nextAvatar,
      participant_ids: nextParticipantIds,
      participant_profiles: nextProfiles,
      unread_counts: nextUnread,
      updated_at: now,
    })
    .eq('id', input.conversation.id);

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallbackRes = await supabase
      .from('conversations')
      .update({
        participant_ids: nextParticipantIds,
        participant_profiles: nextProfiles,
        unread_counts: nextUnread,
        updated_at: now,
      })
      .eq('id', input.conversation.id);
    error = fallbackRes.error;
  }

  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to update group details.'));
  }

  const oldGroupAvatar = input.conversation.groupAvatarUrl || '';
  if (input.groupAvatarUrl !== undefined && oldGroupAvatar && oldGroupAvatar !== nextAvatar) {
    void cleanupMediaPathsAfterDbChange([oldGroupAvatar]);
  }

  if (newMembers.length > 0) {
    await Promise.all(
      newMembers.map((member) =>
        createNotification({
          recipientId: member.uid,
          actor: input.actor,
          type: 'message',
          title: `Added to ${nextName}`,
          body: `${input.actor.displayName} added you to ${nextName}.`,
          targetType: 'conversation',
          targetId: input.conversation.id,
        }).catch(() => {}),
      ),
    );
  }
}

export async function leaveGroupConversation(conversationId: string): Promise<void> {
  const { data, error } = await supabase.rpc('leave_group_conversation', {
    p_conversation_id: conversationId,
  });
  if (error) {
    const msg = formatSupabaseError(error);
    if (msg.toLowerCase().includes('leave_group_conversation') || msg.toLowerCase().includes('pgrst202')) {
      throw new Error(
        'Run supabase/migrations/20261215_group_chats.sql in Supabase SQL Editor to enable leaving group chats.',
      );
    }
    throw new Error(formatSupabaseError(error, 'Unable to leave group chat.'));
  }

  const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
    ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
    : [];
  if (queuedPaths.length > 0) {
    void cleanupMediaPathsAfterDbChange(queuedPaths);
  }
}

export function subscribeConversations(
  uid: string,
  onData: (items: Conversation[]) => void,
): Unsubscribe {
  return subscribeTable(
    `conversations_${uid}`,
    'conversations',
    undefined,
    async () => {
      const { data, error } = await supabase
        .from('conversations')
        .select('*')
        .contains('participant_ids', [uid])
        .order('updated_at', { ascending: false })
        .limit(50);
      if (!error && data) {
        onData(await hydrateConversationsWithLiveProfiles(data.map(mapConversation)));
      }
    },
    true,
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  pageLimit: number,
  onData: (messages: DirectMessage[], oldestCursor: string | null) => void,
): Unsubscribe {
  return subscribeTable(
    `dm_${conversationId}`,
    'direct_messages',
    `conversation_id=eq.${conversationId}`,
    async () => {
      const { data, error } = await supabase
        .from('direct_messages')
        .select('*')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: false })
        .limit(pageLimit);
      if (!error && data) {
        const msgs = data.map(mapDirectMessage).reverse();
        const oldestCursor = msgs.length > 0 ? String(msgs[0].createdAt || '') || null : null;
        onData(msgs, oldestCursor);
      }
    },
  );
}

export async function fetchOlderMessages(
  conversationId: string,
  beforeCursor: string,
  pageLimit = 25,
): Promise<{ messages: DirectMessage[]; oldestDoc: string | null }> {
  const { data, error } = await supabase
    .from('direct_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .lt('created_at', beforeCursor)
    .order('created_at', { ascending: false })
    .limit(pageLimit);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to load older messages.'));
  const msgs = (data || []).map(mapDirectMessage).reverse();
  const oldestDoc = msgs.length > 0 ? String(msgs[0].createdAt || '') || null : null;
  return { messages: msgs, oldestDoc };
}

export function formatCallDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  if (safe < 60) return `${safe}s`;
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapCallSessionRow(row: any): CallSession {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    callerId: row.caller_id,
    calleeId: row.callee_id,
    callerName: row.caller_name || 'Student',
    callerAvatarUrl: row.caller_avatar_url || '',
    calleeName: row.callee_name || 'Student',
    calleeAvatarUrl: row.callee_avatar_url || '',
    callType: (row.call_type === 'video' ? 'video' : 'audio') as CallType,
    status: (row.status || 'ringing') as CallStatus,
    endedReason: row.ended_reason || '',
    createdAt: row.created_at ?? null,
    answeredAt: row.answered_at ?? null,
    endedAt: row.ended_at ?? null,
    expiresAt: row.expires_at ?? null,
  };
}

export function subscribeConversationCalls(
  conversationId: string,
  pageLimit: number,
  onData: (calls: CallSession[]) => void,
): Unsubscribe {
  const fetchAndEmit = async () => {
    const { data, error } = await supabase
      .from('call_sessions')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(pageLimit);
    if (!error && data) {
      onData(data.map(mapCallSessionRow).reverse());
    }
  };

  const unsubRealtime = subscribeTable(
    `conv_calls_${conversationId}`,
    'call_sessions',
    `conversation_id=eq.${conversationId}`,
    fetchAndEmit,
  );

  const onLocalRefresh = (event: Event) => {
    const detail = (event as CustomEvent<{ conversationId?: string }>).detail;
    if (!detail?.conversationId || detail.conversationId === conversationId) {
      void fetchAndEmit();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('campusly:call-session-updated', onLocalRefresh);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('campusly:call-session-updated', onLocalRefresh);
    }
    unsubRealtime();
  };
}

export async function syncConversationCallPreview(
  conversationId: string,
  actorId: string,
  previewText: string,
): Promise<void> {
  if (!conversationId || !actorId || !previewText.trim()) return;
  const now = new Date().toISOString();
  try {
    await supabase
      .from('conversations')
      .update({
        last_message_text: previewText.trim().slice(0, 120),
        last_message_sender_id: actorId,
        last_message_at: now,
        updated_at: now,
      })
      .eq('id', conversationId);
  } catch {
    // Best-effort inbox preview sync
  }
}

export async function sendDirectMessage(input: {
  conversationId: string;
  messageId: string;
  sender: UserProfile;
  recipientId?: string;
  recipientIds?: string[];
  groupName?: string;
  text: string;
  imageUrl?: string;
  fileUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  replyTo?: { id: string; text: string; senderName: string } | null;
  mentions?: MentionRef[];
}): Promise<void> {
  const trimmedText = input.text.trim();
  const preview = trimmedText
    ? trimmedText.slice(0, 120)
    : input.imageUrl
      ? 'Sent a photo'
      : input.fileName
        ? `Sent file: ${input.fileName.slice(0, 60)}`
        : '';
  const now = new Date().toISOString();

  const targetRecipientIds = Array.from(
    new Set(
      (input.recipientIds && input.recipientIds.length > 0
        ? input.recipientIds
        : input.recipientId
          ? [input.recipientId]
          : []
      ).filter((id) => Boolean(id) && id !== input.sender.uid),
    ),
  );

  const resolvedMentions = trimmedText
    ? await resolveMentionsFromText(trimmedText, input.mentions || [], input.sender.uid)
    : [];

  const fullRow = {
    id: input.messageId,
    conversation_id: input.conversationId,
    sender_id: input.sender.uid,
    text: trimmedText.slice(0, 2000),
    image_url: (input.imageUrl || '').slice(0, 1024),
    file_url: (input.fileUrl || '').slice(0, 1024),
    file_name: (input.fileName || '').slice(0, 120),
    file_size: Number(input.fileSize || 0),
    file_type: (input.fileType || '').slice(0, 100),
    reply_to_id: input.replyTo?.id || null,
    reply_to_text: (input.replyTo?.text || '').slice(0, 180),
    reply_to_sender_name: (input.replyTo?.senderName || '').slice(0, 80),
    mentions: resolvedMentions,
    read_by: [input.sender.uid],
  };

  let { error: msgErr } = await supabase.from('direct_messages').insert(fullRow);

  // Graceful fallback if mentions or Phase 2 migration columns haven't been run yet
  if (msgErr && msgErr.message?.toLowerCase().includes('column')) {
    const withoutMentions = { ...fullRow };
    delete (withoutMentions as Record<string, unknown>).mentions;
    const retryRes = await supabase.from('direct_messages').insert(withoutMentions);
    msgErr = retryRes.error;
  }

  if (msgErr && msgErr.message?.toLowerCase().includes('column')) {
    const fallbackRes = await supabase.from('direct_messages').insert({
      id: input.messageId,
      conversation_id: input.conversationId,
      sender_id: input.sender.uid,
      text: trimmedText.slice(0, 2000),
      image_url: (input.imageUrl || '').slice(0, 1024),
      read_by: [input.sender.uid],
    });
    msgErr = fallbackRes.error;
  }

  if (msgErr) throw new Error(formatSupabaseError(msgErr, 'Unable to send message.'));

  const { data: conv } = await supabase
    .from('conversations')
    .select('unread_counts')
    .eq('id', input.conversationId)
    .maybeSingle();

  const nextUnread: Record<string, number> = {
    ...((conv?.unread_counts as Record<string, number>) || {}),
    [input.sender.uid]: 0,
  };
  for (const rid of targetRecipientIds) {
    nextUnread[rid] = Number(conv?.unread_counts?.[rid] || 0) + 1;
  }

  await supabase
    .from('conversations')
    .update({
      last_message_text: preview,
      last_message_sender_id: input.sender.uid,
      last_message_at: now,
      unread_counts: nextUnread,
      updated_at: now,
    })
    .eq('id', input.conversationId);

  // Only emit mention alerts for participants inside this conversation (preserves private chat privacy)
  const participantSet = new Set(targetRecipientIds);
  const participantMentions = resolvedMentions.filter((m) => participantSet.has(m.userId));
  const mentionedRecipientSet = new Set(participantMentions.map((m) => m.userId));

  if (participantMentions.length > 0) {
    void recordContentMentions({
      sourceType: 'message',
      sourceId: input.messageId,
      parentId: input.conversationId,
      authorId: input.sender.uid,
      mentions: participantMentions,
    });
  }

  const notifTitle = input.groupName
    ? `${input.sender.displayName} in ${input.groupName}`
    : `Message from ${input.sender.displayName}`;

  await Promise.all(
    targetRecipientIds.map((rid) => {
      const isMentioned = mentionedRecipientSet.has(rid);
      return createNotification({
        recipientId: rid,
        actor: input.sender,
        type: isMentioned ? 'mention' : 'message',
        title: isMentioned
          ? input.groupName
            ? `${input.sender.displayName} mentioned you in ${input.groupName}`
            : `${input.sender.displayName} mentioned you`
          : notifTitle,
        body: preview || 'Sent you a message',
        targetType: 'conversation',
        targetId: input.conversationId,
      }).catch(() => {});
    }),
  );
}

export async function editDirectMessage(
  messageId: string,
  nextText: string,
  mentions?: MentionRef[],
): Promise<void> {
  const cleaned = nextText.trim().slice(0, 2000);
  if (!cleaned) throw new Error('Message cannot be empty.');
  const resolvedMentions = await resolveMentionsFromText(cleaned, mentions || []);
  const basePatch = {
    text: cleaned,
    is_edited: true,
    updated_at: new Date().toISOString(),
  };

  let { error } = await supabase
    .from('direct_messages')
    .update({ ...basePatch, mentions: resolvedMentions })
    .eq('id', messageId);

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallback = await supabase
      .from('direct_messages')
      .update(basePatch)
      .eq('id', messageId);
    error = fallback.error;
  }

  if (error) throw new Error(formatSupabaseError(error, 'Unable to edit message.'));
}

export async function deleteDirectMessage(
  messageId: string,
  mode: 'everyone' | 'for_me' = 'everyone',
): Promise<void> {
  const { data, error } = await supabase.rpc('delete_direct_message_permanently', {
    p_message_id: messageId,
    p_mode: mode,
  });

  if (!error) {
    const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
      ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
      : [];
    if (queuedPaths.length > 0) {
      void cleanupMediaPathsAfterDbChange(queuedPaths);
    }
    return;
  }

  const msg = formatSupabaseError(error, 'Unable to delete message.');
  if (!msg.toLowerCase().includes('delete_direct_message_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  // Fallback if 20261217_complete_deletion_system.sql hasn't been applied yet
  const { data: msgRow } = await supabase
    .from('direct_messages')
    .select('image_url, file_url')
    .eq('id', messageId)
    .maybeSingle();

  const { error: updErr } = await supabase
    .from('direct_messages')
    .update({
      text: '',
      image_url: '',
      file_url: '',
      file_name: '',
      is_deleted: true,
      updated_at: new Date().toISOString(),
    })
    .eq('id', messageId);

  if (updErr) {
    const delRes = await supabase.from('direct_messages').delete().eq('id', messageId);
    if (delRes.error) {
      throw new Error(formatSupabaseError(delRes.error, 'Unable to delete message.'));
    }
  }

  const urls = [msgRow?.image_url, msgRow?.file_url].filter((u): u is string => Boolean(u));
  if (urls.length > 0) {
    void cleanupMediaPathsAfterDbChange(urls);
  }
}

export async function toggleMessageReaction(
  messageId: string,
  emoji: string,
): Promise<Record<string, string>> {
  const { data, error } = await supabase.rpc('toggle_message_reaction', {
    p_message_id: messageId,
    p_emoji: emoji,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to react to message.'));
  return (data && typeof data === 'object' ? data : {}) as Record<string, string>;
}

export function subscribeConversationPrefs(
  uid: string,
  onData: (prefs: Record<string, ConversationUserPref>) => void,
): Unsubscribe {
  return subscribeTable(`conv_prefs_${uid}`, 'conversation_user_prefs', `user_id=eq.${uid}`, async () => {
    const { data, error } = await supabase
      .from('conversation_user_prefs')
      .select('*')
      .eq('user_id', uid);
    if (!error && data) {
      const map: Record<string, ConversationUserPref> = {};
      for (const row of data) {
        map[row.conversation_id] = {
          conversationId: row.conversation_id,
          userId: row.user_id,
          isPinned: Boolean(row.is_pinned),
          isMuted: Boolean(row.is_muted),
          updatedAt: row.updated_at ?? null,
        };
      }
      onData(map);
    }
  });
}

export async function updateConversationPref(
  conversationId: string,
  uid: string,
  patch: Partial<Pick<ConversationUserPref, 'isPinned' | 'isMuted'>>,
): Promise<void> {
  const { data: existing } = await supabase
    .from('conversation_user_prefs')
    .select('is_pinned, is_muted')
    .eq('conversation_id', conversationId)
    .eq('user_id', uid)
    .maybeSingle();

  const { error } = await supabase.from('conversation_user_prefs').upsert(
    {
      conversation_id: conversationId,
      user_id: uid,
      is_pinned: patch.isPinned ?? Boolean(existing?.is_pinned),
      is_muted: patch.isMuted ?? Boolean(existing?.is_muted),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'conversation_id,user_id' },
  );
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update conversation preference.'));
}

export async function markConversationNotificationsRead(
  conversationId: string,
  uid: string,
): Promise<void> {
  if (!conversationId || !uid) return;
  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('recipient_id', uid)
    .eq('target_type', 'conversation')
    .eq('target_id', conversationId)
    .eq('type', 'message')
    .eq('is_read', false);
  if (error) {
    console.warn('Mark conversation notifications read skipped:', error.message);
  }
}

export async function markConversationRead(
  conversationId: string,
  uid: string,
  _unreadMessageIds: string[],
): Promise<void> {
  const [rpcRes] = await Promise.all([
    supabase.rpc('mark_conversation_read', {
      p_conversation_id: conversationId,
    }),
    markConversationNotificationsRead(conversationId, uid),
  ]);
  if (rpcRes.error) {
    console.warn('Mark conversation read skipped:', rpcRes.error.message);
  }
}

// ============================================================================
// Communities
// ============================================================================
export function subscribeCommunities(onData: (items: Community[]) => void): Unsubscribe {
  return subscribeTable('communities_all', 'communities', undefined, async () => {
    // RLS returns all public communities plus private communities the user belongs to
    const { data, error } = await supabase
      .from('communities')
      .select('*')
      .order('member_count', { ascending: false })
      .limit(60);
    if (!error && data) {
      onData(data.map(mapCommunity));
    }
  });
}

export async function fetchCommunityById(communityId: string): Promise<Community | null> {
  if (!communityId) return null;
  const { data, error } = await supabase
    .from('communities')
    .select('*')
    .eq('id', communityId)
    .maybeSingle();
  if (error || !data) return null;
  return mapCommunity(data);
}

export async function createCommunity(input: {
  owner: UserProfile;
  name: string;
  description: string;
  category: string;
  college: string;
  coverUrl: string;
  isPrivate: boolean;
}): Promise<string> {
  const id = makeId('comm');
  const { error: commErr } = await supabase.from('communities').insert({
    id,
    name: input.name.trim().slice(0, 80),
    description: input.description.trim().slice(0, 500),
    category: input.category,
    college: input.college.trim().slice(0, 120),
    cover_url: input.coverUrl.slice(0, 1024),
    is_private: input.isPrivate,
    owner_id: input.owner.uid,
    member_count: 1,
  });
  if (commErr) throw new Error(formatSupabaseError(commErr, 'Unable to create community.'));

  const { error: memErr } = await supabase.from('community_members').insert({
    community_id: id,
    user_id: input.owner.uid,
    role: 'owner',
    display_name: input.owner.displayName,
    username: input.owner.username,
    avatar_url: input.owner.avatarUrl || '',
  });
  if (memErr) throw new Error(formatSupabaseError(memErr, 'Unable to join created community.'));
  return id;
}

export async function toggleCommunityMembership(
  communityId: string,
  user: UserProfile,
  isMember: boolean,
): Promise<void> {
  if (isMember) {
    const { error } = await supabase
      .from('community_members')
      .delete()
      .eq('community_id', communityId)
      .eq('user_id', user.uid);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to leave community.'));
  } else {
    const { error } = await supabase.from('community_members').upsert(
      {
        community_id: communityId,
        user_id: user.uid,
        role: 'member',
        display_name: user.displayName,
        username: user.username,
        avatar_url: user.avatarUrl || '',
      },
      { onConflict: 'community_id,user_id' },
    );
    if (error) throw new Error(formatSupabaseError(error, 'Unable to join community.'));
  }
}

export function subscribeCommunityMembers(
  communityId: string,
  onData: (members: CommunityMember[]) => void,
): Unsubscribe {
  return subscribeTable(
    `comm_members_${communityId}`,
    'community_members',
    `community_id=eq.${communityId}`,
    async () => {
      const { data, error } = await supabase
        .from('community_members')
        .select('*')
        .eq('community_id', communityId)
        .order('joined_at', { ascending: true })
        .limit(100);
      if (!error && data) {
        onData(await hydrateCommunityMembersWithLiveProfiles(data.map(mapCommunityMember)));
      }
    },
    true,
  );
}

export async function updateCommunityMemberRole(
  communityId: string,
  userId: string,
  role: 'moderator' | 'member',
): Promise<void> {
  const { error } = await supabase
    .from('community_members')
    .update({ role })
    .eq('community_id', communityId)
    .eq('user_id', userId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update member role.'));
}

export async function deleteCommunity(communityId: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_community_permanently', {
    p_community_id: communityId,
  });
  if (!error) {
    const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
      ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
      : [];
    if (queuedPaths.length > 0) {
      void cleanupMediaPathsAfterDbChange(queuedPaths);
    }
    return;
  }

  const msg = formatSupabaseError(error, 'Unable to delete community.');
  if (!msg.toLowerCase().includes('delete_community_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  const { data: commRow } = await supabase
    .from('communities')
    .select('cover_url')
    .eq('id', communityId)
    .maybeSingle();

  const { error: delErr } = await supabase.from('communities').delete().eq('id', communityId);
  if (delErr) throw new Error(formatSupabaseError(delErr, 'Unable to delete community.'));

  if (commRow?.cover_url) {
    void cleanupMediaPathsAfterDbChange([String(commRow.cover_url)]);
  }
}

// ============================================================================
// Study Spaces, Resources, Q&A, Discussion Rooms
// ============================================================================
export function subscribeStudySpaces(onData: (spaces: StudySpace[]) => void): Unsubscribe {
  return subscribeTable('study_spaces_all', 'study_spaces', undefined, async () => {
    const { data, error } = await supabase
      .from('study_spaces')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(40);
    if (!error && data) {
      onData(data.map(mapStudySpace));
    }
  });
}

export async function createStudySpace(input: {
  creator: UserProfile;
  subject: string;
  courseCode: string;
  title: string;
  description: string;
}): Promise<string> {
  const id = makeId('study');
  const { error } = await supabase.from('study_spaces').insert({
    id,
    subject: input.subject.trim().slice(0, 80),
    course_code: input.courseCode.trim().slice(0, 24),
    title: input.title.trim().slice(0, 120),
    description: input.description.trim().slice(0, 500),
    college: input.creator.college || '',
    creator_id: input.creator.uid,
    creator_name: input.creator.displayName,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to create study space.'));
  return id;
}

export function subscribeStudyResources(
  spaceId: string,
  onData: (items: StudyResource[]) => void,
): Unsubscribe {
  return subscribeTable(`study_res_${spaceId}`, 'study_resources', `space_id=eq.${spaceId}`, async () => {
    const { data, error } = await supabase
      .from('study_resources')
      .select('*')
      .eq('space_id', spaceId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapStudyResource));
    }
  });
}

export async function addStudyResource(
  spaceId: string,
  author: UserProfile,
  input: { title: string; description: string; type: StudyResource['type']; topic: string; url: string },
): Promise<void> {
  const { error } = await supabase.from('study_resources').insert({
    id: makeId('res'),
    space_id: spaceId,
    author_id: author.uid,
    author_name: author.displayName,
    title: input.title.trim().slice(0, 140),
    description: input.description.trim().slice(0, 600),
    type: input.type,
    topic: input.topic.trim().slice(0, 80),
    url: input.url.trim().slice(0, 1024),
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to add study resource.'));
}

export function subscribeStudyQuestions(
  spaceId: string,
  onData: (items: StudyQuestion[]) => void,
): Unsubscribe {
  return subscribeTable(`study_q_${spaceId}`, 'study_questions', `space_id=eq.${spaceId}`, async () => {
    const { data, error } = await supabase
      .from('study_questions')
      .select('*')
      .eq('space_id', spaceId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapStudyQuestion));
    }
  });
}

export async function addStudyQuestion(
  spaceId: string,
  author: UserProfile,
  title: string,
  body: string,
): Promise<void> {
  const { error } = await supabase.from('study_questions').insert({
    id: makeId('q'),
    space_id: spaceId,
    author_id: author.uid,
    author_name: author.displayName,
    title: title.trim().slice(0, 160),
    body: body.trim().slice(0, 2000),
    resolved: false,
    answers_count: 0,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to post question.'));
}

export function subscribeStudyAnswers(
  _spaceId: string,
  questionId: string,
  onData: (items: StudyAnswer[]) => void,
): Unsubscribe {
  return subscribeTable(`study_ans_${questionId}`, 'study_answers', `question_id=eq.${questionId}`, async () => {
    const { data, error } = await supabase
      .from('study_answers')
      .select('*')
      .eq('question_id', questionId)
      .order('created_at', { ascending: true })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapStudyAnswer));
    }
  });
}

export async function addStudyAnswer(
  spaceId: string,
  questionId: string,
  author: UserProfile,
  body: string,
): Promise<void> {
  const { error } = await supabase.from('study_answers').insert({
    id: makeId('ans'),
    space_id: spaceId,
    question_id: questionId,
    author_id: author.uid,
    author_name: author.displayName,
    body: body.trim().slice(0, 2000),
    is_accepted: false,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to post answer.'));
}

export async function acceptStudyAnswer(
  _spaceId: string,
  questionId: string,
  answerId: string,
): Promise<void> {
  const { error } = await supabase.rpc('accept_study_answer', {
    p_question_id: questionId,
    p_answer_id: answerId,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to accept answer.'));
}

export function subscribeStudyRoomMessages(
  spaceId: string,
  onData: (items: StudyRoomMessage[]) => void,
): Unsubscribe {
  return subscribeTable(`study_msg_${spaceId}`, 'study_room_messages', `space_id=eq.${spaceId}`, async () => {
    const { data, error } = await supabase
      .from('study_room_messages')
      .select('*')
      .eq('space_id', spaceId)
      .order('created_at', { ascending: true })
      .limit(80);
    if (!error && data) {
      onData(data.map(mapStudyRoomMessage));
    }
  });
}

export async function sendStudyRoomMessage(
  spaceId: string,
  author: UserProfile,
  text: string,
  options?: { mentions?: MentionRef[]; spaceTitle?: string },
): Promise<void> {
  const id = makeId('smsg');
  const trimmed = text.trim().slice(0, 1000);
  const resolvedMentions = await resolveMentionsFromText(
    trimmed,
    options?.mentions || [],
    author.uid,
  );

  const baseRow = {
    id,
    space_id: spaceId,
    author_id: author.uid,
    author_name: author.displayName,
    text: trimmed,
  };

  let { error } = await supabase
    .from('study_room_messages')
    .insert({ ...baseRow, mentions: resolvedMentions });

  if (error && error.message?.toLowerCase().includes('column')) {
    const fallback = await supabase.from('study_room_messages').insert(baseRow);
    error = fallback.error;
  }

  if (error) throw new Error(formatSupabaseError(error, 'Unable to send study room message.'));

  if (resolvedMentions.length > 0) {
    void recordContentMentions({
      sourceType: 'study_message',
      sourceId: id,
      parentId: spaceId,
      authorId: author.uid,
      mentions: resolvedMentions,
    });
    const roomLabel = options?.spaceTitle ? ` in ${options.spaceTitle}` : ' in a study room';
    await Promise.all(
      resolvedMentions.map((m) =>
        createNotification({
          recipientId: m.userId,
          actor: author,
          type: 'mention',
          title: `${author.displayName} mentioned you${roomLabel}`,
          body: `"${trimmed.slice(0, 90)}"`,
          targetType: 'study',
          targetId: spaceId,
        }).catch(() => {}),
      ),
    );
  }
}

// ============================================================================
// Opportunities & Application Tracking
// ============================================================================
export function subscribeOpportunities(onData: (items: Opportunity[]) => void): Unsubscribe {
  return subscribeTable('opportunities_all', 'opportunities', undefined, async () => {
    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(300);
    if (!error && data) {
      onData(data.map(mapOpportunity));
    }
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSyncConfig(row: any): OpportunitySyncConfig {
  return {
    source: row.source || 'unstop',
    enabled: Boolean(row.enabled),
    scheduleHours: Number(row.schedule_hours ?? 48),
    lockAcquiredAt: row.lock_acquired_at ?? null,
    lastSuccessfulSyncAt: row.last_successful_sync_at ?? null,
    lastAttemptedSyncAt: row.last_attempted_sync_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSyncRun(row: any): OpportunitySyncRun {
  const details: OpportunitySyncErrorDetail[] = Array.isArray(row.error_details)
    ? row.error_details
        .filter((d: unknown) => d && typeof d === 'object')
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map((d: any) => ({
          scope: String(d.scope || 'sync'),
          message: String(d.message || ''),
          itemId: d.itemId ? String(d.itemId) : undefined,
        }))
    : [];

  return {
    id: String(row.id),
    source: String(row.source || 'unstop'),
    triggerType: row.trigger_type === 'scheduled' ? 'scheduled' : 'manual',
    triggeredBy: row.triggered_by ?? null,
    status: row.status || 'completed',
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    discoveredCount: Number(row.discovered_count ?? 0),
    insertedCount: Number(row.inserted_count ?? 0),
    updatedCount: Number(row.updated_count ?? 0),
    expiredCount: Number(row.expired_count ?? 0),
    failedCount: Number(row.failed_count ?? 0),
    categoriesSynced: Array.isArray(row.categories_synced)
      ? row.categories_synced.map(String)
      : [],
    errorSummary: String(row.error_summary || ''),
    errorDetails: details,
  };
}

export async function fetchOpportunitySyncOverview(): Promise<{
  config: OpportunitySyncConfig | null;
  runs: OpportunitySyncRun[];
}> {
  const [{ data: cfg, error: cfgErr }, { data: runRows, error: runsErr }] = await Promise.all([
    supabase
      .from('opportunity_sync_config')
      .select('*')
      .eq('source', 'unstop')
      .maybeSingle(),
    supabase
      .from('opportunity_sync_runs')
      .select('*')
      .eq('source', 'unstop')
      .order('started_at', { ascending: false })
      .limit(10),
  ]);

  if (cfgErr) {
    throw new Error(formatSupabaseError(cfgErr, 'Unable to load Unstop sync configuration.'));
  }
  if (runsErr) {
    throw new Error(formatSupabaseError(runsErr, 'Unable to load Unstop sync history.'));
  }

  return {
    config: cfg ? mapSyncConfig(cfg) : null,
    runs: (runRows || []).map(mapSyncRun),
  };
}

export async function setOpportunitySyncEnabled(
  enabled: boolean,
  adminUid: string,
): Promise<void> {
  const { error } = await supabase
    .from('opportunity_sync_config')
    .update({
      enabled,
      updated_by: adminUid,
      updated_at: new Date().toISOString(),
    })
    .eq('source', 'unstop');
  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to update automatic sync setting.'));
  }
}

export async function triggerManualUnstopSync(): Promise<OpportunitySyncTriggerResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers: Record<string, string> = {};
  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }

  const { data, error } = await supabase.functions.invoke('sync-unstop-opportunities', {
    body: { triggerType: 'manual' },
    headers,
  });

  if (error) {
    const errObj = error as { name?: string; message?: string; context?: Response };
    if (errObj.name === 'FunctionsHttpError' && errObj.context) {
      try {
        const body = (await errObj.context.json()) as { error?: string; message?: string };
        const serverMsg = body?.error || body?.message;
        if (serverMsg) {
          throw new Error(serverMsg);
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
          throw parseErr;
        }
      }
      throw new Error(
        `Unstop sync returned HTTP ${errObj.context.status}. Check Supabase Edge Function logs for sync-unstop-opportunities.`,
      );
    }

    if (
      errObj.name === 'FunctionsFetchError' ||
      (errObj.message || '').toLowerCase().includes('failed to send a request')
    ) {
      throw new Error(
        'Unable to reach sync-unstop-opportunities Edge Function. Verify it is deployed with --no-verify-jwt and your migration has been applied.',
      );
    }

    throw new Error(
      formatSupabaseError(error, 'Unable to trigger Unstop opportunity synchronization.'),
    );
  }

  const raw = (data || {}) as Partial<OpportunitySyncTriggerResult>;
  return {
    ok: Boolean(raw.ok),
    runId: raw.runId,
    status: String(raw.status || 'completed'),
    discoveredCount: Number(raw.discoveredCount ?? 0),
    insertedCount: Number(raw.insertedCount ?? 0),
    updatedCount: Number(raw.updatedCount ?? 0),
    expiredCount: Number(raw.expiredCount ?? 0),
    failedCount: Number(raw.failedCount ?? 0),
    categoriesSynced: Array.isArray(raw.categoriesSynced) ? raw.categoriesSynced : [],
    errorSummary: raw.errorSummary,
    message: raw.message,
  };
}

export async function createOpportunity(input: {
  creator: UserProfile;
  title: string;
  organization: string;
  category: Opportunity['category'];
  description: string;
  eligibility: string;
  deadline: string;
  applyUrl: string;
  location: string;
  isRemote: boolean;
}): Promise<string> {
  const id = makeId('opp');
  const { error } = await supabase.from('opportunities').insert({
    id,
    title: input.title.trim().slice(0, 140),
    organization: input.organization.trim().slice(0, 120),
    category: input.category,
    description: input.description.trim().slice(0, 2000),
    eligibility: input.eligibility.trim().slice(0, 300),
    deadline: input.deadline.trim().slice(0, 40),
    apply_url: input.applyUrl.trim().slice(0, 1024),
    location: input.location.trim().slice(0, 120) || 'Remote',
    is_remote: input.isRemote,
    is_sample_listing: false,
    creator_id: input.creator.uid,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to publish opportunity.'));
  return id;
}

export function subscribeSavedOpportunities(
  uid: string,
  onData: (records: Record<string, SavedOpportunityRecord>) => void,
): Unsubscribe {
  return subscribeTable(`saved_opps_${uid}`, 'saved_opportunities', `user_id=eq.${uid}`, async () => {
    const { data, error } = await supabase
      .from('saved_opportunities')
      .select('*')
      .eq('user_id', uid);
    if (!error && data) {
      const map: Record<string, SavedOpportunityRecord> = {};
      for (const row of data) {
        const rec = mapSavedOpportunity(row);
        map[rec.opportunityId] = rec;
      }
      onData(map);
    }
  });
}

export async function upsertSavedOpportunity(
  uid: string,
  opportunityId: string,
  status: SavedOpportunityRecord['status'],
  notes = '',
): Promise<void> {
  const { error } = await supabase.from('saved_opportunities').upsert({
    user_id: uid,
    opportunity_id: opportunityId,
    status,
    notes: notes.slice(0, 500),
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update opportunity status.'));
}

export async function removeSavedOpportunity(uid: string, opportunityId: string): Promise<void> {
  const { error } = await supabase
    .from('saved_opportunities')
    .delete()
    .eq('user_id', uid)
    .eq('opportunity_id', opportunityId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to remove saved opportunity.'));
}

// ============================================================================
// Campus Event Scheduling & Real-Time RSVPs
// ============================================================================
export function subscribeEvents(onData: (items: CampusEvent[]) => void): Unsubscribe {
  return subscribeTable('events_all', 'campus_events', undefined, async () => {
    const { data, error } = await supabase
      .from('campus_events')
      .select('*')
      .order('starts_at', { ascending: true })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapEvent));
    }
  });
}

export async function createCampusEvent(input: {
  organizer: UserProfile;
  title: string;
  description: string;
  category: string;
  college: string;
  location: string;
  isVirtual: boolean;
  startsAt: string;
  endsAt: string;
  communityId?: string | null;
}): Promise<string> {
  const id = makeId('evt');
  const { error: evtErr } = await supabase.from('campus_events').insert({
    id,
    title: input.title.trim().slice(0, 140),
    description: input.description.trim().slice(0, 1200),
    category: input.category,
    college: input.college.trim().slice(0, 120),
    location: input.location.trim().slice(0, 160),
    is_virtual: input.isVirtual,
    starts_at: input.startsAt,
    ends_at: input.endsAt || '',
    organizer_id: input.organizer.uid,
    organizer_name: input.organizer.displayName,
    community_id: input.communityId || null,
    rsvp_count: 1,
  });
  if (evtErr) throw new Error(formatSupabaseError(evtErr, 'Unable to create campus event.'));

  await supabase.from('event_rsvps').insert({
    event_id: id,
    user_id: input.organizer.uid,
    display_name: input.organizer.displayName,
    status: 'going',
  });
  return id;
}

export async function toggleEventRsvp(
  eventId: string,
  user: UserProfile,
  currentlyRsvped: boolean,
): Promise<void> {
  if (currentlyRsvped) {
    const { error } = await supabase
      .from('event_rsvps')
      .delete()
      .eq('event_id', eventId)
      .eq('user_id', user.uid);
    if (error) throw new Error(formatSupabaseError(error, 'Unable to cancel RSVP.'));
  } else {
    const { error } = await supabase.from('event_rsvps').upsert({
      event_id: eventId,
      user_id: user.uid,
      display_name: user.displayName,
      status: 'going',
    });
    if (error) throw new Error(formatSupabaseError(error, 'Unable to RSVP to event.'));
  }
}

export async function getUserEventRsvp(eventId: string, uid: string): Promise<EventRsvp | null> {
  const { data } = await supabase
    .from('event_rsvps')
    .select('*')
    .eq('event_id', eventId)
    .eq('user_id', uid)
    .maybeSingle();
  return data ? mapEventRsvp(data) : null;
}

// ============================================================================
// Stories (24-Hour Ephemeral Image & Video Stories)
// ============================================================================
export function subscribeActiveStories(onData: (stories: StoryItem[]) => void): Unsubscribe {
  return subscribeTable(
    'stories_active',
    'stories',
    undefined,
    async () => {
      const { data, error } = await supabase
        .from('stories')
        .select('*')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: true })
        .limit(120);
      if (!error && data) {
        onData(await hydrateStoriesWithLiveProfiles(data.map(mapStory)));
      }
    },
    true,
  );
}

export async function createStory(input: {
  author: UserProfile;
  mediaUrl: string;
  mediaType: StoryMediaType;
  caption?: string;
  privacy?: EphemeralPrivacy;
  mentions?: MentionRef[];
}): Promise<StoryItem> {
  const id = makeId('story');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const privacy: EphemeralPrivacy =
    input.privacy || (input.author.isPrivate ? 'followers' : 'everyone');
  const trimmedCaption = (input.caption || '').trim().slice(0, 220);

  const { data, error } = await supabase
    .from('stories')
    .insert({
      id,
      author_id: input.author.uid,
      author_username: input.author.username,
      author_display_name: input.author.displayName,
      author_avatar_url: input.author.avatarUrl || '',
      media_url: input.mediaUrl.slice(0, 1024),
      media_type: input.mediaType,
      caption: trimmedCaption,
      privacy,
      views_count: 0,
      expires_at: expiresAt,
    })
    .select('*')
    .single();
  if (error) throw new Error(formatSupabaseError(error, 'Unable to publish story.'));

  // Notify any @mentioned classmates in the story caption (non-blocking)
  if (trimmedCaption.includes('@')) {
    void (async () => {
      try {
        const resolvedMentions = await resolveMentionsFromText(
          trimmedCaption,
          input.mentions || [],
          input.author.uid,
        );
        if (resolvedMentions.length > 0) {
          const uniqueRecipientIds = new Set(
            resolvedMentions
              .map((m) => m.userId)
              .filter((uid) => uid && uid !== input.author.uid && uid !== 'followers'),
          );
          await Promise.all(
            Array.from(uniqueRecipientIds).map((recipientId) =>
              createNotification({
                recipientId,
                actor: input.author,
                type: 'mention',
                title: `${input.author.displayName} mentioned you in a story`,
                body: trimmedCaption.slice(0, 90),
                targetType: 'story',
                targetId: id,
              }).catch(() => {}),
            ),
          );
        }
      } catch {
        // Non-fatal if mention lookup/notification fails
      }
    })();
  }

  return mapStory(data);
}

export async function deleteStory(storyId: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_story_permanently', {
    p_story_id: storyId,
  });

  if (!error) {
    const queuedPaths = Array.isArray((data as { queuedPaths?: unknown[] })?.queuedPaths)
      ? ((data as { queuedPaths: unknown[] }).queuedPaths.map(String))
      : [];
    if (queuedPaths.length > 0) {
      void cleanupMediaPathsAfterDbChange(queuedPaths);
    }
    return;
  }

  const msg = formatSupabaseError(error, 'Unable to delete story.');
  if (!msg.toLowerCase().includes('delete_story_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  const { data: storyRow } = await supabase
    .from('stories')
    .select('media_url')
    .eq('id', storyId)
    .maybeSingle();

  const { error: delErr } = await supabase.from('stories').delete().eq('id', storyId);
  if (delErr) throw new Error(formatSupabaseError(delErr, 'Unable to delete story.'));

  if (storyRow?.media_url) {
    void cleanupMediaPathsAfterDbChange([String(storyRow.media_url)]);
  }
}

export async function fetchUserViewedStoryIds(uid: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('story_views')
    .select('story_id')
    .eq('viewer_id', uid)
    .limit(500);
  if (error || !data) return new Set();
  return new Set(data.map((r) => String(r.story_id)));
}

export async function recordStoryView(storyId: string, viewer: UserProfile): Promise<void> {
  await supabase.from('story_views').upsert(
    {
      story_id: storyId,
      viewer_id: viewer.uid,
      viewer_name: viewer.displayName.slice(0, 80),
      viewer_username: viewer.username.slice(0, 30),
      viewer_avatar_url: (viewer.avatarUrl || '').slice(0, 1024),
      viewed_at: new Date().toISOString(),
    },
    { onConflict: 'story_id,viewer_id', ignoreDuplicates: true },
  );
}

export async function fetchStoryViewers(storyId: string): Promise<StoryView[]> {
  const { data, error } = await supabase
    .from('story_views')
    .select('*')
    .eq('story_id', storyId)
    .order('viewed_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to load story viewers.'));
  return hydrateStoryViewsWithLiveProfiles((data || []).map(mapStoryView));
}

export async function reactToStory(
  story: StoryItem,
  actor: UserProfile,
  emoji: string,
): Promise<void> {
  const cleanEmoji = emoji.trim().slice(0, 12);
  if (!cleanEmoji) return;
  const { error } = await supabase.from('story_reactions').upsert(
    {
      story_id: story.id,
      user_id: actor.uid,
      emoji: cleanEmoji,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'story_id,user_id' },
  );
  if (error) throw new Error(formatSupabaseError(error, 'Unable to send story reaction.'));

  await createNotification({
    recipientId: story.authorId,
    actor,
    type: 'story',
    title: `${actor.displayName} reacted ${cleanEmoji} to your story`,
    body: story.caption ? `"${story.caption.slice(0, 80)}"` : 'Check out your active story.',
    targetType: 'story',
    targetId: story.id,
  });
}

export async function replyToStoryViaDM(
  story: StoryItem,
  actor: UserProfile,
  replyText: string,
): Promise<string> {
  const cleaned = replyText.trim();
  if (!cleaned) throw new Error('Reply cannot be empty.');
  const peer = await fetchUserProfile(story.authorId);
  if (!peer) throw new Error('Unable to find story author.');
  const convId = await ensureConversation(actor, peer);
  const msgId = makeId('msg');
  await sendDirectMessage({
    conversationId: convId,
    messageId: msgId,
    sender: actor,
    recipientId: peer.uid,
    text: cleaned,
    replyTo: {
      id: story.id,
      text: story.caption ? `Replied to your story: "${story.caption.slice(0, 70)}"` : 'Replied to your story',
      senderName: story.authorDisplayName,
    },
  });
  return convId;
}

// ============================================================================
// Instagram-Style 24-Hour Notes
// ============================================================================
export function subscribeActiveNotes(onData: (notes: CampusNote[]) => void): Unsubscribe {
  return subscribeTable(
    'notes_active',
    'notes',
    undefined,
    async () => {
      const { data, error } = await supabase
        .from('notes')
        .select('*')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(80);
      if (!error && data) {
        onData(await hydrateNotesWithLiveProfiles(data.map(mapNote)));
      }
    },
    true,
  );
}

export async function upsertCampusNote(input: {
  author: UserProfile;
  content: string;
  privacy?: EphemeralPrivacy;
}): Promise<CampusNote> {
  const cleaned = input.content.trim().slice(0, 60);
  if (!cleaned) throw new Error('Note cannot be empty.');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const privacy: EphemeralPrivacy =
    input.privacy || (input.author.isPrivate ? 'followers' : 'everyone');

  const { data, error } = await supabase
    .from('notes')
    .upsert(
      {
        id: `note_${input.author.uid}`,
        author_id: input.author.uid,
        author_username: input.author.username,
        author_display_name: input.author.displayName,
        author_avatar_url: input.author.avatarUrl || '',
        content: cleaned,
        privacy,
        created_at: new Date().toISOString(),
        expires_at: expiresAt,
      },
      { onConflict: 'author_id' },
    )
    .select('*')
    .single();
  if (error) throw new Error(formatSupabaseError(error, 'Unable to publish note.'));
  return mapNote(data);
}

export async function deleteCampusNote(authorId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_campus_note_permanently', {
    p_author_id: authorId,
  });
  if (!error) return;

  const msg = formatSupabaseError(error, 'Unable to delete note.');
  if (!msg.toLowerCase().includes('delete_campus_note_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  const { error: delErr } = await supabase.from('notes').delete().eq('author_id', authorId);
  if (delErr) throw new Error(formatSupabaseError(delErr, 'Unable to delete note.'));
}

export async function replyToNoteViaDM(
  note: CampusNote,
  actor: UserProfile,
  replyText: string,
): Promise<string> {
  const cleaned = replyText.trim();
  if (!cleaned) throw new Error('Reply cannot be empty.');
  const peer = await fetchUserProfile(note.authorId);
  if (!peer) throw new Error('Unable to find note author.');
  const convId = await ensureConversation(actor, peer);
  const msgId = makeId('msg');
  await sendDirectMessage({
    conversationId: convId,
    messageId: msgId,
    sender: actor,
    recipientId: peer.uid,
    text: cleaned,
    replyTo: {
      id: note.id,
      text: `Note: "${note.content}"`,
      senderName: note.authorDisplayName,
    },
  });
  return convId;
}

// ============================================================================
// Web Push Subscriptions (VAPID Persistence in Supabase)
// ============================================================================
export interface PushDeviceSyncStatus {
  totalDevices: number;
  currentDeviceSynced: boolean;
  updatedAt: string | null;
}

export interface BackgroundPushDeliveryAttempt {
  provider: string;
  statusCode: number;
  ok: boolean;
  reason?: string;
}

export interface BackgroundPushTestResult {
  sent: number;
  failed: number;
  removed: number;
  subscriptionsFound: number;
  vapidPublicKeyPrefix?: string;
  message?: string;
  results?: BackgroundPushDeliveryAttempt[];
}

export async function savePushSubscriptionToSupabase(input: {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  notifyMessages: boolean;
  notifySocial: boolean;
}): Promise<void> {
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: input.userId,
      endpoint: input.endpoint,
      p256dh: input.p256dh,
      auth: input.auth,
      user_agent: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 240),
      notify_messages: input.notifyMessages,
      notify_social: input.notifySocial,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  );
  if (error) {
    const code = (error as { code?: string }).code || '';
    const msg = formatSupabaseError(error, 'Unable to save push subscription.');
    const wrapped = new Error(msg) as Error & { code?: string };
    wrapped.code = code;
    throw wrapped;
  }

  // Ensure global push_notifications flag in user_private_settings is enabled when user subscribes
  await supabase
    .from('user_private_settings')
    .update({ push_notifications: true })
    .eq('user_id', input.userId);
}

export async function deletePushSubscriptionFromSupabase(endpoint: string): Promise<void> {
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) {
    console.warn('Push subscription removal skipped:', error.message);
  }
}

export async function setUserGlobalPushSetting(userId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase
    .from('user_private_settings')
    .update({ push_notifications: enabled })
    .eq('user_id', userId);
  if (error) {
    console.warn('Global push preference sync skipped:', error.message);
  }
}

export async function fetchPushSubscriptionStatus(
  userId: string,
  localEndpoint?: string | null,
): Promise<PushDeviceSyncStatus> {
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint, updated_at')
    .eq('user_id', userId);
  if (error || !data) {
    return { totalDevices: 0, currentDeviceSynced: false, updatedAt: null };
  }
  const rows = data as Array<{ endpoint: string; updated_at?: string }>;
  const match = localEndpoint ? rows.find((r) => r.endpoint === localEndpoint) : undefined;
  return {
    totalDevices: rows.length,
    currentDeviceSynced: Boolean(match),
    updatedAt: match?.updated_at || null,
  };
}

export async function updatePushSubscriptionCategoryPrefs(
  userId: string,
  prefs: { notifyMessages: boolean; notifySocial: boolean },
): Promise<void> {
  await supabase
    .from('push_subscriptions')
    .update({
      notify_messages: prefs.notifyMessages,
      notify_social: prefs.notifySocial,
      updated_at: new Date().toISOString(),
    })
    .eq('user_id', userId);
}

export async function invokeBackgroundTestPush(): Promise<BackgroundPushTestResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const headers: Record<string, string> = {};
  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }

  const { data, error } = await supabase.functions.invoke('send-push-notification', {
    body: { action: 'test' },
    headers,
  });

  if (error) {
    const errObj = error as { name?: string; message?: string; context?: Response };
    if (errObj.name === 'FunctionsHttpError' && errObj.context) {
      try {
        const body = (await errObj.context.json()) as { error?: string; message?: string };
        const serverMsg = body?.error || body?.message;
        if (serverMsg) {
          throw new Error(`Edge Function error (HTTP ${errObj.context.status}): ${serverMsg}`);
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && parseErr.message.startsWith('Edge Function error')) {
          throw parseErr;
        }
      }
      throw new Error(
        `Edge Function returned HTTP ${errObj.context.status}. Check Supabase Edge Function logs for send-push-notification.`,
      );
    }

    if (
      errObj.name === 'FunctionsFetchError' ||
      (errObj.message || '').toLowerCase().includes('failed to send a request')
    ) {
      throw new Error(
        'Could not reach send-push-notification (CORS preflight or network error). Redeploy the updated send-push-notification Edge Function with --no-verify-jwt and check your Supabase Edge Function logs.',
      );
    }

    throw new Error(
      formatSupabaseError(
        error,
        'Unable to reach the send-push-notification Edge Function. Verify it is deployed and secrets are set.',
      ),
    );
  }

  const raw = (data || {}) as Partial<BackgroundPushTestResult>;
  return {
    sent: Number(raw.sent ?? 0),
    failed: Number(raw.failed ?? 0),
    removed: Number(raw.removed ?? 0),
    subscriptionsFound: Number(raw.subscriptionsFound ?? raw.sent ?? 0),
    vapidPublicKeyPrefix: raw.vapidPublicKeyPrefix,
    message: raw.message,
    results: Array.isArray(raw.results) ? raw.results : [],
  };
}

export interface FetchAdminAccountsResult {
  accounts: AdminAccountRecord[];
  totalCount: number;
  migrationMissing: boolean;
}

export async function fetchAdminAccounts(params?: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<FetchAdminAccountsResult> {
  const search = (params?.search || '').trim();
  const limit = Math.min(Math.max(params?.limit ?? 250, 1), 500);
  const offset = Math.max(params?.offset ?? 0, 0);

  const { data, error } = await supabase.rpc('admin_list_accounts', {
    p_search: search,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) {
    const code = (error as { code?: string }).code || '';
    const msg = formatSupabaseError(error, 'Unable to load admin accounts directory.');
    const lower = msg.toLowerCase();
    if (
      code === 'PGRST202' ||
      lower.includes('could not find the function') ||
      lower.includes('admin_list_accounts')
    ) {
      return { accounts: [], totalCount: 0, migrationMissing: true };
    }
    throw new Error(msg);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = Array.isArray(data) ? (data as any[]) : [];
  const accounts: AdminAccountRecord[] = rows.map((row) => ({
    userId: String(row.user_id || ''),
    email: String(row.email || ''),
    username: String(row.username || ''),
    displayName: String(row.display_name || 'Student'),
    avatarUrl: String(row.avatar_url || ''),
    college: String(row.college || ''),
    collegeVerified: Boolean(row.college_verified),
    department: String(row.department || ''),
    academicYear: String(row.academic_year || ''),
    isAdmin: Boolean(row.is_admin),
    isPrivate: Boolean(row.is_private),
    onboardingCompleted: Boolean(row.onboarding_completed),
    emailConfirmed: Boolean(row.email_confirmed),
    authProvider: String(row.auth_provider || 'email'),
    createdAt: row.created_at ?? null,
    lastSignInAt: row.last_sign_in_at ?? null,
    totalCount: Number(row.total_count || 0),
  }));

  return {
    accounts,
    totalCount: accounts[0]?.totalCount ?? accounts.length,
    migrationMissing: false,
  };
}

// ============================================================================
// Batched Profile Verification & Founder Badge Cache
// ============================================================================

export interface ProfileBadgeInfo {
  isVerified: boolean;
  isFounder: boolean;
}

const BADGE_CACHE_TTL_MS = 120_000;
const badgeCache = new Map<string, { info: ProfileBadgeInfo; ts: number }>();
const badgeListeners = new Set<(updates: Record<string, ProfileBadgeInfo>) => void>();
const pendingBadgeIds = new Set<string>();
let badgeFlushScheduled = false;
let badgeColumnsUnavailable = false;

function isMissingColumnOrRpcError(error: unknown, needle?: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: string; message?: string; details?: string };
  const code = errObj.code || '';
  const msg = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
  if (code === 'PGRST202' || code === 'PGRST204' || code === 'PGRST205' || code === '42703' || code === '42P01') {
    return true;
  }
  if (msg.includes('could not find the function') || msg.includes('could not find the table')) {
    return true;
  }
  if (needle && msg.includes(needle.toLowerCase()) && (msg.includes('does not exist') || msg.includes('not found'))) {
    return true;
  }
  return false;
}

export function getCachedProfileBadge(userId: string): ProfileBadgeInfo | null {
  if (!userId) return null;
  const entry = badgeCache.get(userId);
  if (!entry) return null;
  if (Date.now() - entry.ts > BADGE_CACHE_TTL_MS) return null;
  return entry.info;
}

export function seedProfileBadgeCache(userId: string, info: ProfileBadgeInfo): void {
  if (!userId) return;
  badgeCache.set(userId, { info, ts: Date.now() });
}

export function invalidateProfileBadge(userId: string, nextInfo?: ProfileBadgeInfo): void {
  if (!userId) return;
  if (nextInfo) {
    badgeCache.set(userId, { info: nextInfo, ts: Date.now() });
    badgeListeners.forEach((cb) => cb({ [userId]: nextInfo }));
  } else {
    badgeCache.delete(userId);
  }
}

export function subscribeProfileBadges(
  listener: (updates: Record<string, ProfileBadgeInfo>) => void,
): () => void {
  badgeListeners.add(listener);
  return () => {
    badgeListeners.delete(listener);
  };
}

async function flushPendingBadges(): Promise<void> {
  badgeFlushScheduled = false;
  if (badgeColumnsUnavailable || pendingBadgeIds.size === 0) {
    pendingBadgeIds.clear();
    return;
  }
  const batch = Array.from(pendingBadgeIds).slice(0, 80);
  batch.forEach((id) => pendingBadgeIds.delete(id));
  if (pendingBadgeIds.size > 0 && !badgeFlushScheduled) {
    badgeFlushScheduled = true;
    queueMicrotask(() => {
      void flushPendingBadges();
    });
  }

  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, is_verified, is_founder')
      .in('id', batch);

    if (error) {
      if (isMissingColumnOrRpcError(error, 'is_verified') || isMissingColumnOrRpcError(error, 'is_founder')) {
        badgeColumnsUnavailable = true;
      }
      return;
    }

    const now = Date.now();
    const updates: Record<string, ProfileBadgeInfo> = {};
    const seen = new Set<string>();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const row of (data || []) as any[]) {
      const id = String(row.id || '');
      if (!id) continue;
      seen.add(id);
      const info: ProfileBadgeInfo = {
        isFounder: Boolean(row.is_founder),
        isVerified: Boolean(row.is_verified || row.is_founder),
      };
      badgeCache.set(id, { info, ts: now });
      updates[id] = info;
    }

    for (const id of batch) {
      if (!seen.has(id)) {
        badgeCache.set(id, { info: { isFounder: false, isVerified: false }, ts: now });
      }
    }

    if (Object.keys(updates).length > 0) {
      badgeListeners.forEach((cb) => cb(updates));
    }
  } catch {
    // Non-blocking decorative badge lookup
  }
}

export function requestProfileBadge(userId: string): void {
  if (!userId || badgeColumnsUnavailable) return;
  if (getCachedProfileBadge(userId)) return;
  pendingBadgeIds.add(userId);
  if (!badgeFlushScheduled) {
    badgeFlushScheduled = true;
    queueMicrotask(() => {
      void flushPendingBadges();
    });
  }
}

// ============================================================================
// Admin Reports & Moderation Service
// ============================================================================

export interface FetchAdminReportsResult {
  reports: AdminReportRecord[];
  migrationMissing: boolean;
}

export async function fetchAdminReports(
  status: ReportStatus | 'all' = 'all',
  limit = 100,
): Promise<FetchAdminReportsResult> {
  const { data, error } = await supabase.rpc('admin_list_reports', {
    p_status: status,
    p_limit: Math.min(Math.max(limit, 1), 250),
  });

  if (error) {
    if (isMissingColumnOrRpcError(error, 'admin_list_reports')) {
      return { reports: [], migrationMissing: true };
    }
    throw new Error(formatSupabaseError(error, 'Unable to load reported content.'));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = Array.isArray(data) ? (data as any[]) : [];
  const reports: AdminReportRecord[] = rows.map((row) => ({
    id: String(row.id || ''),
    reporterId: String(row.reporter_id || ''),
    reporterUsername: String(row.reporter_username || ''),
    reporterDisplayName: String(row.reporter_display_name || 'Campus Student'),
    reporterAvatarUrl: String(row.reporter_avatar_url || ''),
    targetType: (row.target_type || 'post') as AdminReportRecord['targetType'],
    targetId: String(row.target_id || ''),
    reason: String(row.reason || 'Policy concern'),
    details: String(row.details || ''),
    status: (row.status || 'open') as ReportStatus,
    adminNote: String(row.admin_note || ''),
    resolvedBy: row.resolved_by ?? null,
    resolvedAt: row.resolved_at ?? null,
    createdAt: row.created_at ?? null,
    targetPreview: row.target_preview && typeof row.target_preview === 'object' ? row.target_preview : null,
  }));

  return { reports, migrationMissing: false };
}

export async function resolveAdminReport(
  reportId: string,
  status: ReportStatus,
  adminNote = '',
): Promise<void> {
  const { error } = await supabase.rpc('admin_resolve_report', {
    p_report_id: reportId,
    p_status: status,
    p_admin_note: adminNote.trim().slice(0, 500),
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update report status.'));
}

export async function deleteReportedTarget(
  reportId: string,
  adminNote = '',
): Promise<void> {
  const { error } = await supabase.rpc('admin_delete_reported_target', {
    p_report_id: reportId,
    p_admin_note: adminNote.trim().slice(0, 500),
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to delete reported content.'));
}

// ============================================================================
// Verification Tick Applications & Founder Approval Service
// ============================================================================

export async function fetchMyVerificationRequest(
  userId: string,
): Promise<{ request: VerificationRequestRecord | null; migrationMissing: boolean }> {
  if (!userId) return { request: null, migrationMissing: false };

  const { data, error } = await supabase
    .from('verification_requests')
    .select('id, user_id, reason, portfolio_url, status, reviewer_note, reviewed_by, reviewed_at, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    if (isMissingColumnOrRpcError(error, 'verification_requests')) {
      return { request: null, migrationMissing: true };
    }
    throw new Error(formatSupabaseError(error, 'Unable to check verification status.'));
  }

  if (!data) return { request: null, migrationMissing: false };

  return {
    migrationMissing: false,
    request: {
      id: String(data.id || ''),
      userId: String(data.user_id || userId),
      username: '',
      displayName: '',
      avatarUrl: '',
      college: '',
      department: '',
      isVerified: false,
      isFounder: false,
      reason: String(data.reason || ''),
      portfolioUrl: String(data.portfolio_url || ''),
      status: (data.status || 'pending') as VerificationRequestStatus,
      reviewerNote: String(data.reviewer_note || ''),
      reviewedBy: data.reviewed_by ?? null,
      reviewedAt: data.reviewed_at ?? null,
      createdAt: data.created_at ?? null,
    },
  };
}

export async function submitVerificationRequest(
  reason: string,
  portfolioUrl = '',
): Promise<{ id: string; status: VerificationRequestStatus }> {
  const cleanReason = reason.trim();
  const cleanUrl = portfolioUrl.trim();
  if (cleanReason.length < 10) {
    throw new Error('Please write at least 10 characters explaining why you should be verified.');
  }
  if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
    throw new Error('Proof link must start with https:// or http://');
  }

  const { data, error } = await supabase.rpc('submit_verification_request', {
    p_reason: cleanReason.slice(0, 500),
    p_portfolio_url: cleanUrl.slice(0, 300),
  });

  if (error) {
    if (isMissingColumnOrRpcError(error, 'submit_verification_request')) {
      throw new Error('Verification applications are being activated. Ask the Campusly founder to run the latest database migration.');
    }
    throw new Error(formatSupabaseError(error, 'Unable to submit verification request.'));
  }

  const raw = (data || {}) as { id?: string; status?: string };
  return {
    id: String(raw.id || ''),
    status: (raw.status || 'pending') as VerificationRequestStatus,
  };
}

export async function fetchAdminVerificationRequests(
  status: VerificationRequestStatus | 'all' = 'all',
  limit = 100,
): Promise<{ requests: VerificationRequestRecord[]; migrationMissing: boolean }> {
  const { data, error } = await supabase.rpc('admin_list_verification_requests', {
    p_status: status,
    p_limit: Math.min(Math.max(limit, 1), 250),
  });

  if (error) {
    if (isMissingColumnOrRpcError(error, 'admin_list_verification_requests')) {
      return { requests: [], migrationMissing: true };
    }
    throw new Error(formatSupabaseError(error, 'Unable to load verification requests.'));
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = Array.isArray(data) ? (data as any[]) : [];
  const requests: VerificationRequestRecord[] = rows.map((row) => ({
    id: String(row.id || ''),
    userId: String(row.user_id || ''),
    username: String(row.username || ''),
    displayName: String(row.display_name || 'Campus Student'),
    avatarUrl: String(row.avatar_url || ''),
    college: String(row.college || ''),
    department: String(row.department || ''),
    isVerified: Boolean(row.is_verified || row.is_founder),
    isFounder: Boolean(row.is_founder),
    reason: String(row.reason || ''),
    portfolioUrl: String(row.portfolio_url || ''),
    status: (row.status || 'pending') as VerificationRequestStatus,
    reviewerNote: String(row.reviewer_note || ''),
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at ?? null,
  }));

  return { requests, migrationMissing: false };
}

export async function reviewVerificationRequest(
  requestId: string,
  decision: 'approved' | 'rejected',
  note = '',
  applicantUserId?: string,
): Promise<void> {
  const { error } = await supabase.rpc('admin_review_verification_request', {
    p_request_id: requestId,
    p_decision: decision,
    p_note: note.trim().slice(0, 300),
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to review verification request.'));
  if (applicantUserId && decision === 'approved') {
    invalidateProfileBadge(applicantUserId, { isVerified: true, isFounder: false });
  }
}

export async function setUserVerifiedStatus(
  userId: string,
  verified: boolean,
): Promise<void> {
  const { error } = await supabase.rpc('admin_set_user_verified', {
    p_user_id: userId,
    p_verified: verified,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update verification badge.'));
  invalidateProfileBadge(userId, { isVerified: verified, isFounder: false });
}
