import { formatSupabaseError, supabase } from '../lib/supabase';
import {
  cleanupMediaPathsAfterDbChange,
  createNotification,
  createPost,
  fetchLiveProfileSnapshots,
} from './campuslyService';
import type {
  FriendQuestActivity,
  Quest,
  QuestBadge,
  QuestCategory,
  QuestDifficulty,
  QuestLeaderboardEntry,
  QuestParticipant,
  QuestParticipantStatus,
  QuestStage,
  QuestSubmission,
  QuestSubmissionMode,
  QuestTeam,
  QuestTeamMember,
  QuestType,
  QuestXpEntry,
  UserProfile,
  UserQuestStats,
} from '../types/campusly';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapQuest(row: any): Quest {
  return {
    id: row.id,
    slug: row.slug || row.id,
    title: row.title || 'Untitled Quest',
    tagline: row.tagline || '',
    description: row.description || '',
    category: (row.category || 'brain_rush') as QuestCategory,
    questType: (row.quest_type || 'solo') as QuestType,
    difficulty: (row.difficulty || 'medium') as QuestDifficulty,
    estimatedMinutes: Number(row.estimated_minutes || 20),
    timeLimitMinutes: row.time_limit_minutes != null ? Number(row.time_limit_minutes) : null,
    xpReward: Number(row.xp_reward || 100),
    instructions: Array.isArray(row.instructions)
      ? row.instructions.map((item: unknown) => String(item))
      : [],
    stages: Array.isArray(row.stages) ? (row.stages as QuestStage[]) : [],
    submissionMode: (row.submission_mode || 'review') as QuestSubmissionMode,
    submissionTypes: Array.isArray(row.submission_types) ? row.submission_types : ['text'],
    minTeamSize: Number(row.min_team_size || 1),
    maxTeamSize: Number(row.max_team_size || 1),
    deadline: row.deadline ?? null,
    isFeatured: Boolean(row.is_featured),
    isPublished: row.is_published !== false,
    badgeCode: row.badge_code || '',
    badgeLabel: row.badge_label || '',
    creatorId: row.creator_id ?? null,
    participantsCount: Number(row.participants_count || 0),
    completionsCount: Number(row.completions_count || 0),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapParticipant(row: any): QuestParticipant {
  return {
    questId: row.quest_id,
    userId: row.user_id,
    status: (row.status || 'joined') as QuestParticipantStatus,
    teamId: row.team_id ?? null,
    completedStageIds: Array.isArray(row.completed_stage_ids) ? row.completed_stage_ids : [],
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapSubmission(row: any): QuestSubmission {
  return {
    id: row.id,
    questId: row.quest_id,
    userId: row.user_id,
    teamId: row.team_id ?? null,
    authorDisplayName: row.author_display_name || 'Student',
    authorUsername: row.author_username || '',
    authorAvatarUrl: row.author_avatar_url || '',
    summary: row.summary || '',
    artifactUrl: row.artifact_url || '',
    mediaUrl: row.media_url || '',
    fileUrl: row.file_url || '',
    fileName: row.file_name || '',
    status: row.status || 'pending',
    reviewerId: row.reviewer_id ?? null,
    reviewFeedback: row.review_feedback || '',
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapStats(row: any, fallbackUserId: string): UserQuestStats {
  return {
    userId: row?.user_id || fallbackUserId,
    totalXp: Number(row?.total_xp || 0),
    completedCount: Number(row?.completed_count || 0),
    level: Math.max(1, Number(row?.level || 1)),
    badges: Array.isArray(row?.badges) ? (row.badges as QuestBadge[]) : [],
    showOnLeaderboard: row?.show_on_leaderboard !== false,
    updatedAt: row?.updated_at ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapXpEntry(row: any): QuestXpEntry {
  return {
    id: row.id,
    userId: row.user_id,
    questId: row.quest_id,
    xpAmount: Number(row.xp_amount || 0),
    reason: row.reason || 'quest_completed',
    badgeCode: row.badge_code || '',
    badgeLabel: row.badge_label || '',
    awardedAt: row.awarded_at ?? null,
  };
}

export function isQuestsMigrationMissingError(err: unknown): boolean {
  const msg = formatSupabaseError(err).toLowerCase();
  return (
    msg.includes('could not find the table') ||
    msg.includes('relation "public.quests" does not exist') ||
    msg.includes('does not exist') ||
    msg.includes('42p01') ||
    msg.includes('pgrst205')
  );
}

/**
 * Balanced progressive level thresholds matching SQL formula:
 * L1: 0 XP, L2: 200 XP, L3: 600 XP, L4: 1200 XP, L5: 2000 XP...
 */
export function getXpProgressForLevel(totalXp: number): {
  level: number;
  currentLevelFloor: number;
  nextLevelTarget: number;
  xpIntoLevel: number;
  xpNeededForNext: number;
  percent: number;
} {
  const safeXp = Math.max(0, totalXp);
  const level = Math.max(1, Math.floor((Math.sqrt(1 + (8 * safeXp) / 200) - 1) / 2) + 1);
  const currentLevelFloor = 100 * (level - 1) * level;
  const nextLevelTarget = 100 * level * (level + 1);
  const span = Math.max(200, nextLevelTarget - currentLevelFloor);
  const xpIntoLevel = Math.max(0, safeXp - currentLevelFloor);
  return {
    level,
    currentLevelFloor,
    nextLevelTarget,
    xpIntoLevel,
    xpNeededForNext: Math.max(0, nextLevelTarget - safeXp),
    percent: Math.min(100, Math.round((xpIntoLevel / span) * 100)),
  };
}

export async function fetchQuests(includeUnpublished = false): Promise<Quest[]> {
  let query = supabase
    .from('quests')
    .select('*')
    .order('is_featured', { ascending: false })
    .order('created_at', { ascending: false });

  if (!includeUnpublished) {
    query = query.eq('is_published', true);
  }

  const { data, error } = await query;
  if (error) throw new Error(formatSupabaseError(error));
  return (data || []).map(mapQuest);
}

export async function fetchUserQuestParticipations(
  userId: string,
): Promise<Record<string, QuestParticipant>> {
  const { data, error } = await supabase
    .from('quest_participants')
    .select('*')
    .eq('user_id', userId);
  if (error) throw new Error(formatSupabaseError(error));
  const map: Record<string, QuestParticipant> = {};
  for (const row of data || []) {
    const mapped = mapParticipant(row);
    map[mapped.questId] = mapped;
  }
  return map;
}

export async function fetchUserQuestSubmissions(
  userId: string,
): Promise<Record<string, QuestSubmission>> {
  const { data, error } = await supabase
    .from('quest_submissions')
    .select('*')
    .eq('user_id', userId);
  if (error) throw new Error(formatSupabaseError(error));
  const map: Record<string, QuestSubmission> = {};
  for (const row of data || []) {
    const mapped = mapSubmission(row);
    map[mapped.questId] = mapped;
  }
  return map;
}

export async function fetchUserQuestStats(userId: string): Promise<UserQuestStats> {
  const { data, error } = await supabase
    .from('user_quest_stats')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    if (isQuestsMigrationMissingError(error)) {
      return mapStats(null, userId);
    }
    throw new Error(formatSupabaseError(error));
  }
  return mapStats(data, userId);
}

export async function fetchUserXpHistory(userId: string): Promise<QuestXpEntry[]> {
  const { data, error } = await supabase
    .from('quest_xp_ledger')
    .select('*')
    .eq('user_id', userId)
    .order('awarded_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(formatSupabaseError(error));
  return (data || []).map(mapXpEntry);
}

export async function saveOrJoinQuest(
  questId: string,
  userId: string,
  status: 'saved' | 'joined' | 'in_progress',
): Promise<QuestParticipant> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    quest_id: questId,
    user_id: userId,
    status,
    updated_at: nowIso,
  };
  if (status === 'joined' || status === 'in_progress') {
    payload.started_at = nowIso;
  }

  const { data, error } = await supabase
    .from('quest_participants')
    .upsert(payload, { onConflict: 'quest_id,user_id' })
    .select('*')
    .single();

  if (error) throw new Error(formatSupabaseError(error));
  return mapParticipant(data);
}

export async function removeSavedQuest(questId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('quest_participants')
    .delete()
    .eq('quest_id', questId)
    .eq('user_id', userId)
    .eq('status', 'saved');
  if (error) throw new Error(formatSupabaseError(error));
}

export async function verifyQuestStageAnswer(
  questId: string,
  stageId: string,
  answer: string,
): Promise<{
  correct: boolean;
  message?: string;
  completedStageIds?: string[];
  questCompleted?: boolean;
  xpAwarded?: number;
}> {
  const { data, error } = await supabase.rpc('verify_quest_stage_answer', {
    p_quest_id: questId,
    p_stage_id: stageId,
    p_answer: answer,
  });
  if (error) throw new Error(formatSupabaseError(error));
  return (data || { correct: false }) as {
    correct: boolean;
    message?: string;
    completedStageIds?: string[];
    questCompleted?: boolean;
    xpAwarded?: number;
  };
}

export async function submitQuestWork(params: {
  questId: string;
  summary: string;
  artifactUrl?: string;
  mediaUrl?: string;
  fileUrl?: string;
  fileName?: string;
}): Promise<{ submissionId: string; status: string }> {
  const { data: prevSub } = await supabase
    .from('quest_submissions')
    .select('media_url, file_url')
    .eq('quest_id', params.questId)
    .maybeSingle();

  const { data, error } = await supabase.rpc('submit_quest_work', {
    p_quest_id: params.questId,
    p_summary: params.summary,
    p_artifact_url: params.artifactUrl || '',
    p_media_url: params.mediaUrl || '',
    p_file_url: params.fileUrl || '',
    p_file_name: params.fileName || '',
  });
  if (error) throw new Error(formatSupabaseError(error));

  const replacedUrls: string[] = [];
  if (prevSub?.media_url && prevSub.media_url !== (params.mediaUrl || '')) {
    replacedUrls.push(String(prevSub.media_url));
  }
  if (prevSub?.file_url && prevSub.file_url !== (params.fileUrl || '')) {
    replacedUrls.push(String(prevSub.file_url));
  }
  if (replacedUrls.length > 0) {
    void cleanupMediaPathsAfterDbChange(replacedUrls);
  }

  return data as { submissionId: string; status: string };
}

export async function setQuestLeaderboardOptIn(optIn: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_quest_leaderboard_opt_in', {
    p_opt_in: optIn,
  });
  if (error) throw new Error(formatSupabaseError(error));
}

// ============================================================================
// Teams & Classmate Invitations
// ============================================================================

export async function fetchQuestTeams(questId: string): Promise<QuestTeam[]> {
  const [{ data: teams, error: teamsErr }, { data: members, error: membersErr }] =
    await Promise.all([
      supabase
        .from('quest_teams')
        .select('*')
        .eq('quest_id', questId)
        .order('created_at', { ascending: false }),
      supabase
        .from('quest_team_members')
        .select('*')
        .eq('quest_id', questId)
        .order('joined_at', { ascending: true }),
    ]);

  if (teamsErr) throw new Error(formatSupabaseError(teamsErr));
  if (membersErr) throw new Error(formatSupabaseError(membersErr));

  const liveProfiles = await fetchLiveProfileSnapshots((members || []).map((m) => String(m.user_id)));

  const membersByTeam = new Map<string, QuestTeamMember[]>();
  for (const row of members || []) {
    const live = liveProfiles.get(String(row.user_id));
    const list = membersByTeam.get(row.team_id) || [];
    list.push({
      teamId: row.team_id,
      questId: row.quest_id,
      userId: row.user_id,
      displayName: live?.displayName || row.display_name || 'Student',
      username: live?.username || row.username || '',
      avatarUrl: live ? live.avatarUrl : row.avatar_url || '',
      role: row.role === 'leader' ? 'leader' : 'member',
      joinedAt: row.joined_at ?? null,
    });
    membersByTeam.set(row.team_id, list);
  }

  return (teams || []).map((row) => ({
    id: row.id,
    questId: row.quest_id,
    name: row.name,
    leaderId: row.leader_id,
    inviteCode: row.invite_code,
    createdAt: row.created_at ?? null,
    members: membersByTeam.get(row.id) || [],
  }));
}

export async function createQuestTeam(
  questId: string,
  name: string,
): Promise<{ teamId: string; inviteCode: string }> {
  const { data, error } = await supabase.rpc('create_quest_team', {
    p_quest_id: questId,
    p_name: name.trim(),
  });
  if (error) throw new Error(formatSupabaseError(error));
  return data as { teamId: string; inviteCode: string };
}

export async function joinQuestTeam(
  inviteCode: string,
): Promise<{ teamId: string; questId: string; teamName: string }> {
  const { data, error } = await supabase.rpc('join_quest_team', {
    p_invite_code: inviteCode.trim().toUpperCase(),
  });
  if (error) throw new Error(formatSupabaseError(error));
  return data as { teamId: string; questId: string; teamName: string };
}

export async function leaveQuestTeam(questId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('quest_team_members')
    .delete()
    .eq('quest_id', questId)
    .eq('user_id', userId);
  if (error) throw new Error(formatSupabaseError(error));

  await supabase
    .from('quest_participants')
    .update({ team_id: null, updated_at: new Date().toISOString() })
    .eq('quest_id', questId)
    .eq('user_id', userId);
}

export async function inviteClassmateToQuest(params: {
  actor: UserProfile;
  recipientId: string;
  quest: Quest;
  inviteCode?: string;
}): Promise<void> {
  const body = params.inviteCode
    ? `${params.actor.displayName} invited you to team up on "${params.quest.title}" · Team code: ${params.inviteCode}`
    : `${params.actor.displayName} challenged you to try "${params.quest.title}" (+${params.quest.xpReward} XP).`;

  await createNotification({
    recipientId: params.recipientId,
    actor: params.actor,
    type: 'quest_invite',
    title: `Quest invite: ${params.quest.title}`,
    body,
    targetType: 'quest',
    targetId: params.quest.id,
  });
}

// ============================================================================
// Leaderboards & Friends' Progress (100% Real Data, Opt-In Respected)
// ============================================================================

export async function fetchQuestLeaderboard(
  window: 'weekly' | 'all_time',
): Promise<QuestLeaderboardEntry[]> {
  if (window === 'all_time') {
    const { data: statsRows, error } = await supabase
      .from('user_quest_stats')
      .select('*')
      .eq('show_on_leaderboard', true)
      .gt('total_xp', 0)
      .order('total_xp', { ascending: false })
      .limit(30);

    if (error) throw new Error(formatSupabaseError(error));
    if (!statsRows || statsRows.length === 0) return [];

    const userIds = statsRows.map((r) => r.user_id);
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name, username, avatar_url, college')
      .in('id', userIds);

    const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

    return statsRows
      .map((row) => {
        const p = profileMap.get(row.user_id);
        if (!p) return null;
        return {
          userId: row.user_id,
          displayName: p.display_name || 'Student',
          username: p.username || '',
          avatarUrl: p.avatar_url || '',
          college: p.college || '',
          xp: Number(row.total_xp || 0),
          completedCount: Number(row.completed_count || 0),
          level: Math.max(1, Number(row.level || 1)),
          badgesCount: Array.isArray(row.badges) ? row.badges.length : 0,
        };
      })
      .filter((item): item is QuestLeaderboardEntry => Boolean(item));
  }

  // Weekly window: aggregate quest_xp_ledger over the last 7 days, respecting opt-in
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: ledgerRows, error } = await supabase
    .from('quest_xp_ledger')
    .select('user_id, xp_amount')
    .gte('awarded_at', weekAgo);

  if (error) throw new Error(formatSupabaseError(error));
  if (!ledgerRows || ledgerRows.length === 0) return [];

  const totals = new Map<string, { xp: number; count: number }>();
  for (const row of ledgerRows) {
    const prev = totals.get(row.user_id) || { xp: 0, count: 0 };
    totals.set(row.user_id, {
      xp: prev.xp + Number(row.xp_amount || 0),
      count: prev.count + 1,
    });
  }

  const userIds = Array.from(totals.keys());
  const [{ data: optedStats }, { data: profiles }] = await Promise.all([
    supabase
      .from('user_quest_stats')
      .select('user_id, level, badges, show_on_leaderboard')
      .in('user_id', userIds)
      .eq('show_on_leaderboard', true),
    supabase
      .from('profiles')
      .select('id, display_name, username, avatar_url, college')
      .in('id', userIds),
  ]);

  const optedMap = new Map((optedStats || []).map((s) => [s.user_id, s]));
  const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

  return userIds
    .map((uid) => {
      const stat = optedMap.get(uid);
      const p = profileMap.get(uid);
      const weekly = totals.get(uid);
      if (!stat || !p || !weekly || weekly.xp <= 0) return null;
      return {
        userId: uid,
        displayName: p.display_name || 'Student',
        username: p.username || '',
        avatarUrl: p.avatar_url || '',
        college: p.college || '',
        xp: weekly.xp,
        completedCount: weekly.count,
        level: Math.max(1, Number(stat.level || 1)),
        badgesCount: Array.isArray(stat.badges) ? stat.badges.length : 0,
      };
    })
    .filter((item): item is QuestLeaderboardEntry => Boolean(item))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 30);
}

export async function fetchFriendsQuestActivity(
  followingIds: string[],
  questsById: Map<string, Quest>,
): Promise<FriendQuestActivity[]> {
  if (followingIds.length === 0) return [];

  const { data: rows, error } = await supabase
    .from('quest_participants')
    .select('quest_id, user_id, status, updated_at')
    .in('user_id', followingIds.slice(0, 50))
    .in('status', ['joined', 'in_progress', 'submitted', 'completed'])
    .order('updated_at', { ascending: false })
    .limit(18);

  if (error || !rows || rows.length === 0) return [];

  const userIds = Array.from(new Set(rows.map((r) => r.user_id)));
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, display_name, username, avatar_url')
    .in('id', userIds);

  const profileMap = new Map((profiles || []).map((p) => [p.id, p]));

  return rows
    .map((r) => {
      const p = profileMap.get(r.user_id);
      const q = questsById.get(r.quest_id);
      if (!p || !q) return null;
      return {
        userId: r.user_id,
        displayName: p.display_name || 'Student',
        username: p.username || '',
        avatarUrl: p.avatar_url || '',
        questId: r.quest_id,
        questTitle: q.title,
        status: r.status as QuestParticipantStatus,
        updatedAt: r.updated_at ?? null,
      };
    })
    .filter((item): item is FriendQuestActivity => Boolean(item));
}

// ============================================================================
// Share Completed Quest to Campus Feed
// ============================================================================

export async function shareQuestCompletionToFeed(params: {
  author: UserProfile;
  quest: Quest;
  note?: string;
  artifactUrl?: string;
}): Promise<string> {
  const headline = `Completed the "${params.quest.title}" quest (+${params.quest.xpReward} XP)${
    params.quest.badgeLabel ? ` · Earned the ${params.quest.badgeLabel} badge` : ''
  }.`;
  const reflection = params.note?.trim()
    ? `\n\n${params.note.trim()}`
    : `\n\nCheck it out in Campusly Quests if you want to take a crack at it.`;

  const created = await createPost({
    author: params.author,
    type: params.artifactUrl?.trim() ? 'link' : 'text',
    feedScope: 'campus',
    content: `${headline}${reflection}`,
    linkUrl: params.artifactUrl?.trim() || '',
    linkTitle: params.artifactUrl?.trim() ? `${params.quest.title} — Quest Submission` : '',
  });
  return created.id;
}

// ============================================================================
// Admin Quest Studio & Submission Review
// ============================================================================

export async function fetchSubmissionsForAdmin(): Promise<QuestSubmission[]> {
  const { data, error } = await supabase
    .from('quest_submissions')
    .select('*')
    .order('status', { ascending: true })
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) throw new Error(formatSupabaseError(error));
  const mapped = (data || []).map(mapSubmission);
  const live = await fetchLiveProfileSnapshots(mapped.map((s) => s.userId));
  return mapped.map((s) => {
    const p = live.get(s.userId);
    if (!p) return s;
    return {
      ...s,
      authorAvatarUrl: p.avatarUrl,
      authorDisplayName: p.displayName,
      authorUsername: p.username,
    };
  });
}

export async function reviewQuestSubmission(params: {
  submissionId: string;
  decision: 'approved' | 'rejected';
  feedback?: string;
}): Promise<{ status: string; xpAwarded: boolean }> {
  const { data, error } = await supabase.rpc('review_quest_submission', {
    p_submission_id: params.submissionId,
    p_decision: params.decision,
    p_feedback: params.feedback || '',
  });
  if (error) throw new Error(formatSupabaseError(error));
  return data as { status: string; xpAwarded: boolean };
}

export async function adminUpsertQuest(params: {
  id?: string;
  title: string;
  tagline: string;
  description: string;
  category: QuestCategory;
  questType: QuestType;
  difficulty: QuestDifficulty;
  estimatedMinutes: number;
  timeLimitMinutes: number | null;
  xpReward: number;
  instructions: string[];
  stages: Array<QuestStage & { acceptedAnswers?: string[] }>;
  submissionMode: QuestSubmissionMode;
  submissionTypes: string[];
  minTeamSize: number;
  maxTeamSize: number;
  deadline: string | null;
  isFeatured: boolean;
  isPublished: boolean;
  badgeCode: string;
  badgeLabel: string;
  creatorId: string;
}): Promise<Quest> {
  const cleanTitle = params.title.trim();
  const slugBase = cleanTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const id = params.id || `quest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const slug = params.id ? undefined : `${slugBase || 'quest'}-${Date.now().toString(36).slice(-4)}`;

  const publicStages: QuestStage[] = params.stages.map((s, idx) => ({
    id: s.id || `s${idx + 1}`,
    title: s.title.trim(),
    prompt: s.prompt.trim(),
    hint: s.hint?.trim() || undefined,
    placeholder: s.placeholder?.trim() || undefined,
  }));

  const rowPayload: Record<string, unknown> = {
    id,
    title: cleanTitle,
    tagline: params.tagline.trim(),
    description: params.description.trim(),
    category: params.category,
    quest_type: params.questType,
    difficulty: params.difficulty,
    estimated_minutes: Math.max(2, Math.min(600, params.estimatedMinutes)),
    time_limit_minutes: params.timeLimitMinutes,
    xp_reward: Math.max(10, Math.min(2000, params.xpReward)),
    instructions: params.instructions.map((i) => i.trim()).filter(Boolean),
    stages: publicStages,
    submission_mode: params.submissionMode,
    submission_types: params.submissionTypes.length > 0 ? params.submissionTypes : ['text'],
    min_team_size: Math.max(1, Math.min(8, params.minTeamSize)),
    max_team_size: Math.max(params.minTeamSize, Math.min(8, params.maxTeamSize)),
    deadline: params.deadline || null,
    is_featured: params.isFeatured,
    is_published: params.isPublished,
    badge_code: params.badgeCode.trim(),
    badge_label: params.badgeLabel.trim(),
    creator_id: params.creatorId,
    updated_at: new Date().toISOString(),
  };

  if (slug) {
    rowPayload.slug = slug;
  }

  const { data, error } = await supabase
    .from('quests')
    .upsert(rowPayload, { onConflict: 'id' })
    .select('*')
    .single();

  if (error) throw new Error(formatSupabaseError(error));

  // Persist server-only accepted answers for puzzle/mystery stages
  if (params.submissionMode === 'auto_puzzle' && params.stages.length > 0) {
    const answerRows = params.stages
      .map((s, idx) => ({
        quest_id: id,
        stage_id: s.id || `s${idx + 1}`,
        accepted_answers: (s.acceptedAnswers || [])
          .map((a) => a.trim())
          .filter(Boolean),
      }))
      .filter((r) => r.accepted_answers.length > 0);

    if (answerRows.length > 0) {
      const { error: ansError } = await supabase
        .from('quest_stage_answers')
        .upsert(answerRows, { onConflict: 'quest_id,stage_id' });
      if (ansError) throw new Error(formatSupabaseError(ansError));
    }
  }

  return mapQuest(data);
}

export async function adminToggleQuestFeatured(
  questId: string,
  isFeatured: boolean,
): Promise<void> {
  const { error } = await supabase
    .from('quests')
    .update({ is_featured: isFeatured, updated_at: new Date().toISOString() })
    .eq('id', questId);
  if (error) throw new Error(formatSupabaseError(error));
}

export async function adminDeleteQuest(questId: string): Promise<void> {
  const { data, error } = await supabase.rpc('delete_quest_permanently', {
    p_quest_id: questId,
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

  const msg = formatSupabaseError(error);
  if (!msg.toLowerCase().includes('delete_quest_permanently') && !msg.toLowerCase().includes('pgrst202')) {
    throw new Error(msg);
  }

  const { data: subs } = await supabase
    .from('quest_submissions')
    .select('media_url, file_url')
    .eq('quest_id', questId);

  const { error: delErr } = await supabase.from('quests').delete().eq('id', questId);
  if (delErr) throw new Error(formatSupabaseError(delErr));

  const urls = (subs || [])
    .flatMap((s) => [s.media_url, s.file_url])
    .filter((u): u is string => Boolean(u));
  if (urls.length > 0) {
    void cleanupMediaPathsAfterDbChange(urls);
  }
}
