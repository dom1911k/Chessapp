// "Your cup": the card for a cup in progress, on Home and at the top of the Cups tab (round 10).
// The trophy, the round, who you play next, and one button: Continue the cup (the pre-match
// screen) or, mid-game, Resume the match.
import { CupTrophy } from '../../components/CupTrophy';
import { useNav } from '../../lib/nav';
import { usePlay } from '../../lib/store/play';
import { nameOf, playRating, roundName, yourColor, yourOpponent, type CupState } from '../cup';
import { useCup } from '../store';
import { GoldLabel, tierName } from './bits';

const PLACE_LINE = { winner: 'Champion', final: 'Out in the final', semi: 'Out in the semi-final', quarter: 'Out in the quarter-final' } as const;

export function CupCard({ c, onOpen }: { c: CupState; onOpen?: () => void }) {
  const running = usePlay((s) => s.game?.cup?.id === c.id && s.phase !== 'over' && s.phase !== 'setup' && s.phase !== 'loading');
  const opp = yourOpponent(c);
  const go = () => {
    if (running) {
      usePlay.getState().setAway(false);
    } else useCup.getState().setView(c.place ? 'hub' : 'prematch');
    useNav.getState().setTab('run');
  };
  return (
    <div className="card relative overflow-hidden !p-0 ring-1 ring-[#f2b51c]/45 dark:ring-[#f2b51c]/30" data-testid="cup-card">
      <div aria-hidden className="pointer-events-none absolute -top-10 -left-8 h-36 w-36 rounded-full" style={{ background: 'radial-gradient(circle, rgba(242,181,28,.22), transparent 70%)' }} />
      <button className="relative flex w-full items-center gap-3.5 px-3.5 pt-3.5 pb-3 text-left" onClick={onOpen ?? go}>
        <CupTrophy tier={c.tier} size={58} className="shrink-0 drop-shadow-[0_3px_6px_rgba(0,0,0,.25)]" />
        <span className="min-w-0 flex-1">
          <GoldLabel>Your cup</GoldLabel>
          <span className="mt-0.5 block text-[17px] leading-tight font-extrabold tracking-[-0.01em]" data-testid="cup-card-round">
            {tierName(c.tier)} · {c.place ? PLACE_LINE[c.place] : roundName(c)}
          </span>
          {opp && (
            <span className="mt-0.5 block truncate text-[13px] text-stone-600 dark:text-stone-400" data-testid="cup-card-opp">
              vs {nameOf(c, opp)} ({playRating(c, opp)}) · you have {yourColor(c) === 'w' ? 'White' : 'Black'}
            </span>
          )}
        </span>
      </button>
      <div className="relative px-3.5 pb-3.5">
        <button className="btn-primary !min-h-12 w-full text-[16px] !font-extrabold" onClick={go} data-testid="cup-card-go">
          {running ? 'Resume the match' : c.place ? 'See how it went' : 'Continue the cup'}
        </button>
      </div>
    </div>
  );
}
