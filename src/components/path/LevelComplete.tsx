// Level complete, chess.com style (round 10, 4.6; replaces round 8's level-up panel):
// 1. the path takes the screen under the header with a diagonal wipe from the top-right corner;
// 2. the pawn hops on; the tile flashes white and a green check stamps onto it with a glow ring;
// 3. a dark card wipes up diagonally from the bottom-left, × top-right, Continue and Share below;
// 4. a big white puzzle-piece silhouette shrinks onto the badge and fills into the real PathBadge as
//    a glow disc fades in behind it; 5. small squares in the board's colours drift down for ~3 s.
// "You Completed Level 6!" sits under the badge from the start of the card. A tap during the
// sequence skips to the settled card; nothing closes by itself (the card is the stop). Continue is
// Next puzzle; × goes back to the solved puzzle.
import { useEffect, useRef, useState } from 'react';
import { Share2, X } from 'lucide-react';
import { Share } from '@capacitor/share';
import { BOUNCE, SOFT, animate, buzz, reduced, sleep, token, tween, type Token } from '../../lib/motion';
import { emit } from '../../lib/fx';
import { sfx } from '../../lib/sfx';
import { boardName, levelAt, markPathSeen } from '../../lib/puzzles/path';
import { buildScene, cellPoint, pathTag, walkTiles, type WPos } from '../../lib/puzzles/walk';
import { ISO } from '../../lib/puzzles/world';
import { PathBadge, PZ } from './PathUI';
import { CHIPS_T } from './LevelUp';

const wpos = (points: number): WPos => {
  const p = levelAt(points);
  return p.board > 7 ? { i: 7, l: 19 } : { i: p.board, l: p.level - 1 };
};

/** The path's wipe: the visible part is where x − y ≥ t (top-right corner first), t from 1 to −1. */
const wipeTR = (t: number) => `polygon(${t * 100}% 0%, 100% 0%, 100% ${(1 - t) * 100}%)`;
/** The card's wipe: where x − y ≤ s (bottom-left corner first), s from −1 to 1. */
const wipeBL = (s: number) => `polygon(0% ${-s * 100}%, 0% 100%, ${(s + 1) * 100}% 100%)`;

