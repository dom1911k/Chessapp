// After a level: the new-board card (a tier-up, after the board-complete moment) and, with reduced
// motion, a simple level banner. (Round 10: the level-up itself is LevelComplete.tsx.)
import { useEffect, useRef } from 'react';
import { BOUNCE, POP, SOFT, D, animate, buzz } from '../../lib/motion';
import { emit } from '../../lib/fx';
import { sfx } from '../../lib/sfx';
import { BOARD_FACTORS, boardName, levelAt, round5 } from '../../lib/puzzles/path';
import { buildScene, cellPoint, pathTag } from '../../lib/puzzles/walk';
import { ISO } from '../../lib/puzzles/world';
import { MAT, PathBadge } from './PathUI';

/** Each board's material colours (chips, particles). */
export const CHIPS_T = [['#c9894a', '#8f5a2c', '#f2d9a8', '#ffffff'], ['#c9cdd1', '#8a9197', '#ffffff'], ['#e3a165', '#a8642c', '#fff1dc'], ['#ffffff', '#c6d0d9', '#9aa6b2'], ['#bff4ff', '#5fd0ec', '#ffffff'], ['#d6b6fb', '#9b5de5', '#ffffff'], ['#ff9a9e', '#e0383e', '#ffffff'], ['#ffe08a', '#f2b51c', '#fff8dc']];
const rect = (el: Element) => el.getBoundingClientRect();

const PROMPT_LINE = ['Every puzzle names its theme', 'Themes start to fade', 'Some puzzles only name the goal', 'Your first puzzles with no clues', 'Half of puzzles without clues', 'Mostly no clues', 'No clues from here on', 'The final board'];

