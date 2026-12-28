import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { playFlipSfx } from '../../../lib/flipAudio';
import { hapticTap } from '../../../lib/haptics';
import { FlipGameShell, type ShellPhase } from '../FlipGameShell';
import { getFlipGameBest, saveFlipGameBest, type FlipGameDef } from '../flipGameCatalog';
import type { ChaosCardCommonProps } from '../FlipChaosCards';

interface EngineProps extends ChaosCardCommonProps {
  game: FlipGameDef;
}

export function FlipWordTriviaGames(props: EngineProps) {
  switch (props.game.variant) {
    case 'word_guess_5':
      return <WordleEngine {...props} wordLen={5} maxTries={6} />;
    case 'word_guess_4':
      return <WordleEngine {...props} wordLen={4} maxTries={5} />;
    case 'hangman_arcade':
      return <HangmanGame {...props} />;
    case 'anagram_blitz':
      return <AnagramBlitzGame {...props} />;
    case 'typing_turbo':
      return <TypingTurboGame {...props} />;
    default:
      return <CuratedQuizEngine {...props} />;
  }
}

// WORDLE 4 & 5
const WORDS_5 = ['SPARK', 'CRANE', 'FLAME', 'ORBIT', 'PULSE', 'BRAVE', 'CLOUD', 'QUEST', 'SOLAR', 'DELTA', 'DRIFT', 'SWIFT'];
const WORDS_4 = ['FIRE', 'NODE', 'BYTE', 'JUMP', 'STAR', 'MIND', 'CODE', 'WAVE', 'APEX', 'NEON'];
const KB_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];

function WordleEngine({
  game,
  isActive,
  onReward,
  onNextCard,
  onGameActiveChange,
  wordLen,
  maxTries,
}: EngineProps & { wordLen: number; maxTries: number }) {
  const bank = wordLen === 4 ? WORDS_4 : WORDS_5;
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [target, setTarget] = useState(bank[0]);
  const [guesses, setGuesses] = useState<string[]>([]);
  const [curr, setCurr] = useState('');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setTarget(bank[Math.floor(Math.random() * bank.length)]);
    setGuesses([]);
    setCurr('');
    setScore(0);
    setPhase('playing');
  };

  const pressKey = useCallback((k: string) => {
    if (phase !== 'playing') return;
    if (k === 'DEL') {
      setCurr((c) => c.slice(0, -1));
      return;
    }
    if (k === 'GO') {
      if (curr.length !== wordLen) return;
      const next = [...guesses, curr];
      setGuesses(next);
      setCurr('');
      if (curr === target) {
        const pts = (maxTries - next.length + 1) * 35;
        setScore(pts);
        setBest(saveFlipGameBest(game.id, pts));
        setPhase('over');
        playFlipSfx('win');
        onReward(`${game.title} Solved!`, 55);
      } else if (next.length >= maxTries) {
        playFlipSfx('fail');
        setPhase('over');
      } else {
        playFlipSfx('pop');
      }
      return;
    }
    if (curr.length < wordLen) {
      setCurr((c) => c + k);
      playFlipSfx('tick');
    }
  }, [phase, curr, wordLen, guesses, target, maxTries, game.id, game.title, onReward]);

  useEffect(() => {
    if (!isActive || phase !== 'playing') return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Backspace') {
        e.preventDefault();
        pressKey('DEL');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        pressKey('GO');
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        pressKey(e.key.toUpperCase());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, phase, pressKey]);

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Guess ${guesses.length + 1}/${maxTries}`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overSubtitle={`Word was ${target} · Best: ${best}`}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-3 gap-2">
        <div className="space-y-1.5 flip-3d-board p-2.5 rounded-2xl bg-black/40 border border-white/15">
          {Array.from({ length: maxTries }, (_, r) => {
            const word = guesses[r] ?? (r === guesses.length ? curr : '');
            const locked = r < guesses.length;
            return (
              <div key={r} className="flex gap-1.5 justify-center">
                {Array.from({ length: wordLen }, (_, c) => {
                  const ch = word[c] || '';
                  const exact = locked && target[c] === ch;
                  const present = locked && !exact && ch && target.includes(ch);
                  return (
                    <div
                      key={c}
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border font-mono text-base font-black flex items-center justify-center flip-3d-key ${
                        exact
                          ? 'bg-emerald-500 border-emerald-400 text-[#052E16]'
                          : present
                            ? 'bg-amber-400 border-amber-300 text-[#1F1300]'
                            : locked
                              ? 'bg-white/10 border-white/15 text-white/60'
                              : 'bg-white/8 border-white/25 text-white'
                      }`}
                    >
                      {ch}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="w-full space-y-1">
          {KB_ROWS.map((row, ri) => (
            <div key={row} className="flex justify-center gap-1">
              {ri === 2 && (
                <button
                  type="button"
                  onClick={() => pressKey('GO')}
                  className="px-2.5 h-9 rounded-lg bg-[#FF5C35] text-white text-[11px] font-black cursor-pointer flip-3d-key flip-3d-key-accent"
                >
                  GO
                </button>
              )}
              {row.split('').map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => pressKey(ch)}
                  className="w-7 sm:w-8 h-9 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold cursor-pointer flip-3d-key"
                >
                  {ch}
                </button>
              ))}
              {ri === 2 && (
                <button
                  type="button"
                  onClick={() => pressKey('DEL')}
                  className="px-2 h-9 rounded-lg bg-white/20 text-white text-[11px] font-black cursor-pointer flip-3d-key"
                >
                  ⌫
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </FlipGameShell>
  );
}

