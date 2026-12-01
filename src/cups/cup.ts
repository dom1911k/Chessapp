// One cup from start to finish (pure state transitions; the store saves them). Round 10: a plain
// knockout tournament of real games, no power-ups of any kind.
import { opponentById } from '../lib/people';
import { ROUND_NAMES, YOU, defaultColor, roundRating, seedBracket, simulateRound, tierInfo, advances, type CupTier, type Place, type SimMatch } from './ladder';
import { buildField, type CupPlayer, type NemesisRef } from './field';
import { TUNING } from './tuning';

/** The moment that decided one of your games (for the chronicle). */
export interface Decisive {
  who: 'you' | 'them';
  san: string;
  moveNo: number;
  kind: 'blunder' | 'mistake' | 'brilliant' | 'great' | 'slip';
}

/** The biggest drop in a game you lost: shown on the cup report ("Where it turned"). */
export interface TurnMoment {
  ply: number;
  fenBefore: string;
  fenAfter: string;
  uci: string;
  /** "24… Qxb2??" */
  label: string;
  /** One line on why. */
  text: string;
  /** It went into your reviews. */
  reviewAdded: boolean;
}

/** How one of your games went. */
export interface RoundRecord {
  round: number;
  opponentId: string;
  /** The rating they played you at. */
  elo: number;
  color: 'w' | 'b';
  result: 'win' | 'loss' | 'draw';
  reason: string;
  advanced: boolean;
  /** Your moves in the game. */
  moves: number;
  opening?: string;
  accuracy?: number;
  /** Seconds left on your clock at the end. */
  clockLeft?: number;
  /** The game in the app's history (Game history, Game Review). */
  gameId?: number;
  /** The moment that decided it. */
  decisive?: Decisive;
  /** A lost game: where it turned. */
  turn?: TurnMoment;
}

export interface CupState {
  v: 3;
  id: string;
  tier: CupTier;
  seed: number;
  startedAt: number;
  /** The seven opponents, weakest seed first; field[6] is the favourite. */
  field: string[];
  /** Everyone in the cup (not you): name, types, character or stranger, seed rating. */
  players: Record<string, CupPlayer>;
  /** Players still in, per round: 8, then 4, 2, 1. */
  rounds: string[][];
  /** The bots' matches of each round played so far. */
  sims: SimMatch[][];
  yours: RoundRecord[];
  /** Set when you are out or have won. */
  place?: Place;
  endedAt?: number;
  /** Your nemesis is in this cup: they win their other matches (a stranger plays stronger per grudge). */
  nemesis?: { id: string; grudge: number };
  /** A cup started before round 10 with an all-character field: it plays on as it was (band ratings). */
  legacyField?: boolean;
  /** Player types you beat for the first time in this cup (styles you've beaten). */
  codexNew?: string[];
  /** What the finished cup changed: stars now held (and which are new), a frame unlocked. */
  ending?: { stars: boolean[]; newStars: boolean[]; frame?: string; perf: number | null };
  /** You left the cup before it was over. */
  withdrew?: boolean;
}

export interface CupOptions {
  recent?: string[];
  nemesis?: NemesisRef;
}

export function newCup(tier: CupTier, seed: number, now = Date.now(), opts: CupOptions = {}): CupState {
  const { field, players } = buildField(tier, seed, opts);
  const nem = opts.nemesis && opts.nemesis.tier === tier && players[opts.nemesis.id] ? { id: opts.nemesis.id, grudge: opts.nemesis.grudge } : undefined;
  return { v: 3, id: `${tier}-${now}`, tier, seed, startedAt: now, field, players, rounds: [seedBracket(field)], sims: [], yours: [], nemesis: nem };
}

/** Seed ratings for the simulated matches. */
export const simRatings = (c: CupState): Record<string, number> => Object.fromEntries(Object.values(c.players).map((p) => [p.id, p.rating]));

export const currentRound = (c: CupState) => c.rounds.length - 1;
export const roundName = (c: CupState, round = currentRound(c)) => ROUND_NAMES[Math.min(2, round)];
export const nameOf = (c: CupState, id: string) => (id === YOU ? 'You' : c.players[id]?.name ?? opponentById(id)?.name ?? id);

/** Does this result send you through? A win, or a draw with Black. */
export const cupAdvances = (result: 'win' | 'loss' | 'draw', color: 'w' | 'b') => advances(result, color);

/** Who you play next (null once the cup is over). */
export function yourOpponent(c: CupState): string | null {
  if (c.place) return null;
  const alive = c.rounds[currentRound(c)];
  const i = alive.indexOf(YOU);
  return i < 0 ? null : alive[i % 2 === 0 ? i + 1 : i - 1];
}

/** Your colour next game: White in the quarter-final, Black in the semi-final, the seed decides the final. */
export const yourColor = (c: CupState): 'w' | 'b' => defaultColor(currentRound(c), c.seed);

/** A stranger's own small offset from the round's rating (−15…+15, from their seed). */
const jitter = (seed: number) => ((seed >>> 0) % (2 * TUNING.ladder.strangerJitter + 1)) - TUNING.ladder.strangerJitter;

/** The cup's favourite: the character who fits the tier (none in a migrated cup, whose old field was all characters). */
export const isFavourite = (c: CupState, id: string) => !c.legacyField && !!c.players[id]?.character;

/**
 * The rating someone plays you at in a round. A character: their own rating (always). A stranger:
 * the round's rating in the band (rising to the final), give or take their own few points, plus a
 * nemesis's grudge.
 */
