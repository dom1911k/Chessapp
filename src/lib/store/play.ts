// Play-vs-bot state machine with live coaching.
import { rematchMove, type RematchInfo } from '../rematch';
import { create } from 'zustand';
import { chooseBotMove, botParams } from '../bot';
import { chooseHumanMove, getPlayerRating, humanParams, maiaLogits, shiftedTemperature } from '../maia';
import { accuracyOf, winPct, povScore, scoreToCp, type Score } from '../chess/evaluation';
import { gameOverInfo, START_FEN, tryMove, type GameResult, type MoveInput } from '../chess/game';
import { hangingPieces, other, parseFen, PIECE_NAME, VALUE, type Color, type PieceType } from '../chess/pos';
import { getOpponentRecords } from '../people/record';
import { explainMove, explainTakeback, getHint, type CoachComment } from '../coach';
import { samVoice } from '../coach/voice';
import type { Hint } from '../coach/hints';
import type { Theme } from '../coach/types';
import { fixMoments, reviewGame } from '../review';
import { botMoveNote, describeThreat, nullMoveFen, type ThreatInfo } from '../coach/threats';
import { explainPosition } from '../coach/position';
import { preMoveCheck, type PreCheck } from '../coach/precheck';
import { db } from '../db';
import { CancelledError, getEngine, type AnalysisResult } from '../engine';
import { analysisLimits } from '../engine/speed';
import { useSettings } from '../settings';
import { playSound } from '../sound';
import { sfxCls } from '../sfx';
import { opponentById, pickLine, typesFor, wantsSummaryLine, type ChatEvent, type Mood } from '../people';
import { bookDepth, bookMove, castleWeight, openingTemperature } from '../people/openings';
import { netLoss, quirkById, quirkEffects, typeOpening, TYPE_TUNING, type QuirkCtx } from '../playerTypes';
import { keepsQuiet, timedQuiet } from '../people/quiet';
import { newStrangerSeed, strangerFor, type Stranger } from '../people/stranger';
import { samLine } from '../coach/samExplain';
import { pickQuestion, quizAllowed, quizRight, type Question } from '../coach/quiz';

/** How long pairing takes (ms). */
const PAIRING_MS = [1200, 1900];
import { formFor } from '../form';
import { botAcceptsDraw, botOffersDraw, canOfferDraw, repeatedTwice } from '../draws';
import { detectOpening } from '../openings';
import { useCelebrate } from '../celebrate';
import { canAbort, finishGame, gameTactics, type GameRewards } from './finish';
import type { CoachStrength, FeedItem, GameRecord, SavedGame } from './types';
import { cap, moveWords } from '../chess/words';
import { specialMove, tacticsOfMove, TACTIC_KEYS, type Special, type TacticCounts, type TacticKey } from '../rewards/career';
import { endVerdict, resultLines } from '../coach/endLine';
import { colourLine } from '../coach/startLine';
import { colourAfterGame } from '../colour';
export { resultLines };
import { checkAchievements } from '../progress/achievements';
import { setPlayActiveCheck } from '../chesscom/store';
import { aidsFor } from '../coach/level';
import { flagResult, lowTime as isLowTime, newClock, pressClock, timeLeft } from '../clock';
import { APP_PACE, botThinkMs, drawPace, positionInfo, pressureParams, swingTracker, timePressure } from '../thinktime';
import { evalHistory, shouldResign } from '../resign';
import { phaseOf } from '../benchmark/profile';

/** Your finished games, for the start message's tap hint (first three games only). */
let gamesDone: number | null = null;
const countGames = () => void Promise.resolve().then(() => db.games.count()).then((n) => (gamesDone = n)).catch(() => undefined);
countGames();

const swingOf = swingTracker();
const evalsOf = evalHistory();
import { Chess } from 'chess.js';

export type Phase = 'loading' | 'setup' | 'userTurn' | 'analyzing' | 'botThinking' | 'paused' | 'over';


interface PlayStore {
  game: SavedGame | null;
  phase: Phase;
  /** Comment shown in the coach panel (for the latest user move). */
  comment: { comment: CoachComment; ply: number } | null;
  /** Short coach message (take-backs, try again…). */
  message: string | null;
  hint: Hint | null;
  /** Answer to "What's my opponent threatening?". */
  threat: ThreatInfo | null;
  /** Note about a threat the bot's last move created. */
  botNote: ThreatInfo | null;
  /** The opponent's latest chat line. */
  chat: { text: string; mood: Mood; ply: number } | null;
  over: { result: GameResult; reason: string; gameId: number; firstWin?: boolean; practice?: Theme } | null;
  /** Set the moment a game ends (before it's recorded): the board marks the kings from it. */
  ending: { result: GameResult; reason: string; at: number } | null;
  /** The results screen after a game (null once closed). */
  rewards: GameRewards | null;
  closeRewards(): void;
  /** A short celebration on the board: brilliant / great move or a tactic like a fork. */
  flash: { id: number; kind: Special | TacticKey | 'best'; sq: string } | null;
  /** "Are you sure?" before a risky move. */
  precheck: { move: MoveInput; uci: string; check: PreCheck; revealed: boolean } | null;
  load(): Promise<void>;
  /** Every game is a real game (no help) unless `coach`: a Play Coach game against Sam. */
  newGame(color: Color, elo: number, startFen?: string, opponentId?: string, opts?: { match?: boolean; timeControl?: string; sparring?: boolean; rematch?: RematchInfo; coach?: CoachStrength; challenge?: boolean; stranger?: Stranger; cup?: SavedGame['cup'] }): void;
  userMove(m: MoveInput, force?: boolean): boolean;
  /** Play the move the "are you sure?" check stopped. */
  confirmPrecheck(): void;
  dismissPrecheck(): void;
  revealPrecheck(): void;
  continueGame(): void;
  tryAgain(): void;
  takeback(): void;
  requestHint(): Promise<void>;
  requestThreat(): Promise<void>;
  /** Coach Sam describes the current position in the conversation. */
  requestExplain(): Promise<void>;
  resign(): Promise<void>;
  /** Draw offers (real games, round 7): you offer, you answer the bot's offer. */
  offerDraw(): void;
  acceptDraw(): Promise<void>;
  declineDraw(): void;
  /** When the bot last declined your offer ("Draw declined" pill, 2 s). */
  drawDeclined: number | null;
  /** Quick match (round 7): "Finding an opponent…" for a moment, then a game against someone new. */
  pairing: { tc: string; at: number } | null;
  /** Play Coach's quick question (round 7): taps on the board answer it; then the result shows until your move. */
  quiz: (Question & { result?: { ok: boolean; sq: string } }) | null;
  answerQuiz(sq: string): void;
  skipQuiz(): void;
  quickMatch(tc: string, color: Color): Promise<void>;
  cancelPairing(): void;
  /** Start over: very short games are discarded, longer ones count as resigned. */
  abandon(): Promise<void>;
  /** End the game before each side has made 2 moves (canAbort): nothing is recorded, back to the menu. */
  abort(): Promise<void>;
  leaveGame(): void;
  /** Back to the menu while a game is running (the game stays saved). */
  away: boolean;
  setAway(away: boolean): void;
  /** The clock is under 10% for you (the warning sound has played). */
  lowTime: boolean;
  /** Set when a new game starts: the "versus" intro shows until endIntro(). */
  intro: number | null;
  endIntro(): void;
}

