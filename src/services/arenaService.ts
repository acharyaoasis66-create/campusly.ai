import { supabase } from '../lib/supabase';

export type ArenaMode = 'hot_takes' | '2048' | 'blitz' | 'duel';

export interface ArenaTake {
  id: string;
  prompt: string;
  category: 'Campus Life' | 'Tech & Careers' | 'Dorm Debates' | 'Pop Culture';
  authorName: string;
  agreeVotes: number;
  capVotes: number;
  isCommunity?: boolean;
  createdAt?: string;
}

export interface ArenaStats {
  xp: number;
  dailyStreak: number;
  lastActiveDate: string; // YYYY-MM-DD
  takesVoted: number;
  mindReaderStreak: number;
  bestMindReaderStreak: number;
  best2048Score: number;
  best2048Tile: number;
  bestBlitzScore: number;
  bestBlitzStreak: number;
  duelWins: number;
  duelMatches: number;
  fastestReactionMs: number | null;
}

export interface ArenaRankInfo {
  title: string;
  nextTitle: string | null;
  minXp: number;
  nextXp: number;
  progressPct: number;
}

export interface BlitzQuestion {
  id: string;
  tag: 'Campus' | 'Speed Math' | 'Tech' | 'Word Dash' | 'Pop';
  prompt: string;
  options: string[];
  correctIndex: number;
}

const STATS_PREFIX = 'campusly_arena_stats_v1_';
const VOTES_PREFIX = 'campusly_arena_votes_v1_';
const CUSTOM_TAKES_KEY = 'campusly_arena_custom_takes_v1';

