// Who plays in a cup (round 10): six strangers at the cup's rating, built like Quick match
// opponents (a chess.com-style username, a default avatar, 0–2 player types), and the character
// whose own rating sits in the band: the favourite, top seed, in the other half of the bracket.
// Everything comes from the cup's seed. Pure.
import { opponentById } from '../lib/people';
import { avatarFor, drawTypes, makeUsername, seeded, type Stranger } from '../lib/people/stranger';
import { TIER_CHARACTER, rng, tierInfo, type CupTier } from './ladder';

export interface CupPlayer {
  id: string;
  name: string;
  /** Seed rating for the simulated matches (not the rating they play you at). */
  rating: number;
  types: string[];
  /** One of the app's characters (plays you at their own rating). */
  character?: string;
  /** A stranger: the whole person, so a nemesis comes back identical. */
  stranger?: Stranger;
}

export interface NemesisRef {
  /** The character's id or the stranger's player id. */
  id: string;
  grudge: number;
  tier: string;
  /** A stranger nemesis: stored whole (same name, avatar and types when they return). */
  stranger?: Stranger;
}

export const strangerId = (seed: number) => `s${seed >>> 0}`;

/** A stranger for a cup: name, default avatar and 0–2 types, all from one seed. */
export function cupStranger(seed: number, rating: number, avoid: string[] = []): Stranger {
  const r = seeded(seed);
  const name = makeUsername(r);
  return { seed, name, avatar: avatarFor(name), rating, types: drawTypes(rating, r, avoid) };
}

export function strangerPlayer(s: Stranger, simRating: number): CupPlayer {
  return { id: strangerId(s.seed), name: s.name, rating: simRating, types: s.types, stranger: s };
}

/** A character in their own tier: the favourite (simulated at the top of the band). */
export function characterPlayer(id: string, simRating?: number): CupPlayer {
  const o = opponentById(id);
  return { id, name: o?.name ?? id, rating: simRating ?? o?.elo ?? 800, types: o?.types ?? [], character: id };
}

/**
 * The seven opponents, weakest seed first and the character last (field[6], the top seed in the
 * other half), with every player's details. A nemesis from this tier comes back: the character is
 * there anyway; a stranger takes the last stranger's place in the other half (field[5]), so you
 * can only meet them in the final.
 */
export function buildField(tier: CupTier, seed: number, opts: { recent?: string[]; nemesis?: NemesisRef } = {}): { field: string[]; players: Record<string, CupPlayer> } {
  const r = rng(seed);
  const [lo, hi] = tierInfo(tier).band;
  const mid = Math.round((lo + hi) / 2);
  const avoid = [...(opts.recent ?? [])];
  const players: Record<string, CupPlayer> = {};
  const field: string[] = [];
  for (let i = 0; i < 6; i++) {
    const s = cupStranger(1 + Math.floor(r() * 2 ** 31), mid, avoid);
    // Different people in one cup, and a spread of types (soft: only while others are left).
    if (players[strangerId(s.seed)]) continue;
    avoid.push(...s.types);
    const p = strangerPlayer(s, Math.round(lo + ((hi - lo) * i) / 5));
    players[p.id] = p;
    field.push(p.id);
  }
  const char = characterPlayer(TIER_CHARACTER[tier], hi);
  players[char.id] = char;
  field.push(char.id);
  const nem = opts.nemesis;
  if (nem?.stranger && nem.tier === tier && !players[nem.id]) {
    const out = field[5];
    const p = strangerPlayer(nem.stranger, players[out].rating);
    delete players[out];
    players[p.id] = p;
    field[5] = p.id;
  }
  return { field, players };
}
