import { EMPTY_REACTIONS } from '../lib/constants';
import { formatSupabaseError, MEDIA_BUCKET, supabase } from '../lib/supabase';
import type {
  CampusEvent,
  CommentItem,
  Community,
  CommunityMember,
  Conversation,
  DirectMessage,
  EventRsvp,
  FeedScope,
  FollowEdge,
  NotificationItem,
  NotificationType,
  Opportunity,
  ParticipantMiniProfile,
  PollOption,
  Post,
  PostType,
  ReactionCounts,
  ReactionType,
  SavedOpportunityRecord,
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

function subscribeTable(
  channelName: string,
  table: string,
  filter: string | undefined,
  fetcher: () => Promise<void>,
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

  return () => {
    active = false;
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
    department: row.department || '',
    course: row.course || '',
    academicYear: row.academic_year || '',
    interests: Array.isArray(row.interests) ? row.interests : [],
    isPrivate: Boolean(row.is_private),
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
    isEdited: Boolean(row.is_edited),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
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
    likesCount: Number(row.likes_count || 0),
    isEdited: Boolean(row.is_edited),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapConversation(row: any): Conversation {
  return {
    id: row.id,
    participantIds: Array.isArray(row.participant_ids) ? row.participant_ids : [],
    participantProfiles: (row.participant_profiles || {}) as Record<string, ParticipantMiniProfile>,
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
    readBy: Array.isArray(row.read_by) ? row.read_by : [],
    createdAt: row.created_at ?? null,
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
    createdAt: row.created_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapOpportunity(row: any): Opportunity {
  return {
    id: row.id,
    title: row.title || '',
    organization: row.organization || '',
    category: row.category,
    description: row.description || '',
    eligibility: row.eligibility || '',
    deadline: row.deadline || '',
    applyUrl: row.apply_url || '',
    location: row.location || 'Remote',
    isRemote: Boolean(row.is_remote),
    isSampleListing: Boolean(row.is_sample_listing),
    creatorId: row.creator_id,
    createdAt: row.created_at ?? null,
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
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image must be smaller than 5 MB.');
  }
  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '') || 'uploads';
  const safeExt =
    (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || 'jpg';
  const path = `${uid}/${safeFolder}/${makeId('media')}.${safeExt}`;

  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type || undefined,
  });
  if (error) {
    throw new Error(formatSupabaseError(error, 'Unable to upload image.'));
  }

  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return data.publicUrl;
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
  return subscribeTable(`notifications_${uid}`, 'notifications', `recipient_id=eq.${uid}`, async () => {
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('recipient_id', uid)
      .order('created_at', { ascending: false })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapNotification));
    }
  });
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
  const { error } = await supabase.from('follows').upsert({
    id: followId,
    follower_id: actor.uid,
    target_id: target.uid,
    status,
    updated_at: new Date().toISOString(),
  });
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
}): Promise<Post> {
  const id = makeId('post');
  const pollOpts: PollOption[] = (input.pollOptions || [])
    .filter((t) => t.trim().length > 0)
    .slice(0, 6)
    .map((text, idx) => ({ id: `opt_${idx}`, text: text.trim().slice(0, 80), votes: 0 }));

  const row = {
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
    content: input.content.trim().slice(0, 2000),
    image_urls: (input.imageUrls || []).slice(0, 4),
    link_url: (input.linkUrl || '').trim().slice(0, 1024),
    link_title: (input.linkTitle || '').trim().slice(0, 160),
    poll_options: pollOpts,
    poll_total_votes: 0,
    reaction_counts: { ...EMPTY_REACTIONS },
    comments_count: 0,
    is_edited: false,
  };

  const { data, error } = await supabase.from('posts').insert(row).select('*').single();
  if (error) throw new Error(formatSupabaseError(error, 'Unable to publish post.'));
  return mapPost(data);
}

export async function updatePostContent(
  postId: string,
  updates: { content: string; linkUrl?: string; linkTitle?: string },
): Promise<void> {
  const { error } = await supabase
    .from('posts')
    .update({
      content: updates.content.trim().slice(0, 2000),
      link_url: (updates.linkUrl || '').trim().slice(0, 1024),
      link_title: (updates.linkTitle || '').trim().slice(0, 160),
      is_edited: true,
      updated_at: new Date().toISOString(),
    })
    .eq('id', postId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update post.'));
}

export async function deletePost(postId: string): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('id', postId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to delete post.'));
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
  const posts = (data || []).map(mapPost);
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
        onData(data.map(mapPost));
      }
    },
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
    const { error } = await supabase.from('post_reactions').upsert({
      post_id: input.post.id,
      user_id: input.actor.uid,
      type: input.nextReaction,
    });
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
  return (data || []).map(mapPost);
}

export function subscribeComments(postId: string, onData: (items: CommentItem[]) => void): Unsubscribe {
  return subscribeTable(`comments_${postId}`, 'post_comments', `post_id=eq.${postId}`, async () => {
    const { data, error } = await supabase
      .from('post_comments')
      .select('*')
      .eq('post_id', postId)
      .order('created_at', { ascending: true })
      .limit(100);
    if (!error && data) {
      onData(data.map(mapComment));
    }
  });
}