const RANK_TIERS: Array<{ title: string; minXp: number }> = [
  { title: 'Dorm Rookie', minXp: 0 },
  { title: 'Quad Contender', minXp: 150 },
  { title: 'Campus Ace', minXp: 450 },
  { title: 'Hackathon Pro', minXp: 950 },
  { title: "Dean's Legend", minXp: 1800 },
];

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayKey(): string {
  const now = new Date();
  now.setDate(now.getDate() - 1);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDefaultArenaStats(): ArenaStats {
  return {
    xp: 0,
    dailyStreak: 0,
    lastActiveDate: '',
    takesVoted: 0,
    mindReaderStreak: 0,
    bestMindReaderStreak: 0,
    best2048Score: 0,
    best2048Tile: 0,
    bestBlitzScore: 0,
    bestBlitzStreak: 0,
    duelWins: 0,
    duelMatches: 0,
    fastestReactionMs: null,
  };
}

export function loadArenaStats(uid: string): ArenaStats {
  try {
    const raw = localStorage.getItem(`${STATS_PREFIX}${uid}`);
    if (!raw) return getDefaultArenaStats();
    const parsed = JSON.parse(raw) as Partial<ArenaStats>;
    return {
      ...getDefaultArenaStats(),
      ...parsed,
    };
  } catch {
    return getDefaultArenaStats();
  }
}

export function saveArenaStats(uid: string, stats: ArenaStats): ArenaStats {
  try {
    localStorage.setItem(`${STATS_PREFIX}${uid}`, JSON.stringify(stats));
  } catch {
    // Ignore storage errors
  }
  return stats;
}

export function awardArenaProgress(
  uid: string,
  updater: (prev: ArenaStats) => Partial<ArenaStats>,
): ArenaStats {
  const prev = loadArenaStats(uid);
  const today = getTodayKey();
  const yesterday = getYesterdayKey();

  let dailyStreak = prev.dailyStreak;
  if (prev.lastActiveDate !== today) {
    dailyStreak = prev.lastActiveDate === yesterday ? prev.dailyStreak + 1 : 1;
  }

  const patch = updater(prev);
  const next: ArenaStats = {
    ...prev,
    ...patch,
    dailyStreak,
    lastActiveDate: today,
  };
  return saveArenaStats(uid, next);
}

export function getArenaRank(xp: number): ArenaRankInfo {
  let idx = 0;
  for (let i = 0; i < RANK_TIERS.length; i += 1) {
    if (xp >= RANK_TIERS[i].minXp) idx = i;
  }
  const current = RANK_TIERS[idx];
  const next = RANK_TIERS[idx + 1] ?? null;
  if (!next) {
    return {
      title: current.title,
      nextTitle: null,
      minXp: current.minXp,
      nextXp: current.minXp,
      progressPct: 100,
    };
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const progressPct = Math.min(100, Math.max(0, Math.round(((xp - current.minXp) / span) * 100)));
  return {
    title: current.title,
    nextTitle: next.title,
    minXp: current.minXp,
    nextXp: next.minXp,
    progressPct,
  };
}

// Curated starter deck of campus hot takes with realistic initial community tallies
export const SEED_HOT_TAKES: ArenaTake[] = [
  {
    id: 'take_8am_trap',
    prompt: '8:00 AM lectures should automatically count as extra credit for showing up.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 184,
    capVotes: 38,
  },
  {
    id: 'take_group_projects',
    prompt: 'Doing a group project alone at 2 AM is actually less stressful than chasing 4 teammates.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 162,
    capVotes: 54,
  },
  {
    id: 'take_iced_coffee',
    prompt: 'Iced coffee tastes noticeably better during winter exam week than in July.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 141,
    capVotes: 89,
  },
  {
    id: 'take_dsa_interviews',
    prompt: 'Memorizing 150 LeetCode problems barely predicts how good someone is on a real product team.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 196,
    capVotes: 44,
  },
  {
    id: 'take_library_floors',
    prompt: 'The top floor of the library is strictly for panicked typing, zero whispering allowed.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 173,
    capVotes: 29,
  },
  {
    id: 'take_hostel_maggi',
    prompt: 'Midnight noodles with roommates taste better than any restaurant meal under $25.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 168,
    capVotes: 61,
  },
  {
    id: 'take_dark_mode',
    prompt: 'Anyone using Light Mode in an IDE after midnight should have their commit privileges paused.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 155,
    capVotes: 77,
  },
  {
    id: 'take_attendance',
    prompt: 'Mandatory 75% attendance hurts self-learners more than it helps distracted students.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 204,
    capVotes: 36,
  },
  {
    id: 'take_hackathons',
    prompt: 'Free pizza and hoodies are half the reason people sign up for 36-hour hackathons.',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 149,
    capVotes: 83,
  },
  {
    id: 'take_slides_pdf',
    prompt: 'Professors who ban laptops and still read word-for-word off slides are testing our patience.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 211,
    capVotes: 27,
  },
  {
    id: 'take_pineapple_pizza',
    prompt: 'Pineapple on late-night fest pizza is completely valid and people just hate fun.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 88,
    capVotes: 134,
  },
  {
    id: 'take_voice_notes',
    prompt: 'Sending a 4-minute voice note instead of 2 sentences of text should be a campus felony.',
    category: 'Pop Culture',
    authorName: 'Campus Pulse',
    agreeVotes: 171,
    capVotes: 58,
  },
  {
    id: 'take_tabs_open',
    prompt: 'Having 47 browser tabs open during finals week is a legitimate productivity system.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 159,
    capVotes: 64,
  },
  {
    id: 'take_ai_notes',
    prompt: 'Clean handwritten cheat-sheets still beat passive PDF highlighting before an exam.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 166,
    capVotes: 51,
  },
  {
    id: 'take_startup_idea',
    prompt: 'Every CS sophomore goes through a phase of pitching a "campus rideshare or food app."',
    category: 'Tech & Careers',
    authorName: 'Campus Pulse',
    agreeVotes: 192,
    capVotes: 31,
  },
  {
    id: 'take_spotify_wrapped',
    prompt: 'Studying with video game soundtracks beats lo-fi hip hop when a deadline is under 3 hours away.',
    category: 'Pop Culture',
    authorName: 'Campus Pulse',
    agreeVotes: 132,
    capVotes: 91,
  },
  {
    id: 'take_canteen_chai',
    prompt: 'Canteen chai/coffee tastes 10x better right after surviving a brutal viva or lab exam.',
    category: 'Dorm Debates',
    authorName: 'Campus Pulse',
    agreeVotes: 205,
    capVotes: 19,
  },
  {
    id: 'take_friday_classes',
    prompt: 'Friday classes after 2 PM are basically attendance-only ghost towns.',
    category: 'Campus Life',
    authorName: 'Campus Pulse',
    agreeVotes: 198,
    capVotes: 26,
  },
];

export type TakeChoice = 'agree' | 'cap';

export function loadUserTakeVotes(uid: string): Record<string, TakeChoice> {
  try {
    const raw = localStorage.getItem(`${VOTES_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as Record<string, TakeChoice>) : {};
  } catch {
    return {};
  }
}

export function saveUserTakeVote(uid: string, takeId: string, choice: TakeChoice): Record<string, TakeChoice> {
  const existing = loadUserTakeVotes(uid);
  const next = { ...existing, [takeId]: choice };
  try {
    localStorage.setItem(`${VOTES_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function loadCustomTakes(): ArenaTake[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TAKES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ArenaTake[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomTake(take: ArenaTake): ArenaTake[] {
  const existing = loadCustomTakes();
  const next = [take, ...existing.filter((t) => t.id !== take.id)].slice(0, 40);
  try {
    localStorage.setItem(CUSTOM_TAKES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function getAllHotTakes(): ArenaTake[] {
  const custom = loadCustomTakes();
  return [...custom, ...SEED_HOT_TAKES];
}

export function getDailyFeaturedTake(): ArenaTake {
  const takes = SEED_HOT_TAKES;
  const now = new Date();
  const daySeed = now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate();
  return takes[daySeed % takes.length];
}

// Subscribe to live Arena online presence + community Hot Take drops/votes via Supabase Realtime
export function subscribeArenaPresenceAndPulse(input: {
  uid: string;
  displayName: string;
  onOnlineCount: (count: number) => void;
  onRemoteTakeAdded?: (take: ArenaTake) => void;
  onRemoteTakeVote?: (payload: { takeId: string; choice: TakeChoice }) => void;
}) {
  const channel = supabase.channel('campusly_arena_live_v1', {
    config: { presence: { key: input.uid } },
  });

  channel
    .on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const count = Object.keys(state).length;
      input.onOnlineCount(Math.max(1, count));
    })
    .on('broadcast', { event: 'take_added' }, ({ payload }) => {
      if (payload && typeof payload === 'object' && 'id' in payload && 'prompt' in payload) {
        input.onRemoteTakeAdded?.(payload as ArenaTake);
      }
    })
    .on('broadcast', { event: 'take_voted' }, ({ payload }) => {
      if (
        payload &&
        typeof payload === 'object' &&
        typeof (payload as { takeId?: unknown }).takeId === 'string' &&
        ((payload as { choice?: unknown }).choice === 'agree' ||
          (payload as { choice?: unknown }).choice === 'cap')
      ) {
        input.onRemoteTakeVote?.(payload as { takeId: string; choice: TakeChoice });
      }
    })
    .subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          uid: input.uid,
          name: input.displayName,
          joinedAt: Date.now(),
        });
      }
    });

  return {
    broadcastTakeAdded: (take: ArenaTake) => {
      void channel.send({ type: 'broadcast', event: 'take_added', payload: take });
    },
    broadcastTakeVote: (takeId: string, choice: TakeChoice) => {
      void channel.send({ type: 'broadcast', event: 'take_voted', payload: { takeId, choice } });
    },
    unsubscribe: () => {
      void supabase.removeChannel(channel);
    },
  };
}

// Curated Trivia Bank + Procedural Math & Word Dash Generator for 60s Fever Blitz
const TRIVIA_BANK: BlitzQuestion[] = [
  {
    id: 'tr_1',
    tag: 'Tech',
    prompt: 'Which HTTP status code means "Too Many Requests"?',
    options: ['403', '429', '502', '418'],
    correctIndex: 1,
  },
  {
    id: 'tr_2',
    tag: 'Tech',
    prompt: 'What is the average time complexity of lookup in a hash table?',
    options: ['O(n)', 'O(log n)', 'O(1)', 'O(n log n)'],
    correctIndex: 2,
  },
  {
    id: 'tr_3',
    tag: 'Tech',
    prompt: 'Which Git command safely combines another branch into your current branch?',
    options: ['git stash', 'git merge', 'git cherry', 'git blame'],
    correctIndex: 1,
  },
  {
    id: 'tr_4',
    tag: 'Campus',
    prompt: 'In the Pomodoro technique, how long is one classic focus sprint?',
    options: ['15 minutes', '25 minutes', '40 minutes', '50 minutes'],
    correctIndex: 1,
  },
  {
    id: 'tr_5',
    tag: 'Tech',
    prompt: 'Which data structure follows LIFO (Last In, First Out)?',
    options: ['Queue', 'Stack', 'Heap', 'Trie'],
    correctIndex: 1,
  },
  {
    id: 'tr_6',
    tag: 'Pop',
    prompt: 'Which planet in our solar system has the shortest day (~10 hours)?',
    options: ['Mars', 'Mercury', 'Jupiter', 'Neptune'],
    correctIndex: 2,
  },
  {
    id: 'tr_7',
    tag: 'Tech',
    prompt: 'What does CSS stand for?',
    options: [
      'Creative Style Syntax',
      'Cascading Style Sheets',
      'Computed Screen System',
      'Component Style Schema',
    ],
    correctIndex: 1,
  },
  {
    id: 'tr_8',
    tag: 'Campus',
    prompt: 'Which sleep stage is most tied to consolidating newly studied memories?',
    options: ['Micro-nap', 'REM & Deep Slow-Wave', 'Light Doze', 'Stage 1 only'],
    correctIndex: 1,
  },
  {
    id: 'tr_9',
    tag: 'Tech',
    prompt: 'Which port number is standard for HTTPS traffic?',
    options: ['22', '80', '443', '3000'],
    correctIndex: 2,
  },
  {
    id: 'tr_10',
    tag: 'Pop',
    prompt: 'How many keys are on a standard full-size concert piano?',
    options: ['76', '84', '88', '92'],
    correctIndex: 2,
  },
  {
    id: 'tr_11',
    tag: 'Tech',
    prompt: 'Which sorting algorithm has O(n log n) worst-case guaranteed time?',
    options: ['Quick Sort', 'Bubble Sort', 'Merge Sort', 'Insertion Sort'],
    correctIndex: 2,
  },
  {
    id: 'tr_12',
    tag: 'Campus',
    prompt: 'What study method forces recall by testing yourself before checking notes?',
    options: ['Active Recall', 'Color Coding', 'Skim Looping', 'Passive Audio'],
    correctIndex: 0,
  },
  {
    id: 'tr_13',
    tag: 'Tech',
    prompt: 'In TypeScript, which keyword defines a strict set of named union values?',
    options: ['struct', 'enum', 'package', 'trait'],
    correctIndex: 1,
  },
  {
    id: 'tr_14',
    tag: 'Pop',
    prompt: 'What is the chemical symbol for Gold?',
    options: ['Ag', 'Gd', 'Au', 'Go'],
    correctIndex: 2,
  },
  {
    id: 'tr_15',
    tag: 'Tech',
    prompt: 'Which command checks disk usage cleanly on Linux?',
    options: ['df -h', 'chmod 777', 'grep -r', 'curl -I'],
    correctIndex: 0,
  },
  {
    id: 'tr_16',
    tag: 'Pop',
    prompt: 'Which country invented espresso machines in 1884?',
    options: ['France', 'Italy', 'Colombia', 'Austria'],
    correctIndex: 1,
  },
  {
    id: 'tr_17',
    tag: 'Tech',
    prompt: 'In binary, what decimal value is 10110?',
    options: ['18', '20', '22', '26'],
    correctIndex: 2,
  },
  {
    id: 'tr_18',
    tag: 'Campus',
    prompt: 'What does GPA stand for?',
    options: [
      'General Placement Average',
      'Grade Point Average',
      'Guided Performance Assessment',
      'Graduate Progress Audit',
    ],
    correctIndex: 1,
  },
];

const SCRAMBLE_WORDS = [
  { word: 'COFFEE', clue: 'Morning exam fuel' },
  { word: 'CAMPUS', clue: 'Where quads & dorms live' },
  { word: 'PYTHON', clue: 'Popular snake & language' },
  { word: 'STREAK', clue: 'Don’t break it daily' },
  { word: 'INTERN', clue: 'Summer tech role' },
  { word: 'BINARY', clue: 'Just 0s and 1s' },
  { word: 'SERVER', clue: 'Handles API requests' },
  { word: 'THESIS', clue: 'Final research paper' },
  { word: 'DEGREE', clue: 'Earned at graduation' },
  { word: 'PUZZLE', clue: 'Brain teaser challenge' },
  { word: 'SOCKET', clue: 'Real-time network bridge' },
  { word: 'MEMORY', clue: 'RAM holds this fast' },
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function makeMathQuestion(index: number): BlitzQuestion {
  const mode = index % 3;
  let a = 0;
  let b = 0;
  let answer = 0;
  let op = '+';

  if (mode === 0) {
    a = 12 + Math.floor(Math.random() * 48);
    b = 11 + Math.floor(Math.random() * 39);
    answer = a + b;
    op = '+';
  } else if (mode === 1) {
    a = 45 + Math.floor(Math.random() * 55);
    b = 12 + Math.floor(Math.random() * 33);
    answer = a - b;
    op = '−';
  } else {
    a = 6 + Math.floor(Math.random() * 11);
    b = 4 + Math.floor(Math.random() * 9);
    answer = a * b;
    op = '×';
  }

  const distractors = new Set<number>([answer]);
  const offsets = [-10, -4, -2, -1, 1, 2, 4, 6, 10];
  while (distractors.size < 4) {
    const delta = offsets[Math.floor(Math.random() * offsets.length)];
    const candidate = Math.max(1, answer + delta);
    distractors.add(candidate);
  }
  const options = shuffleArray(Array.from(distractors).map(String));
  return {
    id: `math_${Date.now()}_${index}`,
    tag: 'Speed Math',
    prompt: `Quick solve: ${a} ${op} ${b} = ?`,
    options,
    correctIndex: options.indexOf(String(answer)),
  };
}

function makeWordQuestion(index: number): BlitzQuestion {
  const picked = SCRAMBLE_WORDS[Math.floor(Math.random() * SCRAMBLE_WORDS.length)];
  let scrambled = picked.word;
  for (let tries = 0; tries < 5 && scrambled === picked.word; tries += 1) {
    scrambled = shuffleArray(picked.word.split('')).join('');
  }
  const others = shuffleArray(SCRAMBLE_WORDS.filter((w) => w.word !== picked.word))
    .slice(0, 3)
    .map((w) => w.word);
  const options = shuffleArray([picked.word, ...others]);
  return {
    id: `word_${Date.now()}_${index}`,
    tag: 'Word Dash',
    prompt: `Unscramble "${scrambled}" (${picked.clue})`,
    options,
    correctIndex: options.indexOf(picked.word),
  };
}

export function generateBlitzDeck(count = 36): BlitzQuestion[] {
  const shuffledTrivia = shuffleArray(TRIVIA_BANK);
  const deck: BlitzQuestion[] = [];
  let triviaIdx = 0;

  for (let i = 0; i < count; i += 1) {
    const kind = i % 3;
    if (kind === 0 && triviaIdx < shuffledTrivia.length) {
      deck.push(shuffledTrivia[triviaIdx]);
      triviaIdx += 1;
    } else if (kind === 1) {
      deck.push(makeMathQuestion(i));
    } else {
      deck.push(makeWordQuestion(i));
    }
  }
  return deck;
}
