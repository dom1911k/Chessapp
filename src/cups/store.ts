// The cup in progress (saved between rounds). Round 10: a cup game is a real game in the app's own
// play store, exactly like Quick match, opened full screen from the Cups tab. When it ends, the play
// store hands the result here (cupGameEnded) before its result sheet shows.
import { create } from 'zustand';
import { kvGet, kvSet } from '../lib/db';
import { usePlay } from '../lib/store/play';
import { moveNo } from '../lib/review';
import type { GameRecord, PlyRecord, SavedGame } from '../lib/store/types';
import { applyResult, currentRound, newCup, playRating, roundDone, summarize, withdraw, yourColor, yourOpponent, type CupState, type RoundRecord, type TurnMoment } from './cup';
import { characterPlayer, strangerId, type CupPlayer } from './field';
import { addTrophy, getTrophies, isTier, type CupTier, type Trophies } from './ladder';
import { useCupsMeta } from './meta';
import { codexAfterGame, codexDone, cupEnd, starCount, allStars } from './mastery';
import { addCupReviews } from './bridge';
import { decisiveMoment } from './story';
import { TUNING } from './tuning';

const KEY = 'cupState';
/** Cups' own game slot before round 10: a game left mid-way there is discarded (the round restarts). */
const OLD_GAME_KEY = 'cupGame';

export type CupView = 'list' | 'hub' | 'prematch' | 'cabinet';

/** A cup stored before round 10 (v2): boons, charms, gold, Heat, sponsors… */
type OldCup = Omit<Partial<CupState>, 'v' | 'yours'> & { v?: number; ratings?: Record<string, number>; quirks?: Record<string, string>; yours?: (RoundRecord & { replayed?: boolean; gold?: number; events?: unknown; greats?: number })[] };

/**
 * A cup in progress carries over (bumped to v3): its tier, seed, field, rounds, results, your records
 * and nemesis stay; everything from the economy goes. Its field is all characters, so it plays on
 * as it was (band ratings, each with the type it had). Older formats can't continue.
 */
export function migrateCup(raw: OldCup | null | undefined): CupState | null {
  if (!raw) return null;
  if (raw.v === 3) return raw as unknown as CupState;
  if (raw.v !== 2 || !raw.field || !raw.rounds || !raw.tier || !isTier(raw.tier)) return null;
  const players: Record<string, CupPlayer> = {};
  for (const id of raw.field) {
    const p = characterPlayer(id, raw.ratings?.[id]);
    players[id] = { ...p, types: raw.quirks?.[id] ? [raw.quirks[id]] : [] };
  }
  const yours: RoundRecord[] = (raw.yours ?? [])
    .filter((r) => !r.replayed)
    .map((r) => {
      const { replayed: _r, gold: _g, events: _e, greats: _gr, ...rest } = r;
      void _r;
      void _g;
      void _e;
      void _gr;
      return rest;
    });
  return {
    v: 3,
    id: raw.id ?? `${raw.tier}-${raw.startedAt ?? Date.now()}`,
    tier: raw.tier,
    seed: raw.seed ?? 1,
    startedAt: raw.startedAt ?? Date.now(),
    field: raw.field,
    players,
    rounds: raw.rounds,
    sims: raw.sims ?? [],
    yours,
    place: raw.place,
    endedAt: raw.endedAt,
    nemesis: raw.nemesis ? { id: raw.nemesis.id, grudge: raw.nemesis.grudge } : undefined,
    legacyField: true,
    codexNew: raw.codexNew,
  };
}

interface CupStore {
  cup: CupState | null;
  trophies: Trophies;
  loaded: boolean;
  /** Which Cups screen shows (Home's cup card opens the pre-match screen). */
  view: CupView;
  load(): Promise<void>;
  setView(v: CupView): void;
  /** Start a cup of this tier (a new seed unless given). */
  enter(tier: CupTier, seed?: number): Promise<void>;
  /**
   * Start (or resume) this round's game through the play store. False when a Play-tab game is in
   * progress: one game at a time, so the cup waits.
   */
  startMatch(): Promise<boolean>;
  /** Leave the cup: it counts as going out in this round. */
  leave(): Promise<void>;
  /** Close a finished cup and go back to the cups. */
  close(): void;
  /** "Enter the Gold Cup again": a new cup of the same tier. */
  again(): Promise<void>;
  /** A finished game's result goes into the cup (once per round). */
  settle(r: CupGameResult): Promise<void>;
  /** Playtest tools (dev-shortened cups for recordings and the harness). */
  dev: { result(r: 'win' | 'loss' | 'draw', accuracy?: number): Promise<void> };
}

