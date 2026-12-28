import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bookmark,
  BookmarkCheck,
  Brain,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  FileUp,
  Flame,
  Hammer,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Timer,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useBackButtonClose } from '../lib/backNavigation';
import { formatRelativeTime, isSafeUrl } from '../lib/constants';
import { emitPipEvent } from '../lib/pipEvents';
import {
  cleanupDiscardedMediaUrl,
  fetchAllProfiles,
  uploadAttachmentFile,
  uploadMediaFile,
} from '../services/campuslyService';
import {
  adminDeleteQuest,
  adminToggleQuestFeatured,
  adminUpsertQuest,
  createQuestTeam,
  fetchFriendsQuestActivity,
  fetchQuestLeaderboard,
  fetchQuests,
  fetchQuestTeams,
  fetchSubmissionsForAdmin,
  fetchUserQuestParticipations,
  fetchUserQuestStats,
  fetchUserQuestSubmissions,
  fetchUserXpHistory,
  getXpProgressForLevel,
  inviteClassmateToQuest,
  isQuestsMigrationMissingError,
  joinQuestTeam,
  leaveQuestTeam,
  removeSavedQuest,
  reviewQuestSubmission,
  saveOrJoinQuest,
  setQuestLeaderboardOptIn,
  shareQuestCompletionToFeed,
  submitQuestWork,
  verifyQuestStageAnswer,
} from '../services/questsService';
import type {
  FriendQuestActivity,
  Quest,
  QuestCategory,
  QuestDifficulty,
  QuestLeaderboardEntry,
  QuestParticipant,
  QuestSubmission,
  QuestSubmissionMode,
  QuestTeam,
  QuestType,
  QuestXpEntry,
  UserProfile,
  UserQuestStats,
} from '../types/campusly';
import { Avatar } from './Avatar';
import { CollapsibleListItem } from './CollapsibleListItem';

interface QuestsViewProps {
  initialQuestId?: string | null;
  onClearInitialQuest?: () => void;
  onOpenProfile: (uid: string) => void;
  onOpenFeed: () => void;
}

const CATEGORY_META: Record<
  QuestCategory,
  {
    label: string;
    short: string;
    accent: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  brain_rush: {
    label: 'Brain Rush',
    short: 'Brain Rush',
    accent: 'text-[#2553FF] dark:text-[#6B8FFF]',
    icon: Brain,
  },
  build_something: {
    label: 'Build Something',
    short: 'Build',
    accent: 'text-[#F9632B] dark:text-[#FF8552]',
    icon: Hammer,
  },
  campus_missions: {
    label: 'Campus Missions',
    short: 'Campus',
    accent: 'text-emerald-700 dark:text-emerald-400',
    icon: MapPin,
  },
  creative_chaos: {
    label: 'Creative Chaos',
    short: 'Creative',
    accent: 'text-amber-700 dark:text-amber-400',
    icon: Sparkles,
  },
  career_xp: {
    label: 'Career XP',
    short: 'Career',
    accent: 'text-indigo-700 dark:text-indigo-400',
    icon: Briefcase,
  },
  social_quests: {
    label: 'Social Quests',
    short: 'Social',
    accent: 'text-rose-700 dark:text-rose-400',
    icon: Users,
  },
  mystery_quests: {
    label: 'Mystery Quests',
    short: 'Mystery',
    accent: 'text-[#11131A] dark:text-[#F6F5F0]',
    icon: KeyRound,
  },
};

const DIFFICULTY_LABEL: Record<QuestDifficulty, string> = {
  starter: 'Starter',
  medium: 'Medium',
  hard: 'Hard',
  legendary: 'Legendary',
};

const QUEST_TYPE_LABEL: Record<QuestType, string> = {
  solo: 'Solo',
  team: 'Team',
  timed: 'Timed',
  multi_stage: 'Multi-stage',
  weekly: 'Weekly',
  event: 'Event',
};

type MainTab = 'discover' | 'my_quests' | 'rankings' | 'admin';
type CurationFilter =
  | 'all'
  | 'trending'
  | 'recommended'
  | 'new'
  | 'team'
  | 'mystery'
  | 'ending_soon'
  | 'completed';

interface DraftStage {
  id: string;
  title: string;
  prompt: string;
  hint: string;
  placeholder: string;
  acceptedAnswersCsv: string;
}

function formatDeadline(iso: string | null): string | null {
  if (!iso) return null;
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return null;
  const diff = target - Date.now();
  if (diff <= 0) return 'Ended';
  const hrs = Math.floor(diff / 3600000);
  if (hrs < 24) return `${Math.max(1, hrs)}h left`;
  const days = Math.ceil(hrs / 24);
  return `${days}d left`;
}

function formatCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function QuestsView({
  initialQuestId,
  onClearInitialQuest,
  onOpenProfile,
  onOpenFeed,
}: QuestsViewProps) {
  const { profile, followingIds } = useAuth();
  const isAdmin = Boolean(profile?.isAdmin);

  const [mainTab, setMainTab] = useState<MainTab>('discover');
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(initialQuestId || null);

  // Core state
  const [quests, setQuests] = useState<Quest[]>([]);
  const [participations, setParticipations] = useState<Record<string, QuestParticipant>>({});
  const [mySubmissions, setMySubmissions] = useState<Record<string, QuestSubmission>>({});
  const [stats, setStats] = useState<UserQuestStats | null>(null);
  const [xpHistory, setXpHistory] = useState<QuestXpEntry[]>([]);
  const [friendsActivity, setFriendsActivity] = useState<FriendQuestActivity[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { showToast: pushGlobalToast } = useToast();

  // Discovery filters
  const [categoryFilter, setCategoryFilter] = useState<QuestCategory | 'all'>('all');
  const [curationFilter, setCurationFilter] = useState<CurationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Rankings state
  const [leaderboardWindow, setLeaderboardWindow] = useState<'weekly' | 'all_time'>('weekly');
  const [leaderboard, setLeaderboard] = useState<QuestLeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [togglingOptIn, setTogglingOptIn] = useState(false);

  // Detail interactive state
  const [questTeams, setQuestTeams] = useState<QuestTeam[]>([]);
  const [newTeamName, setNewTeamName] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);

  // Invite classmate modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [classmates, setClassmates] = useState<UserProfile[]>([]);
  const [classmateQuery, setClassmateQuery] = useState('');
  const [invitedUids, setInvitedUids] = useState<Set<string>>(new Set());

  // Puzzle stage solver state
  const [stageInputs, setStageInputs] = useState<Record<string, string>>({});
  const [stageHintsOpen, setStageHintsOpen] = useState<Record<string, boolean>>({});
  const [stageFeedback, setStageFeedback] = useState<
    Record<string, { ok: boolean; msg: string }>
  >({});
  const [verifyingStageId, setVerifyingStageId] = useState<string | null>(null);

  // Submission workbench state
  const [subSummary, setSubSummary] = useState('');
  const [subArtifactUrl, setSubArtifactUrl] = useState('');
  const [subMediaUrl, setSubMediaUrl] = useState('');
  const [subFileUrl, setSubFileUrl] = useState('');
  const [subFileName, setSubFileName] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submittingWork, setSubmittingWork] = useState(false);

  // Share to feed state
  const [shareNote, setShareNote] = useState('');
  const [sharingFeed, setSharingFeed] = useState(false);
  const [sharedQuestIds, setSharedQuestIds] = useState<Set<string>>(new Set());

  // Timed quest countdown tick
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Admin state
  const [adminSubTab, setAdminSubTab] = useState<'review' | 'studio' | 'manage'>('review');
  const [adminSubmissions, setAdminSubmissions] = useState<QuestSubmission[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Admin create/edit quest form
  const [editingQuestId, setEditingQuestId] = useState<string | null>(null);
  const [qTitle, setQTitle] = useState('');
  const [qTagline, setQTagline] = useState('');
  const [qDescription, setQDescription] = useState('');
  const [qCategory, setQCategory] = useState<QuestCategory>('brain_rush');
  const [qType, setQType] = useState<QuestType>('solo');
  const [qDifficulty, setQDifficulty] = useState<QuestDifficulty>('medium');
  const [qEstimatedMinutes, setQEstimatedMinutes] = useState(25);
  const [qTimeLimit, setQTimeLimit] = useState<string>('');
  const [qXpReward, setQXpReward] = useState(150);
  const [qSubmissionMode, setQSubmissionMode] = useState<QuestSubmissionMode>('review');
  const [qMinTeam, setQMinTeam] = useState(1);
  const [qMaxTeam, setQMaxTeam] = useState(1);
  const [qDeadline, setQDeadline] = useState('');
  const [qFeatured, setQFeatured] = useState(false);
  const [qBadgeCode, setQBadgeCode] = useState('');
  const [qBadgeLabel, setQBadgeLabel] = useState('');
  const [qInstructionsText, setQInstructionsText] = useState('');
  const [qStages, setQStages] = useState<DraftStage[]>([]);
  const [savingQuest, setSavingQuest] = useState(false);
  const [busyAdminQuestId, setBusyAdminQuestId] = useState<string | null>(null);

  const copiedCodeTimerRef = useRef<number | null>(null);
  const joiningQuestIdsRef = useRef<Set<string>>(new Set());
  const invitingUidsRef = useRef<Set<string>>(new Set());

  useBackButtonClose(inviteOpen, () => setInviteOpen(false));

  useEffect(() => {
    return () => {
      if (copiedCodeTimerRef.current !== null) {
        window.clearTimeout(copiedCodeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!inviteOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInviteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inviteOpen]);

  const showToast = useCallback(
    (kind: 'ok' | 'err', text: string) => {
      pushGlobalToast({
        title: text,
        tone: kind === 'ok' ? 'success' : 'error',
      });
    },
    [pushGlobalToast],
  );

  useEffect(() => {
    if (initialQuestId) {
      setSelectedQuestId(initialQuestId);
      onClearInitialQuest?.();
    }
  }, [initialQuestId, onClearInitialQuest]);

  const loadAllQuestData = useCallback(async () => {
    if (!profile) return;
    setLoading(true);
    setLoadError(null);
    setMigrationMissing(false);
    try {
      const [qList, pMap, sMap, uStats, history] = await Promise.all([
        fetchQuests(isAdmin),
        fetchUserQuestParticipations(profile.uid),
        fetchUserQuestSubmissions(profile.uid),
        fetchUserQuestStats(profile.uid),
        fetchUserXpHistory(profile.uid),
      ]);
      setQuests(qList);
      setParticipations(pMap);
      setMySubmissions(sMap);
      setStats(uStats);
      setXpHistory(history);

      const qById = new Map(qList.map((q) => [q.id, q]));
      const fActivity = await fetchFriendsQuestActivity(Array.from(followingIds), qById);
      setFriendsActivity(fActivity);
    } catch (err) {
      if (isQuestsMigrationMissingError(err)) {
        setMigrationMissing(true);
      } else {
        setLoadError(err instanceof Error ? err.message : 'Unable to load Quests.');
      }
    } finally {
      setLoading(false);
    }
  }, [profile, isAdmin, followingIds]);

  useEffect(() => {
    void loadAllQuestData();
  }, [loadAllQuestData]);

  // Load leaderboard when rankings tab is active
  useEffect(() => {
    if (mainTab !== 'rankings' || migrationMissing) return;
    let active = true;
    setLeaderboardLoading(true);
    fetchQuestLeaderboard(leaderboardWindow)
      .then((rows) => {
        if (active) setLeaderboard(rows);
      })
      .catch((err) => {
        if (active) showToast('err', err instanceof Error ? err.message : 'Unable to load rankings.');
      })
      .finally(() => {
        if (active) setLeaderboardLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mainTab, leaderboardWindow, migrationMissing, showToast]);

  // Load admin review queue when admin tab is active
  const loadAdminQueue = useCallback(async () => {
    if (!isAdmin || migrationMissing) return;
    setAdminLoading(true);
    try {
      const subs = await fetchSubmissionsForAdmin();
      setAdminSubmissions(subs);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to load submissions.');
    } finally {
      setAdminLoading(false);
    }
  }, [isAdmin, migrationMissing, showToast]);

  useEffect(() => {
    if (mainTab === 'admin' && isAdmin) {
      void loadAdminQueue();
    }
  }, [mainTab, isAdmin, loadAdminQueue]);

  const selectedQuest = useMemo(
    () => quests.find((q) => q.id === selectedQuestId) || null,
    [quests, selectedQuestId],
  );

  // Load teams & prefill existing submission when entering a quest detail screen
  useEffect(() => {
    if (!selectedQuest) return;
    const existingSub = mySubmissions[selectedQuest.id];
    setSubSummary(existingSub?.summary || '');
    setSubArtifactUrl(existingSub?.artifactUrl || '');
    setSubMediaUrl(existingSub?.mediaUrl || '');
    setSubFileUrl(existingSub?.fileUrl || '');
    setSubFileName(existingSub?.fileName || '');
    setShareNote('');
    setStageFeedback({});

    if (selectedQuest.maxTeamSize > 1) {
      fetchQuestTeams(selectedQuest.id)
        .then(setQuestTeams)
        .catch(() => setQuestTeams([]));
    } else {
      setQuestTeams([]);
    }
  }, [selectedQuest, mySubmissions]);

  // Live timer tick for timed quests
  useEffect(() => {
    if (!selectedQuest?.timeLimitMinutes) return;
    const part = participations[selectedQuest.id];
    if (!part?.startedAt || part.status === 'completed' || part.status === 'saved') return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [selectedQuest, participations]);

  const xpProgress = useMemo(
    () => getXpProgressForLevel(stats?.totalXp || 0),
    [stats?.totalXp],
  );

  const questsById = useMemo(() => new Map(quests.map((q) => [q.id, q])), [quests]);

  const publishedQuests = useMemo(
    () => quests.filter((q) => q.isPublished),
    [quests],
  );

  const featuredQuest = useMemo(() => {
    return (
      publishedQuests.find((q) => q.isFeatured && participations[q.id]?.status !== 'completed') ||
      publishedQuests.find((q) => q.isFeatured) ||
      publishedQuests[0] ||
      null
    );
  }, [publishedQuests, participations]);

  const filteredQuests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const userInterests = (profile?.interests || []).map((i) => i.toLowerCase());
    const userDept = (profile?.department || '').toLowerCase();

    let list = publishedQuests.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.tagline} ${item.description} ${CATEGORY_META[item.category].label}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const part = participations[item.id];
      if (curationFilter === 'team') return item.maxTeamSize > 1 || item.questType === 'team';
      if (curationFilter === 'mystery') return item.category === 'mystery_quests';
      if (curationFilter === 'ending_soon') {
        if (!item.deadline) return false;
        const ms = new Date(item.deadline).getTime() - Date.now();
        return ms > 0 && ms <= 14 * 24 * 60 * 60 * 1000;
      }
      if (curationFilter === 'completed') return part?.status === 'completed';
      return true;
    });

    if (curationFilter === 'trending') {
      list = [...list].sort(
        (a, b) =>
          b.participantsCount + b.completionsCount * 2 - (a.participantsCount + a.completionsCount * 2),
      );
    } else if (curationFilter === 'new') {
      list = [...list].sort(
        (a, b) =>
          new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      );
    } else if (curationFilter === 'ending_soon') {
      list = [...list].sort(
        (a, b) =>
          new Date(a.deadline || '2099-01-01').getTime() -
          new Date(b.deadline || '2099-01-01').getTime(),
      );
    } else if (curationFilter === 'recommended') {
      const score = (item: Quest) => {
        let s = participations[item.id]?.status === 'completed' ? -50 : 10;
        const text = `${item.title} ${item.description} ${item.category}`.toLowerCase();
        if (userDept && text.includes(userDept.split(' ')[0])) s += 15;
        for (const interest of userInterests) {
          if (interest && text.includes(interest.split(' ')[0])) s += 12;
        }
        if (item.difficulty === 'starter' && (stats?.completedCount || 0) < 2) s += 14;
        if (item.isFeatured) s += 8;
        return s;
      };
      list = [...list].sort((a, b) => score(b) - score(a));
    }

    return list;
  }, [
    publishedQuests,
    categoryFilter,
    curationFilter,
    searchQuery,
    participations,
    profile?.interests,
    profile?.department,
    stats?.completedCount,
  ]);

  // Actions
  const handleJoinOrStart = async (quest: Quest, mode: 'saved' | 'in_progress') => {
    if (!profile) return;
    const lockKey = `${quest.id}:${mode}`;
    if (joiningQuestIdsRef.current.has(lockKey)) return;
    joiningQuestIdsRef.current.add(lockKey);
    try {
      const existing = participations[quest.id];
      if (mode === 'saved' && existing?.status === 'saved') {
        await removeSavedQuest(quest.id, profile.uid);
        setParticipations((prev) => {
          const next = { ...prev };
          delete next[quest.id];
          return next;
        });
        showToast('ok', 'Removed from saved quests.');
        return;
      }

      const updated = await saveOrJoinQuest(quest.id, profile.uid, mode);
      setParticipations((prev) => ({ ...prev, [quest.id]: updated }));
      if (mode === 'in_progress') {
        setQuests((prev) =>
          prev.map((q) =>
            q.id === quest.id && (!existing || existing.status === 'saved')
              ? { ...q, participantsCount: q.participantsCount + 1 }
              : q,
          ),
        );
        showToast('ok', `Quest started: ${quest.title}`);
      } else {
        showToast('ok', 'Saved for later.');
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update quest status.');
    } finally {
      joiningQuestIdsRef.current.delete(lockKey);
    }
  };

  const handleVerifyStage = async (quest: Quest, stageId: string) => {
    const answer = (stageInputs[stageId] || '').trim();
    if (!answer) return;
    setVerifyingStageId(stageId);
    try {
      const res = await verifyQuestStageAnswer(quest.id, stageId, answer);
      if (!res.correct) {
        setStageFeedback((prev) => ({
          ...prev,
          [stageId]: {
            ok: false,
            msg: res.message || 'Not quite — check the clue and try again.',
          },
        }));
      } else {
        setStageFeedback((prev) => ({
          ...prev,
          [stageId]: {
            ok: true,
            msg: res.questCompleted
              ? `Final stage cracked! +${res.xpAwarded || quest.xpReward} XP awarded.`
              : 'Stage unlocked! Move on to the next clue.',
          },
        }));
        setStageInputs((prev) => ({ ...prev, [stageId]: '' }));
        await loadAllQuestData();
        if (res.questCompleted) {
          emitPipEvent({
            type: 'quest_complete',
            title: quest.title,
            message: `Quest crushed! +${res.xpAwarded || quest.xpReward} XP!`,
          });
          showToast(
            'ok',
            `Quest completed! Earned +${res.xpAwarded || quest.xpReward} XP${
              quest.badgeLabel ? ` & ${quest.badgeLabel} badge` : ''
            }.`,
          );
        } else {
          emitPipEvent({
            type: 'milestone',
            message: 'Stage unlocked! Keep going!',
          });
        }
      }
    } catch (err) {
      setStageFeedback((prev) => ({
        ...prev,
        [stageId]: {
          ok: false,
          msg: err instanceof Error ? err.message : 'Verification failed.',
        },
      }));
    } finally {
      setVerifyingStageId(null);
    }
  };

  const handleSubmitWork = async (e: React.FormEvent, quest: Quest) => {
    e.preventDefault();
    if (submittingWork || uploadingMedia || uploadingFile) return;
    if (subSummary.trim().length < 25) {
      showToast('err', 'Please write at least 25 characters describing your work or takeaway.');
      return;
    }
    if (subArtifactUrl.trim() && !isSafeUrl(subArtifactUrl.trim())) {
      showToast('err', 'Project or proof link must start with https:// or http://.');
      return;
    }
    setSubmittingWork(true);
    try {
      await submitQuestWork({
        questId: quest.id,
        summary: subSummary.trim(),
        artifactUrl: subArtifactUrl.trim(),
        mediaUrl: subMediaUrl.trim(),
        fileUrl: subFileUrl.trim(),
        fileName: subFileName.trim(),
      });
      await loadAllQuestData();
      emitPipEvent({
        type: 'milestone',
        message: 'Quest submitted! Nice work!',
      });
      showToast('ok', 'Submission sent for review. You will be notified once reviewed.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to submit quest work.');
    } finally {
      setSubmittingWork(false);
    }
  };

  const handleCreateTeam = async (quest: Quest) => {
    if (!newTeamName.trim()) return;
    setTeamBusy(true);
    try {
      const res = await createQuestTeam(quest.id, newTeamName.trim());
      setNewTeamName('');
      const updatedTeams = await fetchQuestTeams(quest.id);
      setQuestTeams(updatedTeams);
      await loadAllQuestData();
      showToast('ok', `Team created! Share invite code ${res.inviteCode} with teammates.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to create team.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleJoinTeam = async (quest: Quest) => {
    if (!joinCodeInput.trim()) return;
    setTeamBusy(true);
    try {
      const res = await joinQuestTeam(joinCodeInput.trim());
      setJoinCodeInput('');
      const updatedTeams = await fetchQuestTeams(quest.id);
      setQuestTeams(updatedTeams);
      await loadAllQuestData();
      showToast('ok', `Joined team "${res.teamName}".`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to join team.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleLeaveTeam = async (quest: Quest) => {
    if (!profile) return;
    setTeamBusy(true);
    try {
      await leaveQuestTeam(quest.id, profile.uid);
      const updatedTeams = await fetchQuestTeams(quest.id);
      setQuestTeams(updatedTeams);
      await loadAllQuestData();
      showToast('ok', 'You left the team.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to leave team.');
    } finally {
      setTeamBusy(false);
    }
  };

  const openInviteModal = async () => {
    setInviteOpen(true);
    if (classmates.length === 0) {
      try {
        const list = await fetchAllProfiles(60);
        setClassmates(list.filter((p) => p.uid !== profile?.uid));
      } catch {
        setClassmates([]);
      }
    }
  };

  const handleInviteClassmate = async (recipient: UserProfile, quest: Quest, teamCode?: string) => {
    if (!profile) return;
    if (invitingUidsRef.current.has(recipient.uid)) return;
    invitingUidsRef.current.add(recipient.uid);
    try {
      await inviteClassmateToQuest({
        actor: profile,
        recipientId: recipient.uid,
        quest,
        inviteCode: teamCode,
      });
      setInvitedUids((prev) => new Set(prev).add(recipient.uid));
      showToast('ok', `Invited ${recipient.displayName} to ${quest.title}.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to send invite.');
    } finally {
      invitingUidsRef.current.delete(recipient.uid);
    }
  };

  const handleShareToFeed = async (quest: Quest) => {
    if (!profile || sharingFeed) return;
    setSharingFeed(true);
    try {
      const sub = mySubmissions[quest.id];
      await shareQuestCompletionToFeed({
        author: profile,
        quest,
        note: shareNote,
        artifactUrl: sub?.artifactUrl || '',
      });
      setSharedQuestIds((prev) => new Set(prev).add(quest.id));
      setShareNote('');
      showToast('ok', 'Shared your quest accomplishment to Campus Feed!');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to share to feed.');
    } finally {
      setSharingFeed(false);
    }
  };

  const handleToggleLeaderboardOptIn = async () => {
    if (!stats || togglingOptIn) return;
    const nextVal = !stats.showOnLeaderboard;
    setTogglingOptIn(true);
    try {
      await setQuestLeaderboardOptIn(nextVal);
      setStats((prev) => (prev ? { ...prev, showOnLeaderboard: nextVal } : prev));
      const refreshed = await fetchQuestLeaderboard(leaderboardWindow);
      setLeaderboard(refreshed);
      showToast(
        'ok',
        nextVal
          ? 'You are now visible on Campusly Quest rankings.'
          : 'You opted out of public rankings. Your XP and badges stay private to you.',
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to update ranking visibility.');
    } finally {
      setTogglingOptIn(false);
    }
  };

  // Admin handlers
  const handleReviewDecision = async (
    submission: QuestSubmission,
    decision: 'approved' | 'rejected',
  ) => {
    if (reviewingId) return;
    setReviewingId(submission.id);
    try {
      await reviewQuestSubmission({
        submissionId: submission.id,
        decision,
        feedback: reviewNotes[submission.id] || '',
      });
      await Promise.all([loadAdminQueue(), loadAllQuestData()]);
      showToast(
        'ok',
        decision === 'approved'
          ? `Approved ${submission.authorDisplayName}'s submission and awarded XP.`
          : `Requested revision from ${submission.authorDisplayName}.`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Review action failed.');
    } finally {
      setReviewingId(null);
    }
  };

  const resetStudioForm = () => {
    setEditingQuestId(null);
    setQTitle('');
    setQTagline('');
    setQDescription('');
    setQCategory('brain_rush');
    setQType('solo');
    setQDifficulty('medium');
    setQEstimatedMinutes(25);
    setQTimeLimit('');
    setQXpReward(150);
    setQSubmissionMode('review');
    setQMinTeam(1);
    setQMaxTeam(1);
    setQDeadline('');
    setQFeatured(false);
    setQBadgeCode('');
    setQBadgeLabel('');
    setQInstructionsText('');
    setQStages([]);
  };

  const loadQuestIntoStudio = (quest: Quest) => {
    setEditingQuestId(quest.id);
    setQTitle(quest.title);
    setQTagline(quest.tagline);
    setQDescription(quest.description);
    setQCategory(quest.category);
    setQType(quest.questType);
    setQDifficulty(quest.difficulty);
    setQEstimatedMinutes(quest.estimatedMinutes);
    setQTimeLimit(quest.timeLimitMinutes ? String(quest.timeLimitMinutes) : '');
    setQXpReward(quest.xpReward);
    setQSubmissionMode(quest.submissionMode);
    setQMinTeam(quest.minTeamSize);
    setQMaxTeam(quest.maxTeamSize);
    setQDeadline(quest.deadline ? quest.deadline.slice(0, 16) : '');
    setQFeatured(quest.isFeatured);
    setQBadgeCode(quest.badgeCode);
    setQBadgeLabel(quest.badgeLabel);
    setQInstructionsText(quest.instructions.join('\n'));
    setQStages(
      quest.stages.map((s) => ({
        id: s.id,
        title: s.title,
        prompt: s.prompt,
        hint: s.hint || '',
        placeholder: s.placeholder || '',
        acceptedAnswersCsv: '',
      })),
    );
    setAdminSubTab('studio');
  };

  const handleSaveAdminQuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isAdmin || savingQuest) return;
    if (qTitle.trim().length < 3 || qDescription.trim().length < 10) {
      showToast('err', 'Add a clear title (3+ chars) and description (10+ chars).');
      return;
    }
    if (qSubmissionMode === 'auto_puzzle' && qStages.length === 0) {
      showToast('err', 'Puzzle / Mystery quests need at least one stage with an accepted answer.');
      return;
    }

    setSavingQuest(true);
    try {
      const instructions = qInstructionsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      await adminUpsertQuest({
        id: editingQuestId || undefined,
        title: qTitle,
        tagline: qTagline,
        description: qDescription,
        category: qCategory,
        questType: qType,
        difficulty: qDifficulty,
        estimatedMinutes: qEstimatedMinutes,
        timeLimitMinutes: qTimeLimit ? Math.max(2, Number(qTimeLimit)) : null,
        xpReward: qXpReward,
        instructions: instructions.length > 0 ? instructions : ['Follow the quest prompt and submit your result.'],
        stages: qStages.map((s, idx) => ({
          id: s.id || `s${idx + 1}`,
          title: s.title || `Stage ${idx + 1}`,
          prompt: s.prompt,
          hint: s.hint || undefined,
          placeholder: s.placeholder || undefined,
          acceptedAnswers: s.acceptedAnswersCsv
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
        })),
        submissionMode: qSubmissionMode,
        submissionTypes:
          qSubmissionMode === 'auto_puzzle'
            ? ['stage_answer']
            : ['text', 'link', 'image', 'file'],
        minTeamSize: qMinTeam,
        maxTeamSize: Math.max(qMinTeam, qMaxTeam),
        deadline: qDeadline ? new Date(qDeadline).toISOString() : null,
        isFeatured: qFeatured,
        isPublished: true,
        badgeCode: qBadgeCode,
        badgeLabel: qBadgeLabel,
        creatorId: profile.uid,
      });

      resetStudioForm();
      await loadAllQuestData();
      setAdminSubTab('manage');
      showToast('ok', editingQuestId ? 'Quest updated.' : 'New quest published to Campusly!');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Unable to save quest.');
    } finally {
      setSavingQuest(false);
    }
  };

  if (migrationMissing) {
    return (
      <section className="campus-card rounded-3xl p-6 sm:p-8 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#F9632B]/12 text-[#F9632B] flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Campusly Quests database setup required
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Quests 2.0 and Free Audio Calling use backward-compatible Supabase tables and
              server-side verification RPCs. Run{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono">
                supabase/migrations/20261215_quests_and_calling.sql
              </code>{' '}
              in your Supabase SQL Editor, then refresh.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAllQuestData()}
          className="campus-btn-primary px-4 py-2.5 rounded-xl text-sm font-semibold"
        >
          Check again
        </button>
      </section>
    );
  }

  // ============================================================================
  // QUEST DETAIL VIEW
  // ============================================================================
  if (selectedQuest) {
    const cat = CATEGORY_META[selectedQuest.category];
    const CatIcon = cat.icon;
    const part = participations[selectedQuest.id];
    const sub = mySubmissions[selectedQuest.id];
    const isCompleted = part?.status === 'completed';
    const isSaved = part?.status === 'saved';
    const isActive = Boolean(part && part.status !== 'saved');
    const deadlineText = formatDeadline(selectedQuest.deadline);
    const isExpired = deadlineText === 'Ended';

    const myTeam = questTeams.find((t) =>
      t.members.some((m) => m.userId === profile?.uid),
    );

    const solvedSet = new Set(part?.completedStageIds || []);
    const totalStages = selectedQuest.stages.length;
    const solvedCount = selectedQuest.stages.filter((s) => solvedSet.has(s.id)).length;

    // Timed countdown remaining
    let timerSecondsLeft: number | null = null;
    if (selectedQuest.timeLimitMinutes && part?.startedAt && !isCompleted && isActive) {
      const endMs =
        new Date(part.startedAt).getTime() + selectedQuest.timeLimitMinutes * 60 * 1000;
      timerSecondsLeft = Math.max(0, Math.floor((endMs - nowTick) / 1000));
    }

    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setSelectedQuestId(null)}
            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#141A26] hover:bg-slate-50 dark:hover:bg-[#1C2434] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>All Quests</span>
          </button>

          <div className="flex items-center gap-2">
            {!isActive && (
              <button
                type="button"
                onClick={() => void handleJoinOrStart(selectedQuest, 'saved')}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#141A26] hover:bg-slate-50 dark:hover:bg-[#1C2434] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {isSaved ? (
                  <>
                    <BookmarkCheck className="w-4 h-4 text-[#F9632B]" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-4 h-4" />
                    <span>Save</span>
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => void openInviteModal()}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-900/10 dark:border-white/10 bg-white dark:bg-[#141A26] hover:bg-slate-50 dark:hover:bg-[#1C2434] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>Invite</span>
            </button>
          </div>
        </div>

        {/* Quest Hero Card */}
        <section className="campus-card rounded-3xl p-5 sm:p-7 space-y-5">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className={`inline-flex items-center gap-1.5 ${cat.accent}`}>
                <CatIcon className="w-3.5 h-3.5" />
                {cat.label}
              </span>
              <span>·</span>
              <span>{DIFFICULTY_LABEL[selectedQuest.difficulty]}</span>
              <span>·</span>
              <span>{QUEST_TYPE_LABEL[selectedQuest.questType]}</span>
              <span>·</span>
              <span className="tabular-nums">~{selectedQuest.estimatedMinutes} min</span>
              {selectedQuest.maxTeamSize > 1 && (
                <>
                  <span>·</span>
                  <span>
                    {selectedQuest.minTeamSize}–{selectedQuest.maxTeamSize} students
                  </span>
                </>
              )}
              {deadlineText && (
                <>
                  <span>·</span>
                  <span className={isExpired ? 'text-rose-600 dark:text-rose-400' : 'text-[#F9632B]'}>
                    {deadlineText}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tracking-tight">
                  {selectedQuest.title}
                </h1>
                {selectedQuest.tagline && (
                  <p className="text-sm sm:text-base font-medium text-slate-600 dark:text-slate-300">
                    {selectedQuest.tagline}
                  </p>
                )}
              </div>

              <div className="shrink-0 sm:text-right border-l-2 sm:border-l-0 sm:border-r-2 border-[#F9632B] pl-3 sm:pl-0 sm:pr-3.5">
                <p className="font-mono text-2xl font-bold text-[#F9632B] tabular-nums leading-none">
                  +{selectedQuest.xpReward} XP
                </p>
                {selectedQuest.badgeLabel && (
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1">
                    Badge: {selectedQuest.badgeLabel}
                  </p>
                )}
              </div>
            </div>

            <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed pt-1">
              {selectedQuest.description}
            </p>
          </div>

          {/* Live stats strip */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-900/[0.07] dark:border-white/[0.08]">
            <div className="flex items-center gap-5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                <strong className="text-slate-900 dark:text-white font-semibold">
                  {selectedQuest.participantsCount}
                </strong>{' '}
                {selectedQuest.participantsCount === 1 ? 'student joined' : 'students joined'}
              </span>
              <span>
                <strong className="text-slate-900 dark:text-white font-semibold">
                  {selectedQuest.completionsCount}
                </strong>{' '}
                completed
              </span>
              <span>
                {selectedQuest.submissionMode === 'auto_puzzle'
                  ? 'Server-checked puzzle'
                  : 'Reviewer-checked work'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {isCompleted ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Completed
                </span>
              ) : !isActive && !isExpired ? (
                <button
                  type="button"
                  onClick={() => void handleJoinOrStart(selectedQuest, 'in_progress')}
                  className="campus-btn-primary min-h-[42px] px-5 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Flame className="w-4 h-4" />
                  <span>{selectedQuest.timeLimitMinutes ? 'Start Timed Quest' : 'Accept Quest'}</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Timed quest focus banner */}
          {timerSecondsLeft !== null && (
            <div className="rounded-2xl bg-[#11131A] dark:bg-[#0B0E16] text-white px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm">
                <Timer className="w-4 h-4 text-[#F9632B]" />
                <span>
                  {timerSecondsLeft > 0
                    ? `Focus timer running (${selectedQuest.timeLimitMinutes}m target sprint)`
                    : 'Target sprint elapsed — you can still finish and submit!'}
                </span>
              </div>
              <span className="font-mono text-base font-bold tabular-nums text-[#FF8552]">
                {formatCountdown(timerSecondsLeft)}
              </span>
            </div>
          )}
        </section>

        {/* Instructions */}
        {selectedQuest.instructions.length > 0 && (
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              How to complete this quest
            </h2>
            <ol className="space-y-2.5">
              {selectedQuest.instructions.map((step, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                >
                  <span className="font-mono text-xs font-bold text-[#F9632B] pt-0.5 tabular-nums w-5 shrink-0">
                    0{idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* Team Collaboration Panel */}
        {selectedQuest.maxTeamSize > 1 && (
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Squad & Collaboration
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Team size: {selectedQuest.minTeamSize}–{selectedQuest.maxTeamSize} students.
                  Stage unlocks and approved XP sync to your teammates.
                </p>
              </div>
            </div>

            {myTeam ? (
              <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-4 space-y-4 bg-[#F6F5F0]/60 dark:bg-[#0D121D]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-display font-bold text-slate-900 dark:text-white">
                      {myTeam.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {myTeam.members.length} / {selectedQuest.maxTeamSize} members
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(myTeam.inviteCode);
                          setCopiedCode(true);
                          if (copiedCodeTimerRef.current !== null) {
                            window.clearTimeout(copiedCodeTimerRef.current);
                          }
                          copiedCodeTimerRef.current = window.setTimeout(() => {
                            copiedCodeTimerRef.current = null;
                            setCopiedCode(false);
                          }, 1800);
                        } catch {
                          // ignore
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-[#171E2E] border border-slate-900/10 dark:border-white/10 font-mono text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <span>Code: {myTeam.inviteCode}</span>
                      {copiedCode ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={teamBusy}
                      onClick={() => void handleLeaveTeam(selectedQuest)}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      Leave
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  {myTeam.members.map((m) => (
                    <button
                      key={m.userId}
                      type="button"
                      onClick={() => onOpenProfile(m.userId)}
                      className="flex items-center gap-2 pr-3 py-1 rounded-xl hover:bg-white/80 dark:hover:bg-white/5 transition-colors"
                    >
                      <Avatar src={m.avatarUrl} name={m.displayName} size="sm" />
                      <div className="text-left">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
                          {m.displayName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {m.role === 'leader' ? 'Team lead' : `@${m.username}`}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Start a new team
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder="e.g. Midnight Decoders"
                      maxLength={50}
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl text-sm bg-white dark:bg-[#0D121D] border border-slate-900/10 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/30"
                    />
                    <button
                      type="button"
                      disabled={teamBusy || newTeamName.trim().length < 2}
                      onClick={() => void handleCreateTeam(selectedQuest)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold disabled:opacity-40"
                    >
                      Create
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Join with a teammate&apos;s code
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="6-char code"
                      maxLength={10}
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-[#0D121D] border border-slate-900/10 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/30"
                    />
                    <button
                      type="button"
                      disabled={teamBusy || joinCodeInput.trim().length < 4}
                      onClick={() => void handleJoinTeam(selectedQuest)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#2553FF] text-white text-xs font-semibold disabled:opacity-40"
                    >
                      Join
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Interactive Multi-Stage / Mystery / Brain Rush Solver */}
        {selectedQuest.submissionMode === 'auto_puzzle' && totalStages > 0 && (
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Stage Progression
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Answers are checked securely on the server. Crack every stage to unlock XP.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                {solvedCount} / {totalStages} solved
              </span>
            </div>

            <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#F9632B] transition-all duration-300"
                style={{ width: `${Math.round((solvedCount / totalStages) * 100)}%` }}
              />
            </div>

            <div className="space-y-3">
              {selectedQuest.stages.map((stage, idx) => {
                const isSolved = solvedSet.has(stage.id);
                const prevSolved = idx === 0 || solvedSet.has(selectedQuest.stages[idx - 1].id);
                const isUnlocked = isSolved || prevSolved;
                const fb = stageFeedback[stage.id];

                return (
                  <div
                    key={stage.id}
                    className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                      isSolved
                        ? 'border-emerald-300/70 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : isUnlocked
                          ? 'border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#141A26]'
                          : 'border-slate-900/6 dark:border-white/6 bg-slate-50/70 dark:bg-[#0D111A] opacity-70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-400 tabular-nums">
                          STAGE {idx + 1}
                        </span>
                        <h3 className="font-display font-bold text-slate-900 dark:text-white">
                          {stage.title}
                        </h3>
                      </div>
                      {isSolved ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-4 h-4" />
                          Cracked
                        </span>
                      ) : !isUnlocked ? (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Lock className="w-3.5 h-3.5" />
                          Locked
                        </span>
                      ) : null}
                    </div>

                    {isUnlocked ? (
                      <div className="mt-3 space-y-3">
                        <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed font-normal">
                          {stage.prompt}
                        </p>

                        {stage.hint && !isSolved && (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setStageHintsOpen((prev) => ({
                                  ...prev,
                                  [stage.id]: !prev[stage.id],
                                }))
                              }
                              className="text-xs font-semibold text-[#2553FF] dark:text-[#7898FF] inline-flex items-center gap-1 hover:underline"
                            >
                              <HelpCircle className="w-3.5 h-3.5" />
                              <span>{stageHintsOpen[stage.id] ? 'Hide hint' : 'Need a hint?'}</span>
                            </button>
                            {stageHintsOpen[stage.id] && (
                              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-800/60 px-3 py-2 rounded-xl">
                                {stage.hint}
                              </p>
                            )}
                          </div>
                        )}

                        {!isSolved && !isExpired && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleVerifyStage(selectedQuest, stage.id);
                            }}
                            className="flex flex-col sm:flex-row gap-2 pt-1"
                          >
                            <input
                              type="text"
                              value={stageInputs[stage.id] || ''}
                              onChange={(e) =>
                                setStageInputs((prev) => ({
                                  ...prev,
                                  [stage.id]: e.target.value,
                                }))
                              }
                              placeholder={stage.placeholder || 'Enter your answer...'}
                              className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/12 dark:border-white/12 focus:outline-none focus:ring-2 focus:ring-[#F9632B]/35"
                            />
                            <button
                              type="submit"
                              disabled={
                                verifyingStageId === stage.id ||
                                !(stageInputs[stage.id] || '').trim()
                              }
                              className="campus-btn-primary min-h-[42px] px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-40 shrink-0"
                            >
                              {verifyingStageId === stage.id ? 'Checking...' : 'Check Answer'}
                            </button>
                          </form>
                        )}

                        {fb && (
                          <p
                            className={`text-xs font-medium ${
                              fb.ok
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {fb.msg}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-500">
                        Crack Stage {idx} to unlock this clue.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Artifact Submission Workbench (Reviewed Quests) */}
        {selectedQuest.submissionMode === 'review' && (
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Submit Your Quest Work
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Submissions are reviewed by Campusly quest moderators before XP is awarded —
                  quality over speed.
                </p>
              </div>
              {sub && (
                <span
                  className={`text-xs font-semibold ${
                    sub.status === 'approved'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : sub.status === 'rejected'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {sub.status === 'approved'
                    ? 'Approved · XP Awarded'
                    : sub.status === 'rejected'
                      ? 'Revision Requested'
                      : 'Under Review'}
                </span>
              )}
            </div>

            {sub?.reviewFeedback && (
              <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 bg-[#F6F5F0] dark:bg-[#0D121D] p-3.5 text-sm">
                <p className="text-xs font-semibold text-slate-500 mb-1">Reviewer note</p>
                <p className="text-slate-800 dark:text-slate-200">{sub.reviewFeedback}</p>
              </div>
            )}

            {isCompleted ? (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2 text-sm">
                <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Submission approved — you earned +{selectedQuest.xpReward} XP!
                </p>
                {sub?.summary && (
                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {sub.summary}
                  </p>
                )}
                {isSafeUrl(sub?.artifactUrl) && (
                  <a
                    href={sub!.artifactUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2553FF] dark:text-[#7A9BFF] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open submitted link</span>
                  </a>
                )}
              </div>
            ) : !isExpired ? (
              <form onSubmit={(e) => void handleSubmitWork(e, selectedQuest)} className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      What did you build, discover, or solve?
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {subSummary.trim().length} / 25+ chars
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={subSummary}
                    onChange={(e) => setSubSummary(e.target.value)}
                    placeholder="Walk through your approach, key takeaways, or what surprised you..."
                    maxLength={3000}
                    className="w-full px-3.5 py-2.5 rounded-2xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/12 dark:border-white/12 focus:outline-none focus:ring-2 focus:ring-[#F9632B]/35"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Project, repo, demo, or doc link (optional)
                  </label>
                  <input
                    type="url"
                    value={subArtifactUrl}
                    onChange={(e) => setSubArtifactUrl(e.target.value)}
                    placeholder="https://github.com/... or https://..."
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/12 dark:border-white/12 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/35"
                  />
                </div>

                {/* Screenshot & File uploads */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="cursor-pointer min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#141A26] hover:bg-slate-50 dark:hover:bg-[#1C2434] text-xs font-semibold inline-flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-slate-500" />
                    <span>{uploadingMedia ? 'Uploading...' : subMediaUrl ? 'Replace screenshot' : 'Add screenshot'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      disabled={uploadingMedia}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file || !profile) return;
                          setUploadingMedia(true);
                          const prevMediaUrl = subMediaUrl;
                          try {
                            const url = await uploadMediaFile(profile.uid, 'quests', file);
                            setSubMediaUrl(url);
                            if (prevMediaUrl && prevMediaUrl !== url) {
                              void cleanupDiscardedMediaUrl(prevMediaUrl);
                            }
                          } catch (err) {
                            showToast('err', err instanceof Error ? err.message : 'Image upload failed.');
                          } finally {
                            setUploadingMedia(false);
                          }
                        }}
                      />
                    </label>

                    <label className="cursor-pointer min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-900/12 dark:border-white/12 bg-white dark:bg-[#141A26] hover:bg-slate-50 dark:hover:bg-[#1C2434] text-xs font-semibold inline-flex items-center gap-1.5">
                      <FileUp className="w-4 h-4 text-slate-500" />
                      <span>{uploadingFile ? 'Uploading...' : subFileName ? subFileName : 'Attach file (PDF/ZIP)'}</span>
                      <input
                        type="file"
                        className="hidden"
                        disabled={uploadingFile}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (!file || !profile) return;
                          setUploadingFile(true);
                          const prevFileUrl = subFileUrl;
                          try {
                            const uploaded = await uploadAttachmentFile(profile.uid, file);
                            setSubFileUrl(uploaded.url);
                            setSubFileName(uploaded.name);
                            if (prevFileUrl && prevFileUrl !== uploaded.url) {
                              void cleanupDiscardedMediaUrl(prevFileUrl);
                            }
                          } catch (err) {
                            showToast('err', err instanceof Error ? err.message : 'File upload failed.');
                          } finally {
                            setUploadingFile(false);
                          }
                        }}
                      />
                    </label>
                  </div>

                  {isSafeUrl(subMediaUrl) && (
                    <div className="relative w-fit">
                      <img
                        src={subMediaUrl}
                        alt="Quest proof preview"
                        className="max-h-48 rounded-2xl border border-slate-900/10 dark:border-white/10 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const removed = subMediaUrl;
                          setSubMediaUrl('');
                          if (removed) void cleanupDiscardedMediaUrl(removed);
                        }}
                        aria-label="Remove screenshot"
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-slate-500">
                    {sub?.status === 'pending'
                      ? 'Your submission is currently queued for review. You can edit it anytime before review.'
                      : 'Self-reported work requires reviewer approval before XP is credited.'}
                  </p>
                  <button
                    type="submit"
                    disabled={submittingWork || uploadingMedia || uploadingFile || subSummary.trim().length < 25}
                    className="campus-btn-primary min-h-[42px] px-5 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {submittingWork
                        ? 'Submitting...'
                        : sub?.status === 'pending'
                          ? 'Update Submission'
                          : 'Submit for Review'}
                    </span>
                  </button>
                </div>
              </form>
            ) : (
              <p className="text-sm text-rose-600 dark:text-rose-400">
                Submissions are closed because this quest&apos;s deadline has passed.
              </p>
            )}
          </section>
        )}

        {/* Share Completed Quest to Campus Feed */}
        {isCompleted && (
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-3 border-emerald-200/80 dark:border-emerald-900/50">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Share to Campus Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Post your takeaway so classmates can see what you built or solved.
                </p>
              </div>
              {sharedQuestIds.has(selectedQuest.id) && (
                <button
                  type="button"
                  onClick={onOpenFeed}
                  className="text-xs font-semibold text-[#2553FF] hover:underline"
                >
                  View in Feed
                </button>
              )}
            </div>

            {sharedQuestIds.has(selectedQuest.id) ? (
              <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium">
                Posted to your Campus Feed!
              </p>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={shareNote}
                  onChange={(e) => setShareNote(e.target.value)}
                  placeholder="Optional reflection — what was the coolest part?"
                  maxLength={280}
                  className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/12 dark:border-white/12 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/30"
                />
                <button
                  type="button"
                  disabled={sharingFeed}
                  onClick={() => void handleShareToFeed(selectedQuest)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{sharingFeed ? 'Posting...' : 'Share to Feed'}</span>
                </button>
              </div>
            )}
          </section>
        )}

        {/* Invite Classmate Modal */}
        {inviteOpen && (
          <div
            onClick={() => setInviteOpen(false)}
            className="fixed inset-0 z-50 h-[100dvh] bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-3xl bg-white dark:bg-[#131823] border border-slate-900/10 dark:border-white/10 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col animate-sheet-up pb-sheet-safe sm:pb-0"
            >
              <div className="sm:hidden w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mt-3 shrink-0" />
              <div className="px-5 py-3.5 sm:py-4 border-b border-slate-900/8 dark:border-white/8 flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-slate-900 dark:text-white">
                    Invite a classmate
                  </h3>
                  <p className="text-xs text-slate-500">
                    {myTeam
                      ? `Includes your team code (${myTeam.inviteCode})`
                      : 'Sends a direct quest notification'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  aria-label="Close modal"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 sm:p-5 space-y-3 flex-1 overflow-y-auto overscroll-contain-sheet">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={classmateQuery}
                    onChange={(e) => setClassmateQuery(e.target.value)}
                    placeholder="Search students by name or @username..."
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl text-[16px] sm:text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10 focus:outline-none"
                  />
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-slate-900/6 dark:divide-white/6">
                  {classmates
                    .filter((u) => {
                      const q = classmateQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        u.displayName.toLowerCase().includes(q) ||
                        u.username.toLowerCase().includes(q) ||
                        u.college.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 20)
                    .map((student) => {
                      const sent = invitedUids.has(student.uid);
                      return (
                        <div
                          key={student.uid}
                          className="py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={student.avatarUrl} name={student.displayName} size="sm" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {student.displayName}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                @{student.username}
                                {student.college ? ` · ${student.college}` : ''}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={sent}
                            onClick={() =>
                              void handleInviteClassmate(student, selectedQuest, myTeam?.inviteCode)
                            }
                            className={`min-h-[42px] sm:min-h-[34px] px-3.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer ${
                              sent
                                ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
                                : 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            }`}
                          >
                            {sent ? 'Invited' : 'Invite'}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // MAIN QUESTS WORKSPACE (DISCOVER / MY QUESTS / RANKINGS / ADMIN)
  // ============================================================================
  const activeCount = Object.values(participations).filter(
    (p) => p.status === 'joined' || p.status === 'in_progress' || p.status === 'submitted',
  ).length;
  const pendingAdminCount = adminSubmissions.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-5">
      {/* Editorial Header + Personal XP Progress */}
      <section className="campus-card rounded-[26px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FF5C35]">
              Campusly Quests
            </p>
            <h1 className="font-display text-2xl sm:text-[30px] font-bold text-[#0F172A] dark:text-white tracking-tight leading-tight">
              Challenges worth your evening
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Crack campus mysteries, ship tiny builds, team up across majors, and earn XP for real
              accomplishments.
            </p>
          </div>

          {/* Student XP Strip */}
          <div className="sm:min-w-[235px] rounded-2xl bg-[#F5F7FB] dark:bg-[#0B0F1A] border border-slate-900/[0.06] dark:border-white/[0.08] p-3.5 space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-display text-sm font-bold text-[#0F172A] dark:text-white tabular-nums">
                Level {xpProgress.level}
              </span>
              <span className="font-mono text-xs font-bold text-[#FF5C35] tabular-nums">
                {stats?.totalXp || 0} XP
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full campus-brand-gradient transition-all duration-300"
                style={{ width: `${xpProgress.percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>{stats?.completedCount || 0} completed</span>
              <span>{xpProgress.xpNeededForNext} XP to Lv.{xpProgress.level + 1}</span>
            </div>
          </div>
        </div>

        {/* Top Navigation Tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#EEF1F7] dark:bg-[#0B0F1A] rounded-2xl overflow-x-auto no-scrollbar border border-slate-900/[0.05] dark:border-white/[0.07]">
          {(
            [
              { id: 'discover', label: 'Discover' },
              { id: 'my_quests', label: activeCount > 0 ? `My Quests (${activeCount})` : 'My Quests' },
              { id: 'rankings', label: 'Rankings' },
              ...(isAdmin
                ? [
                    {
                      id: 'admin' as MainTab,
                      label:
                        pendingAdminCount > 0
                          ? `Admin Studio (${pendingAdminCount})`
                          : 'Admin Studio',
                    },
                  ]
                : []),
            ] as Array<{ id: MainTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMainTab(tab.id)}
              className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                mainTab === tab.id
                  ? 'bg-white dark:bg-[#1A2236] text-[#0F172A] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {loadError && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-800 dark:text-rose-200">
          {loadError}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 1: DISCOVER                                                      */}
      {/* ==================================================================== */}
      {mainTab === 'discover' && (
        <div className="space-y-5">
          {/* Featured Quest Spotlight */}
          {!loading && featuredQuest && categoryFilter === 'all' && !searchQuery && curationFilter === 'all' && (
            <section className="rounded-3xl bg-[#11131A] dark:bg-[#141B29] text-white p-5 sm:p-7 border border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span className="font-mono uppercase tracking-[0.14em] text-[#FF8552] font-semibold">
                  Featured Quest · {CATEGORY_META[featuredQuest.category].label}
                </span>
                <span className="font-mono font-bold text-[#FF8552] tabular-nums">
                  +{featuredQuest.xpReward} XP
                </span>
              </div>

              <div className="space-y-2 max-w-2xl">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
                  {featuredQuest.title}
                </h2>
                <p className="text-sm sm:text-[15px] text-slate-300 leading-relaxed">
                  {featuredQuest.tagline || featuredQuest.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 tabular-nums">
                  <span>{DIFFICULTY_LABEL[featuredQuest.difficulty]}</span>
                  <span>·</span>
                  <span>~{featuredQuest.estimatedMinutes} min</span>
                  {featuredQuest.stages.length > 0 && (
                    <>
                      <span>·</span>
                      <span>{featuredQuest.stages.length} interactive stages</span>
                    </>
                  )}
                  <span>·</span>
                  <span>{featuredQuest.participantsCount} joined</span>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedQuestId(featuredQuest.id)}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#F9632B] hover:bg-[#e8551f] text-white text-sm font-semibold transition-colors"
                >
                  {participations[featuredQuest.id]?.status === 'completed'
                    ? 'Review Completed Quest'
                    : participations[featuredQuest.id]
                      ? 'Continue Quest'
                      : 'Open Quest'}
                </button>
              </div>
            </section>
          )}

          {/* Search & Curation Filters */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search puzzles, builds, campus missions, mysteries..."
                  className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-2xl text-sm bg-white dark:bg-[#131924] border border-slate-900/10 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-[#2553FF]/30"
                />
              </div>

              <select
                value={curationFilter}
                onChange={(e) => setCurationFilter(e.target.value as CurationFilter)}
                aria-label="Filter quests"
                className="min-h-[42px] px-3.5 py-2 rounded-2xl text-sm font-medium bg-white dark:bg-[#131924] border border-slate-900/10 dark:border-white/10 focus:outline-none"
              >
                <option value="all">All Quests</option>
                <option value="recommended">Recommended for you</option>
                <option value="trending">Trending on campus</option>
                <option value="new">Newest</option>
                <option value="mystery">Mystery Quests</option>
                <option value="team">Team Quests</option>
                <option value="ending_soon">Ending Soon</option>
                <option value="completed">Completed by you</option>
              </select>
            </div>

            {/* Category Horizontal Rail */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                    : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-300 border-slate-900/10 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-[#1B2232]'
                }`}
              >
                All Categories
              </button>
              {(Object.keys(CATEGORY_META) as QuestCategory[]).map((catKey) => {
                const meta = CATEGORY_META[catKey];
                const Icon = meta.icon;
                const active = categoryFilter === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => setCategoryFilter(catKey)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                        : 'bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-300 border-slate-900/10 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-[#1B2232]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{meta.short}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quest Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="campus-card rounded-3xl p-5 h-52 animate-pulse bg-white/70 dark:bg-[#131823]"
                />
              ))}
            </div>
          ) : filteredQuests.length === 0 ? (
            <div className="campus-card rounded-3xl p-8 text-center space-y-2">
              <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                No quests match these filters
              </p>
              <p className="text-sm text-slate-500">
                Try switching categories or clearing your search query.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredQuests.map((quest) => {
                const meta = CATEGORY_META[quest.category];
                const Icon = meta.icon;
                const part = participations[quest.id];
                const deadlineText = formatDeadline(quest.deadline);

                return (
                  <article
                    key={quest.id}
                    onClick={() => setSelectedQuestId(quest.id)}
                    className="campus-card rounded-3xl p-5 flex flex-col justify-between gap-4 cursor-pointer hover:border-slate-900/20 dark:hover:border-white/20 transition-all group"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className={`font-semibold inline-flex items-center gap-1.5 ${meta.accent}`}>
                          <Icon className="w-3.5 h-3.5" />
                          {meta.label}
                        </span>
                        <span className="font-mono font-bold text-[#F9632B] tabular-nums">
                          +{quest.xpReward} XP
                        </span>
                      </div>

                      <div>
                        <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white group-hover:text-[#2553FF] dark:group-hover:text-[#7898FF] transition-colors">
                          {quest.title}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2 mt-1 leading-relaxed">
                          {quest.tagline || quest.description}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3 pt-3 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{DIFFICULTY_LABEL[quest.difficulty]}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {quest.estimatedMinutes}m
                        </span>
                        {quest.maxTeamSize > 1 && (
                          <>
                            <span>·</span>
                            <span>Team ({quest.minTeamSize}–{quest.maxTeamSize})</span>
                          </>
                        )}
                        {deadlineText && (
                          <>
                            <span>·</span>
                            <span className="text-[#F9632B] font-medium">{deadlineText}</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 tabular-nums">
                          {quest.participantsCount} joined · {quest.completionsCount} solved
                        </span>
                        <span
                          className={`font-semibold ${
                            part?.status === 'completed'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : part?.status === 'submitted'
                                ? 'text-amber-700 dark:text-amber-400'
                                : part && part.status !== 'saved'
                                  ? 'text-[#2553FF] dark:text-[#7898FF]'
                                  : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {part?.status === 'completed'
                            ? 'Completed'
                            : part?.status === 'submitted'
                              ? 'In Review'
                              : part?.status === 'saved'
                                ? 'Saved'
                                : part
                                  ? 'In Progress →'
                                  : 'Open →'}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: MY QUESTS, BADGES & FRIENDS' ACTIVITY                         */}
      {/* ==================================================================== */}
      {mainTab === 'my_quests' && (
        <div className="space-y-5">
          {/* Active & Saved */}
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Active & Saved Quests
            </h2>
            {Object.values(participations).filter((p) => p.status !== 'completed').length === 0 ? (
              <p className="text-sm text-slate-500">
                You haven&apos;t joined or saved any quests yet. Pick one from Discover to jump in.
              </p>
            ) : (
              <div className="divide-y divide-slate-900/6 dark:divide-white/8">
                {Object.values(participations)
                  .filter((p) => p.status !== 'completed')
                  .map((p) => {
                    const q = questsById.get(p.questId);
                    if (!q) return null;
                    return (
                      <div
                        key={p.questId}
                        onClick={() => setSelectedQuestId(q.id)}
                        className="py-3 flex items-center justify-between gap-3 cursor-pointer hover:opacity-85"
                      >
                        <div className="min-w-0">
                          <p className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                            {q.title}
                          </p>
                          <p className="text-xs text-slate-500">
                            {CATEGORY_META[q.category].label} · +{q.xpReward} XP ·{' '}
                            <span className="capitalize font-medium text-slate-700 dark:text-slate-300">
                              {p.status.replace('_', ' ')}
                            </span>
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-[#2553FF] shrink-0">
                          Continue →
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>

          {/* Badges Collection */}
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Earned Badges
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {stats?.badges.length || 0} unlocked
              </span>
            </div>
            {!stats || stats.badges.length === 0 ? (
              <p className="text-sm text-slate-500">
                Complete quests to unlock permanent badges on your profile.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {stats.badges.map((badge) => (
                  <div
                    key={`${badge.code}_${badge.questId}`}
                    className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-3.5 flex items-center gap-3 bg-[#F6F5F0]/70 dark:bg-[#0E131E]"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#F9632B]/14 text-[#F9632B] flex items-center justify-center shrink-0">
                      <Award className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
                        {badge.label}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {questsById.get(badge.questId)?.title || 'Quest achievement'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Completion History */}
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              XP & Completion History
            </h2>
            {xpHistory.length === 0 ? (
              <p className="text-sm text-slate-500">No completed quests recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-900/6 dark:divide-white/8">
                {xpHistory.map((entry) => {
                  const q = questsById.get(entry.questId);
                  return (
                    <div
                      key={entry.id}
                      onClick={() => q && setSelectedQuestId(q.id)}
                      className="py-3 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {q?.title || entry.questId}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatRelativeTime(entry.awardedAt)}
                          {entry.badgeLabel ? ` · Badge: ${entry.badgeLabel}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                        +{entry.xpAmount} XP
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Friends' Quest Progress */}
          <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Friends&apos; Quest Activity
            </h2>
            {friendsActivity.length === 0 ? (
              <p className="text-sm text-slate-500">
                Follow classmates on Campusly to see which quests they&apos;re tackling or finishing.
              </p>
            ) : (
              <div className="divide-y divide-slate-900/6 dark:divide-white/8">
                {friendsActivity.map((item, idx) => (
                  <div
                    key={`${item.userId}_${item.questId}_${idx}`}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(item.userId)}
                        className="shrink-0"
                      >
                        <Avatar src={item.avatarUrl} name={item.displayName} size="sm" />
                      </button>
                      <div className="min-w-0 text-sm">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(item.userId)}
                          className="font-semibold text-slate-900 dark:text-white hover:underline"
                        >
                          {item.displayName}
                        </button>{' '}
                        <span className="text-slate-600 dark:text-slate-400">
                          {item.status === 'completed'
                            ? 'completed'
                            : item.status === 'submitted'
                              ? 'submitted work for'
                              : 'started'}
                        </span>{' '}
                        <button
                          type="button"
                          onClick={() => setSelectedQuestId(item.questId)}
                          className="font-semibold text-[#2553FF] dark:text-[#7898FF] hover:underline"
                        >
                          {item.questTitle}
                        </button>
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 shrink-0">
                      {formatRelativeTime(item.updatedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: FAIR LEADERBOARD WITH PUBLIC OPT-OUT                          */}
      {/* ==================================================================== */}
      {mainTab === 'rankings' && (
        <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Campus Quest Rankings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Ranked strictly by real XP from solved puzzles and approved quest submissions.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#EAE7DF] dark:bg-[#0E131F] rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setLeaderboardWindow('weekly')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  leaderboardWindow === 'weekly'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Last 7 Days
              </button>
              <button
                type="button"
                onClick={() => setLeaderboardWindow('all_time')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  leaderboardWindow === 'all_time'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                All-Time
              </button>
            </div>
          </div>

          {/* Fair Opt-Out Control */}
          <div className="rounded-2xl bg-[#F6F5F0] dark:bg-[#0D121D] border border-slate-900/8 dark:border-white/8 px-4 py-3 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                Show me on public rankings
              </p>
              <p className="text-xs text-slate-500">
                Opt out anytime — you keep all your XP, levels, and badges privately.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={stats?.showOnLeaderboard !== false}
              disabled={togglingOptIn}
              onClick={() => void handleToggleLeaderboardOptIn()}
              className={`w-12 h-7 rounded-full transition-colors p-0.5 shrink-0 ${
                stats?.showOnLeaderboard !== false
                  ? 'bg-[#2553FF]'
                  : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                  stats?.showOnLeaderboard !== false ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {leaderboardLoading ? (
            <div className="space-y-2.5 animate-pulse">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800/60" />
              ))}
            </div>
          ) : leaderboard.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Trophy className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="font-display font-bold text-slate-900 dark:text-white">
                No rankings yet for this window
              </p>
              <p className="text-sm text-slate-500 max-w-md mx-auto">
                Be the first student on the board by solving a Mystery Quest or completing a Brain
                Rush challenge.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-900/6 dark:divide-white/8">
              {leaderboard.map((row, idx) => {
                const isMe = row.userId === profile?.uid;
                return (
                  <div
                    key={row.userId}
                    className={`py-3 px-2 rounded-xl flex items-center justify-between gap-3 ${
                      isMe ? 'bg-[#F9632B]/[0.07]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-sm font-bold text-slate-400 w-7 text-center tabular-nums shrink-0">
                        #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenProfile(row.userId)}
                        className="shrink-0"
                      >
                        <Avatar src={row.avatarUrl} name={row.displayName} size="sm" />
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(row.userId)}
                          className="text-sm font-bold text-slate-900 dark:text-white hover:underline truncate block"
                        >
                          {row.displayName} {isMe ? '(You)' : ''}
                        </button>
                        <p className="text-xs text-slate-500 truncate">
                          Lv.{row.level} · {row.completedCount}{' '}
                          {row.completedCount === 1 ? 'quest' : 'quests'}
                          {row.college ? ` · ${row.college}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#F9632B] tabular-nums shrink-0">
                      {row.xp} XP
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: ADMIN STUDIO (GATED BY PROTECTED profiles.is_admin)           */}
      {/* ==================================================================== */}
      {mainTab === 'admin' && isAdmin && (
        <section className="campus-card rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#2553FF]" />
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Quest Administration
              </h2>
            </div>

            <div className="flex items-center gap-1 p-1 bg-[#EAE7DF] dark:bg-[#0E131F] rounded-xl">
              <button
                type="button"
                onClick={() => setAdminSubTab('review')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  adminSubTab === 'review'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Review Queue ({pendingAdminCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!editingQuestId) resetStudioForm();
                  setAdminSubTab('studio');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  adminSubTab === 'studio'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                {editingQuestId ? 'Edit Quest' : 'Create Quest'}
              </button>
              <button
                type="button"
                onClick={() => setAdminSubTab('manage')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  adminSubTab === 'manage'
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                Manage ({quests.length})
              </button>
            </div>
          </div>

          {/* Review Queue */}
          {adminSubTab === 'review' && (
            <div className="space-y-4">
              {adminLoading ? (
                <p className="text-sm text-slate-500">Loading student submissions...</p>
              ) : adminSubmissions.length === 0 ? (
                <p className="text-sm text-slate-500">No quest submissions yet.</p>
              ) : (
                adminSubmissions.map((sub) => {
                  const q = questsById.get(sub.questId);
                  return (
                    <div
                      key={sub.id}
                      className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <Avatar
                            src={sub.authorAvatarUrl}
                            name={sub.authorDisplayName}
                            size="sm"
                          />
                          <div>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              {sub.authorDisplayName}{' '}
                              <span className="font-normal text-slate-500">
                                @{sub.authorUsername}
                              </span>
                            </p>
                            <p className="text-xs text-slate-500">
                              {q?.title || sub.questId} · {formatRelativeTime(sub.createdAt)}
                            </p>
                          </div>
                        </div>

                        <span
                          className={`text-xs font-semibold uppercase tracking-wide ${
                            sub.status === 'pending'
                              ? 'text-amber-600'
                              : sub.status === 'approved'
                                ? 'text-emerald-600'
                                : 'text-rose-600'
                          }`}
                        >
                          {sub.status}
                        </span>
                      </div>

                      <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                        {sub.summary}
                      </p>

                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        {isSafeUrl(sub.artifactUrl) && (
                          <a
                            href={sub.artifactUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#2553FF] hover:underline"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Artifact link</span>
                          </a>
                        )}
                        {isSafeUrl(sub.mediaUrl) && (
                          <a
                            href={sub.mediaUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#2553FF] hover:underline"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>View screenshot</span>
                          </a>
                        )}
                        {isSafeUrl(sub.fileUrl) && (
                          <a
                            href={sub.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-[#2553FF] hover:underline"
                          >
                            <FileUp className="w-3.5 h-3.5" />
                            <span>{sub.fileName || 'Attached file'}</span>
                          </a>
                        )}
                      </div>

                      {sub.status === 'pending' && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-900/6 dark:border-white/8">
                          <input
                            type="text"
                            value={reviewNotes[sub.id] || ''}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({ ...prev, [sub.id]: e.target.value }))
                            }
                            placeholder="Optional feedback for student..."
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={reviewingId === sub.id}
                              onClick={() => void handleReviewDecision(sub, 'approved')}
                              className="min-h-[36px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-40"
                            >
                              Approve (+{q?.xpReward || 0} XP)
                            </button>
                            <button
                              type="button"
                              disabled={reviewingId === sub.id}
                              onClick={() => void handleReviewDecision(sub, 'rejected')}
                              className="min-h-[36px] px-3.5 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-40"
                            >
                              Request revision
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Create / Edit Quest Studio */}
          {adminSubTab === 'studio' && (
            <form onSubmit={(e) => void handleSaveAdminQuest(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Quest Title</label>
                  <input
                    required
                    type="text"
                    value={qTitle}
                    onChange={(e) => setQTitle(e.target.value)}
                    placeholder="e.g. Build a 60-Minute Campus Utility"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Tagline</label>
                  <input
                    type="text"
                    value={qTagline}
                    onChange={(e) => setQTagline(e.target.value)}
                    placeholder="One crisp line that makes a student want to try it"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Description</label>
                  <textarea
                    required
                    rows={3}
                    value={qDescription}
                    onChange={(e) => setQDescription(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Category</label>
                  <select
                    value={qCategory}
                    onChange={(e) => setQCategory(e.target.value as QuestCategory)}
                    className="w-full px-3 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  >
                    {(Object.keys(CATEGORY_META) as QuestCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {CATEGORY_META[k].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Quest Type</label>
                  <select
                    value={qType}
                    onChange={(e) => setQType(e.target.value as QuestType)}
                    className="w-full px-3 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  >
                    {(Object.keys(QUEST_TYPE_LABEL) as QuestType[]).map((k) => (
                      <option key={k} value={k}>
                        {QUEST_TYPE_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Difficulty</label>
                  <select
                    value={qDifficulty}
                    onChange={(e) => setQDifficulty(e.target.value as QuestDifficulty)}
                    className="w-full px-3 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  >
                    <option value="starter">Starter</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                    <option value="legendary">Legendary</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Verification Mode</label>
                  <select
                    value={qSubmissionMode}
                    onChange={(e) => setQSubmissionMode(e.target.value as QuestSubmissionMode)}
                    className="w-full px-3 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  >
                    <option value="review">Reviewer-checked submission</option>
                    <option value="auto_puzzle">Server-verified puzzle stages</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">XP Reward</label>
                  <input
                    type="number"
                    min={10}
                    max={2000}
                    value={qXpReward}
                    onChange={(e) => setQXpReward(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Est. Minutes</label>
                  <input
                    type="number"
                    min={2}
                    max={600}
                    value={qEstimatedMinutes}
                    onChange={(e) => setQEstimatedMinutes(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Timed Sprint Limit (min, optional)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={180}
                    value={qTimeLimit}
                    onChange={(e) => setQTimeLimit(e.target.value)}
                    placeholder="Leave blank if untimed"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Deadline (optional)</label>
                  <input
                    type="datetime-local"
                    value={qDeadline}
                    onChange={(e) => setQDeadline(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Min / Max Team Size</label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={qMinTeam}
                      onChange={(e) => setQMinTeam(Number(e.target.value))}
                      className="w-1/2 px-3 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                    />
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={qMaxTeam}
                      onChange={(e) => setQMaxTeam(Number(e.target.value))}
                      className="w-1/2 px-3 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">Badge Label (optional)</label>
                  <input
                    type="text"
                    value={qBadgeLabel}
                    onChange={(e) => {
                      setQBadgeLabel(e.target.value);
                      setQBadgeCode(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '_')
                          .replace(/^_|_$/g, ''),
                      );
                    }}
                    placeholder="e.g. Cipher Breaker"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">
                    Instructions (one step per line)
                  </label>
                  <textarea
                    rows={3}
                    value={qInstructionsText}
                    onChange={(e) => setQInstructionsText(e.target.value)}
                    placeholder={'Step 1...\nStep 2...'}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#F6F5F0] dark:bg-[#0B0F18] border border-slate-900/10 dark:border-white/10"
                  />
                </div>
              </div>

              {/* Dynamic Puzzle Stages Builder */}
              {qSubmissionMode === 'auto_puzzle' && (
                <div className="space-y-3 pt-2 border-t border-slate-900/8 dark:border-white/8">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Puzzle Stages (answers stored server-side only)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setQStages((prev) => [
                          ...prev,
                          {
                            id: `s${prev.length + 1}`,
                            title: `Stage ${prev.length + 1}`,
                            prompt: '',
                            hint: '',
                            placeholder: '',
                            acceptedAnswersCsv: '',
                          },
                        ])
                      }
                      className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Stage</span>
                    </button>
                  </div>

                  {qStages.map((st, idx) => (
                    <div
                      key={st.id}
                      className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={st.title}
                          onChange={(e) =>
                            setQStages((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, title: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="Stage title"
                          className="flex-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#F6F5F0] dark:bg-[#0B0F18]"
                        />
                        <button
                          type="button"
                          onClick={() => setQStages((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={st.prompt}
                        onChange={(e) =>
                          setQStages((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, prompt: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Clue / riddle / code puzzle prompt..."
                        className="w-full px-3 py-2 rounded-xl text-xs bg-[#F6F5F0] dark:bg-[#0B0F18]"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={st.hint}
                          onChange={(e) =>
                            setQStages((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, hint: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="Optional hint"
                          className="px-3 py-1.5 rounded-xl text-xs bg-[#F6F5F0] dark:bg-[#0B0F18]"
                        />
                        <input
                          type="text"
                          value={st.acceptedAnswersCsv}
                          onChange={(e) =>
                            setQStages((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, acceptedAnswersCsv: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="Accepted answers (comma-separated)"
                          className="px-3 py-1.5 rounded-xl text-xs bg-[#F6F5F0] dark:bg-[#0B0F18]"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={qFeatured}
                  onChange={(e) => setQFeatured(e.target.checked)}
                />
                <span>Feature this quest at the top of Discover</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                {editingQuestId && (
                  <button
                    type="button"
                    onClick={resetStudioForm}
                    className="min-h-[40px] px-4 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold"
                  >
                    Cancel Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingQuest}
                  className="campus-btn-primary min-h-[40px] px-5 rounded-xl text-sm font-semibold disabled:opacity-40"
                >
                  {savingQuest
                    ? 'Saving...'
                    : editingQuestId
                      ? 'Save Changes'
                      : 'Publish Quest'}
                </button>
              </div>
            </form>
          )}

          {/* Manage Existing Quests */}
          {adminSubTab === 'manage' && (
            <div className="divide-y divide-slate-900/6 dark:divide-white/8">
              <AnimatePresence initial={false}>
                {quests.map((q) => (
                  <CollapsibleListItem key={q.id}>
                    <div className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {q.title}
                        </p>
                        <p className="text-xs text-slate-500">
                          {CATEGORY_META[q.category].label} · +{q.xpReward} XP ·{' '}
                          {q.participantsCount} joined · {q.completionsCount} completed
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAdminQuestId === q.id}
                          onClick={async () => {
                            if (busyAdminQuestId) return;
                            setBusyAdminQuestId(q.id);
                            try {
                              await adminToggleQuestFeatured(q.id, !q.isFeatured);
                              await loadAllQuestData();
                            } catch (err) {
                              showToast('err', err instanceof Error ? err.message : 'Update failed.');
                            } finally {
                              setBusyAdminQuestId(null);
                            }
                          }}
                          className={`min-h-[34px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 ${
                            q.isFeatured
                              ? 'border-[#F9632B]/40 bg-[#F9632B]/10 text-[#F9632B]'
                              : 'border-slate-900/10 dark:border-white/10 text-slate-500'
                          }`}
                        >
                          <Star className="w-3.5 h-3.5" />
                          <span>{q.isFeatured ? 'Featured' : 'Feature'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyAdminQuestId === q.id}
                          onClick={() => loadQuestIntoStudio(q)}
                          className="min-h-[34px] px-3 rounded-xl border border-slate-900/10 dark:border-white/10 text-xs font-semibold disabled:opacity-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyAdminQuestId === q.id}
                          onClick={async () => {
                            if (busyAdminQuestId) return;
                            setBusyAdminQuestId(q.id);
                            try {
                              await adminDeleteQuest(q.id);
                              setQuests((prev) => prev.filter((item) => item.id !== q.id));
                              showToast('ok', `Deleted "${q.title}".`);
                            } catch (err) {
                              showToast('err', err instanceof Error ? err.message : 'Delete failed.');
                            } finally {
                              setBusyAdminQuestId(null);
                            }
                          }}
                          aria-label={`Delete ${q.title}`}
                          className="min-h-[34px] px-2.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </CollapsibleListItem>
                ))}
              </AnimatePresence>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
