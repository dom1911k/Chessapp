// The story of a cup: news about the other matches, characters who remember you, and the
// chronicle at the end. All lines come from templates filled with what actually happened.
// People are referred to by name or username (no pronouns are assumed).
import type { OpponentRecord } from '../lib/people/record';
import { povScore, winPct } from '../lib/chess/evaluation';
import type { PlyRecord } from '../lib/store/types';
import { cupPerformance, nameOf, type CupState, type Decisive, type RoundRecord } from './cup';
import { ROUND_NAMES, YOU, rng, tierInfo, type CupTier } from './ladder';
import type { CupSummary } from './meta';
import { quirkById } from '../lib/playerTypes';

const pick = <T,>(xs: T[], r: () => number) => xs[Math.floor(r() * xs.length)];
const secs = (n: number) => `${n} second${n === 1 ? '' : 's'}`;

/** One or two lines after a round: how the other matches went and who waits for you. */
export function chatter(c: CupState, round: number): string[] {
  const sims = c.sims[round] ?? [];
  const r = rng(c.seed * 13 + round);
  const lines: string[] = [];
  const featured = sims.length ? sims[Math.floor(r() * sims.length)] : null;
  if (featured) {
    const loser = featured.winner === featured.a ? featured.b : featured.a;
    const ra = c.players[featured.winner]?.rating ?? 0;
    const rb = c.players[loser]?.rating ?? 0;
    const upset = ra < rb - 60;
    const quick = featured.moves < 30;
    if (featured.flagged) lines.push(`${nameOf(c, featured.winner)} flagged ${nameOf(c, loser)} with ${secs(featured.flagged)} left.`);
    else {
      const verb = upset ? pick(['stunned', 'upset', 'shocked'], r) : quick ? pick(['crushed', 'swept aside', 'made short work of'], r) : pick(['outlasted', 'ground down', 'edged past'], r);
      lines.push(`${nameOf(c, featured.winner)} ${verb} ${nameOf(c, loser)} in ${featured.moves} moves.`);
    }
  }
  const alive = c.rounds[round + 1];
  if (!alive) return lines;
  const you = alive.indexOf(YOU);
  if (alive.length === 1) {
    lines.push(alive[0] === YOU ? 'And the cup is yours.' : `${nameOf(c, alive[0])} lifts the ${tierInfo(c.tier).name}.`);
  } else if (you >= 0) {
    const next = alive[you % 2 === 0 ? you + 1 : you - 1];
    const q = quirkById(c.players[next]?.types[0]);
    const where = round + 1 === 2 ? 'in the final' : `in the ${ROUND_NAMES[round + 1].toLowerCase()}`;
    lines.push(pick([`${nameOf(c, next)} waits for you ${where}${q ? `: watch out, a ${q.name.toLowerCase()}` : ''}.`, `Next up ${where}: ${nameOf(c, next)}${q ? ` (${q.name})` : ''}.`], r));
  } else if (round === 0 || round === 1) {
    const fav = [...alive].sort((a, b) => (c.players[b]?.rating ?? 0) - (c.players[a]?.rating ?? 0))[0];
    lines.push(`${nameOf(c, fav)} is the favourite now.`);
  }
  return lines.slice(0, 2);
}

export interface RivalMemory {
  record?: OpponentRecord;
  /** The tier of the most recent cup in which you knocked them out / they knocked you out. */
  youKnockedOut?: string;
  theyKnockedYouOut?: string;
}

/** What you remember about someone from past cups. */
export function cupMemory(history: CupSummary[], id: string): Pick<RivalMemory, 'youKnockedOut' | 'theyKnockedYouOut'> {
  const recent = [...history].sort((a, b) => b.endedAt - a.endedAt);
  const you = recent.find((h) => h.beaten.includes(id));
  const they = recent.find((h) => h.eliminatedBy === id);
  // Only the most recent of the two counts.
  if (you && (!they || you.endedAt >= they.endedAt)) return { youKnockedOut: you.tier };
  if (they) return { theyKnockedYouOut: they.tier };
  return {};
}

/** A character's line before the game, if your history gives them something to say. */
export function rivalLine(m: RivalMemory, r: () => number = Math.random): string | null {
  const cup = (t: string) => tierInfo(t as CupTier)?.name ?? 'the cup';
  if (m.youKnockedOut) return pick([`You knocked me out of the ${cup(m.youKnockedOut)}. Not this time.`, `I still remember the ${cup(m.youKnockedOut)}. Revenge tastes sweet.`], r);
  if (m.theyKnockedYouOut) return pick([`I sent you home from the ${cup(m.theyKnockedYouOut)}. Ready for round two?`, `Back for more after the ${cup(m.theyKnockedYouOut)}?`], r);
  const rec = m.record;
  if (!rec || rec.w + rec.l + rec.d === 0) return null;
  const games = rec.w + rec.l + rec.d;
  if (rec.w > rec.l) return pick([`You’ve beaten me ${rec.w} time${rec.w === 1 ? '' : 's'}. I’ve been studying.`, `${rec.w}–${rec.l} to you so far. Let’s change that.`], r);
  if (rec.l > rec.w) return pick([`I’ve won ${rec.l} of our ${games} games. Make this one interesting.`, `${rec.l}–${rec.w} to me. You know how this goes.`], r);
  return `${rec.w}–${rec.l}${rec.d ? ` with ${rec.d} draw${rec.d === 1 ? '' : 's'}` : ''}. Time to settle it.`;
}