const save = (c: CupState | null) => kvSet(KEY, c);

/** What one finished game tells the cup (from the play store, or a dev shortcut). */
export interface CupGameResult {
  cupId: string;
  round: number;
  player: string;
  color: 'w' | 'b';
  elo: number;
  result: 'win' | 'loss' | 'draw';
  reason: string;
  moves: number;
  opening?: string;
  accuracy?: number;
  clockLeft?: number;
  gameId?: number;
  plies?: PlyRecord[];
  biggestPly?: number | null;
}

/** Is a Play-tab game in progress (not a cup game)? Then the cup waits. */
export function playBusy(): SavedGame | null {
  const s = usePlay.getState();
  return s.game && !s.game.cup && s.phase !== 'over' && s.phase !== 'setup' && s.phase !== 'loading' ? s.game : null;
}

/** This cup's game in the play store, unfinished. */
export function cupGameRunning(c: CupState | null): SavedGame | null {
  const s = usePlay.getState();
  return c && s.game?.cup?.id === c.id && s.phase !== 'over' && s.phase !== 'setup' && s.phase !== 'loading' ? s.game : null;
}

export const useCup = create<CupStore>((set, get) => {
  const put = async (cup: CupState | null) => {
    await save(cup);
    set({ cup });
  };

  /** A game's result goes into the cup: the round, the codex, and at the end stars, trophy, frames. */
  const settle = async (g: CupGameResult) => {
    const c = get().cup;
    if (!c || c.id !== g.cupId || roundDone(c, g.round) || currentRound(c) !== g.round) return;
    const plies = g.plies ?? [];
    const big = g.biggestPly ?? null;
    const bp = big !== null ? plies[big] : undefined;
    // The biggest mistake goes into your reviews ("From a cup"), whatever the result.
    let reviewAdded = false;
    if (bp?.comment?.bestUci)
      reviewAdded = (await addCupReviews(`${c.id}-${g.round}`, [{ fenBefore: bp.fenBefore, playedUci: bp.uci, playedSan: bp.san, bestUci: bp.comment.bestUci, themes: bp.comment.themes, explanation: bp.comment.text }])) > 0;
    let turn: TurnMoment | undefined;
    if (g.result === 'loss' && bp && big !== null) {
      const mark = bp.classification === 'blunder' ? '??' : bp.classification === 'mistake' ? '?' : '?!';
      turn = { ply: big, fenBefore: bp.fenBefore, fenAfter: bp.fenAfter, uci: bp.uci, label: `${moveNo(plies, big)} ${bp.san}${mark}`, text: bp.comment?.text?.[0] ?? '', reviewAdded };
    }
    const rec: Omit<RoundRecord, 'round' | 'advanced'> = {
      opponentId: g.player,
      elo: g.elo,
      color: g.color,
      result: g.result,
      reason: g.reason,
      moves: g.moves,
      opening: g.opening,
      accuracy: g.accuracy,
      clockLeft: g.clockLeft,
      gameId: g.gameId,
      decisive: plies.length ? decisiveMoment(plies, g.color, g.result) : undefined,
      turn,
    };
    let next = applyResult(c, rec);
    // Styles you've beaten: beating someone with a type counts that type.
    const meta = useCupsMeta.getState();
    const types = c.players[g.player]?.types ?? [];
    const wasDone = codexDone(meta.codex ?? {});
    const cx = codexAfterGame(meta.codex ?? {}, types, g.result === 'win');
    await meta.patch({ codex: cx.codex });
    if (cx.firsts.length) next = { ...next, codexNew: [...(next.codexNew ?? []), ...cx.firsts] };
    if (!wasDone && codexDone(cx.codex)) next = { ...next, ending: { ...(next.ending ?? { stars: [], newStars: [], perf: null }), frame: next.ending?.frame ?? 'hunter' } };
    if (next.place) next = await finish(next);
    await put(next);
  };

  /** The cup is over: remember it, stars and nemesis, the trophy and any frame it unlocked. */
  const finish = async (c: CupState): Promise<CupState> => {
    const meta = useCupsMeta.getState();
    await meta.recordCup(summarize(c));
    const before = starCount(meta.stars);
    const end = cupEnd(c, meta);
    await meta.patch(end.patch);
    let trophies = get().trophies;
    let frame = c.ending?.frame;
    if (c.place === 'winner') {
      const had = (trophies[c.tier] ?? 0) > 0;
      trophies = await addTrophy(c.tier);
      set({ trophies });
      if (!had) frame = `tier-${c.tier}`;
    }
    const after = starCount(useCupsMeta.getState().stars);
    if (before < allStars() && after === allStars()) frame = frame ?? 'grand';
    const perf = summarize(c).perf ?? null;
    return { ...c, ending: { stars: end.stars, newStars: end.newStars, frame, perf } };
  };

  return {
    cup: null,
    trophies: {},
    loaded: false,
    view: 'list',

    async load() {
      if (get().loaded) return;
      const raw = await kvGet<OldCup | null>(KEY, null);
      const cup = migrateCup(raw);
      if (raw && (raw.v ?? 0) !== 3) await save(cup);
      // A game left mid-way in Cups' old game slot is discarded: that round restarts from move 1.
      if (await kvGet<unknown>(OLD_GAME_KEY, null)) await kvSet(OLD_GAME_KEY, null);
      await useCupsMeta.getState().load();
      set({ cup, trophies: await getTrophies(), loaded: true, view: cup ? 'hub' : 'list' });
    },

    setView(view) {
      set({ view });
    },

    async enter(tier, seed) {
      const meta = useCupsMeta.getState();
      const cup = newCup(tier, seed ?? Math.floor(Math.random() * 1e9), Date.now(), { recent: meta.recentQuirks ?? [], nemesis: meta.nemesis });
      await put(cup);
      set({ view: 'hub' });
    },

    async startMatch() {
      const c = get().cup;
      const opp = c && yourOpponent(c);
      if (!c || !opp) return false;
      if (playBusy()) return false;
      const play = usePlay.getState();
      // This round's game is already on the board: back to it.
      if (cupGameRunning(c)?.cup?.round === currentRound(c)) {
        play.setAway(false);
        return true;
      }
      const p = c.players[opp];
      const rating = playRating(c, opp);
      void useCupsMeta.getState().faced(p.types);
      // Back from the game (its back arrow), the hub shows with "Resume the match".
      set({ view: 'hub' });
      play.newGame(yourColor(c), rating, undefined, p.character, {
        match: true,
        timeControl: TUNING.ladder.timeControl,
        stranger: p.stranger ? { ...p.stranger, rating } : undefined,
        cup: { id: c.id, tier: c.tier, round: currentRound(c), player: opp },
      });
      return true;
    },

    async leave() {
      const c = get().cup;
      if (!c) return;
      // An unfinished cup game is resigned (or dropped in its first moves) first.
      if (cupGameRunning(c)) await usePlay.getState().abandon();
      const cur = get().cup;
      if (cur && !cur.place) await put(await finish(withdraw(cur)));
      await put(null);
      set({ view: 'list' });
    },

    close() {
      void put(null);
      set({ view: 'list' });
    },

    async again() {
      const c = get().cup;
      if (!c) return;
      const tier = c.tier;
      await put(null);
      await get().enter(tier);
    },

    settle,

    dev: {
      async result(r, accuracy = 86) {
        const c = get().cup;
        const opp = c && yourOpponent(c);
        if (!c || !opp) return;
        await settle({ cupId: c.id, round: currentRound(c), player: opp, color: yourColor(c), elo: playRating(c, opp), result: r, reason: r === 'draw' ? 'agreement' : r === 'win' ? 'checkmate' : 'resignation', moves: 24, accuracy, clockLeft: 214 });
      },
    },
  };
});