export function playRating(c: CupState, id: string, round = currentRound(c)): number {
  const p = c.players[id];
  if (p?.character && !c.legacyField) return opponentById(p.character)?.elo ?? p.rating;
  const [lo, hi] = tierInfo(c.tier).band;
  let r = roundRating(c.tier, round);
  if (p?.stranger) r = Math.max(lo, Math.min(hi, r + jitter(p.stranger.seed)));
  if (p?.stranger && c.nemesis?.id === id) r += TUNING.mastery.grudgeElo * Math.min(TUNING.mastery.maxGrudge, c.nemesis.grudge);
  return r;
}

/** Your opponent's rating this round (null once the cup is over). */
export function opponentRating(c: CupState): number | null {
  const opp = yourOpponent(c);
  return opp ? playRating(c, opp) : null;
}

/** Your result is in: play the round (your match plus the simulated ones) and move the bracket on. */
export function applyResult(c: CupState, rec: Omit<RoundRecord, 'round' | 'advanced'>, opts: { now?: number } = {}): CupState {
  const round = currentRound(c);
  const alive = c.rounds[round];
  const through = cupAdvances(rec.result, rec.color);
  const sims = simulateRound(alive, simRatings(c), c.seed, round, c.nemesis?.id);
  const next: string[] = [];
  for (let i = 0; i < alive.length; i += 2) {
    const [a, b] = [alive[i], alive[i + 1]];
    if (a === YOU || b === YOU) next.push(through ? YOU : rec.opponentId);
    else next.push(sims.find((m) => m.a === a && m.b === b)!.winner);
  }
  const out: CupState = { ...c, rounds: [...c.rounds, next], sims: [...c.sims, sims], yours: [...c.yours, { ...rec, round, advanced: through }] };
  if (!through) return finishOff({ ...out, place: placeFor(round), endedAt: opts.now ?? Date.now() });
  return next.length === 1 ? { ...out, place: 'winner', endedAt: opts.now ?? Date.now() } : out;
}

const placeFor = (round: number): Place => (round === 0 ? 'quarter' : round === 1 ? 'semi' : 'final');

/** Leaving the cup counts as going out in that round. */
export function withdraw(c: CupState, now = Date.now()): CupState {
  if (c.place) return c;
  const round = currentRound(c);
  const alive = c.rounds[round];
  const opp = yourOpponent(c)!;
  const sims = simulateRound(alive, simRatings(c), c.seed, round, c.nemesis?.id);
  const next = [];
  for (let i = 0; i < alive.length; i += 2) {
    const [a, b] = [alive[i], alive[i + 1]];
    next.push(a === YOU || b === YOU ? opp : sims.find((m) => m.a === a && m.b === b)!.winner);
  }
  return finishOff({ ...c, rounds: [...c.rounds, next], sims: [...c.sims, sims], place: placeFor(round), endedAt: now, withdrew: true });
}

/** After you are out, the bots play the bracket to the end, so it shows a champion. */
function finishOff(c: CupState): CupState {
  let cur = c;
  while (cur.rounds[cur.rounds.length - 1].length > 1) {
    const round = cur.rounds.length - 1;
    const alive = cur.rounds[round];
    const sims = simulateRound(alive, simRatings(c), c.seed + 100, round, c.nemesis?.id);
    cur = { ...cur, rounds: [...cur.rounds, sims.map((m) => m.winner)], sims: [...cur.sims, sims] };
  }
  return cur;
}

export const champion = (c: CupState): string | null => {
  const last = c.rounds[c.rounds.length - 1];
  return last.length === 1 ? last[0] : null;
};

/** Total moves you played in a cup (fastest-win record). */
export const cupMoves = (c: CupState) => c.yours.reduce((n, r) => n + r.moves, 0);

/** Has this round's game already been recorded (guards against double counting)? */
export const roundDone = (c: CupState, round: number) => c.yours.some((r) => r.round === round);

/**
 * Performance rating over your games: the average opponent rating + 400 × (W − L) / N, at most
 * 400 either side of that average. A draw counts as half a win and half a loss.
 */
export function performance(games: { elo: number; result: 'win' | 'loss' | 'draw' }[]): number | null {
  if (!games.length) return null;
  const avg = games.reduce((n, g) => n + g.elo, 0) / games.length;
  const w = games.filter((g) => g.result === 'win').length;
  const l = games.filter((g) => g.result === 'loss').length;
  const delta = Math.max(-400, Math.min(400, (400 * (w - l)) / games.length));
  return Math.round(avg + delta);
}

export const cupPerformance = (c: CupState) => performance(c.yours);

/** Every game won (no draws, no losses). */
export const flawless = (c: CupState) => c.place === 'winner' && c.yours.length > 0 && c.yours.every((r) => r.result === 'win');

/** The cup as remembered once it is over. */
export function summarize(c: CupState): import('./meta').CupSummary {
  const lost = c.yours.find((r) => !r.advanced);
  const champ = champion(c);
  const named = [...new Set([...c.yours.map((r) => r.opponentId), ...(champ && champ !== YOU ? [champ] : [])])];
  return {
    id: c.id,
    tier: c.tier,
    place: c.place ?? 'quarter',
    endedAt: c.endedAt ?? Date.now(),
    moves: cupMoves(c),
    eliminatedBy: lost?.opponentId,
    beaten: c.yours.filter((r) => r.advanced).map((r) => r.opponentId),
    flawless: flawless(c),
    perf: cupPerformance(c) ?? undefined,
    champion: champ ?? undefined,
    names: Object.fromEntries(named.filter((id) => id !== YOU).map((id) => [id, nameOf(c, id)])),
    withdrew: c.withdrew || undefined,
  };
}
