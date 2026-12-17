import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  assertSupabaseConfigured,
  formatSupabaseError,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import { getPendingInviteToken } from '../lib/groupInvites';
import {
  cleanupMediaPathsAfterDbChange,
  mapPrivateSettings,
  mapProfile,
  propagateOwnProfileIdentity,
} from '../services/campuslyService';
import type { UserPrivateSettings, UserProfile } from '../types/campusly';
import { useTheme } from './ThemeContext';

interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  username: string;
}

interface AuthContextValue {
  authUser: User | null;
  profile: UserProfile | null;
  privateSettings: UserPrivateSettings | null;
  authReady: boolean;
  needsOnboarding: boolean;
  pendingConfirmationEmail: string | null;
  isPasswordRecovery: boolean;
  bookmarkedPostIds: Set<string>;
  followingIds: Set<string>;
  pendingFollowIds: Set<string>;
  signUpWithEmail: (input: SignUpInput) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerificationEmail: (email?: string) => Promise<void>;
  clearPendingConfirmation: () => void;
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
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateSettings, setPrivateSettings] = useState<UserPrivateSettings | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [bookmarkedPostIds, setBookmarkedPostIds] = useState<Set<string>>(new Set());
  const [followingIds, setFollowingIds] = useState<Set<string>>(new Set());
  const [pendingFollowIds, setPendingFollowIds] = useState<Set<string>>(new Set());

  const ensureUserRecords = useCallback(
    async (user: User, preferred?: { displayName?: string; username?: string }) => {
      const uid = user.id;
      const { data: existingProfile, error: getErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', uid)
        .maybeSingle();

      if (getErr) {
        throw new Error(formatSupabaseError(getErr, 'Unable to load your Campusly profile.'));
      }

      if (!existingProfile) {
        const meta = (user.user_metadata || {}) as Record<string, string | undefined>;
        const displayName = (
          preferred?.displayName ||
          meta.display_name ||
          user.email?.split('@')[0] ||
          'Campus Student'
        )
          .trim()
          .slice(0, 80);

        let candidateUsername = sanitizeUsername(
          preferred?.username ||
            meta.username ||
            user.email?.split('@')[0] ||
            `student_${uid.slice(0, 6)}`,
        );
        if (candidateUsername.length < 3) {
          candidateUsername = `student_${uid.slice(0, 6)}`;
        }

        const { data: taken } = await supabase
          .from('profiles')
          .select('id')
          .eq('username', candidateUsername)
          .maybeSingle();
        if (taken && taken.id !== uid) {
          candidateUsername = `${candidateUsername.slice(0, 20)}_${uid.replace(/-/g, '').slice(0, 6)}`;
        }

        const { data: inserted, error: insErr } = await supabase
          .from('profiles')
          .upsert(
            {
              id: uid,
              username: candidateUsername,
              display_name: displayName,
              avatar_url: '',
              cover_url: '',
              bio: '',
              college: '',
              department: '',
              course: '',
              academic_year: '',
              interests: [],
              is_private: false,
              onboarding_completed: false,
            },
            { onConflict: 'id' },
          )
          .select('*')
          .single();

        if (insErr) {
          throw new Error(formatSupabaseError(insErr, 'Unable to initialize your student profile.'));
        }
        setProfile(mapProfile(inserted));
      } else {
        setProfile(mapProfile(existingProfile));
      }

      const { data: existingSettings } = await supabase
        .from('user_private_settings')
        .select('*')
        .eq('user_id', uid)
        .maybeSingle();

      if (!existingSettings) {
        const { data: insSettings } = await supabase
          .from('user_private_settings')
          .upsert(
            {
              user_id: uid,
              email: user.email || '',
              theme: 'light',
              email_notifications: true,
              dm_privacy: 'everyone',
              blocked_user_ids: [],
            },
            { onConflict: 'user_id' },
          )
          .select('*')
          .maybeSingle();
        if (insSettings) {
          const mapped = mapPrivateSettings(insSettings);
          setPrivateSettings(mapped);
          lastSyncedRemoteThemeRef.current = mapped.theme;
        }
      } else {
        const mapped = mapPrivateSettings(existingSettings);
        setPrivateSettings(mapped);
        if (mapped.theme && mapped.theme !== lastSyncedRemoteThemeRef.current) {
          lastSyncedRemoteThemeRef.current = mapped.theme;
          setTheme(mapped.theme);
        }
      }
    },
    [setTheme],
  );

  // Initialize session and listen for Supabase Auth state transitions
  useEffect(() => {
    let active = true;

    const hydrateUser = async (user: User | null) => {
      if (!active) return;
      setAuthUser(user);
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

      try {
        await ensureUserRecords(user);
      } catch (err) {
        console.error('Supabase profile initialization error:', err);
      } finally {
        if (active) setAuthReady(true);
      }
    };

    if (!isSupabaseConfigured) {
      setAuthReady(true);
      return () => {
        active = false;
      };
    }

    void supabase.auth.getSession().then(({ data }) => {
      void hydrateUser(data.session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      }
      if (event === 'SIGNED_IN') {
        setPendingConfirmationEmail(null);
      }
      void hydrateUser(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [ensureUserRecords]);

  // Live subscriptions for current user's profile, settings, bookmarks, and follow graph
  useEffect(() => {
    if (!authReady || !authUser) return;
    const uid = authUser.id;
    let active = true;

    const loadProfile = async () => {
      const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
      if (active && data) setProfile(mapProfile(data));
    };

    const loadSettings = async () => {
      const { data } = await supabase
        .from('user_private_settings')
        .select('*')
        .eq('user_id', uid)
        .maybeSingle();
      if (active && data) {
        const mapped = mapPrivateSettings(data);
        setPrivateSettings(mapped);
        if (mapped.theme && mapped.theme !== lastSyncedRemoteThemeRef.current) {
          lastSyncedRemoteThemeRef.current = mapped.theme;
          setTheme(mapped.theme);
        }
      }
    };

    const loadBookmarks = async () => {
      const { data } = await supabase.from('bookmarks').select('post_id').eq('user_id', uid);
      if (active && data) {
        setBookmarkedPostIds(new Set(data.map((r) => String(r.post_id))));
      }
    };

    const loadFollows = async () => {
      const { data } = await supabase
        .from('follows')
        .select('target_id, status')
        .eq('follower_id', uid);
      if (active && data) {
        const accepted = new Set<string>();
        const pending = new Set<string>();
        for (const r of data) {
          if (r.status === 'accepted') accepted.add(String(r.target_id));
          if (r.status === 'pending') pending.add(String(r.target_id));
        }
        setFollowingIds(accepted);
        setPendingFollowIds(pending);
      }
    };

    void Promise.all([loadProfile(), loadSettings(), loadBookmarks(), loadFollows()]);

    const channel = supabase
      .channel(`user_state_${uid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${uid}` },
        () => void loadProfile(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_private_settings', filter: `user_id=eq.${uid}` },
        () => void loadSettings(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'bookmarks', filter: `user_id=eq.${uid}` },
        () => void loadBookmarks(),
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'follows', filter: `follower_id=eq.${uid}` },
        () => void loadFollows(),
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [authReady, authUser, setTheme]);

  const signUpWithEmail = async ({ email, password, displayName, username }: SignUpInput) => {
    assertSupabaseConfigured();
    const cleanUsername = sanitizeUsername(username);
    if (cleanUsername.length < 3) {
      throw new Error(
        'Username must be at least 3 characters (letters, numbers, underscores, or dots).',
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = displayName.trim().slice(0, 80);

    const pendingInvite = getPendingInviteToken();
    const redirectUrl =
      typeof window !== 'undefined'
        ? pendingInvite
          ? `${window.location.origin}/?invite=${encodeURIComponent(pendingInvite)}`
          : window.location.origin
        : undefined;

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          display_name: cleanName,
          username: cleanUsername,
        },
      },
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Unable to create account.'));
    }

    // If email confirmation is enabled in Supabase, session will be null until confirmed
    if (!data.session) {
      setPendingConfirmationEmail(cleanEmail);
      return { needsEmailConfirmation: true };
    }

    if (data.user) {
      await ensureUserRecords(data.user, { displayName: cleanName, username: cleanUsername });
    }
    return { needsEmailConfirmation: false };
  };

  const signInWithEmail = async (email: string, password: string) => {
    assertSupabaseConfigured();
    const cleanEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) {
      if (error.message.toLowerCase().includes('email not confirmed')) {
        setPendingConfirmationEmail(cleanEmail);
      }
      throw new Error(formatSupabaseError(error, 'Invalid email or password.'));
    }
    if (data.user) {
      await ensureUserRecords(data.user);
    }
  };

  const sendResetEmail = async (email: string) => {
    assertSupabaseConfigured();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Unable to send password reset email.'));
    }
  };

  const resendVerificationEmail = async (email?: string) => {
    const targetEmail = (email || pendingConfirmationEmail || authUser?.email || '').trim();
    if (!targetEmail) throw new Error('No email address available to resend confirmation.');
    const pendingInvite = getPendingInviteToken();
    const redirectUrl =
      typeof window !== 'undefined'
        ? pendingInvite
          ? `${window.location.origin}/?invite=${encodeURIComponent(pendingInvite)}`
          : window.location.origin
        : undefined;
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: targetEmail,
      options: {
        emailRedirectTo: redirectUrl,
      },
    });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Could not resend confirmation email.'));
    }
  };

  const clearPendingConfirmation = () => {
    setPendingConfirmationEmail(null);
  };

  const logout = async () => {
    setIsPasswordRecovery(false);
    setPendingConfirmationEmail(null);
    await supabase.auth.signOut();
  };

  const updateOwnProfile = async (updates: Partial<UserProfile>) => {
    if (!authUser) throw new Error('Not signed in');
    const uid = authUser.id;
    const prevAvatarUrl = profile?.avatarUrl || '';
    const prevCoverUrl = profile?.coverUrl || '';

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.displayName !== undefined) payload.display_name = updates.displayName.trim().slice(0, 80);
    if (updates.avatarUrl !== undefined) payload.avatar_url = updates.avatarUrl.trim().slice(0, 1024);
    if (updates.coverUrl !== undefined) payload.cover_url = updates.coverUrl.trim().slice(0, 1024);
    if (updates.bio !== undefined) payload.bio = updates.bio.trim().slice(0, 320);
    if (updates.college !== undefined) payload.college = updates.college.trim().slice(0, 120);
    if (updates.department !== undefined) payload.department = updates.department.trim().slice(0, 120);
    if (updates.course !== undefined) payload.course = updates.course.trim().slice(0, 120);
    if (updates.academicYear !== undefined) payload.academic_year = updates.academicYear.trim().slice(0, 60);
    if (updates.interests !== undefined) payload.interests = updates.interests.slice(0, 12);
    if (updates.isPrivate !== undefined) payload.is_private = updates.isPrivate;
    if (updates.onboardingCompleted !== undefined) payload.onboarding_completed = updates.onboardingCompleted;

    if (updates.username !== undefined && profile && updates.username !== profile.username) {
      const cleanNext = sanitizeUsername(updates.username);
      if (cleanNext.length < 3) {
        throw new Error('Username must be at least 3 characters.');
      }
      payload.username = cleanNext;
    }

    const { data, error } = await supabase
      .from('profiles')
      .update(payload)
      .eq('id', uid)
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505' || error.message.toLowerCase().includes('username')) {
        throw new Error('That username is already taken. Try another one.');
      }
      throw new Error(formatSupabaseError(error, 'Unable to update profile.'));
    }

    if (data) {
      const mapped = mapProfile(data);
      setProfile(mapped);

      const replacedUrls: string[] = [];
      if (prevAvatarUrl && mapped.avatarUrl !== prevAvatarUrl) {
        replacedUrls.push(prevAvatarUrl);
      }
      if (prevCoverUrl && mapped.coverUrl !== prevCoverUrl) {
        replacedUrls.push(prevCoverUrl);
      }
      if (replacedUrls.length > 0) {
        void cleanupMediaPathsAfterDbChange(replacedUrls);
      }

      if (
        updates.avatarUrl !== undefined ||
        updates.displayName !== undefined ||
        updates.username !== undefined
      ) {
        void propagateOwnProfileIdentity(mapped).catch(() => {
          // Server-side trigger handles authoritative sync when installed
        });
      }
    }
  };

  const completeOnboarding = async (updates: Partial<UserProfile>) => {
    await updateOwnProfile({ ...updates, onboardingCompleted: true });
  };

  const updatePrivateSettings = async (updates: Partial<UserPrivateSettings>) => {
    if (!authUser) throw new Error('Not signed in');
    const uid = authUser.id;
    const payload: Record<string, unknown> = {
      user_id: uid,
      email: authUser.email || privateSettings?.email || '',
      updated_at: new Date().toISOString(),
    };
    if (updates.theme !== undefined) {
      payload.theme = updates.theme;
      lastSyncedRemoteThemeRef.current = updates.theme;
    }
    if (updates.emailNotifications !== undefined) {
      payload.email_notifications = updates.emailNotifications;
    }
    if (updates.dmPrivacy !== undefined) {
      payload.dm_privacy = updates.dmPrivacy;
    }
    if (updates.blockedUserIds !== undefined) {
      payload.blocked_user_ids = updates.blockedUserIds;
    }

    const { data, error } = await supabase
      .from('user_private_settings')
      .upsert(payload, { onConflict: 'user_id' })
      .select('*')
      .single();
    if (error) {
      throw new Error(formatSupabaseError(error, 'Unable to update settings.'));
    }
    if (data) {
      setPrivateSettings(mapPrivateSettings(data));
    }
  };

  const changePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(formatSupabaseError(error, 'Unable to update password.'));
    }
    setIsPasswordRecovery(false);
  };

  const deleteAccount = async () => {
    if (!authUser) throw new Error('Not signed in');
    const {
      data: { session },
    } = await supabase.auth.getSession();

    let deletedViaEdge = false;
    if (session?.access_token) {
      const { error: fnErr } = await supabase.functions.invoke('storage-cleanup', {
        body: { action: 'delete_account_and_media' },
        headers: { Authorization: `Bearer ${session.access_token}` },
      });

      if (!fnErr) {
        deletedViaEdge = true;
      } else {
        const errObj = fnErr as { name?: string; message?: string; context?: Response };
        const isUnreachableOrMissing =
          errObj.name === 'FunctionsFetchError' ||
          errObj.context?.status === 404 ||
          (errObj.message || '').toLowerCase().includes('failed to send a request');

        if (!isUnreachableOrMissing && errObj.name === 'FunctionsHttpError' && errObj.context) {
          let serverMsg = '';
          try {
            const parsed = (await errObj.context.json()) as { error?: string };
            serverMsg = parsed?.error || '';
          } catch {
            serverMsg = '';
          }
          if (serverMsg) {
            throw new Error(serverMsg);
          }
        }
      }
    }

    if (!deletedViaEdge) {
      const { error: prepErr } = await supabase.rpc('prepare_and_delete_own_account');
      if (prepErr) {
        const msg = formatSupabaseError(prepErr, 'Unable to delete account.');
        if (msg.toLowerCase().includes('prepare_and_delete_own_account') || msg.toLowerCase().includes('pgrst202')) {
          const { error } = await supabase.rpc('delete_own_account');
          if (error) {
            throw new Error(formatSupabaseError(error, 'Unable to delete account.'));
          }
        } else {
          throw new Error(msg);
        }
      }
    }

    await supabase.auth.signOut().catch(() => {});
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

  const needsOnboarding = Boolean(authReady && authUser && profile && !profile.onboardingCompleted);

  return (
    <AuthContext.Provider
      value={{
        authUser,
        profile,
        privateSettings,
        authReady,
        needsOnboarding,
        pendingConfirmationEmail,
        isPasswordRecovery,
        bookmarkedPostIds,
        followingIds,
        pendingFollowIds,
        signUpWithEmail,
        signInWithEmail,
        sendResetEmail,
        resendVerificationEmail,
        clearPendingConfirmation,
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