/**
 * Called by the play store when a cup game ends (after it is stored and rated, before its result
 * sheet shows). Idempotent: a round is only ever counted once.
 */
export async function cupGameEnded(g: SavedGame, rec: GameRecord | undefined, result: 'win' | 'loss' | 'draw', reason: string): Promise<void> {
  const s = useCup.getState();
  await s.load();
  const c = useCup.getState().cup;
  if (!c || !g.cup || g.cup.id !== c.id) return;
  const plies = rec?.plies ?? g.plies;
  const lastUser = plies.map((p) => p.isUser).lastIndexOf(true);
  const player = g.cup.player ?? (g.stranger ? strangerId(g.stranger.seed) : g.opponentId ?? '');
  await useCup.getState().settle({
    cupId: g.cup.id,
    round: g.cup.round,
    player,
    color: g.userColor,
    elo: g.elo,
    result,
    reason,
    moves: plies.filter((p) => p.isUser).length,
    opening: rec?.opening,
    accuracy: rec?.summary.accuracy,
    clockLeft: lastUser >= 0 && g.clocks?.[lastUser] !== undefined ? Math.round(g.clocks[lastUser]) : undefined,
    gameId: rec?.id,
    plies,
    biggestPly: rec?.summary.biggestMistakePly ?? null,
  });
}