export async function addComment(input: {
  post: Post;
  actor: UserProfile;
  content: string;
  parentId?: string | null;
  parentAuthorId?: string | null;
  depth?: number;
}): Promise<void> {
  const id = makeId('cmt');
  const clampedDepth = Math.min(2, Math.max(0, input.depth ?? 0));
  const { error } = await supabase.from('post_comments').insert({
    id,
    post_id: input.post.id,
    author_id: input.actor.uid,
    author_username: input.actor.username,
    author_display_name: input.actor.displayName,
    author_avatar_url: input.actor.avatarUrl || '',
    parent_id: input.parentId || null,
    depth: clampedDepth,
    content: input.content.trim().slice(0, 1000),
    likes_count: 0,
    is_edited: false,
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to add comment.'));

  const recipientId = input.parentAuthorId || input.post.authorId;
  await createNotification({
    recipientId,
    actor: input.actor,
    type: input.parentId ? 'reply' : 'comment',
    title: input.parentId ? 'New reply' : 'New comment on your post',
    body: `${input.actor.displayName}: "${input.content.trim().slice(0, 80)}"`,
    targetType: 'post',
    targetId: input.post.id,
  });
}

export async function editComment(_postId: string, commentId: string, content: string): Promise<void> {
  const { error } = await supabase
    .from('post_comments')
    .update({
      content: content.trim().slice(0, 1000),
      is_edited: true,
      updated_at: new Date().toISOString(),
    })
    .eq('id', commentId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to update comment.'));
}

export async function deleteComment(_postId: string, commentId: string): Promise<void> {
  const { error } = await supabase.from('post_comments').delete().eq('id', commentId);
  if (error) throw new Error(formatSupabaseError(error, 'Unable to delete comment.'));
}

export async function likeComment(_postId: string, commentId: string): Promise<void> {
  const { error } = await supabase.rpc('like_comment', { p_comment_id: commentId });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to like comment.'));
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

export function subscribeConversations(
  uid: string,
  onData: (items: Conversation[]) => void,
): Unsubscribe {
  return subscribeTable(`conversations_${uid}`, 'conversations', undefined, async () => {
    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .contains('participant_ids', [uid])
      .order('updated_at', { ascending: false })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapConversation));
    }
  });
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

export async function sendDirectMessage(input: {
  conversationId: string;
  messageId: string;
  sender: UserProfile;
  recipientId: string;
  text: string;
  imageUrl?: string;
}): Promise<void> {
  const preview = input.text.trim()
    ? input.text.trim().slice(0, 120)
    : input.imageUrl
      ? 'Sent an image'
      : '';
  const now = new Date().toISOString();

  const { error: msgErr } = await supabase.from('direct_messages').insert({
    id: input.messageId,
    conversation_id: input.conversationId,
    sender_id: input.sender.uid,
    text: input.text.trim().slice(0, 2000),
    image_url: (input.imageUrl || '').slice(0, 1024),
    read_by: [input.sender.uid],
  });
  if (msgErr) throw new Error(formatSupabaseError(msgErr, 'Unable to send message.'));

  const { data: conv } = await supabase
    .from('conversations')
    .select('unread_counts')
    .eq('id', input.conversationId)
    .maybeSingle();

  const nextUnread: Record<string, number> = {
    ...((conv?.unread_counts as Record<string, number>) || {}),
    [input.recipientId]: Number(conv?.unread_counts?.[input.recipientId] || 0) + 1,
    [input.sender.uid]: 0,
  };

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

  await createNotification({
    recipientId: input.recipientId,
    actor: input.sender,
    type: 'message',
    title: `Message from ${input.sender.displayName}`,
    body: preview || 'Sent you a message',
    targetType: 'conversation',
    targetId: input.conversationId,
  });
}

export async function markConversationRead(
  conversationId: string,
  _uid: string,
  _unreadMessageIds: string[],
): Promise<void> {
  const { error } = await supabase.rpc('mark_conversation_read', {
    p_conversation_id: conversationId,
  });
  if (error) {
    console.warn('Mark conversation read skipped:', error.message);
  }
}

// ============================================================================
// Communities
// ============================================================================
export function subscribeCommunities(onData: (items: Community[]) => void): Unsubscribe {
  return subscribeTable('communities_all', 'communities', undefined, async () => {
    const { data, error } = await supabase
      .from('communities')
      .select('*')
      .eq('is_private', false)
      .order('member_count', { ascending: false })
      .limit(50);
    if (!error && data) {
      onData(data.map(mapCommunity));
    }
  });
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
    const { error } = await supabase.from('community_members').upsert({
      community_id: communityId,
      user_id: user.uid,
      role: 'member',
      display_name: user.displayName,
      username: user.username,
      avatar_url: user.avatarUrl || '',
    });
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
        onData(data.map(mapCommunityMember));
      }
    },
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
): Promise<void> {
  const { error } = await supabase.from('study_room_messages').insert({
    id: makeId('smsg'),
    space_id: spaceId,
    author_id: author.uid,
    author_name: author.displayName,
    text: text.trim().slice(0, 1000),
  });
  if (error) throw new Error(formatSupabaseError(error, 'Unable to send study room message.'));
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
      .limit(50);
    if (!error && data) {
      onData(data.map(mapOpportunity));
    }
  });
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
