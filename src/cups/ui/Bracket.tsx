// The bracket (round 10): three columns, Quarter, Semi and Final, with small avatars and names;
// winners bold, losers faded and struck through, you in green. The Final column shows the trophy
// (unlit until it's yours) and "Win 3 to lift it". After a won round your name slides into the
// next column (SOFT, 400 ms) as the beaten names fade and strike; each round plays once.
// Round 11: the current round's column takes the room its names need (full names up to 14
// characters); the other columns share what is left. A longer name is cut at 12 with "…".
import { useLayoutEffect, useRef } from 'react';
import { CupTrophy } from '../../components/CupTrophy';
import { SOFT, animate, reduced } from '../../lib/motion';
import { YOU } from '../ladder';
import { champion, nameOf, type CupState } from '../cup';
import { PlayerAvatar } from './bits';

const COLS = ['Quarter', 'Semi', 'Final'];
const SIZES = [8, 4, 2];
const seenKey = (id: string) => `cupBracketSeen:${id}`;

/** A bracket name: in full up to 14 characters, else the first 12 and "…". */
export const bracketName = (n: string) => (n.length > 14 ? `${n.slice(0, 12).trimEnd()}…` : n);

function readSeen(id: string): number {
  try {
    return Number(localStorage.getItem(seenKey(id)) ?? '0');
  } catch {
    return 99;
  }
}

export function Bracket({ c }: { c: CupState }) {
  const box = useRef<HTMLDivElement>(null);
  const champ = champion(c);
  useLayoutEffect(() => {
    const seen = readSeen(c.id);
    const filled = c.rounds.length;
    try {
      localStorage.setItem(seenKey(c.id), String(filled));
    } catch {
      /* no storage: it plays again next time */
    }
    // Rounds 0 (the draw) is never "new"; only a round you just played animates, once.
    if (seen === 0 || filled <= seen || reduced() || !box.current) return;
    const col = Math.min(2, filled - 1);
    const el = box.current;
    const you = el.querySelector<HTMLElement>(`[data-col="${col}"] [data-you]`);
    const w = el.querySelector<HTMLElement>('[data-col="0"]')?.offsetWidth ?? 100;
    if (you) void animate(you, [{ transform: `translateX(${-w}px)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }], { ...SOFT, d: 400 });
    el.querySelectorAll<HTMLElement>(`[data-col="${col - 1}"] [data-out]`).forEach((n) => {
      void animate(n, [{ opacity: 1 }, { opacity: 0.45 }], { d: 400, delay: 120, e: 'ease-out' });
      void animate(n.querySelector('.br-strike'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { d: 320, delay: 160, e: 'ease-out' });
    });
  }, [c.id, c.rounds.length]);
  const cur = Math.max(0, Math.min(2, c.rounds.length - 1));
  const cols = COLS.map((_, i) => (i === cur ? 'max-content' : 'minmax(0, 1fr)')).join(' ');
  return (
    <div ref={box} className="grid gap-1.5" style={{ gridTemplateColumns: cols }} data-testid="cup-bracket" data-current={cur}>
      {COLS.map((label, col) => {
        const players = c.rounds[col] ?? [];
        const next = c.rounds[col + 1];
        return (
          <div key={label} className="flex min-w-0 flex-col" data-col={col}>
            <div className="mb-1.5 text-center text-[11px] font-bold tracking-wider text-stone-500 uppercase dark:text-stone-400">{label}</div>
            <div className="flex flex-1 flex-col justify-around gap-1">
              {Array.from({ length: SIZES[col] }, (_, i) => {
                const id = players[i];
                if (!id) return <div key={i} className="h-7 rounded-md border border-dashed border-stone-300 dark:border-stone-700" />;
                const out = !!next && !next.includes(id);
                const win = !!next && next.includes(id);
                const you = id === YOU;
                return (
                  <div
                    key={id}
                    className={`relative flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1 ${you ? 'bg-brand-500/10' : ''} ${out ? 'opacity-45' : ''}`}
                    data-you={you || undefined}
                    data-out={out || undefined}
                    data-player={id}
                  >
                    <PlayerAvatar c={c} id={id} size={18} className="shrink-0 rounded-[4px]" />
                    <span className={`relative min-w-0 truncate text-[12px] ${win || (col === 2 && champ === id) ? 'font-extrabold' : 'font-medium'} ${you ? 'text-brand-700 dark:text-brand-500' : ''}`}>
                      {bracketName(nameOf(c, id))}
                      {out && <i aria-hidden className="br-strike absolute inset-x-0 top-1/2 h-px origin-left bg-current" />}
                    </span>
                  </div>
                );
              })}
              {col === 2 && (
                <div className="mt-1 flex flex-col items-center text-center" data-testid="bracket-trophy">
                  <CupTrophy tier={c.tier} size={40} lit={champ === YOU} />
                  <span className="mt-0.5 text-[11px] leading-tight font-semibold text-stone-500 dark:text-stone-400">{champ ? (champ === YOU ? 'Yours' : `${nameOf(c, champ)} won`) : 'Win 3 to lift it'}</span>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