/** Find the decisive moment from the analysed moves (win% from your point of view). */
export function decisiveMoment(plies: PlyRecord[], userColor: 'w' | 'b', userResult: 'win' | 'loss' | 'draw'): Decisive | undefined {
  const wp = (p: PlyRecord) => (p.evalAfter ? winPct(povScore(p.evalAfter, userColor)) : null);
  const moveNo = (i: number) => Math.floor(i / 2) + 1;
  if (userResult === 'loss') {
    let worst = -1;
    plies.forEach((p, i) => {
      if (p.isUser && (p.wpLoss ?? 0) > (worst >= 0 ? plies[worst].wpLoss ?? 0 : 8)) worst = i;
    });
    if (worst >= 0) return { who: 'you', san: plies[worst].san, moveNo: moveNo(worst), kind: plies[worst].classification === 'blunder' ? 'blunder' : 'mistake' };
    return undefined;
  }
  // Their biggest slip: your winning chance jumps after their move.
  let best: { i: number; drop: number } | null = null;
  for (let i = 1; i < plies.length; i++) {
    const p = plies[i];
    if (p.isUser) continue;
    const before = wp(plies[i - 1]);
    const after = wp(p);
    if (before === null || after === null) continue;
    const drop = after - before;
    if (drop >= 15 && (!best || drop > best.drop)) best = { i, drop };
  }
  const special = plies.findIndex((p) => p.isUser && p.special);
  if (special >= 0 && (!best || plies[special].special === 'brilliant')) return { who: 'you', san: plies[special].san, moveNo: moveNo(special), kind: plies[special].special! };
  if (best) return { who: 'them', san: plies[best.i].san, moveNo: moveNo(best.i), kind: best.drop >= 30 ? 'blunder' : 'slip' };
  return undefined;
}

const ROUND_SHORT = ['Quarter-final', 'Semi-final', 'Final'];
const fmtLeft = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : secs(s));

/** One line per game, from what actually happened. */
export function gameLine(c: CupState, rec: RoundRecord): string {
  const who = nameOf(c, rec.opponentId);
  const head = ROUND_SHORT[rec.round] ?? 'Round';
  const how =
    rec.result === 'win'
      ? rec.reason === 'time'
        ? `won on time against ${who}${rec.clockLeft !== undefined ? ` with ${fmtLeft(rec.clockLeft)} left` : ''}`
        : rec.reason === 'checkmate'
          ? `checkmated ${who} in ${rec.moves} moves`
          : rec.reason === 'resignation'
            ? `beat ${who}, who resigned after ${rec.moves} moves`
            : `beat ${who} (${rec.reason})`
      : rec.result === 'draw'
        ? `drew with ${who}${rec.advanced ? ' and went through' : ' and went out'}`
        : rec.reason === 'time'
          ? `lost to ${who} on time`
          : `lost to ${who}${rec.reason === 'checkmate' ? ' by checkmate' : rec.reason === 'resignation' ? ' (resigned)' : ''}`;
  const parts = [`${head}: ${how}`];
  if (rec.opening) parts.push(`in the ${rec.opening}`);
  let line = parts.join(' ');
  const d = rec.decisive;
  if (d) {
    // "12.Nxe5" for White's move, "12…Qxb2" for Black's.
    const black = (d.who === 'you') === (rec.color === 'b');
    const mv = `${d.moveNo}${black ? '…' : '.'}${d.san}`;
    line += d.who === 'them' ? `; ${who}’s ${d.kind === 'blunder' ? 'blunder' : 'slip'} ${mv} turned it` : d.kind === 'brilliant' || d.kind === 'great' ? `; your ${d.kind} move ${mv} decided it` : `; ${mv} was the turning point`;
  }
  return `${line}.`;
}

export interface Chronicle {
  title: string;
  subtitle: string;
  lines: string[];
  stats: { label: string; value: string }[];
}

/** The recap at the end of a cup: games, moves, accuracy and performance. */
export function chronicle(c: CupState, myName: string): Chronicle {
  const games = c.yours;
  const place = { winner: 'Champion', final: 'Runner-up', semi: 'Semi-finalist', quarter: 'Quarter-finalist' }[c.place ?? 'quarter'];
  const acc = games.filter((r) => r.accuracy !== undefined).map((r) => r.accuracy!);
  const perf = cupPerformance(c);
  const stats = [
    { label: 'Games', value: String(games.length) },
    { label: 'Moves', value: String(games.reduce((n, r) => n + r.moves, 0)) },
    { label: 'Accuracy', value: acc.length ? `${Math.round(acc.reduce((a, b) => a + b, 0) / acc.length)}%` : '–' },
    { label: 'Performance', value: perf === null ? '–' : String(perf) },
  ];
  return {
    title: `${tierInfo(c.tier).name} · ${place}`,
    subtitle: `${myName} · ${new Date(c.endedAt ?? Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`,
    lines: games.map((r) => gameLine(c, r)),
    stats,
  };
}
