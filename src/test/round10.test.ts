import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

describe('round 10 · phase 4: puzzles that feel like chess.com', () => {
  it('4.1 · a checkmate names the mated king and the winning king; anything else gets only "Solved"', async () => {
    const { mateKings } = await import('../lib/puzzles/tally');
    // Back-rank mate: Black's king on g8, White's on g1.
    expect(mateKings('R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1')).toEqual({ loser: 'g8', winner: 'g1' });
    // Fool's mate: White is mated on e1, Black's king is on e8.
    expect(mateKings('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toEqual({ loser: 'e1', winner: 'e8' });
    expect(mateKings('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')).toBeUndefined();
    expect(mateKings(undefined)).toBeUndefined();
    expect(mateKings('not a fen')).toBeUndefined();
  });

  it('4.4 · chips hold ~850 ms and overlap: two chips settle in about 4 s', async () => {
    const { CHIP_HOLD, CHIP_OVERLAP } = await import('../lib/puzzles/tally');
    expect(CHIP_HOLD.plain).toBe(850);
    expect(CHIP_OVERLAP).toBeGreaterThan(0);
    // Pills hold 900 ms; each chip then holds, collapses (220 ms) and the next pops CHIP_OVERLAP into
    // its flight; the last one flies 440 ms.
    const total = (n: number) => 900 + (n - 1) * (CHIP_HOLD.plain + 220 + CHIP_OVERLAP) + (CHIP_HOLD.plain + 220 + 440);
    expect(total(2)).toBeGreaterThan(3200);
    expect(total(2)).toBeLessThan(4300);
    expect(total(3)).toBeLessThan(5200);
  });
});
