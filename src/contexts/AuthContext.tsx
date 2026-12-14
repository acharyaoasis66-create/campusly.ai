import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleAuthProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { UserPrivateSettings, UserProfile } from '../types/campusly';
import { useTheme } from './ThemeContext';

interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  username: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  privateSettings: UserPrivateSettings | null;
  authReady: boolean;
  needsOnboarding: boolean;
  bookmarkedPostIds: Set<string>;
  followingIds: Set<string>;
  pendingFollowIds: Set<string>;
  signInWithGoogle: () => Promise<void>;
  signUpWithEmail: (input: SignUpInput) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<boolean>;
  logout: () => Promise<void>;
  completeOnboarding: (updates: Partial<UserProfile>) => Promise<void>;
  updateOwnProfile: (updates: Partial<UserProfile>) => Promise<void>;
  updatePrivateSettings: (updates: Partial<UserPrivateSettings>) => Promise<void>;
  changePassword: (newPassword: string) => Promise<void>;
  deleteAccount: () => Promise<void>;
  optimisticToggleBookmark: (postId: string) => void;
  optimisticSetFollowState: (targetId: string, state: 'none' | 'pending' | 'accepted') => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 28);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setTheme } = useTheme();
  const lastSyncedRemoteThemeRef = useRef<string | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateSettings, setPrivateSettings] = useState<UserPrivateSettings | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [bookmarkedPostIds, setBookmarkedPostIds] = useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [pendingFollowIds, setPendingFollowIds] = useState<Set<string>>(new Set());

  const ensureUserDocuments = useCallback(
    async (user: User, preferred?: { displayName?: string; username?: string }) => {
      if (!user.emailVerified) {
        return;
      }
      const userRef = doc(db, 'users', user.uid);
      const settingsRef = doc(db, 'users', user.uid, 'private', 'settings');

      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const baseName =
            preferred?.displayName?.trim() ||
            user.displayName?.trim() ||
            user.email?.split('@')[0] ||
            'Campus Student';

          let candidateUsername = sanitizeUsername(
            preferred?.username ||
              user.email?.split('@')[0] ||
              `student_${user.uid.slice(0, 6)}`,
          );
          if (candidateUsername.length < 3) {
            candidateUsername = `student_${user.uid.slice(0, 6)}`;
          }

          await runTransaction(db, async (tx) => {
            const existingProfile = await tx.get(userRef);
            if (existingProfile.exists()) return;

            let chosen = candidateUsername;
            const unameRef = doc(db, 'usernames', chosen);
            const unameSnap = await tx.get(unameRef);
            if (unameSnap.exists() && unameSnap.data().uid !== user.uid) {
              chosen = `${candidateUsername.slice(0, 20)}_${user.uid.slice(0, 5).toLowerCase()}`;
            }

            tx.set(doc(db, 'usernames', chosen), {
              uid: user.uid,
              username: chosen,
              createdAt: serverTimestamp(),
            });

            tx.set(userRef, {
              uid: user.uid,
              username: chosen,
              displayName: baseName.slice(0, 80),
              avatarUrl: (user.photoURL || '').slice(0, 1024),
              coverUrl: '',
              bio: '',
              college: '',
              department: '',
              course: '',
              academicYear: '',
              interests: [],
              isPrivate: false,
              onboardingCompleted: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });

            tx.set(settingsRef, {
              uid: user.uid,
              email: user.email || 'student@campusly.app',
              theme: 'light',
              emailNotifications: true,
              dmPrivacy: 'everyone',
              blockedUserIds: [],
              updatedAt: serverTimestamp(),
            });
          });
        } else {
          const settingsSnap = await getDoc(settingsRef);
          if (!settingsSnap.exists()) {
            await setDoc(settingsRef, {
              uid: user.uid,
              email: user.email || 'student@campusly.app',
              theme: 'light',
              emailNotifications: true,
              dmPrivacy: 'everyone',
              blockedUserIds: [],
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }
    },
    [],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        lastSyncedRemoteThemeRef.current = null;
        setProfile(null);
        setPrivateSettings(null);
        setBookmarkedPostIds(new Set());
        setFollowingIds(new Set());
        setPendingFollowIds(new Set());
        setAuthReady(true);
        return;
      }

      if (user.emailVerified) {
        try {
          await ensureUserDocuments(user);
        } catch (e) {
          console.error(e);
        }
      }
      setAuthReady(true);
    });
    return unsub;
  }, [ensureUserDocuments]);

  // Live subscriptions for current user's profile, private settings, bookmarks, and following edges
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;

    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        } else {
          setProfile(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
    );

    const unsubSettings = onSnapshot(
      doc(db, 'users', uid, 'private', 'settings'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as UserPrivateSettings;
          setPrivateSettings(data);
          if (data.theme && data.theme !== lastSyncedRemoteThemeRef.current) {
            lastSyncedRemoteThemeRef.current = data.theme;
            setTheme(data.theme);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/private/settings`),
    );

    const unsubBookmarks = onSnapshot(
      query(collection(db, 'users', uid, 'bookmarks'), where('userId', '==', uid)),
      (snap) => {
        const next = new Set<string>();
        snap.forEach((d) => next.add(d.id));
        setBookmarkedPostIds(next);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/bookmarks`),
    );

    const unsubFollows = onSnapshot(
      query(collection(db, 'follows'), where('followerId', '==', uid)),
      (snap) => {
        const accepted = new Set<string>();
        const pending = new Set<string>();
        snap.forEach((d) => {
          const data = d.data();
          if (data.status === 'accepted') accepted.add(data.targetId);
          if (data.status === 'pending') pending.add(data.targetId);
        });
        setFollowingIds(accepted);
        setPendingFollowIds(pending);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'follows'),
    );

    return () => {
      unsubProfile();
      unsubSettings();
      unsubBookmarks();
      unsubFollows();
    };
  }, [authReady, firebaseUser, setTheme]);

  const signInWithGoogle = async () => {
    const cred = await signInWithPopup(auth, googleAuthProvider);
    await ensureUserDocuments(cred.user);
  };

  const signUpWithEmail = async ({ email, password, displayName, username }: SignUpInput) => {
    const cleanUsername = sanitizeUsername(username);
    if (cleanUsername.length < 3) {
      throw new Error('Username must be at least 3 characters (letters, numbers, underscores, or dots).');
    }

    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: displayName.trim() });
    await sendEmailVerification(cred.user);
    // Note: User must verify email before Firestore writes are permitted by security rules,
    // so we store intended username in localStorage for completion right after verification.
    try {
      window.localStorage.setItem(
        `campusly_pending_profile_${cred.user.uid}`,
        JSON.stringify({ displayName: displayName.trim(), username: cleanUsername }),
      );
    } catch {
      // Ignore storage failures
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (cred.user.emailVerified) {
      let pending: { displayName?: string; username?: string } | undefined;
      try {
        const raw = window.localStorage.getItem(`campusly_pending_profile_${cred.user.uid}`);
        if (raw) pending = JSON.parse(raw);
      } catch {
        // Ignore
      }
      await ensureUserDocuments(cred.user, pending);
    }
  };

  const sendResetEmail = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) throw new Error('No active session.');
    await sendEmailVerification(auth.currentUser);
  };

  const refreshAuthUser = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const updated = auth.currentUser;
    setFirebaseUser(updated);
    if (updated.emailVerified) {
      let pending: { displayName?: string; username?: string } | undefined;
      try {
        const raw = window.localStorage.getItem(`campusly_pending_profile_${updated.uid}`);
        if (raw) {
          pending = JSON.parse(raw);
          window.localStorage.removeItem(`campusly_pending_profile_${updated.uid}`);
        }
      } catch {
        // Ignore
      }
      await ensureUserDocuments(updated, pending);
      return true;
    }
    return false;
  };

  const logout = async () => {
    await signOut(auth);
  };

  const updateOwnProfile = async (updates: Partial<UserProfile>) => {
    if (!firebaseUser) throw new Error('Not signed in');
    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);

    try {
      const sanitizedPayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      const allowedKeys: Array<keyof UserProfile> = [
        'displayName',
        'avatarUrl',
        'coverUrl',
        'bio',
        'college',
        'department',
        'course',
        'academicYear',
        'interests',
        'isPrivate',
        'onboardingCompleted',
      ];
      for (const k of allowedKeys) {
        if (updates[k] !== undefined) {
          sanitizedPayload[k] = updates[k];
        }
      }

      if (updates.username && profile && updates.username !== profile.username) {
        const cleanNext = sanitizeUsername(updates.username);
        if (cleanNext.length < 3) {
          throw new Error('Username must be at least 3 characters.');
        }
        await runTransaction(db, async (tx) => {
          const nextUnameRef = doc(db, 'usernames', cleanNext);
          const nextUnameSnap = await tx.get(nextUnameRef);
          if (nextUnameSnap.exists() && nextUnameSnap.data().uid !== uid) {
            throw new Error('That username is already taken. Try another one.');
          }
          const prevUnameRef = doc(db, 'usernames', profile.username);
          tx.delete(prevUnameRef);
          tx.set(nextUnameRef, {
            uid,
            username: cleanNext,
            createdAt: serverTimestamp(),
          });
          tx.update(userRef, {
            ...sanitizedPayload,
            username: cleanNext,
            updatedAt: serverTimestamp(),
          });
        });
        return;
      }

      await updateDoc(userRef, sanitizedPayload);
    } catch (err) {
      if (err instanceof Error && err.message.includes('already taken')) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  };

  const completeOnboarding = async (updates: Partial<UserProfile>) => {
    await updateOwnProfile({ ...updates, onboardingCompleted: true });
  };

  const updatePrivateSettings = async (updates: Partial<UserPrivateSettings>) => {
    if (!firebaseUser) throw new Error('Not signed in');
    const path = `users/${firebaseUser.uid}/private/settings`;
    try {
      const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (updates.theme !== undefined) {
        payload.theme = updates.theme;
        lastSyncedRemoteThemeRef.current = updates.theme;
      }
      if (updates.emailNotifications !== undefined) payload.emailNotifications = updates.emailNotifications;
      if (updates.dmPrivacy !== undefined) payload.dmPrivacy = updates.dmPrivacy;
      if (updates.blockedUserIds !== undefined) payload.blockedUserIds = updates.blockedUserIds;
      await updateDoc(doc(db, 'users', firebaseUser.uid, 'private', 'settings'), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const changePassword = async (newPassword: string) => {
    if (!auth.currentUser) throw new Error('Not signed in');
    await updatePassword(auth.currentUser, newPassword);
  };

  const deleteAccount = async () => {
    if (!auth.currentUser) throw new Error('Not signed in');
    const uid = auth.currentUser.uid;
    try {
      if (profile?.username) {
        await runTransaction(db, async (tx) => {
          tx.delete(doc(db, 'usernames', profile.username));
          tx.delete(doc(db, 'users', uid, 'private', 'settings'));
          tx.delete(doc(db, 'users', uid));
        });
      }
      await deleteUser(auth.currentUser);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
    }
  };

  const optimisticToggleBookmark = (postId: string) => {
    setBookmarkedPostIds((prev) => {
      const next = new Set(prev);
      if (next.has(postId)) next.delete(postId);
      else next.add(postId);
      return next;
    });
  };

  const optimisticSetFollowState = (targetId: string, state: 'none' | 'pending' | 'accepted') => {
    setFollowingIds((prev) => {
      const next = new Set(prev);
      if (state === 'accepted') next.add(targetId);
      else next.delete(targetId);
      return next;
    });
    setPendingFollowIds((prev) => {
      const next = new Set(prev);
      if (state === 'pending') next.add(targetId);
      else next.delete(targetId);
      return next;
    });
  };

  const needsOnboarding = Boolean(
    authReady && firebaseUser?.emailVerified && profile && !profile.onboardingCompleted,
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateSettings,
        authReady,
        needsOnboarding,
        bookmarkedPostIds,
        followingIds,
        pendingFollowIds,
        signInWithGoogle,
        signUpWithEmail,
        signInWithEmail,
        sendResetEmail,
        resendVerificationEmail,
        refreshAuthUser,
        logout,
        completeOnboarding,
        updateOwnProfile,
        updatePrivateSettings,
        changePassword,
        deleteAccount,
        optimisticToggleBookmark,
        optimisticSetFollowState,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
