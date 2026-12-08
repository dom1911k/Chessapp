import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Board } from './Board';
import { Spinner } from './ui';
import { CoachBubble } from './Coach';
import { useNav } from '../lib/nav';
import { tryMove, type MoveInput } from '../lib/chess/game';
import { classify, povScore, winPct } from '../lib/chess/evaluation';
import { explainKeyMove, getHint } from '../lib/coach';
import { Dock, DockButton, DockMain } from './Dock';
import { hintSteps, type Hint } from '../lib/coach/hints';
import { getEngine } from '../lib/engine';
import { playSound, playStep } from '../lib/sound';
import { MoveMark, SolveBurst, type SquareMark } from './PuzzleFx';
import { PuzzleTimer } from './PuzzleProgress';
import { solvePrompt, solvedPrompt } from '../lib/puzzles/level';
import { promptFor, WARM_UP_LINE } from '../lib/puzzles/prompts';
import { boardRing, type BoardRef } from '../lib/puzzles/tally';
import { sfx } from '../lib/sfx';
import { animate, buzz, reduced } from '../lib/motion';
import { analysisLimits } from '../lib/engine/speed';
import type { PuzzleSpec } from '../lib/puzzles/spec';
import { themeLabel } from '../lib/puzzles/themes';
import { Check, ChevronRight, Eye, Lightbulb, Microscope, RotateCcw, Timer, X } from 'lucide-react';

type State = 'intro' | 'solving' | 'wrong' | 'checking' | 'solved' | 'failed';

export interface PuzzleResult {
  success: boolean;
  hintsUsed: number;
  /** Seconds from the first possible move to the last correct one. */
  seconds: number;
  /** Correct moves you played (a hint solve earns this many points). */
  correctMoves: number;
  /** The square of your last move (the solved square, or the wrong move's). */
  square?: string;
  /** Solved: the final position (a checkmate gets the Checkmate and Winner pills). */
  finalFen?: string;
}

interface Props {
  spec: PuzzleSpec;
  /** Waiting for the next puzzle: the board and card dim (never a blank screen). */
  dim?: boolean;
  onFinish: (r: PuzzleResult) => void;
  onNext?: () => void;
  nextLabel?: string;
  /** Extra content under the coach bubble when finished (rating change…). */
  footer?: React.ReactNode;
  /** A short note at the right of the card's title row when finished ("Highest rating"): in path
   *  mode it goes there instead of a footer line, so the card keeps its height and the score row
   *  under it never moves (round 11). */
  badge?: React.ReactNode;
  /** The progression row (rating, bar, level) under the coach bubble. */
  progress?: React.ReactNode;
  /** Hold the solved square's ✓ this long (the points tally uses that corner first). */
  markDelayMs?: number;
  /** Puzzle Path: the tally owns the solved square (no confetti, no ✓/✗ here; a soft ring and
   * the chime as the move lands). */
  pathMode?: boolean;
  /** The board element and orientation, for the tally's chips. */
  onBoard?: (b: BoardRef) => void;
  /** "Again" after the puzzle: the screen clears what the last attempt left (tally, level-up). */
  onAgain?: () => void;
  /** Solved in how many puzzles in a row (for the coach's line). */
  solvedStreak?: number;
  /** Puzzle Rush: no hints or explanations, a wrong move ends the puzzle, auto-advance. */
  fast?: boolean;
  /** Puzzles solved in a row before this one: notes climb higher and the final burst gets bigger. */
  combo?: number;
  /** Extra layer over the board (streak banners…). */
  overlay?: React.ReactNode;
  /** Rated puzzles: the first wrong move ends the attempt (you can still retry to learn). */
  failOnWrong?: boolean;
}

