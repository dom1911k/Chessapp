// Next puzzle, chess.com style (round 10, 4.5): the solved board and coach card slide out to the
// left while the new ones slide in from the right (240 ms, SOFT, together); the header, the score
// row and the dock stay put. The old board and card are snapshotted (cloned in place) just before
// the new puzzle renders, so there's never a blank screen. Reduced motion: a cut.
import { useLayoutEffect, useRef } from 'react';
import { SOFT, animate, reduced } from '../lib/motion';

/** The parts that slide: marked `data-slide` in the puzzle player (the board, the coach card). */
function snapshot(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-slide]')].map((el) => {
    const r = el.getBoundingClientRect();
    const c = el.cloneNode(true) as HTMLElement;
    c.removeAttribute('data-slide');
    c.setAttribute('aria-hidden', 'true');
    c.dataset.slideGhost = '';
    // The ghost leaves as the board looked (a fresh clone would jump to its classes' end state).
    Object.assign(c.style, { opacity: getComputedStyle(el).opacity, transition: 'none', position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '30', pointerEvents: 'none' });
    document.body.appendChild(c);
    return c;
  });
}

/** `key` changes when the next puzzle shows; call `capture()` right before that. */
export function usePuzzleSlide(key: string | number) {
  const root = useRef<HTMLDivElement>(null);
  const ghosts = useRef<HTMLElement[] | null>(null);
  /** The coach card's height as it left: the score row under it stays put through the slide. */
  const cardH = useRef(0);
  const capture = () => {
    ghosts.current?.forEach((g) => g.remove());
    ghosts.current = !reduced() && root.current ? snapshot(root.current) : null;
    cardH.current = root.current?.querySelector<HTMLElement>('[data-slide="card"]')?.getBoundingClientRect().height ?? 0;
  };
  useLayoutEffect(() => {
    const gs = ghosts.current;
    ghosts.current = null;
    if (!gs?.length || !root.current) return;
    const w = root.current.getBoundingClientRect().width || innerWidth;
    const ease = { ...SOFT, d: 240 };
    gs.forEach((g) => void animate(g, [{ transform: 'none' }, { transform: `translateX(${-w}px)` }], { ...ease, fill: 'forwards' }).then(() => g.remove()));
    root.current.querySelectorAll<HTMLElement>('[data-slide]').forEach((el) => void animate(el, [{ transform: `translateX(${w}px)` }, { transform: 'none' }], ease));
    // A shorter new card keeps the old one's height while they slide, then eases to its own, so the
    // score row doesn't jump up under the leaving card.
    const card = root.current.querySelector<HTMLElement>('[data-slide="card"]');
    const from = cardH.current;
    const to = card?.getBoundingClientRect().height ?? 0;
    if (card && from > to + 1) {
      card.style.minHeight = `${from}px`;
      const t = setTimeout(() => {
        // fill none: once eased, nothing holds the card's height.
        void animate(card, [{ minHeight: `${from}px` }, { minHeight: `${to}px` }], { ...SOFT, d: 200, fill: 'none' });
        card.style.minHeight = '';
      }, ease.d);
      return () => {
        clearTimeout(t);
        card.style.minHeight = '';
      };
    }
  }, [key]);
  return { root, capture };
}