/** The new-board takeover card (a tier-up), with a window onto the new board. */
export function TierUpCard({ board, onClose, onOpenPath }: { board: number; onClose: () => void; onOpenPath?: () => void }) {
  const t = Math.min(7, board);
  const prev = Math.max(0, t - 1);
  const root = useRef<HTMLDivElement>(null);
  const crest = useRef<HTMLDivElement>(null);
  const win = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const o = root.current;
    if (!o) return;
    const q = (s: string) => o.querySelector(s);
    void animate(q('.tc-rays'), [{ transform: 'scale(.25)', opacity: 0 }, { transform: 'scale(1)', opacity: 0.42 }], { d: 1000, e: 'cubic-bezier(.2,.9,.3,1)' });
    void animate(q('.tc-lab'), [{ opacity: 0, transform: 'translateY(8px)', letterSpacing: '.4em' }, { opacity: 1, transform: 'none', letterSpacing: '.14em' }], { d: 600, e: 'cubic-bezier(.2,.8,.3,1)', delay: 120 });
    void animate(crest.current, [{ transform: 'translateY(-240px) scale(.5) rotate(-20deg)', opacity: 0 }, { transform: 'translateY(0) scale(1) rotate(0)', opacity: 1 }], { d: BOUNCE.d + 120, e: BOUNCE.e, delay: 160 });
    o.querySelectorAll('.tc-name span').forEach((s, k) => void animate(s, [{ transform: 'translateY(34px) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ...POP, delay: 520 + k * 38 }));
    void animate(win.current, [{ opacity: 0, transform: 'translateY(26px) scale(.94)' }, { opacity: 1, transform: 'none' }], { ...SOFT, delay: 760 });
    o.querySelectorAll('.tc-perk').forEach((s, k) => void animate(s, [{ transform: 'translateX(-34px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ...SOFT, delay: 980 + k * 130 }));
    void animate(q('.tc-btns'), [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { ...SOFT, delay: 1400 });
    const land = setTimeout(() => {
      if (!crest.current) return;
      const r = rect(crest.current);
      emit({ x: r.left + r.width / 2, y: r.top + r.height / 2, n: 44, shape: 'star', colors: ['#ffe27a', '#f7c631', '#fff3c4'], speed: [140, 400], life: [0.5, 1.1], size: [4, 9] });
      sfx('pawnLand');
      buzz([30, 40, 60]);
    }, D(160) + BOUNCE.d * 0.35);
    // (No confetti rain here: the board moment had it.)
    sfx('tierUp');
    // The window onto the new board: the pawn on tile 1, the old board's last hedges behind it.
    // (Drawn a moment later, so drawing it doesn't hold up the entrance; the window comes in at 760 ms.)
    const draw = setTimeout(() => {
      if (!win.current) return;
      const sc = buildScene(win.current, { b: t, lvl: 0, w0: Math.max(0, t - 1), w1: Math.min(7, t + 1), mt: 40, ...pathTag() }, 'tw');
      const p1 = cellPoint(sc, { i: t, l: 1 });
      sc.inner.style.transform = `translateY(${(win.current.clientHeight * 0.58 - p1.y).toFixed(1)}px)`;
    }, D(420));
    return () => {
      clearTimeout(land);
      clearTimeout(draw);
    };
  }, [t]);
  const name = `${boardName(board)} board`;
  return (
    // It crossfades in over the board moment's world (a CSS fade from its first paint, so it never
    // shows un-animated while its window onto the new board is being drawn).
    <div ref={root} className="fixed inset-0 z-[70] flex flex-col items-center justify-center overflow-hidden px-6 text-center text-white" style={{ background: `radial-gradient(circle at 50% 24%, color-mix(in srgb, ${MAT[t][1]} 38%, #161412), #141210 62%)`, animation: 'fade-in 300ms ease both' }} data-testid="tierup-card">
      <div className="tc-rays pointer-events-none absolute top-[30%] left-1/2 h-[720px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: 'repeating-conic-gradient(rgba(255,236,190,.22) 0 7deg,transparent 7deg 18deg)', animation: 'ppspin 30s linear infinite' }} />
      <div className="tc-lab relative mb-2 text-[11px] font-extrabold tracking-[0.14em] text-[#f7c631] uppercase opacity-0">New board unlocked</div>
      <div ref={crest} className="relative opacity-0">
        <PathBadge tier={t} level={1} size={120} />
      </div>
      <div className="tc-name relative mt-2 text-[30px] font-extrabold tracking-[-0.01em]">
        {[...name].map((c, i) => (
          <span key={i} className="inline-block opacity-0">
            {c === ' ' ? ' ' : c}
          </span>
        ))}
      </div>
      <div ref={win} className="isoWin relative mt-3 overflow-hidden rounded-2xl opacity-0 shadow-[0_18px_40px_rgba(0,0,0,.55)] ring-1 ring-white/15" style={{ width: 310, height: 150, background: ISO.TH[t].g[0] }}>
        <div className="isoIn absolute inset-x-0 top-0" />
      </div>
      <ul className="relative mt-4 space-y-1 text-[14px] font-semibold text-white/90">
        <li className="tc-perk opacity-0">
          Every puzzle pays ×{BOARD_FACTORS[t]} <s className="text-white/45">×{BOARD_FACTORS[prev]}</s>
        </li>
        <li className="tc-perk opacity-0">Daily Solver +{Math.round(60 * BOARD_FACTORS[t])}</li>
        <li className="tc-perk opacity-0">{board > 7 ? `Levels cost a little more · ${round5(60 * BOARD_FACTORS[7])}+ a day` : PROMPT_LINE[t]}</li>
      </ul>
      <div className="tc-btns relative mt-6 flex w-full max-w-xs flex-col items-center gap-3 opacity-0">
        <button className="btn-primary w-full !py-3 text-base" onClick={onClose} data-testid="tierup-keep">
          Keep climbing
        </button>
        <button className="text-sm font-bold text-white underline" onClick={onOpenPath ?? onClose}>
          See your new board
        </button>
      </div>
    </div>
  );
}

/** Reduced motion: a simple "Level 5" banner instead of the panel. */
export function LevelBanner({ points, onDone }: { points: number; onDone: () => void }) {
  const p = levelAt(points);
  useEffect(() => {
    const t = setTimeout(onDone, 1400);
    return () => clearTimeout(t);
  }, [onDone]);
  return (
    <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/55" data-testid="level-banner">
      <PathBadge tier={p.tier} level={p.level} size={86} />
      <div className="mt-2 text-lg font-extrabold text-white">Level {p.level}</div>
    </div>
  );
}
