import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { EMPTY_REACTIONS } from '../lib/constants';
import { auth, db, handleFirestoreError, OperationType, storage } from '../lib/firebase';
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
  UserProfile,
} from '../types/campusly';

function makeId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function toMillis(ts: Timestamp | Date | string | null | undefined): number {
  if (!ts) return Date.now();
  if (typeof ts === 'string') return new Date(ts).getTime() || 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof (ts as Timestamp).toMillis === 'function') return (ts as Timestamp).toMillis();
  return Date.now();
}

export async function uploadMediaFile(uid: string, folder: string, file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image must be smaller than 5 MB.');
  }
  const safeExt = (file.name.split('.').pop() || 'jpg').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || 'jpg';
  const storageRef = ref(storage, `campusly/${uid}/${folder}/${makeId('media')}.${safeExt}`);
  await uploadBytes(storageRef, file);
  return getDownloadURL(storageRef);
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
  const id = makeId('notif');
  try {
    await setDoc(doc(db, 'notifications', id), {
      recipientId: input.recipientId,
      actorId: input.actor.uid,
      actorName: input.actor.displayName.slice(0, 80),
      actorUsername: input.actor.username.slice(0, 30),
      actorAvatarUrl: (input.actor.avatarUrl || '').slice(0, 1024),
      type: input.type,
      title: input.title.slice(0, 120),
      body: input.body.slice(0, 280),
      targetType: input.targetType,
      targetId: input.targetId,
      isRead: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification write skipped:', err);
  }
}

export function subscribeNotifications(
  uid: string,
  onData: (items: NotificationItem[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'notifications'),
    where('recipientId', '==', uid),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: NotificationItem[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  try {
    const batch = writeBatch(db);
    ids.slice(0, 400).forEach((id) => {
      batch.update(doc(db, 'notifications', id), { isRead: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

// ============================================================================
// Profiles & Social Graph
// ============================================================================
export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function fetchAllProfiles(maxResults = 40): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), where('uid', '>=', ''), limit(maxResults));
    const snap = await getDocs(q);
    const list: UserProfile[] = [];
    snap.forEach((d) => list.push(d.data() as UserProfile));
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function getFollowCounts(uid: string): Promise<{ followers: number; following: number }> {
  try {
    const currentUid = auth.currentUser?.uid;
    if (currentUid === uid) {
      const [followersSnap, followingSnap] = await Promise.all([
        getDocs(query(collection(db, 'follows'), where('targetId', '==', uid), limit(200))),
        getDocs(query(collection(db, 'follows'), where('followerId', '==', uid), limit(200))),
      ]);
      return {
        followers: followersSnap.docs.filter((d) => d.data().status === 'accepted').length,
        following: followingSnap.docs.filter((d) => d.data().status === 'accepted').length,
      };
    }

    const acceptedSnap = await getDocs(
      query(collection(db, 'follows'), where('status', '==', 'accepted'), limit(300)),
    );
    let followers = 0;
    let following = 0;
    acceptedSnap.forEach((d) => {
      const data = d.data();
      if (data.targetId === uid) followers += 1;
      if (data.followerId === uid) following += 1;
    });
    return { followers, following };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'follows');
  }
}

export async function fetchFollowersAndFollowing(uid: string): Promise<{
  followers: FollowEdge[];
  following: FollowEdge[];
  pendingRequests: FollowEdge[];
}> {
  try {
    const currentUid = auth.currentUser?.uid;
    const followers: FollowEdge[] = [];
    const pendingRequests: FollowEdge[] = [];
    const following: FollowEdge[] = [];

    if (currentUid === uid) {
      const [followersSnap, followingSnap] = await Promise.all([
        getDocs(query(collection(db, 'follows'), where('targetId', '==', uid), limit(100))),
        getDocs(query(collection(db, 'follows'), where('followerId', '==', uid), limit(100))),
      ]);
      followersSnap.forEach((d) => {
        const item = { id: d.id, ...(d.data() as Omit<FollowEdge, 'id'>) };
        if (item.status === 'accepted') followers.push(item);
        else pendingRequests.push(item);
      });
      followingSnap.forEach((d) => {
        const item = { id: d.id, ...(d.data() as Omit<FollowEdge, 'id'>) };
        if (item.status === 'accepted') following.push(item);
      });
      return { followers, following, pendingRequests };
    }

    const acceptedSnap = await getDocs(
      query(collection(db, 'follows'), where('status', '==', 'accepted'), limit(300)),
    );
    acceptedSnap.forEach((d) => {
      const item = { id: d.id, ...(d.data() as Omit<FollowEdge, 'id'>) };
      if (item.targetId === uid) followers.push(item);
      if (item.followerId === uid) following.push(item);
    });
    return { followers, following, pendingRequests };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'follows');
  }
}

export async function toggleFollowUser(
  actor: UserProfile,
  target: UserProfile,
  currentlyFollowingOrPending: boolean,
): Promise<'none' | 'pending' | 'accepted'> {
  const followId = `${actor.uid}_${target.uid}`;
  const refDoc = doc(db, 'follows', followId);
  try {
    if (currentlyFollowingOrPending) {
      await deleteDoc(refDoc);
      return 'none';
    }
    const status: 'pending' | 'accepted' = target.isPrivate ? 'pending' : 'accepted';
    await setDoc(refDoc, {
      followerId: actor.uid,
      targetId: target.uid,
      status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function respondToFollowRequest(
  followId: string,
  accept: boolean,
  actor: UserProfile,
  requesterId: string,
): Promise<void> {
  try {
    if (accept) {
      await updateDoc(doc(db, 'follows', followId), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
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
      await deleteDoc(doc(db, 'follows', followId));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `follows/${followId}`);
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

  const docPayload = {
    authorId: input.author.uid,
    authorUsername: input.author.username,
    authorDisplayName: input.author.displayName,
    authorAvatarUrl: input.author.avatarUrl || '',
    authorCollege: input.author.college || '',
    communityId: input.communityId || null,
    communityName: input.communityName || null,
    feedScope: input.feedScope,
    type: input.type,
    content: input.content.trim().slice(0, 2000),
    imageUrls: (input.imageUrls || []).slice(0, 4),
    linkUrl: (input.linkUrl || '').trim().slice(0, 1024),
    linkTitle: (input.linkTitle || '').trim().slice(0, 160),
    pollOptions: pollOpts,
    pollTotalVotes: 0,
    reactionCounts: { ...EMPTY_REACTIONS },
    commentsCount: 0,
    isEdited: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'posts', id), docPayload);
    return {
      id,
      ...(docPayload as unknown as Omit<Post, 'id'>),
      createdAt: null,
      updatedAt: null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `posts/${id}`);
  }
}

export async function updatePostContent(
  postId: string,
  updates: { content: string; linkUrl?: string; linkTitle?: string },
): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId), {
      content: updates.content.trim().slice(0, 2000),
      linkUrl: (updates.linkUrl || '').trim().slice(0, 1024),
      linkTitle: (updates.linkTitle || '').trim().slice(0, 160),
      isEdited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deletePost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
  }
}

export async function fetchFeedPosts(options: {
  pageSize?: number;
  cursor?: QueryDocumentSnapshot | null;
  authorId?: string;
  communityId?: string;
  campusCollege?: string;
}): Promise<{ posts: Post[]; lastDoc: QueryDocumentSnapshot | null }> {
  const pageSize = options.pageSize ?? 30;
  try {
    const constraints = [];
    if (options.authorId) {
      constraints.push(where('authorId', '==', options.authorId));
    } else if (options.communityId) {
      constraints.push(where('communityId', '==', options.communityId));
    } else if (options.campusCollege) {
      constraints.push(where('authorCollege', '==', options.campusCollege));
    } else {
      constraints.push(where('feedScope', 'in', ['public', 'campus', 'community']));
    }
    constraints.push(limit(pageSize));

    const snap = await getDocs(query(collection(db, 'posts'), ...constraints));
    const posts: Post[] = [];
    snap.forEach((d) => posts.push({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }));
    posts.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { posts, lastDoc };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  }
}

export function subscribeRecentPosts(
  onData: (posts: Post[]) => void,
  options?: { communityId?: string; maxCount?: number },
): Unsubscribe {
  const maxCount = options?.maxCount ?? 40;
  const q = options?.communityId
    ? query(
        collection(db, 'posts'),
        where('communityId', '==', options.communityId),
        limit(maxCount),
      )
    : query(
        collection(db, 'posts'),
        where('feedScope', 'in', ['public', 'campus', 'community']),
        limit(maxCount),
      );

  return onSnapshot(
    q,
    (snap) => {
      const list: Post[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<Post, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'posts'),
  );
}

export async function getUserPostReaction(postId: string, uid: string): Promise<ReactionType | null> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'reactions', uid));
    return snap.exists() ? (snap.data().type as ReactionType) : null;
  } catch {
    return null;
  }
}

export async function togglePostReaction(input: {
  post: Post;
  actor: UserProfile;
  prevReaction: ReactionType | null;
  nextReaction: ReactionType | null;
  nextCounts: ReactionCounts;
}): Promise<void> {
  const reactionRef = doc(db, 'posts', input.post.id, 'reactions', input.actor.uid);
  const postRef = doc(db, 'posts', input.post.id);
  try {
    const batch = writeBatch(db);
    if (input.nextReaction === null) {
      batch.delete(reactionRef);
    } else {
      batch.set(reactionRef, {
        userId: input.actor.uid,
        type: input.nextReaction,
        createdAt: serverTimestamp(),
      });
    }
    batch.update(postRef, {
      reactionCounts: input.nextCounts,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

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
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `posts/${input.post.id}/reactions`);
  }
}

export async function getUserPollVote(postId: string, uid: string): Promise<string | null> {
  try {
    const snap = await getDoc(doc(db, 'posts', postId, 'pollVotes', uid));
    return snap.exists() ? (snap.data().optionId as string) : null;
  } catch {
    return null;
  }
}

export async function castPollVote(postId: string, uid: string, optionId: string): Promise<void> {
  const voteRef = doc(db, 'posts', postId, 'pollVotes', uid);
  const postRef = doc(db, 'posts', postId);
  try {
    await runTransaction(db, async (tx) => {
      const existingVote = await tx.get(voteRef);
      if (existingVote.exists()) {
        throw new Error('You have already voted in this poll.');
      }
      const postSnap = await tx.get(postRef);
      if (!postSnap.exists()) throw new Error('Post not found.');
      const postData = postSnap.data() as Post;
      const updatedOptions = (postData.pollOptions || []).map((opt) =>
        opt.id === optionId ? { ...opt, votes: (opt.votes || 0) + 1 } : opt,
      );
      tx.set(voteRef, {
        userId: uid,
        optionId,
        createdAt: serverTimestamp(),
      });
      tx.update(postRef, {
        pollOptions: updatedOptions,
        pollTotalVotes: (postData.pollTotalVotes || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('already voted')) throw err;
    handleFirestoreError(err, OperationType.WRITE, `posts/${postId}/pollVotes/${uid}`);
  }
}

export async function toggleBookmark(uid: string, postId: string, isBookmarked: boolean): Promise<void> {
  const bmRef = doc(db, 'users', uid, 'bookmarks', postId);
  try {
    if (isBookmarked) {
      await deleteDoc(bmRef);
    } else {
      await setDoc(bmRef, {
        postId,
        userId: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/bookmarks/${postId}`);
  }
}

export async function fetchBookmarkedPosts(postIds: string[]): Promise<Post[]> {
  if (!postIds.length) return [];
  try {
    const snaps = await Promise.all(postIds.slice(0, 30).map((id) => getDoc(doc(db, 'posts', id))));
    const posts: Post[] = [];
    snaps.forEach((s) => {
      if (s.exists()) posts.push({ id: s.id, ...(s.data() as Omit<Post, 'id'>) });
    });
    return posts;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'posts');
  }
}

export function subscribeComments(postId: string, onData: (items: CommentItem[]) => void): Unsubscribe {
  const q = query(
    collection(db, 'posts', postId, 'comments'),
    where('authorId', '>=', ''),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CommentItem[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) }));
      list.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `posts/${postId}/comments`),
  );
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
  const commentRef = doc(db, 'posts', input.post.id, 'comments', id);
  const postRef = doc(db, 'posts', input.post.id);
  const clampedDepth = Math.min(2, Math.max(0, input.depth ?? 0));

  try {
    const batch = writeBatch(db);
    batch.set(commentRef, {
      authorId: input.actor.uid,
      authorUsername: input.actor.username,
      authorDisplayName: input.actor.displayName,
      authorAvatarUrl: input.actor.avatarUrl || '',
      parentId: input.parentId || null,
      depth: clampedDepth,
      content: input.content.trim().slice(0, 1000),
      likesCount: 0,
      isEdited: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(postRef, {
      commentsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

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
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `posts/${input.post.id}/comments/${id}`);
  }
}

export async function editComment(postId: string, commentId: string, content: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId, 'comments', commentId), {
      content: content.trim().slice(0, 1000),
      isEdited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}/comments/${commentId}`);
  }
}

export async function deleteComment(postId: string, commentId: string): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const postRef = doc(db, 'posts', postId);
      const postSnap = await tx.get(postRef);
      tx.delete(doc(db, 'posts', postId, 'comments', commentId));
      if (postSnap.exists()) {
        const cur = (postSnap.data().commentsCount as number) || 0;
        tx.update(postRef, {
          commentsCount: Math.max(0, cur - 1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}/comments/${commentId}`);
  }
}

export async function likeComment(postId: string, commentId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'posts', postId, 'comments', commentId), {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}/comments/${commentId}`);
  }
}

export async function submitReport(input: {
  reporterId: string;
  targetType: 'post' | 'user' | 'comment' | 'community';
  targetId: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const id = makeId('rep');
  try {
    await setDoc(doc(db, 'reports', id), {
      reporterId: input.reporterId,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason.trim().slice(0, 120),
      details: (input.details || '').trim().slice(0, 600),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${id}`);
  }
}

// ============================================================================
// Real-Time 1-to-1 Messaging
// ============================================================================
export function getConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}

export async function ensureConversation(actor: UserProfile, peer: UserProfile): Promise<string> {
  const convId = getConversationId(actor.uid, peer.uid);
  const convRef = doc(db, 'conversations', convId);
  try {
    const snap = await getDoc(convRef);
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
    if (!snap.exists()) {
      await setDoc(convRef, {
        participantIds: [actor.uid, peer.uid].sort(),
        participantProfiles: profilesMap,
        lastMessageText: '',
        unreadCounts: { [actor.uid]: 0, [peer.uid]: 0 },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return convId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
  }
}

export function subscribeConversations(
  uid: string,
  onData: (items: Conversation[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'conversations'),
    where('participantIds', 'array-contains', uid),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: Conversation[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<Conversation, 'id'>) }));
      list.sort(
        (a, b) =>
          toMillis(b.lastMessageAt || b.updatedAt) - toMillis(a.lastMessageAt || a.updatedAt),
      );
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'conversations'),
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  pageLimit: number,
  onData: (messages: DirectMessage[], oldestDoc: QueryDocumentSnapshot | null) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'conversations', conversationId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(pageLimit),
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs: DirectMessage[] = [];
      snap.forEach((d) => msgs.push({ id: d.id, ...(d.data() as Omit<DirectMessage, 'id'>) }));
      msgs.reverse();
      const oldest = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      onData(msgs, oldest);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`),
  );
}

export async function fetchOlderMessages(
  conversationId: string,
  beforeDoc: QueryDocumentSnapshot,
  pageLimit = 25,
): Promise<{ messages: DirectMessage[]; oldestDoc: QueryDocumentSnapshot | null }> {
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'desc'),
      startAfter(beforeDoc),
      limit(pageLimit),
    );
    const snap = await getDocs(q);
    const msgs: DirectMessage[] = [];
    snap.forEach((d) => msgs.push({ id: d.id, ...(d.data() as Omit<DirectMessage, 'id'>) }));
    msgs.reverse();
    const oldest = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { messages: msgs, oldestDoc: oldest };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `conversations/${conversationId}/messages`);
  }
}

export async function sendDirectMessage(input: {
  conversationId: string;
  messageId: string;
  sender: UserProfile;
  recipientId: string;
  text: string;
  imageUrl?: string;
}): Promise<void> {
  const msgRef = doc(db, 'conversations', input.conversationId, 'messages', input.messageId);
  const convRef = doc(db, 'conversations', input.conversationId);
  const preview = input.text.trim()
    ? input.text.trim().slice(0, 120)
    : input.imageUrl
      ? 'Sent an image'
      : '';

  try {
    const batch = writeBatch(db);
    batch.set(msgRef, {
      senderId: input.sender.uid,
      text: input.text.trim().slice(0, 2000),
      imageUrl: (input.imageUrl || '').slice(0, 1024),
      readBy: [input.sender.uid],
      createdAt: serverTimestamp(),
    });
    batch.update(convRef, {
      lastMessageText: preview,
      lastMessageSenderId: input.sender.uid,
      lastMessageAt: serverTimestamp(),
      [`unreadCounts.${input.recipientId}`]: increment(1),
      [`unreadCounts.${input.sender.uid}`]: 0,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await createNotification({
      recipientId: input.recipientId,
      actor: input.sender,
      type: 'message',
      title: `Message from ${input.sender.displayName}`,
      body: preview || 'Sent you a message',
      targetType: 'conversation',
      targetId: input.conversationId,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${input.conversationId}/messages/${input.messageId}`);
  }
}

export async function markConversationRead(
  conversationId: string,
  uid: string,
  unreadMessageIds: string[],
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'conversations', conversationId), {
      [`unreadCounts.${uid}`]: 0,
      updatedAt: serverTimestamp(),
    });
    unreadMessageIds.slice(0, 25).forEach((mId) => {
      batch.update(doc(db, 'conversations', conversationId, 'messages', mId), {
        readBy: arrayUnion(uid),
      });
    });
    await batch.commit();
  } catch (err) {
    console.warn('Mark conversation read skipped:', err);
  }
}

// ============================================================================
// Communities
// ============================================================================
export function subscribeCommunities(onData: (items: Community[]) => void): Unsubscribe {
  const q = query(
    collection(db, 'communities'),
    where('isPrivate', '==', false),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: Community[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<Community, 'id'>) }));
      list.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'communities'),
  );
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
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'communities', id), {
      name: input.name.trim().slice(0, 80),
      description: input.description.trim().slice(0, 500),
      category: input.category,
      college: input.college.trim().slice(0, 120),
      coverUrl: input.coverUrl.slice(0, 1024),
      isPrivate: input.isPrivate,
      ownerId: input.owner.uid,
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'communities', id, 'members', input.owner.uid), {
      userId: input.owner.uid,
      role: 'owner',
      displayName: input.owner.displayName,
      username: input.owner.username,
      avatarUrl: input.owner.avatarUrl || '',
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communities/${id}`);
  }
}

export async function toggleCommunityMembership(
  communityId: string,
  user: UserProfile,
  isMember: boolean,
): Promise<void> {
  const memberRef = doc(db, 'communities', communityId, 'members', user.uid);
  const commRef = doc(db, 'communities', communityId);
  try {
    await runTransaction(db, async (tx) => {
      const commSnap = await tx.get(commRef);
      const currentCount = commSnap.exists() ? (commSnap.data().memberCount as number) || 0 : 1;
      if (isMember) {
        tx.delete(memberRef);
        if (commSnap.exists()) {
          tx.update(commRef, {
            memberCount: Math.max(0, currentCount - 1),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        tx.set(memberRef, {
          userId: user.uid,
          role: 'member',
          displayName: user.displayName,
          username: user.username,
          avatarUrl: user.avatarUrl || '',
          joinedAt: serverTimestamp(),
        });
        if (commSnap.exists()) {
          tx.update(commRef, {
            memberCount: currentCount + 1,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `communities/${communityId}/members/${user.uid}`);
  }
}

export function subscribeCommunityMembers(
  communityId: string,
  onData: (members: CommunityMember[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'communities', communityId, 'members'),
    where('userId', '>=', ''),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CommunityMember[] = [];
      snap.forEach((d) => list.push(d.data() as CommunityMember));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `communities/${communityId}/members`),
  );
}

export async function updateCommunityMemberRole(
  communityId: string,
  userId: string,
  role: 'moderator' | 'member',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'communities', communityId, 'members', userId), { role });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communities/${communityId}/members/${userId}`);
  }
}

// ============================================================================
// Study Spaces, Resources, Q&A, Discussion Rooms
// ============================================================================
export function subscribeStudySpaces(onData: (spaces: StudySpace[]) => void): Unsubscribe {
  const q = query(collection(db, 'studySpaces'), where('creatorId', '>=', ''), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const list: StudySpace[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<StudySpace, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'studySpaces'),
  );
}

export async function createStudySpace(input: {
  creator: UserProfile;
  subject: string;
  courseCode: string;
  title: string;
  description: string;
}): Promise<string> {
  const id = makeId('study');
  try {
    await setDoc(doc(db, 'studySpaces', id), {
      subject: input.subject.trim().slice(0, 80),
      courseCode: input.courseCode.trim().slice(0, 24),
      title: input.title.trim().slice(0, 120),
      description: input.description.trim().slice(0, 500),
      college: input.creator.college || '',
      creatorId: input.creator.uid,
      creatorName: input.creator.displayName,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `studySpaces/${id}`);
  }
}

export function subscribeStudyResources(spaceId: string, onData: (items: StudyResource[]) => void): Unsubscribe {
  const q = query(
    collection(db, 'studySpaces', spaceId, 'resources'),
    where('authorId', '>=', ''),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: StudyResource[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<StudyResource, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `studySpaces/${spaceId}/resources`),
  );
}

export async function addStudyResource(
  spaceId: string,
  author: UserProfile,
  input: { title: string; description: string; type: StudyResource['type']; topic: string; url: string },
): Promise<void> {
  const id = makeId('res');
  try {
    await setDoc(doc(db, 'studySpaces', spaceId, 'resources', id), {
      authorId: author.uid,
      authorName: author.displayName,
      title: input.title.trim().slice(0, 140),
      description: input.description.trim().slice(0, 600),
      type: input.type,
      topic: input.topic.trim().slice(0, 80),
      url: input.url.trim().slice(0, 1024),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `studySpaces/${spaceId}/resources/${id}`);
  }
}

export function subscribeStudyQuestions(spaceId: string, onData: (items: StudyQuestion[]) => void): Unsubscribe {
  const q = query(
    collection(db, 'studySpaces', spaceId, 'questions'),
    where('authorId', '>=', ''),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: StudyQuestion[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<StudyQuestion, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `studySpaces/${spaceId}/questions`),
  );
}

export async function addStudyQuestion(
  spaceId: string,
  author: UserProfile,
  title: string,
  body: string,
): Promise<void> {
  const id = makeId('q');
  try {
    await setDoc(doc(db, 'studySpaces', spaceId, 'questions', id), {
      authorId: author.uid,
      authorName: author.displayName,
      title: title.trim().slice(0, 160),
      body: body.trim().slice(0, 2000),
      resolved: false,
      answersCount: 0,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `studySpaces/${spaceId}/questions/${id}`);
  }
}

export function subscribeStudyAnswers(
  spaceId: string,
  questionId: string,
  onData: (items: StudyAnswer[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'studySpaces', spaceId, 'questions', questionId, 'answers'),
    where('authorId', '>=', ''),
    limit(50),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: StudyAnswer[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<StudyAnswer, 'id'>) }));
      list.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `studySpaces/${spaceId}/questions/${questionId}/answers`),
  );
}

export async function addStudyAnswer(
  spaceId: string,
  questionId: string,
  author: UserProfile,
  body: string,
): Promise<void> {
  const id = makeId('ans');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'studySpaces', spaceId, 'questions', questionId, 'answers', id), {
      authorId: author.uid,
      authorName: author.displayName,
      body: body.trim().slice(0, 2000),
      isAccepted: false,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'studySpaces', spaceId, 'questions', questionId), {
      answersCount: increment(1),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `studySpaces/${spaceId}/questions/${questionId}/answers/${id}`);
  }
}

export async function acceptStudyAnswer(
  spaceId: string,
  questionId: string,
  answerId: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'studySpaces', spaceId, 'questions', questionId, 'answers', answerId), {
      isAccepted: true,
    });
    batch.update(doc(db, 'studySpaces', spaceId, 'questions', questionId), {
      resolved: true,
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `studySpaces/${spaceId}/questions/${questionId}`);
  }
}

export function subscribeStudyRoomMessages(
  spaceId: string,
  onData: (items: StudyRoomMessage[]) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'studySpaces', spaceId, 'messages'),
    where('authorId', '>=', ''),
    limit(80),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: StudyRoomMessage[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<StudyRoomMessage, 'id'>) }));
      list.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `studySpaces/${spaceId}/messages`),
  );
}

export async function sendStudyRoomMessage(
  spaceId: string,
  author: UserProfile,
  text: string,
): Promise<void> {
  const id = makeId('smsg');
  try {
    await setDoc(doc(db, 'studySpaces', spaceId, 'messages', id), {
      authorId: author.uid,
      authorName: author.displayName,
      text: text.trim().slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `studySpaces/${spaceId}/messages/${id}`);
  }
}

// ============================================================================
// Opportunities & Application Tracking
// ============================================================================
export function subscribeOpportunities(onData: (items: Opportunity[]) => void): Unsubscribe {
  const q = query(collection(db, 'opportunities'), where('creatorId', '>=', ''), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list: Opportunity[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<Opportunity, 'id'>) }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'opportunities'),
  );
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
  try {
    await setDoc(doc(db, 'opportunities', id), {
      title: input.title.trim().slice(0, 140),
      organization: input.organization.trim().slice(0, 120),
      category: input.category,
      description: input.description.trim().slice(0, 2000),
      eligibility: input.eligibility.trim().slice(0, 300),
      deadline: input.deadline.trim().slice(0, 40),
      applyUrl: input.applyUrl.trim().slice(0, 1024),
      location: input.location.trim().slice(0, 120) || 'Remote',
      isRemote: input.isRemote,
      isSampleListing: false,
      creatorId: input.creator.uid,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `opportunities/${id}`);
  }
}

export function subscribeSavedOpportunities(
  uid: string,
  onData: (records: Record<string, SavedOpportunityRecord>) => void,
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'savedOpportunities'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, SavedOpportunityRecord> = {};
      snap.forEach((d) => {
        map[d.id] = d.data() as SavedOpportunityRecord;
      });
      onData(map);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/savedOpportunities`),
  );
}

export async function upsertSavedOpportunity(
  uid: string,
  opportunityId: string,
  status: SavedOpportunityRecord['status'],
  notes = '',
): Promise<void> {
  const refDoc = doc(db, 'users', uid, 'savedOpportunities', opportunityId);
  try {
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        opportunityId,
        userId: uid,
        status,
        notes: notes.slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        status,
        notes: notes.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/savedOpportunities/${opportunityId}`);
  }
}

export async function removeSavedOpportunity(uid: string, opportunityId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'savedOpportunities', opportunityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/savedOpportunities/${opportunityId}`);
  }
}

// ============================================================================
// Campus Event Scheduling & Real-Time RSVPs
// ============================================================================
export function subscribeEvents(onData: (items: CampusEvent[]) => void): Unsubscribe {
  const q = query(collection(db, 'events'), where('organizerId', '>=', ''), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list: CampusEvent[] = [];
      snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<CampusEvent, 'id'>) }));
      list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      onData(list);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'events'),
  );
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
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'events', id), {
      title: input.title.trim().slice(0, 140),
      description: input.description.trim().slice(0, 1200),
      category: input.category,
      college: input.college.trim().slice(0, 120),
      location: input.location.trim().slice(0, 160),
      isVirtual: input.isVirtual,
      startsAt: input.startsAt,
      endsAt: input.endsAt || '',
      organizerId: input.organizer.uid,
      organizerName: input.organizer.displayName,
      communityId: input.communityId || null,
      rsvpCount: 1,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'events', id, 'rsvps', input.organizer.uid), {
      userId: input.organizer.uid,
      displayName: input.organizer.displayName,
      status: 'going',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `events/${id}`);
  }
}

export async function toggleEventRsvp(
  eventId: string,
  user: UserProfile,
  currentlyRsvped: boolean,
): Promise<void> {
  const rsvpRef = doc(db, 'events', eventId, 'rsvps', user.uid);
  const eventRef = doc(db, 'events', eventId);
  try {
    await runTransaction(db, async (tx) => {
      const eventSnap = await tx.get(eventRef);
      const currentCount = eventSnap.exists() ? (eventSnap.data().rsvpCount as number) || 0 : 1;
      if (currentlyRsvped) {
        tx.delete(rsvpRef);
        if (eventSnap.exists()) {
          tx.update(eventRef, { rsvpCount: Math.max(0, currentCount - 1) });
        }
      } else {
        tx.set(rsvpRef, {
          userId: user.uid,
          displayName: user.displayName,
          status: 'going',
          createdAt: serverTimestamp(),
        });
        if (eventSnap.exists()) {
          tx.update(eventRef, { rsvpCount: currentCount + 1 });
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `events/${eventId}/rsvps/${user.uid}`);
  }
}

export async function getUserEventRsvp(eventId: string, uid: string): Promise<EventRsvp | null> {
  try {
    const snap = await getDoc(doc(db, 'events', eventId, 'rsvps', uid));
    return snap.exists() ? (snap.data() as EventRsvp) : null;
  } catch {
    return null;
  }
}
