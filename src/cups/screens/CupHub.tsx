// A cup in progress (round 10): your next match, the bracket, the news around it. A finished cup
// shows the cup-won moment (settled) or the cup report.
import { useState } from 'react';
import { Dialog, Header, useBackHandler } from '../../components/ui';
import { usePlay } from '../../lib/store/play';
import { chatter } from '../story';
import { isFavourite, nameOf, playRating, roundName, yourColor, yourOpponent, type CupState } from '../cup';
import { cupGameRunning, playBusy, useCup } from '../store';
import { Bracket } from '../ui/Bracket';
import { BusySheet } from '../ui/BusySheet';
import { CupsNotice, PlayerAvatar, TypeChips, bandText, colourLine, tierName } from '../ui/bits';
import { CupReport } from './CupReport';
import { CupWon } from './CupWon';

export function CupHub({ c, notice = [] }: { c: CupState; notice?: string[] }) {
  const s = useCup();
  const back = () => s.setView('list');
  useBackHandler(() => (back(), true));
  if (c.place === 'winner') return <CupWon c={c} animate={false} onDone={() => s.close()} />;
  if (c.place) return <CupReport c={c} />;
  return <CupHubMain c={c} onBack={back} notice={notice} />;
}

function CupHubMain({ c, onBack, notice }: { c: CupState; onBack: () => void; notice: string[] }) {
  const s = useCup();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  usePlay((p) => p.phase);
  const opp = yourOpponent(c)!;
  const p = c.players[opp];
  const running = !!cupGameRunning(c);
  const play = () => {
    if (running) return void s.startMatch();
    if (playBusy()) return setBusy(true);
    s.setView('prematch');
  };
  const news = c.sims.map((_, r) => chatter(c, r)).reverse().flat();
  return (
    <div className="flex h-full flex-col">
      <Header title={tierName(c.tier)} subtitle={`${bandText(c.tier)} · 8 players · 10 min`} back onBack={onBack} />
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4 pt-2">
        <CupsNotice notice={notice} />
        {/* Your next match */}
        <section className="card !p-0" data-testid="cup-next">
          <div className="px-3.5 pt-3 text-[13px] font-extrabold text-stone-500 dark:text-stone-400">Your {roundName(c).toLowerCase()}</div>
          <div className="flex items-center gap-3 px-3.5 pt-2">
            <PlayerAvatar c={c} id={opp} size={56} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[19px] leading-tight font-extrabold tracking-[-0.01em]" data-testid="cup-next-name">
                {nameOf(c, opp)} <span className="text-[15px] font-semibold text-stone-500 tabular-nums">({playRating(c, opp)})</span>
              </div>
              {isFavourite(c, opp) && <div className="text-[12px] font-semibold text-stone-500">The favourite</div>}
              <TypeChips types={p?.types ?? []} className="mt-1" />
            </div>
          </div>
          <div className="px-3.5 pt-2.5 text-[13px] text-stone-600 dark:text-stone-300" data-testid="cup-next-colour">
            {colourLine(yourColor(c))}
          </div>
          <div className="p-3.5 pt-3">
            <button className="btn-primary !min-h-12 w-full text-[16px] !font-extrabold" onClick={play} data-testid="cup-play">
              {running ? 'Resume the match' : 'Play the match'}
            </button>
          </div>
        </section>

        <section className="card !p-3" data-testid="cup-bracket-card">
          <Bracket c={c} />
        </section>

        {news.length > 0 && (
          <section data-testid="cup-news">
            <h2 className="mb-1.5 section-title">Around the bracket</h2>
            <div className="card divide-y divide-stone-100 !p-0 dark:divide-white/[0.06]">
              {news.map((l, i) => (
                <p key={i} className="px-3.5 py-2.5 text-[14px] text-stone-700 dark:text-stone-200">
                  {l}
                </p>
              ))}
            </div>
          </section>
        )}

        <div className="flex justify-center pt-1 pb-2">
          <button className="rounded-lg px-3 py-2 text-sm font-semibold text-stone-500 active:text-stone-800 dark:active:text-stone-200" onClick={() => setLeaving(true)} data-testid="cup-leave">
            Leave the cup
          </button>
        </div>
      </div>
      <BusySheet open={busy} onClose={() => setBusy(false)} />
      <Dialog open={leaving} onClose={() => setLeaving(false)} title={`Leave the ${tierName(c.tier)}?`}>
        <p className="text-[15px] text-stone-600 dark:text-stone-300">It counts as going out in the {roundName(c).toLowerCase()}.</p>
        <div className="mt-4 flex gap-2">
          <button className="btn-secondary flex-1" onClick={() => setLeaving(false)}>
            Stay in
          </button>
          <button className="btn-primary flex-1" onClick={() => (setLeaving(false), void s.leave())} data-testid="cup-leave-confirm">
            Leave the cup
          </button>
        </div>
      </Dialog>
    </div>
  );
}
