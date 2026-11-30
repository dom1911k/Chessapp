// Every balance number for Cups lives here. Change a number, not the code.
// Cups are short knockout tournaments at a fixed chess.com rating (round 10: no power-ups of any
// kind): the ladder of tiers, the stars per tier, your nemesis, and the player-type numbers.
import { TYPE_TUNING } from '../lib/playerTypes';

export const TUNING = {
  /** The cup ladder: tight chess.com-rating bands (200 wide). */
  ladder: {
    tiers: [
      { id: 'bronze', name: 'Bronze Cup', band: [100, 300] },
      { id: 'silver', name: 'Silver Cup', band: [300, 500] },
      { id: 'gold', name: 'Gold Cup', band: [500, 700] },
      { id: 'platinum', name: 'Platinum Cup', band: [700, 900] },
      { id: 'diamond', name: 'Diamond Cup', band: [900, 1100] },
      { id: 'elite', name: 'Elite Cup', band: [1100, 1300] },
      { id: 'champions', name: 'Champions Cup', band: [1300, 1500] },
    ] as { id: string; name: string; band: [number, number] }[],
    /** Where in the band your opponent plays in each round (0 = bottom, 1 = top): the final is the strongest. */
    roundShare: [0, 0.5, 1],
    /** Opponents in a cup besides you: the tier's character and six strangers. */
    fieldSize: 7,
    /** A stranger plays you at the round's rating, give or take this much (from their seed). */
    strangerJitter: 15,
    /** Clock for cup games (10 minutes, like the brief's "10 min"). */
    timeControl: '600+0',
    /** XP for where you finish (per tier: + tierXpStep × tier index). */
    xp: { winner: 80, final: 40, semi: 20, tierXpStep: 20 },
    /** Simulated matches: typical game length (moves) for the bracket news. */
    simMoves: [22, 58],
  },
  /** Three stars per tier: win the cup, win every game, win the final with this accuracy or more. */
  stars: {
    finalAccuracy: 80,
  },
  /** Your nemesis: whoever knocked you out comes back in your next cup of that tier. */
  mastery: {
    /** A nemesis stranger plays this much stronger per grudge (times they knocked you out), up to maxGrudge. */
    grudgeElo: 25,
    maxGrudge: 3,
  },
  /** Player types: recent ones are avoided when a cup's field is drawn; the numbers live with the types. */
  quirks: {
    recentMemory: 6,
    ...TYPE_TUNING,
  },
};

export type Tuning = typeof TUNING;
