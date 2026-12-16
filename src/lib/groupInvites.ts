import { formatSupabaseError, supabase } from './supabase';
import type {
  GroupInviteAcceptResult,
  GroupInvitePreview,
  GroupInviteRecord,
  GroupInviteTargetType,
} from '../types/campusly';

export const PENDING_INVITE_STORAGE_KEY = 'campusly_pending_invite_token';

function isValidTokenShape(token: string): boolean {
  const trimmed = token.trim();
  return trimmed.length >= 12 && trimmed.length <= 128 && /^[A-Za-z0-9_-]+$/.test(trimmed);
}

/**
 * Reads `?invite=<token>` from the current URL (if present), persists it in
 * localStorage so it survives signup/login/email-confirmation/page-refresh,
 * and cleans the `invite` parameter from the address bar.
 */
export function captureInviteTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const raw = url.searchParams.get('invite');
    if (raw && isValidTokenShape(raw)) {
      const clean = raw.trim();
      window.localStorage.setItem(PENDING_INVITE_STORAGE_KEY, clean);
      url.searchParams.delete('invite');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState({}, '', nextUrl || '/');
      return clean;
    }
  } catch {
    // Ignore storage or URL errors in restricted browser modes
  }
  return getPendingInviteToken();
}

export function getPendingInviteToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    if (stored && isValidTokenShape(stored)) {
      return stored.trim();
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function setPendingInviteToken(token: string): void {
  if (typeof window === 'undefined') return;
  if (!isValidTokenShape(token)) return;
  try {
    window.localStorage.setItem(PENDING_INVITE_STORAGE_KEY, token.trim());
  } catch {
    // Ignore storage access errors
  }
}

export function clearPendingInviteToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function buildGroupInviteUrl(token: string): string {
  if (typeof window === 'undefined') {
    return `/?invite=${encodeURIComponent(token)}`;
  }
  const url = new URL(window.location.origin);
  url.searchParams.set('invite', token);
  return url.toString();
}

function formatInviteRpcError(error: unknown, fallback: string): Error {
  const msg = formatSupabaseError(error, fallback);
  if (
    msg.toLowerCase().includes('could not find the function') ||
    msg.toLowerCase().includes('group_invites') ||
    msg.toLowerCase().includes('does not exist')
  ) {
    return new Error(
      'Group invite links require applying the latest Supabase migration (20261216_invites_and_mentions.sql) in the SQL Editor.',
    );
  }
  return new Error(msg);
}

export async function createOrGetGroupInvite(params: {
  targetType: GroupInviteTargetType;
  targetId: string;
  forceNew?: boolean;
  expiresInDays?: number | null;
}): Promise<GroupInviteRecord> {
  const { data, error } = await supabase.rpc('create_or_get_group_invite', {
    p_target_type: params.targetType,
    p_target_id: params.targetId,
    p_force_new: Boolean(params.forceNew),
    p_expires_in_days: params.expiresInDays === undefined ? 14 : params.expiresInDays,
  });

  if (error || !data) {
    throw formatInviteRpcError(error, 'Unable to create an invite link right now.');
  }

  const row = data as Record<string, unknown>;
  return {
    id: String(row.id || ''),
    token: String(row.token || ''),
    targetType: (row.targetType === 'group_chat' ? 'group_chat' : 'community') as GroupInviteTargetType,
    targetId: String(row.targetId || params.targetId),
    createdBy: String(row.createdBy || ''),
    expiresAt: (row.expiresAt as string | null) ?? null,
    usesCount: Number(row.usesCount || 0),
    createdAt: (row.createdAt as string | null) ?? null,
  };
}

export async function revokeGroupInvite(inviteId: string): Promise<void> {
  const { error } = await supabase.rpc('revoke_group_invite', {
    p_invite_id: inviteId,
  });
  if (error) {
    throw formatInviteRpcError(error, 'Unable to revoke this invite link.');
  }
}

export async function fetchGroupInvitePreview(token: string): Promise<GroupInvitePreview> {
  if (!isValidTokenShape(token)) {
    return { valid: false, reason: 'This invite link looks invalid.' };
  }

  const { data, error } = await supabase.rpc('get_group_invite_preview', {
    p_token: token.trim(),
  });

  if (error || !data) {
    throw formatInviteRpcError(error, 'Unable to inspect this invite link.');
  }

  const row = data as Record<string, unknown>;
  return {
    valid: Boolean(row.valid),
    reason: typeof row.reason === 'string' ? row.reason : undefined,
    targetType:
      row.targetType === 'group_chat'
        ? 'group_chat'
        : row.targetType === 'community'
          ? 'community'
          : undefined,
    targetId: typeof row.targetId === 'string' ? row.targetId : null,
    name: typeof row.name === 'string' ? row.name : undefined,
    description: typeof row.description === 'string' ? row.description : undefined,
    category: typeof row.category === 'string' ? row.category : undefined,
    college: typeof row.college === 'string' ? row.college : undefined,
    coverUrl: typeof row.coverUrl === 'string' ? row.coverUrl : undefined,
    memberCount: typeof row.memberCount === 'number' ? row.memberCount : Number(row.memberCount || 0),
    isPrivate: Boolean(row.isPrivate),
    inviterName: typeof row.inviterName === 'string' ? row.inviterName : undefined,
    inviterAvatarUrl: typeof row.inviterAvatarUrl === 'string' ? row.inviterAvatarUrl : undefined,
    alreadyMember: Boolean(row.alreadyMember),
    expiresAt: (row.expiresAt as string | null) ?? null,
  };
}

export async function acceptGroupInvite(token: string): Promise<GroupInviteAcceptResult> {
  const { data, error } = await supabase.rpc('accept_group_invite', {
    p_token: token.trim(),
  });

  if (error || !data) {
    throw formatInviteRpcError(error, 'Unable to join this group right now.');
  }

  const row = data as Record<string, unknown>;
  return {
    joined: Boolean(row.joined),
    alreadyMember: Boolean(row.alreadyMember),
    targetType: (row.targetType === 'group_chat' ? 'group_chat' : 'community') as GroupInviteTargetType,
    targetId: String(row.targetId || ''),
    name: String(row.name || 'Group'),
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(el);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export async function shareGroupInviteLink(params: {
  url: string;
  groupName: string;
  targetType: GroupInviteTargetType;
}): Promise<'shared' | 'copied' | 'cancelled'> {
  const label = params.targetType === 'community' ? 'community' : 'group chat';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `Join ${params.groupName} on Campusly`,
        text: `You're invited to join the ${params.groupName} ${label} on Campusly.`,
        url: params.url,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall back to clipboard copy on non-abort failure
    }
  }
  await copyTextToClipboard(params.url);
  return 'copied';
}