export function PuzzlePlayer({ spec, onFinish, onNext, nextLabel = 'Next puzzle', footer, badge, progress, markDelayMs = 0, pathMode = false, onBoard, onAgain, solvedStreak = 0, fast = false, combo = 0, overlay, failOnWrong = false, dim = false }: Props) {
  const push = useNav((n) => n.push);
  const startFen = useMemo(() => (spec.setup ? tryMove(spec.fen, spec.setup)!.fen : spec.fen), [spec]);
  const userColor = startFen.split(' ')[1] as 'w' | 'b';
  const [fen, setFen] = useState(spec.setup ? spec.fen : startFen);
  const [idx, setIdx] = useState(0); // index into solution of the next expected user move
  const [state, setState] = useState<State>(spec.setup ? 'intro' : 'solving');
  const [last, setLast] = useState<{ from: string; to: string } | null>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const [hints, setHints] = useState(0);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const finished = useRef(false);
  const [mark, setMark] = useState<SquareMark | null>(null);
  const [burst, setBurst] = useState<{ id: number; sq: string } | null>(null);
  const [shake, setShake] = useState(0);
  const boardBox = useRef<HTMLDivElement>(null);
  // A wrong move gives the board a little shake.
  useEffect(() => {
    if (!shake) return;
    boardBox.current?.animate(
      [{ transform: 'none' }, { transform: 'translateX(-9px) rotate(-0.6deg)' }, { transform: 'translateX(8px) rotate(0.5deg)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }],
      { duration: 450, easing: 'ease-out' },
    );
  }, [shake]);
  const startedAt = useRef(spec.setup ? 0 : Date.now());
  const correct = useRef(0);
  // Live timer while solving; frozen once done.
  const [secs, setSecs] = useState(0);
  const [lightning, setLightning] = useState(false);
  useEffect(() => {
    if (state !== 'solving' && state !== 'wrong' && state !== 'checking') return;
    const t = setInterval(() => startedAt.current && setSecs(Math.floor((Date.now() - startedAt.current) / 1000)), 250);
    return () => clearInterval(t);
  }, [state]);
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__puzzle = spec;

  useEffect(() => {
    if (!spec.setup) return;
    const t = setTimeout(() => {
      setFen(startFen);
      setLast({ from: spec.setup!.slice(0, 2), to: spec.setup!.slice(2, 4) });
      setState('solving');
      startedAt.current = Date.now();
    }, fast ? 350 : 700);
    return () => clearTimeout(t);
  }, [spec, startFen]);

  const finish = (success: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const seconds = Math.round((Date.now() - (startedAt.current || Date.now())) / 1000);
    const userMoves = Math.ceil(spec.solution.length / 2);
    setLightning(success && !failed && hints === 0 && seconds > 0 && seconds <= 8 + 6 * (userMoves - 1));
    onFinish({ success: success && !failed, hintsUsed: hints, seconds, correctMoves: correct.current, square: lastSq.current, finalFen: success ? solvedFen() : undefined });
  };
  /** The position once the whole solution is on the board. */
  const solvedFen = () => {
    let f = startFen;
    for (const u of spec.solution) {
      const r = tryMove(f, u);
      if (!r) break;
      f = r.fen;
    }
    return f;
  };

  const lastSq = useRef<string | undefined>(undefined);
  const solvedFx = (sq: string) => {
    if (pathMode) {
      // chess.com: a soft white ring, the chime and a tick; the chips use the square next.
      if (boardBox.current) boardRing({ el: boardBox.current, orientation: userColor === 'w' ? 'white' : 'black' }, sq);
      sfx('correct');
      buzz(12);
      return;
    }
    setBurst({ id: Date.now(), sq });
    if (combo >= 2) playSound('combo');
    else sfx('correct');
  };
  useEffect(() => {
    if (boardBox.current) onBoard?.({ el: boardBox.current, orientation: userColor === 'w' ? 'white' : 'black' });
  }, [onBoard, userColor]);

  const advance = (afterFen: string, uci: string, nextIdx: number) => {
    setFen(afterFen);
    setLast({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
    setHint(null);
    const final = nextIdx >= spec.solution.length;
    lastSq.current = uci.slice(2, 4);
    if (!(pathMode && final)) setMark({ id: Date.now(), sq: uci.slice(2, 4), ok: true, stay: final });
    playStep(correct.current++ + Math.min(combo, 6));
    if (final) {
      solvedFx(uci.slice(2, 4));
      setState('solved');
      finish(true);
      if (fast) setTimeout(() => onNext?.(), 450);
      return;
    }
    // Opponent reply.
    const reply = spec.solution[nextIdx];
    setTimeout(() => {
      const r = tryMove(afterFen, reply);
      if (!r) return;
      setFen(r.fen);
      setLast({ from: reply.slice(0, 2), to: reply.slice(2, 4) });
      setIdx(nextIdx + 1);
    }, 450);
  };

  const onMove = (m: MoveInput): boolean => {
    if (state !== 'solving') return false;
    const r = tryMove(fen, m);
    if (!r) return false;
    const expected = spec.solution[idx];
    const uci = r.move.lan;
    const isLast = idx === spec.solution.length - 1;
    if (uci === expected || (isLast && r.move.san.endsWith('#'))) {
      advance(r.fen, uci, idx + 1);
      return true;
    }
    if (spec.acceptGoodAlternatives) {
      setFen(r.fen);
      setLast({ from: m.from, to: m.to });
      setState('checking');
      void checkAlternative(fen, uci, r.fen);
      return true;
    }
    wrong(r.fen, m);
    return true;
  };

  const wrong = (badFen: string, m: MoveInput) => {
    setFen(badFen);
    setLast({ from: m.from, to: m.to });
    setFailed(true);
    setState('wrong');
    lastSq.current = m.to;
    // Path mode: the tally shows the ✗, the red ring and the friendly "bonk".
    if (!pathMode) {
      sfx('fail');
      setMark({ id: Date.now(), sq: m.to, ok: false });
    }
    setShake((n) => n + 1);
    if (failOnWrong && !fast) finish(false);
    if (fast) {
      if (!finished.current) {
        finished.current = true;
        onFinish({ success: false, hintsUsed: 0, seconds: 0, correctMoves: correct.current });
      }
      setTimeout(() => onNext?.(), 700);
    }
  };

  const checkAlternative = async (beforeFen: string, uci: string, afterFen: string) => {
    try {
      const e = getEngine();
      const before = await e.analyze(beforeFen, { ...analysisLimits(), multipv: 3, owner: 'puzzle' });
      const after = await e.analyze(afterFen, { ...analysisLimits(), owner: 'puzzle' });
      const s0 = before.lines[0]?.score;
      const s1 = after.lines[0]?.score;
      if (s0 && s1) {
        const cls = classify(winPct(povScore(s0, userColor)), winPct(povScore(s1, userColor)), before.bestMove === uci);
        if (cls === 'best' || cls === 'good') {
          setNote('That works too. It’s just as good as the move I had in mind.');
          setMark({ id: Date.now(), sq: uci.slice(2, 4), ok: true, stay: true });
          solvedFx(uci.slice(2, 4));
          setState('solved');
          finish(true);
          return;
        }
      }
    } catch {
      /* fall through to wrong */
    }
    setFailed(true);
    setState('wrong');
  };

  /** What a wrong move left on the board (its red ✗, chips, the ring) goes with it. */
  const clearMarks = () => {
    setMark(null);
    boardBox.current?.querySelectorAll('.pp-mark,.pp-chip,.pp-ring').forEach((e) => e.remove());
  };

  const retry = () => {
    clearMarks();
    setFen(currentPuzzleFen());
    setLast(null);
    setState('solving');
  };

  // Position before the wrong move (replay the solution up to idx).
  const currentPuzzleFen = () => {
    let f = startFen;
    for (let i = 0; i < idx; i++) f = tryMove(f, spec.solution[i])!.fen;
    return f;
  };

  const showSolution = () => {
    clearMarks();
    setFailed(true);
    let f = currentPuzzleFen();
    const moves = spec.solution.slice(idx);
    setFen(f);
    setState('failed');
    finish(false);
    moves.forEach((u, i) => {
      setTimeout(() => {
        const r = tryMove(f, u);
        if (!r) return;
        f = r.fen;
        setFen(r.fen);
        setLast({ from: u.slice(0, 2), to: u.slice(2, 4) });
      }, 500 * (i + 1));
    });
  };

  const again = () => {
    onAgain?.();
    boardBox.current?.querySelectorAll('.pp-mark,.pp-chip,.pp-ring').forEach((e) => e.remove());
    setFailed(false); setHints(0); setHint(null); setMark(null); setBurst(null); setIdx(0); setFen(startFen); setLast(null); setWhy(false);
    startedAt.current = Date.now(); setSecs(0); setState('solving');
  };
  // The hint ladder: Hint 1/3 … 3/3, or 1/2 and 2/2 when the prompt already names the motif.
  const steps = hintSteps(spec.promptLevel);
  const hintLabel = hint ? `Hint ${Math.min(hints, steps.length)}/${steps.length}` : 'Hint';
  const askHint = () => {
    const level = steps[Math.min(hints, steps.length - 1)];
    const h = getHint(currentPuzzleFen(), spec.solution.slice(idx), level);
    if (h) {
      setHint(h);
      setHints((n) => n + 1);
    }
  };

  const explanation = useMemo(
    () => (state === 'solved' || state === 'failed' ? explainKeyMove(startFen, spec.solution[0], spec.solution) : null),
    [state, startFen, spec],
  );
  const done = state === 'solved' || state === 'failed';
  // Next shows muted for 500 ms after the solve, then turns green.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!done) return setArmed(false);
    if (reduced()) return setArmed(true);
    const t = setTimeout(() => setArmed(true), 500);
    return () => clearTimeout(t);
  }, [done]);
  const fmt = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const timer = (
    <span className={`flex items-center gap-1 text-small font-semibold tabular-nums ${done && lightning ? 'text-hue-sky-700 dark:text-hue-sky-300' : 'text-stone-500'}`} data-testid="puzzle-timer">
      <Timer size={13} /> {fmt(secs)}
    </span>
  );

  const side = userColor === 'w' ? 'White' : 'Black';
  const [why, setWhy] = useState(false);
  const clean = !failed && hints === 0;
  const tagMs = state === 'solved' ? markDelayMs : 0;
  const orientation = userColor === 'w' ? 'white' : 'black';

  const bubble = (() => {
    if (state === 'intro') return { head: 'Watch the move…', text: 'Your opponent moves first.', tone: 'neutral' as const };
    if (state === 'checking') return { head: 'Checking…', text: 'Let me look at that move.', tone: 'neutral' as const };
    if (state === 'solving')
      return {
        head: `${side} to move`,
        text: hint
          ? hint.text
          : spec.kind === 'mistake'
            ? `In your game you played ${spec.playedSan}. Find a better move.`
            : spec.promptLevel !== undefined
              ? // Puzzle Path: the clue fades as you climb (and a warm-up note after a bad run).
                [spec.warmUp ? WARM_UP_LINE : '', promptFor(spec.themes, spec.promptLevel, Math.ceil(spec.solution.length / 2)) ?? ''].filter(Boolean).join(' ') || 'No clues this time.'
              : solvePrompt(spec.themes, side, spec.id),
        tone: 'neutral' as const,
      };
    if (state === 'wrong') return { head: pathMode ? 'Incorrect' : 'Not quite', text: failOnWrong ? 'That isn’t it. Retry to learn it, or see the solution.' : 'That’s not the best move. Try again.', tone: 'bad' as const };
    if (state === 'failed') return { head: 'Solution', text: 'Watch how it goes — then it’s yours.', tone: 'bad' as const };
    if (pathMode && hints > 0 && !failed) return { head: 'Solved with a hint', text: note ?? solvedPrompt({ clean, lightning, streak: solvedStreak, seed: spec.id }), tone: 'hint' as const };
    return { head: 'Solved', text: note ?? solvedPrompt({ clean, lightning, streak: solvedStreak, seed: spec.id }), tone: 'good' as const };
  })();

  return (
    <div className="board-split flex min-h-full flex-col">
      <div className={`board-cell transition-opacity duration-200 ${dim ? 'opacity-50' : ''}`} data-slide="board">
        <div ref={boardBox} className="relative">
          {mark && <MoveMark key={`m${mark.id}`} mark={mark} orientation={orientation} delayMs={mark.stay ? tagMs : 0} />}
          {burst && <SolveBurst key={`b${burst.id}`} id={burst.id} sq={burst.sq} power={combo + 1} orientation={orientation} />}
          {overlay}
          <Board
            fen={fen}
            orientation={orientation}
            movable={state === 'solving' ? userColor : null}
            onMove={onMove}
            lastMove={last}
            arrows={state === 'solving' ? (hint?.arrows ?? []) : []}
            highlights={state === 'solving' ? (hint?.highlights ?? []) : []}
          />
        </div>
      </div>
      {fast ? (
        <>
          <div className="px-3 pt-2 text-center section-title !mb-0">
            {state === 'solving' ? `${side} to move` : state === 'wrong' ? 'Missed' : state === 'solved' ? 'Solved' : '…'}
          </div>
          {/* (Rush: the run strip, right under whose move it is.) */}
          {footer}
        </>
      ) : (
        <div className="space-y-2.5 px-3 pt-2.5">
          {/* Coach Sam: whose move, then the verdict. Steady height so nothing jumps: on the path the
              card is always the solved state's three lines tall (a two-line prompt, or the verdict
              plus a one-line "Why it works"), so the score row under it never moves (round 11). */}
          <div data-slide="card" className={`transition-opacity duration-200 ${dim ? 'opacity-50' : ''}`}>
          <CoachBubble
            key={pathMode ? 'coach' : bubble.head}
            round={pathMode}
            mood={bubble.tone === 'bad' ? 'concerned' : bubble.tone === 'neutral' && state !== 'solving' ? 'thinking' : 'happy'}
            className={`${pathMode ? 'min-h-[86px]' : 'min-h-[72px]'} !py-2.5 ${bubble.tone === 'good' && !pathMode ? '!ring-2 !ring-brand-500/50' : bubble.tone === 'bad' && !pathMode ? '!ring-2 !ring-danger-500/50' : ''}`}
          >
            {/* Path mode, chess.com style (round 10): the old message greys and lifts away as the
                new one fades in from grey in the same place. Never an empty card. */}
            <Crossfade k={`${bubble.head}|${bubble.text}`} enabled={pathMode}>
            <p className={`flex items-center gap-2 ${pathMode ? 'text-item font-bold' : 'font-semibold'}`}>
              {bubble.tone === 'good' ? (
                <span className={`flex items-center justify-center rounded-full bg-brand-500 text-white ${pathMode ? 'h-4 w-4' : 'h-5 w-5'}`}><Check size={pathMode ? 11 : 13} strokeWidth={3.5} /></span>
              ) : bubble.tone === 'bad' ? (
                <span className={`flex items-center justify-center rounded-full bg-danger-700 text-white ${pathMode ? 'h-4 w-4' : 'h-5 w-5'}`}><X size={pathMode ? 11 : 13} strokeWidth={3.5} /></span>
              ) : bubble.tone === 'hint' ? (
                <span data-art className="flex h-4 w-4 items-center justify-center rounded-full bg-[#f0a92c] text-caption leading-none font-extrabold text-white">!</span>
              ) : state === 'checking' ? (
                <Spinner className="!h-4 !w-4" />
              ) : (
                // Whose move: a filled 12 px swatch, radius 2, no checkbox ring. The card is light in both themes, so only the white swatch needs a hairline edge.
                <span data-testid="side-swatch" className={`mx-0.5 h-3 w-3 shrink-0 rounded-[2px] ${userColor === 'w' ? 'bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.4),0_1px_1px_rgba(0,0,0,0.15)]' : 'bg-[#312e2b]'}`} />
              )}
              <span className={bubble.tone === 'good' ? 'text-ok' : bubble.tone === 'bad' ? 'text-bad' : bubble.tone === 'hint' ? 'text-[#946a00]' : ''}>{bubble.head}</span>
              {hint && state === 'solving' && <span className="ml-auto text-meta font-semibold text-[#946a00]">{hintLabel}</span>}
              {done && badge ? <span className="ml-auto shrink-0 font-normal">{badge}</span> : null}
            </p>
            <p className="text-body text-stone-700">{bubble.text}</p>
            {done && explanation && <WhyLine text={explanation.text.join(' ')} open={why} onToggle={() => setWhy(!why)} lines={pathMode ? 1 : 2} />}
            {why && spec.kind === 'mistake' && spec.explanation?.length ? <p className="mt-1 text-small text-stone-500">In the game: {spec.explanation[0]}</p> : null}
            </Crossfade>
            {footer}
          </CoachBubble>
          </div>

          {/* Rating, bar and level, with the timer in the card's corner (on its own row without a card). */}
          {progress ? <PuzzleTimer.Provider value={timer}>{progress}</PuzzleTimer.Provider> : <div className="pl-1">{timer}</div>}
          <div className="flex flex-wrap justify-end gap-1">
            {spec.label && <span className="chip bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300">{spec.label}</span>}
            {done && spec.rating ? <span className="chip bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300">Puzzle {spec.rating}</span> : null}
            {done && spec.themes.filter((t) => themeLabel(t) !== t).slice(0, 3).map((t) => (
              <span key={t} className="chip bg-brand-100 text-brand-700 dark:bg-brand-700/30 dark:text-brand-100">{themeLabel(t)}</span>
            ))}
          </div>
        </div>
      )}
      {!fast && (
        <Dock sticky>
          {/* While the opponent's first move plays, Hint and Solution are already there (disabled),
              so the dock never goes blank between puzzles (round 9). */}
          {(state === 'solving' || state === 'intro') && (
            <>
              <DockButton label={hintLabel} icon={<Lightbulb size={22} />} primary disabled={state === 'intro' || hints >= steps.length} onClick={askHint} />
              <DockMain quiet disabled={state === 'intro'} onClick={showSolution}><Eye size={17} /> Solution</DockMain>
            </>
          )}
          {state === 'checking' && <DockMain disabled onClick={() => {}}>…</DockMain>}
          {state === 'wrong' && (
            <>
              <DockButton label="Solution" icon={<Eye size={22} />} onClick={showSolution} />
              {failOnWrong && onNext && <DockButton label="Skip" icon={<ChevronRight size={22} />} onClick={onNext} />}
              <DockMain onClick={retry}><RotateCcw size={17} /> Retry</DockMain>
            </>
          )}
          {done && (
            <>
              <DockButton label="Again" ariaLabel="Try the puzzle again" icon={<RotateCcw size={22} />} onClick={again} />
              <DockButton label="Analyse" ariaLabel="Analyse this position" icon={<Microscope size={22} />} onClick={() => push({ name: 'explore', fen: startFen, orientation, title: 'Puzzle analysis', line: spec.solution })} />
              {/* Next waits a moment after the solve (muted, then green): a double tap from the solving
                  move can't skip the reward (round 10). */}
              {onNext && (
                <DockMain onClick={() => armed && onNext()} chess={pathMode && armed} quiet={!armed} disabled={!armed} ariaLabel={nextLabel}>
                  {nextLabel} <ChevronRight size={18} strokeWidth={2.75} />
                </DockMain>
              )}
            </>
          )}
        </Dock>
      )}
    </div>
  );
}

/**
 * "Why it works ›" and the whole explanation, clamped by CSS to two lines (one in path mode, so the coach card keeps its height) (no cut mid-word). Only
 * when the clamp actually cuts is it a button that opens the rest.
 */
function WhyLine({ text, open, onToggle, lines = 2 }: { text: string; open: boolean; onToggle: () => void; lines?: 1 | 2 }) {
  const box = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && !open) setCut(el.scrollHeight > el.clientHeight + 1);
  }, [text, open]);
  const body = (
    <p ref={box} className={`mt-1 text-left text-small leading-snug text-stone-600 ${open ? '' : lines === 1 ? 'line-clamp-1' : 'line-clamp-2'}`} data-testid="why-line">
      <span className="font-semibold text-ok">Why it works{cut ? ' ›' : ''}</span> <span className="text-stone-500">{text}</span>
    </p>
  );
  return cut || open ? (
    <button className="hit-y-3 block w-full text-left" onClick={onToggle} aria-expanded={open} data-testid="why-toggle">
      {body}
    </button>
  ) : (
    body
  );
}

