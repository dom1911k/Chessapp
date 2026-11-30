// Before each match (round 10): you vs them, how they play (each type with a practical tip), the
// terms (your colour, 10 min, no help), and Start the game.
import { useMemo, useState } from 'react';
import { ShieldOff, Timer } from 'lucide-react';
import { Header, useBackHandler } from '../../components/ui';
import { TypeIcon } from '../../components/TypeIcon';
import { useMyName } from '../../components/UserAvatar';
import { quirkById } from '../../lib/playerTypes';
import { YOU } from '../ladder';
import { nameOf, playRating, roundName, yourColor, yourOpponent, type CupState } from '../cup';
import { useCup } from '../store';
import { useCupsMeta } from '../meta';
import { cupMemory, rivalLine } from '../story';
import { getPlayerRating } from '../../lib/playerRating';
import { BusySheet } from '../ui/BusySheet';
import { GoldLabel, PlayerAvatar, tierName } from '../ui/bits';

export function PreMatch({ c }: { c: CupState }) {
  const s = useCup();
  const history = useCupsMeta((m) => m.history);
  const myName = useMyName();
  const [busy, setBusy] = useState(false);
  const back = () => s.setView('hub');
  useBackHandler(() => (back(), true));
  const opp = yourOpponent(c);
  const p = opp ? c.players[opp] : undefined;
  const line = useMemo(() => (p?.character || p?.stranger ? rivalLine(cupMemory(history, p.id)) : null), [p, history]);
  if (!opp || !p) return null;
  const color = yourColor(c);
  const qs = p.types.map(quirkById).filter((q): q is NonNullable<typeof q> => !!q);
  const start = async () => {
    if (await s.startMatch()) return;
    setBusy(true);
  };
  return (
    <div className="flex h-full flex-col" data-testid="cup-prematch">
      <Header title={roundName(c)} subtitle={tierName(c.tier)} back onBack={back} />
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4 pt-2">
        <section className="card overflow-hidden !p-0">
          <GoldLabel className="px-4 pt-3.5 text-center">
            {tierName(c.tier)} · {roundName(c)}
          </GoldLabel>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pt-3 pb-4">
            <div className="flex min-w-0 flex-col items-center gap-1.5">
              <PlayerAvatar c={c} id={YOU} size={64} />
              <span className="max-w-full truncate text-[14px] font-bold">{myName}</span>
              <span className="text-[13px] text-stone-500 tabular-nums">{getPlayerRating()}</span>
            </div>
            <span className="text-[13px] font-extrabold tracking-wider text-stone-400 uppercase">vs</span>
            <div className="flex min-w-0 flex-col items-center gap-1.5">
              <PlayerAvatar c={c} id={opp} size={64} />
              <span className="max-w-full truncate text-[14px] font-bold" data-testid="prematch-name">
                {nameOf(c, opp)}
              </span>
              <span className="text-[13px] text-stone-500 tabular-nums" data-testid="prematch-rating">
                {playRating(c, opp)}
              </span>
            </div>
          </div>
          {line && <p className="border-t border-stone-100 px-4 py-3 text-center text-[14px] text-stone-600 italic dark:border-white/[0.06] dark:text-stone-300">“{line}”</p>}
        </section>

        <section data-testid="prematch-types">
          <h2 className="mb-1.5 section-title">How they play</h2>
          <div className="card divide-y divide-stone-100 !p-0 dark:divide-white/[0.06]">
            {qs.length ? (
              qs.map((q) => (
                <div key={q.id} className="flex gap-3 px-3.5 py-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200">
                    <TypeIcon type={q.id} size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{q.name}</span>
                    <span className="block text-[14px] leading-snug text-stone-600 dark:text-stone-300">{q.tip}</span>
                  </span>
                </div>
              ))
            ) : (
              <p className="px-3.5 py-3 text-[14px] text-stone-600 dark:text-stone-300">No particular habits: just play good chess.</p>
            )}
          </div>
        </section>

        <section className="flex flex-wrap items-center gap-1.5" data-testid="prematch-terms">
          <span className="chip bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200">
            <i className="inline-block h-3 w-3 rounded-full ring-1 ring-black/25 dark:ring-white/25" style={{ background: color === 'w' ? '#ffffff' : '#312e2b' }} /> {color === 'w' ? 'You have White' : 'You have Black'}
          </span>
          <span className="chip bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200">
            <Timer size={12} /> 10 min
          </span>
          <span className="chip bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200">
            <ShieldOff size={12} /> No help
          </span>
        </section>
        {color === 'b' && <p className="-mt-2 text-[13px] text-stone-600 dark:text-stone-300">With Black, a draw sends you through.</p>}

        <div className="space-y-2 pt-1">
          <button className="btn-primary !min-h-14 w-full text-[17px] !font-extrabold" onClick={() => void start()} data-testid="prematch-start">
            Start the game
          </button>
          <button className="w-full rounded-lg py-2.5 text-sm font-semibold text-stone-500 active:text-stone-800 dark:active:text-stone-200" onClick={back}>
            Not now
          </button>
        </div>
      </div>
      <BusySheet open={busy} onClose={() => setBusy(false)} />
    </div>
  );
}
