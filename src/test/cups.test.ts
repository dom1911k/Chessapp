import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { momentCard } from '../cups/bridge';
import { TUNING } from '../cups/tuning';
import { TIERS, TIER_CHARACTER, YOU, advances, cupXp, defaultColor, levelTier, rng, roundRating, seedBracket, simulateRound, tierInfo, tierOpen, tierTag, winChance } from '../cups/ladder';
import { applyResult, champion, currentRound, cupMoves, isFavourite, newCup, performance, playRating, summarize, withdraw, yourColor, yourOpponent, type CupState, type RoundRecord } from '../cups/cup';
import { buildField, cupStranger, strangerId } from '../cups/field';
import { codexAfterGame, codexDone, cupEnd, nemesisAfterCup, starCount, starsEarned, allStars } from '../cups/mastery';
import { EMPTY_META, MIGRATION_NOTICE, migrateMeta } from '../cups/meta';
import { migrateCup } from '../cups/store';
import { chatter, chronicle, cupMemory, gameLine, rivalLine } from '../cups/story';
import { opponentById } from '../lib/people';
import { QUIRK_IDS, QUIRKS } from '../lib/playerTypes';

const rec = (c: CupState, result: RoundRecord['result'], extra: Partial<RoundRecord> = {}): Omit<RoundRecord, 'round' | 'advanced'> => {
  const opp = yourOpponent(c)!;
  return { opponentId: opp, elo: playRating(c, opp), color: yourColor(c), result, reason: result === 'draw' ? 'agreement' : 'checkmate', moves: 25, accuracy: 70, ...extra };
};