export function LevelComplete({ from, to, top, instant, onContinue, onClose }: { from: number; to: number; /** The board's top edge: the header stays above the path. */ top: number; instant: boolean; onContinue: () => void; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const sil = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLDivElement>(null);
  const glow = useRef<HTMLDivElement>(null);
  const run = useRef<Token>(token());
  const [cardOn, setCardOn] = useState(false);
  const [settled, setSettled] = useState(false);
  const a = wpos(from);
  const b = wpos(to);
  const done = a.i === b.i ? b.l : 20;
  const tier = a.i;

  /** Skip to the settled card. */
  const settle = () => {
    if (settled) return;
    run.current.skip = true;
    setCardOn(true);
    setSettled(true);
    requestAnimationFrame(() => {
      [card.current, sil.current, badge.current, glow.current].forEach((el) => el?.getAnimations().forEach((x) => x.cancel()));
      if (card.current) card.current.style.clipPath = 'none';
      if (sil.current) sil.current.style.opacity = '0';
      if (badge.current) badge.current.style.opacity = '1';
      if (glow.current) glow.current.style.opacity = '0.55';
    });
  };

  useEffect(() => {
    const h = host.current;
    if (!h) return;
    const tk = token();
    run.current = tk;
    const H = h.clientHeight;
    const start = instant ? b : a;
    const sc = buildScene(h, { b: start.i, lvl: start.l, w0: start.i, w1: Math.min(7, Math.max(b.i, start.i) + 1), mt: 60, ...pathTag() }, 'lc');
    const pp = cellPoint(sc, start);
    let camY = H * 0.56 - pp.y;
    const put = () => (sc.inner.style.transform = `translateY(${camY.toFixed(1)}px)`);
    put();
    let cv = 0;
    sc.follow = (y) => {
      cv = cv * 0.82 + (H * 0.56 - y - camY) * 0.028;
      camY += cv;
      put();
    };
    void markPathSeen(levelAt(to).start);
    void (async () => {
      if (reduced()) return settle();
      if (!instant) {
        // 1 · The diagonal wipe from the top-right corner.
        sfx('open');
        await tween(300, (k) => (h.style.clipPath = wipeTR(1 - 2 * (1 - Math.pow(1 - k, 2)))), tk);
        h.style.clipPath = 'none';
        if (tk.skip) return;
        await sleep(160, tk);
        // 2 · The hop: the tile flashes white and the check stamps on.
        await walkTiles(sc, a, b, 620, 1.1, tk, undefined, 'stamp');
        if (tk.skip) return;
        await sleep(520, tk);
        if (tk.skip) return;
      } else h.style.clipPath = 'none';
      // 3 · The card wipes up from the bottom-left.
      setCardOn(true);
      await new Promise((r) => requestAnimationFrame(r));
      const c = card.current;
      if (!c || tk.skip) return;
      sfx('levelUp');
      await tween(300, (k) => (c.style.clipPath = wipeBL(-1 + 2 * (1 - Math.pow(1 - k, 2)))), tk);
      c.style.clipPath = 'none';
      if (tk.skip) return;
      // 4 · The silhouette shrinks onto the badge with a little overshoot, then fills into it.
      await animate(sil.current, [{ transform: 'scale(2.5) rotate(-14deg)', opacity: 1 }, { transform: 'scale(1) rotate(-14deg)', opacity: 1 }], { ...BOUNCE, d: 300, fill: 'forwards' });
      if (tk.skip) return;
      buzz(28);
      void animate(sil.current, [{ opacity: 1 }, { opacity: 0 }], { d: 260, fill: 'forwards' });
      void animate(badge.current, [{ opacity: 0, filter: 'brightness(3)' }, { opacity: 1, filter: 'brightness(1)' }], { d: 320, e: 'ease-out', fill: 'forwards' });
      void animate(glow.current, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' }, { opacity: 0.55, transform: 'translate(-50%,-50%) scale(1)' }], { ...SOFT, fill: 'forwards' });
      // 5 · Quiet particles: small squares in the board's colours drift down.
      const r = badge.current?.getBoundingClientRect();
      if (r) emit({ x: r.left + r.width / 2, y: r.top + r.height / 2, n: 36, shape: 'confetti', colors: CHIPS_T[tier], speed: [40, 150], angle: -90, spread: 360, gravity: 26, drag: 0.965, life: [2.2, 3.2], size: [1.6, 3] });
      await sleep(400, tk);
      if (!tk.skip) setSettled(true);
    })();
    return () => {
      tk.skip = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const share = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = `I completed Level ${done} of the ${boardName(tier)} board in Chess Coach.`;
    try {
      await Share.share({ title: `Level ${done}`, text });
    } catch {
      /* no share sheet here */
    }
  };

  return (
    <>
      {/* 1–2 · The path, under the header */}
      <div
        ref={host}
        className="fixed inset-x-0 bottom-0 z-[56] overflow-hidden"
        style={{ top, background: ISO.TH[a.i].g[0], clipPath: instant ? 'none' : wipeTR(1) }}
        onClick={settle}
        data-testid="level-path"
      >
        <div className="isoIn absolute inset-x-0 top-0 will-change-transform" />
        <div className="wlight" />
      </div>
      {/* 3–6 · The card */}
      {cardOn && (
        <div ref={card} className="fixed inset-0 z-[70] flex flex-col bg-[#262421] text-white" style={{ clipPath: settled ? 'none' : wipeBL(-1) }} onClick={settle} data-testid="level-card" data-settled={settled || undefined}>
          <button
            className="safe-top absolute top-2 right-2 z-10 flex h-11 w-11 items-center justify-center rounded-full text-white/70 active:bg-white/10"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Close"
            data-testid="level-card-close"
          >
            <X size={22} />
          </button>
          <div className="relative flex flex-1 flex-col items-center justify-center px-6 text-center">
            <div className="relative h-[150px] w-[150px]">
              <div ref={glow} className="pointer-events-none absolute top-1/2 left-1/2 h-[230px] w-[230px] rounded-full opacity-0" style={{ background: 'radial-gradient(circle, rgba(255,236,190,.5), rgba(255,236,190,0) 66%)', transform: 'translate(-50%,-50%)' }} />
              <div ref={badge} className="absolute inset-0 flex items-center justify-center opacity-0" data-testid="level-card-badge">
                <PathBadge tier={tier} level={done} size={132} tilt={-14} />
              </div>
              <div ref={sil} className="absolute inset-0 flex items-center justify-center" style={{ transform: 'scale(2.5) rotate(-14deg)' }} data-testid="level-card-sil">
                <svg viewBox="0 0 60 60" width="132" height="132">
                  <path d={PZ} fill="#fff" />
                </svg>
              </div>
            </div>
            <div className="mt-6 text-[26px] leading-tight font-extrabold tracking-[-0.01em]" data-testid="level-card-text">
              You Completed Level {done}!
            </div>
          </div>
          <div className="safe-bottom space-y-2 px-5 pb-4">
            <button
              className="btn-primary !min-h-14 w-full text-[17px] !font-extrabold"
              onClick={(e) => {
                e.stopPropagation();
                onContinue();
              }}
              data-testid="level-card-continue"
            >
              Continue
            </button>
            <button className="flex w-full items-center justify-center gap-1.5 py-2 text-sm font-bold text-white/75" onClick={share} data-testid="level-card-share">
              <Share2 size={15} /> Share
            </button>
          </div>
        </div>
      )}
    </>
  );
}
