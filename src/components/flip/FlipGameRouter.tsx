import type { ReactNode } from 'react';
import { Swords, X } from 'lucide-react';
import {
  ApexDriftGame,
  CampusDashGame,
  CampusFlapGame,
  NeonSnakeGame,
  NitroRushGame,
  StackTowerGame,
} from './FlipThreeSignatureGames';
import {
  BombDefuseCard,
  ColorLieCard,
  ReflexFlashCard,
  StopAtFiveCard,
  TapFrenzyCard,
  type ChaosCardCommonProps,
} from './FlipChaosCards';
import { useFlipChallenge } from './FlipChallengeContext';
import { FLIP_GAME_BY_ID, FLIP_GAME_CATALOG, type FlipGameDef } from './flipGameCatalog';
import { FlipBoardStrategyGames } from './engines/FlipBoardStrategyGames';
import { FlipMathLogicGames } from './engines/FlipMathLogicGames';
import { FlipMemoryRhythmGames } from './engines/FlipMemoryRhythmGames';
import { FlipThreeActionGames } from './engines/FlipThreeActionGames';
import { FlipThreeRacingGames } from './engines/FlipThreeRacingGames';
import { FlipTimingCasualGames } from './engines/FlipTimingCasualGames';
import { FlipWordTriviaGames } from './engines/FlipWordTriviaGames';

interface FlipGameRouterProps extends ChaosCardCommonProps {
  gameId: string;
}

function ChaosClassicMultiplayerFrame({
  game,
  common,
  renderCard,
}: {
  game: FlipGameDef;
  common: ChaosCardCommonProps;
  renderCard: (wrappedCommon: ChaosCardCommonProps) => ReactNode;
}) {
  const challengeCtx = useFlipChallenge();
  const activeDuel =
    challengeCtx?.challenge && challengeCtx.challenge.gameId === game.id
      ? challengeCtx.challenge
      : null;

  const wrappedCommon: ChaosCardCommonProps = {
    ...common,
    onReward: (label: string, xp: number) => {
      common.onReward(label, xp);
      if (activeDuel) {
        challengeCtx?.reportScore(game.id, xp);
        challengeCtx?.reportFinish(game.id, xp, label);
      }
    },
  };

  const oppScore =
    activeDuel?.opponentFinishedScore ?? activeDuel?.opponentScore ?? activeDuel?.targetScore ?? null;

  return (
    <div
      data-no-flip-swipe="true"
      className="relative w-full h-full flex flex-col items-center justify-center px-3 pt-14 pb-3 flip-volumetric-stage rounded-[28px] border border-white/15"
    >
      {challengeCtx && (
        <div className="w-full max-w-[420px] flex items-center justify-between gap-2 mb-2 px-1">
          {activeDuel ? (
            <div className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-1.5 rounded-full bg-[#090E22]/92 border border-white/16 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-black ${
                    activeDuel.opponentConnected
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'bg-amber-500/25 text-amber-300'
                  }`}
                >
                  {activeDuel.opponentConnected ? 'LIVE' : 'DUEL'}
                </span>
                <span className="font-bold text-white/90 truncate">
                  {activeDuel.myScore} vs {activeDuel.opponentName || 'Friend'}{' '}
                  <span className="font-mono text-amber-300">
                    {oppScore !== null ? oppScore : '—'}
                  </span>
                </span>
              </div>
              <button
                type="button"
                aria-label="Leave duel"
                onClick={() => challengeCtx.leaveChallenge()}
                className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white/75 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <div />
          )}
          <button
            type="button"
            onClick={() =>
              challengeCtx.openChallengeModal(
                game,
                activeDuel?.myFinishedScore ?? activeDuel?.targetScore ?? null,
              )
            }
            className="shrink-0 min-h-[34px] px-3.5 rounded-full bg-[#FF5C35]/24 hover:bg-[#FF5C35]/38 border border-[#FF5C35]/60 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Swords className="w-3.5 h-3.5" />
            {activeDuel ? 'Lobby' : 'Challenge'}
          </button>
        </div>
      )}
      <div className="w-full flex-1 min-h-0 flex items-center justify-center">
        {renderCard(wrappedCommon)}
      </div>
    </div>
  );
}

export function FlipGameRouter({ gameId, ...common }: FlipGameRouterProps) {
  const game = FLIP_GAME_BY_ID[gameId] || FLIP_GAME_CATALOG[0];

  if (game.engine === 'signature') {
    let node = <CampusDashGame {...common} />;
    switch (game.variant) {
      case 'nitro_rush':
        node = <NitroRushGame {...common} />;
        break;
      case 'apex_drift':
        node = <ApexDriftGame {...common} />;
        break;
      case 'stack':
        node = <StackTowerGame {...common} />;
        break;
      case 'flap':
        node = <CampusFlapGame {...common} />;
        break;
      case 'snake':
        node = <NeonSnakeGame {...common} />;
        break;
      case 'dash':
      default:
        node = <CampusDashGame {...common} />;
        break;
    }
    return (
      <div data-no-flip-swipe="true" className="w-full h-full flex flex-col items-center justify-center">
        {node}
      </div>
    );
  }

  if (game.engine === 'chaos_classic') {
    return (
      <ChaosClassicMultiplayerFrame
        game={game}
        common={common}
        renderCard={(wrappedCommon) => {
          switch (game.variant) {
            case 'reflex':
              return <ReflexFlashCard {...wrappedCommon} />;
            case 'color_lie':
              return <ColorLieCard {...wrappedCommon} />;
            case 'frenzy':
              return <TapFrenzyCard {...wrappedCommon} />;
            case 'bomb':
              return <BombDefuseCard {...wrappedCommon} />;
            case 'stop5':
            default:
              return <StopAtFiveCard {...wrappedCommon} />;
          }
        }}
      />
    );
  }

  switch (game.engine) {
    case 'canvas_action':
      return <FlipThreeActionGames game={game} {...common} />;
    case 'racing_extra':
      return <FlipThreeRacingGames game={game} {...common} />;
    case 'board_strategy':
      return <FlipBoardStrategyGames game={game} {...common} />;
    case 'word_trivia':
      return <FlipWordTriviaGames game={game} {...common} />;
    case 'math_logic':
      return <FlipMathLogicGames game={game} {...common} />;
    case 'memory_rhythm':
      return <FlipMemoryRhythmGames game={game} {...common} />;
    case 'timing_casual':
    default:
      return <FlipTimingCasualGames game={game} {...common} />;
  }
}
