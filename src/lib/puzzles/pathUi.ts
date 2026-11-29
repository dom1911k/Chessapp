// What the Puzzle Path's header and card show right now. The tally moves these on its own beats
// (the level flips when the bar crosses, the flame when the streak chip lands, a dot as the solve
// lands), so they're kept apart from the saved state, which is already final before anything
// animates. The per-frame parts (the odometer, the bar's width, "170 / 175") go straight to the
// elements registered here.
import { create } from 'zustand';

export interface PathUi {
  /** Points the level badges and labels describe. */
  points: number;
  streak: number;
  daily: number;
  /** This puzzle's "+N" beside the total (0 hides it). */
  gain: number;
  /** The pawn has tiles to walk on the Path (a green dot on its entry points). */
  behind: boolean;
  set(p: Partial<Omit<PathUi, 'set'>>): void;
}
/**
 * Finishing a board (rounds 8 and 9): from the solve until the board-complete moment lands the pawn
 * on the new board, the header crest and the path card stay on the old board, its bar full ("Wood ·
 * Level 20", "190 / 190"). `cap` is the old board's last point: while the hold is on, nothing shown
 * passes it (the store clamps `points`, the bar clamps its numbers), whatever the tally or the
 * moments are filling.
 */
export const boardHold = { on: false, cap: Infinity };
/** A points value as the header and card may show it right now. */
export const heldPoints = (points: number) => (boardHold.on ? Math.min(points, boardHold.cap) : points);

export const usePathUi = create<PathUi>((set) => ({ points: 0, streak: 0, daily: 0, gain: 0, behind: false, set: (p) => set(p.points === undefined ? p : { ...p, points: heldPoints(p.points) }) }));

/** Elements the tally drives directly (registered by PathCard and the puzzle header). */
export const pathEls: Partial<Record<'total' | 'gain' | 'fill' | 'track' | 'sweep' | 'tonext' | 'crest' | 'endBadge' | 'flame' | 'cardFlame' | 'dots', HTMLElement | null>> = {};
export const reg = (k: keyof typeof pathEls) => (el: HTMLElement | null) => {
  pathEls[k] = el;
};

/** Rolling digits (the shared odometer in lib/numbers). */
export { odo } from '../numbers';
