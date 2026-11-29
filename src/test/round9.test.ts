import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';

describe('round 9 · phase 0', () => {
  afterEach(async () => {
    const { boardHold } = await import('../lib/puzzles/pathUi');
    const { setSpeedOverride } = await import('../lib/motion');
    boardHold.on = false;
    boardHold.cap = Infinity;
    setSpeedOverride(null);
  });

  it('0.2 · during a crossing tally the header and card never pass the old board’s last point', async () => {
    // A fast clock for the tally's tweens (node has no animation frames).
    (globalThis as { requestAnimationFrame?: (f: (t: number) => void) => number }).requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 1) as unknown as number;
    const { setSpeedOverride } = await import('../lib/motion');
    setSpeedOverride(0.01);
    const P = await import('../lib/puzzles/path');
    const { boardHold, pathEls, usePathUi } = await import('../lib/puzzles/pathUi');
    const { fillTo, barAt } = await import('../lib/puzzles/tally');
    const end = P.pointsAtLevel(1, 1); // Stone's first point
    const cap = end - 1;
    const tonext = { textContent: '' } as HTMLElement;
    const fill = { style: {} } as HTMLElement;
    pathEls.tonext = tonext;
    pathEls.fill = fill;
    pathEls.total = null;
    const seen: number[] = [];
    const texts: string[] = [];
    const unsub = usePathUi.subscribe((s) => seen.push(s.points));
    usePathUi.getState().set({ points: cap - 20 });
    boardHold.on = true;
    boardHold.cap = cap;
    const tk = { skip: false };
    // Three chips: the first crosses the board's end, the next two land after it.
    const watch = setInterval(() => texts.push(tonext.textContent ?? ''), 1);
    await fillTo(cap - 20, end + 14, tk);
    await fillTo(end + 14, end + 19, tk);
    await fillTo(end + 19, end + 20, tk);
    // The moments path sets the store directly.
    usePathUi.getState().set({ points: end + 20 });
    barAt(end + 20);
    clearInterval(watch);
    texts.push(tonext.textContent ?? '');
    unsub();
    const woodCost = P.levelAt(cap).cost;
    expect(Math.max(...seen)).toBeLessThanOrEqual(cap);
    expect(seen.every((p) => P.levelAt(p).board === 0)).toBe(true);
    // The counter reads the old board's last level (never Stone's "14 / 410").
    const stoneCost = P.levelAt(end).cost;
    expect(texts.filter((t) => t.endsWith(`/ ${stoneCost.toLocaleString('en-US')}`) && stoneCost !== woodCost)).toEqual([]);
    expect(tonext.textContent).toBe(`${woodCost.toLocaleString('en-US')} / ${woodCost.toLocaleString('en-US')}`);
    expect(fill.style.width).toBe('100%');
    // The landing lets go: the real points show.
    boardHold.on = false;
    usePathUi.getState().set({ points: end + 20 });
    expect(usePathUi.getState().points).toBe(end + 20);
  });

  it('0.3 · stat labels follow the number', async () => {
    const { noun, plural } = await import('../lib/plural');
    expect([noun(1, 'puzzle'), noun(2, 'puzzle'), noun(0, 'day'), noun(1, 'day')]).toEqual(['puzzle', 'puzzles', 'days', 'day']);
    expect(plural(1, 'day')).toBe('1 day');
  });

  it('0.4 · a spring knows when it has landed', async () => {
    const { BOUNCE, SOFT } = await import('../lib/motion');
    // The trophy's bounce has settled well before it ends, and before beat 3 (1.8 s).
    const rise = (BOUNCE.d + 200) * (BOUNCE.settle ?? 1);
    expect(rise).toBeGreaterThan(400);
    expect(rise).toBeLessThan(1000);
    expect(SOFT.settle).toBeLessThan(1);
  });
});

describe('round 9 · phase 2', () => {
  it('2.2 · on a finished game, a resign confirm or draw offer left open does nothing', async () => {
    const { usePlay } = await import('../lib/store/play');
    const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const game = { id: 'play', userColor: 'w', elo: 500, opponentId: 'tom', match: true, startFen: START, startedAt: Date.now(), plies: [], takebacks: 0, hintsUsed: 0, told: [] };
    const ending = { result: '0-1' as const, reason: 'checkmate', at: Date.now() };
    usePlay.setState({ game: game as never, phase: 'over', ending });
    await usePlay.getState().resign();
    usePlay.getState().offerDraw();
    await usePlay.getState().acceptDraw();
    // Still the bot's checkmate: no resignation, no draw.
    expect(usePlay.getState().ending).toEqual(ending);
    expect(usePlay.getState().game!.draws?.pending).toBeUndefined();
    usePlay.setState({ game: null, phase: 'setup', ending: null });
  });
});

describe('round 9 · phase 3', () => {
  it('3.2 · character wins read "Rated 200"; the sheet says when it was earned or what is left', async () => {
    const { ACHIEVEMENTS, achievementStatus } = await import('../lib/progress/achievements');
    const lily = ACHIEVEMENTS.find((a) => a.id === 'beat-lily')!;
    expect(lily.title).toBe('Beat Lily');
    expect(lily.short).toBe('Rated 200');
    expect(lily.description).toContain('Lily');
    // Only character wins get the short line; the rest show their description (clamped to two lines).
    expect(ACHIEVEMENTS.filter((a) => a.short).every((a) => a.portrait)).toBe(true);
    const regular = ACHIEVEMENTS.find((a) => a.id === 'games-25')!;
    const stats = { games: 3 } as never;
    expect(achievementStatus(regular, undefined, stats)).toBe('3 of 25 so far · 22 to go');
    expect(achievementStatus(lily, undefined, stats)).toBe('Not earned yet');
    expect(achievementStatus(lily, new Date(2026, 10, 29, 12).getTime(), stats)).toBe('Earned 29 Nov 2026');
  });
});