/** The puzzle dock while the next puzzle loads: Hint and Solution, disabled, so it never goes blank. */
export function PuzzleDockWaiting() {
  return (
    <Dock sticky>
      <DockButton label="Hint" icon={<Lightbulb size={22} />} primary disabled onClick={() => {}} />
      <DockMain quiet disabled onClick={() => {}}>
        <Eye size={17} /> Solution
      </DockMain>
    </Dock>
  );
}

/**
 * The coach card's words changing (round 10, chess.com): the old message stays until the new one
 * is there, then greys and lifts 8 px as it fades (150 ms) while the new one fades in from grey to
 * full (200 ms) in the same place. Off (or reduced motion): a plain swap.
 */
function Crossfade({ k, enabled, children }: { k: string; enabled: boolean; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const outEl = useRef<HTMLDivElement>(null);
  const last = useRef<{ k: string; node: ReactNode }>({ k, node: children });
  const [out, setOut] = useState<{ k: string; node: ReactNode } | null>(null);
  useLayoutEffect(() => {
    if (last.current.k !== k && enabled && !reduced()) {
      setOut(last.current);
      void animate(inner.current, [{ opacity: 0.25, filter: 'grayscale(1)' }, { opacity: 1, filter: 'grayscale(0)' }], { d: 200, delay: 40, e: 'ease-out' });
    }
    last.current = { k, node: children };
  });
  useLayoutEffect(() => {
    if (!out) return;
    let alive = true;
    void animate(outEl.current, [{ opacity: 1, transform: 'none', filter: 'grayscale(0)' }, { opacity: 0, transform: 'translateY(-8px)', filter: 'grayscale(1)' }], { d: 150, e: 'ease-out', fill: 'forwards' }).then(() => alive && setOut(null));
    return () => {
      alive = false;
    };
  }, [out]);
  return (
    <div className="relative" data-testid="coach-words">
      {out && (
        <div ref={outEl} aria-hidden className="pointer-events-none absolute inset-x-0 top-0" data-testid="coach-words-out">
          {out.node}
        </div>
      )}
      <div ref={inner}>{children}</div>
    </div>
  );
}
