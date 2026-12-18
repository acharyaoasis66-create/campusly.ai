import { supabase } from './supabase';
import type { MentionRef } from '../types/campusly';

export interface ActiveMentionRange {
  query: string;
  startIndex: number;
  endIndex: number;
}

export interface MentionCandidate {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  college?: string;
}

export const FOLLOWERS_MENTION_HANDLE = 'followers';
export const FOLLOWERS_MENTION_REF: MentionRef = {
  userId: 'followers',
  username: 'followers',
  displayName: 'Followers',
};

const USERNAME_RE = /^[a-zA-Z0-9_.]{1,30}$/;
const MENTION_TOKEN_RE = /(?:^|[\s([{"'])@([a-zA-Z0-9_.]{2,30})(?=$|[\s.,!?;:)\]}"'])/g;

const usernameLookupCache = new Map<string, MentionRef | null>();

/**
 * Inspects text up to `cursorPos` and returns the active `@query` mention trigger
 * if the user is currently typing a mention.
 */
export function extractActiveMentionQuery(
  text: string,
  cursorPos: number,
): ActiveMentionRange | null {
  if (cursorPos < 0 || cursorPos > text.length) return null;
  const before = text.slice(0, cursorPos);
  const atIndex = before.lastIndexOf('@');
  if (atIndex === -1) return null;

  // Trigger only at start of string or after whitespace / opening punctuation
  if (atIndex > 0) {
    const prevChar = before[atIndex - 1];
    if (!/[\s([{"']/.test(prevChar)) return null;
  }

  const query = before.slice(atIndex + 1);
  if (query.length > 30) return null;
  if (query.length > 0 && !USERNAME_RE.test(query)) return null;

  return {
    query,
    startIndex: atIndex,
    endIndex: cursorPos,
  };
}

/**
 * Replaces the active `@query` range with `@username ` and updates tracked mentions.
 */
export function insertMentionIntoText(
  text: string,
  range: ActiveMentionRange,
  candidate: MentionCandidate,
  existingMentions: MentionRef[],
): {
  nextText: string;
  nextCursorPos: number;
  nextMentions: MentionRef[];
} {
  const before = text.slice(0, range.startIndex);
  const after = text.slice(range.endIndex);
  const cleanHandle = candidate.username.replace(/^@+/, '');
  const insertion = `@${cleanHandle} `;
  const nextText = `${before}${insertion}${after}`;
  const nextCursorPos = before.length + insertion.length;

  const ref: MentionRef = {
    userId: candidate.uid,
    username: cleanHandle,
    displayName: candidate.displayName || cleanHandle,
  };

  usernameLookupCache.set(cleanHandle.toLowerCase(), ref);

  const merged = [...existingMentions.filter((m) => m.userId !== ref.userId), ref];
  return {
    nextText,
    nextCursorPos,
    nextMentions: syncMentionsWithText(nextText, merged),
  };
}

/**
 * Extracts all unique lowercase usernames mentioned via `@username` in `text`.
 */
export function extractMentionUsernames(text: string): string[] {
  const found = new Set<string>();
  MENTION_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MENTION_TOKEN_RE.exec(text)) !== null) {
    const handle = (match[1] || '').replace(/\.+$/, '').toLowerCase();
    if (handle.length >= 2) {
      found.add(handle);
    }
  }
  return Array.from(found);
}

/**
 * Filters candidate mentions so only mentions still present in `text` remain,
 * deduplicated by `userId`.
 */
export function syncMentionsWithText(text: string, candidates: MentionRef[]): MentionRef[] {
  if (!candidates.length) return [];
  const presentHandles = new Set(extractMentionUsernames(text));
  const seen = new Set<string>();
  const kept: MentionRef[] = [];
  for (const m of candidates) {
    const handle = m.username.toLowerCase();
    if (presentHandles.has(handle) && !seen.has(m.userId)) {
      seen.add(m.userId);
      kept.push(m);
    }
  }
  return kept;
}

/**
 * Resolves all `@username` references in `text` (both selected from autocomplete
 * and manually typed) against Supabase `profiles`, returning verified MentionRefs.
 */
export async function resolveMentionsFromText(
  text: string,
  selectedMentions: MentionRef[] = [],
  excludeUserId?: string,
): Promise<MentionRef[]> {
  const handles = extractMentionUsernames(text);
  if (handles.length === 0) return [];

  const byHandle = new Map<string, MentionRef>();
  for (const m of syncMentionsWithText(text, selectedMentions)) {
    byHandle.set(m.username.toLowerCase(), m);
  }

  if (handles.includes(FOLLOWERS_MENTION_HANDLE)) {
    byHandle.set(FOLLOWERS_MENTION_HANDLE, FOLLOWERS_MENTION_REF);
  }

  const missingHandles: string[] = [];
  for (const h of handles) {
    if (byHandle.has(h)) continue;
    if (h === FOLLOWERS_MENTION_HANDLE) continue;
    if (usernameLookupCache.has(h)) {
      const cached = usernameLookupCache.get(h);
      if (cached) byHandle.set(h, cached);
    } else {
      missingHandles.push(h);
    }
  }

  if (missingHandles.length > 0) {
    try {
      const { data } = await supabase
        .from('profiles')
        .select('id, username, display_name')
        .in('username', missingHandles.slice(0, 20));

      const foundSet = new Set<string>();
      for (const row of data || []) {
        const handle = String(row.username || '').toLowerCase();
        if (!handle) continue;
        foundSet.add(handle);
        const ref: MentionRef = {
          userId: String(row.id),
          username: String(row.username),
          displayName: String(row.display_name || row.username),
        };
        usernameLookupCache.set(handle, ref);
        byHandle.set(handle, ref);
      }

      for (const h of missingHandles) {
        if (!foundSet.has(h)) {
          usernameLookupCache.set(h, null);
        }
      }
    } catch {
      // Keep already-resolved mentions if lookup fails
    }
  }

  const deduped: MentionRef[] = [];
  const seenIds = new Set<string>();
  for (const h of handles) {
    const ref = byHandle.get(h);
    if (!ref) continue;
    if (ref.userId === FOLLOWERS_MENTION_REF.userId) {
      if (!seenIds.has(ref.userId)) {
        seenIds.add(ref.userId);
        deduped.push(ref);
      }
      continue;
    }
    if (excludeUserId && ref.userId === excludeUserId) continue;
    if (seenIds.has(ref.userId)) continue;
    seenIds.add(ref.userId);
    deduped.push(ref);
  }
  return deduped;
}

/**
 * Looks up a single `@username` by handle (used when clicking a legacy/manually-typed
 * mention that wasn't stored in structured metadata).
 */
export async function lookupMentionProfileByUsername(username: string): Promise<MentionRef | null> {
  const clean = username.trim().toLowerCase();
  if (!clean) return null;
  if (usernameLookupCache.has(clean)) {
    return usernameLookupCache.get(clean) ?? null;
  }
  try {
    const { data } = await supabase
      .from('profiles')
      .select('id, username, display_name')
      .ilike('username', clean)
      .maybeSingle();
    if (!data) {
      usernameLookupCache.set(clean, null);
      return null;
    }
    const ref: MentionRef = {
      userId: String(data.id),
      username: String(data.username),
      displayName: String(data.display_name || data.username),
    };
    usernameLookupCache.set(clean, ref);
    return ref;
  } catch {
    return null;
  }
}

/**
 * Searches Campusly profiles for `@mention` autocomplete.
 * Prioritizes `priorityUsers` (e.g. current group chat participants) at the top.
 */
export async function searchMentionableUsers(params: {
  query: string;
  currentUid?: string;
  blockedIds?: string[];
  priorityUsers?: MentionCandidate[];
  limit?: number;
}): Promise<MentionCandidate[]> {
  const { query, currentUid, blockedIds = [], priorityUsers = [], limit = 6 } = params;
  const blocked = new Set(blockedIds);
  const q = query.trim().toLowerCase();

  const matchesPriority = priorityUsers.filter((u) => {
    if (u.uid === currentUid || blocked.has(u.uid)) return false;
    if (!q) return true;
    return (
      u.username.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q)
    );
  });

  const result: MentionCandidate[] = [];
  const seen = new Set<string>();

  // Suggest @followers if query matches or is empty
  if (!q || FOLLOWERS_MENTION_HANDLE.startsWith(q)) {
    result.push({
      uid: 'followers',
      username: 'followers',
      displayName: 'All Followers',
      avatarUrl: '',
      college: 'Notify everyone following you',
    });
    seen.add('followers');
  }

  for (const u of matchesPriority) {
    if (seen.has(u.uid)) continue;
    seen.add(u.uid);
    result.push(u);
    if (result.length >= limit) return result;
  }

  try {
    let dbQuery = supabase
      .from('profiles')
      .select('id, username, display_name, avatar_url, college')
      .limit(limit + 6);

    if (q) {
      const safeQ = q.replace(/[,%()]/g, '');
      if (safeQ) {
        dbQuery = dbQuery.or(`username.ilike.%${safeQ}%,display_name.ilike.%${safeQ}%`);
      }
    } else {
      dbQuery = dbQuery.order('updated_at', { ascending: false });
    }

    const { data } = await dbQuery;
    for (const row of data || []) {
      const uid = String(row.id);
      if (uid === currentUid || blocked.has(uid) || seen.has(uid)) continue;
      seen.add(uid);
      result.push({
        uid,
        username: String(row.username || 'student'),
        displayName: String(row.display_name || row.username || 'Student'),
        avatarUrl: String(row.avatar_url || ''),
        college: String(row.college || ''),
      });
      if (result.length >= limit) break;
    }
  } catch {
    // Return priority matches even if network search fails
  }

  return result;
}
