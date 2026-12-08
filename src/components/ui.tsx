import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft } from 'lucide-react';
import { addBackHandler, useNav } from '../lib/nav';
import type { Score } from '../lib/chess/evaluation';
import { SNAP, SOFT, UI_EASE, animate, haptic, reduced } from '../lib/motion';
import { GrabHandle, Sheet } from './Sheet';

/** Register an Android back-button handler while `active`. */
export function useBackHandler(fn: () => boolean | void, active = true) {
  useEffect(() => {
    if (!active) return;
    return addBackHandler(fn);
  }, [fn, active]);
}

export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  // A bottom sheet (centred on tablets): springs up, drags by its handle, and every close slides it away.
  // A tall one (Play Coach's options) scrolls inside, under 92% of the screen.
  return (
    <Sheet open={open} onClose={onClose} panelClass="card !safe-pb-5 max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain !rounded-t-[14px] !rounded-b-none !px-5 !pt-0 sm:!rounded-[14px]">
      <GrabHandle className="-mx-5 mb-1" />
      {title && <h2 className="mb-3 text-h2 font-extrabold tracking-[-0.01em]">{title}</h2>}
      {children}
    </Sheet>
  );
}

export function Header({ title, back = false, right, subtitle, leading, onBack }: { title: string; back?: boolean; right?: ReactNode; subtitle?: string; leading?: ReactNode; /** Back goes here instead of popping the screen (a tab's own sub-views). */ onBack?: () => void }) {
  const pop = useNav((s) => s.pop);
  return (
    <header className="safe-top sticky top-0 z-20 bg-stone-100 dark:bg-stone-950">
      <div className="flex min-h-14 items-center gap-1 px-2">
        {back && (
          <button className="hit-0.5 flex h-10 w-10 items-center justify-center rounded-full text-stone-700 active:bg-stone-200 dark:text-stone-200 dark:active:bg-stone-800" onClick={onBack ?? pop} aria-label="Back">
            <ChevronLeft size={24} strokeWidth={2.2} />
          </button>
        )}
        {leading && <div className="mr-1 flex shrink-0 items-center">{leading}</div>}
        <div className={`min-w-0 flex-1 ${back || leading ? '' : 'pl-3'}`}>
          <FitTitle title={title} />
          {subtitle && <div className="truncate text-meta text-stone-500">{subtitle}</div>}
        </div>
        <div className="flex items-center gap-1 pr-1">{right}</div>
      </div>
    </header>
  );
}

/**
 * The header's title (round 9): 20px, or 17px when that doesn't fit ("Check, checkmate &
 * stalemate"); cut with an ellipsis only if it still doesn't. Measured on mount, when the title
 * changes, once the fonts are in, and on resize.
 */
function FitTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const fit = () => {
      if (!alive) return;
      el.style.fontSize = '';
      // Any overflow at all shows the ellipsis, so no tolerance.
      const over = el.scrollWidth > el.clientWidth;
      el.style.fontSize = over ? '17px' : '';
      el.dataset.fit = over ? '17' : '20';
    };
    fit();
    void document.fonts?.ready.then(fit);
    // The room it has can change without the window resizing (the header's right side filling in).
    let w = el.clientWidth;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (el.clientWidth === w) return;
            w = el.clientWidth;
            fit();
          })
        : null;
    ro?.observe(el);
    addEventListener('resize', fit);
    return () => {
      alive = false;
      ro?.disconnect();
      removeEventListener('resize', fit);
    };
  }, [title]);
  return (
    <h1 ref={ref} className="truncate text-h2 font-extrabold tracking-[-0.015em]" data-testid="header-title">
      {title}
    </h1>
  );
}

export function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button aria-label={label} onClick={onClick} className="hit-0.5 flex h-10 w-10 items-center justify-center rounded-full text-stone-600 active:bg-stone-200 dark:text-stone-300 dark:active:bg-stone-800">
      {children}
    </button>
  );
}

/** The thumb's travel: it stretches a little mid-way (24 → 30 → 24px, as scaleX), SNAP + 60ms. */
export const SWITCH = { travel: 20, stretch: 30 / 24, d: SNAP.d + 60, track: 220 } as const;

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  const thumb = useRef<HTMLSpanElement>(null);
  const was = useRef(checked);
  useEffect(() => {
    if (was.current === checked) return;
    was.current = checked;
    const [a, b] = checked ? [0, SWITCH.travel] : [SWITCH.travel, 0];
    void animate(
      thumb.current,
      [{ transform: `translateX(${a}px)` }, { transform: `translateX(${(a + b) / 2}px) scaleX(${SWITCH.stretch})`, offset: 0.4 }, { transform: `translateX(${b}px)` }],
      { d: SWITCH.d, e: UI_EASE, fill: 'backwards' },
    );
  }, [checked]);
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
      <span className="text-body">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => {
          haptic('select');
          onChange(!checked);
        }}
        className="relative h-7 w-12 shrink-0 overflow-hidden rounded-full bg-stone-300 dark:bg-stone-700"
      >
        {/* The track crossfades to green (opacity only). */}
        <span className="absolute inset-0 rounded-full bg-brand-500" style={{ opacity: checked ? 1 : 0, transition: `opacity ${SWITCH.track}ms ease` }} />
        <span ref={thumb} className="absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.2)]" style={{ transform: `translateX(${checked ? SWITCH.travel : 0}px)` }} />
      </button>
    </label>
  );
}

