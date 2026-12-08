// The cup-won moment (round 10): a gold light, the trophy rising and brightening over slow rays,
// confetti (this is the win), "Champion", a stats row, the stars (new ones pop in) and any frame
// you unlocked, with your avatar in its new ring. A tap skips to the settled state; with reduced
// motion (or reopened later) it is settled at once. Plays once.
import { useEffect, useRef, useState } from 'react';
import { Share2, Star } from 'lucide-react';
import { CupTrophy } from '../../components/CupTrophy';
import { AvatarImg, useMyName } from '../../components/UserAvatar';
import { WearFrame } from '../../components/WearFrame';
import { BOUNCE, POP, SOFT, animate, buzz, reduced } from '../../lib/motion';
import { confettiRain, emit } from '../../lib/fx';
import { sfx } from '../../lib/sfx';
import { useSettings } from '../../lib/settings';
import { frameById } from '../../lib/avatars';
import { cupPerformance, type CupState } from '../cup';
import { STAR_NAMES } from '../mastery';
import { chronicle } from '../story';
import { shareChronicle } from '../share';
import { GoldLabel, bandText, tierName } from '../ui/bits';
import { fmtAcc } from '../../lib/numbers';

export function CupWon({ c, animate: play, onDone }: { c: CupState; animate: boolean; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const avatar = useSettings((s) => s.avatar);
  const myName = useMyName();
  const [settled, setSettled] = useState(!play || reduced());
  const ending = c.ending;
  const stars = ending?.stars ?? [true, false, false];
  const newStars = ending?.newStars ?? [false, false, false];
  const frame = ending?.frame ? frameById(ending.frame) : null;
  const acc = c.yours.filter((r) => r.accuracy !== undefined).map((r) => r.accuracy!);
  const perf = ending?.perf ?? cupPerformance(c);
  const stats: [string, string][] = [
    ['Performance', perf === null ? '–' : String(perf)],
    ['Accuracy', acc.length ? fmtAcc(acc.reduce((a, b) => a + b, 0) / acc.length) : '–'],
    ['Games', String(c.yours.length)],
  ];
  const finish = () => {
    if (settled) return;
    root.current?.getAnimations({ subtree: true }).forEach((a) => {
      // (The rays' slow spin is a CSS loop: it keeps going.)
      if (typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation) return;
      try {
        a.finish();
      } catch {
        a.cancel();
      }
    });
    setSettled(true);
  };
  useEffect(() => {
    if (settled) return;
    const o = root.current;
    if (!o) return;
    const q = (sel: string) => o.querySelector(sel);
    void animate(q('.cw-rays'), [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 0.5, transform: 'scale(1)' }], { d: 1200, e: 'cubic-bezier(.2,.9,.3,1)' });
    void animate(q('.cw-trophy'), [{ opacity: 0, transform: 'translateY(160px) scale(.5)', filter: 'brightness(3)' }, { opacity: 1, transform: 'none', filter: 'brightness(1)' }], { ...BOUNCE, d: BOUNCE.d + 200, delay: 120 });
    o.querySelectorAll('.cw-name span').forEach((el, k) => void animate(el, [{ transform: 'translateY(30px) scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { ...POP, delay: 520 + k * 45 }));
    void animate(q('.cw-sub'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { ...SOFT, delay: 820 });
    void animate(q('.cw-stats'), [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { ...SOFT, delay: 960 });
    o.querySelectorAll('.cw-card').forEach((el, k) => void animate(el, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { ...SOFT, delay: 1150 + k * 160 }));
    o.querySelectorAll('[data-new-star]').forEach((el, k) => void animate(el, [{ transform: 'scale(0) rotate(-90deg)' }, { transform: 'none' }], { ...BOUNCE, delay: 1450 + k * 140 }));
    void animate(q('.cw-btns'), [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { ...SOFT, delay: 1700 });
    const land = setTimeout(() => {
      const t = q('.cw-trophy');
      if (t) {
        const r = t.getBoundingClientRect();
        emit({ x: r.left + r.width / 2, y: r.top + r.height * 0.4, n: 40, shape: 'star', colors: ['#ffe27a', '#f7c631', '#fff3c4'], speed: [140, 380], life: [0.5, 1.1], size: [3, 8] });
      }
      confettiRain(innerWidth, 110);
      buzz([30, 40, 60]);
    }, 420);
    sfx('cupWon');
    const done = setTimeout(() => setSettled(true), 2600);
    return () => {
      clearTimeout(land);
      clearTimeout(done);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hide = settled ? '' : 'opacity-0';
  const name = 'Champion';
  return (
    <div ref={root} className="fixed inset-0 z-[70] flex flex-col overflow-y-auto bg-[#17140f] text-white" onClick={finish} data-testid="cup-won" data-settled={settled || undefined}>
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(circle at 50% 26%, rgba(242,181,28,.42), rgba(242,181,28,.08) 45%, transparent 70%)' }} />
      <div aria-hidden className={`cw-rays pointer-events-none absolute top-[24%] left-1/2 h-[640px] w-[640px] -translate-x-1/2 -translate-y-1/2 rounded-full ${hide}`} style={{ background: 'repeating-conic-gradient(rgba(255,226,140,.22) 0 7deg, transparent 7deg 18deg)', WebkitMask: 'radial-gradient(circle,#000 14%,transparent 64%)', mask: 'radial-gradient(circle,#000 14%,transparent 64%)', animation: 'ppspin 40s linear infinite', opacity: settled ? 0.5 : undefined }} />
      <div className="safe-pt-12 relative mx-auto flex w-full max-w-md flex-1 flex-col items-center px-5 pb-6 text-center">
        <div className={`cw-trophy ${hide}`}>
          <CupTrophy tier={c.tier} size={168} className="drop-shadow-[0_10px_24px_rgba(0,0,0,.5)]" />
        </div>
        <GoldLabel className="mt-3 !text-[#e3b341]">{tierName(c.tier)}</GoldLabel>
        <div className="cw-name mt-1 text-num-xl leading-none font-extrabold tracking-[-0.02em]" data-testid="cup-won-title">
          {[...name].map((ch, i) => (
            <span key={i} className={`inline-block ${hide}`}>
              {ch}
            </span>
          ))}
        </div>
        <p className={`cw-sub mt-2 text-item text-white/80 ${hide}`}>Three wins in a row against {bandText(c.tier)} players.</p>
        <div className={`cw-stats mt-4 grid w-full grid-cols-3 gap-2 ${hide}`} data-testid="cup-won-stats">
          {stats.map(([k, v]) => (
            <div key={k} className="rounded-[10px] bg-white/10 px-1 py-2 ring-1 ring-white/10">
              <div className="font-display text-num-xl leading-none font-extrabold tabular-nums">{v}</div>
              <div className="mt-1 text-caption font-semibold text-white/65">{k}</div>
            </div>
          ))}
        </div>
        <div className={`cw-card mt-3 w-full rounded-[12px] bg-white/[0.07] px-3.5 py-3 ring-1 ring-white/10 ${hide}`} data-testid="cup-won-stars">
          <div className="flex justify-center gap-2">
            {stars.map((on, i) => (
              <span key={i} data-new-star={newStars[i] || undefined} className="inline-block">
                <Star size={30} strokeWidth={1.8} className={on ? 'fill-[#f2b51c] text-[#c9910b]' : 'text-white/25'} />
              </span>
            ))}
          </div>
          <p className="mt-1.5 text-center text-small text-white/85">
            {newStars.some(Boolean) ? (
              <>
                <b className="text-[#f2b51c]">New:</b> {STAR_NAMES.filter((_, i) => newStars[i]).join('\u00a0· ')}
              </>
            ) : (
              `${stars.filter(Boolean).length} of 3 stars in the ${tierName(c.tier)}`
            )}
          </p>
        </div>
        {frame && (
          <div className={`cw-card mt-2 flex w-full items-center gap-3 rounded-[12px] bg-white/[0.07] px-3.5 py-3 text-left ring-1 ring-white/10 ${hide}`} data-testid="cup-won-frame">
            <AvatarImg id={avatar} frame={frame} size={52} />
            <span className="min-w-0 flex-1 text-small text-white/85">
              <b className="block text-white">New frame</b>
              {frame.name}
            </span>
            <WearFrame id={frame.id} onDark />
          </div>
        )}
        <div className={`cw-btns mt-auto flex w-full gap-2 pt-6 ${hide}`}>
          <button
            className="btn-secondary !min-h-14 !bg-white/10 !text-white"
            onClick={(e) => {
              e.stopPropagation();
              void shareChronicle(chronicle(c, myName), c.tier, true);
            }}
            data-testid="cup-won-share"
          >
            <Share2 size={18} /> Share
          </button>
          <button
            className="btn-primary !min-h-14 flex-1 text-cta !font-extrabold"
            onClick={(e) => {
              e.stopPropagation();
              onDone();
            }}
            data-testid="cup-won-back"
          >
            Back to the cups
          </button>
        </div>
      </div>
    </div>
  );
}
