// Lasting goals across cups: three stars per tier, the styles you've beaten (codex) and your
// nemesis. Pure functions: given the finished cup and your progress, what changes.
import type { CupState } from './cup';
import { flawless } from './cup';
import type { CupsMeta } from './meta';
import type { NemesisRef } from './field';
import { QUIRKS } from '../lib/playerTypes';
import { TIERS } from './ladder';
import { TUNING } from './tuning';

export const STAR_NAMES = ['Win the cup', 'Win every game', `Win the final with ${TUNING.stars.finalAccuracy}%+ accuracy`];

/** Stars this cup earns (whether or not you had them already). */
export function starsEarned(c: CupState): boolean[] {
  const won = c.place === 'winner';
  const final = c.yours.find((r) => r.round === 2);
  return [won, won && flawless(c), won && (final?.accuracy ?? 0) >= TUNING.stars.finalAccuracy];
}

/** Total stars across tiers (21 in all). */
export const starCount = (stars: CupsMeta['stars']) => Object.values(stars).reduce((n, s) => n + (s?.filter(Boolean).length ?? 0), 0);
export const allStars = () => TIERS.length * 3;

/** The codex after a game against these types; which ones you beat for the first time. */
export function codexAfterGame(codex: CupsMeta['codex'], types: string[], won: boolean): { codex: CupsMeta['codex']; firsts: string[] } {
  const next = { ...codex };
  const firsts: string[] = [];
  for (const q of types) {
    const e = next[q] ?? { faced: 0, beaten: 0 };
    if (won && e.beaten === 0) firsts.push(q);
    next[q] = { faced: e.faced + 1, beaten: e.beaten + (won ? 1 : 0) };
  }
  return { codex: next, firsts };
}

/** Player types you've beaten in Cups. */
export const stylesBeaten = (codex: CupsMeta['codex']) => QUIRKS.filter((q) => (codex[q.id]?.beaten ?? 0) > 0).length;
export const codexDone = (codex: CupsMeta['codex']) => stylesBeaten(codex) === QUIRKS.length;

/** Your nemesis after a cup: beaten (cleared), angrier (knocked you out again) or newly made. */
export function nemesisAfterCup(prev: CupsMeta['nemesis'], c: CupState): { nemesis: CupsMeta['nemesis']; beaten: string | null } {
  if (prev && c.yours.some((r) => r.opponentId === prev.id && r.advanced)) return { nemesis: undefined, beaten: prev.id };
  const by = c.place !== 'winner' ? c.yours.find((r) => !r.advanced)?.opponentId : undefined;
  if (!by) return { nemesis: prev, beaten: null };
  if (prev?.id === by) return { nemesis: { ...prev, grudge: prev.grudge + 1, tier: c.tier }, beaten: null };
  if (prev) return { nemesis: prev, beaten: null };
  const p = c.players[by];
  const made: NemesisRef = { id: by, grudge: 1, tier: c.tier, ...(p?.stranger ? { stranger: p.stranger } : {}) };
  return { nemesis: made, beaten: null };
}

/** What a finished cup changes in your lasting progress: stars (and which are new), the nemesis. */
export function cupEnd(c: CupState, meta: Pick<CupsMeta, 'stars' | 'nemesis' | 'nemesesBeaten'>): { stars: boolean[]; newStars: boolean[]; patch: Partial<CupsMeta> } {
  const had = meta.stars[c.tier] ?? [false, false, false];
  const earned = starsEarned(c);
  const stars = had.map((h, i) => h || earned[i]);
  const newStars = earned.map((e, i) => e && !had[i]);
  // Leaving a cup doesn't make anyone your nemesis.
  const nem = c.withdrew ? { nemesis: meta.nemesis, beaten: null } : nemesisAfterCup(meta.nemesis, c);
  const nemesesBeaten = nem.beaten ? [...(meta.nemesesBeaten ?? []), nem.beaten] : meta.nemesesBeaten ?? [];
  return { stars, newStars, patch: { stars: { ...meta.stars, [c.tier]: stars }, nemesis: nem.nemesis, nemesesBeaten } };
}
