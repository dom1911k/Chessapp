// Lasting Cups progress: cup history, stars, the styles you've beaten (codex), your nemesis, and
// avatar frames and titles kept from the old Laurel shop. Stored in the app's key-value table, so
// it is part of Settings → Backup.
import { create } from 'zustand';
import { kvGet, kvSet } from '../lib/db';
import { TIER_CHARACTER, isTier } from './ladder';
import type { NemesisRef } from './field';
import { TUNING } from './tuning';

export interface CupsMeta {
  /** 2 since round 10 (the economy was dropped once). */
  v: 2;
  /** Player types you faced most recently, newest first (cups avoid them). */
  recentQuirks: string[];
  /** Every finished cup (the cabinet and the report read it). */
  history: CupSummary[];
  /** Stars per tier: [won the cup, won every game, won the final with 80%+ accuracy]. */
  stars: Partial<Record<string, boolean[]>>;
  /** Player types: games against each, and wins (styles you've beaten). */
  codex: Record<string, { faced: number; beaten: number }>;
  /** Whoever last knocked you out, until you beat them. */
  nemesis?: NemesisRef;
  /** Nemeses you have beaten (player ids, once per victory). */
  nemesesBeaten: string[];
  /** Avatar frames and titles you own from before round 10 ('frame:gold', 'title:hunter'). */
  owned: string[];
}

/** One finished cup, as remembered afterwards. */
export interface CupSummary {
  id: string;
  tier: string;
  place: 'winner' | 'final' | 'semi' | 'quarter';
  endedAt: number;
  /** Your moves over the games played. */
  moves: number;
  /** Who knocked you out, and who you beat on the way (player ids). */
  eliminatedBy?: string;
  beaten: string[];
  /** Every game won. */
  flawless?: boolean;
  /** Your performance rating in the cup. */
  perf?: number;
  /** Who won it. */
  champion?: string;
  /** Names for the player ids above (strangers aren't characters). */
  names?: Record<string, string>;
  /** You left before it was over. */
  withdrew?: boolean;
}

const KEY = 'cupsMeta';
/** Shown once on the Cups tab after the round 10 migration. */
export const NOTICE_KEY = 'cupsNotice';
export const MIGRATION_NOTICE = 'Cups are plain tournaments now: no boons, charms or Laurels. Your trophies, stars and cup history are kept.';

export const EMPTY_META: CupsMeta = { v: 2, recentQuirks: [], history: [], stars: {}, codex: {}, nemesesBeaten: [], owned: [] };

/** Anything stored before round 10 (Laurels, boons, upgrades, Heat, sponsors…). */
type OldMeta = Partial<Omit<CupsMeta, 'v' | 'nemesis'>> & {
  v?: number;
  laurels?: number;
  unlocks?: string[];
  levels?: Record<string, number>;
  heatBest?: Record<string, number>;
  contractsDone?: number;
  nemesis?: { id: string; grudge: number; quirk?: string; tier: string; stranger?: NemesisRef['stranger'] };
};

/**
 * The once-only move to round 10. History, stars (a "won at Heat 3+" star counts as the new third
 * star), the codex, nemeses beaten and recent types stay; frames and titles from the Laurel shop
 * stay yours; Laurels, upgrade levels, Heat records and sponsor contracts go. A nemesis stays when
 * they can still come back under the new rules (characters only play in their own tier).
 */
export function migrateMeta(raw: OldMeta | null | undefined): { meta: CupsMeta; changed: boolean; hadOld: boolean } {
  if (!raw) return { meta: { ...EMPTY_META }, changed: false, hadOld: false };
  if (raw.v === 2) return { meta: { ...EMPTY_META, ...(raw as CupsMeta) }, changed: false, hadOld: false };
  const old = raw.nemesis;
  const nemesis: NemesisRef | undefined =
    old && isTier(old.tier) && (old.stranger || TIER_CHARACTER[old.tier] === old.id) ? { id: old.id, grudge: old.grudge, tier: old.tier, ...(old.stranger ? { stranger: old.stranger } : {}) } : undefined;
  const history = (raw.history ?? []).map((h) => {
    const x = h as CupSummary & { charmsUsed?: number; secondChance?: boolean; heat?: number };
    const { charmsUsed: _c, secondChance: _s, heat: _h, ...rest } = x;
    void _c;
    void _s;
    void _h;
    return rest;
  });
  const meta: CupsMeta = {
    v: 2,
    recentQuirks: raw.recentQuirks ?? [],
    history,
    stars: raw.stars ?? {},
    codex: raw.codex ?? {},
    nemesis,
    nemesesBeaten: raw.nemesesBeaten ?? [],
    owned: (raw.unlocks ?? []).filter((u) => u.startsWith('frame:') || u.startsWith('title:')),
  };
  const hadOld = !!(raw.laurels || raw.unlocks?.length || history.length || Object.keys(raw.stars ?? {}).length || Object.keys(raw.levels ?? {}).length);
  return { meta, changed: true, hadOld };
}

interface MetaStore extends CupsMeta {
  loaded: boolean;
  load(): Promise<void>;
  /** Remember types you just faced. */
  faced(types: string[]): Promise<void>;
  /** A cup is over: remember it. */
  recordCup(c: CupSummary): Promise<void>;
  /** Change several fields at once and save (cup end: stars, codex, nemesis). */
  patch(p: Partial<CupsMeta>): Promise<void>;
}

const save = (m: CupsMeta) => kvSet(KEY, m);
const pick = (s: MetaStore): CupsMeta => ({ v: 2, recentQuirks: s.recentQuirks, history: s.history, stars: s.stars, codex: s.codex, nemesis: s.nemesis, nemesesBeaten: s.nemesesBeaten, owned: s.owned });

export const useCupsMeta = create<MetaStore>((set, get) => ({
  ...EMPTY_META,
  loaded: false,
  async load() {
    if (get().loaded) return;
    const { meta, changed, hadOld } = migrateMeta(await kvGet<OldMeta | null>(KEY, null));
    set({ ...meta, loaded: true });
    if (changed) {
      await save(meta);
      if (hadOld) await kvSet(NOTICE_KEY, [MIGRATION_NOTICE]);
    }
  },
  async faced(types) {
    const recent = [...types, ...get().recentQuirks.filter((q) => !types.includes(q))].slice(0, TUNING.quirks.recentMemory);
    set({ recentQuirks: recent });
    await save(pick(get()));
  },
  async recordCup(c) {
    if (get().history.some((h) => h.id === c.id)) return;
    set({ history: [...get().history, c] });
    await save(pick(get()));
  },
  async patch(p) {
    set(p);
    await save(pick(get()));
  },
}));
