# Campusly Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **PII Isolation**: User email addresses and private preferences live exclusively in `/users/{userId}/private/{docId}` and are readable/writable only by `userId == request.auth.uid`. Public profiles in `/users/{userId}` never store emails.
2. **Ownership & Auth Integrity**: Every authored entity (`posts`, `comments`, `messages`, `studyResources`, `studyQuestions`, `communities`, `events`, `opportunities`) enforces `incoming().authorId == request.auth.uid` (or `senderId` / `ownerId` / `creatorId` / `organizerId`) and prevents immutable ownership reassignment on `update`.
3. **Conversation Membership**: `/conversations/{conversationId}` and `/conversations/{conversationId}/messages/{messageId}` strictly restrict reads and writes to the 2 users listed in `participantIds`.
4. **Recipient-Scoped Notifications**: `/notifications/{notificationId}` enforces `resource.data.recipientId == request.auth.uid` for all reads, updates (`isRead` only), and deletes.
5. **Temporal Integrity & Path ID Validation**: All document IDs are checked with `isValidId()` and all `createdAt` / `updatedAt` timestamps on write match `request.time`.
6. **Zero Shadow Fields**: Every collection validates exact required and allowed field sets via `hasAll(...)` and `hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated read on private settings**: `GET /users/alice/private/settings` with `auth: null`.
2. **Cross-user PII read**: `GET /users/alice/private/settings` signed in as `bob`.
3. **Shadow field injection on profile create**: `CREATE /users/bob` with `{ uid: "bob", ..., isAdmin: true }`.
4. **Username hijacking**: `CREATE /usernames/alice` signed in as `bob` with `{ uid: "alice", username: "alice", createdAt: serverTimestamp }`.
5. **Impersonated post creation**: `CREATE /posts/post1` signed in as `bob` with `authorId: "alice"`.
6. **Post content tampering by non-author**: `UPDATE /posts/post1` (authored by `alice`) signed in as `bob` changing `content`.
7. **Sneaky DM eavesdropping**: `GET /conversations/alice_carol/messages/msg1` signed in as `bob`.
8. **Fake notification read/deletion**: `LIST /notifications` or `UPDATE /notifications/n1` (recipient `alice`) signed in as `bob`.
9. **Spoofed timestamp**: `CREATE /posts/post2` with client-forged `createdAt: "1999-01-01T00:00:00Z"`.
10. **Oversized ID poisoning**: `CREATE /posts/AAAA...(200 chars)` attempting to bypass `isValidId()`.
11. **Unverified email write**: `CREATE /posts/post3` signed in with `email_verified: false`.
12. **Follow request self-acceptance by requester**: `UPDATE /follows/bob_alice` signed in as `bob` setting `status: "accepted"`.