let token = 0;
/** The help that's on for this game (coach level, or nothing in Match conditions). */
const aidsOf = (g: SavedGame | null) => aidsFor({ ...useSettings.getState() }, g ?? undefined);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Whether a real game's types go for their opening plans: one draw per game in [0, 1), from its start time. */
const planDraw = (startedAt: number) => (((startedAt % 233280) * 9301 + 49297) % 233280) / 233280;

export function currentFen(g: SavedGame | null): string {
  return g?.plies.length ? g.plies[g.plies.length - 1].fenAfter : (g?.startFen ?? START_FEN);
}

export function turnOf(fen: string): Color {
  return fen.split(' ')[1] as Color;
}

/**
 * Lines in the opponent's quick look at its position (chooseHumanMove weighs what each move costs).
 * Grading your move searches that same position with as many lines, so the opponent's look is a cache
 * hit instead of a second search (it was the longest wait in the opening).
 */
export const BOT_LOOK_LINES = 8;

async function analyze(fen: string, multipv = 3, depth?: number): Promise<AnalysisResult> {
  const l = analysisLimits();
  return getEngine().analyze(fen, { depth: depth ?? l.depth, movetime: l.movetime, multipv, owner: 'play' });
}

function save(g: SavedGame) {
  void db.current.put(structuredClone(g));
}

const CHAT_MOOD: Partial<Record<ChatEvent, Mood>> = {
  userBrilliant: 'worried',
  greetRematch: 'happy',
  userCheck: 'worried',
  userCapture: 'worried',
  userThreat: 'worried',
  userBlunder: 'happy',
  botCapture: 'happy',
  botWinning: 'happy',
  botWins: 'happy',
  botLosing: 'worried',
  botLoses: 'worried',
  userGoodMove: 'worried',
};

/** Ply of the last 'Best move' tag (they're spaced out so they stay special). */
let lastBestTag = -99;
/** The verdict on the user's game-ending move, folded into the result message (one message at the end). */
let endVerdictText: string | null = null;

/** Hand a finished cup game to the Cups store (loaded on demand: Cups is its own module). */
async function cupEnded(g: SavedGame, rec: GameRecord | undefined, result: 'win' | 'loss' | 'draw', reason: string) {
  try {
    const { cupGameEnded } = await import('../../cups/store');
    await cupGameEnded(g, rec, result, reason);
  } catch (e) {
    console.warn('cup result not recorded', e);
  }
}

