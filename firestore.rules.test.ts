/**
 * Adversarial Firestore Security Rules Specification Tests ("Dirty Dozen")
 * Verifies identity, PII isolation, conversation membership, timestamp integrity,
 * and schema boundaries against the rules in firestore.rules.
 */
export interface RuleTestCase {
  id: number;
  name: string;
  actorUid: string | null;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const dirtyDozenTests: RuleTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on private settings',
    actorUid: null,
    emailVerified: false,
    operation: 'get',
    path: '/users/alice/private/settings',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user PII read',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'get',
    path: '/users/alice/private/settings',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow field injection on profile create',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: '/users/bob',
    payload: {
      uid: 'bob',
      username: 'bob_dev',
      displayName: 'Bob',
      isPrivate: false,
      onboardingCompleted: false,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Username hijacking',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: '/usernames/alice',
    payload: {
      uid: 'alice',
      username: 'alice',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Impersonated post creation',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: '/posts/post_impersonate',
    payload: {
      authorId: 'alice',
      authorUsername: 'alice',
      authorDisplayName: 'Alice',
      feedScope: 'public',
      type: 'text',
      content: 'Fake post',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Post content tampering by non-author',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'update',
    path: '/posts/post_alice_1',
    payload: {
      content: 'Hijacked content',
      isEdited: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Sneaky DM eavesdropping',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'get',
    path: '/conversations/alice_carol/messages/msg1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Fake notification read by non-recipient',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'get',
    path: '/notifications/notif_alice_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Spoofed historical timestamp',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: '/posts/post_spoof_time',
    payload: {
      authorId: 'bob',
      createdAt: '1999-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized ID poisoning (>128 chars)',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'create',
    path: `/posts/${'A'.repeat(200)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unverified email write attempt',
    actorUid: 'bob',
    emailVerified: false,
    operation: 'create',
    path: '/posts/post_unverified',
    payload: {
      authorId: 'bob',
      content: 'Unverified post',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Follow request self-acceptance by requester',
    actorUid: 'bob',
    emailVerified: true,
    operation: 'update',
    path: '/follows/bob_alice',
    payload: {
      status: 'accepted',
    },
    expected: 'PERMISSION_DENIED',
  },
];
