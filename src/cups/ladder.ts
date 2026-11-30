// The cup ladder and the knockout bracket (pure, testable). Eight players: you, six strangers and
// the tier's character. Your games are real; the other matches are decided by rating odds.
import { kvGet, kvSet } from '../lib/db';
import { TUNING } from './tuning';

const L = TUNING.ladder;

export type CupTier = 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond' | 'elite' | 'champions';
export const TIERS = L.tiers.map((t) => t.id) as CupTier[];
export const tierInfo = (t: CupTier) => L.tiers.find((x) => x.id === t)!;
export const tierIndex = (t: CupTier) => TIERS.indexOf(t);
export const isTier = (t: string): t is CupTier => (TIERS as string[]).includes(t);

/** The character whose own rating sits in each band: the cup's favourite. */
export const TIER_CHARACTER: Record<CupTier, string> = { bronze: 'lily', silver: 'tom', gold: 'maya', platinum: 'jonas', diamond: 'priya', elite: 'marcus', champions: 'sofia' };

export const YOU = 'you';
export const ROUND_NAMES = ['Quarter-final', 'Semi-final', 'Final'];
export type Place = 'winner' | 'final' | 'semi' | 'quarter';

/** Small deterministic generator, so a cup replays the same way from its seed. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The rating your opponent plays at in a round of a tier (rising through the band). */
export function roundRating(tier: CupTier, round: number): number {
  const [lo, hi] = tierInfo(tier).band;
  return Math.round(lo + (hi - lo) * L.roundShare[Math.min(round, L.roundShare.length - 1)]);
}

/**
 * The bracket: you meet the weakest seed in the quarter-final, and the strongest three (with the
 * favourite, field[6]) are in the other half, so the final is the hardest match.
 */
export const seedBracket = (field: string[]) => [YOU, field[0], field[1], field[2], field[3], field[6], field[4], field[5]];

/** Chance that `a` beats `b` from their ratings. */
export const winChance = (ra: number, rb: number) => 1 / (1 + Math.pow(10, (rb - ra) / 400));

/** You go through with a win, or with a draw when you had Black. */
export const advances = (result: 'win' | 'loss' | 'draw', color: 'w' | 'b') => result === 'win' || (result === 'draw' && color === 'b');

/** White in the quarter-final, Black in the semi-final, and the seed decides the final. */
export const defaultColor = (round: number, seed: number): 'w' | 'b' => (round === 0 ? 'w' : round === 1 ? 'b' : seed % 2 ? 'w' : 'b');

export interface SimMatch {
  a: string;
  b: string;
  winner: string;
  /** Length of the game, for the news. */
  moves: number;
  /** Seconds the winner had left when it ended on time (for "flagged … with 3 seconds left"). */
  flagged?: number;
}

/** Plays the bots' matches of a round (everything except yours). */
export function simulateRound(alive: string[], ratings: Record<string, number>, seed: number, round: number, nemesis?: string): SimMatch[] {
  const r = rng(seed * 31 + round);
  const out: SimMatch[] = [];
  for (let i = 0; i < alive.length; i += 2) {
    const [a, b] = [alive[i], alive[i + 1]];
    if (a === YOU || b === YOU) continue;
    const roll = r();
    // Your nemesis is on a mission: they win their other matches.
    const winner = nemesis === a ? a : nemesis === b ? b : roll < winChance(ratings[a] ?? 800, ratings[b] ?? 800) ? a : b;
    const moves = Math.round(L.simMoves[0] + r() * (L.simMoves[1] - L.simMoves[0]));
    const m: SimMatch = { a, b, winner, moves };
    // Now and then a game is decided on the clock.
    if (r() < 0.18) m.flagged = 1 + Math.floor(r() * 9);
    out.push(m);
  }
  return out;
}

/** XP for where you finish. */
export function cupXp(tier: CupTier, place: Place): number {
  const bonus = L.xp.tierXpStep * tierIndex(tier);
  return place === 'winner' ? L.xp.winner + bonus : place === 'final' ? L.xp.final + bonus : place === 'semi' ? L.xp.semi + bonus : 0;
}

// ---- Trophies (kept under the old key, so every win so far carries over) ----------------

export type Trophies = Partial<Record<CupTier, number>>;
export const TROPHY_KEY = 'cupTrophies';
export const getTrophies = () => kvGet<Trophies>(TROPHY_KEY, {});
export async function addTrophy(tier: CupTier): Promise<Trophies> {
  const t = await getTrophies();
  const next = { ...t, [tier]: (t[tier] ?? 0) + 1 };
  await kvSet(TROPHY_KEY, next);
  return next;
}

/**
 * Which cups you can enter: Bronze; any tier whose band starts at or below your rating; and the
 * tier after any tier you've won. You aren't forced through cups far below you.
 */
export function tierOpen(tier: CupTier, t: Trophies, rating: number): boolean {
  const i = tierIndex(tier);
  if (i === 0) return true;
  if (tierInfo(tier).band[0] <= rating) return true;
  return (t[TIERS[i - 1]] ?? 0) > 0;
}

/** The tier whose band holds your rating (below Bronze: Bronze; above Champions: Champions). */
export function levelTier(rating: number): CupTier {
  const hit = TIERS.find((x) => rating >= tierInfo(x).band[0] && rating < tierInfo(x).band[1]);
  if (hit) return hit;
  return rating < tierInfo(TIERS[0]).band[0] ? TIERS[0] : TIERS[TIERS.length - 1];
}

/** "Your level" for the tier that holds your rating, "Challenge" for the one after it. */
export function tierTag(tier: CupTier, rating: number): 'level' | 'challenge' | null {
  const lv = tierIndex(levelTier(rating));
  const i = tierIndex(tier);
  return i === lv ? 'level' : i === lv + 1 ? 'challenge' : null;
}
