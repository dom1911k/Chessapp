// The cup report (round 10): when you go out. Where you finished and who won, a stats row, where
// the game you lost turned (already in your reviews), the nemesis, and two ways out: enter the same
// cup again (one tap, a new seed) or back to the cups.
import { Header, useBackHandler } from '../../components/ui';
import { Board } from '../../components/Board';
import { useMyName } from '../../components/UserAvatar';
import { useNav } from '../../lib/nav';
import { Share2 } from 'lucide-react';
import { champion, cupPerformance, nameOf, type CupState } from '../cup';
import { YOU } from '../ladder';
import { useCupsMeta } from '../meta';
import { useCup } from '../store';
import { chronicle } from '../story';
import { shareChronicle } from '../share';
import { GoldLabel, bandText, bestFinish, tierName } from '../ui/bits';

/** "Won twice" → "Won 2×", "Best: semi-final" → "Semi". */
const shortBest = (b: string) => (b ? b.replace(/^Won once$/, 'Won 1×').replace(/^Won twice$/, 'Won 2×').replace(/^Best: /, '').replace('quarter-final', 'Quarter').replace('semi-final', 'Semi').replace(/^final$/, 'Final') : '–');
const OUT_LINE = { final: 'Out in the final', semi: 'Out in the semi-final', quarter: 'Out in the quarter-final', winner: 'Champion' } as const;

export function CupReport({ c }: { c: CupState }) {
  const s = useCup();
  const meta = useCupsMeta();
  const push = useNav((n) => n.push);
  const myName = useMyName();
  useBackHandler(() => (s.close(), true));
  const champ = champion(c);
  const lost = c.yours.find((r) => !r.advanced);
  const turn = lost?.turn;
  const w = c.yours.filter((r) => r.result === 'win').length;
  const l = c.yours.filter((r) => r.result === 'loss').length;
  const d = c.yours.length - w - l;
  const perf = cupPerformance(c);
  const nem = meta.nemesis && meta.nemesis.tier === c.tier ? meta.nemesis : undefined;
  const nemName = nem ? (nem.stranger?.name ?? c.players[nem.id]?.name ?? nem.id) : '';
  const stats: [string, string][] = [
    ['Performance', perf === null ? '–' : String(perf)],
    ['Games', `${w}–${l}${d ? `–${d}` : ''}`],
    ['Best here', shortBest(bestFinish(meta.history, c.tier))],
  ];
  return (
    <div className="flex h-full flex-col" data-testid="cup-report">
      <Header title={tierName(c.tier)} subtitle={`${bandText(c.tier)} · Cup report`} back onBack={() => s.close()} />
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4 pt-2">
        <section className="card !p-4 text-center">
          <GoldLabel>{tierName(c.tier)}</GoldLabel>
          <div className="mt-1 text-[24px] leading-tight font-extrabold tracking-[-0.02em]" data-testid="report-place">
            {c.withdrew ? `Left in the ${OUT_LINE[c.place ?? 'quarter'].replace('Out in the ', '')}` : OUT_LINE[c.place ?? 'quarter']}
          </div>
          {champ && champ !== YOU && <div className="mt-1 text-[14px] text-stone-600 dark:text-stone-300">{nameOf(c, champ)} went on to win the cup.</div>}
          <div className="mt-4 grid grid-cols-3 gap-2" data-testid="report-stats">
            {stats.map(([k, v]) => (
              <div key={k} className="rounded-[10px] bg-stone-100 px-1 py-2 dark:bg-white/[0.05]">
                <div className={`font-display leading-none font-extrabold tabular-nums ${/^[\d–-]+$/.test(v) ? 'text-[19px]' : 'text-[15px] leading-[19px]'}`}>{v}</div>
                <div className="mt-1 text-[11.5px] font-semibold text-stone-500 dark:text-stone-400">{k}</div>
              </div>
            ))}
          </div>
        </section>

        {turn && lost && (
          <section data-testid="report-turn">
            <h2 className="mb-1.5 section-title">Where it turned</h2>
            <div className="card flex gap-3 !p-3">
              <div className="w-[118px] shrink-0">
                <Board fen={turn.fenBefore} orientation={lost.color === 'w' ? 'white' : 'black'} movable={null} arrows={[{ from: turn.uci.slice(0, 2), to: turn.uci.slice(2, 4), tone: 'bad' }]} showCoordinates={false} quiet />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-extrabold" data-testid="report-move">
                  {turn.label}
                </div>
                {turn.text && <p className="mt-0.5 line-clamp-3 text-[13.5px] leading-snug text-stone-600 dark:text-stone-300">{turn.text}</p>}
                {turn.reviewAdded && <p className="mt-1 text-[12.5px] font-semibold text-brand-700 dark:text-brand-500">Added to your reviews.</p>}
                {lost.gameId !== undefined && (
                  <button className="btn-secondary mt-2 !min-h-9 !px-3 !py-1.5 text-sm" onClick={() => push({ name: 'review', gameId: lost.gameId!, ply: turn.ply })} data-testid="report-see-game">
                    See the game
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {nem && (
          <section className="card !p-3.5 text-[14px] text-stone-700 dark:text-stone-200" data-testid="report-nemesis">
            <b>{nemName}</b> {nem.grudge > 1 ? `has knocked you out ${nem.grudge} times.` : 'is your nemesis now.'} They'll be back in your next {tierName(c.tier)}.
          </section>
        )}

        <section>
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="section-title">The story</h2>
            <button className="flex items-center gap-1 text-[13px] font-bold text-brand-700 dark:text-brand-500" onClick={() => void shareChronicle(chronicle(c, myName), c.tier)} data-testid="report-share">
              <Share2 size={14} /> Share as image
            </button>
          </div>
          <div className="card space-y-1.5 !p-3.5 text-[14px] text-stone-700 dark:text-stone-200">
            {chronicle(c, myName).lines.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </section>

        <div className="space-y-2 pt-1 pb-2">
          <button className="btn-primary !min-h-14 w-full text-[17px] !font-extrabold" onClick={() => void s.again()} data-testid="report-again">
            Enter the {tierName(c.tier)} again
          </button>
          <button className="w-full rounded-lg py-2.5 text-sm font-semibold text-stone-500 active:text-stone-800 dark:active:text-stone-200" onClick={() => s.close()} data-testid="report-back">
            Back to the cups
          </button>
        </div>
      </div>
    </div>
  );
}