// HANGMAN ARCADE
const HANG_WORDS = ['CAMPUS', 'GALAXY', 'PYTHON', 'ROCKET', 'COFFEE', 'GUITAR', 'PLANET', 'SYNTAX', 'TROPHY'];

function HangmanGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [word, setWord] = useState('CAMPUS');
  const [guessed, setGuessed] = useState<Set<string>>(new Set());
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const wrongCount = [...guessed].filter((l) => !word.includes(l)).length;
  const start = () => {
    setWord(HANG_WORDS[Math.floor(Math.random() * HANG_WORDS.length)]);
    setGuessed(new Set());
    setScore(0);
    setPhase('playing');
  };

  const pickLetter = (ch: string) => {
    if (phase !== 'playing' || guessed.has(ch)) return;
    const next = new Set(guessed);
    next.add(ch);
    setGuessed(next);
    if (word.includes(ch)) {
      playFlipSfx('match');
      if (word.split('').every((c) => next.has(c))) {
        const pts = Math.max(30, 120 - wrongCount * 15);
        setScore(pts);
        setBest(saveFlipGameBest(game.id, pts));
        setPhase('over');
        playFlipSfx('win');
        onReward('HangMan Saved!', 50);
      }
    } else {
      playFlipSfx('fail');
      if (wrongCount + 1 >= 6) {
        setPhase('over');
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Misses ${wrongCount}/6`}
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overSubtitle={`Word: ${word}`}
    >
      <div className="flex-1 flex flex-col items-center justify-between p-4 gap-3">
        <div className="text-center space-y-2 pt-2">
          <div className="text-4xl">{['🙂', '😐', '😬', '😰', '😱', '💀', '💥'][wrongCount]}</div>
          <p className="font-mono text-3xl font-black tracking-[0.25em] text-white">
            {word.split('').map((c) => (guessed.has(c) ? c : '_')).join('')}
          </p>
        </div>

        <div className="grid grid-cols-7 gap-1.5 w-full max-w-[310px] flip-3d-board p-2.5 rounded-2xl bg-black/40 border border-white/15">
          {'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((ch) => {
            const used = guessed.has(ch);
            const hit = used && word.includes(ch);
            return (
              <button
                key={ch}
                type="button"
                disabled={used}
                onClick={() => pickLetter(ch)}
                className={`h-9 rounded-lg font-mono text-xs font-black cursor-pointer flip-3d-key ${
                  hit
                    ? 'bg-emerald-500 text-[#052E16]'
                    : used
                      ? 'bg-rose-500/35 text-white/35'
                      : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                {ch}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}

// ANAGRAM BLITZ
const ANAGRAMS = ['PLANET', 'CODING', 'STREAM', 'ORANGE', 'BRIGHT', 'GUITAR', 'MARKET', 'CASTLE', 'ENERGY'];

function AnagramBlitzGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [target, setTarget] = useState('PLANET');
  const [tiles, setTiles] = useState<string[]>([]);
  const [pickedIdx, setPickedIdx] = useState<number[]>([]);
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const loadWord = () => {
    const w = ANAGRAMS[Math.floor(Math.random() * ANAGRAMS.length)];
    setTarget(w);
    setTiles(w.split('').sort(() => Math.random() - 0.5));
    setPickedIdx([]);
  };

  const start = () => {
    setScore(0);
    loadWord();
    setPhase('playing');
  };

  const tapTile = (i: number) => {
    if (phase !== 'playing' || pickedIdx.includes(i)) return;
    const next = [...pickedIdx, i];
    setPickedIdx(next);
    playFlipSfx('tick');
    if (next.length === tiles.length) {
      const built = next.map((idx) => tiles[idx]).join('');
      if (built === target) {
        const ns = score + 40;
        setScore(ns);
        setBest(saveFlipGameBest(game.id, ns));
        playFlipSfx('win');
        onReward(`Anagram Solved!`, 40);
        loadWord();
      } else {
        playFlipSfx('fail');
        setPickedIdx([]);
      }
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText="Tap letters in order to unscramble"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-6">
        <div className="min-h-[52px] px-5 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center font-mono text-2xl font-black tracking-[0.25em] text-white">
          {pickedIdx.map((i) => tiles[i]).join('') || '...'}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {tiles.map((ch, i) => (
            <button
              key={i}
              type="button"
              disabled={pickedIdx.includes(i)}
              onClick={() => tapTile(i)}
              className={`w-12 h-12 rounded-2xl font-mono text-lg font-black cursor-pointer flip-3d-key ${
                pickedIdx.includes(i)
                  ? 'bg-white/5 text-white/20'
                  : 'bg-white text-[#0F172A] flip-3d-key-light'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setPickedIdx([])}
          className="min-h-[40px] px-4 rounded-full bg-white/12 text-xs font-bold text-white cursor-pointer"
        >
          Clear Letters
        </button>
      </div>
    </FlipGameShell>
  );
}

// KEYSTROKE TURBO
const TYPE_PROMPTS = [
  'ship clean code at midnight',
  'coffee fuels every deadline',
  'neon lights across the quad',
  'turbo drift past every rival',
];

function TypingTurboGame({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [prompt, setPrompt] = useState(TYPE_PROMPTS[0]);
  const [typed, setTyped] = useState('');
  const [startMs, setStartMs] = useState(0);
  const [wpm, setWpm] = useState(0);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));

  const start = () => {
    setPrompt(TYPE_PROMPTS[Math.floor(Math.random() * TYPE_PROMPTS.length)]);
    setTyped('');
    setStartMs(performance.now());
    setWpm(0);
    setPhase('playing');
  };

  const onType = (val: string) => {
    if (phase !== 'playing') return;
    setTyped(val);
    if (val.trim().toLowerCase() === prompt) {
      const mins = Math.max(0.02, (performance.now() - startMs) / 60000);
      const calcWpm = Math.round(prompt.split(' ').length / mins);
      setWpm(calcWpm);
      setBest(saveFlipGameBest(game.id, calcWpm));
      setPhase('over');
      playFlipSfx('win');
      onReward(`${calcWpm} WPM Turbo!`, Math.min(70, Math.max(20, Math.floor(calcWpm / 2))));
    }
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={wpm}
      best={best}
      statusText="Type the phrase exactly!"
      isActive={isActive}
      onStart={start}
      onExit={() => setPhase('idle')}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
      overTitle="Speed Run Complete!"
      overSubtitle={`${wpm} WPM · Best: ${best} WPM`}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-5 text-center">
        <p className="font-mono text-xl font-black text-white leading-relaxed">{prompt}</p>
        <input
          type="text"
          value={typed}
          onChange={(e) => onType(e.target.value)}
          placeholder="Start typing..."
          autoFocus
          className="w-full max-w-[310px] min-h-[48px] px-4 rounded-2xl bg-black/40 border border-white/25 text-white font-mono text-sm focus:outline-none focus:border-white"
        />
      </div>
    </FlipGameShell>
  );
}

// CURATED QUIZ & WORD KNOWLEDGE ENGINE (COVERS 17 DISTINCT TRIVIA & WORD DECKS)
interface QuizQ {
  q: string;
  opts: string[];
  a: number;
}

const QUIZ_BANKS: Record<string, QuizQ[]> = {
  vowel_drop: [
    { q: 'Reconstruct: CMPTNG', opts: ['Computing', 'Competing', 'Camping', 'Counting'], a: 0 },
    { q: 'Reconstruct: LBRRY', opts: ['Liberty', 'Library', 'Lobby', 'Labyrinth'], a: 1 },
    { q: 'Reconstruct: LGRTHM', opts: ['Logarithm', 'Algorithm', 'Lightroom', 'Longterm'], a: 1 },
    { q: 'Reconstruct: PRJCTR', opts: ['Protector', 'Projector', 'Practitioner', 'Predictor'], a: 1 },
    { q: 'Reconstruct: NVRSTY', opts: ['Nursery', 'University', 'Anniversary', 'Adversity'], a: 1 },
  ],
  word_chain: [
    { q: 'COLD → ____ → CORD → CARD', opts: ['SOLD', 'BOLD', 'GOLD', 'FOLD'], a: 2 },
    { q: 'HEAD → HEAL → ____ → TELL', opts: ['TEAL', 'REAL', 'MEAL', 'HELL'], a: 0 },
    { q: 'LOVE → ____ → DIVE → FIVE', opts: ['LIVE', 'DOVE', 'HIVE', 'WOVE'], a: 0 },
    { q: 'DARK → BARK → ____ → BARN', opts: ['PARK', 'MARK', 'BORN', 'BARE'], a: 3 },
    { q: 'WARM → ____ → WORD → WORN', opts: ['WARD', 'WORM', 'FARM', 'WORK'], a: 1 },
  ],
  vocab_duel: [
    { q: 'Sharpest synonym for EPHEMERAL:', opts: ['Fleeting', 'Heavy', 'Ancient', 'Loud'], a: 0 },
    { q: 'Sharpest synonym for UBIQUITOUS:', opts: ['Secret', 'Everywhere', 'Fragile', 'Rare'], a: 1 },
    { q: 'Sharpest synonym for CANDOR:', opts: ['Deceit', 'Silence', 'Frankness', 'Pride'], a: 2 },
    { q: 'Sharpest synonym for RESILIENT:', opts: ['Brittle', 'Adaptable', 'Lazy', 'Stiff'], a: 1 },
    { q: 'Sharpest synonym for PRAGMATIC:', opts: ['Dramatic', 'Practical', 'Vague', 'Dreamy'], a: 1 },
  ],
  emoji_cinema: [
    { q: '🦁👑🌅 — Guess the movie:', opts: ['Jungle Book', 'The Lion King', 'Madagascar', 'Tarzan'], a: 1 },
    { q: '🕷️🧑🕸️🗽 — Guess the movie:', opts: ['Spider-Man', 'Ant-Man', 'Venom', 'Matrix'], a: 0 },
    { q: '🚀🕳️⏳🪐 — Guess the movie:', opts: ['Gravity', 'Arrival', 'Interstellar', 'Dune'], a: 2 },
    { q: '🚢🧊💔🎻 — Guess the movie:', opts: ['Inception', 'Titanic', 'Jaws', 'Cast Away'], a: 1 },
    { q: '🐼🥋🥟 — Guess the movie:', opts: ['Mulan', 'Kung Fu Panda', 'Turning Red', 'Spirit'], a: 1 },
  ],
  spelling_bee: [
    { q: 'Pick the TRUE spelling:', opts: ['Definately', 'Definitely', 'Definitly', 'Definatly'], a: 1 },
    { q: 'Pick the TRUE spelling:', opts: ['Accommodate', 'Acommodate', 'Accomodate', 'Acomodate'], a: 0 },
    { q: 'Pick the TRUE spelling:', opts: ['Seperate', 'Sepparate', 'Separate', 'Seperete'], a: 2 },
    { q: 'Pick the TRUE spelling:', opts: ['Occurence', 'Occurrence', 'Ocurrence', 'Occurrance'], a: 1 },
    { q: 'Pick the TRUE spelling:', opts: ['Rhythm', 'Rythm', 'Rhythem', 'Rythym'], a: 0 },
  ],
  trivia_general: [
    { q: 'Which planet spins backwards vs almost every planet?', opts: ['Mars', 'Venus', 'Neptune', 'Saturn'], a: 1 },
    { q: 'How many hearts does an octopus have?', opts: ['1', '2', '3', '5'], a: 2 },
    { q: 'Which country spans the most time zones (12)?', opts: ['Russia', 'USA', 'France', 'Canada'], a: 2 },
    { q: 'Only natural food that practically never spoils:', opts: ['Honey', 'Oats', 'Butter', 'Pasta'], a: 0 },
    { q: 'Botanically, which is actually a true berry?', opts: ['Strawberry', 'Banana', 'Raspberry', 'Blackberry'], a: 1 },
  ],
  trivia_science: [
    { q: 'What particle carries zero electric charge?', opts: ['Proton', 'Electron', 'Neutron', 'Positron'], a: 2 },
    { q: 'Light takes ~how long to reach Earth from the Sun?', opts: ['8 seconds', '8 minutes', '8 hours', '1.2 seconds'], a: 1 },
    { q: 'Hardest naturally occurring mineral on Mohs scale:', opts: ['Quartz', 'Diamond', 'Topaz', 'Titanium'], a: 1 },
    { q: 'Chemical symbol "Au" stands for which element?', opts: ['Silver', 'Gold', 'Argon', 'Aluminum'], a: 1 },
    { q: 'Which gas makes up ~78% of Earth atmosphere?', opts: ['Oxygen', 'CO2', 'Nitrogen', 'Argon'], a: 2 },
  ],
  trivia_tech: [
    { q: 'HTTP status code 404 specifically means:', opts: ['Server crash', 'Not Found', 'Timeout', 'Unauthorized'], a: 1 },
    { q: 'How many bits make exactly 1 byte?', opts: ['4', '8', '16', '32'], a: 1 },
    { q: 'Who proposed the universal Turing machine in 1936?', opts: ['Ada Lovelace', 'Alan Turing', 'Grace Hopper', 'Linus Torvalds'], a: 1 },
    { q: 'In binary, 1111 equals what decimal number?', opts: ['14', '15', '16', '31'], a: 1 },
    { q: 'TypeScript compiles down to:', opts: ['WebAssembly only', 'JavaScript', 'C++', 'Bytecode'], a: 1 },
  ],
  trivia_geo: [
    { q: 'Capital of Australia:', opts: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], a: 2 },
    { q: 'Capital of Canada:', opts: ['Toronto', 'Ottawa', 'Vancouver', 'Montreal'], a: 1 },
    { q: 'Capital of Japan:', opts: ['Kyoto', 'Osaka', 'Tokyo', 'Yokohama'], a: 2 },
    { q: 'Capital of Brazil:', opts: ['Rio', 'Sao Paulo', 'Brasilia', 'Salvador'], a: 2 },
    { q: 'Capital of Switzerland (de facto):', opts: ['Zurich', 'Geneva', 'Bern', 'Basel'], a: 2 },
  ],
  trivia_flags: [
    { q: '🇯🇵 Which nation flies this flag?', opts: ['South Korea', 'Japan', 'Palau', 'Bangladesh'], a: 1 },
    { q: '🇨🇭 Which nation flies this square flag?', opts: ['Austria', 'Denmark', 'Switzerland', 'Norway'], a: 2 },
    { q: '🇧🇷 Which nation flies this flag?', opts: ['Argentina', 'Colombia', 'Brazil', 'Portugal'], a: 2 },
    { q: '🇰🇪 Which nation flies this flag?', opts: ['Kenya', 'Ghana', 'Ethiopia', 'Nigeria'], a: 0 },
    { q: '🇮🇸 Which nation flies this flag?', opts: ['Finland', 'Sweden', 'Iceland', 'Estonia'], a: 2 },
  ],
  trivia_history: [
    { q: 'Year humans first walked on the Moon (Apollo 11):', opts: ['1965', '1969', '1972', '1961'], a: 1 },
    { q: 'Ancient library city burned in antiquity:', opts: ['Alexandria', 'Sparta', 'Babylon', 'Pompeii'], a: 0 },
    { q: 'Printing press with movable type was pioneered by:', opts: ['Da Vinci', 'Gutenberg', 'Galileo', 'Newton'], a: 1 },
    { q: 'The Rosetta Stone helped decode which script?', opts: ['Runes', 'Egyptian Hieroglyphs', 'Cuneiform', 'Linear B'], a: 1 },
    { q: 'First woman to win a Nobel Prize:', opts: ['Rosalind Franklin', 'Marie Curie', 'Ada Lovelace', 'Jane Goodall'], a: 1 },
  ],
  trivia_music: [
    { q: 'Standard electric guitar typically has how many strings?', opts: ['4', '5', '6', '8'], a: 2 },
    { q: 'Tempo term "Allegro" means play:', opts: ['Very slowly', 'Brisk & lively', 'Whisper quiet', 'Detached'], a: 1 },
    { q: 'Instrument family of a cello:', opts: ['Woodwind', 'Brass', 'Strings', 'Percussion'], a: 2 },
    { q: '88 keys belong to a standard:', opts: ['Organ', 'Piano', 'Harpsichord', 'Synthesizer'], a: 1 },
    { q: 'BPM in music stands for:', opts: ['Bars Per Measure', 'Beats Per Minute', 'Bass Peak Mode', 'Band Pitch Meter'], a: 1 },
  ],
  trivia_sports: [
    { q: 'Number of players on pitch per soccer team:', opts: ['9', '10', '11', '12'], a: 2 },
    { q: 'How many points is a NBA shot beyond the arc?', opts: ['2', '3', '4', '1'], a: 1 },
    { q: 'Maximum break in standard snooker (no free ball):', opts: ['120', '147', '155', '180'], a: 1 },
    { q: 'How many sets win a Men Grand Slam tennis final?', opts: ['2', '3', '4', '5'], a: 1 },
    { q: 'A cricket over consists of how many legal deliveries?', opts: ['4', '5', '6', '8'], a: 2 },
  ],
  trivia_myth: [
    { q: 'Goldfish only have a 3-second memory.', opts: ['Fact', 'Myth — months!'], a: 1 },
    { q: 'Lightning never strikes the same spot twice.', opts: ['Fact', 'Myth — hits skyscrapers often!'], a: 1 },
    { q: 'Bananas grow on herbs, not woody trees.', opts: ['True Fact', 'Urban Myth'], a: 0 },
    { q: 'Bulls get enraged specifically by the color red.', opts: ['Fact', 'Myth — movement triggers them'], a: 1 },
    { q: 'Sharks must keep swimming or many species cannot breathe.', opts: ['Mostly True', 'Total Myth'], a: 0 },
  ],
  riddle_vault: [
    { q: 'What has keys that open no locks, space but no room?', opts: ['A map', 'A keyboard', 'A safe', 'A piano bench'], a: 1 },
    { q: 'The more you take away from me, the bigger I grow:', opts: ['A shadow', 'A debt', 'A hole', 'A secret'], a: 2 },
    { q: 'What runs all day without legs and has a bed but never sleeps?', opts: ['A river', 'A train', 'A clock', 'Wind'], a: 0 },
    { q: 'I speak without a mouth and hear without ears. What am I?', opts: ['Echo', 'Thunder', 'Dream', 'Shadow'], a: 0 },
    { q: 'What gets wetter the more it dries?', opts: ['Sponge', 'Towel', 'Cloud', 'Raincoat'], a: 1 },
  ],
  odd_one_out: [
    { q: 'Spot the outlier:', opts: ['Python', 'Rust', 'Linux', 'TypeScript'], a: 2 },
    { q: 'Spot the outlier:', opts: ['Mars', 'Europa', 'Jupiter', 'Venus'], a: 1 },
    { q: 'Spot the outlier:', opts: ['Square', 'Circle', 'Triangle', 'Cube'], a: 3 },
    { q: 'Spot the outlier:', opts: ['Violin', 'Flute', 'Cello', 'Viola'], a: 1 },
    { q: 'Spot the outlier:', opts: ['Kilobyte', 'Megabyte', 'Gigawatt', 'Terabyte'], a: 2 },
  ],
  phrase_finish: [
    { q: '"Measure twice, ___"', opts: ['think again', 'cut once', 'write fast', 'paint blue'], a: 1 },
    { q: '"A rolling stone gathers no ___"', opts: ['speed', 'dust', 'moss', 'weight'], a: 2 },
    { q: '"Fortune favors the ___"', opts: ['patient', 'quiet', 'bold', 'lucky'], a: 2 },
    { q: '"Strike while the iron is ___"', opts: ['heavy', 'hot', 'sharp', 'flat'], a: 1 },
    { q: '"Actions speak louder than ___"', opts: ['alarms', 'words', 'crowds', 'plans'], a: 1 },
  ],
};

function CuratedQuizEngine({ game, isActive, onReward, onNextCard, onGameActiveChange }: EngineProps) {
  const bank = useMemo(() => QUIZ_BANKS[game.variant] || QUIZ_BANKS.trivia_general, [game.variant]);
  const [phase, setPhase] = useState<ShellPhase>('idle');
  const [qIdx, setQIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [best, setBest] = useState(() => getFlipGameBest(game.id));
  const advanceTimerRef = useRef<number | null>(null);

  const clearAdvanceTimer = useCallback(() => {
    if (advanceTimerRef.current !== null) {
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearAdvanceTimer, [clearAdvanceTimer]);

  const start = () => {
    clearAdvanceTimer();
    setQIdx(0);
    setScore(0);
    setPicked(null);
    setPhase('playing');
    playFlipSfx('pop');
  };

  const currQ = bank[qIdx % bank.length];
  const answer = (idx: number) => {
    if (phase !== 'playing' || picked !== null) return;
    setPicked(idx);
    const ok = idx === currQ.a;
    const ns = score + (ok ? 25 : 0);
    if (ok) {
      setScore(ns);
      setBest(saveFlipGameBest(game.id, ns));
      playFlipSfx('match');
      hapticTap('medium');
    } else {
      playFlipSfx('fail');
      hapticTap('light');
    }
    clearAdvanceTimer();
    advanceTimerRef.current = window.setTimeout(() => {
      advanceTimerRef.current = null;
      if (qIdx + 1 >= bank.length) {
        setPhase('over');
        if (ns >= 75) playFlipSfx('win');
        onReward(`${game.title} ${ns}`, Math.min(60, 15 + Math.floor(ns / 5)));
      } else {
        setQIdx((i) => i + 1);
        setPicked(null);
      }
    }, 650);
  };

  return (
    <FlipGameShell
      game={game}
      phase={phase}
      score={score}
      best={best}
      statusText={`Question ${qIdx + 1}/${bank.length}`}
      isActive={isActive}
      onStart={start}
      onExit={() => {
        clearAdvanceTimer();
        setPhase('idle');
      }}
      onNextCard={onNextCard}
      onGameActiveChange={onGameActiveChange}
    >
      <div className="flex-1 flex flex-col items-center justify-center p-5 gap-5 text-center">
        <h3 className="font-display text-2xl sm:text-[26px] font-black text-white leading-snug max-w-sm">
          {currQ.q}
        </h3>
        <div className="w-full max-w-[310px] space-y-2 flip-3d-board p-3 rounded-2xl bg-black/35 border border-white/15">
          {currQ.opts.map((opt, idx) => {
            const isPicked = picked === idx;
            const isRight = idx === currQ.a;
            let cls = 'bg-white/12 border-white/20 text-white hover:bg-white/20';
            if (picked !== null) {
              if (isRight) cls = 'bg-emerald-500 border-emerald-400 text-[#052E16]';
              else if (isPicked) cls = 'bg-rose-500 border-rose-400 text-white';
              else cls = 'bg-white/5 border-white/10 text-white/40';
            }
            return (
              <button
                key={`${opt}-${idx}`}
                type="button"
                disabled={picked !== null}
                onClick={() => answer(idx)}
                className={`w-full min-h-[48px] px-4 rounded-2xl border text-sm font-extrabold cursor-pointer flip-3d-key ${cls}`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      </div>
    </FlipGameShell>
  );
}