describe('cups · the ladder (round 10: seven tiers)', () => {
  it('seven tiers, 200 wide, up to 1500: Elite 1100–1300 and Champions 1300–1500', () => {
    expect(TIERS).toEqual(['bronze', 'silver', 'gold', 'platinum', 'diamond', 'elite', 'champions']);
    expect(tierInfo('elite').band).toEqual([1100, 1300]);
    expect(tierInfo('champions').band).toEqual([1300, 1500]);
    for (const t of TUNING.ladder.tiers) expect(t.band[1] - t.band[0]).toBe(200);
  });

  it('opponents rise through the band; the bracket and colours as before', () => {
    expect([0, 1, 2].map((r) => roundRating('gold', r))).toEqual([500, 600, 700]);
    expect(seedBracket(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual([YOU, 'a', 'b', 'c', 'd', 'g', 'e', 'f']);
    expect([defaultColor(0, 1), defaultColor(1, 1), defaultColor(2, 1), defaultColor(2, 2)]).toEqual(['w', 'b', 'w', 'b']);
    expect(winChance(1000, 1000)).toBeCloseTo(0.5);
    expect(cupXp('bronze', 'winner')).toBe(80);
    expect(cupXp('diamond', 'quarter')).toBe(0);
  });

  it('with Black a draw sends you through; nothing else changes that (no Draw Odds any more)', () => {
    expect(advances('draw', 'b')).toBe(true);
    expect(advances('draw', 'w')).toBe(false);
    expect(advances('win', 'w')).toBe(true);
    expect(advances('loss', 'b')).toBe(false);
  });

  it('open tiers: Bronze, every tier whose band starts at or below your rating, and the one after a tier you have won', () => {
    expect(TIERS.filter((t) => tierOpen(t, {}, 250))).toEqual(['bronze']);
    expect(TIERS.filter((t) => tierOpen(t, {}, 640))).toEqual(['bronze', 'silver', 'gold']);
    // You aren't forced through cups far below you…
    expect(tierOpen('diamond', {}, 950)).toBe(true);
    // …and a win opens the next tier up, whatever your rating.
    expect(TIERS.filter((t) => tierOpen(t, { gold: 1 }, 250))).toEqual(['bronze', 'platinum']);
    expect(tierOpen('champions', { elite: 2 }, 100)).toBe(true);
  });

  it('tags: the tier holding your rating is "Your level", the next one "Challenge"', () => {
    expect(levelTier(640)).toBe('gold');
    expect(tierTag('gold', 640)).toBe('level');
    expect(tierTag('platinum', 640)).toBe('challenge');
    expect(tierTag('silver', 640)).toBeNull();
    expect(levelTier(50)).toBe('bronze');
    expect(levelTier(1800)).toBe('champions');
    expect(tierTag('champions', 1800)).toBe('level');
    expect(TIERS.filter((t) => tierTag(t, 1800) === 'challenge')).toEqual([]);
  });
});

describe('cups · the field: six strangers and the character who fits', () => {
  it('the right character per tier, at their own rating, the top seed in the other half', () => {
    for (const t of TIERS) {
      const c = newCup(t, 42, 1000);
      const char = TIER_CHARACTER[t];
      expect(c.field).toHaveLength(7);
      expect(c.field[6]).toBe(char);
      // The other half of the bracket: you can only meet them in the final.
      expect(c.rounds[0].indexOf(char)).toBeGreaterThanOrEqual(4);
      const own = opponentById(char)!.elo;
      const [lo, hi] = tierInfo(t).band;
      expect(own).toBeGreaterThanOrEqual(lo);
      expect(own).toBeLessThanOrEqual(hi);
      // They always play you at their own rating, in any round.
      for (const r of [0, 1, 2]) expect(playRating(c, char, r)).toBe(own);
      expect(c.players[char].types).toEqual(opponentById(char)!.types ?? []);
    }
    expect(Object.values(TIER_CHARACTER)).toEqual(['lily', 'tom', 'maya', 'jonas', 'priya', 'marcus', 'sofia']);
  });

  it('six strangers from the cup seed: usernames, default avatars, 0–2 types, seed ratings spread inside the band', () => {
    const a = newCup('gold', 7, 1000);
    const b = newCup('gold', 7, 2000);
    expect(a.field).toEqual(b.field);
    const strangers = a.field.slice(0, 6).map((id) => a.players[id]);
    expect(strangers.every((p) => p.stranger && /^s\d+$/.test(p.id))).toBe(true);
    expect(new Set(strangers.map((p) => p.name)).size).toBe(6);
    for (const p of strangers) {
      expect(p.types.length).toBeLessThanOrEqual(2);
      expect(p.types.every((t) => QUIRK_IDS.includes(t))).toBe(true);
      expect(p.rating).toBeGreaterThanOrEqual(500);
      expect(p.rating).toBeLessThanOrEqual(700);
      expect(p.stranger!.avatar).toBeGreaterThanOrEqual(0);
    }
    expect(strangers.map((p) => p.rating)).toEqual([500, 540, 580, 620, 660, 700]);
    // The rating shown is the one they play you at: the round's rating, give or take 15.
    for (const p of strangers) {
      const r = playRating(a, p.id, 1);
      expect(Math.abs(r - 600)).toBeLessThanOrEqual(15);
    }
    expect(newCup('gold', 8, 0).field).not.toEqual(a.field);
  });

  it('recent types are avoided while others are left', () => {
    const recent = ['speedster', 'earlyQueen', 'pawnGrabber', 'turtle'];
    for (let seed = 1; seed < 30; seed++) {
      const { field, players } = buildField('silver', seed, { recent });
      const used = field.slice(0, 6).flatMap((id) => players[id].types);
      expect(used.filter((t) => recent.includes(t))).toEqual([]);
    }
  });

  it('a nemesis stranger returns identical (name, avatar, types) in your next cup of that tier, in the other half', () => {
    const first = newCup('gold', 11, 0);
    const them = first.players[first.field[0]];
    const nemesis = { id: them.id, grudge: 1, tier: 'gold', stranger: them.stranger };
    const next = newCup('gold', 99, 0, { nemesis });
    const back = next.players[them.id];
    expect(back).toBeTruthy();
    expect(back.name).toBe(them.name);
    expect(back.stranger).toEqual(them.stranger);
    expect(back.types).toEqual(them.types);
    expect(next.rounds[0].indexOf(them.id)).toBeGreaterThanOrEqual(4);
    expect(next.nemesis).toEqual({ id: them.id, grudge: 1 });
    // A grudge makes a stranger a little stronger.
    expect(playRating(next, them.id, 2)).toBeGreaterThan(playRating({ ...next, nemesis: undefined }, them.id, 2));
    // Another tier's nemesis doesn't come along.
    expect(newCup('silver', 99, 0, { nemesis }).players[them.id]).toBeUndefined();
    expect(cupStranger(them.stranger!.seed, 600).name).toBe(them.name);
    expect(strangerId(them.stranger!.seed)).toBe(them.id);
  });
});

describe('cups · playing a cup', () => {
  it('three wins lift the cup; the bracket fills and you are champion', () => {
    let c = newCup('silver', 5, 0);
    expect(currentRound(c)).toBe(0);
    for (let i = 0; i < 3; i++) c = applyResult(c, rec(c, 'win'), { now: 10 });
    expect(c.place).toBe('winner');
    expect(champion(c)).toBe(YOU);
    expect(cupMoves(c)).toBe(75);
    expect(c.rounds.map((r) => r.length)).toEqual([8, 4, 2, 1]);
  });

  it('the favourite is the tier character alone', () => {
    const c = newCup('gold', 4, 0);
    expect(c.field.filter((id) => isFavourite(c, id))).toEqual([TIER_CHARACTER.gold]);
    expect(isFavourite(c, YOU)).toBe(false);
  });

  it('a loss puts you out and the bots play the bracket to the end', () => {
    let c = newCup('silver', 5, 0);
    c = applyResult(c, rec(c, 'win'));
    c = applyResult(c, rec(c, 'loss'));
    expect(c.place).toBe('semi');
    expect(champion(c)).not.toBe(YOU);
    expect(champion(c)).toBeTruthy();
    expect(summarize(c).eliminatedBy).toBe(c.yours[1].opponentId);
  });

  it('a draw with Black (the semi-final) sends you through; with White it puts you out', () => {
    let c = newCup('gold', 5, 0);
    expect(yourColor(c)).toBe('w');
    expect(applyResult(c, rec(c, 'draw')).place).toBe('quarter');
    c = applyResult(c, rec(c, 'win'));
    expect(yourColor(c)).toBe('b');
    c = applyResult(c, rec(c, 'draw'));
    expect(c.place).toBeUndefined();
    expect(currentRound(c)).toBe(2);
  });

  it('leaving counts as going out in that round', () => {
    let c = newCup('gold', 5, 0);
    c = applyResult(c, rec(c, 'win'));
    const out = withdraw(c, 5);
    expect(out.place).toBe('semi');
    expect(out.withdrew).toBe(true);
    expect(champion(out)).toBeTruthy();
    expect(out.yours).toHaveLength(1);
  });

  it('news uses usernames, and sometimes the clock decides', () => {
    let c = newCup('gold', 3, 0);
    c = applyResult(c, rec(c, 'win'));
    const lines = chatter(c, 0);
    expect(lines.length).toBeGreaterThan(0);
    const names = Object.values(c.players).map((p) => p.name);
    expect(names.some((n) => lines[0].includes(n))).toBe(true);
    const sims = Array.from({ length: 200 }, (_, s) => simulateRound(['a', 'b', 'c', 'd'], { a: 500, b: 500, c: 500, d: 500 }, s, 0)).flat();
    expect(sims.some((m) => m.flagged)).toBe(true);
    const flagged = { ...c, sims: [[{ ...c.sims[0][0], flagged: 3 }]] };
    expect(chatter(flagged, 0)[0]).toMatch(/flagged .+ with 3 seconds left\./);
  });
});

describe('cups · performance rating', () => {
  it('average opponent rating + 400 × (W − L) / N, draws count as half', () => {
    expect(performance([])).toBeNull();
    expect(performance([{ elo: 500, result: 'win' }, { elo: 600, result: 'win' }, { elo: 700, result: 'loss' }])).toBe(Math.round(600 + 400 / 3));
    expect(performance([{ elo: 600, result: 'draw' }, { elo: 600, result: 'win' }])).toBe(800);
    expect(performance([{ elo: 600, result: 'draw' }])).toBe(600);
  });

  it('is capped at ±400 from the average', () => {
    expect(performance([{ elo: 500, result: 'win' }, { elo: 600, result: 'win' }, { elo: 700, result: 'win' }])).toBe(1000);
    expect(performance([{ elo: 500, result: 'loss' }])).toBe(100);
  });
});

describe('cups · stars, the styles you have beaten, the nemesis', () => {
  const won = (acc: number, draws = false) => {
    let c = newCup('gold', 5, 0);
    c = applyResult(c, rec(c, 'win'));
    c = applyResult(c, rec(c, draws ? 'draw' : 'win'));
    c = applyResult(c, rec(c, 'win', { accuracy: acc }));
    return c;
  };

  it('three stars per tier: win the cup, win every game, win the final with 80%+ accuracy', () => {
    expect(starsEarned(won(85))).toEqual([true, true, true]);
    expect(starsEarned(won(79))).toEqual([true, true, false]);
    expect(starsEarned(won(90, true))).toEqual([true, false, true]);
    expect(TUNING.stars.finalAccuracy).toBe(80);
    expect(allStars()).toBe(21);
  });

  it('new stars are marked; ones you already hold stay', () => {
    const end = cupEnd(won(85), { stars: { gold: [true, false, false] }, nemesesBeaten: [] });
    expect(end.stars).toEqual([true, true, true]);
    expect(end.newStars).toEqual([false, true, true]);
    expect(starCount(end.patch.stars!)).toBe(3);
  });

  it('beating an opponent with a type counts it; all fifteen completes the styles', () => {
    let codex = {};
    const r1 = codexAfterGame(codex, ['turtle', 'tilter'], true);
    expect(r1.firsts).toEqual(['turtle', 'tilter']);
    codex = r1.codex;
    expect(codexAfterGame(codex, ['turtle'], true).firsts).toEqual([]);
    expect(codexAfterGame(codex, ['speedster'], false).codex).toMatchObject({ speedster: { faced: 1, beaten: 0 } });
    expect(codexDone(Object.fromEntries(QUIRKS.map((q) => [q.id, { faced: 1, beaten: 1 }])))).toBe(true);
    expect(QUIRKS).toHaveLength(15);
  });

  it('whoever knocks you out becomes your nemesis (a stranger stored whole); beating them clears it', () => {
    let c = newCup('gold', 5, 0);
    c = applyResult(c, rec(c, 'loss'));
    const n = nemesisAfterCup(undefined, c).nemesis!;
    expect(n.id).toBe(c.yours[0].opponentId);
    expect(n.stranger?.name).toBe(c.players[n.id].name);
    let d = newCup('gold', 6, 0, { nemesis: n });
    // Through to the final, where the nemesis waits (they win their other matches).
    d = applyResult(d, rec(d, 'win'));
    d = applyResult(d, rec(d, 'win'));
    expect(yourOpponent(d)).toBe(n.id);
    d = applyResult(d, rec(d, 'win'));
    expect(nemesisAfterCup(n, d)).toEqual({ nemesis: undefined, beaten: n.id });
    // Leaving a cup makes no one your nemesis.
    expect(cupEnd(withdraw(newCup('gold', 5, 0)), { stars: {}, nemesesBeaten: [] }).patch.nemesis).toBeUndefined();
  });

  it('the chronicle counts games, moves, accuracy and performance (no gold, boons or charms)', () => {
    const c = won(85);
    const ch = chronicle(c, 'Dom');
    expect(ch.stats.map((s) => s.label)).toEqual(['Games', 'Moves', 'Accuracy', 'Performance']);
    expect(ch.lines).toHaveLength(3);
    expect(gameLine(c, c.yours[0])).toMatch(/^Quarter-final: checkmated .+ in 25 moves\.$/);
    expect(ch.stats.some((s) => /Gold|Boons|Charms/.test(s.label))).toBe(false);
    expect(ch.lines.join(' ')).not.toMatch(/thanks to|boon|charm|Laurel/i);
  });

  it('characters remember you from past cups', () => {
    const hist = [{ id: 'x', tier: 'gold', place: 'semi' as const, endedAt: 5, moves: 40, beaten: ['s1'], eliminatedBy: 'maya' }];
    expect(cupMemory(hist, 'maya')).toEqual({ theyKnockedYouOut: 'gold' });
    expect(rivalLine({ theyKnockedYouOut: 'gold' }, () => 0)).toMatch(/Gold Cup/);
  });
});

describe('cups · round 10 migration', () => {
  const oldMeta = {
    laurels: 9,
    unlocks: ['drawOdds', 'board:frost', 'frame:gold', 'frame:hunter', 'title:hunter', 'secondChance'],
    recentQuirks: ['turtle'],
    history: [{ id: 'gold-1', tier: 'gold', place: 'winner', endedAt: 1, moves: 70, charmsUsed: 2, secondChance: false, beaten: ['maya'], heat: 3 }],
    levels: { rewind: 2 },
    heatBest: { gold: 3 },
    stars: { gold: [true, false, true] },
    codex: { turtle: { faced: 2, beaten: 1 } },
    nemesis: { id: 'maya', grudge: 2, quirk: 'turtle', tier: 'gold' },
    nemesesBeaten: ['tom'],
    contractsDone: 3,
  };

  it('meta: history, stars (the Heat star counts as the third star), codex, nemesis, recent types kept; the economy dropped', () => {
    const { meta, changed, hadOld } = migrateMeta(oldMeta as never);
    expect(changed).toBe(true);
    expect(hadOld).toBe(true);
    expect(meta.v).toBe(2);
    expect(meta.stars).toEqual({ gold: [true, false, true] });
    expect(meta.codex).toEqual({ turtle: { faced: 2, beaten: 1 } });
    expect(meta.recentQuirks).toEqual(['turtle']);
    expect(meta.nemesesBeaten).toEqual(['tom']);
    // Maya is the Gold Cup's character: she can come back.
    expect(meta.nemesis).toEqual({ id: 'maya', grudge: 2, tier: 'gold' });
    expect(meta.history[0]).toEqual({ id: 'gold-1', tier: 'gold', place: 'winner', endedAt: 1, moves: 70, beaten: ['maya'] });
    expect(Object.keys(meta)).not.toContain('laurels');
    expect(JSON.stringify(meta)).not.toMatch(/laurels|levels|heatBest|contractsDone/);
    expect(MIGRATION_NOTICE).toBe('Cups are plain tournaments now: no boons, charms or Laurels. Your trophies, stars and cup history are kept.');
  });

  it('owned frames (and titles) from the Laurel shop stay yours; boons and boards go', () => {
    const { meta } = migrateMeta(oldMeta as never);
    expect(meta.owned).toEqual(['frame:gold', 'frame:hunter', 'title:hunter']);
  });

  it('a nemesis who can no longer come back (a character outside their tier) is let go; already migrated meta is untouched', () => {
    const { meta } = migrateMeta({ ...oldMeta, nemesis: { id: 'viktor', grudge: 1, tier: 'bronze' } } as never);
    expect(meta.nemesis).toBeUndefined();
    const again = migrateMeta(meta);
    expect(again.changed).toBe(false);
    expect(again.meta).toEqual(meta);
    expect(migrateMeta(null).meta).toEqual(EMPTY_META);
  });

  it('a cup in progress continues on the hub (v3): field, rounds, records and nemesis kept, the economy dropped', () => {
    const field = ['lily', 'tom', 'maya', 'jonas', 'priya', 'marcus', 'mei'];
    const old = {
      v: 2,
      id: 'gold-77',
      tier: 'gold',
      seed: 77,
      startedAt: 5,
      field,
      ratings: Object.fromEntries(field.map((f, i) => [f, 500 + i * 33])),
      rounds: [seedBracket(field), [YOU, 'maya', 'priya', 'marcus']],
      sims: [[{ a: 'tom', b: 'maya', winner: 'maya', moves: 30 }]],
      yours: [
        { round: 0, opponentId: 'lily', elo: 500, color: 'w', result: 'loss', reason: 'checkmate', advanced: false, moves: 20, replayed: true, gold: 0 },
        { round: 0, opponentId: 'lily', elo: 500, color: 'b', result: 'win', reason: 'checkmate', advanced: true, moves: 30, gold: 6, events: [], greats: 1 },
      ],
      boons: ['drawOdds'],
      charms: ['rewind'],
      gold: 12,
      flow: 'shop',
      shop: ['rewind'],
      lastGold: [],
      charmsUsed: 1,
      quirks: { maya: 'turtle', priya: 'speedster' },
      hidden: 'tilter',
      levels: { rewind: 2 },
      heat: ['sharper'],
      sponsor: 'x',
      secondChanceUsed: true,
      nemesis: { id: 'priya', grudge: 1 },
      rewards: [],
    };
    const c = migrateCup(old as never)!;
    expect(c.v).toBe(3);
    expect(c.field).toEqual(field);
    expect(c.rounds).toEqual(old.rounds);
    expect(c.yours).toHaveLength(1);
    expect(c.yours[0]).toEqual({ round: 0, opponentId: 'lily', elo: 500, color: 'b', result: 'win', reason: 'checkmate', advanced: true, moves: 30 });
    expect(c.nemesis).toEqual({ id: 'priya', grudge: 1 });
    expect(c.legacyField).toBe(true);
    expect(c.players.maya.types).toEqual(['turtle']);
    expect(currentRound(c)).toBe(1);
    // It plays on as it was: the all-character field at band ratings.
    expect(playRating(c, yourOpponent(c)!)).toBe(600);
    // Its old field was all characters: none of them is "the favourite".
    expect(c.field.some((id) => isFavourite(c, id))).toBe(false);
    for (const k of ['boons', 'charms', 'gold', 'flow', 'shop', 'lastGold', 'charmsUsed', 'hidden', 'levels', 'heat', 'sponsor', 'secondChanceUsed', 'rewards', 'quirks', 'ratings']) expect(Object.keys(c)).not.toContain(k);
    // Older formats can't continue.
    expect(migrateCup({ v: 1 } as never)).toBeNull();
    expect(migrateCup(c as never)).toBe(c);
  });
});

describe('cups · the store, through the play store', () => {
  beforeEach(async () => {
    const { db } = await import('../lib/db');
    await db.kv.clear();
    const { useCup } = await import('../cups/store');
    const { useCupsMeta } = await import('../cups/meta');
    useCup.setState({ cup: null, trophies: {}, loaded: false, view: 'list' });
    useCupsMeta.setState({ ...EMPTY_META, loaded: false });
  });

  it('a cup game mid-way in the old slot is discarded on load (the round restarts); a v2 cup becomes v3', async () => {
    const { kvGet, kvSet } = await import('../lib/db');
    const field = ['lily', 'tom', 'maya', 'jonas', 'priya', 'marcus', 'mei'];
    await kvSet('cupState', { v: 2, id: 'gold-1', tier: 'gold', seed: 1, startedAt: 1, field, ratings: {}, rounds: [seedBracket(field)], sims: [], yours: [], boons: [], charms: [], gold: 4, quirks: {}, levels: {}, heat: [], charmsUsed: 0 });
    await kvSet('cupGame', { v: 1, cupId: 'gold-1', round: 0, plies: [{ san: 'e4' }] });
    await kvSet('cupsMeta', { laurels: 3, unlocks: ['frame:silver'], recentQuirks: [], history: [], levels: {}, heatBest: {}, stars: {}, codex: {}, nemesesBeaten: [], contractsDone: 0 });
    const { useCup } = await import('../cups/store');
    await useCup.getState().load();
    const c = useCup.getState().cup!;
    expect(c.v).toBe(3);
    expect(currentRound(c)).toBe(0);
    expect(await kvGet('cupGame', 'gone')).toBeNull();
    expect((await kvGet<{ v: number }>('cupState', { v: 0 })).v).toBe(3);
    expect(await kvGet('cupsNotice', [])).toEqual([MIGRATION_NOTICE]);
    expect((await kvGet<{ owned: string[] }>('cupsMeta', { owned: [] })).owned).toEqual(['frame:silver']);
    expect(useCup.getState().view).toBe('hub');
  });

  it('one game at a time: a Play-tab game in progress blocks the cup match', async () => {
    const { useCup } = await import('../cups/store');
    const { usePlay } = await import('../lib/store/play');
    await useCup.getState().load();
    await useCup.getState().enter('gold', 3);
    const calls: unknown[] = [];
    usePlay.setState({ game: { id: 'play', userColor: 'w', elo: 600, opponentId: 'maya', startFen: '', startedAt: 1, plies: [], takebacks: 0, hintsUsed: 0, told: [] } as never, phase: 'userTurn', newGame: (...a: unknown[]) => void calls.push(a) } as never);
    expect(await useCup.getState().startMatch()).toBe(false);
    expect(calls).toHaveLength(0);
    usePlay.setState({ game: null, phase: 'setup' });
  });

  it('a full cup: win, win, win → the trophy, stars and the tier frame; the play store gets each match', async () => {
    const { useCup, cupGameEnded } = await import('../cups/store');
    const { usePlay } = await import('../lib/store/play');
    const { getTrophies } = await import('../cups/ladder');
    const { useCupsMeta } = await import('../cups/meta');
    await useCup.getState().load();
    await useCup.getState().enter('silver', 21);
    const started: { color: string; elo: number; opp?: string; opts: { cup: { id: string; round: number; player: string }; stranger?: { name: string; rating: number }; timeControl: string; match: boolean } }[] = [];
    usePlay.setState({
      game: null,
      phase: 'setup',
      newGame: (color: string, elo: number, _f: unknown, opp: string | undefined, opts: never) => {
        started.push({ color, elo, opp, opts });
        usePlay.setState({ game: { id: 'play', userColor: color, elo, opponentId: opp, startFen: '', startedAt: started.length, plies: [], takebacks: 0, hintsUsed: 0, told: [], cup: (opts as { cup: unknown }).cup, stranger: (opts as { stranger?: unknown }).stranger } as never, phase: 'userTurn' });
      },
    } as never);
    for (let round = 0; round < 3; round++) {
      expect(await useCup.getState().startMatch()).toBe(true);
      const s = started[round];
      const c = useCup.getState().cup!;
      expect(s.opts.cup).toEqual({ id: c.id, tier: 'silver', round, player: yourOpponent(c) });
      expect(s.opts.timeControl).toBe('600+0');
      expect(s.opts.match).toBe(true);
      expect(s.elo).toBe(playRating(c, yourOpponent(c)!));
      if (round < 2 || !c.players[yourOpponent(c)!].character) expect(s.opts.stranger?.name).toBe(c.players[yourOpponent(c)!].name);
      const g = usePlay.getState().game!;
      await cupGameEnded(g, { id: 100 + round, plies: [], summary: { accuracy: 88, biggestMistakePly: null } } as never, 'win', 'checkmate');
      // Counted once, however often it's told.
      await cupGameEnded(g, undefined, 'win', 'checkmate');
      usePlay.setState({ game: null, phase: 'setup' });
    }
    const c = useCup.getState().cup!;
    expect(c.place).toBe('winner');
    expect(c.yours.map((r) => r.gameId)).toEqual([100, 101, 102]);
    expect((await getTrophies()).silver).toBe(1);
    expect(useCupsMeta.getState().stars.silver).toEqual([true, true, true]);
    expect(c.ending?.newStars).toEqual([true, true, true]);
    expect(c.ending?.frame).toBe('tier-silver');
    expect(c.ending?.perf).toBe(performance(c.yours));
    expect(useCupsMeta.getState().history).toHaveLength(1);
  });

  it('a loss → the report: out, where it turned (the biggest mistake, added to reviews), the nemesis', async () => {
    const { useCup, cupGameEnded } = await import('../cups/store');
    const { useCupsMeta } = await import('../cups/meta');
    await useCup.getState().load();
    await useCup.getState().enter('gold', 4);
    const c = useCup.getState().cup!;
    const opp = yourOpponent(c)!;
    const plies = [
      { san: 'e4', uci: 'e2e4', fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', fenAfter: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', color: 'w', isUser: true },
      { san: 'e5', uci: 'e7e5', fenBefore: 'x', fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', color: 'b', isUser: false },
      { san: 'Qh5', uci: 'd1h5', fenBefore: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', fenAfter: 'rnbqkbnr/pppp1ppp/8/4p3/4P2Q/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2', color: 'w', isUser: true, classification: 'blunder', comment: { text: ['The queen comes out too early.'], themes: [], bestUci: 'g1f3', bestSan: 'Nf3' } },
    ];
    const g = { id: 'play', userColor: 'w', elo: playRating(c, opp), opponentId: undefined, startFen: plies[0].fenBefore, startedAt: 9, plies, takebacks: 0, hintsUsed: 0, told: [], cup: { id: c.id, tier: 'gold', round: 0, player: opp }, stranger: c.players[opp].stranger };
    await cupGameEnded(g as never, { id: 55, plies, summary: { accuracy: 41, biggestMistakePly: 2 } } as never, 'loss', 'checkmate');
    const out = useCup.getState().cup!;
    expect(out.place).toBe('quarter');
    const lost = out.yours[0];
    expect(lost.turn?.label).toBe('2. Qh5??');
    expect(lost.turn?.text).toBe('The queen comes out too early.');
    expect(lost.turn?.reviewAdded).toBe(true);
    expect(lost.gameId).toBe(55);
    expect(useCupsMeta.getState().nemesis?.id).toBe(opp);
    expect(useCupsMeta.getState().nemesis?.stranger?.name).toBe(c.players[opp].name);
    const { db } = await import('../lib/db');
    expect((await db.cards.where('kind').equals('mistake').toArray()).some((x) => x.label === 'From a cup' && x.playedSan === 'Qh5')).toBe(true);
  });
});

describe('cups · the bridge (review cards from a cup game)', () => {
  it('a moment with a better move becomes a "From a cup" card', () => {
    const card = momentCard('x', 0, { fenBefore: 'f', playedUci: 'e2e4', playedSan: 'e4', bestUci: 'd2d4' }, 0);
    expect(card?.label).toBe('From a cup');
    expect(card?.solution).toEqual(['d2d4']);
    expect(momentCard('x', 0, { fenBefore: 'f', playedUci: 'e2e4', playedSan: 'e4', bestUci: 'e2e4' })).toBeNull();
    expect(rng(1)()).toBeCloseTo(rng(1)());
  });
});

describe('cups · frames are earned by winning; the type icons', () => {
  it('tier frames by winning that tier (Elite and Champions too), grand with all 21 stars, hunter with every type beaten; owned ones stay', async () => {
    const { FRAMES, TITLES } = await import('../lib/avatars');
    const { meets, unlockText } = await import('../lib/rewards/cosmetics');
    const f = (id: string) => FRAMES.find((x) => x.id === id)!;
    const base = { level: 1, peak: 0, achievements: {}, challenges: new Set<string>(), gold: 0 };
    expect(meets(f('tier-gold').unlock, base)).toBe(false);
    expect(meets(f('tier-gold').unlock, { ...base, cups: { gold: 1 } })).toBe(true);
    expect(meets(f('tier-elite').unlock, { ...base, cups: { elite: 1 } })).toBe(true);
    expect(meets(f('tier-champions').unlock, { ...base, cups: { champions: 2 } })).toBe(true);
    expect(meets(f('tier-champions').unlock, { ...base, cups: { elite: 2 } })).toBe(false);
    expect(meets(f('grand').unlock, { ...base, cupStars: 20 })).toBe(false);
    expect(meets(f('grand').unlock, { ...base, cupStars: 21 })).toBe(true);
    expect(meets(f('hunter').unlock, { ...base, cupTypes: true })).toBe(true);
    expect(meets(f('hunter').unlock, base)).toBe(false);
    // A frame bought with Laurels before round 10 stays yours.
    expect(meets(f('tier-gold').unlock, { ...base, owned: ['frame:gold'] })).toBe(true);
    expect(meets(f('hunter').unlock, { ...base, owned: ['frame:hunter'] })).toBe(true);
    expect(meets(TITLES.find((t) => t.id === 'grand')!.unlock, { ...base, owned: ['title:grand'] })).toBe(true);
    expect(unlockText(f('hunter').unlock)).toBe('Beat every player type in Cups');
    expect(unlockText(f('grand').unlock)).toBe('Earn all 21 Cups stars');
    expect(unlockText(f('tier-elite').unlock)).toBe('Win the Elite Cup');
    expect(FRAMES.some((x) => x.unlock.kind === ('laurel' as never))).toBe(false);
  });

  it('the unlock context reads stars, styles and owned frames from Cups (before or after the migration)', async () => {
    const { kvSet } = await import('../lib/db');
    const { unlockContext } = await import('../lib/rewards/cosmetics');
    await kvSet('cupsMeta', { laurels: 4, unlocks: ['frame:diamond', 'drawOdds'], stars: { gold: [true, true, false] }, codex: {} });
    let ctx = await unlockContext();
    expect(ctx.owned).toEqual(['frame:diamond']);
    expect(ctx.cupStars).toBe(2);
    expect(ctx.cupTypes).toBe(false);
    await kvSet('cupsMeta', { ...EMPTY_META, owned: ['frame:hunter'], stars: { bronze: [true, true, true] }, codex: Object.fromEntries(QUIRK_IDS.map((q) => [q, { faced: 1, beaten: 1 }])) });
    ctx = await unlockContext();
    expect(ctx.owned).toEqual(['frame:hunter']);
    expect(ctx.cupStars).toBe(3);
    expect(ctx.cupTypes).toBe(true);
  });

  it('every player type has a lucide icon and a one-sentence tip', async () => {
    const { GLYPH_ICON } = await import('../components/TypeIcon');
    for (const q of QUIRKS) {
      expect(GLYPH_ICON[q.glyph]).toBeTruthy();
      expect(q.tip.length).toBeGreaterThan(20);
    }
    expect(QUIRKS.find((q) => q.id === 'turtle')!.tip).toBe("They'll offer trades and sit tight: keep pieces on and make a plan. Patience wins.");
  });
});
