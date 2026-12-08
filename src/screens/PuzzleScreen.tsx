import { useCallback, useEffect, useRef, useState } from 'react';
import { PuzzleDockWaiting, PuzzlePlayer, type PuzzleResult } from '../components/PuzzlePlayer';
import { usePuzzleSlide } from '../components/puzzleSlide';
import { Header, Spinner } from '../components/ui';
import type { PuzzleMode } from '../lib/nav';
import { recordAttempt, type AttemptOutcome } from '../lib/puzzles/record';
import { getRating } from '../lib/puzzles/rating';
import { nextPathSpec, nextPuzzle } from '../lib/puzzles/select';
import { fromLichess, type PuzzleSpec } from '../lib/puzzles/spec';
import { themeLabel } from '../lib/puzzles/themes';
import { addCoursePuzzle, checkChapters } from '../lib/course';
import { kvGet, kvSet } from '../lib/db';
import { useNav } from '../lib/nav';
import { useCelebrate } from '../lib/celebrate';
import { DRILLS_KEY } from './PracticeScreen';
import { ComboBanner } from '../components/PuzzleFx';
import { LiveCrest, LiveDots, LiveFlame, LivePathCard } from '../components/path/PathUI';
import { usePathTally } from '../components/path/usePathTally';
import { SkillStrip } from '../components/path/SkillStrip';
import type { PathSource } from '../lib/puzzles/path';
import { useSettings } from '../lib/settings';
import { useContext } from 'react';
import { PuzzleTimer } from '../components/PuzzleProgress';
import { dailyPick, dailyStreak, gamePuzzles, markDailySolved } from '../lib/puzzles/sources';
import { Flame, Swords, Trophy } from 'lucide-react';
import { loadRange } from '../lib/puzzles/data';
import { allGames } from '../lib/games';

const YOURS_KEY = 'yourPuzzlesDone';
/** The daily puzzle comes from this rating range (the same for everyone on a given day). */
export const DAILY_RANGE = [1000, 1500] as const;
const MODE_TITLE: Partial<Record<PuzzleMode['kind'], string>> = { rated: 'Puzzles', learn: 'Unrated puzzles', yours: 'Your games', dailyPuzzle: 'Daily Puzzle' };
/** Streak lengths that get a banner. */
const isMilestone = (n: number) => n === 3 || n === 5 || (n >= 10 && n % 5 === 0);