export const usePlay = create<PlayStore>((set, get) => {
  /** Adds a message to Coach Sam's conversation (saved with the game). */
  let feedId = Date.now();
  const post = (item: Omit<FeedItem, 'id' | 'ply'> & { ply?: number }) => {
    const g = get().game;
    if (!g) return;
    // Play Coach: the opponent is Sam, so his feedback says "I" and "my", not "they" and "their".
    const text = g.coach && item.kind !== 'opening' && item.kind !== 'sam' ? item.text.map(samVoice) : item.text;
    update((gg) => {
      gg.feed = [...(gg.feed ?? []), { ...item, text, id: feedId++, ply: item.ply ?? gg.plies.length - 1 }].slice(-80);
    });
  };

  /** Announces the opening the first time its name appears. */
  const announceOpening = () => {
    const g = get().game!;
    if (g.startFen !== START_FEN || g.plies.length > 16 || !aidsOf(g).openings) return;
    const o = detectOpening(g.plies.map((p) => p.san));
    if (!o || g.told.includes(`opening:${o.name}`)) return;
    update((gg) => void gg.told.push(`opening:${o.name}`));
    post({ kind: 'opening', text: [o.name, o.idea] });
  };

  /** Let the opponent say something (with probability `p`). */
  const say = (event: ChatEvent, p = 1, vars: Record<string, string> = {}) => {
    const g = get().game;
    const o = opponentById(g?.opponentId);
    if (!g || !o) return;
    // With a clock a character only greets and says their end-of-game line (round 7); without
    // one they chat as at the park. Even when they stay quiet, their face reacts.
    const quiet = keepsQuiet(g, event);
    const text = !quiet && Math.random() <= p ? pickLine(o, event, Math.random(), vars) : '';
    set({ chat: { text, mood: CHAT_MOOD[event] ?? 'neutral', ply: g.plies.length } });
  };

  /** The opponent reacts to your move right away: check, a capture, or a new attack on a piece. */
  const reactToUserMove = (fenBefore: string, fenAfter: string, m: { san: string; captured?: string }) => {
    const g = get().game!;
    const bot = other(g.userColor);
    if (m.san.includes('+')) return say('userCheck', 0.55);
    if (m.captured && m.captured !== 'p') return say('userCapture', 0.6, { piece: PIECE_NAME[m.captured as PieceType] });
    const before = new Set(hangingPieces(parseFen(fenBefore).board, bot).map((h) => h.sq));
    const board = parseFen(fenAfter).board;
    const fresh = hangingPieces(board, bot).find((h) => !before.has(h.sq) && VALUE[board[h.sq]!.type] >= 3);
    if (fresh) say('userThreat', 0.5, { piece: PIECE_NAME[board[fresh.sq]!.type] });
  };

  /** After the game the opponent sums it up in their own voice. */
  const sayLater = (text: string, mood: Mood, delay: number) => {
    const g = get().game;
    setTimeout(() => {
      if (get().game !== g && get().game?.startedAt !== g?.startedAt) return;
      set({ chat: { text, mood, ply: get().game?.plies.length ?? 0 } });
    }, delay);
  };

  const update = (fn: (g: SavedGame) => void) => {
    const g = get().game;
    if (!g) return;
    const copy: SavedGame = { ...g, plies: [...g.plies], told: [...g.told] };
    fn(copy);
    set({ game: copy });
    // A finished game is stored in the history; never save it as "in progress" again
    // (it would be finished — and rewarded — a second time on the next start).
    if (get().phase !== 'over') save(copy);
  };

  /** Stop the clock for the side that just moved (charge its time, add the increment). */
  const press = (gg: SavedGame, mover: Color) => {
    if (!gg.clock || !gg.timeControl) return;
    gg.clock = pressClock(gg.clock, mover, gg.timeControl, Date.now());
    gg.clocks = [...(gg.clocks ?? []).slice(0, gg.plies.length - 1), Math.round(gg.clock[mover] / 100) / 10];
  };

  /** Flag fall and the low-time warning, checked a few times a second while a clocked game runs. */
  let ticker: ReturnType<typeof setInterval> | null = null;
  const startTicker = () => {
    if (ticker) clearInterval(ticker);
    ticker = setInterval(() => {
      const { game: g, phase, lowTime } = get();
      if (!g?.clock || !g.timeControl || phase === 'over' || phase === 'setup' || phase === 'loading') return;
      const toMove = turnOf(currentFen(g));
      const now = Date.now();
      if (timeLeft(g.clock, toMove, toMove, now) <= 0) {
        const f = flagResult(currentFen(g), toMove);
        void endGame(f.result, f.reason);
        return;
      }
      const mine = timeLeft(g.clock, g.userColor, toMove, now);
      if (!lowTime && isLowTime(mine, g.timeControl)) {
        set({ lowTime: true });
        playSound('notify');
      }
    }, 200);
  };
  /** Coached games pause the clock while you're away; Match conditions keep it running. */
  let awayAt: number | null = null;

  const checkOver = async (g: SavedGame): Promise<boolean> => {
    const fens = [g.startFen, ...g.plies.map((p) => p.fenAfter)];
    const info = gameOverInfo(currentFen(g), fens);
    if (!info) return false;
    await endGame(info.result, info.reason);
    return true;
  };

  const endGame = async (result: GameResult, reason: string) => {
    const g = get().game;
    // Only once per game, even if two paths notice the end at the same time.
    if (!g || get().phase === 'over') return;
    token++;
    getEngine().cancelAll('play');
    // The game screen takes it from here: the kings are marked, the stinger, then the results sheet.
    set({ phase: 'over', hint: null, ending: { result, reason, at: Date.now() } });
    playSound('gameEnd');
    const botWon = result !== '1/2-1/2' && (result === '1-0') !== (g.userColor === 'w');
    if (reason === 'agreement') set({ chat: { text: 'Good game.', mood: 'happy', ply: g.plies.length } });
    else say(reason === 'resignation' && botWon ? 'userResigned' : result === '1/2-1/2' ? 'draw' : botWon ? 'botWins' : 'botLoses');
    // The results screen shows the rewards; keep the usual toasts quiet meanwhile.
    useCelebrate.getState().setMuted(true);
    const info = await finishGame(g, result, reason, { cup: !!g.cup });
    countGames();
    // Alternate gives the opposite of this game's colour next time (a cup decides its own colours).
    if (!g.cup) void colourAfterGame(g.userColor).catch(() => undefined);
    const userResult = result === '1/2-1/2' ? 'draw' : botWon ? 'loss' : 'win';
    if (!info) {
      // Already recorded (e.g. the app was closed right after the game ended).
      if (g.cup) await cupEnded(g, await db.games.filter((r) => r.startedAt === g.startedAt).first(), userResult, reason);
      useCelebrate.getState().setMuted(false);
      get().leaveGame();
      return;
    }
    const rec = await db.games.get(info.gameId);
    // The cup takes the result first (save first, animate after): the sheet then says where it leaves you.
    if (g.cup) await cupEnded(g, rec, userResult, reason);
    const practice = rec?.summary.pattern?.theme ?? rec?.summary.lessonTheme;
    set({ over: { result, reason, gameId: info.gameId, firstWin: info.firstWin, practice }, rewards: info.rewards });
    // One short line about the game: the sheet shows the badges, the ⋯ menu offers the practice.
    let toFix = 0;
    if (userResult === 'loss' && rec) {
      try {
        toFix = fixMoments(rec, reviewGame(rec)).length;
      } catch {
        toFix = 0;
      }
    }
    const lines = resultLines(userResult, reason, { opponent: opponentById(g.opponentId)?.name, verdict: endVerdictText ?? undefined, toFix });
    endVerdictText = null;
    post({ kind: 'result', text: lines, mood: userResult === 'loss' ? 'concerned' : 'happy' });
    // The opponent's take on the game.
    const o = opponentById(g.opponentId);
    // Not after a game too short to judge (resigned early, or fewer than 10 of your moves).
    if (o && rec && !timedQuiet(g) && wantsSummaryLine(rec.plies.filter((p) => p.isUser).length)) {
      const big = rec.summary.biggestMistakePly !== null ? rec.plies[rec.summary.biggestMistakePly] : null;
      const event = big ? 'summaryMistake' : 'summaryGood';
      sayLater(cap(pickLine(o, event).replace('{move}', big ? moveWords(big.fenBefore, big.uci, 'you', 'ger', false) : '')), big ? 'neutral' : 'happy', 2600);
    }
  };

  /** After the user's move at index `i`: analyse, classify, coach, then let the bot reply. */
  const reviewUserMove = async (i: number) => {
    const my = token;
    const g = get().game!;
    const ply = g.plies[i];
    set({ phase: 'analyzing' });
    try {
      const params = botParams(g.elo);
      const depth = Math.max(analysisLimits().depth, params.depth);
      const before = await analyze(ply.fenBefore, 3);
      const gameOver = !!gameOverInfo(ply.fenAfter);
      // Does this move end the game (mate, stalemate, repetition…)? Then the coach says one thing: the result.
      const ends = !!gameOverInfo(ply.fenAfter, [g.startFen, ...g.plies.slice(0, i + 1).map((p) => p.fenAfter)]);
      // As many lines as the opponent's look below (one search, cached), graded on the usual number.
      const look = gameOver ? null : await analyze(ply.fenAfter, BOT_LOOK_LINES, depth);
      const after = look && { ...look, lines: look.lines.slice(0, params.multipv) };
      if (my !== token) return;
      const history = g.plies.slice(0, i).map((p) => p.uci);
      const told = explainMove({
        fenBefore: ply.fenBefore,
        uci: ply.uci,
        before,
        after,
        history,
        startFen: g.startFen,
        suppress: g.told,
      });
      // Play Coach: in Sam's own voice (kept on the move too, for the review).
      const comment = g.coach ? { ...told, text: told.text.map(samVoice) } : told;
      // Tactics you played (sound moves only) and brilliant / great moves.
      const sound = comment.classification === 'best' || comment.classification === 'good';
      const tactics: TacticCounts = sound ? tacticsOfMove(ply.fenBefore, ply.uci) : {};
      const special = specialMove(ply.fenBefore, ply.uci, before, after, comment.classification === 'best', g.plies[i - 1]?.uci) ?? undefined;
      if (special) tactics[special] = 1;
      const bScore = before.lines[0]?.score;
      const aScore: Score | undefined = after?.lines[0]?.score ?? (gameOver ? terminalScore(ply.fenAfter) : undefined);
      const wpB = bScore ? winPct(povScore(bScore, ply.color)) : 50;
      const wpA = aScore ? winPct(povScore(aScore, ply.color)) : wpB;
      update((gg) => {
        gg.plies[i] = {
          ...ply,
          evalAfter: aScore,
          classification: comment.classification,
          accuracy: accuracyOf(bScore ? povScore(bScore, ply.color) : undefined, aScore ? povScore(aScore, ply.color) : undefined),
          wpLoss: Math.max(0, wpB - wpA),
          comment,
          special,
          tactics: Object.keys(tactics).length ? tactics : undefined,
        };
        gg.minWp = Math.min(gg.minWp ?? 50, wpA);
        gg.told = [...new Set([...gg.told, ...comment.ruleIds.filter((r) => PRINCIPLE_IDS.has(r))])];
      });
      const style = useSettings.getState().coachStyle;
      const gentle = style === 'gentle';
      const aids = aidsOf(get().game);
      const quiet = !aids.comments;
      const cls = comment.classification;
      const loss = Math.max(0, wpB - wpA);
      const slip = cls === 'mistake' || cls === 'blunder';
      // Gentle coach: speak up only when a move really costs you (a big drop that leaves you worse off, or
      // a huge one). Missed chances while you're doing fine and small slips stay for the game report.
      // It also gives you some room: after pointing out a slip it stays quiet for a few moves unless it's huge.
      const feed = get().game!.feed ?? [];
      const lastOf = (ok: (c?: string) => boolean) => [...feed].reverse().find((f) => f.kind === 'comment' && ok(f.classification));
      const lastSlip = lastOf((c) => c === 'mistake' || c === 'blunder');
      const slipDue = !lastSlip || i - lastSlip.ply >= 6 || loss >= 40;
      const hurts = slip && (gentle ? ((cls === 'blunder' && wpA < 40) || loss >= 35) && slipDue : true);
      const lastPraise = lastOf((c) => c === 'best' || c === 'good');
      const praiseDue = !gentle || !lastPraise || i - lastPraise.ply >= 6;
      // Gentle praises real highlights (a tactic, a free piece, mate) and skips "nice move, but remember…" reminders.
      const praiseWorthy = gentle
        ? comment.ruleIds.some((r) => r.startsWith('praise-') && r !== 'praise-generic')
        : !comment.ruleIds.every((r) => r === 'praise-generic');
      const notable = special || (slip || cls === 'inaccuracy' ? (gentle ? hurts : true) : praiseWorthy && praiseDue);
      // The game's over: its one short line ("Ra8# — back-rank mate.") isn't help, so real games get it too.
      if (ends) endVerdictText = endVerdict(ply.san, cls ?? 'good', special, TACTIC_KEYS.find((k) => tactics[k] && FLASHY.has(k)) as TacticKey | undefined);
      if (notable && !quiet && !ends) {
        let text = special ? [SPECIAL_TEXT[special], ...comment.text.filter((t) => !/best move|exactly right|engine's choice/i.test(t))] : comment.text;
        if (gentle && hurts) text = [pick(GENTLE_OPENERS), ...text.slice(0, 2).map((t, k) => (k ? t : cap(t.replace(/^(Oops|Ouch|Careful)\s*[!,—–-]*\s*/, ''))))];
        post({
          kind: 'comment',
          text,
          special,
          classification: cls,
          ply: i,
          mood: hurts ? 'concerned' : 'happy',
        });
      }
      // A quieter tag for a best move that really mattered (a free piece, a tactic, mate, a rescue),
      // at most every few moves so it stays special.
      const meaningfulBest = cls === 'best' && comment.ruleIds.some((r) => ['praise-mate', 'praise-tactic', 'praise-capture', 'praise-escape'].includes(r)) && i - lastBestTag >= 8;
      const shown: Special | TacticKey | 'best' | undefined = aids.reveals ? (special ?? (TACTIC_KEYS.find((k) => tactics[k] && FLASHY.has(k)) as TacticKey | undefined) ?? (meaningfulBest ? 'best' : undefined)) : undefined;
      if (shown === 'best') lastBestTag = i;
      if (shown) {
        set({ flash: { id: Date.now(), kind: shown, sq: ply.uci.slice(2, 4) } });
        if (shown === 'best') sfxCls('best');
        if (special) {
          sfxCls(special === 'great' ? 'great' : 'brilliant');
          say('userBrilliant', 0.8);
        }
      }
      // Quietly: nothing pops over the board mid-game; the results sheet lists what was earned.
      if (Object.keys(tactics).length) void checkAchievements(gameTactics(get().game!), { quiet: true });
      announceOpening();
      if (await checkOver(get().game!)) {
        set({ comment: { comment, ply: i } });
        return;
      }
      const serious = hurts;
      // The opponent's reactions would give the move's quality away in Match conditions.
      if (aids.reveals) {
        if (serious) say('userBlunder', gentle ? 0.5 : 0.85);
        else if (comment.ruleIds.some((r) => r === 'praise-tactic' || r === 'praise-mate' || r === 'praise-capture')) say('userGoodMove', 0.7);
      }
      if (serious && aids.comments && useSettings.getState().pauseOnMistakes && !get().game!.clock) {
        sfxCls('mistake');
        set({ phase: 'paused', comment: { comment, ply: i } });
        return;
      }
      set({ comment: { comment, ply: i } });
      await botMove();
    } catch (e) {
      if (!(e instanceof CancelledError)) console.error(e);
    }
  };

  const botMove = async () => {
    const my = token;
    const g = get().game!;
    const fen = currentFen(g);
    set({ phase: 'botThinking' });
    try {
      const params = botParams(g.elo);
      const started = Date.now();
      const turn = turnOf(fen);
      const sans = g.plies.map((p) => p.san);
      // Their player types (round 7) and the situation as the types see it.
      const ids = g.types ?? [];
      const gc0 = get().game!;
      const leftMs = gc0.clock && gc0.timeControl ? timeLeft(gc0.clock, turn, turn, gc0.clock.turnStart) : Infinity;
      const prevEvals = evalsOf(g.startedAt, undefined);
      const baseCtx: QuirkCtx = {
        fen,
        sans,
        moveNo: Math.floor(sans.length / 2) + 1,
        bot: turn,
        me: g.userColor,
        botEval: prevEvals[prevEvals.length - 1],
        botLeftMs: leftMs,
        state: g.qstate ?? {},
        lastUserUci: [...g.plies].reverse().find((p) => p.isUser)?.uci,
        fromStart: g.startFen === START_FEN,
        plan: planDraw(g.startedAt),
      };
      // Openings: the types' plans first (a gambit, a trap line, the early queen), then the book: a
      // stand-in's lines, or the character's own (below 1200 only the first few moves of it).
      const planned = ids.length && baseCtx.fromStart ? typeOpening(ids, baseCtx, Math.random) : null;
      const ownBookMoves = g.plies.filter((p) => !p.isUser).length;
      const book = planned?.uci ?? (g.startFen !== START_FEN ? null : g.rematch ? rematchMove(g.rematch, sans, fen) : ownBookMoves < bookDepth(g.elo) ? bookMove(g.opponentId, sans) : null);
      let uci = book;
      // What the position looks like to a human (for the opponent's thinking time).
      let seen: { logits?: Map<string, number>; candidates?: Map<string, number> } = {};
      let mods = quirkEffects(ids, baseCtx);
      // Its types can make time pressure start earlier (Speedster, Time Trouble).
      const pressure = gc0.clock && gc0.timeControl ? timePressure(leftMs / mods.pressure, gc0.timeControl) : 0;
      // The level it plays at right now: its rating, today's form, and its types (by phase or situation).
      const playElo = Math.max(100, g.elo + (g.form ?? 0) + mods.elo);
      // Human-like (Maia); Stockfish only covers a Maia failure.
      if (!uci) {
        try {
          const fens = [g.startFen, ...g.plies.map((p) => p.fenAfter)];
          // Maia says what a human would play; a quick Stockfish look says what each move costs,
          // so howlers become rare and small inaccuracies stay common (see chooseHumanMove).
          const [logits, a] = await Promise.all([
            maiaLogits(fens, playElo, getPlayerRating() + mods.oppo),
            analyze(fen, BOT_LOOK_LINES, Math.max(analysisLimits().depth, params.depth)).catch(() => null),
          ]);
          const candidates = a ? new Map(a.lines.filter((l) => l.pv.length).map((l) => [l.pv[0], scoreToCp(povScore(l.score, turn))])) : undefined;
          // Now it knows how it stands (Comeback Kid, Endgame Grinder need that).
          const ctx = { ...baseCtx, botEval: candidates?.size ? Math.max(...candidates.values()) : undefined };
          mods = quirkEffects(ids, ctx);
          const verbose = new Map(new Chess(fen).moves({ verbose: true }).map((m) => [m.lan, m]));
          // Types' preferences, and people's castling habits below 1000 (castleWeight).
          const weighted = new Map([...logits].map(([m, v]) => [m, v + Math.log(Math.max(1e-6, verbose.has(m) ? mods.weight(verbose.get(m)!) * (g.coach ? 1 : castleWeight(playElo, baseCtx.moveNo, verbose.get(m)!.san)) : 1))]));
          // Types shift the temperature; short of time, a person also plays faster and looser.
          // Below 1000 the first moves are more varied, as people's are (openingTemperature).
          const base = { ...humanParams(playElo), temperature: shiftedTemperature(playElo, mods.temp) * (g.coach ? 1 : openingTemperature(playElo, baseCtx.moveNo)) };
          uci = chooseHumanMove(weighted, playElo, candidates, Math.random, { params: pressure ? pressureParams(base, pressure) : base });
          seen = { logits, candidates };
        } catch (e) {
          console.warn('Maia failed, using Stockfish', e);
        }
        if (my !== token) return;
      }
      if (!uci) {
        const a = await analyze(fen, params.multipv, Math.max(analysisLimits().depth, params.depth));
        if (my !== token) return;
        uci = chooseBotMove(fen, a, g.elo, Math.random);
        seen = { candidates: new Map(a.lines.filter((l) => l.pv.length).map((l) => [l.pv[0], scoreToCp(povScore(l.score, turnOf(fen)))])) };
      }
      const gc = get().game!;
      // A clearly lost opponent may resign instead of moving (strong ones do, beginners play on).
      const bestNow = seen.candidates?.size ? Math.max(...seen.candidates.values()) : undefined;
      // Your draw offer: answered on its next move.
      if (gc.draws?.pending === 'user') {
        const moveNo = Math.floor(gc.plies.length / 2) + 1;
        if (botAcceptsDraw({ evalCp: bestNow ?? prevEvals[prevEvals.length - 1], elo: g.elo, moveNo, endgame: phaseOf(fen, moveNo) === 'endgame', types: ids })) {
          await sleep(900);
          if (my !== token) return;
          await endGame('1/2-1/2', 'agreement');
          return;
        }
        update((gg) => void (gg.draws = { ...gg.draws, pending: undefined }));
        set({ drawDeclined: Date.now() });
      }
      if (!book && shouldResign({ elo: g.elo, moveNo: Math.floor(gc.plies.length / 2) + 1, evals: evalsOf(gc.startedAt, bestNow), temperament: opponentById(g.opponentId)?.resign ?? mods.resign })) {
        await sleep(1200 + 1500 * Math.random());
        if (my !== token) return;
        await endGame(g.userColor === 'w' ? '1-0' : '0-1', 'resignation');
        return;
      }
      // With a clock the opponent thinks like a person; otherwise a short pause.
      if (gc.clock && gc.timeControl) {
        const turn = turnOf(fen);
        const info = uci ? positionInfo(seen.logits, seen.candidates, uci, gc.plies[gc.plies.length - 1]) : {};
        const target = Math.min(APP_PACE.maxMs, botThinkMs({
          elo: g.elo,
          moveNo: Math.floor(gc.plies.length / 2) + 1,
          leftMs: timeLeft(gc.clock, turn, turn, gc.clock.turnStart),
          tc: gc.timeControl,
          book: !!book,
          forced: new Chess(fen).moves().length === 1,
          ...info,
          swing: swingOf(gc.startedAt, info.best),
          endgame: phaseOf(fen, Math.floor(gc.plies.length / 2) + 1) === 'endgame',
          // Time Trouble forgets the clock more often (below 800 anyone might).
          forget: ids.includes('timeTrouble') ? TYPE_TUNING.timeTrouble.forget : 1,
          pace: g.pace,
          // Its types' think factor and the app's pace, inside the time cap.
          mult: mods.think * APP_PACE.factor,
        }));
        await sleep(Math.max(0, target - (Date.now() - gc.clock.turnStart)));
      } else await sleep(Math.max(0, (g.coach ? 800 + Math.random() * 1200 : book ? 700 : 600) - (Date.now() - started)));
      if (my !== token || !uci) return;
      const r = tryMove(fen, uci)!;
      update((gg) => {
        gg.plies.push({ uci, san: r.move.san, color: r.move.color, fenBefore: fen, fenAfter: r.fen, isUser: false });
        press(gg, r.move.color as Color);
        // Tilter: one fewer reckless move to go.
        if ((gg.qstate?.tilt ?? 0) > 0) gg.qstate = { ...gg.qstate, tilt: gg.qstate!.tilt - 1 };
      });
      if (r.move.san.includes('+')) say('botCheck', 0.5);
      else if (r.move.captured) say('botCapture', 0.3);
      announceOpening();
      if (await checkOver(get().game!)) return;
      // A draw offer from the bot: a quiet, level endgame, or the position repeating (from 800).
      const ga = get().game!;
      if (ga.match && !ga.coach) {
        const moveNo = Math.floor(ga.plies.length / 2) + 1;
        if (botOffersDraw({ elo: g.elo, draws: ga.draws, plies: ga.plies.length, evals: evalsOf(ga.startedAt, undefined), endgame: phaseOf(r.fen, moveNo) === 'endgame', repeated: repeatedTwice([ga.startFen, ...ga.plies.map((p) => p.fenAfter)]), types: ids }))
          update((gg) => void (gg.draws = { ...gg.draws, pending: 'bot', botCount: (gg.draws?.botCount ?? 0) + 1, botAt: gg.plies.length }));
      }
      let note = aidsOf(g).botNotes ? botMoveNote(fen, r.fen, uci, g.userColor, opponentById(g.opponentId)?.name) : null;
      // Gentle: checks speak for themselves and a threatened pawn isn't worth a message.
      // Other warnings get a few moves' break, except a checkmate threat.
      if (note && useSettings.getState().coachStyle === 'gentle') {
        const lastNote = [...(g.feed ?? [])].reverse().find((f) => f.kind === 'note');
        const recent = !!lastNote && g.plies.length - lastNote.ply <= 6;
        if (note.level === 'check' || note.level === 'pawn' || (note.level !== 'mate' && recent)) note = null;
      }
      if (g.coach) {
        // Play Coach (round 7): Sam explains his own move in one line, and now and then asks a quick
        // question you answer by tapping the board. "Only when it matters": threats only, no questions.
        const ga2 = get().game!;
        const full = g.coachLevel === 'full';
        const yourMoves = ga2.plies.filter((p) => p.isUser).length;
        const q = full && quizAllowed({ yourMoves, lastAt: ga2.quizAt, busy: !!get().precheck }) ? pickQuestion({ fenBefore: fen, samUci: uci, fenAfter: r.fen, you: g.userColor }) : null;
        const lastUser = [...ga2.plies].reverse().find((p) => p.isUser)?.uci;
        const line = samLine(fen, uci, { threatsOnly: !full, hideThreat: q?.kind === 'threat', lastUci: lastUser });
        // The board's threat arrows would give a question's answer away.
        set({ phase: 'userTurn', botNote: q ? null : note, quiz: q });
        if (q) update((gg) => void (gg.quizAt = yourMoves));
        if (line) post({ kind: 'sam', text: [line.text], mood: line.kind === 'threat' ? 'concerned' : 'happy' });
        prefetch();
        return;
      }
      set({ phase: 'userTurn', botNote: note });
      if (note) post({ kind: 'note', text: [note.text], mood: 'concerned' });
      prefetch();
    } catch (e) {
      if (!(e instanceof CancelledError)) console.error(e);
    }
  };

  /** Analyse the position the user is thinking about (eval for the graph, hints, next review). */
  const prefetch = () => {
    const g = get().game;
    if (!g) return;
    const i = g.plies.length - 1;
    const fen = currentFen(g);
    analyze(fen, 3)
      .then((a) => {
        const gg = get().game;
        if (!gg || gg.plies[i]?.fenAfter !== fen || gg.plies[i].evalAfter) return;
        update((x) => {
          x.plies[i] = { ...x.plies[i], evalAfter: a.lines[0]?.score };
        });
        const s = a.lines[0]?.score;
        if (s) {
          const botCp = scoreToCp(povScore(s, other(gg.userColor)));
          const told = get().game!.told;
          const flag = botCp >= 300 ? 'chat:winning' : botCp <= -300 ? 'chat:losing' : null;
          if (flag && !told.includes(flag)) {
            update((x) => void x.told.push(flag));
            say(flag === 'chat:winning' ? 'botWinning' : 'botLosing');
          }
        }
      })
      .catch(() => undefined);
  };

  return {
    game: null,
    phase: 'loading',
    comment: null,
    message: null,
    hint: null,
    threat: null,
    botNote: null,
    chat: null,
    over: null,
    precheck: null,
    flash: null,
    rewards: null,
    ending: null,
    away: false,
    lowTime: false,
    drawDeclined: null,
    pairing: null,
    quiz: null,
    intro: null,
    endIntro() {
      set({ intro: null });
      playSound('gameStart');
      // The clock starts once the intro is over.
      const g = get().game;
      if (g?.clock && g.plies.length === 0) update((gg) => void (gg.clock = { ...gg.clock!, turnStart: Date.now() }));
    },

    setAway(away) {
      const g = get().game;
      if (g?.clock && !g.match && get().phase !== 'over') {
        if (away) awayAt = Date.now();
        else if (awayAt) {
          const paused = Date.now() - awayAt;
          awayAt = null;
          update((gg) => void (gg.clock = { ...gg.clock!, turnStart: gg.clock!.turnStart + paused }));
        }
      }
      set({ away });
    },

    closeRewards() {
      set({ rewards: null });
      useCelebrate.getState().setMuted(false);
    },

    async load() {
      const saved = await db.current.get('play');
      if (!saved) {
        set({ phase: 'setup' });
        return;
      }
      token++;
      // A coached game's clock was paused while the app was closed; Match conditions kept running.
      if (saved.clock && !saved.match) saved.clock = { ...saved.clock, turnStart: Date.now() };
      set({ game: saved, over: null, ending: null, hint: null, message: null, comment: null, lowTime: false, quiz: null });
      if (saved.clock) startTicker();
      const last = saved.plies[saved.plies.length - 1];
      const lastUser = [...saved.plies].reverse().findIndex((p) => p.isUser);
      if (lastUser >= 0) {
        const idx = saved.plies.length - 1 - lastUser;
        const c = saved.plies[idx].comment;
        if (c) set({ comment: { comment: c, ply: idx } });
      }
      const fen = currentFen(saved);
      if (await checkOver(saved)) return;
      if (last?.isUser && !last.classification) void reviewUserMove(saved.plies.length - 1);
      else if (turnOf(fen) !== saved.userColor) void botMove();
      else {
        set({ phase: 'userTurn' });
        prefetch();
      }
    },

    newGame(color, elo, startFen = START_FEN, opponentId, opts = {}) {
      token++;
      getEngine().cancelAll('play');
      getEngine().cancelAll('import');
      const game: SavedGame = {
        id: 'play',
        userColor: color,
        elo,
        opponentId,
        startFen,
        startedAt: Date.now(),
        plies: [],
        takebacks: 0,
        hintsUsed: 0,
        told: [],
        // Real games have no help; Play Coach follows Sam talks (All / Only when it matters).
        match: opts.coach ? undefined : true,
        coachLevel: opts.coach ? (useSettings.getState().coachLevel === 'full' ? 'full' : 'warnings') : undefined,
        coach: opts.coach,
        timeControl: opts.timeControl || undefined,
        clock: opts.timeControl ? newClock(opts.timeControl, Date.now()) : undefined,
        clocks: opts.timeControl ? [] : undefined,
        sparring: opts.sparring || undefined,
        rematch: opts.rematch,
        // Round 7: the character's player types (Mei picks one per game; a Quick match opponent's come
        // with them) and today's form. Play Coach has neither: Sam is steady.
        types: opts.coach ? undefined : opts.stranger ? opts.stranger.types : typesFor(opponentById(opponentId)),
        stranger: opts.stranger,
        form: formFor(opts),
        pace: opts.coach ? undefined : drawPace(),
        challenge: opts.challenge || undefined,
        // Round 10: a cup game is a real game like Quick match; the cup hears how it ended.
        cup: opts.cup,
        qstate: {},
      };
      lastBestTag = -99;
      endVerdictText = null;
      set({ game, over: null, ending: null, comment: null, hint: null, message: null, threat: null, botNote: null, chat: null, precheck: null, rewards: null, flash: null, away: false, intro: Date.now(), lowTime: false, quiz: null });
      awayAt = null;
      if (game.clock) startTicker();
      useCelebrate.getState().setMuted(false);
      save(game);
      const greetFor = game.startedAt;
      void getOpponentRecords().then((recs) => {
        if (get().game?.startedAt !== greetFor) return;
        const last = opponentId ? recs[opponentId]?.last : undefined;
        say(last === 'win' ? 'greetRevenge' : last === 'loss' ? 'greetRematch' : 'greet');
      });
      // Sam opens Play Coach games; in a real game he stays out of it (the versus card says who you
      // play and with which colour).
      if (opts.coach)
        post({
          kind: 'info',
          ply: -1,
          text: [`Play Coach: I’m playing at about ${elo}. Ask for a hint, take a move back or check the threats whenever you like.`, colourLine(color, opponentById(opponentId)?.name, gamesDone)],
        });
      if (turnOf(startFen) !== color) void botMove();
      else {
        set({ phase: 'userTurn' });
        prefetch();
      }
    },

    userMove(m, force = false) {
      const { game, phase, quiz } = get();
      if (!game || phase !== 'userTurn') return false;
      // A quick question waiting for its answer: the board takes taps for it, not moves.
      if (quiz && !quiz.result) return false;
      const fen = currentFen(game);
      if (turnOf(fen) !== game.userColor) return false;
      const r = tryMove(fen, m);
      if (!r) return false;
      if (quiz) set({ quiz: null });
      if (!force && aidsOf(game).precheck) {
        const check = preMoveCheck(fen, r.move.lan);
        if (check) {
          const voiced = game.coach ? { ...check, ask: samVoice(check.ask), reveal: samVoice(check.reveal) } : check;
          set({ precheck: { move: m, uci: r.move.lan, check: voiced, revealed: false }, hint: null, threat: null });
          playSound('notify');
          return false;
        }
      }
      set({ precheck: null });
      getEngine().cancelAll('import');
      update((g) => {
        g.plies.push({ uci: r.move.lan, san: r.move.san, color: r.move.color, fenBefore: fen, fenAfter: r.fen, isUser: true });
        press(g, r.move.color as Color);
      });
      reactToUserMove(fen, r.fen, r.move);
      // Making a move declines the bot's draw offer (as on chess.com).
      if (get().game?.draws?.pending === 'bot') update((gg) => void (gg.draws = { ...gg.draws, pending: undefined }));
      // Types that react to your move (Tilter: it just lost material, net over the exchange).
      const tg = get().game!;
      const bot = other(tg.userColor);
      const botLast = tg.plies.slice(0, -1).reverse().find((p) => !p.isUser);
      const lost = netLoss(botLast?.fenBefore ?? fen, r.fen, bot);
      if (lost > 0 && tg.types?.length)
        for (const id of tg.types) {
          const change = quirkById(id)?.afterUserMove?.({ fen: r.fen, sans: tg.plies.map((p) => p.san), moveNo: Math.floor(tg.plies.length / 2) + 1, bot, me: tg.userColor, botLeftMs: Infinity, state: tg.qstate ?? {}, fromStart: tg.startFen === START_FEN, plan: planDraw(tg.startedAt) }, lost);
          if (change) update((gg) => void (gg.qstate = { ...gg.qstate, ...change }));
        }
      set({ hint: null, message: null, threat: null, botNote: null });
      void reviewUserMove(get().game!.plies.length - 1);
      return true;
    },

    confirmPrecheck() {
      const p = get().precheck;
      if (!p) return;
      set({ precheck: null });
      get().userMove(p.move, true);
    },

    dismissPrecheck() {
      set({ precheck: null });
    },

    revealPrecheck() {
      const p = get().precheck;
      if (p) set({ precheck: { ...p, revealed: true } });
    },

    continueGame() {
      if (get().phase !== 'paused') return;
      void botMove();
    },

    tryAgain() {
      const g = get().game;
      if (!g || get().phase !== 'paused' || !aidsOf(g).requests) return;
      const undone = g.plies[g.plies.length - 1];
      update((gg) => {
        gg.plies.pop();
        gg.takebacks++;
        if (gg.clock) {
          gg.clocks = gg.clocks?.slice(0, gg.plies.length);
          gg.clock = { ...gg.clock, turnStart: Date.now() };
        }
      });
      post({ kind: 'info', mood: 'thinking', text: [`Let’s try that again. ${undone.comment?.classification === 'blunder' ? 'Before you move, check what each of your pieces is attacked by.' : 'Look for a safer or stronger move.'}`] });
      set({
        phase: 'userTurn',
        message: `Let’s try that again. ${undone.comment?.classification === 'blunder' ? 'Before you move, check what each of your pieces is attacked by.' : 'Look for a safer or stronger move.'}`,
        comment: null,
      });
    },

    takeback() {
      const { game: g, phase } = get();
      if (!g || !['userTurn', 'paused', 'botThinking'].includes(phase) || !aidsOf(g).requests) return;
      const lastUserIdx = g.plies.map((p) => p.isUser).lastIndexOf(true);
      if (lastUserIdx < 0) return;
      token++;
      getEngine().cancelAll('play');
      const undone = g.plies[lastUserIdx];
      // A question about the position that's gone goes with it.
      if (get().quiz) set({ quiz: null });
      update((gg) => {
        gg.plies = gg.plies.slice(0, lastUserIdx);
        gg.takebacks++;
        if (gg.clock) {
          gg.clocks = gg.clocks?.slice(0, gg.plies.length);
          gg.clock = { ...gg.clock, turnStart: Date.now() };
        }
      });
      set({
        phase: 'userTurn',
        comment: null,
        hint: null,
        threat: null,
        botNote: null,
        precheck: null,
        message: explainTakeback(undone.comment, undone.fenBefore),
      });
      post({ kind: 'takeback', text: [explainTakeback(undone.comment, undone.fenBefore)] });
      say('takeback', 0.6);
      prefetch();
    },

    async requestHint() {
      const g = get().game;
      if (!g || get().phase !== 'userTurn' || !aidsOf(g).requests) return;
      const level = Math.min(3, (get().hint?.level ?? 0) + 1) as 1 | 2 | 3;
      const fen = currentFen(g);
      try {
        const a = await analyze(fen, 3);
        if (currentFen(get().game) !== fen) return;
        const h = getHint(fen, a.lines[0]?.pv ?? [], level);
        if (h) {
          set({ hint: h, message: null });
          post({ kind: 'hint', mood: 'thinking', text: [h.text] });
          update((gg) => {
            gg.hintsUsed++;
          });
        }
      } catch {
        /* cancelled */
      }
    },

    async requestThreat() {
      const g = get().game;
      if (!g || get().phase !== 'userTurn' || !aidsOf(g).requests) return;
      const fen = currentFen(g);
      const nf = nullMoveFen(fen);
      try {
        const a = nf ? await analyze(nf, 1, 10) : null;
        if (currentFen(get().game) !== fen) return;
        const th = describeThreat(fen, a);
        set({ threat: th, hint: null, message: null });
        post({ kind: 'threat', mood: 'thinking', text: [th.text] });
      } catch {
        /* cancelled */
      }
    },

    async requestExplain() {
      const g = get().game;
      if (!g || !['userTurn', 'paused', 'over'].includes(get().phase)) return;
      if (get().phase !== 'over' && !aidsOf(g).requests) return;
      const fen = currentFen(g);
      try {
        const a = await analyze(fen, 1);
        post({ kind: 'explain', mood: 'thinking', text: explainPosition(fen, a, g.userColor) });
      } catch {
        /* cancelled */
      }
    },

    async resign() {
      const g = get().game;
      // A finished game can't be resigned (a confirm left open when it ended does nothing).
      if (!g || get().phase === 'over') return;
      await endGame(g.userColor === 'w' ? '0-1' : '1-0', 'resignation');
    },

    offerDraw() {
      const g = get().game;
      if (!g || get().phase === 'over' || get().over || !canOfferDraw(g)) return;
      update((gg) => void (gg.draws = { ...gg.draws, pending: 'user', userAt: gg.plies.length }));
    },

    async acceptDraw() {
      const g = get().game;
      if (!g || get().phase === 'over' || get().over || g.draws?.pending !== 'bot') return;
      await endGame('1/2-1/2', 'agreement');
    },

    async quickMatch(tc, color) {
      // Pairing takes a moment, as online (1–2 s); a new seed is a new person near your rating.
      const at = Date.now();
      set({ pairing: { tc, at } });
      await sleep(PAIRING_MS[0] + Math.random() * (PAIRING_MS[1] - PAIRING_MS[0]));
      if (get().pairing?.at !== at) return;
      const stranger = strangerFor(newStrangerSeed(), getPlayerRating());
      set({ pairing: null });
      get().newGame(color, stranger.rating, undefined, undefined, { match: true, timeControl: tc, stranger });
    },

    answerQuiz(sq) {
      const q = get().quiz;
      if (!q || q.result) return;
      const ok = quizRight(q, sq);
      playSound(ok ? 'notify' : 'illegal');
      set({ quiz: { ...q, result: { ok, sq } } });
      update((gg) => void (gg.quiz = [...(gg.quiz ?? []), { kind: q.kind, ok }]));
    },

    skipQuiz() {
      const q = get().quiz;
      if (!q) return;
      set({ quiz: null });
      if (!q.result) update((gg) => void (gg.quiz = [...(gg.quiz ?? []), { kind: q.kind, ok: false, skipped: true }]));
    },

    cancelPairing() {
      set({ pairing: null });
    },

    declineDraw() {
      if (get().game?.draws?.pending === 'bot') update((gg) => void (gg.draws = { ...gg.draws, pending: undefined }));
    },

    async abandon() {
      const g = get().game;
      if (!g) return;
      if (g.plies.filter((p) => p.isUser).length < 3) {
        await db.current.delete('play');
        get().leaveGame();
        return;
      }
      await get().resign();
      get().leaveGame();
    },

    async abort() {
      const g = get().game;
      if (!g || get().over || !canAbort(g)) return;
      token++;
      getEngine().cancelAll('play');
      await db.current.delete('play');
      get().leaveGame();
    },
    leaveGame() {
      token++;
      getEngine().cancelAll('play');
      set({ game: null, phase: 'setup', over: null, ending: null, comment: null, hint: null, message: null, threat: null, botNote: null, chat: null, precheck: null, rewards: null, flash: null, away: false, intro: null, quiz: null });
      useCelebrate.getState().setMuted(false);
    },
  };
});

// Background chess.com analysis waits while a game is on the board.
setPlayActiveCheck(() => {
  const s = usePlay.getState();
  return !!s.game && s.phase !== 'over' && s.phase !== 'setup' && !s.away;
});

const PRINCIPLE_IDS = new Set(['king-walk', 'early-queen', 'same-piece-twice', 'flank-pawn', 'knight-rim', 'no-castle']);

function terminalScore(fen: string): Score {
  const info = gameOverInfo(fen);
  if (info?.reason === 'checkmate') return { type: 'mate', value: info.result === '1-0' ? 1 : -1 } as Score;
  return { type: 'cp', value: 0 };
}

export { other };

const SPECIAL_TEXT: Record<Special, string> = {
  brilliant: 'Brilliant move!! You gave something up on purpose — and it works. That takes real vision.',
  great: 'Great move! It was the only good move here, and you found it.',
};

/** Tactics that get a little celebration on the board. */
const FLASHY = new Set<TacticKey>(['royalForks', 'forks', 'skewers', 'discovered', 'pins', 'smotheredMates', 'backRankMates']);


/** Gentle coach: a kind word before explaining a costly move. */
const GENTLE_OPENERS = [
  'No worries — this happens to everyone.',
  "Ah, a small slip. Let’s look at it together.",
  'Easy to miss, this one.',
  "Don’t worry, that’s how we learn.",
  'Ooh, tricky spot. Here is what happened:',
];
const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

// While a game is on the board nothing pops over it: celebrations (toasts, confetti) are held
// back and dropped — what the game earned shows on the results sheet instead.
const PLAYING = new Set<Phase>(['userTurn', 'analyzing', 'botThinking', 'paused']);
usePlay.subscribe((s) => useCelebrate.getState().setHold(!!s.game && !s.away && PLAYING.has(s.phase)));