/**
 * `dense`: tighter padding for four or more options on a small phone. One selection pill sits
 * behind the options and slides to the chosen one (translateX + width, 220 ms, SOFT) while the
 * labels' colours crossfade (round 9); still, it looks as before: white on light, stone-800 on dark.
 * Reduced motion: it jumps.
 */
/** A section title with something on its right (round 11): the title as everywhere, and a count in
 *  meta, muted, on the same baseline. An action (a button) goes in as it is. */
export function SectionHead({ title, right, className = '' }: { title: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={`mb-2 flex items-baseline justify-between gap-2 px-1 ${className}`}>
      <h2 className="section-title !mb-0 !px-0">{title}</h2>
      {typeof right === 'string' || typeof right === 'number' ? <span className="shrink-0 text-right text-meta text-stone-500 tabular-nums dark:text-stone-400">{right}</span> : right}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, dense = false }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; dense?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const at = useRef<{ x: number; w: number } | null>(null);
  /** Put the pill under the selected option; `slide` from where it was. */
  const place = (slide: boolean) => {
    const w = wrap.current;
    const pl = pill.current;
    if (!w || !pl) return;
    const btn = [...w.querySelectorAll<HTMLElement>('[data-value]')].find((b) => b.dataset.value === value);
    if (!btn) {
      pl.style.opacity = '0';
      at.current = null;
      return;
    }
    const to = { x: btn.offsetLeft, w: btn.offsetWidth };
    const from = at.current;
    if (from && from.x === to.x && from.w === to.w) return;
    pl.style.opacity = '1';
    pl.style.width = `${to.w}px`;
    pl.style.transform = `translateX(${to.x}px)`;
    at.current = to;
    if (slide && from && !reduced()) void animate(pl, [{ transform: `translateX(${from.x}px)`, width: `${from.w}px` }, { transform: `translateX(${to.x}px)`, width: `${to.w}px` }], { ...SOFT, d: 220, fill: 'none' });
  };
  useLayoutEffect(() => place(true)); // after every render: a new value slides, anything else is a no-op
  useEffect(() => {
    const w = wrap.current;
    if (!w || typeof ResizeObserver === 'undefined') return;
    // A resize (fonts, rotation, a badge count) re-places it without a slide.
    const ro = new ResizeObserver(() => {
      at.current = null;
      place(false);
    });
    ro.observe(w);
    w.querySelectorAll('[data-value]').forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, [options.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    // The track is a shade darker than whatever it sits on, so it shows on the page and on a card alike
    // (round 11: on a dark card the old stone-900 track vanished and the pill floated).
    <div ref={wrap} className="relative flex rounded-[8px] bg-stone-200 p-1 dark:bg-black/30" data-segmented>
      <span ref={pill} className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-[6px] bg-white opacity-0 shadow-[0_1px_2px_rgba(0,0,0,0.12)] dark:bg-stone-800 dark:shadow-none" data-testid="seg-pill" />
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          data-value={o.value}
          aria-pressed={value === o.value}
          className={`hit-y-1 relative flex min-w-0 flex-1 items-center justify-center rounded-[6px] py-2 font-bold whitespace-nowrap transition-colors duration-200 ${dense ? 'gap-1 px-1 text-body' : 'gap-1.5 px-3 text-item'} ${value === o.value ? 'text-stone-900 dark:text-white' : 'text-stone-600 active:text-stone-800 dark:text-stone-400'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A pane a segmented control swaps (round 9): when `k` changes, the element at the returned ref
 * (the new pane) fades in with a 12px slide from the side the selection moved toward (`order` is
 * the options' order), 180 ms. Reduced motion: a cut.
 */
export function usePaneSlide<E extends HTMLElement = HTMLDivElement>(k: string, order: readonly string[]) {
  const ref = useRef<E>(null);
  const prev = useRef(k);
  useLayoutEffect(() => {
    if (prev.current === k) return;
    const dir = order.indexOf(k) >= order.indexOf(prev.current) ? 1 : -1;
    prev.current = k;
    if (!reduced()) void animate(ref.current, [{ opacity: 0, transform: `translateX(${12 * dir}px)` }, { opacity: 1, transform: 'none' }], { d: 180, e: UI_EASE, fill: 'none' });
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return ref;
}

/**
 * Content a segmented control swaps, in a box: the new pane slides in (usePaneSlide); with
 * `height`, the box also eases from the old pane's height to the new one's (200 ms, SOFT), so what's
 * below moves rather than jumps. Reduced motion: a cut.
 */
export function PaneSwap({ k, order, height = false, className = '', children }: { k: string; order: readonly string[]; height?: boolean; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = usePaneSlide(k, order);
  const prev = useRef(k);
  // The pane's last laid-out height (an observer keeps it; on a swap it still holds the old pane's).
  const lastH = useRef<number | null>(null);
  useEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    lastH.current = el.offsetHeight;
    const ro = new ResizeObserver(() => (lastH.current = el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (prev.current === k) return;
    prev.current = k;
    const from = lastH.current;
    if (!height || reduced() || !inner.current || !box.current || from === null) return;
    const to = inner.current.offsetHeight;
    if (Math.abs(from - to) > 1) void animate(box.current, [{ height: `${from}px` }, { height: `${to}px` }], { ...SOFT, d: 200, fill: 'none' });
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} className={height ? 'overflow-hidden' : undefined} data-pane={k}>
      <div ref={inner} className={className}>
        {children}
      </div>
    </div>
  );
}

/**
 * A section that folds open in place (round 9): its height eases from closed to its content's height
 * and back (240 ms, SOFT); closed, it's out of the tab order. Reduced motion: it opens at once.
 */
export function Collapse({ open, children, className = '' }: { open: boolean; children: ReactNode; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  // React sets the closed height once; after that the effect owns it (so the start is measurable).
  const [init] = useState(() => (open ? undefined : 0));
  useLayoutEffect(() => {
    const e = el.current;
    if (!e || was.current === open) return;
    was.current = open;
    const from = e.offsetHeight;
    e.style.height = open ? '' : '0px';
    const to = open ? e.offsetHeight : 0;
    if (!reduced()) void animate(e, [{ height: `${from}px` }, { height: `${to}px` }], { ...SOFT, d: 240, fill: 'none' });
  }, [open]);
  return (
    <div ref={el} className={`overflow-hidden ${className}`} style={{ height: init }} inert={!open} aria-hidden={!open}>
      {children}
    </div>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

/** The number on an eval bar, chess.com style: no sign (the end it sits at says who), M3 for mates, 10+ when huge. */
export function evalBarText(s: Score): string {
  if (s.type === 'mate') return s.value === 0 ? '#' : `M${Math.abs(s.value)}`;
  const v = Math.abs(s.value) / 100;
  return v > 9.9 ? '10+' : v.toFixed(1);
}

/**
 * The evaluation bar beside a board (games, analysis, review): fixed white and charcoal halves in
 * both themes, as tall as the board, with an optional number at the end of the side ahead.
 */
export function EvalBar({ whitePct, orientation, score, width = 14 }: { whitePct: number; orientation: 'white' | 'black'; score?: Score; width?: number }) {
  const pct = Math.max(3, Math.min(97, whitePct));
  const whiteAhead = whitePct >= 50;
  const atBottom = whiteAhead === (orientation === 'white');
  return (
    <div
      className={`relative flex shrink-0 overflow-hidden rounded-[3px] bg-[#403d39] ring-1 ring-black/15 ${orientation === 'white' ? 'flex-col-reverse' : 'flex-col'}`}
      style={{ width }}
      data-testid="eval-bar"
    >
      {/* The white share springs to its new value (transform only). */}
      <div className={`absolute inset-x-0 h-full bg-white ${orientation === 'white' ? 'bottom-0 origin-bottom' : 'top-0 origin-top'}`} style={{ transform: `scaleY(${pct / 100})`, transition: `transform ${SOFT.d + 120}ms ${SOFT.e}` }} />
      {score && (
        <span
          data-art className={`absolute inset-x-0 text-center text-[10px] leading-none font-extrabold tracking-tight tabular-nums ${whiteAhead ? 'text-[#403d39]' : 'text-white'}`}
          style={{ [atBottom ? 'bottom' : 'top']: 3 }}
        >
          {evalBarText(score)}
        </span>
      )}
    </div>
  );
}

/** A friendly empty state: an icon, a line or two, and an optional action. */
/**
 * The one empty pattern (round 11): an icon in a soft circle, one small line saying what will
 * appear, and at most one action. `inCard`: tighter, for a card or a list that has nothing yet.
 */
export function EmptyState({ icon, text, action, inCard = false, testId = 'empty-state' }: { icon: ReactNode; text: ReactNode; action?: ReactNode; inCard?: boolean; testId?: string }) {
  return (
    <div className={`flex flex-col items-center gap-2 text-center ${inCard ? 'px-4 py-4' : 'px-6 py-10'}`} data-testid={testId}>
      <span className={`flex items-center justify-center rounded-full bg-stone-200/70 text-stone-500 dark:bg-white/[0.06] dark:text-stone-400 ${inCard ? 'h-10 w-10' : 'h-12 w-12'}`}>{icon}</span>
      <p className="max-w-xs text-small leading-snug text-stone-600 dark:text-stone-300">{text}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

/** Grey placeholder blocks while a screen loads (instead of a blank page). */
/** Loading placeholders in the content's own shape, with a shimmer: a list card's rows, or chart cards. */
export function Skeleton({ rows = 4, kind = 'list' }: { rows?: number; kind?: 'list' | 'charts' }) {
  if (kind === 'charts')
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading" data-testid="skeleton">
        {Array.from({ length: rows }, (_, i) => (
          <section key={i}>
            <div className="skel mb-2 h-3 w-36 rounded" />
            <div className="card flex h-32 items-end gap-2 !py-3">
              {[62, 84, 40, 72, 55, 90, 36].map((h, j) => (
                <div key={j} className="skel flex-1 rounded-[4px]" style={{ height: `${h - ((i * 7 + j * 3) % 18)}%` }} />
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  return (
    <div className="card divide-y divide-stone-100 overflow-hidden !p-0 dark:divide-white/[0.06]" aria-busy="true" aria-label="Loading" data-testid="skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-3 py-2.5">
          <div className="skel h-10 w-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="skel h-3.5 rounded" style={{ width: `${72 - (i % 3) * 12}%` }} />
            <div className="skel h-2.5 rounded" style={{ width: `${50 - (i % 2) * 12}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** An inline shimmer the size of a short word or number, for text that's still loading. */
export function SkelText({ w = '3em', className = '' }: { w?: string; className?: string }) {
  return <span className={`skel inline-block h-[0.8em] rounded align-[-0.05em] ${className}`} style={{ width: w }} aria-label="Loading" />;
}

/**
 * Shows `skeleton` until `ready`, then crossfades the content in (opacity and a 6px rise, 220ms).
 * Content that is ready on the first render just shows.
 */
export function Arrive({ ready, skeleton, children, inline = false, className = '' }: { ready: boolean; skeleton: ReactNode; children: ReactNode; inline?: boolean; className?: string }) {
  const was = useRef(ready);
  const el = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!ready || was.current) return;
    was.current = true;
    void animate(el.current, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { d: 220, e: UI_EASE, fill: 'backwards' });
  }, [ready]);
  if (!ready) return <>{skeleton}</>;
  return inline ? (
    <span ref={el as React.RefObject<HTMLSpanElement>} className={`inline-block ${className}`}>
      {children}
    </span>
  ) : (
    <div ref={el as React.RefObject<HTMLDivElement>} className={className}>
      {children}
    </div>
  );
}

/**
 * A top-aligned scrolling area with a soft fade at the bottom while there's more below (coach
 * panels). With `onMore`, a small "More" pill sits on the bottom edge while it overflows.
 */
/** `quiet`: no fade and no "More" pill (something below needs the edge, e.g. Play Coach's question). */
export function FadeScroll({ children, className = '', testId, onMore, quiet = false }: { children: ReactNode; className?: string; testId?: string; onMore?: () => void; quiet?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // At least a line hidden (padding alone overflows by a few px).
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 16);
    check();
    el.addEventListener('scroll', check, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', check);
      ro?.disconnect();
    };
  }, []);
  const area = (
    <div ref={ref} className={`min-h-0 flex-1 overflow-y-auto ${more && !quiet ? '[mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]' : ''} ${className}`} data-testid={testId}>
      {children}
    </div>
  );
  if (!onMore) return area;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {area}
      {more && !quiet && (
        <button
          // On the bubble's bottom edge, half outside it, so it never sits on a line of text.
          className="absolute bottom-0 left-1/2 z-10 flex -translate-x-1/2 translate-y-1/2 items-center gap-0.5 rounded-full bg-white py-0.5 pr-2 pl-2.5 text-meta font-bold text-[#312e2b] shadow-[0_1px_4px_rgba(0,0,0,0.3)]"
          onClick={onMore}
          data-testid="coach-more"
        >
          More <ChevronDown size={14} strokeWidth={2.6} />
        </button>
      )}
    </div>
  );
}