/** Endless rated or themed puzzle training. */
export function PuzzleScreen({ mode }: { mode: PuzzleMode }) {
  const theme = mode.kind === 'theme' || mode.kind === 'course' || mode.kind === 'drill' ? mode.theme : undefined;
  // Rated: the classic rated stream, course/drill sets, and Custom themes with its Rated switch on.
  // Everything else is unrated.
  const rated = mode.kind === 'rated' || mode.kind === 'course' || mode.kind === 'drill' || (mode.kind === 'theme' && !!mode.rated);
  const source = mode.kind === 'rated' ? 'rated' : rated ? 'theme' : 'learn';
  const yours = useRef<PuzzleSpec[] | null>(null);
  const [dailyDone, setDailyDone] = useState(false);
  // The Daily Puzzle: its streak, for the line in the coach card's footer (no toast over the board).
  const [dailyRun, setDailyRun] = useState<number | null>(null);
  const drill = mode.kind === 'drill' ? mode : null;
  const [drillSolved, setDrillSolved] = useState(0);
  const pop = useNav((n) => n.pop);
  const course = mode.kind === 'course' ? mode : null;
  const [solvedInStep, setSolvedInStep] = useState<number | null>(null);
  useEffect(() => {
    if (course) void kvGet<Record<string, number>>('coursePuzzles', {}).then((p) => setSolvedInStep(p[course.stepId] ?? 0));
  }, [course]);
  const [spec, setSpec] = useState<PuzzleSpec | null>(null);
  const [empty, setEmpty] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<AttemptOutcome | null>(null);
  const [n, setN] = useState(0);
  const [banner, setBanner] = useState<{ id: number; streak: number } | null>(null);
  // The Puzzle Path: the tally, moments and level-up after a solve (points, streak, Daily Solver).
  // The level card's Continue: the same as Next (round 10).
  const nextRef = useRef<(() => void) | null>(null);
  const pt = usePathTally({
    onContinue: () => nextRef.current?.(),
    onLanded: (a) => {
      // A streak banner, unless a streak moment just celebrated it.
      if (isMilestone(a.streak) && a.parts.some((p) => p.kind === 'base') && !a.moments.some((m) => m.kind === 'streak')) setBanner({ id: Date.now(), streak: a.streak });
    },
  });
  const { path, award } = pt;
  const difficulty = useSettings((st) => st.puzzleDifficulty) ?? 'standard';
  const showRating = useSettings((st) => st.puzzleShowRating) ?? true;
  // Which source the path scores this mode as (custom themes and learning earn nothing).
  const pathSource: PathSource = rated ? 'full' : mode.kind === 'yours' ? 'yours' : mode.kind === 'dailyPuzzle' ? 'dailyPuzzle' : 'none';

  /** The next puzzle for this mode (and your current rating). */
  const fetchNext = useCallback(async (): Promise<{ next: PuzzleSpec | null; rating: number }> => {
    const r = await getRating();
    let next: PuzzleSpec | null = null;
    if (mode.kind === 'yours') {
      // Your own games: the blunders you could have punished, not yet solved.
      if (!yours.current) {
        const done = new Set(await kvGet<string[]>(YOURS_KEY, []));
        yours.current = gamePuzzles(await allGames()).filter((x) => !done.has(x.id)).sort(() => Math.random() - 0.5);
      }
      next = yours.current.shift() ?? null;
    } else if (mode.kind === 'dailyPuzzle') {
      const p = dailyPick(await loadRange(DAILY_RANGE[0], DAILY_RANGE[1]));
      next = p ? { ...fromLichess(p), label: 'Daily Puzzle' } : null;
    } else if (mode.kind === 'rated') {
      // The rated stream follows the path's ladder, not your rating.
      next = await nextPathSpec(difficulty);
    } else {
      const offset = mode.kind === 'theme' ? (mode.difficulty ?? 0) : drill ? -150 : 0;
      const p = await nextPuzzle(theme, r.rating + offset);
      next = p ? fromLichess(p) : null;
    }
    return { next, rating: r.rating };
  }, [theme, drill, mode, difficulty]); // eslint-disable-line react-hooks/exhaustive-deps

  // Round 10 (4.5): the next puzzle is fetched while this one is solved, so Next slides it in
  // straight away; if it isn't ready yet, the solved board stays (dimmed) until it is.
  const prefetched = useRef<Promise<{ next: PuzzleSpec | null; rating: number }> | null>(null);
  const [waiting, setWaiting] = useState(false);
  const slide = usePuzzleSlide(n);
  const load = useCallback(async () => {
    const pending = prefetched.current ?? fetchNext();
    prefetched.current = null;
    const first = !specRef.current;
    // Dim only when the wait is real: a prefetched puzzle slides straight in, never dimmed.
    const slow = first ? undefined : setTimeout(() => setWaiting(true), 120);
    const { next, rating: r } = await pending;
    clearTimeout(slow);
    setRating(r);
    setWaiting(false);
    if (!first) slide.capture();
    pt.reset();
    setOutcome(null);
    setBanner(null);
    if (!next) {
      setSpec(null);
      setEmpty(true);
    } else {
      setSpec(next);
      setN((x) => x + 1);
    }
  }, [fetchNext]); // eslint-disable-line react-hooks/exhaustive-deps
  const specRef = useRef<PuzzleSpec | null>(null);
  specRef.current = spec;

  useEffect(() => {
    void load();
  }, [load]);

  const onFinish = async (r: PuzzleResult) => {
    if (!spec) return;
    if (pathSource !== 'none') pt.begin();
    const o = await recordAttempt(spec, r.success, r.hintsUsed, source, { seconds: r.seconds, correctMoves: r.correctMoves, path: pathSource });
    if (mode.kind === 'yours' && r.success) void kvGet<string[]>(YOURS_KEY, []).then((d) => kvSet(YOURS_KEY, [...d, spec.id].slice(-2000)));
    if (mode.kind === 'dailyPuzzle' && r.success) {
      const ds = await markDailySolved();
      setDailyDone(true);
      setDailyRun(dailyStreak(ds.solved));
    }
    if (course && r.success) {
      const n = await addCoursePuzzle(course.stepId);
      setSolvedInStep(n);
      if (n === course.count) void checkChapters();
    }
    if (drill && r.success) {
      const k = drillSolved + 1;
      setDrillSolved(k);
      if (k === drill.count) {
        const done = await kvGet<string[]>(DRILLS_KEY, []);
        await kvSet(DRILLS_KEY, [...done.filter((d) => d !== drill.doneKey), drill.doneKey].slice(-30));
        useCelebrate.getState().toast({ icon: 'target', title: 'Practice done!', text: `${drill.count} ${drill.label.toLowerCase()} puzzles solved.` });
      }
    }
    setOutcome(o);
    if (o.ratingAfter) setRating(o.ratingAfter);
    // The next puzzle, ready for Next (not when Next goes back instead).
    if (mode.kind !== 'dailyPuzzle' && !(drill && drillSolved + (r.success ? 1 : 0) >= drill.count)) prefetched.current = fetchNext();
    await pt.show(o.path, r.success, r.square, { fen: r.finalFen, hinted: r.hintsUsed > 0 });
  };


  const delta = outcome?.ratingAfter !== undefined && outcome.ratingBefore !== undefined ? outcome.ratingAfter - outcome.ratingBefore : null;
  const title = drill ? `${drill.label} · ${Math.min(drillSolved, drill.count)}/${drill.count}` : course ? `${course.label}${solvedInStep !== null ? ` · ${Math.min(solvedInStep, course.count)}/${course.count}` : ''}` : theme ? themeLabel(theme) : MODE_TITLE[mode.kind] ?? 'Puzzles';
  const streak = path?.streak ?? 0;
  const yoursEmpty = empty && mode.kind === 'yours';

  const peakChip = <span className="chip gap-1 bg-gold-300/50 text-stone-800 dark:bg-gold-500/25 dark:text-gold-300"><Trophy size={12} /> Highest rating</span>;
  return (
    <div className="flex h-full flex-col">
      <Header
        title={title}
        back
        leading={path && !yoursEmpty ? <LiveCrest size={32} onClick={pt.openPath} /> : undefined}
        right={
          // (Nothing to solve from your games: no crest, dots or flame crowding the title.)
          yoursEmpty ? undefined : (
            <div className="flex items-center gap-3 pr-2">
              {pathSource !== 'none' && <LiveDots />}
              <LiveFlame size={20} />
            </div>
          )
        }
      />
      <div ref={slide.root} className="mx-auto w-full max-w-xl flex-1 overflow-y-auto land:max-w-6xl">
        {yoursEmpty ? (
          <div className="flex flex-col items-center px-6 pt-12 pb-6 text-center" data-testid="yours-empty">
            <span className="flex h-14 w-14 items-center justify-center rounded-[12px] bg-hue-rose-100 text-hue-rose-700 dark:bg-hue-rose-900/40 dark:text-hue-rose-300">
              <Swords size={28} />
            </span>
            <p className="mt-4 max-w-xs text-item text-stone-600 dark:text-stone-300">No positions from your games yet — they appear once your games are analysed and your opponents slip.</p>
            <button
              className="btn-primary mt-5 w-full max-w-xs !py-3"
              onClick={() => {
                useSettings.getState().set({ playSide: 'characters' });
                useNav.getState().setTab('play');
              }}
            >
              Play a game
            </button>
            <button className="mt-3 text-body font-semibold text-stone-500 active:text-stone-800" onClick={pop}>
              Back to puzzles
            </button>
          </div>
        ) : (
          empty && <p className="p-6 text-center text-stone-500">You've done every puzzle in this set. Amazing!</p>
        )}
        {!spec && !empty && (
          // Loading the next puzzle: the dock stays, its buttons waiting (round 9).
          <div className="flex min-h-full flex-col">
            <div className="flex justify-center p-10">
              <Spinner />
            </div>
            <PuzzleDockWaiting />
          </div>
        )}
        {spec && (
          <PuzzlePlayer
            key={spec.id + n}
            spec={spec}
            dim={waiting}
            onFinish={onFinish}
            combo={streak}
            solvedStreak={streak}
            pathMode={pathSource !== 'none'}
            onBoard={pt.onBoard}
            onAgain={pt.reset}
            overlay={
              <>
                {banner && <ComboBanner key={banner.id} id={banner.id} streak={banner.streak} />}
                {/* A tap on the board during the tally finishes it. */}
                {pt.boardOverlay}
              </>
            }
            failOnWrong={rated}
            onNext={(nextRef.current = (drill && drillSolved >= drill.count) || (mode.kind === 'dailyPuzzle' && (dailyDone || outcome)) ? pop : () => void load())}
            nextLabel={drill && drillSolved >= drill.count ? 'Back to practice' : mode.kind === 'dailyPuzzle' ? 'Done' : course && solvedInStep !== null && solvedInStep >= course.count ? 'Keep practising' : 'Next puzzle'}
            progress={
              pathSource === 'none' ? (
                <PracticeCard />
              ) : path ? (
                <LivePathCard rating={showRating ? rating : null} ratingDelta={showRating ? delta : null} onTap={pt.active ? pt.tap : undefined} extra={pt.landed && spec ? <SkillStrip key={spec.id + n} themes={spec.themes} /> : undefined} />
              ) : null
            }
            footer={
              dailyRun !== null && mode.kind === 'dailyPuzzle' ? (
                <p className="mt-1.5 flex items-center gap-1 text-meta text-stone-500" data-testid="daily-footer">
                  <Flame size={13} className="shrink-0 text-[#f0861a]" fill="currentColor" />
                  {dailyRun > 1 ? `Daily streak ${dailyRun} · a new puzzle tomorrow` : 'Daily Puzzle solved · a new one tomorrow'}
                </p>
              ) : pathSource !== 'none' ? null : award?.streakLost && award.streakLost >= 3 ? (
                <p className="mt-1.5 text-meta text-stone-500">Streak of {award.streakLost} ended. Start a new one!</p>
              ) : outcome?.newPeak ? (
                <div className="mt-1.5 text-meta">{peakChip}</div>
              ) : null
            }
            badge={
              pathSource === 'none' ? null : award?.streakLost && award.streakLost >= 3 ? (
                <span className="text-meta text-stone-500">Streak of {award.streakLost} ended</span>
              ) : outcome?.newPeak ? (
                peakChip
              ) : null
            }
          />
        )}
      </div>
      {pt.panels}
    </div>
  );
}

/** Custom themes and unrated puzzles: you pick the difficulty, so no points (they could be farmed). */
function PracticeCard() {
  const timer = useContext(PuzzleTimer);
  return (
    <div className="flex items-center justify-between px-1 text-small text-stone-500" data-testid="practice-card">
      <span className="font-semibold">Practice · no points</span>
      {timer}
    </div>
  );
}
