#!/usr/bin/env node
// Screenshot harness (dev tooling): drives the app in Chromium and saves the screens that matter
// into .cache/screens/<label>/, at phone and tablet sizes, in dark and light.
//
//   npm run screens                     # label "latest", all sizes, both themes, every scenario
//   npm run screens -- before           # label "before"
//   npm run screens -- after --only=coached,review --sizes=390x844 --schemes=dark
//   npm run screens -- pre --seed=7 --sizes=390x844 --schemes=dark   # repeatable, for refactors
//   SCREENS_URL=http://localhost:5173 npm run screens   # use a dev server that's already running
//
// Scenarios: home, coached (versus intro, start, 1.e4, a selected piece, 2.Qh5, the pre-check,
// the coached mistake, game over, the board after the results, the ⋯ sheet), review (summary and a
// step), match (clocks: start, mid-game, low time, a premove, a flag), puzzle (hint, solution),
// rated (the Puzzle Path card, and after a solve's tally),
// promotion (Analysis), settings, collection, tabs (Puzzles, Learn, More, Cups).
// Puzzle path QA (opt-in, slow: --only=path, or by name): tally, levelup, tierup, moments, fail,
// warmup, prompts, hint, pathscreen, worlds, howpoints, hub, dailytally, rush. They put the path
// where they need it with the dev-only window.__path setter.
//
// Polish round 3 QA (opt-in: --only=polish3, or by name): versus-stamp, versus-handoff, end-badges,
// over-win-mid, over-win-levelup, over-loss-end, review-reveal-mid, review-reveal-end, step-brilliant,
// step-blunder, tabs-mid, push-mid, sheet-open, home-delta, path-hedges (frames caught mid-flight).
//
// Round 4 QA (opt-in: --only=round4, or by name): home-upnext (each Up next rule), more, puzzles-tab,
// summary-fix, fix-mode, fix-done, fix-skip, end-message, over-win-long, opponent-badges,
// badge-sheet, profile-cc, odo-zoom, insights-skills.
//
// Round 6 QA (in round4 too, or by name): colour-alternate, week-card, week-sheet, week-reduced,
// daily-short, history-filters, backup-card.
//
// Round 7 QA (in round4 too, or by name): play-coach-card, badges-new, home-characters, draw-offer,
// home-quick, quick-pairing, quick-game, quick-results, coach-explains, coach-question.
//
// Gotcha: the app is driven through dev-only store imports (/src/lib/store/play.ts, nav.ts,
// settings.ts). After editing files, restart the dev server: HMR adds ?t= to module URLs and the
// imports then return a different store instance than the app's.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { audit, found, report, SCALE } from './quality.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : def;
};
const label = args.find((x) => !x.startsWith('--')) ?? 'latest';
const ONLY = opt('only', '') ? opt('only', '').split(',') : null;
const SIZES = opt('sizes', '360x740,390x844,1280x800').split(',').map((s) => s.split('x').map(Number));
const SCHEMES = opt('schemes', 'dark,light').split(',');
// --seed=N makes Math.random repeatable in the page (bot moves, puzzle picks), so two runs of the
// same code can be compared pixel for pixel (e.g. before and after a refactor).
const SEED = opt('seed', '');
const PORT = Number(opt('port', '5181'));
const OUT = join(process.cwd(), '.cache', 'screens', label);
const want = (k) => !ONLY || ONLY.includes(k);

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm install (it is a devDependency).');
  process.exit(1);
}
try {
  const b = await chromium.launch();
  await b.close();
} catch (e) {
  console.error(`Chromium is not available for Playwright (${String(e.message).split('\n')[0]}).\nInstall it with: npx playwright install chromium`);
  process.exit(1);
}

// ---- Dev server ----
let server = null;
const BASE = process.env.SCREENS_URL ?? `http://localhost:${PORT}`;
const up = async () => fetch(BASE).then((r) => r.ok).catch(() => false);
if (!process.env.SCREENS_URL) {
  server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: process.platform !== 'win32' });
  for (let i = 0; i < 120 && !(await up()); i++) await sleep(500);
  if (!(await up())) fail(`The dev server did not start on ${BASE}.`);
}
const stop = () => {
  if (!server) return;
  try {
    process.kill(-server.pid);
  } catch {
    server.kill();
  }
};
process.on('exit', stop);
process.on('SIGINT', () => (stop(), process.exit(130)));

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function fail(msg) {
  console.error(msg);
  stop();
  process.exit(1);
}

// ---- Helpers (run in the page) ----
const store = (p) =>
  p.evaluate(async () => {
    const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
    window.__play = (await import(find('/src/lib/store/play.ts'))).usePlay;
    window.__nav = (await import(find('/src/lib/nav.ts'))).useNav;
    window.__settings = (await import(find('/src/lib/settings.ts'))).useSettings;
  });
const phase = async (p) => {
  if (!(await p.evaluate(() => !!window.__play))) await store(p);
  return p.evaluate(() => ({ phase: window.__play.getState().phase, pre: !!window.__play.getState().precheck }));
};
async function waitFor(p, phases, ms = 90000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await phase(p);
    if (phases.includes(s.phase) || (phases.includes('precheck') && s.pre)) return s;
    await p.waitForTimeout(250);
  }
  throw new Error(`timed out waiting for ${phases.join('/')}`);
}
const move = (p, from, to) => p.evaluate(([from, to]) => window.__play.getState().userMove({ from, to }), [from, to]);
const legal = (p, from, to) =>
  p.evaluate(([from, to]) => {
    const g = window.__play.getState().game;
    if (!g) return false;
    const fen = g.plies.length ? g.plies[g.plies.length - 1].fenAfter : g.startFen;
    const rows = fen.split(' ')[0].split('/');
    const at = (sq) => {
      const f = sq.charCodeAt(0) - 97;
      let c = 0;
      for (const ch of rows[8 - Number(sq[1])]) {
        if (/\d/.test(ch)) c += Number(ch);
        else if (c++ === f) return ch;
      }
      return null;
    };
    // Cheap pre-filter: a piece of ours on `from`, nothing of ours on `to` (the store validates the rest).
    const mine = (ch) => ch && (g.userColor === 'w' ? ch === ch.toUpperCase() : ch === ch.toLowerCase());
    return mine(at(from)) && !mine(at(to));
  }, [from, to]);
async function tap(p, sq, orientation = 'white') {
  const box = await p.evaluate(() => {
    const el = [...document.querySelectorAll('div.touch-none.select-none')].filter((e) => e.getBoundingClientRect().width > 200 && e.offsetParent).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width };
  });
  const f = sq.charCodeAt(0) - 97;
  const rk = Number(sq[1]) - 1;
  const col = orientation === 'white' ? f : 7 - f;
  const row = orientation === 'white' ? 7 - rk : rk;
  await p.mouse.click(box.x + ((col + 0.5) * box.w) / 8, box.y + ((row + 0.5) * box.w) / 8);
}
async function skipReveal(p) {
  await p.waitForTimeout(2500);
  const t = p.locator('text=Tap to skip');
  if (await t.count()) await t.first().click().catch(() => {});
  await p.waitForTimeout(1500);
}

// Vite optimises dependencies the first time each part of the app loads, and reloads the page
// when it does: walk through a game, a puzzle and Analysis once so that settles before the run.
{
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto(BASE);
  await p.waitForTimeout(6000);
  await p.reload();
  await p.waitForTimeout(3000);
  try {
    const skip = p.locator('button:has-text("Skip")');
    if (await skip.count()) await skip.first().click();
    await store(p);
    await p.getByRole('button', { name: 'Play', exact: true }).click();
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.evaluate(() => window.__play.getState().abandon?.());
    for (const sc of [{ name: 'puzzle', mode: { kind: 'learn' } }, { name: 'explore', fen: '4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', orientation: 'white', title: 'Analysis' }, { name: 'collection' }]) {
      await store(p);
      await p.evaluate((sc) => window.__nav.getState().push(sc), sc);
      await p.waitForTimeout(2500);
    }
  } catch {
    /* a reload during the warm-up is exactly what it is for */
  }
  await p.waitForTimeout(2000);
  await b.close();
}

// ---- One run: a fresh profile at one size and theme ----
async function run([W, H], scheme) {
  const tag = `${W}x${H}-${scheme}`;
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: W < 700, hasTouch: true, colorScheme: scheme });
  // The store imports find modules by their resource-timing entries; the default buffer (250) fills
  // up in dev mode, after which later modules (the Cups store…) can't be found.
  await ctx.addInitScript(() => performance.setResourceTimingBufferSize?.(20000));
  if (SEED)
    await ctx.addInitScript((seed) => {
      let a = Number(seed) >>> 0 || 1;
      Math.random = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }, SEED);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => {
    // A page wider than the screen can be panned sideways on a phone (and a later scrollIntoView
    // shifts every screen after it): report it like a page error.
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) errors.push(`${name}: page ${wide}px wider than the screen`);
    await p.screenshot({ path: join(OUT, `${tag}-${name}.png`) });
    // Round 11: the quality sweep (cut text, off-scale type, contrast, small targets) on phones.
    if (W < 700) for (const f of await p.evaluate(audit, SCALE).catch(() => [])) found.push({ tag, scene: name, ...f });
    process.stdout.write('.');
  };
  const push = (sc) => p.evaluate((sc) => window.__nav.getState().push(sc), sc);
  const home = () => p.evaluate(() => window.__nav.getState().setTab('play'));

  await p.goto(BASE);
  await p.waitForTimeout(3500);
  const skip = p.locator('button:has-text("Skip")');
  if (await skip.count()) {
    await skip.first().click();
    await p.waitForTimeout(500);
  }
  await store(p);
  // Round 7: character games are real games (no help); untimed here unless a scene sets a clock.
  await p.evaluate((scheme) => window.__settings.getState().set({ theme: scheme, coachStyle: 'detailed', coachLevel: 'full', charTimeControl: '', playSide: 'characters' }), scheme);
  await p.waitForTimeout(600);

  if (want('home')) await shot('home');

  let gameId = 0;
  let blunderPly = -1;
  if (want('coached') || want('review')) {
    // Round 7: the coached game is a Play Coach game against Sam.
    await p.locator('[data-testid="play-coach-button"]').click();
    await p.waitForTimeout(700);
    if (want('coached')) await shot('versus');
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn']);
    await p.waitForTimeout(600);
    if (want('coached')) await shot('coached-start');
    await move(p, 'e2', 'e4');
    let s = await waitFor(p, ['userTurn', 'paused']);
    if (s.phase === 'paused') {
      await p.evaluate(() => window.__play.getState().continueGame());
      await waitFor(p, ['userTurn']);
    }
    await p.waitForTimeout(500);
    if (want('coached')) await shot('coached-e4');
    await tap(p, 'g1');
    await p.waitForTimeout(350);
    if (want('coached')) await shot('coached-selected');
    await tap(p, 'g1');
    await move(p, 'd1', 'h5');
    s = await waitFor(p, ['userTurn', 'paused', 'precheck']);
    if (s.pre) {
      await p.evaluate(() => window.__play.getState().confirmPrecheck());
      s = await waitFor(p, ['userTurn', 'paused']);
    }
    await p.waitForTimeout(800);
    if (want('coached')) await shot('coached-qh5');
    if (s.phase === 'paused') {
      await p.evaluate(() => window.__play.getState().continueGame());
      await waitFor(p, ['userTurn']);
    }
    for (const [f, t] of [['h5', 'h6'], ['h5', 'f7'], ['h5', 'g6'], ['h5', 'h7'], ['h5', 'g5'], ['h5', 'e5']]) {
      if (!(await legal(p, f, t))) continue;
      if (await move(p, f, t)) break;
      if ((await phase(p)).pre) break;
    }
    s = await waitFor(p, ['userTurn', 'paused', 'precheck', 'over']);
    if (s.pre) {
      await p.waitForTimeout(500);
      if (want('coached')) await shot('coached-precheck');
      await p.evaluate(() => window.__play.getState().confirmPrecheck());
      s = await waitFor(p, ['userTurn', 'paused', 'over']);
    }
    blunderPly = await p.evaluate(() => window.__play.getState().game.plies.length - 1);
    if (s.phase === 'paused') {
      await p.waitForTimeout(2500);
      if (want('coached')) await shot('coached-mistake');
    }
    await p.evaluate(() => window.__play.getState().resign());
    await waitFor(p, ['over']);
    gameId = await p.evaluate(() => window.__play.getState().over?.gameId ?? 0);
    await skipReveal(p);
    if (want('coached')) await shot('game-over');
    const close = p.locator('[data-testid="results-sheet"] button[aria-label="Close"]');
    if (await close.count()) await close.first().click();
    await p.waitForTimeout(800);
    // Round 11: the game dock (game over: Rematch, Game Review) keeps its own bottom padding next to
    // the safe-area inset.
    const dockPad = await p.evaluate(() => { const e = document.querySelector('[data-testid="game-actions"]'); return e ? parseFloat(getComputedStyle(e).paddingBottom) : null; });
    if (!(dockPad >= 6)) errors.push(`after-results: the game dock's bottom padding is ${dockPad}px`);
    if (want('coached')) await shot('after-results');
    const more = p.locator('button[aria-label="More options"]');
    if (want('coached') && (await more.count())) {
      await more.first().click();
      await p.waitForTimeout(500);
      await shot('over-menu');
      await p.mouse.click(W / 2, 20);
      await p.waitForTimeout(400);
    }
  }

  if (want('review') && gameId) {
    await push({ name: 'report', gameId });
    await p.waitForTimeout(2500);
    // Round 11: the review bar keeps its own bottom padding next to the safe-area inset.
    const barPad = await p.evaluate(() => { const e = document.querySelector('[data-testid="review-startbar"]'); return e ? parseFloat(getComputedStyle(e).paddingBottom) : null; });
    if (barPad !== null && !(barPad >= 8)) errors.push(`review-summary: the review bar's bottom padding is ${barPad}px`);
    await shot('review-summary');
    await home();
    await push({ name: 'review', gameId, ply: blunderPly });
    await p.waitForTimeout(2000);
    const seen = p.locator('[data-testid="show-my-move"]');
    if (await seen.count()) {
      await seen.click();
      await p.waitForTimeout(600);
    }
    await shot('review-step');
    await home();
  }

  if (want('match')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    // Round 7: a game against a character is a real game; this one with a 10-minute clock.
    await p.evaluate(() => window.__settings.getState().set({ charTimeControl: '600+0' }));
    await p.waitForTimeout(600);
    await p.getByRole('button', { name: 'Play', exact: true }).click();
    await p.waitForTimeout(500);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn']);
    await p.waitForTimeout(600);
    await shot('match-start');
    for (const [f, t] of [['e2', 'e4'], ['g1', 'f3']]) {
      if (await legal(p, f, t)) await move(p, f, t);
      await waitFor(p, ['userTurn']);
    }
    await p.waitForTimeout(500);
    await shot('match-mid');
    // A premove: play, then queue the next move while the bot thinks.
    if (await legal(p, 'f1', 'c4')) await move(p, 'f1', 'c4');
    else if (await legal(p, 'b1', 'c3')) await move(p, 'b1', 'c3');
    await waitFor(p, ['analyzing', 'botThinking', 'userTurn']);
    await tap(p, 'd2');
    await p.waitForTimeout(150);
    await tap(p, 'd3');
    await p.waitForTimeout(300);
    await shot('match-premove');
    await waitFor(p, ['userTurn']);
    await p.waitForTimeout(800);
    // Low time on your clock, then a flag.
    await p.evaluate(() => {
      const s = window.__play.getState();
      const g = s.game;
      window.__play.setState({ game: { ...g, clock: { ...g.clock, [g.userColor]: 14000, turnStart: Date.now() } } });
    });
    await p.waitForTimeout(700);
    await shot('match-lowtime');
    await p.evaluate(() => {
      const g = window.__play.getState().game;
      window.__play.setState({ game: { ...g, clock: { ...g.clock, [g.userColor]: 300, turnStart: Date.now() } } });
    });
    await waitFor(p, ['over']);
    await skipReveal(p);
    await shot('match-flag');
    await p.evaluate(() => window.__play.getState().closeRewards?.());
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ charTimeControl: '' }));
  }

  if (want('puzzle')) {
    await push({ name: 'puzzle', mode: { kind: 'learn' } });
    await p.waitForTimeout(3500);
    const hint = p.getByRole('button', { name: /^Hint/ });
    if (await hint.count()) {
      await hint.first().click();
      await p.waitForTimeout(700);
    }
    await shot('puzzle-hint');
    const sol = p.getByRole('button', { name: /Solution/ });
    if (await sol.count()) {
      await sol.first().click();
      await p.waitForTimeout(2500);
    }
    await shot('puzzle-solution');
    await home();
  }

  if (want('rated')) {
    // The Puzzle Path: a rated puzzle with the path card, then after the tally (points saved first).
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    await shot('puzzle-rated');
    const plan = await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const { tryMove } = await import(find('/src/lib/chess/game.ts'));
      const s = window.__puzzle;
      if (!s) return null;
      return { sol: s.solution, side: (s.setup ? tryMove(s.fen, s.setup).fen : s.fen).split(' ')[1] };
    });
    if (plan) {
      const o = plan.side === 'w' ? 'white' : 'black';
      for (let i = 0; i < plan.sol.length; i += 2) {
        await tap(p, plan.sol[i].slice(0, 2), o);
        await p.waitForTimeout(250);
        await tap(p, plan.sol[i].slice(2, 4), o);
        if (plan.sol[i].length === 5) {
          await p.waitForTimeout(400);
          await tap(p, plan.sol[i].slice(2, 4), o);
        }
        await p.waitForTimeout(i + 2 < plan.sol.length ? 1600 : 7000);
      }
      await shot('puzzle-rated-solved');
    }
    await home();
  }

  // ---- Puzzle path QA (opt-in: --only=path, or any of these names) ----
  const P = (k) => !!ONLY && (ONLY.includes(k) || ONLY.includes('path'));
  /** Put the path anywhere: a fresh state plus the patch; `at: [board, level, offset]` sets the points, `seenAt` the last-seen. */
  const setPath = (patch) =>
    p.evaluate(async (patch) => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const db = await import(find('/src/lib/db.ts'));
      const path = await import(find('/src/lib/puzzles/path.ts'));
      const T = db.today();
      const o = JSON.parse(patch.replaceAll('TODAY', T).replaceAll('YESTERDAY', path.prevDay(T)));
      if (o.at) {
        o.points = path.pointsAtLevel(o.at[0], o.at[1]) + (o.at[2] ?? 0);
        o.seen = o.seen ?? o.points;
        delete o.at;
      }
      if (o.seenAt) {
        o.seen = path.pointsAtLevel(o.seenAt[0], o.seenAt[1]) + (o.seenAt[2] ?? 0);
        delete o.seenAt;
      }
      await window.__path({ ...path.newPathState(null), ladderStart: 650, ...o });
    }, JSON.stringify(patch));
  /** Solve the open puzzle by tapping its moves (or play one wrong move). Resolves when the last move is in. */
  const solveOpen = async ({ wrong = false } = {}) => {
    const plan = await p.evaluate(async (wrong) => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const { tryMove } = await import(find('/src/lib/chess/game.ts'));
      const s = window.__puzzle;
      if (!s) return null;
      const fen = s.setup ? tryMove(s.fen, s.setup).fen : s.fen;
      const side = fen.split(' ')[1];
      if (!wrong) return { moves: s.solution.filter((_, i) => i % 2 === 0), side };
      const F = 'abcdefgh';
      for (const a of F) for (let r = 1; r <= 8; r++) for (const b of F) for (let q = 1; q <= 8; q++) {
        const u = `${a}${r}${b}${q}`;
        const m = u !== s.solution[0].slice(0, 4) && tryMove(fen, u);
        if (m && !m.move.promotion) return { moves: [u], side };
      }
      return null;
    }, wrong);
    if (!plan) return false;
    const o = plan.side === 'w' ? 'white' : 'black';
    for (const [i, u] of plan.moves.entries()) {
      await tap(p, u.slice(0, 2), o);
      await p.waitForTimeout(250);
      await tap(p, u.slice(2, 4), o);
      if (u.length === 5) {
        await p.waitForTimeout(400);
        await tap(p, u.slice(2, 4), o);
      }
      if (i < plan.moves.length - 1) await p.waitForTimeout(1600);
    }
    return true;
  };
  /** Screenshots at times (ms) after `t0`. */
  const shotsAt = async (t0, list) => {
    for (const [ms, name] of list) {
      const wait = t0 + ms - Date.now();
      if (wait > 0) await p.waitForTimeout(wait);
      await shot(name);
    }
  };
  const rated = async (patch, list, opts = {}) => {
    await setPath(patch);
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    if (opts.hint) {
      const h = p.getByRole('button', { name: /^Hint/ });
      if (await h.count()) await h.first().click();
      await p.waitForTimeout(800);
    }
    if (opts.before) await shot(opts.before);
    if (await solveOpen({ wrong: opts.wrong })) await shotsAt(Date.now(), list);
    await home();
    await p.waitForTimeout(400);
  };
  if (P('tally')) await rated({ at: [0, 3, 0], streak: 2 }, [[1850, 'path-tally-impact'], [2450, 'path-tally-orb'], [5200, 'path-tally-done']]);
  if (P('levelup')) await rated({ at: [0, 5, -5] }, [[4700, 'path-levelup-open'], [5850, 'path-levelup-hop'], [7600, 'path-levelup-overlay']]);
  if (P('tierup')) await rated({ at: [1, 1, -5] }, [[5800, 'path-tierup-clouds'], [8000, 'path-tierup-overlay'], [10000, 'path-tierup-card']]);
  // ---- Round 8: the level-up gets out of your way ----
  /** On a puzzle screen: the dock sits on the bottom edge. */
  const dockCheck = async (name) => {
    const r = await p.evaluate(() => {
      const d = [...document.querySelectorAll('[data-dock]')].pop();
      if (!d) return null;
      const b = d.getBoundingClientRect();
      const pn = document.querySelector('[data-testid="level-panel"]')?.getBoundingClientRect();
      return { bottom: Math.round(b.bottom), top: Math.round(b.top), vh: innerHeight, panel: pn ? Math.round(pn.bottom) : null };
    });
    if (!r) return errors.push(`${name}: no dock`);
    if (Math.abs(r.bottom - r.vh) > 1) errors.push(`${name}: the dock ends at ${r.bottom}px, the screen at ${r.vh}px`);
    if (r.panel !== null && r.panel > r.top + 1) errors.push(`${name}: the level-up panel (bottom ${r.panel}px) covers the dock (top ${r.top}px)`);
  };
  /** Solve a rated puzzle into a level-up; resolves when its panel is up (null if it never came). */
  const intoLevelUp = async (patch, name) => {
    await setPath(patch);
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    await dockCheck(`${name} (puzzle)`);
    if (!(await solveOpen())) return null;
    const ok = await p.waitForSelector('[data-testid="level-panel"]', { timeout: 15000 }).then(() => true).catch(() => false);
    if (!ok) errors.push(`${name}: no level-up after the solve`);
    return ok ? Date.now() : null;
  };
  const levelGone = () => p.evaluate(() => !document.querySelector('[data-testid="level-panel"]') && !document.querySelector('[data-testid="level-overlay"]'));
  // ---- Round 9, Phase 0 ----
  if (P('levelup-badge-hold')) {
    // "You Completed Level N!" at full opacity (its own and the overlay's) for 1.2 s or more before
    // the close begins: sampled every 60 ms from the solve to the close.
    if (await intoLevelUp({ at: [0, 5, -5] }, 'levelup-badge-hold')) {
      const samples = await p.evaluate(async () => {
        const out = [];
        const t0 = performance.now();
        while (performance.now() - t0 < 9000) {
          const el = document.querySelector('[data-testid="level-text"]');
          if (!el) {
            out.push([Math.round(performance.now() - t0), -1]);
            break;
          }
          let o = 1;
          for (let e = el; e && e !== document.body; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
          out.push([Math.round(performance.now() - t0), +o.toFixed(3)]);
          await new Promise((r) => setTimeout(r, 60));
        }
        return out;
      });
      let best = 0;
      let run = null;
      for (const [t, o] of samples) {
        if (o >= 0.99) {
          run ??= t;
          best = Math.max(best, t - run);
        } else run = null;
      }
      if (best < 1200) errors.push(`levelup-badge-hold: the level text held at full opacity for ${best} ms`);
      console.log(`  levelup-badge-hold: full opacity for ${best} ms`);
    }
    await home();
    if (await intoLevelUp({ at: [0, 5, -5] }, 'levelup-badge-hold')) {
      await p.waitForSelector('[data-testid="level-text"]', { timeout: 9000 }).catch(() => {});
      await p.waitForFunction(() => Number(getComputedStyle(document.querySelector('[data-testid="level-text"]')).opacity) > 0.99, null, { timeout: 9000 }).catch(() => {});
      await p.waitForTimeout(500);
      await shot('levelup-badge-hold');
    }
    await home();
  }
  if (P('levelup-closing')) {
    // Mid-slide (about half of its 240 ms): the panel goes down behind the dock's edge.
    if (await intoLevelUp({ at: [0, 5, -5] }, 'levelup-closing')) {
      await p.waitForFunction(() => Number(getComputedStyle(document.querySelector('[data-testid="level-text"]') ?? document.body).opacity) > 0.99, null, { timeout: 9000 }).catch(() => {});
      await p.locator('[data-testid="levelup-close"]').click({ timeout: 3000 }).catch(() => errors.push('levelup-closing: no tap layer'));
      // Freeze the slide about halfway down for the picture (a screenshot takes longer than the
      // slide's 240 ms): everything paused the moment it starts, the panel's slide set to 45 ms in.
      await p.evaluate(async () => {
        const t = performance.now();
        let a = null;
        while (!a && performance.now() - t < 2000) {
          a = document.querySelector('[data-testid="level-panel"]')?.getAnimations().find((x) => String(x.effect?.getKeyframes?.()?.at(-1)?.transform ?? '').includes('105%'));
          if (!a) await new Promise((r) => requestAnimationFrame(r));
        }
        document.getAnimations().forEach((x) => x.pause());
        if (a) a.currentTime = 45;
      });
      const r = await p.evaluate(() => {
        const d = [...document.querySelectorAll('[data-dock]')].pop()?.getBoundingClientRect();
        const c = document.querySelector('[data-testid="level-clip"]')?.getBoundingClientRect();
        const pn = document.querySelector('[data-testid="level-panel"]')?.getBoundingClientRect();
        return d && c && pn ? { dock: Math.round(d.top), clip: Math.round(c.bottom), panel: Math.round(pn.bottom) } : null;
      });
      if (!r) errors.push('levelup-closing: the panel was already gone 110 ms in');
      else {
        if (r.clip > r.dock + 1) errors.push(`levelup-closing: the clip ends at ${r.clip}px, below the dock's top (${r.dock}px)`);
        if (r.panel <= r.dock) errors.push(`levelup-closing: the panel isn't mid-slide (${JSON.stringify(r)})`);
      }
      await shot('levelup-closing');
      await p.evaluate(() => document.getAnimations().forEach((a) => a.play()));
    }
    await home();
  }
  if (P('path-levelup-closed-tap')) {
    if (await intoLevelUp({ at: [0, 5, -5] }, 'path-levelup-closed-tap')) {
      // 1 s into the walk: a tap on the board closes it; the solved board and the coach card are back.
      await p.waitForTimeout(1000);
      await dockCheck('path-levelup-closed-tap (open)');
      await p.locator('[data-testid="levelup-close"]').click({ timeout: 3000 }).catch(() => errors.push('path-levelup-closed-tap: no tap layer over the board'));
      await p.waitForTimeout(900);
      if (!(await levelGone())) errors.push('path-levelup-closed-tap: the level-up still shows after a tap on the board');
      await shot('path-levelup-closed-tap');
    }
    await home();
  }
  if (P('path-levelup-closed-auto')) {
    const t0 = await intoLevelUp({ at: [0, 5, -5] }, 'path-levelup-closed-auto');
    if (t0) {
      await p.waitForFunction(() => !document.querySelector('[data-testid="level-panel"]'), null, { timeout: 12000 }).catch(() => {});
      const took = Date.now() - t0;
      if (!(await levelGone()) || took > 7000) errors.push(`path-levelup-closed-auto: closed itself after ${took} ms (${(await levelGone()) ? 'closed' : 'still open'})`);
      await p.waitForTimeout(400);
      await shot('path-levelup-closed-auto');
    }
    await home();
  }
  if (P('path-levelup-seepath')) {
    if (await intoLevelUp({ at: [0, 5, -5] }, 'path-levelup-seepath')) {
      await p.waitForTimeout(1600);
      const pill = await p.locator('[data-testid="levelup-seepath"]').boundingBox();
      if (!pill || pill.height < 44) errors.push(`path-levelup-seepath: the pill's tap target is ${JSON.stringify(pill)}`);
      await shot('path-levelup-seepath');
      await p.locator('[data-testid="levelup-seepath"]').click();
      await p.waitForTimeout(1500);
      const top = await p.evaluate(() => window.__nav.getState().stack.at(-1)?.name);
      if (top !== 'puzzlePath') errors.push(`path-levelup-seepath: the pill opened ${top}`);
      await shot('path-levelup-seepath-path');
    }
    await home();
  }
  // ---- Round 10, Phase 4: puzzles that feel like chess.com ----
  const freeze4 = (ms) => p.evaluate((ms) => document.getAnimations().forEach((a) => { if (a.playState !== 'finished') { a.pause(); a.currentTime = ms; } }), ms);
  const play4 = () => p.evaluate(() => document.getAnimations().forEach((a) => a.playState === 'paused' && a.play()));
  /** A rated puzzle whose themes pass `want` (tries a few: the stream is random). */
  const openRatedWhere = async (patch, want, tries = 14) => {
    for (let i = 0; i < tries; i++) {
      await setPath(patch);
      await push({ name: 'puzzle', mode: { kind: 'rated' } });
      await p.waitForTimeout(3300);
      const themes = await p.evaluate(() => window.__puzzle?.themes ?? []);
      if (want(themes)) return true;
      await home();
      await p.waitForTimeout(300);
    }
    return false;
  };
  if (P('puzzle-mate-pills')) {
    // A mate: "Checkmate" on the mated king, "Winner" on the winning one, "Solved" on the piece that moved.
    if (await openRatedWhere({ at: [0, 3, 0] }, (t) => t.some((x) => /^mate/.test(x)))) {
      await solveOpen();
      await p.waitForSelector('[data-testid="pp-pill-good"]', { timeout: 6000 }).catch(() => {});
      await p.waitForTimeout(250);
      const pills = await p.evaluate(() => ['mate', 'win', 'good'].map((k) => !!document.querySelector(`[data-testid="pp-pill-${k}"]`)));
      if (pills.join() !== 'true,true,true') errors.push(`puzzle-mate-pills: pills ${pills}`);
      await shot('puzzle-mate-pills');
      await p.waitForTimeout(1100);
      const after = await p.evaluate(() => ({ pills: document.querySelectorAll('.pp-pill').length, badges: ['mate', 'win', 'good'].map((k) => !!document.querySelector(`[data-testid="pp-mark-${k}"]`)) }));
      if (after.pills || after.badges.join() !== 'true,true,true') errors.push(`puzzle-mate-pills: after the collapse ${JSON.stringify(after)}`);
      await shot('puzzle-mate-pills-after');
    } else errors.push('puzzle-mate-pills: no mate puzzle came up');
    await home();
    await p.waitForTimeout(400);
  }
  if (['puzzle-coach-crossfade', 'puzzle-gain-total', 'puzzle-streak-flame', 'puzzle-next-muted', 'puzzle-next-slide'].some(P)) {
    await setPath({ at: [0, 3, 0], streak: 4 });
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    // Sampled from the solve: the coach card's words, the "+N", the flame and the Next button.
    const sample = p.evaluate(async () => {
      const out = [];
      const t = performance.now();
      while (performance.now() - t < 8000) {
        const w = [...document.querySelectorAll('[data-testid="coach-words"]')].pop();
        const next = [...document.querySelectorAll('[data-dock] button')].find((b) => /Next puzzle/.test(b.textContent));
        const last = (sel) => [...document.querySelectorAll(sel)].pop();
        const gainEl = last('[data-testid="path-gain"]');
        out.push({ t: Math.round(performance.now() - t), words: (w?.innerText ?? '').trim().length, gain: gainEl && getComputedStyle(gainEl).opacity !== '0' && !gainEl.classList.contains('opacity-0') ? gainEl.textContent : '', flame: last('[data-testid="path-card"] [data-testid="streak-flame"]')?.textContent ?? '', next: next ? (next.disabled ? 'muted' : 'on') : 'none' });
        await new Promise((r) => setTimeout(r, 40));
      }
      return out;
    });
    await solveOpen();
    const t0 = Date.now();
    if (P('puzzle-coach-crossfade')) {
      await p.waitForSelector('[data-testid="coach-words-out"]', { timeout: 3000 }).catch(() => {});
      await freeze4(60);
      await shot('puzzle-coach-crossfade');
      await play4();
    }
    if (P('puzzle-next-muted')) {
      await p.waitForTimeout(Math.max(0, 250 - (Date.now() - t0)));
      await shot('puzzle-next-muted');
    }
    await p.waitForTimeout(Math.max(0, 450 - (Date.now() - t0)));
    if (P('puzzle-gain-total')) await shot('puzzle-gain-total');
    const s4 = await sample;
    const fromSolve = s4.filter((x) => x.gain);
    // The coach card never renders empty after the solve.
    const empty = s4.filter((x) => x.words === 0);
    if (empty.length) errors.push(`puzzle-coach-crossfade: the coach card was empty in ${empty.length} samples (at ${empty[0].t} ms)`);
    // The whole gain at once: one "+N" from the first sample on.
    const gains = [...new Set(fromSolve.map((x) => x.gain))];
    if (gains.length !== 1) errors.push(`puzzle-gain-total: the +N read ${gains.join(' → ')}`);
    // The streak flame ticks up when its chip lands (4 → 5).
    const flames = [...new Set(s4.map((x) => x.flame))];
    if (P('puzzle-streak-flame') && !(flames.includes('4') && flames.includes('5'))) errors.push(`puzzle-streak-flame: the flame read ${flames.join(' → ')}`);
    // Next: muted right after the solve, green 500 ms later.
    const nexts = s4.filter((x) => x.next !== 'none').map((x) => x.next);
    if (nexts[0] !== 'muted' || !nexts.includes('on')) errors.push(`puzzle-next-muted: Next went ${[...new Set(nexts)].join(' → ')}`);
    console.log(`  phase4: gains ${gains.join('→')}, flames ${flames.join('→')}, next ${[...new Set(nexts)].join('→')}, empty ${empty.length}`);
    if (P('puzzle-streak-flame')) await shot('puzzle-streak-flame');
    if (P('puzzle-next-slide')) {
      await p.waitForTimeout(1500);
      // No spinner between two rated puzzles, and the board is never gone.
      const watch = p.evaluate(async () => {
        const out = [];
        const t = performance.now();
        while (performance.now() - t < 1800) {
          const b = document.querySelector('[data-slide="board"]');
          out.push({ spin: !!document.querySelector('.animate-spin'), board: !!b, dim: !!b?.classList.contains('opacity-50') });
          await new Promise((r) => setTimeout(r, 30));
        }
        return out;
      });
      const rowTop = () => p.evaluate(() => Math.round([...document.querySelectorAll('[data-testid="path-card"]')].filter((e) => e.offsetParent).pop()?.getBoundingClientRect().top ?? -1));
      const row0 = await rowTop();
      await p.evaluate(async () => {
        [...document.querySelectorAll('[data-dock] button')].find((b) => /Next puzzle/.test(b.textContent))?.click();
        await new Promise((r) => requestAnimationFrame(r));
        await new Promise((r) => requestAnimationFrame(r));
      });
      await freeze4(70);
      const mid = await p.evaluate(() => ({ ghosts: document.querySelectorAll('[data-slide-ghost]').length, x: new DOMMatrix(getComputedStyle(document.querySelector('[data-slide="board"]')).transform).m41, op: Math.min(...[...document.querySelectorAll('[data-slide-ghost]')].map((g) => +getComputedStyle(g).opacity)), replay: [...document.querySelectorAll('[data-slide-ghost] *')].some((g) => g.getAnimations().length > 0) }));
      const row1 = await rowTop();
      await shot('puzzle-next-slide');
      await play4();
      const w4 = await watch;
      if (w4.some((x) => x.spin)) errors.push('puzzle-next-slide: a spinner showed between two puzzles');
      if (w4.some((x) => !x.board)) errors.push('puzzle-next-slide: the board was gone for a moment');
      if (!mid.ghosts || !(mid.x > 0)) errors.push(`puzzle-next-slide: mid-slide ${JSON.stringify(mid)}`);
      // The next puzzle was fetched during the solve: nothing dims, the old board leaves at full strength.
      if (w4.some((x) => x.dim) || !(mid.op > 0.95)) errors.push(`puzzle-next-slide: dimmed though the next puzzle was ready (ghost opacity ${mid.op})`);
      // A ghost holds still: its clone must not replay the card's entrance animation.
      if (mid.replay) errors.push('puzzle-next-slide: the leaving card replays its entrance animation');
      // The score row stays put while the puzzles slide (it may move down for a taller card, never up).
      if (row1 < row0 - 1) errors.push(`puzzle-next-slide: the score row jumped up mid-slide (${row0} → ${row1})`);
    }
    await home();
    await p.waitForTimeout(400);
  }
  if (P('puzzle-row-steady')) {
    // Round 11: the score row under the coach card never moves, solve → Next → solve, in rated
    // puzzles and in Daily training (the card keeps the solved state's three-line height).
    const top = () => p.evaluate(() => Math.round([...document.querySelectorAll('[data-testid="path-card"]')].filter((e) => e.offsetParent && !e.closest('[data-slide-ghost]')).pop()?.getBoundingClientRect().top ?? -1));
    const next = () => p.evaluate(() => [...document.querySelectorAll('[data-dock] button')].find((b) => /Next puzzle/.test(b.textContent) && !b.disabled)?.click());
    for (const where of ['rated', 'daily']) {
      await setPath({ at: [0, 3, 0] });
      if (where === 'rated') await push({ name: 'puzzle', mode: { kind: 'rated' } });
      else {
        await push({ name: 'daily' });
        await p.waitForTimeout(2000);
        await p.locator('button:has-text("Start training"), button:has-text("Train some more"), button:has-text("Continue session")').first().click();
      }
      await p.waitForTimeout(3500);
      const tops = [];
      for (let i = 0; i < 2; i++) {
        tops.push(await top());
        if (!(await solveOpen())) break;
        await p.waitForTimeout(6500);
        tops.push(await top());
        if (i === 0) {
          await next();
          await p.waitForTimeout(2500);
        }
      }
      console.log(`  row-steady ${where}: ${tops.join(' → ')}`);
      if (tops.length < 4 || new Set(tops).size !== 1 || tops.includes(-1)) errors.push(`puzzle-row-steady (${where}): the score row's top went ${tops.join(' → ')}`);
      if (where === 'rated') await shot('puzzle-row-steady');
      await home();
      await p.waitForTimeout(400);
    }
  }
  if (P('path-clouds') || P('path-jump')) {
    // Locked boards under clouds that drift slower than the path; ↓ brings your level back.
    await setPath({ at: [0, 17, 0] });
    await push({ name: 'puzzlePath' });
    await p.waitForTimeout(1800);
    const ty = () => p.evaluate(() => { const c = document.querySelector('[data-testid="path-world"] .cloudW'); return c ? parseFloat((c.style.translate || '0 0').split(' ')[1] || '0') : null; });
    const a0 = await ty();
    await p.evaluate(() => document.querySelector('[data-testid="path-world"]').scrollBy(0, -260));
    await p.waitForTimeout(400);
    const a1 = await ty();
    if (a0 === null || a1 === null || Math.abs(a1 - a0 + 0.4 * 260) > 12) errors.push(`path-clouds: cloud offset ${a0} → ${a1} for a 260px scroll`);
    await shot('path-clouds');
    await p.evaluate(() => document.querySelector('[data-testid="path-world"]').scrollBy(0, -900));
    await p.waitForTimeout(500);
    const jump = await p.evaluate(() => !!document.querySelector('[data-testid="path-jump"]'));
    if (!jump) errors.push('path-jump: no ↓ button with your level off screen');
    await shot('path-jump');
    await p.locator('[data-testid="path-jump"]').click().catch(() => {});
    await p.waitForTimeout(1800);
    const gone = await p.evaluate(() => !document.querySelector('[data-testid="path-jump"]'));
    if (!gone) errors.push('path-jump: the button stays after jumping back');
    await home();
    await p.waitForTimeout(400);
  }
  if (P('path-tag-avatar')) {
    // Your avatar on the pawn's tag, bordered in your frame's colour: on the Path, in the panel, on the hub card.
    await p.evaluate(() => window.__settings.getState().set({ avatar: 'a07', avatarFrame: 'gold' }));
    const crop = async (name, sel) => {
      const b = await p.evaluate((sel) => {
        const pw = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).find((r) => r.width > 0 && r.top > 0 && r.bottom < innerHeight);
        return pw ? { x: pw.x, y: pw.y, w: pw.width, h: pw.height } : null;
      }, sel);
      const tag = await p.evaluate((sel) => document.querySelector(`${sel} .ptag`)?.getAttribute('data-avatar'), sel);
      if (!b || tag !== '1') return errors.push(`path-tag-avatar: ${name}: no avatar on the tag (${tag})`);
      const pad = 26;
      await p.screenshot({ path: join(OUT, `${tag0}-path-tag-avatar-${name}.png`), clip: { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.w + 2 * pad, height: b.h + 2 * pad } });
    };
    const tag0 = tag;
    await setPath({ at: [0, 6, 0] });
    await push({ name: 'puzzlePath' });
    await p.waitForTimeout(1600);
    await crop('path', '.pawn');
    await home();
    if (await intoLevelUp({ at: [0, 5, -5] }, 'path-tag-avatar')) {
      await p.waitForTimeout(2600);
      await crop('panel', '[data-testid="level-panel"] .pawn');
    }
    await home();
    await setPath({ at: [0, 4, 30] });
    await p.evaluate(() => window.__nav.getState().setTab('puzzles'));
    await p.waitForTimeout(1800);
    await crop('hub', '[data-testid="path-window"] .pawn');
    await p.evaluate(() => window.__settings.getState().set({ avatar: 'a01', avatarFrame: 'none' }));
    await home();
  }
  if (P('moments')) {
    await rated({ at: [0, 6, 0], dailyDay: 'TODAY', dailyCount: 2 }, [[5500, 'path-mom-daily3'], [7400, 'path-mom-daily3-orb']]);
    await rated({ at: [0, 6, 0], dailyDay: 'TODAY', dailyCount: 9 }, [[5700, 'path-mom-daily10'], [7600, 'path-mom-daily10-orb']]);
    await rated({ at: [0, 6, 0], streak: 14 }, [[6200, 'path-mom-streak15'], [8000, 'path-mom-streak15-orb']]);
    await rated({ at: [0, 6, 0], cleanSolved: 99 }, [[5800, 'path-mom-solved100'], [7600, 'path-mom-solved100-orb']]);
    await rated({ at: [0, 6, 0], dailyDay: 'TODAY', dailyCount: 2, weekRun: 6, weekDay: 'YESTERDAY' }, [[8700, 'path-mom-week-chained'], [10600, 'path-mom-week']]);
  }
  if (P('fail')) await rated({ at: [0, 3, 0], streak: 5 }, [[1300, 'path-fail-streak-ended']], { wrong: true });
  if (P('warmup')) {
    // Three misses in a row: the next puzzle opens with the warm-up line and a more helpful prompt.
    await setPath({ at: [0, 8, 0], missesInARow: 3, ease: -150 });
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    await shot('path-warmup');
    await home();
  }
  if (P('prompts')) {
    for (const [name, at] of [['wood', [0, 3, 0]], ['silver', [3, 5, 0]], ['champion', [6, 5, 0]]]) {
      await setPath({ at });
      await push({ name: 'puzzle', mode: { kind: 'rated' } });
      await p.waitForTimeout(3500);
      await shot(`path-prompt-${name}`);
      await home();
    }
  }
  if (P('hint')) await rated({ at: [0, 3, 0], streak: 3 }, [[2600, 'path-hint-solve']], { hint: true });
  // ---- Round 8, Phase 4: board complete ----
  const crest = () => p.evaluate(() => document.querySelector('[data-testid="path-crest"] svg[aria-label]')?.getAttribute('aria-label') ?? null);
  /** Solve into the end of Wood (today's tierup setup) and wait for the board moment to start. */
  const intoBoardDone = async (name, boards = [{ start: '2026-10-22', solved: 185, bestStreak: 14 }], during) => {
    await setPath({ at: [1, 1, -5], boards });
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    if (!(await solveOpen())) return null;
    if (during) await during();
    const ok = await p.waitForSelector('[data-testid="board-complete"]', { timeout: 20000 }).then(() => true).catch(() => false);
    if (!ok) errors.push(`${name}: no board-complete moment after the solve`);
    return ok ? Date.now() : null;
  };
  if (P('board-complete-tally-card')) {
    // Round 9: from the solve to the takeover the card holds Wood · Level 20 (never Stone's numbers).
    let bad = [];
    const t0 = await intoBoardDone('board-complete-tally-card', undefined, async () => {
      const shotAt = Date.now() + 1500;
      const got = p.evaluate(async () => {
        const out = [];
        const t = performance.now();
        while (!document.querySelector('[data-testid="board-complete"]') && performance.now() - t < 15000) {
          out.push([document.querySelector('[data-testid="path-level"]')?.textContent ?? '', document.querySelector('[data-testid="path-tonext"]')?.textContent ?? '']);
          await new Promise((r) => setTimeout(r, 60));
        }
        return out;
      });
      await p.waitForTimeout(Math.max(0, shotAt - Date.now()));
      await shot('board-complete-tally-card');
      const samples = await got;
      bad = samples.filter(([l, n]) => !/^Wood/.test(l) || !/^[\d,]+ \/ 190$/.test(n.trim()));
      console.log(`  board-complete-tally-card: ${samples.length} samples, last ${JSON.stringify(samples.at(-1))}`);
    });
    if (t0 && bad.length) errors.push(`board-complete-tally-card: the card showed ${JSON.stringify(bad.slice(0, 3))} during the tally`);
    await home();
  }
  if (['board-complete-lookback', 'board-complete-trophy', 'board-complete-climb', 'board-complete-card'].some(P)) {
    // From a fresh board record (started today, nothing solved): the tiles read "1 puzzle", "1 day".
    const t0 = await intoBoardDone('board-complete', [{ start: 'TODAY', solved: 0, bestStreak: 0 }]);
    if (t0) {
      // The ring opens around the trophy once it has landed (round 9).
      const ringAt = p.evaluate(async () => {
        const t = performance.now();
        while (performance.now() - t < 9000) {
          const rg = document.querySelector('[data-testid="bc-ring"]');
          if (rg && Number(getComputedStyle(rg).opacity) > 0.05) {
            const a = rg.getBoundingClientRect();
            const b = document.querySelector('[data-testid="bc-trophy"]').getBoundingClientRect();
            return { ring: [Math.round(a.x + a.width / 2), Math.round(a.y + a.height / 2)], trophy: [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)], op: Number(getComputedStyle(document.querySelector('[data-testid="bc-trophy"]')).opacity) };
          }
          await new Promise((r) => setTimeout(r, 30));
        }
        return null;
      });
      // The header holds the old board, its bar full, until the pawn lands on the new one.
      const held = await crest();
      if (!/^Wood level 20$/.test(held ?? '')) errors.push(`board-complete: the header crest reads ${held} during the moment`);
      await shotsAt(t0, [[2100, 'board-complete-lookback'], [4500, 'board-complete-trophy']]);
      const tiles = await p.evaluate(() => [...document.querySelectorAll('[data-testid="bc-stats"] .bc-tile')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
      if (tiles[1] !== '1 puzzle' || tiles[2] !== '1 day') errors.push(`board-complete-trophy: the tiles read ${JSON.stringify(tiles)}`);
      const rg = await ringAt;
      if (!rg) errors.push('board-complete: the ring never opened');
      else {
        const [x, y, w, h] = rg.trophy;
        const inside = rg.ring[0] > x && rg.ring[0] < x + w && rg.ring[1] > y && rg.ring[1] < y + h;
        if (!inside || rg.op < 0.95) errors.push(`board-complete: the ring opened at ${rg.ring} with the trophy at ${rg.trophy} (opacity ${rg.op})`);
      }
      const midCrest = await crest();
      if (!/^Wood level 20$/.test(midCrest ?? '')) errors.push(`board-complete: the header crest reads ${midCrest} before the landing`);
      await shotsAt(t0, [[6900, 'board-complete-climb']]);
      await p.waitForSelector('[data-testid="tierup-card"]', { timeout: 8000 }).catch(() => errors.push('board-complete: no new-board card after the moment'));
      const after = await crest();
      if (!/^Stone level 1$/.test(after ?? '')) errors.push(`board-complete: the header crest reads ${after} after the landing`);
      await p.waitForTimeout(1600);
      await shot('board-complete-card');
      // Keep climbing: back to the solved puzzle and its dock, nothing left over.
      await p.locator('[data-testid="tierup-keep"]').click();
      await p.waitForTimeout(800);
      const left = await p.evaluate(() => ['board-complete', 'tierup-card', 'level-panel', 'level-overlay'].filter((t) => document.querySelector(`[data-testid="${t}"]`)));
      if (left.length) errors.push(`board-complete: after Keep climbing ${left.join(', ')} still show`);
      await dockCheck('board-complete (after)');
    }
    await home();
  }
  if (P('board-complete-skip')) {
    const t0 = await intoBoardDone('board-complete-skip');
    if (t0) {
      await p.waitForTimeout(1000);
      await p.locator('[data-testid="board-complete"]').click();
      await p.waitForTimeout(700);
      const card = await p.locator('[data-testid="tierup-card"]').count();
      const c = await crest();
      if (!card || !/^Stone level 1$/.test(c ?? '')) errors.push(`board-complete-skip: card ${card}, crest ${c}`);
      await shot('board-complete-skip');
    }
    await home();
  }
  if (P('board-complete-reduced')) {
    await p.evaluate(() => window.__settings.getState().set({ reduceAnimations: 'on' }));
    const t0 = await intoBoardDone('board-complete-reduced');
    if (t0) {
      await p.waitForTimeout(500);
      const still = await p.evaluate(() => !!document.querySelector('[data-testid="board-complete"][data-still]'));
      if (!still) errors.push('board-complete-reduced: no still card');
      await shot('board-complete-reduced');
      await p.waitForSelector('[data-testid="tierup-card"]', { timeout: 4000 }).catch(() => errors.push('board-complete-reduced: no new-board card after 2 s'));
    }
    await p.evaluate(() => window.__settings.getState().set({ reduceAnimations: 'off' }));
    await home();
  }
  if (P('path-trophy') || P('path-trophy-card')) {
    await setPath({ at: [1, 3, 0], boards: [{ start: '2026-10-22', done: '2026-11-27', solved: 186, bestStreak: 14 }, { start: '2026-11-27', solved: 3, bestStreak: 3 }] });
    await push({ name: 'puzzlePath' });
    await p.waitForTimeout(1600);
    const tb = await p.evaluate(() => {
      const t = document.querySelector('[data-testid="path-world"] .trophy');
      if (!t) return null;
      t.scrollIntoView({ block: 'center' });
      const r = t.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, board: t.getAttribute('data-board') };
    });
    await p.waitForTimeout(400);
    if (!tb || tb.board !== '0') errors.push(`path-trophy: Wood's trophy isn't on the Path (${JSON.stringify(tb)})`);
    await shot('path-trophy');
    if (tb) {
      const r = await p.evaluate(() => { const t = document.querySelector('[data-testid="path-world"] .trophy').getBoundingClientRect(); return { x: t.left + t.width / 2, y: t.top + t.height * 0.55 }; });
      await p.mouse.click(r.x, r.y);
      await p.waitForTimeout(600);
      const card = await p.locator('[data-testid="trophy-card"]').textContent().catch(() => null);
      if (!/Wood board.*Finished 27 Nov 2026.*186 puzzles · 37 days.*Best streak 14/.test(card ?? '')) errors.push(`path-trophy-card: the card reads ${card}`);
      await shot('path-trophy-card');
    }
    await home();
  }

  // ---- Round 8, Phase 2: solving ----
  const marks = () => p.evaluate(() => ({ marks: document.querySelectorAll('.pp-mark').length, arrows: document.querySelectorAll('[marker-end]').length }));
  const openRated = async (patch) => {
    await setPath(patch);
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
  };
  if (P('puzzle-retry-clean')) {
    // A hint, a wrong move: the ✗ shows and the hint arrow goes; Retry clears the ✗ and brings the arrow back.
    await openRated({ at: [0, 3, 0] });
    await p.getByRole('button', { name: /^Hint/ }).first().click();
    await p.waitForTimeout(700);
    const before = await marks();
    await solveOpen({ wrong: true });
    await p.waitForTimeout(1500);
    const wrong = await marks();
    if (!wrong.marks || wrong.arrows) errors.push(`puzzle-retry-clean: after the wrong move ${JSON.stringify(wrong)} (hint arrows before: ${before.arrows})`);
    await p.locator('button:has-text("Retry")').first().click();
    await p.waitForTimeout(700);
    const after = await marks();
    if (after.marks || (before.arrows && !after.arrows)) errors.push(`puzzle-retry-clean: after Retry ${JSON.stringify(after)}`);
    await shot('puzzle-retry-clean');
    await home();
  }
  if (P('puzzle-hint-skip')) {
    // Wood names the motif in the prompt (level 3): Hint 1/2 goes straight to the piece, Hint 2/2 shows the move.
    await openRated({ at: [0, 3, 0] });
    const btn = p.getByRole('button', { name: /^Hint/ }).first();
    await btn.click();
    await p.waitForTimeout(600);
    const one = await btn.textContent();
    await btn.click();
    await p.waitForTimeout(600);
    const two = await btn.textContent();
    const dis = await btn.isDisabled();
    if (!/Hint 1\/2/.test(one ?? '') || !/Hint 2\/2/.test(two ?? '') || !dis) errors.push(`puzzle-hint-skip: ${one} → ${two} (disabled after: ${dis})`);
    await shot('puzzle-hint-skip');
    await home();
  }
  if (P('puzzle-why-clamp') || P('analyse-solution')) {
    await openRated({ at: [0, 3, 0] });
    const spec = await p.evaluate(() => window.__puzzle && { solution: window.__puzzle.solution });
    await solveOpen();
    await p.waitForTimeout(6500);
    // "Why it works" and the whole explanation, at most two lines; never cut mid-word with "…".
    const why = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="why-line"]');
      if (!el) return null;
      const lh = parseFloat(getComputedStyle(el).lineHeight);
      return { h: el.clientHeight, lh, text: el.textContent, button: !!el.closest('[data-testid="why-toggle"]'), cut: el.scrollHeight > el.clientHeight + 1 };
    });
    if (!why || why.h > why.lh * 2 + 2 || /\S…$/.test(why.text ?? '') || why.cut !== why.button) errors.push(`puzzle-why-clamp: ${JSON.stringify(why)}`);
    if (P('puzzle-why-clamp')) await shot('puzzle-why-clamp');
    if (P('analyse-solution')) {
      await p.getByRole('button', { name: 'Analyse this position' }).click();
      await p.waitForTimeout(1500);
      const top = await p.evaluate(() => window.__nav.getState().stack.at(-1));
      if (top?.name !== 'explore' || JSON.stringify(top.line) !== JSON.stringify(spec?.solution)) errors.push(`analyse-solution: opened ${JSON.stringify(top)}`);
      await shot('analyse-solution');
    }
    await home();
  }
  if (P('daily-solved-footer')) {
    // No toast over the board at mate: the coach card's footer says it.
    await setPath({ at: [0, 3, 0] });
    await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const db = await import(find('/src/lib/db.ts'));
      const T = db.today();
      const d = new Date();
      d.setDate(d.getDate() - 1);
      await db.kvSet('dailyPuzzle', { solved: [db.today(d)] });
      return T;
    });
    await push({ name: 'puzzle', mode: { kind: 'dailyPuzzle' } });
    await p.waitForTimeout(3500);
    await solveOpen();
    await p.waitForTimeout(2500);
    const foot = await p.locator('[data-testid="daily-footer"]').textContent().catch(() => null);
    const toast = await p.locator('text=/Daily Puzzle solved!/').count();
    if (!/^Daily streak 2 · a new puzzle tomorrow$/.test(foot ?? '') || toast) errors.push(`daily-solved-footer: footer ${foot}, toast ${toast}`);
    await shot('daily-solved-footer');
    await home();
  }
  /** The world's shared gradients are mounted once at the app root (hedge tops, clouds, shadows). */
  const checkDefs = async (name) => {
    if (!(await p.evaluate(() => !!document.getElementById('hedgeTop')))) errors.push(`${name}: the path world's shared gradients (#hedgeTop) are missing`);
  };
  if (P('pathscreen')) {
    await checkDefs('pathscreen');
    await setPath({ at: [0, 4, 0], seenAt: [0, 1, 0] });
    await push({ name: 'puzzlePath' });
    await shotsAt(Date.now(), [[1250, 'path-screen-walk'], [4200, 'path-screen-wood4']]);
    await home();
    await setPath({ at: [1, 1, 10], seenAt: [0, 19, 0] });
    await push({ name: 'puzzlePath' });
    await shotsAt(Date.now(), [[1200, 'path-screen-crossing'], [1900, 'path-screen-newboard'], [4500, 'path-screen-stone1']]);
    await home();
  }
  if (P('worlds')) {
    await checkDefs('worlds');
    for (const [b, name] of ['wood', 'stone', 'bronze', 'silver', 'crystal', 'elite', 'champion', 'legend'].entries()) {
      await setPath({ at: [b, 6, 0] });
      await push({ name: 'puzzlePath' });
      await p.waitForTimeout(1500);
      await shot(`path-world-${name}`);
      await home();
    }
  }
  if (P('howpoints')) {
    await setPath({ at: [1, 4, 0] });
    await push({ name: 'puzzlePath' });
    await p.waitForTimeout(1200);
    await p.locator('[data-testid=how-points]').click();
    await p.waitForTimeout(600);
    await shot('path-how-points');
    await home();
  }
  if (P('hub')) {
    await setPath({ at: [0, 4, 30], seenAt: [0, 2, 0], streak: 4, dailyDay: 'TODAY', dailyCount: 2 });
    await p.evaluate(() => window.__nav.getState().setTab('puzzles'));
    await p.waitForTimeout(1800);
    await shot('path-hub');
    await home();
    await p.waitForTimeout(1200);
    await p.locator('text=/Wood 4/').first().scrollIntoViewIfNeeded().catch(() => {});
    await p.waitForTimeout(400);
    await shot('path-home-row');
  }
  if (P('dailytally')) {
    await setPath({ at: [0, 3, 0] });
    await push({ name: 'daily' });
    await p.waitForTimeout(2000);
    await p.locator('button:has-text("Start training"), button:has-text("Train some more"), button:has-text("Continue session")').first().click();
    await p.waitForTimeout(3500);
    // Round 8: the Daily screen's dock sits on the bottom edge too.
    await dockCheck('dailytally (daily screen)');
    if (await solveOpen()) await shotsAt(Date.now(), [[2400, 'path-daily-tally'], [6000, 'path-daily-done']]);
    await home();
  }
  if (P('rush')) {
    // Survival: one solve, then three misses end it; a first best earns "Rush record".
    await setPath({ at: [0, 3, 0] });
    await push({ name: 'rush', mode: 'survival' });
    await p.waitForTimeout(3000);
    const start = p.locator('button:has-text("Start")');
    if (await start.count()) await start.first().click();
    await p.waitForTimeout(2500);
    await solveOpen();
    await p.waitForTimeout(1500);
    for (let i = 0; i < 3; i++) {
      await solveOpen({ wrong: true });
      await p.waitForTimeout(1500);
    }
    await p.waitForTimeout(2500);
    await shot('path-rush-record');
    await home();
  }

  // ---- Round 8, Phase 3: around puzzles ----
  if (P('rush-strip') || P('rush-score-5') || P('rush-end-strip')) {
    // 3 minutes: five solves, a miss (the run strip under the puzzle), then two more misses end it.
    await setPath({ at: [0, 3, 0] });
    await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const db = await import(find('/src/lib/db.ts'));
      await db.kvSet('rushBest', 0);
    });
    await push({ name: 'rush', mode: '3' });
    await p.waitForTimeout(2500);
    await p.locator('button:has-text("Start")').first().click();
    await p.waitForTimeout(2500);
    for (let i = 0; i < 5; i++) {
      await solveOpen();
      await p.waitForTimeout(1900);
    }
    const score = await p.evaluate(() => [...document.querySelectorAll('[data-testid="rush-score"]')].map((e) => e.textContent));
    if (score.length !== 1 || score[0] !== '5') errors.push(`rush-score-5: the header's score nodes read ${JSON.stringify(score)}`);
    if (P('rush-score-5')) await shot('rush-score-5');
    await solveOpen({ wrong: true });
    await p.waitForTimeout(1900);
    const strip = await p.evaluate(() => [...document.querySelectorAll('[data-testid="rush-strip"] [data-run]')].map((e) => e.getAttribute('data-run')).join(','));
    if (strip !== 'ok,ok,ok,ok,ok,miss') errors.push(`rush-strip: the run strip reads ${strip}`);
    if (P('rush-strip')) await shot('rush-strip');
    for (let i = 0; i < 2; i++) {
      await solveOpen({ wrong: true });
      await p.waitForTimeout(1900);
    }
    await p.waitForTimeout(2500);
    const end = await p.evaluate(() => ({ cells: document.querySelectorAll('[data-testid="rush-end-strip"] button').length, best0: /Best 0\b/.test(document.body.innerText) }));
    if (end.cells !== 8 || end.best0) errors.push(`rush-end-strip: ${JSON.stringify(end)}`);
    if (P('rush-end-strip')) {
      await shot('rush-end-strip');
      await p.locator('[data-testid="rush-end-strip"] button').last().click();
      await p.waitForTimeout(1500);
      const top = await p.evaluate(() => window.__nav.getState().stack.at(-1));
      if (top?.name !== 'explore' || !top.line?.length) errors.push(`rush-end-strip: a tap opened ${JSON.stringify(top)}`);
      await shot('rush-end-strip-analyse');
    }
    await home();
  }
  if (P('yours-empty')) {
    await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const db = await import(find('/src/lib/db.ts'));
      await db.db.games.clear();
    });
    await push({ name: 'puzzle', mode: { kind: 'yours' } });
    await p.waitForTimeout(2500);
    const y = await p.evaluate(() => ({ empty: !!document.querySelector('[data-testid="yours-empty"]'), title: [...document.querySelectorAll('h1')].map((h) => h.textContent).pop(), play: !!document.querySelector('[data-testid="yours-empty"] button.btn-primary') }));
    if (!y.empty || y.title !== 'Your games' || !y.play) errors.push(`yours-empty: ${JSON.stringify(y)}`);
    await shot('yours-empty');
    await home();
  }

  // ---- Polish round 3 QA (opt-in: --only=polish3, or any of these names) ----
  // versus-stamp, versus-handoff, end-badges, over-win-mid, over-win-levelup, over-loss-end,
  // review-reveal-mid, review-reveal-end, step-brilliant, step-blunder, tabs-mid, push-mid,
  // sheet-open, home-delta, path-hedges. Each is a frame caught mid-flight at a known beat.
  const Q = (k) => !!ONLY && (ONLY.includes(k) || ONLY.includes('polish3'));
  const MATE_IN_1 = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
  const waitTurn = () => waitFor(p, ['userTurn'], 60000);
  if (['versus-stamp', 'versus-handoff', 'end-badges', 'over-win-mid', 'over-win-levelup'].some(Q)) {
    // A fresh profile's first win: four new badges against Tom, the rating up, achievements.
    const t0 = Date.now();
    await p.evaluate((f) => window.__play.getState().newGame('w', 400, f, 'tom'), MATE_IN_1);
    await shotsAt(t0, [[660, 'p3-versus-stamp'], [2040, 'p3-versus-handoff']]); // round 5: the card starts 160ms sooner
    await waitTurn();
    await p.waitForTimeout(900);
    const t1 = Date.now();
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await shotsAt(t1, [[650, 'p3-end-badges'], [2400, 'p3-over-win-mid']]);
    // The tally once it has landed: at most five rows, no level row, three stat tiles (or two
    // when the game is too short for a game rating, as this one-move mate is), header in view.
    await p.waitForTimeout(2600);
    const sheet = await p.evaluate(() => {
      const sh = document.querySelector('[data-testid="results-sheet"]');
      const head = document.querySelector('[data-testid="results-header"]')?.getBoundingClientRect();
      return {
        rows: sh?.querySelectorAll('.pp-row').length ?? 0,
        level: !!sh?.querySelector('[data-testid="row-level"]'),
        tiles: sh?.querySelectorAll('.pp-stat').length ?? 0,
        xp: /\bXP\b|Level up/.test(sh?.textContent ?? ''),
        headInView: !!head && head.top >= 0 && head.bottom <= innerHeight,
      };
    });
    if (sheet.rows > 5) errors.push(`over-win-levelup: ${sheet.rows} rows`);
    if (sheet.level || sheet.xp) errors.push('over-win-levelup: a level row or XP is still shown');
    if (sheet.tiles < 2 || sheet.tiles > 3) errors.push(`over-win-levelup: ${sheet.tiles} stat tiles`);
    if (!sheet.headInView) errors.push('over-win-levelup: the header is out of view');
    await shot('p3-over-win-levelup');
    await p.waitForTimeout(1500);
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await home();
    await p.waitForTimeout(800);
  }
  if (Q('over-loss-end')) {
    await p.evaluate(() => window.__play.getState().newGame('w', 400, undefined, 'tom'));
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitTurn();
    await p.evaluate(() => window.__play.getState().resign());
    await p.waitForTimeout(8000);
    await shot('p3-over-loss-end');
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await home();
    await p.waitForTimeout(800);
  }
  if (['review-reveal-mid', 'review-reveal-end', 'step-brilliant', 'step-blunder'].some(Q)) {
    // A Legal's-mate record: a brilliant (5.Nxe5) and a blunder (5...Bxd1), first seen here.
    await p.evaluate((f) => window.__play.getState().newGame('w', 400, f, 'tom'), MATE_IN_1);
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitTurn();
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await p.waitForTimeout(3000);
    const id = await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const { db } = await import(find('/src/lib/db.ts'));
      const { tryMove, START_FEN } = await import(find('/src/lib/chess/game.ts'));
      const t = (await db.games.toArray()).pop();
      const LEGAL = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'c8g4', 'b1c3', 'g7g6', 'f3e5', 'g4d1', 'c4f7', 'e8e7', 'c3d5'];
      const CP = [30, 30, 30, 40, 40, 80, 80, 160, 210, 900, 900, 900, null];
      let fen = START_FEN;
      const plies = LEGAL.map((u, i) => {
        const r = tryMove(fen, u);
        const ply = { san: r.move.san, uci: u, fenBefore: fen, fenAfter: r.fen, color: i % 2 ? 'b' : 'w', isUser: i % 2 === 0, evalAfter: CP[i] === null ? undefined : { type: 'cp', value: CP[i] }, classification: i % 2 === 0 ? 'best' : undefined, special: i === 8 ? 'brilliant' : undefined };
        fen = r.fen;
        return ply;
      });
      return db.games.add({ ...t, id: undefined, startFen: START_FEN, plies, result: '1-0', reason: 'checkmate', userResult: 'win', endedAt: Date.now() });
    });
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await p.waitForTimeout(600);
    const t0 = Date.now();
    await push({ name: 'report', gameId: id });
    await shotsAt(t0, [[1050, 'p3-review-reveal-mid'], [6200, 'p3-review-reveal-end']]);
    await p.locator('button:has-text("Start Review")').first().click();
    await p.waitForTimeout(1300);
    for (let k = 1; k <= 10; k++) {
      await p.locator('[aria-label=Forward]').first().click();
      if (k === 9 || k === 10) {
        await p.waitForTimeout(240);
        await shot(k === 9 ? 'p3-step-brilliant' : 'p3-step-blunder');
      }
      await p.waitForTimeout(650);
    }
    await home();
    await p.waitForTimeout(800);
  }
  if (Q('tabs-mid')) {
    await p.locator('[data-testid="tab-bar"] button:has-text("More")').click();
    await p.waitForTimeout(140);
    await shot('p3-tabs-mid');
    await p.waitForTimeout(800);
    await home();
    await p.waitForTimeout(800);
  }
  if (Q('push-mid')) {
    await push({ name: 'settings' });
    await p.waitForTimeout(150);
    await shot('p3-push-mid');
    await p.waitForTimeout(900);
    await home();
    await p.waitForTimeout(800);
  }
  if (Q('sheet-open')) {
    await p.locator('button:has-text("Options")').first().click();
    await p.waitForTimeout(180);
    await shot('p3-sheet-open');
    await p.keyboard.press('Escape').catch(() => {});
    await p.mouse.click(20, 40);
    await p.waitForTimeout(600);
  }
  if (Q('home-delta')) {
    // Come back to Home with a higher rating than you last saw: it rolls up and a "+24" chip pops.
    await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      const db = await import(find('/src/lib/db.ts'));
      const rating = await import(find('/src/lib/rewards/rating.ts'));
      const r = await rating.getGameRating();
      await db.kvSet('lastSeen:home.rating', r.rating);
      await db.kvSet('gameRating', { ...r, rating: r.rating + 24, peak: Math.max(r.peak, r.rating + 24) });
    });
    await p.reload();
    await p.waitForTimeout(3000);
    await store(p);
    await shot('p3-home-delta');
  }
  if (Q('path-hedges')) {
    // Wood level 6: five tiles done (their hedges) and the next board's clouds in frame.
    await setPath({ at: [0, 6, 0] });
    await push({ name: 'puzzlePath' });
    await p.waitForTimeout(2500);
    if (!(await p.evaluate(() => !!document.getElementById('hedgeTop')))) errors.push('path-hedges: the shared gradients are missing');
    await shot('p3-path-hedges');
    await home();
  }

  // ---- Round 4 QA (opt-in: --only=round4, or any of these names) ----
  // home-upnext (each of the four rules), more, puzzles-tab, summary-fix, fix-mode, fix-done.
  const R = (k) => !!ONLY && (ONLY.includes(k) || ONLY.includes('round4'));
  const inPage = (fn, arg) => p.evaluate(fn, arg);
  /** Set a stored value (the kv table) in the page. */
  const kv = (k, v) => inPage(async ([k, v]) => {
    const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
    await (await import(find('/src/lib/db.ts'))).kvSet(k, v);
  }, [k, v]);
  /** Back to Home so it recomputes "Up next", then a shot with the card in view. */
  const upNextShot = async (name) => {
    // A finished game still on the Play tab would cover Home: leave it first.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(400);
    await home();
    await p.waitForTimeout(1500);
    await p.locator('[data-testid="up-next"]').scrollIntoViewIfNeeded().catch(() => {});
    const kind = await p.evaluate(() => document.querySelector('[data-testid="up-next"]')?.dataset.kind ?? null);
    if (!name.endsWith(kind ?? 'none')) errors.push(`${name}: Up next shows ${kind}`);
    await shot(name);
    await p.evaluate(() => document.querySelectorAll('.overflow-y-auto').forEach((e) => e.scrollTo(0, 0)));
  };
  // A lost game with two key mistakes of yours (you as Black): 4…g6? allows Nxe5, then 5…Bxd1??
  // walks into Legal's mate. Both have a known better move, so "Fix 2 moments" has work to do.
  let legalId = null;
  /** A new Legal's-mate record each call (round 9's reveal needs one not yet revealed). */
  const newLegal = () =>
    inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const { tryMove, START_FEN } = await import(find('/src/lib/chess/game.ts'));
      const LEGAL = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'c8g4', 'b1c3', 'g7g6', 'f3e5', 'g4d1', 'c4f7', 'e8e7', 'c3d5'];
      const CP = [30, 30, 30, 40, 40, 80, 80, 300, 300, 900, 900, 900, null];
      const BAD = { 7: { cls: 'mistake', comment: { text: [], themes: ['defense'], bestUci: 'g8f6', bestSan: 'Nf6', replyLine: ['f3e5'] } }, 9: { cls: 'blunder', comment: { text: [], themes: ['mate'], bestUci: 'd6e5', bestSan: 'dxe5', replyLine: ['c4f7', 'e8e7', 'c3d5'] } } };
      let fen = START_FEN;
      const plies = LEGAL.map((u, i) => {
        const r = tryMove(fen, u);
        const ply = { san: r.move.san, uci: u, fenBefore: fen, fenAfter: r.fen, color: i % 2 ? 'b' : 'w', isUser: i % 2 === 1, evalAfter: CP[i] === null ? undefined : { type: 'cp', value: CP[i] }, classification: i % 2 === 1 ? BAD[i]?.cls ?? 'best' : undefined, comment: BAD[i]?.comment };
        fen = r.fen;
        return ply;
      });
      return db.games.add({ userColor: 'b', elo: 400, opponentId: 'tom', startFen: START_FEN, startedAt: Date.now() - 600000, endedAt: Date.now(), plies, takebacks: 0, hintsUsed: 0, told: [], result: '1-0', reason: 'checkmate', userResult: 'loss', summary: { accuracy: 60, counts: { best: 4, good: 0, inaccuracy: 0, mistake: 1, blunder: 1 }, biggestMistakePly: 9 } });
    });
  const seedLegal = async () => {
    legalId ??= await newLegal();
    return legalId;
  };
  if (R('home-upnext')) {
    // Rule 2 on a fresh profile; rule 3 once today's training is done; rule 4 with the course
    // finished (harness shortcut: the start stage past the last one); rule 1 with a last game
    // that has a key moment of yours you haven't reviewed (Legal's mate, you as Black).
    await upNextShot('r4-upnext-daily');
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const path = await import(find('/src/lib/puzzles/path.ts'));
      const db = await import(find('/src/lib/db.ts'));
      const st = await path.getPathState();
      await window.__path({ ...st, flatDays: { ...st.flatDays, dailyTrainingDone: db.today() } });
    });
    await upNextShot('r4-upnext-course');
    await kv('courseStartStage', 99);
    await upNextShot('r4-upnext-puzzles');
    await kv('courseStartStage', 0);
    await seedLegal();
    await upNextShot('r4-upnext-review');
    // Rule 1 opens "Fix your key moments" straight away.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.locator('[data-testid="up-next"]').click();
    await p.waitForTimeout(1800);
    if (!(await p.locator('[data-testid="fix-task"]').count())) errors.push('home-upnext: Up next did not open the fix flow');
    await home();
    await p.waitForTimeout(600);
  }
  // summary-fix, fix-mode, fix-done: the summary's "Fix 2 moments", a moment with Retry on, a
  // wrong try, a found move, Show me, and the done card; then the button reads "again".
  if (R('summary-fix') || R('fix-mode') || R('fix-done')) {
    const id = await seedLegal();
    await push({ name: 'report', gameId: id });
    await p.waitForTimeout(800);
    await p.locator('[data-testid="verdict"]').click({ force: true }).catch(() => {}); // skip the reveal
    await p.waitForTimeout(900);
    const label = await p.locator('[data-testid="fix-moments"]').textContent().catch(() => null);
    if (!/Fix 2 moments/.test(label ?? '')) errors.push(`summary-fix: the button reads ${label}`);
    await shot('r4-summary-fix');
    await p.locator('[data-testid="fix-moments"]').click();
    await p.waitForTimeout(1200);
    const task = await p.locator('[data-testid="fix-task"]').textContent().catch(() => null);
    if (task !== 'Find a better move for Black.') errors.push(`fix-mode: the task reads ${task}`);
    // Before a try: Show me | Skip (no dead Try again); the strip shows both moments.
    const before = await p.evaluate(() => ({ skip: !!document.querySelector('[data-testid="fix-skip"]:not([disabled])'), again: !!document.querySelector('[data-testid="fix-again"]'), chips: [...document.querySelectorAll('[data-testid="fix-strip"] [data-state]')].map((c) => `${c.textContent}:${c.getAttribute('data-state')}`).join(',') }));
    if (!before.skip || before.again) errors.push(`fix-mode: before a try the buttons are ${JSON.stringify(before)}`);
    if (before.chips !== '4…g6:current,5…Bxd1:next') errors.push(`fix-mode: the strip reads ${before.chips}`);
    await shot('r4-fix-mode');
    // A wrong try (…Qg5?? hangs the queen to Nxg5), checked by the engine, then Try again.
    await tap(p, 'd8', 'black');
    await p.waitForTimeout(200);
    await tap(p, 'g5', 'black');
    const marked = await p.locator('[data-testid="fix-again"]:not([disabled])').waitFor({ timeout: 20000 }).then(() => true, () => false);
    if (!marked) errors.push('fix-mode: a wrong try was not marked');
    if ((await p.evaluate(() => document.querySelector('[data-testid="move-mark"]')?.getAttribute('data-ok'))) !== 'false') errors.push('fix-mode: no red cross on the wrong move');
    await shot('r4-fix-wrong');
    if (marked) await p.locator('[data-testid="fix-again"]').click();
    await p.waitForTimeout(400);
    // The better move: …Nf6.
    await tap(p, 'g8', 'black');
    await p.waitForTimeout(200);
    await tap(p, 'f6', 'black');
    await p.waitForTimeout(900);
    const line = await p.locator('[data-testid="fix-line"]').textContent().catch(() => null);
    if (!/Nf6 is the best move/.test(line ?? '')) errors.push(`fix-mode: after the right move the line reads ${line}`);
    if ((await p.evaluate(() => document.querySelector('[data-testid="move-mark"]')?.getAttribute('data-ok'))) !== 'true') errors.push('fix-mode: no green check on the right move');
    if ((await p.evaluate(() => document.querySelector('[data-testid="fix-strip"] [data-state]')?.getAttribute('data-state'))) !== 'fixed') errors.push('fix-mode: the found moment is not green in the strip');
    await shot('r4-fix-solved');
    await p.locator('[data-testid="fix-next"]').click();
    await p.waitForTimeout(1200);
    // Moment 2: Show me.
    await p.locator('[data-testid="fix-show"]').click();
    await p.waitForTimeout(900);
    if (await p.locator('[data-testid="move-mark"]').count()) errors.push('fix-mode: a mark shows after Show me');
    await shot('r4-fix-shown');
    await p.locator('[data-testid="fix-next"]').click();
    await p.waitForTimeout(1200);
    const done = await p.evaluate(() => ({ head: document.querySelector('[data-testid="fix-done"] p')?.textContent, rows: [...document.querySelectorAll('[data-testid="fix-done-row"]')].map((r) => r.textContent).join(' | '), practice: /count as practice/.test(document.body.textContent ?? '') }));
    if (done.head !== '1 of 2 fixed' || !/4…g6.*Nf6.*Found it/.test(done.rows) || !/5…Bxd1.*dxe5.*Shown/.test(done.rows) || done.practice) errors.push(`fix-done: ${JSON.stringify(done)}`);
    await shot('r4-fix-done');
    // Started from the summary, Done goes back to it.
    await p.locator('[data-testid="fix-finish"]').click();
    await p.waitForTimeout(900);
    const again = await p.locator('[data-testid="fix-moments"]').textContent().catch(() => null);
    if (!/Fix (moments )?again/.test(again ?? '')) errors.push(`fix-done: back on the summary the button reads ${again}`);
    await shot('r4-summary-again');
    await home();
    await p.waitForTimeout(600);
  }
  // fix-skip: the flow from Up next, both moments skipped; Done goes back Home.
  if (R('fix-skip')) {
    legalId = null;
    const id = await seedLegal();
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate((id) => window.__nav.getState().push({ name: 'report', gameId: id, fix: true }), id);
    await p.waitForTimeout(1500);
    await p.locator('[data-testid="fix-skip"]').click();
    await p.waitForTimeout(900);
    const chips = await p.evaluate(() => [...document.querySelectorAll('[data-testid="fix-strip"] [data-state]')].map((c) => c.getAttribute('data-state')).join(','));
    if (chips !== 'skipped,current') errors.push(`fix-skip: the strip reads ${chips}`);
    await shot('r5-fix-skip');
    await p.locator('[data-testid="fix-skip"]').click();
    await p.waitForTimeout(1200);
    const head = await p.locator('[data-testid="fix-done"] p').first().textContent().catch(() => null);
    if (head !== '0 of 2 fixed') errors.push(`fix-skip: the done card reads ${head}`);
    if (!(await p.locator('[data-testid="fix-done-target"]').count())) errors.push('fix-skip: 0 found still shows a check');
    await shot('r5-fix-skip-done');
    await p.locator('[data-testid="fix-finish"]').click();
    await p.waitForTimeout(1200);
    const where = await p.evaluate(() => ({ stack: window.__nav.getState().stack.length, tab: window.__nav.getState().tab }));
    if (where.stack !== 0 || where.tab !== 'play') errors.push(`fix-skip: Done from Up next went to ${JSON.stringify(where)}`);
  }
  // end-message: the coach's one line and the results sheet after a mate, a loss on time with two
  // moments to fix, and a resignation.
  if (R('end-message')) {
    const coachLine = () => p.evaluate(() => (window.__play.getState().game?.feed ?? []).filter((f) => f.kind === 'result').map((f) => f.text.join(' ')).pop() ?? null);
    const leave = async () => {
      await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
      await home();
      await p.waitForTimeout(800);
    };
    // A mate.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__play.getState().newGame('w', 400, '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'tom'));
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(600);
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await p.waitForTimeout(1100);
    let line = await coachLine();
    if (line !== 'Ra8# — back-rank mate. Well played.') errors.push(`end-message: after a mate the coach says ${line}`);
    await shot('r5-end-mate-coach');
    await p.waitForTimeout(6000);
    await shot('r5-end-mate-sheet');
    await leave();
    // A loss on time, with two slips of yours (the clock runs out on the board).
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const { tryMove } = await import(find('/src/lib/chess/game.ts'));
      // Black keeps a pawn, so running out of time loses (against a bare king it would be a draw).
      const start = '6k1/1R6/7p/8/8/8/8/R3K3 w - - 0 1';
      const route = ['e1d1', 'd1c1', 'c1c2', 'c2d2', 'd2e2', 'e2f2', 'f2f3', 'f3e3', 'e3d3', 'd3c3', 'c3c4', 'c4d4'];
      const SLIP = new Set([3, 9]);
      let fen = start;
      const plies = [];
      route.forEach((u, i) => {
        const w = tryMove(fen, u);
        const slip = SLIP.has(i);
        plies.push({ san: w.move.san, uci: u, fenBefore: fen, fenAfter: w.fen, color: 'w', isUser: true, evalAfter: { type: 'cp', value: slip ? -150 : 300 }, classification: slip ? 'mistake' : 'good', comment: slip ? { text: [], themes: ['backRankMate'], ruleIds: [], arrows: [], highlights: [], bestUci: 'a1a8', bestSan: 'Ra8#', replyLine: [] } : undefined });
        fen = w.fen;
        const mv = ['g8h8', 'h8g8'].map((m) => tryMove(fen, m)).find(Boolean);
        plies.push({ san: mv.move.san, uci: mv.move.lan, fenBefore: fen, fenAfter: mv.fen, color: 'b', isUser: false, evalAfter: { type: 'cp', value: 300 } });
        fen = mv.fen;
      });
      await db.current.put({ id: 'play', userColor: 'w', elo: 400, opponentId: 'tom', startFen: start, startedAt: Date.now() - 400000, plies, takebacks: 0, hintsUsed: 0, told: [], timeControl: '60+0', clock: { w: 1200, b: 50000, turnStart: Date.now() } });
    });
    await p.evaluate(() => window.__play.getState().load());
    await p.waitForTimeout(3200);
    line = await coachLine();
    if (line !== 'Grandpa Tom got you this time. 2 moments to fix in the review.') errors.push(`end-message: after a loss with slips the coach says ${line}`);
    await shot('r5-end-loss-coach');
    await p.waitForTimeout(6000);
    await shot('r5-end-loss-sheet');
    await leave();
    // A resignation before a move.
    await p.evaluate(() => window.__play.getState().newGame('w', 400, undefined, 'tom'));
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.evaluate(() => window.__play.getState().resign());
    await p.waitForTimeout(1100);
    line = await coachLine();
    if (line !== 'Game over. The review shows where it turned.') errors.push(`end-message: after resigning the coach says ${line}`);
    await shot('r5-end-resign-coach');
    await p.waitForTimeout(6000);
    await shot('r5-end-resign-sheet');
    await leave();
  }
  if (R('more')) {
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(1500);
    await shot('r4-more');
    await home();
    await p.waitForTimeout(600);
  }
  if (R('puzzles-tab')) {
    await p.evaluate(() => window.__nav.getState().setTab('puzzles'));
    await p.waitForTimeout(2000);
    await shot('r4-puzzles-tab');
    await p.evaluate(() => document.querySelectorAll('.overflow-y-auto').forEach((e) => e.scrollTo(0, 9999)));
    await p.waitForTimeout(400);
    await shot('r4-puzzles-tab-bottom');
    await push({ name: 'customPuzzles' });
    await p.waitForTimeout(1500);
    await shot('r4-custom');
    await home();
    await p.waitForTimeout(600);
  }

  // over-win-long: a longer won game (17 moves of yours, the last a mate), so the results sheet has
  // all three stat tiles: Rating, Accuracy and Game rating.
  if (R('over-win-long')) {
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const { tryMove } = await import(find('/src/lib/chess/game.ts'));
      const start = '6k1/1R6/8/8/8/8/8/R3K3 w - - 0 1';
      const route = ['e1d1', 'd1c1', 'c1c2', 'c2d2', 'd2e2', 'e2f2', 'f2f3', 'f3e3', 'e3d3', 'd3c3', 'c3c4', 'c4d4', 'd4e4', 'e4f4', 'f4g4', 'g4h4'];
      const loss = [10, 60, 25, 80, 15, 40, 120, 35, 20, 55, 30, 90, 15, 45, 25, 70];
      let fen = start;
      let ev = 500;
      const plies = [];
      route.forEach((u, i) => {
        const w = tryMove(fen, u);
        ev -= loss[i];
        plies.push({ san: w.move.san, uci: u, fenBefore: fen, fenAfter: w.fen, color: 'w', isUser: true, evalAfter: { type: 'cp', value: ev }, classification: loss[i] >= 90 ? 'inaccuracy' : 'good' });
        fen = w.fen;
        // Black's king steps between g8 and h8 (Rb7 holds the seventh rank).
        const mv = ['g8h8', 'h8g8'].map((m) => tryMove(fen, m)).find(Boolean);
        ev += 30;
        plies.push({ san: mv.move.san, uci: mv.move.lan, fenBefore: fen, fenAfter: mv.fen, color: 'b', isUser: false, evalAfter: { type: 'cp', value: ev } });
        fen = mv.fen;
      });
      await db.current.put({ id: 'play', userColor: 'w', elo: 400, opponentId: 'tom', startFen: start, startedAt: Date.now() - 420000, plies, takebacks: 0, hintsUsed: 0, told: [] });
      // Three earlier games with an accuracy, so the tile has its average (round 6).
      const prior = (k, acc) => ({ userColor: 'w', elo: 400, opponentId: 'tom', startFen: start, startedAt: Date.now() - (k + 1) * 864e5 - 6e5, endedAt: Date.now() - (k + 1) * 864e5, takebacks: 0, hintsUsed: 0, told: [], result: '1-0', reason: 'checkmate', userResult: 'win', plies: [], summary: { accuracy: acc, counts: { best: 5, good: 1, inaccuracy: 0, mistake: 0, blunder: 0 }, biggestMistakePly: null } });
      if ((await db.games.toArray()).filter((g) => Object.values(g.summary?.counts ?? {}).some((n) => n > 0)).length < 3) await db.games.bulkAdd([prior(3, 55), prior(4, 58), prior(5, 61)]);
    });
    await p.evaluate(() => window.__play.getState().load());
    await waitTurn();
    await p.waitForTimeout(700);
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await p.waitForTimeout(7500);
    const tiles = await p.evaluate(() => [...document.querySelectorAll('[data-testid="results-sheet"] .pp-stat')].map((e) => e.textContent).join(' | '));
    if (!/Game rating/.test(tiles)) errors.push(`over-win-long: tiles ${tiles}`);
    // Round 6: the accuracy has its context, your average over the previous games.
    const avg = await p.locator('[data-testid="results-accuracy-avg"]').textContent().catch(() => null);
    // Round 7: "avg 59%" on its own line under "Accuracy", no dot.
    if (!/^Accuracyavg \d+\.\d$/.test(avg ?? '')) errors.push(`over-win-long: the accuracy label reads ${avg}`);
    await shot('r4-over-win-long');
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await home();
    await p.waitForTimeout(800);
  }

  // odo-zoom: every rolling number cropped at 3x (the results tile, More, Profile, the path card,
  // the Home header). Each digit strip must be exactly one line high: a taller line box lets the
  // digits above and below show through (round 5, 0.1).
  if (R('odo-zoom')) {
    const zoom = async (name, sel, pad = 8) => {
      const el = p.locator(sel).first();
      if (!(await el.count())) return errors.push(`odo-zoom: no ${sel} for ${name}`);
      await el.scrollIntoViewIfNeeded().catch(() => {});
      const spill = await el.evaluate((root) =>
        [...(root.matches('.odo') ? [root] : root.querySelectorAll('.odo'))].flatMap((o) => [...o.querySelectorAll('.st i')]).filter((i) => i.getBoundingClientRect().height > 0 && Math.abs(parseFloat(getComputedStyle(i).lineHeight) - i.getBoundingClientRect().height) > 0.5).length,
      );
      if (spill) errors.push(`odo-zoom: ${name}: ${spill} digits taller or shorter than their line`);
      const cdp = await p.context().newCDPSession(p);
      const metrics = (dpr) => cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dpr, mobile: W < 700 });
      await metrics(3);
      await p.waitForTimeout(250);
      const b = await el.boundingBox();
      if (b) await p.screenshot({ path: join(OUT, `${tag}-r5-odo-${name}.png`), clip: { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + 2 * pad, height: b.height + 2 * pad } });
      await metrics(2);
      await cdp.detach();
      await p.waitForTimeout(150);
    };
    // The results tile, after a mate.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__play.getState().newGame('w', 400, '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'tom'));
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(600);
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await p.waitForTimeout(8000);
    await zoom('results', '[data-testid="results-rating"]');
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await home();
    await p.waitForTimeout(1500);
    await zoom('home', '[data-testid="home-rating"]');
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(2500);
    await zoom('more', '[data-testid="more-rating"]');
    await home();
    await push({ name: 'profile' });
    await p.waitForTimeout(2500);
    await zoom('profile', '.odo >> visible=true');
    await home();
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3000);
    await zoom('path', '[data-testid="path-total"]');
    await home();
    await p.waitForTimeout(500);
  }

  // opponent-badges, insights-skills (Phase 4).
  if (R('opponent-badges') || R('badge-sheet')) {
    // Three of Tom's eight badges: the card's badge line, its sheet, and the picker.
    await kv('opponentStats', { tom: { w: 3, l: 1, d: 0, stars: 3, bestAccuracy: 80, badges: ['white', 'clean', 'mate'], streak: 1 } });
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      (await import(find('/src/lib/changes.ts'))).announceChange('records');
    });
    await p.evaluate(() => (window.__play.getState().leaveGame?.(), window.__settings.getState().set({ opponentId: 'tom' })));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(400);
    await home();
    await p.waitForTimeout(1500);
    const line = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="badge-line"]');
      return el ? { held: el.getAttribute('data-held'), text: el.textContent, gold: el.querySelectorAll('[data-on]').length } : null;
    });
    if (!line || line.held !== '3' || line.gold !== 3 || !/3\/8 · Next: With Black/.test(line.text ?? '')) errors.push(`opponent-badges: the badge line reads ${JSON.stringify(line)}`);
    if (await p.locator('[data-testid="rivalry"]').count()) errors.push('opponent-badges: the separate badge row is still on Home');
    if (await p.evaluate(() => /in a row — keep it going/.test(document.body.textContent ?? ''))) errors.push('opponent-badges: the win-streak banner is still on Home');
    await shot('r4-opponent-badges');
    await p.locator('[data-testid="badge-line"]').click();
    await p.waitForTimeout(900);
    const sheet = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="badge-sheet"]');
      return el ? { tiles: el.querySelectorAll('[data-badge-tile]').length, on: el.querySelectorAll('[data-badge-tile][data-on]').length, challenge: el.querySelector('[data-testid="badge-challenge"]')?.textContent ?? '' } : null;
    });
    if (!sheet || sheet.tiles !== 8 || sheet.on !== 3 || !/3 of 7 badges/.test(sheet.challenge)) errors.push(`badge-sheet: ${JSON.stringify(sheet)}`);
    await shot('r5-badge-sheet');
    await p.locator('[data-testid="badge-sheet"] button[aria-label="Close"]').click().catch(() => {});
    await p.waitForTimeout(700);
    await p.evaluate(() => document.querySelectorAll('.overflow-y-auto').forEach((e) => e.scrollTo(0, 0)));
    await p.locator('[aria-label="Change opponent"]').click();
    await p.waitForTimeout(1200);
    await shot('r4-opponent-picker');
    await p.keyboard.press('Escape').catch(() => {});
    await p.locator('button:has-text("Done")').last().click().catch(() => {});
    await p.waitForTimeout(500);
  }
  if (R('insights-skills')) {
    await push({ name: 'insights' });
    await p.waitForTimeout(1800);
    if (!(await p.locator('[data-testid="insights-skills"]').count())) errors.push('insights-skills: no Skills section');
    await shot('r4-insights-skills');
    await home();
    await p.waitForTimeout(500);
    // An old Skill tree link opens Insights at Skills.
    await push({ name: 'skills' });
    await p.waitForTimeout(1500);
    const inView = await p.evaluate(() => {
      const r = document.querySelector('#skills')?.getBoundingClientRect();
      return !!r && r.top >= 0 && r.top < innerHeight / 2;
    });
    if (!inView) errors.push('insights-skills: the skills link did not open at Skills');
    await home();
    await p.waitForTimeout(500);
  }
  // profile-cc: a chess.com import at 512 rapid and a game rating of 284. Profile offers to start
  // there; "Not now" hides it; the start sets the rating and says how many looks it unlocked; the
  // chess.com account card has the same action as a row.
  if (R('profile-cc')) {
    const saved = await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db, kvGet } = await import(find('/src/lib/db.ts'));
      const { parseCcGame } = await import(find('/src/lib/chesscom/parse.ts'));
      const pgn = '[White "Opp_123"]\n[Black "MyName"]\n[Result "0-1"]\n[TimeControl "600"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Bc5 5. O-O d6 0-1';
      const g = parseCcGame({ url: 'https://www.chess.com/game/live/1', pgn, time_control: '600', time_class: 'rapid', end_time: Math.floor(Date.now() / 1000) - 3600, rated: true, uuid: 'seed-512', rules: 'chess', white: { username: 'Opp_123', rating: 540, result: 'resigned' }, black: { username: 'MyName', rating: 512, result: 'win' } }, 'MyName');
      await db.imported.bulkPut([g]);
      const keep = { gameRating: await kvGet('gameRating', null), seen: await kvGet('cosmeticsSeen', []) };
      window.__settings.getState().set({ ccUsername: 'MyName', ccAutoSync: false });
      return keep;
    });
    await kv('gameRating', { rating: 284, peak: 300, games: 12, history: [{ at: Date.now(), rating: 284 }] });
    await kv('ccStartHidden', null);
    await push({ name: 'profile' });
    await p.waitForTimeout(1500);
    const card = p.locator('[data-testid="cc-start"]');
    const text = (await card.locator('p').first().textContent().catch(() => '')).replace(/^chess\.com/, '').trim();
    if (text !== 'Your chess.com rapid rating is 512. Start your rating here at 512?') errors.push(`profile-cc: the card reads "${text}"`);
    if ((await card.locator('button').first().textContent().catch(() => '')) !== 'Start at 512') errors.push('profile-cc: no "Start at 512"');
    await shot('r5-profile-cc');
    await p.locator('[data-testid="cc-start-later"]').click();
    await p.waitForTimeout(400);
    if (await card.count()) errors.push('profile-cc: "Not now" left the card');
    await home();
    await push({ name: 'profile' });
    await p.waitForTimeout(1200);
    if (await card.count()) errors.push('profile-cc: the card came back after "Not now"');
    await kv('ccStartHidden', null);
    await home();
    await push({ name: 'profile' });
    await p.waitForTimeout(1200);
    await p.locator('[data-testid="cc-start-go"]').click();
    await p.waitForTimeout(1200);
    const done = await p.locator('[data-testid="cc-start-done"]').textContent().catch(() => null);
    if (!/^Rating set to 512\. \d+ new looks? in your Collection\.$/.test(done ?? '')) errors.push(`profile-cc: the confirmation reads "${done}"`);
    const top = await p.evaluate(() => document.querySelector('[data-testid="profile-rating"]')?.textContent);
    if (!top?.endsWith('Rating 512')) errors.push(`profile-cc: the header reads "${top}"`);
    if (await p.locator('[data-testid="delta-chip"]').count()) errors.push('profile-cc: a delta chip after the start');
    const botsSub = await p.locator('text=/^Started at 512 · /').count();
    if (!botsSub) errors.push('profile-cc: the Bots row does not read "Started at 512 · …"');
    await shot('r5-profile-cc-done');
    await p.locator('[data-testid="cc-start-done"]').click();
    await p.waitForTimeout(1200);
    const at = await p.evaluate(() => window.__nav.getState().stack.at(-1)?.name);
    if (at !== 'collection') errors.push(`profile-cc: the confirmation opened ${at}`);
    await home();
    // The same action on the chess.com account card (Settings).
    await kv('gameRating', { rating: 284, peak: 512, games: 3, history: [{ at: Date.now(), rating: 284 }] });
    await push({ name: 'settings' });
    await p.waitForTimeout(1500);
    const row = p.locator('[data-testid="cc-start-row"]');
    await row.scrollIntoViewIfNeeded().catch(() => {});
    await p.waitForTimeout(300);
    if (!(await row.count())) errors.push('profile-cc: no row on the chess.com account card');
    else await shot('r5-profile-cc-row');
    await home();
    await inPage(async (keep) => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db, kvSet } = await import(find('/src/lib/db.ts'));
      await db.imported.clear();
      if (keep.gameRating) await kvSet('gameRating', keep.gameRating);
      else await db.kv.delete('gameRating');
      await kvSet('cosmeticsSeen', keep.seen);
      await db.kv.delete('keptPeak');
      await db.kv.delete('ccStartHidden');
      window.__settings.getState().set({ ccUsername: '' });
    }, saved);
    await p.waitForTimeout(400);
  }
  // colour-alternate: an install still on the old White default moves to Alternate (the one-time
  // line under the chips), the chip names the next game's colour, a finished game flips it, and a
  // rematch swaps colours (its versus card says so).
  if (R('colour-alternate')) {
    const imp = (path) => inPage(async (path) => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      return !!(await import(find(path)));
    }, path);
    await imp('/src/lib/colour.ts');
    const chipOf = () => p.evaluate(() => {
      const c = [...document.querySelectorAll('[data-testid="colour-chip"]')].find((e) => e.offsetParent);
      return c ? `${c.textContent.trim()}:${c.getAttribute('data-dot')}` : null;
    });
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      await db.kv.bulkDelete(['colourAlternateV1', 'lastColour', 'colourNews']);
      window.__settings.getState().set({ colorPref: 'w' });
      await (await import(find('/src/lib/colour.ts'))).migrateColour();
    });
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    if ((await p.evaluate(() => window.__settings.getState().colorPref)) !== 'alternate') errors.push('colour-alternate: the migration did not move White to Alternate');
    let chip = await chipOf();
    if (chip !== 'White:half') errors.push(`colour-alternate: before a game the chip reads ${chip}`);
    if (!(await p.locator('[data-testid="colour-news"]').count())) errors.push('colour-alternate: no one-time line after the migration');
    await shot('r6-colour-news');
    await p.locator('button:has-text("Options")').first().click();
    await p.waitForTimeout(800);
    const segs = await p.evaluate(() => [...document.querySelectorAll('[data-value]')].filter((e) => e.offsetParent && ['w', 'b', 'alternate', 'random'].includes(e.getAttribute('data-value'))).map((e) => `${e.getAttribute('data-value')}:${e.scrollWidth > e.clientWidth + 1 ? 'clipped' : 'fits'}`).join(','));
    if (segs !== 'w:fits,b:fits,alternate:fits,random:fits') errors.push(`colour-alternate: the You play row reads ${segs}`);
    const hint = await p.locator('[data-testid="colour-hint"]').textContent().catch(() => null);
    if (!/Next game: White\./.test(hint ?? '')) errors.push(`colour-alternate: the hint reads ${hint}`);
    await shot('r6-colour-options');
    await p.keyboard.press('Escape');
    await p.locator('button:has-text("Done")').last().click().catch(() => {});
    await p.waitForTimeout(500);
    // A finished game as White: the chip turns to Black and the one-time line goes.
    await p.evaluate(() => window.__play.getState().newGame('w', 400, '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'tom'));
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(500);
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await p.locator('[data-testid="results-sheet"]').waitFor({ timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(2500);
    // Rematch from the results sheet: colours swap.
    await p.locator('[data-testid="results-sheet"] button:has-text("Rematch")').click();
    await p.waitForTimeout(700);
    const vs = await p.evaluate(() => document.querySelector('[data-testid="versus"]')?.textContent ?? '');
    if (!/Black/.test(vs)) errors.push(`colour-alternate: the rematch's versus card reads ${vs}`);
    await shot('r6-colour-rematch-versus');
    const uc = await p.evaluate(() => window.__play.getState().game?.userColor);
    if (uc !== 'b') errors.push(`colour-alternate: the rematch gave ${uc}`);
    await p.waitForTimeout(1500);
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    // The rematch's colour (Black) is the last colour: next is White. The one-time line has gone.
    chip = await chipOf();
    if (chip !== 'White:half') errors.push(`colour-alternate: after the rematch the chip reads ${chip}`);
    if (await p.locator('[data-testid="colour-news"]').count()) errors.push('colour-alternate: the one-time line stayed after a game');
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      await (await import(find('/src/lib/colour.ts'))).setLastColour('w');
    });
    await p.waitForTimeout(500);
    chip = await chipOf();
    if (chip !== 'Black:half') errors.push(`colour-alternate: after a game as White the chip reads ${chip}`);
    await shot('r6-colour-after');
  }
  // Three calendar weeks of play (app and chess.com games, fixes, puzzles, training days), for Your
  // week and Game history. The week before last is weaker, so last week has trends to show.
  const seedWeeks = () => inPage(async () => {
    const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
    const { db, kvSet } = await import(find('/src/lib/db.ts'));
    const { weekStart, nextWeek } = await import(find('/src/lib/dates.ts'));
    const F = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const now = Date.now();
    const thisW = weekStart(now);
    const lastW = nextWeek(thisW, -1);
    const prevW = nextWeek(thisW, -2);
    const H = 3600e3;
    const ply = (theme) => ({ san: 'e4', uci: 'e2e4', fenBefore: F, fenAfter: F, color: 'w', isUser: true, classification: theme ? 'mistake' : 'good', comment: theme ? { themes: [theme], text: [], ruleIds: [], arrows: [], highlights: [] } : undefined });
    const game = (endedAt, res, acc, bl, theme, o = {}) => ({
      userColor: o.color ?? 'w', elo: o.elo ?? 400, opponentId: o.opp ?? 'tom', startFen: F, startedAt: endedAt - 6e5, endedAt, takebacks: 0, hintsUsed: 0, told: [],
      result: res === 'win' ? '1-0' : res === 'loss' ? '0-1' : '1/2-1/2', reason: res === 'draw' ? 'repetition' : 'checkmate', userResult: res,
      plies: [ply(theme), ply(null)],
      summary: { accuracy: acc, counts: { best: 4, good: 2, inaccuracy: 1, mistake: theme ? 1 : 0, blunder: bl }, biggestMistakePly: 0 },
    });
    await Promise.all([db.games.clear(), db.imported.clear(), db.attempts.clear(), db.activity.clear()]);
    // The week before last: 4 games, weaker.
    const prev = [game(prevW + 26 * H, 'loss', 50, 3, 'fork'), game(prevW + 50 * H, 'win', 54, 3, null), game(prevW + 74 * H, 'loss', 51, 2, 'defense'), game(prevW + 98 * H, 'win', 57, 2, null)];
    // Last week: 4 app games (one on Sunday 23:59) and 2 on chess.com; "Spotting threats" in 4 of the 6.
    const last = [game(lastW + 34 * H, 'win', 64, 1, 'defense'), game(lastW + 58 * H, 'loss', 56, 2, 'defense', { opp: 'maya', elo: 600, color: 'b' }), game(lastW + 82 * H, 'win', 67, 1, null, { color: 'b' }), game(nextWeek(lastW) - 60e3, 'win', 63, 2, 'fork')];
    // This week: a Monday 00:01 game (when it's past), then two more today.
    const mine = [game(Math.min(thisW + 60e3, now - 3 * H), 'win', 71, 0, null), game(Math.max(thisW + 2 * 60e3, now - 2 * H), 'loss', 59, 1, 'defense', { color: 'b' }), game(Math.max(thisW + 3 * 60e3, now - H), 'win', 88, 0, null)];
    await db.games.bulkAdd([...prev, ...last, ...mine]);
    const cc = (endedAt, myRating, res, theme, name) => ({ ...game(endedAt, res, 58, 1, theme), id: `cc:seed${endedAt}`, source: 'chess.com', analyzed: true, timeClass: 'rapid', myRating, elo: 520, opponentName: name, url: '', pgn: '', timeControl: '600' });
    await db.imported.bulkAdd([cc(prevW + 60 * H, 512, 'loss', null, 'kasparov_fan'), cc(lastW + 70 * H, 520, 'win', 'defense', 'anna_k'), cc(lastW + 100 * H, 530, 'loss', 'defense', 'bentley42')]);
    // The game rating after each app game.
    const ratings = [262, 270, 276, 284, 300, 292, 310, 326, 334, 330, 344];
    const appGames = [...prev, ...last, ...mine];
    await kvSet('gameRating', { rating: 344, peak: 344, games: appGames.length, history: appGames.map((g, i) => ({ at: g.endedAt, rating: ratings[i] })) });
    // Fixes and puzzles last week: 7 of 9 moments, 12 puzzles; training days: 5 last week, 2 this week.
    const att = (at, success, source) => ({ puzzleId: `p${at}${source}`, at, success, puzzleRating: 800, ratingBefore: 0, ratingAfter: 0, themes: [], source, hintsUsed: 0 });
    await db.attempts.bulkAdd([...Array.from({ length: 9 }, (_, i) => att(lastW + (30 + i) * H, i < 7, 'review')), ...Array.from({ length: 12 }, (_, i) => att(lastW + (40 + i) * H, true, 'path'))]);
    const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const rows = [0, 1, 2, 3, 5].map((k) => ({ day: day(lastW + k * 24 * H + 12 * H), puzzles: 3, games: 1, reviews: 1 }));
    rows.push({ day: day(now), puzzles: 2, games: 2, reviews: 0 });
    if (day(thisW) !== day(now)) rows.push({ day: day(thisW + 12 * H), puzzles: 0, games: 1, reviews: 0 });
    await db.activity.bulkPut(rows);
    await db.kv.delete('weekRecap');
    (await import(find('/src/lib/changes.ts'))).announceChange('rating');
  });

  // week-card / week-sheet: Home's This week card in its "last week" state (the first visit of a
  // new week), the Your week sheet on both tabs (focus, chess.com line, trends), the normal card
  // with its line, Profile's row, and an empty week.
  if (R('week-card') || R('week-sheet')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await seedWeeks();
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1800);
    const card = p.locator('[data-testid="week-card"]');
    await card.scrollIntoViewIfNeeded().catch(() => {});
    const state = await card.getAttribute('data-state').catch(() => null);
    const cardText = await card.textContent().catch(() => '');
    if (state !== 'last') errors.push(`week-card: on a new week's first visit the card is ${state}`);
    if (!/^Last week\+42 · 6 games · 1\.3 blunders a game/.test(cardText ?? '')) errors.push(`week-card: the last-week card reads ${cardText}`);
    await shot('r6-week-card-last');
    await card.click();
    await p.waitForTimeout(1500);
    const sheet = p.locator('[data-testid="week-sheet"]');
    if ((await sheet.getAttribute('data-tab').catch(() => null)) !== 'last') errors.push('week-sheet: the card did not open on Last week');
    const read = (sel) => p.locator(`[data-testid="week-sheet"] ${sel}`).first().textContent().catch(() => null);
    const rating = await read('[data-testid="week-rating"]');
    if (!/^Rating284326\+42chess\.comrapid 512 → 530\+18$/.test((rating ?? '').replace(/\s+/g, ' ').replace(/ ?(→) ?/g, ' → ').replace(/Rating ?/, 'Rating').replace(/ (?=\d{3}\+)/, ''))) {
      if (!/284/.test(rating ?? '') || !/326/.test(rating ?? '') || !/\+42/.test(rating ?? '') || !/rapid 512 → 530/.test(rating ?? '') || !/\+18/.test(rating ?? '')) errors.push(`week-sheet: the rating reads ${rating}`);
    }
    const tiles = await p.evaluate(() => [...document.querySelectorAll('[data-testid="week-sheet"] [data-testid="week-tile"]')].map((t) => t.textContent).join(' | '));
    if (!/^6Games4W · 0D · 2L · 2 on chess\.com \| 61\.0Accuracywas 54\.0 \| 1\.3Blunders a gamewas 2\.2 \| 5\/7Training daysgoal met$/.test(tiles)) errors.push(`week-sheet: the tiles read ${tiles}`);
    const extra = await read('[data-testid="week-extra"]');
    if (extra !== 'Moments fixed: 7 of 9 · Puzzles solved: 12') errors.push(`week-sheet: the line under the tiles reads ${extra}`);
    const focus = await read('[data-testid="week-focus"]');
    if (!/Spotting threats/.test(focus ?? '') || !/Came up in 4 of 6 games\. After your opponent moves/.test(focus ?? '')) errors.push(`week-sheet: the focus reads ${focus}`);
    await shot('r6-week-sheet-last');
    await p.locator('[data-testid="week-sheet"] button:has-text("This week")').click();
    await p.waitForTimeout(900);
    await shot('r6-week-sheet-this');
    const tiles2 = await p.evaluate(() => [...document.querySelectorAll('[data-testid="week-sheet"] [data-testid="week-tile"]')].map((t) => t.textContent).join(' | '));
    if (!/^3Games2W · 0D · 1L/.test(tiles2)) errors.push(`week-sheet: this week's tiles read ${tiles2}`);
    await p.locator('[data-testid="week-sheet"] [aria-label="Close"]').click();
    await p.waitForTimeout(900);
    const state2 = await card.getAttribute('data-state').catch(() => null);
    const line = await p.locator('[data-testid="week-line"]').textContent().catch(() => null);
    if (state2 !== 'normal') errors.push(`week-card: after opening, the card is ${state2}`);
    if (line !== '+18 this week · 3 games') errors.push(`week-card: the line reads ${line}`);
    await shot('r6-week-card');
    // Practise it opens practice on the theme.
    await card.click();
    await p.waitForTimeout(900);
    await p.locator('[data-testid="week-sheet"] button:has-text("Last week")').click();
    await p.waitForTimeout(900);
    await p.locator('[data-testid="week-practise"]').click();
    await p.waitForTimeout(1200);
    const top = await p.evaluate(() => window.__nav.getState().stack.at(-1));
    if (top?.name !== 'practice' || top?.theme !== 'defense') errors.push(`week-sheet: Practise it opened ${JSON.stringify(top)}`);
    await p.evaluate(() => window.__nav.getState().pop());
    await p.waitForTimeout(800);
    // Profile → Activity: one row opens the same sheet.
    await push({ name: 'profile' });
    await p.waitForTimeout(1500);
    await p.locator('button:has-text("Activity")').first().click();
    await p.waitForTimeout(800);
    const row = p.locator('[data-testid="week-row"]');
    await row.scrollIntoViewIfNeeded().catch(() => {});
    const rowText = await row.textContent().catch(() => null);
    if (rowText !== 'Your week · +18 · 3 games') errors.push(`week-row: the Profile row reads ${rowText}`);
    await shot('r6-week-row');
    await home();
    await p.waitForTimeout(500);
    // An empty week.
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const { weekStart } = await import(find('/src/lib/dates.ts'));
      const t = weekStart(Date.now());
      await db.games.where('endedAt').aboveOrEqual(t).delete();
      await db.attempts.where('at').aboveOrEqual(t).delete();
    });
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1500);
    await card.click();
    await p.waitForTimeout(1200);
    const empty = await p.locator('[data-testid="week-empty"]').textContent().catch(() => null);
    if (empty !== 'Nothing played this week yet. One game or a few puzzles is enough to start.') errors.push(`week-sheet: an empty week reads ${empty}`);
    await shot('r6-week-sheet-empty');
    await p.locator('[data-testid="week-sheet"] [aria-label="Close"]').click();
    await p.waitForTimeout(800);
  }
  // week-reduced: with reduced animations the Your week sheet fades in without its slide, and the
  // card's change from "last week" back to normal doesn't animate.
  if (R('week-reduced')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await seedWeeks();
    await p.evaluate(() => window.__settings.getState().set({ reduceAnimations: 'on' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1500);
    const card = p.locator('[data-testid="week-card"]');
    await card.scrollIntoViewIfNeeded().catch(() => {});
    if ((await card.getAttribute('data-state').catch(() => null)) !== 'last') errors.push('week-reduced: no last-week card to open');
    await card.click();
    const anim = await p.evaluate(() => new Promise((res) => requestAnimationFrame(() => {
      const panel = document.querySelector('[data-testid="week-sheet"]')?.closest('.safe-bottom, [class*="safe-pb-"]');
      const list = panel ? panel.getAnimations() : [];
      res({ panel: !!panel, slide: list.filter((a) => a.effect?.getKeyframes().some((k) => k.transform && k.transform !== 'none' && k.transform !== 'translateY(0px)')).length, fade: list.filter((a) => a.effect?.getKeyframes().some((k) => k.opacity !== undefined)).length });
    })));
    if (!anim.panel || anim.slide !== 0 || anim.fade < 1) errors.push(`week-reduced: the sheet opened with ${JSON.stringify(anim)}`);
    await p.waitForTimeout(600);
    await shot('r6-week-reduced');
    await p.locator('[data-testid="week-sheet"] [aria-label="Close"]').click();
    const cardAnim = await p.evaluate(() => new Promise((res) => setTimeout(() => {
      const c = document.querySelector('[data-testid="week-card"]');
      const moving = c ? [c, ...c.querySelectorAll('*')].flatMap((e) => e.getAnimations()).filter((a) => (a.effect?.getTiming().duration ?? 0) > 20).length : -1;
      res({ state: c?.getAttribute('data-state'), moving });
    }, 60)));
    if (cardAnim.state !== 'normal' || cardAnim.moving !== 0) errors.push(`week-reduced: the card changed with ${JSON.stringify(cardAnim)}`);
    await p.evaluate(() => window.__settings.getState().set({ reduceAnimations: 'off' }));
    await p.waitForTimeout(400);
  }

  // daily-short: a game finished today makes today's Daily training the short set (~5 min, 6
  // puzzles; Up next says so), and its done screen offers Keep going (6 more).
  if (R('daily-short')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const F = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
      // A clean win today (nothing to fix, so Up next moves on to Daily training).
      await db.games.add({ userColor: 'w', elo: 400, opponentId: 'tom', startFen: F, startedAt: Date.now() - 6e5, endedAt: Date.now() - 1000, takebacks: 0, hintsUsed: 0, told: [], result: '1-0', reason: 'checkmate', userResult: 'win', plies: [], summary: { accuracy: 90, counts: { best: 5, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 }, biggestMistakePly: null } });
      const { usePathStore } = await import(find('/src/lib/puzzles/path.ts')).catch(() => ({}));
      void usePathStore;
      (await import(find('/src/lib/store/daily.ts'))).useDaily.getState().reset();
    });
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1500);
    const up = p.locator('[data-testid="up-next"]');
    if ((await up.getAttribute('data-kind').catch(() => null)) === 'daily') {
      const t = await up.textContent();
      if (!/Daily training6 puzzles · ~5 min/.test(t ?? '')) errors.push(`daily-short: Up next reads ${t}`);
    }
    await push({ name: 'daily' });
    await p.waitForTimeout(1500);
    const plan = await p.locator('[data-testid="daily-plan"]').textContent().catch(() => null);
    if (plan !== 'Today’s plan (~5 min)') errors.push(`daily-short: the plan reads ${plan}`);
    await shot('r6-daily-short');
    await p.locator('button:has-text("Start training"), button:has-text("Train some more"), button:has-text("Continue session")').first().click();
    await p.waitForTimeout(3500);
    const n = await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const d = (await import(find('/src/lib/store/daily.ts'))).useDaily;
      const st = d.getState();
      const len = st.items.length;
      d.setState({ index: len, items: st.items.map((x) => ({ ...x, result: true })) });
      return { len, short: st.short };
    });
    if (n.len !== 6 || !n.short) errors.push(`daily-short: the session has ${n.len} items (short ${n.short})`);
    // Round 7: toasts wait for the done card, then come one at a time below the header.
    const seen = await p.evaluate(() => new Promise((res) => {
      let max = 0, early = 0, top = 999;
      const t0 = performance.now();
      const tick = () => {
        const ts = [...document.querySelectorAll('[data-testid="toasts"] > div')];
        const at = performance.now() - t0;
        if (at < 600 && ts.length) early++;
        max = Math.max(max, ts.length);
        ts.forEach((t) => (top = Math.min(top, t.getBoundingClientRect().top)));
        if (at < 4500) requestAnimationFrame(tick);
        else res({ max, early, top: Math.round(top) });
      };
      tick();
    }));
    if (seen.early || seen.max > 1 || (seen.max && seen.top < 56)) errors.push(`daily-short: toasts on the done card ${JSON.stringify(seen)}`);
    const more = p.locator('[data-testid="daily-more"]');
    if (!(await more.count())) errors.push('daily-short: no Keep going on the done screen');
    else if ((await more.textContent()) !== 'Keep going (6 more)') errors.push(`daily-short: Keep going reads ${await more.textContent()}`);
    await shot('r6-daily-done');
    await more.click().catch(() => {});
    await p.waitForTimeout(3500);
    const len2 = await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      return (await import(find('/src/lib/store/daily.ts'))).useDaily.getState().items.length;
    });
    if (len2 !== 12) errors.push(`daily-short: Keep going made ${len2} items`);
    await shot('r6-daily-more');
    await p.locator('button:has-text("Close")').first().click().catch(() => {});
    await p.waitForTimeout(500);
    await home();
    await p.waitForTimeout(500);
  }

  // history-filters: one row of chips (All · Wins · Losses · App · chess.com), week and month
  // headers with counts, a result chip with a source chip, the filter kept while the app is open,
  // and an empty filter.
  if (R('history-filters')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await seedWeeks();
    await push({ name: 'history' });
    await p.waitForTimeout(1500);
    const chips = await p.evaluate(() => [...document.querySelectorAll('[data-testid="history-chips"] button')].map((b) => `${b.textContent}${b.hasAttribute('data-on') ? '*' : ''}`).join(','));
    if (chips !== 'All*,Wins,Losses,App,chess.com') errors.push(`history-filters: the chips read ${chips}`);
    const heads = () => p.evaluate(() => [...document.querySelectorAll('[data-testid="history-header"]')].map((h) => h.textContent).join(' | '));
    let h = await heads();
    if (!/^This week · 3 \| Last week · 6 \| /.test(h)) errors.push(`history-filters: the headers read ${h}`);
    await shot('r6-history');
    await p.locator('[data-testid="history-chips"] button:has-text("Losses")').click();
    await p.locator('[data-testid="history-chips"] button:has-text("chess.com")').click();
    await p.waitForTimeout(500);
    h = await heads();
    if (!/^Last week · 1 \| [A-Z][a-z]+( \d{4})? · 1$/.test(h)) errors.push(`history-filters: Losses on chess.com read ${h}`);
    await shot('r6-history-filtered');
    // Kept while the app is open.
    await p.evaluate(() => window.__nav.getState().pop());
    await p.waitForTimeout(700);
    await push({ name: 'history' });
    await p.waitForTimeout(1200);
    const kept = await p.evaluate(() => [...document.querySelectorAll('[data-testid="history-chips"] button[data-on]')].map((b) => b.textContent).join(','));
    if (kept !== 'Losses,chess.com') errors.push(`history-filters: the filter came back as ${kept}`);
    await p.locator('[data-testid="history-chips"] button:has-text("All")').click();
    await p.waitForTimeout(400);
    h = await heads();
    if (!/^This week · 3 \| Last week · 6/.test(h)) errors.push(`history-filters: All did not clear the filter (${h})`);
    // Without chess.com games (a username set): the import line.
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      await (await import(find('/src/lib/db.ts'))).db.imported.clear();
      window.__settings.getState().set({ ccUsername: 'MyName', ccAutoSync: false });
    });
    await p.evaluate(() => window.__nav.getState().pop());
    await p.waitForTimeout(700);
    await push({ name: 'history' });
    await p.waitForTimeout(1200);
    await p.locator('[data-testid="history-chips"] button:has-text("chess.com")').click();
    await p.waitForTimeout(400);
    const empty = await p.locator('[data-testid="history-empty"]').textContent().catch(() => null);
    if (empty !== 'Your chess.com games show up here once you import them from More › chess.com import.') errors.push(`history-filters: the empty filter reads ${empty}`);
    await shot('r6-history-empty');
    await p.locator('[data-testid="history-chips"] button:has-text("All")').click();
    await p.evaluate(() => window.__settings.getState().set({ ccUsername: '' }));
    await home();
    await p.waitForTimeout(500);
  }

  // backup-card: 10+ games and no backup: More shows the reminder above Settings; Later hides it for
  // 30 days; Settings says "Last backup: never".
  if (R('backup-card')) {
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      await db.kv.bulkDelete(['lastBackupAt', 'backupLaterUntil']);
    });
    if ((await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      return (await import(find('/src/lib/db.ts'))).db.games.count();
    })) < 10) await seedWeeks();
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(1500);
    const card = p.locator('[data-testid="backup-card"]');
    await card.scrollIntoViewIfNeeded().catch(() => {});
    if (!(await card.count())) errors.push('backup-card: no reminder with 10+ games and no backup');
    const order = await p.evaluate(() => {
      const c = document.querySelector('[data-testid="backup-card"]');
      const s = [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Settings'));
      return !!c && !!s && !!(c.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    if (!order) errors.push('backup-card: the reminder is not above Settings');
    await shot('r6-backup-card');
    await p.locator('[data-testid="backup-later"]').click();
    await p.waitForTimeout(400);
    await home();
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(1200);
    if (await card.count()) errors.push('backup-card: Later did not hide it');
    await push({ name: 'settings' });
    await p.waitForTimeout(1500);
    const last = p.locator('[data-testid="backup-last"]');
    await last.scrollIntoViewIfNeeded().catch(() => {});
    if ((await last.textContent().catch(() => null)) !== 'Last backup: never') errors.push(`backup-card: Settings reads ${await last.textContent().catch(() => null)}`);
    await shot('r6-backup-settings');
    await home();
    await p.waitForTimeout(500);
  }

  // play-coach-card: Home's Play card (no Coached / Match switch, no coach chip) and the Play Coach
  // card; both options sheets; a Play Coach game (Sam, the aids, "practice"); a real game (no aids).
  if (R('play-coach-card')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    const homeText = await p.locator('[data-testid="play-card"]').textContent();
    if (/Coached|Coach:|Match/.test(homeText ?? '')) errors.push(`play-coach-card: the Play card still reads ${homeText}`);
    const card = p.locator('[data-testid="play-coach-card"]');
    await card.scrollIntoViewIfNeeded().catch(() => {});
    const cardText = await card.textContent();
    if (!/Play Coach.*Sam plays at your level and teaches as you go\..*Easier.*Your level.*Harder/.test(cardText ?? '')) errors.push(`play-coach-card: the card reads ${cardText}`);
    await shot('r7-home-coach');
    await p.locator('[data-testid="play-card"] button:has-text("Options")').click();
    await p.waitForTimeout(800);
    const charOpts = await p.locator('[data-testid="options-sheet"] .section-title').allTextContents();
    if (charOpts.join(',') !== 'You play,Clock') errors.push(`play-coach-card: character options are ${charOpts.join(',')}`);
    await shot('r7-options-characters');
    await p.locator('[data-testid="options-sheet"] button:has-text("Done")').click();
    await p.waitForTimeout(600);
    await card.locator('button:has-text("Options")').click();
    await p.waitForTimeout(800);
    const coachOpts = await p.locator('[data-testid="options-sheet"] .section-title').allTextContents();
    if (coachOpts.join(',') !== 'You play,Sam talks') errors.push(`play-coach-card: Play Coach options are ${coachOpts.join(',')}`);
    await shot('r7-options-coach');
    await p.locator('[data-testid="options-sheet"] button:has-text("Done")').click();
    await p.waitForTimeout(600);
    // A Play Coach game: Sam at your level, all the help.
    await card.locator('button:has-text("Harder")').click();
    await p.locator('[data-testid="play-coach-button"]').click();
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(800);
    const cg = await p.evaluate(() => { const g = window.__play.getState().game; return { coach: g.coach, opp: g.opponentId, match: !!g.match, elo: g.elo }; });
    const rating = await p.evaluate(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      return (await import(find('/src/lib/playerRating.ts'))).getPlayerRating();
    });
    if (cg.coach !== 'harder' || cg.opp !== 'coach' || cg.match || cg.elo !== Math.max(100, Math.round(rating + 150))) errors.push(`play-coach-card: the coach game is ${JSON.stringify(cg)} (rating ${rating})`);
    const top = await p.evaluate(() => ({ title: document.querySelector('[data-testid="game-title"]')?.textContent, sub: document.querySelector('[data-testid="game-title"]')?.nextElementSibling?.textContent }));
    if (top.sub !== 'Harder · practice') errors.push(`play-coach-card: the top bar reads ${JSON.stringify(top)}`);
    const dock = await p.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent).filter((t) => /^(Hint|Take back|Threats)/.test(t ?? '')).length);
    if (dock < 3) errors.push('play-coach-card: no Hint / Take back / Threats in Play Coach');
    await shot('r7-coach-game');
    await p.evaluate(() => window.__play.getState().abandon?.());
    await p.waitForTimeout(500);
    // A real game against a character: no help at all.
    await p.evaluate(() => window.__play.getState().newGame('w', 400, undefined, 'tom', { match: true }));
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(800);
    const realDock = await p.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent).filter((t) => /^(Hint|Take back|Threats)/.test(t ?? '')).length);
    if (realDock) errors.push('play-coach-card: a real game shows help buttons');
    const sub = await p.evaluate(() => document.querySelector('[data-testid="game-title"]')?.nextElementSibling?.textContent);
    if (sub !== 'Rated · no clock') errors.push(`play-coach-card: a real game's top bar reads ${sub}`);
    await shot('r7-real-game');
    await p.evaluate(() => window.__play.getState().abandon?.());
    await p.evaluate(() => window.__settings.getState().set({ coachStrength: 'your' }));
    await home();
    await p.waitForTimeout(500);
  }

  // badges-new: the badge sheet with Comeback (id clean) and With a clock (id match), earned ones gold.
  if (R('badges-new')) {
    await kv('opponentStats', { tom: { w: 4, l: 1, d: 0, stars: 4, bestAccuracy: 80, badges: ['white', 'clean', 'match'], streak: 0 } });
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      (await import(find('/src/lib/changes.ts'))).announceChange('records');
    });
    await p.evaluate(() => window.__settings.getState().set({ opponentId: 'tom' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    await p.locator('[data-testid="badge-line"]').click();
    await p.waitForTimeout(900);
    const tiles = await p.evaluate(() => [...document.querySelectorAll('[data-badge-tile]')].map((t) => `${t.getAttribute('data-badge-tile')}${t.hasAttribute('data-on') ? '*' : ''}:${t.textContent}`));
    const want = ['clean*:ComebackWin a game you were losing', 'match*:With a clockWin a timed game'];
    for (const w of want) if (!tiles.includes(w)) errors.push(`badges-new: no tile ${w} (${tiles.join(' | ')})`);
    await shot('r7-badges-new');
    await p.locator('[data-testid="badge-sheet"] [aria-label="Close"]').click().catch(() => {});
    await p.waitForTimeout(600);
  }

  // home-characters: the Play card's "Plays:" line (a character's two types; Mei one of four), no
  // play-style row left in Options.
  if (R('home-characters')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ opponentId: 'jonas' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    const plays = await p.locator('[data-testid="plays-line"]').first().textContent();
    if (plays !== 'Plays:GambiteerTilter') errors.push(`home-characters: Jonas's line reads ${plays}`);
    const glyphs = await p.locator('[data-testid="plays-line"] svg, [data-testid="plays-line"] canvas, [data-testid="plays-line"] img').count();
    if (glyphs < 2) errors.push(`home-characters: ${glyphs} type glyphs on Jonas's line`);
    await shot('r7-home-characters');
    await p.evaluate(() => window.__settings.getState().set({ opponentId: 'mei' }));
    await p.waitForTimeout(800);
    const mei = await p.locator('[data-testid="plays-line"]').first().textContent();
    if (mei !== 'Plays one of:GambiteerPawn StormerTrapperEndgame Grinder') errors.push(`home-characters: Mei's line reads ${mei}`);
    await shot('r7-home-mei');
    await p.locator('[data-testid="play-card"] button:has-text("Options")').click();
    await p.waitForTimeout(800);
    const opts = await p.locator('[data-testid="options-sheet"]').textContent();
    if (/Classic|Opponent style|Human-like/.test(opts ?? '')) errors.push(`home-characters: the options still offer a play style (${opts})`);
    await p.locator('[data-testid="options-sheet"] button:has-text("Done")').click();
    await p.waitForTimeout(600);
    await p.evaluate(() => window.__settings.getState().set({ opponentId: 'tom' }));
  }

  // draw-offer: the bot's offer (Accept / Decline), "Draw declined", the dock's Draw button (from
  // move 10 only), and a draw by agreement on the results.
  if (R('draw-offer')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__play.getState().newGame('w', 1600, undefined, 'viktor', { match: true, timeControl: '600+0' }));
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(600);
    // No Sam in a real game: the versus card already said who you play and with which colour.
    if (await p.evaluate(() => /You[’']re playing|You have the (white|black) pieces/.test(document.body.textContent))) errors.push('draw-offer: Sam still opens a real game');
    const drawBtn = p.locator('button[aria-label="Draw"], button:has-text("Draw")').first();
    if (!(await drawBtn.count()) || !(await drawBtn.isDisabled())) errors.push('draw-offer: the Draw button is not there, or on before move 10');
    const offer = () => p.evaluate(() => { const s = window.__play; const g = s.getState().game; s.setState({ game: { ...g, draws: { ...g.draws, pending: 'bot', botCount: (g.draws?.botCount ?? 0) + 1, botAt: g.plies.length } } }); });
    await offer();
    await p.waitForTimeout(700);
    const banner = await p.locator('[data-testid="draw-offer"]').textContent().catch(() => null);
    if (banner !== 'Viktor offers a drawDeclineAccept') errors.push(`draw-offer: the banner reads ${banner}`);
    await shot('r7-draw-offer');
    await p.locator('[data-testid="draw-decline"]').click();
    await p.waitForTimeout(500);
    if (await p.locator('[data-testid="draw-offer"]').count()) errors.push('draw-offer: Decline left the banner up');
    // Your offer declined: the pill for 2 s.
    await p.evaluate(() => window.__play.setState({ drawDeclined: Date.now() }));
    await p.waitForTimeout(400);
    if (!(await p.locator('[data-testid="draw-declined"]').count())) errors.push('draw-offer: no "Draw declined" pill');
    await shot('r7-draw-declined');
    await p.waitForTimeout(2200);
    if (await p.locator('[data-testid="draw-declined"]').count()) errors.push('draw-offer: the pill stayed up');
    await offer();
    await p.waitForTimeout(600);
    await p.locator('[data-testid="draw-accept"]').click();
    await waitFor(p, ['over'], 15000);
    await p.waitForTimeout(3500);
    const over = await p.evaluate(() => window.__play.getState().over);
    if (over?.result !== '1/2-1/2' || over?.reason !== 'agreement') errors.push(`draw-offer: Accept ended the game as ${JSON.stringify(over)}`);
    const sub = await p.evaluate(() => document.body.textContent.includes('by agreement'));
    if (!sub) errors.push('draw-offer: the results do not say "by agreement"');
    await shot('r7-draw-agreed');
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await home();
    await p.waitForTimeout(500);
  }

  // Quick match: Home's Quick match side, pairing, the versus card, the game, the results sheet,
  // New opponent and the history tag.
  if (R('home-quick') || R('quick-pairing') || R('quick-game') || R('quick-results')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ playSide: 'quick', quickTimeControl: '600+0' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    const rating = await p.evaluate(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      return (await import(find('/src/lib/playerRating.ts'))).getPlayerRating();
    });
    const qline = await p.locator('[data-testid="quick-line"]').textContent().catch(() => null);
    if (qline !== `A new opponent near ${rating} every game`) errors.push(`home-quick: the line reads ${qline} (rating ${rating})`);
    const tcs = await p.evaluate(() => [...document.querySelectorAll('[data-testid="quick-tcs"] [role="radio"]')].map((b) => `${b.textContent}${b.getAttribute('aria-checked') === 'true' ? '*' : ''}`).join(','));
    if (tcs !== '3\u2009|\u20092,5 min,10 min*,15\u2009|\u200910,30 min') errors.push(`home-quick: the clocks read ${tcs}`);
    const fits = await p.evaluate(() => [...document.querySelectorAll('[data-testid="quick-tcs"] [role="radio"]')].every((b) => b.scrollWidth <= b.clientWidth + 1));
    if (!fits) errors.push('home-quick: a clock chip is clipped');
    if (!(await p.locator('[data-testid="quick-side"] [data-testid="stranger-avatar"]').count())) errors.push('home-quick: no default avatars');
    await shot('r7-home-quick');
    // Pairing at 15|10.
    await p.locator('[data-testid="quick-tcs"] [data-value="900+10"]').click();
    await p.locator('[data-testid="quick-play"]').click();
    await p.waitForTimeout(450);
    const pairing = await p.locator('[data-testid="pairing"]').textContent().catch(() => null);
    if (!/Finding an opponent….*15\s?\|\s?10 · Rated/.test(pairing ?? '')) errors.push(`quick-pairing: the pairing screen reads ${pairing}`);
    await shot('r7-quick-pairing');
    // The versus card: username, avatar and rating; no types.
    await p.waitForSelector('[data-testid="versus-name"]', { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(1600);
    const g = await p.evaluate(() => { const x = window.__play.getState().game; return { name: x?.stranger?.name, rating: x?.stranger?.rating, elo: x?.elo, tc: x?.timeControl, opp: x?.opponentId, types: x?.types }; });
    if (!g.name || g.elo !== g.rating || g.tc !== '900+10' || g.opp || Math.abs(g.rating - rating) > 100 || g.rating === rating) errors.push(`quick-game: the game is ${JSON.stringify(g)} (your rating ${rating})`);
    const vs = await p.locator('[data-testid="versus-name"]').textContent().catch(() => null);
    if (vs !== g.name) errors.push(`quick-game: the versus card reads ${vs}`);
    await shot('r7-quick-versus');
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn', 'botThinking'], 60000);
    await p.waitForTimeout(900);
    const top = await p.evaluate(() => ({ title: document.querySelector('[data-testid="game-title"]')?.textContent, sub: document.querySelector('[data-testid="game-title"]')?.nextElementSibling?.textContent }));
    if (top.title !== 'Quick match' || !/^Rated · 15\s?\|\s?10$/.test(top.sub)) errors.push(`quick-game: the top bar reads ${JSON.stringify(top)}`);
    const bar = await p.evaluate((name) => document.body.textContent.includes(name), g.name);
    if (!bar) errors.push('quick-game: the player bar has no username');
    if (await p.evaluate(() => /You[’']re playing|You have the (white|black) pieces/.test(document.body.textContent))) errors.push('quick-game: Sam opens the game');
    await shot('r7-quick-game');
    // The results sheet: their username and style, Rematch and New opponent, no badge row.
    await p.evaluate(() => window.__play.getState().resign());
    await waitFor(p, ['over'], 15000);
    await p.waitForTimeout(4500);
    const res = await p.evaluate(() => ({ opp: document.querySelector('[data-testid="results-opponent"]')?.textContent, style: document.querySelector('[data-testid="row-style"]')?.textContent, rivalry: !!document.querySelector('[data-testid="row-rivalry"]'), buttons: [...document.querySelectorAll('button')].map((b) => b.textContent?.trim()).filter((t) => t === 'Rematch' || t === 'New opponent' || t === 'New bot') }));
    if (res.opp !== g.name || !/^.+(Their style: .+|No particular style)$/.test(res.style ?? '') || res.rivalry || !res.buttons.includes('New opponent') || res.buttons.includes('New bot')) errors.push(`quick-results: the sheet reads ${JSON.stringify(res)}`);
    const btn = await p.locator('[data-testid="results-new-opponent"]').evaluate((b) => ({ fits: b.scrollWidth <= b.clientWidth + 1, h: b.getBoundingClientRect().height })).catch(() => null);
    if (!btn || !btn.fits || btn.h > 56) errors.push(`quick-results: the New opponent button wraps or clips (${JSON.stringify(btn)})`);
    await shot('r7-quick-results');
    // New opponent: pairing again, then someone else.
    await p.locator('button:has-text("New opponent")').click();
    await p.waitForTimeout(400);
    if (!(await p.locator('[data-testid="pairing"]').count())) errors.push('quick-results: New opponent did not pair');
    await p.waitForTimeout(2200);
    const g2 = await p.evaluate(() => window.__play.getState().game?.stranger?.name);
    if (!g2 || g2 === g.name) errors.push(`quick-results: New opponent gave ${g2}`);
    await p.evaluate(() => window.__play.getState().endIntro());
    await p.waitForTimeout(600);
    await p.evaluate(() => window.__play.getState().abort?.());
    await p.waitForTimeout(500);
    // Game history: their avatar and username with a Quick match tag.
    await push({ name: 'history' });
    await p.waitForTimeout(1200);
    const tag = await p.locator('[data-testid="quick-tag"]').first().evaluate((el) => el.parentElement?.textContent).catch(() => null);
    if (!tag || !tag.includes(g.name)) errors.push(`quick-results: history reads ${tag}`);
    await shot('r7-history-quick');
    await p.evaluate(() => window.__nav.getState().pop?.());
    await p.evaluate(() => window.__settings.getState().set({ playSide: 'characters' }));
    await home();
    await p.waitForTimeout(500);
  }

  // coach-explains: Sam's first-person line about his own move (Play Coach, Sam talks: All).
  if (R('coach-explains')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ coachLevel: 'full' }));
    await p.evaluate(() => window.__play.getState().newGame('b', 500, undefined, 'coach', { coach: 'your' }));
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.waitForTimeout(1500);
    const sam = await p.evaluate(() => { const f = window.__play.getState().game.feed ?? []; return f.filter((x) => x.kind === 'sam').map((x) => x.text.join(' ')); });
    // The label as it shows (innerText includes text-transform): moves keep their case, "Coach Sam · 1.e4".
    const label = await p.evaluate(() => [...document.querySelectorAll('div')].map((d) => d.innerText ?? '').find((t) => /^coach sam · 1\.\S+$/i.test(t)) ?? null);
    const first = await p.evaluate(() => window.__play.getState().game.plies[0]?.san);
    // Sam's first move: a centre pawn or a developing move gets a line; anything else may not.
    if (['e4', 'd4', 'Nf3', 'Nc3'].includes(first) && (!sam.length || label !== `Coach Sam · 1.${first}`)) errors.push(`coach-explains: after 1.${first} Sam said ${JSON.stringify(sam)} (label ${JSON.stringify(label)})`);
    await shot('r7-coach-explains');
    await p.evaluate(() => window.__play.getState().abandon?.());
    await p.waitForTimeout(500);
    // Sam's voice on the pause card: you leave a knight to his queen (1.e4 e5 2.Nf3 Nc6 3.Ng5?), and he says "I", not "they".
    await p.evaluate(() => window.__play.getState().newGame('w', 500, 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'coach', { coach: 'your' }));
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    // First the pre-move check ("Check what I could take."), then play it anyway for the pause card.
    await p.evaluate(() => window.__play.getState().userMove({ from: 'f3', to: 'g5' }));
    await p.waitForTimeout(600);
    const pre = await p.evaluate(() => { const c = window.__play.getState().precheck?.check; return c ? `${c.ask} ${c.reveal}` : null; });
    if (pre && /\b(they|their|them|your opponent)\b/i.test(pre)) errors.push(`coach-explains: the pre-move check reads ${pre}`);
    if (pre) await shot('r7-coach-voice-precheck');
    if (pre) await p.evaluate(() => window.__play.getState().userMove({ from: 'f3', to: 'g5' }, true));
    await waitFor(p, ['paused', 'botThinking', 'userTurn'], 60000);
    await p.waitForFunction(() => (window.__play.getState().game.feed ?? []).some((f) => f.kind === 'comment'), null, { timeout: 60000 }).catch(() => {});
    await p.waitForTimeout(1500);
    const voice = await p.evaluate(() => ({ phase: window.__play.getState().phase, text: (window.__play.getState().game.feed ?? []).filter((f) => f.kind === 'comment').map((f) => f.text.join(' ')).join(' | ') }));
    // (Some lines don't name the opponent at all: "Your knight on g5 can be taken for free.")
    if (!voice.text || /\b(they|their|them|theirs|your opponent)\b/i.test(voice.text)) errors.push(`coach-explains: Sam's comment on a hung knight reads ${JSON.stringify(voice)}`);
    await shot('r7-coach-voice');
    await p.evaluate(() => window.__play.getState().abandon?.());
    await p.waitForTimeout(500);
    // Other labels with a move in them keep its case: the Openings groups and the repertoire slots.
    await push({ name: 'openings' });
    await p.waitForTimeout(900);
    const groups = await p.evaluate(() => [...document.querySelectorAll('h2')].map((h) => h.innerText));
    if (!groups.includes('1. e4') || !groups.includes('1. d4')) errors.push(`coach-explains: Openings groups read ${JSON.stringify(groups)}`);
    await p.evaluate(() => window.__nav.getState().pop?.());
    await push({ name: 'repertoire' });
    await p.waitForTimeout(900);
    const slots = await p.evaluate(() => [...document.querySelectorAll('h2')].map((h) => h.innerText));
    if (!slots.includes('With Black against 1.e4') || !slots.includes('With Black against 1.d4')) errors.push(`coach-explains: repertoire slots read ${JSON.stringify(slots)}`);
    await p.evaluate(() => window.__nav.getState().pop?.());
    await p.waitForTimeout(300);
  }

  // coach-question: a quick question (wrong, right, Skip) with taps on the board, stored on the game.
  if (R('coach-question')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__play.getState().newGame('w', 500, '1r2k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'coach', { coach: 'your' }));
    await p.waitForTimeout(900);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    const ask = () => inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { undefendedQuestion } = await import(find('/src/lib/coach/quiz.ts'));
      window.__play.setState({ quiz: undefendedQuestion('1r2k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'w') });
    });
    // Sam's intro and a long line of his are on the panel: they fold to one line while the question is open.
    await p.evaluate(() => {
      const g = window.__play.getState().game;
      window.__play.setState({ game: { ...g, feed: [...(g.feed ?? []), { id: 99001, ply: -1, kind: 'sam', text: ["Knight to c6. Look closely at what I'm threatening — and think about what it means for every piece you have on the queenside."] }] } });
    });
    await ask();
    await p.waitForTimeout(600);
    const open = await p.locator('[data-testid="quiz"]').textContent().catch(() => null);
    if (!/Quick question.*Which of your pieces is undefended\? Tap it\..*Skip/.test(open ?? '')) errors.push(`coach-question: the question reads ${open}`);
    // All of it in view: outside the scrolling panel, above the dock, nothing over it, no "More" pill.
    const quizLayout = () => p.evaluate(() => {
      const q = document.querySelector('[data-testid="quiz"]');
      if (!q) return { missing: true };
      const seen = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return !!top && (el === top || el.contains(top)) && b.top >= 0 && b.bottom <= innerHeight;
      };
      const dock = document.querySelector('[data-testid="quiz-slot"]')?.nextElementSibling;
      return {
        inPanel: !!q.closest('[data-testid="coach-panel"]'),
        more: !!document.querySelector('[data-testid="coach-more"]'),
        prompt: seen(q.querySelector('p')),
        skip: seen(document.querySelector('[data-testid="quiz-skip"]')),
        result: seen(document.querySelector('[data-testid="quiz-result"]')),
        aboveDock: !dock || q.getBoundingClientRect().bottom <= dock.getBoundingClientRect().top + 1,
        folded: [...document.querySelectorAll('[data-testid="coach-line"]')].map((l) => l.scrollWidth > l.clientWidth || l.getBoundingClientRect().height < 26),
      };
    });
    const lay = await quizLayout();
    if (lay.missing || lay.inPanel || lay.more || !lay.prompt || !lay.skip || !lay.aboveDock || lay.folded.length !== 1 || !lay.folded[0]) errors.push(`coach-question: open question layout ${JSON.stringify(lay)}`);
    // The board takes taps, not moves.
    if (await p.evaluate(() => window.__play.getState().userMove({ from: 'b5', to: 'c7' }))) errors.push('coach-question: a move went through while the question was open');
    await shot('r7-coach-question');
    await p.locator('[data-testid="quiz-board"] [data-sq="e1"]').click();
    await p.waitForTimeout(500);
    const wrong = await p.evaluate(() => ({ state: document.querySelector('[data-testid="quiz"]')?.getAttribute('data-state'), marks: [...document.querySelectorAll('[data-quiz-mark]')].map((m) => m.getAttribute('data-quiz-mark')).sort().join(',') }));
    if (wrong.state !== 'wrong' || wrong.marks !== 'right,wrong') errors.push(`coach-question: a wrong tap shows ${JSON.stringify(wrong)}`);
    const layWrong = await quizLayout();
    if (layWrong.inPanel || layWrong.more || !layWrong.prompt || !layWrong.result || !layWrong.aboveDock) errors.push(`coach-question: the wrong answer isn't in full view ${JSON.stringify(layWrong)}`);
    await shot('r7-coach-question-wrong');
    await ask();
    await p.waitForTimeout(400);
    await p.locator('[data-testid="quiz-board"] [data-sq="b5"]').click();
    await p.waitForTimeout(500);
    const right = await p.evaluate(() => ({ state: document.querySelector('[data-testid="quiz"]')?.getAttribute('data-state'), text: document.querySelector('[data-testid="quiz-result"]')?.textContent, marks: [...document.querySelectorAll('[data-quiz-mark]')].map((m) => m.getAttribute('data-quiz-mark')).join(',') }));
    if (right.state !== 'right' || right.marks !== 'right' || !/^Right\. Your knight on b5 can be taken\.$/.test(right.text ?? '')) errors.push(`coach-question: a right tap shows ${JSON.stringify(right)}`);
    const layRight = await quizLayout();
    if (layRight.inPanel || layRight.more || !layRight.prompt || !layRight.result || !layRight.aboveDock) errors.push(`coach-question: the answer isn't in full view ${JSON.stringify(layRight)}`);
    await shot('r7-coach-question-right');
    await ask();
    await p.waitForTimeout(400);
    await p.locator('[data-testid="quiz-skip"]').click();
    await p.waitForTimeout(400);
    const stored = await p.evaluate(() => JSON.stringify(window.__play.getState().game.quiz));
    if (stored !== '[{"kind":"undefended","ok":false},{"kind":"undefended","ok":true},{"kind":"undefended","ok":false,"skipped":true}]' || (await p.locator('[data-testid="quiz"]').count())) errors.push(`coach-question: stored ${stored}`);
    // After the answer, your move goes through.
    if (!(await p.evaluate(() => window.__play.getState().userMove({ from: 'b5', to: 'c7' })))) errors.push('coach-question: your move after the question did not go through');
    await p.waitForTimeout(500);
    await p.evaluate(() => window.__play.getState().abandon?.());
    await p.waitForTimeout(500);
    await home();
  }

  if (want('promotion')) {
    await push({ name: 'explore', fen: '4k3/1P6/8/8/8/8/8/4K3 w - - 0 1', orientation: 'white', title: 'Analysis' });
    await p.waitForTimeout(2500);
    await tap(p, 'b7');
    await p.waitForTimeout(250);
    await tap(p, 'b8');
    await p.waitForTimeout(500);
    await shot('analysis-promotion');
    await home();
  }

  if (want('settings')) {
    await push({ name: 'settings' });
    await p.waitForTimeout(1200);
    await shot('settings');
    await home();
  }
  // ---- Round 11 QA (opt-in: --only=round11, or any of these names) ----
  const E = (k) => !!ONLY && (ONLY.includes(k) || ONLY.includes('round11'));
  // ---- Round 9 QA (opt-in: --only=round9, or any of these names) ----
  const N = (k) => !!ONLY && (ONLY.includes(k) || ONLY.includes('round9'));
  /** Effective opacity (the element's and its ancestors') and whether it's on screen. */
  const seen = (sel) =>
    p.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      let o = 1;
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      const r = el.getBoundingClientRect();
      return { o: +o.toFixed(2), on: r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight };
    }, sel);
  /** Freeze every running animation at `ms` in (for a mid-transition picture); `go` resumes them. */
  const freezeAt = (ms) => p.evaluate((ms) => document.getAnimations().forEach((a) => (a.pause(), (a.currentTime = ms))), ms);
  const go = () => p.evaluate(() => document.getAnimations().forEach((a) => a.play()));
  /** Click in the page and freeze what it starts at `ms` in (no round trip between the two). */
  const clickFreeze = (sel, ms) =>
    p.evaluate(async ([sel, ms]) => {
      document.querySelector(sel).click();
      await new Promise((r) => requestAnimationFrame(r));
      document.getAnimations().forEach((a) => (a.pause(), (a.currentTime = ms)));
    }, [sel, ms]);
  if (['review-reveal-300', 'review-reveal-800', 'review-reveal-1800'].some(N)) {
    // A review opening for the first time: Start Review is there at once, the rows are ghosted (never
    // an empty box), Sam's line fades in whole, and it has settled by ~1.8 s.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    const id = await newLegal();
    const t0 = Date.now();
    await push({ name: 'report', gameId: id });
    const at = async (ms) => {
      const w = t0 + ms - Date.now();
      if (w > 0) await p.waitForTimeout(w);
    };
    await at(300);
    const bar = await seen('[data-testid="start-review"]');
    const rows = await p.evaluate(() => [...document.querySelectorAll('[data-rv-row]')].map((e) => +Number(getComputedStyle(e).opacity).toFixed(2)));
    if (!bar || bar.o < 0.99 || !bar.on) errors.push(`review-reveal-300: Start Review is ${JSON.stringify(bar)} at 300 ms`);
    if (!rows.length || rows.some((o) => o < 0.25)) errors.push(`review-reveal-300: the move rows read ${JSON.stringify(rows)} (empty box)`);
    await shot('review-reveal-300');
    await at(800);
    await shot('review-reveal-800');
    await at(1800);
    const v = await seen('[data-testid="verdict"]');
    const rows2 = await p.evaluate(() => [...document.querySelectorAll('[data-rv-row]')].map((e) => +Number(getComputedStyle(e).opacity).toFixed(2)));
    if (!v || v.o < 0.99 || rows2.some((o) => o < 0.99)) errors.push(`review-reveal-1800: not settled (verdict ${JSON.stringify(v)}, rows ${JSON.stringify(rows2)})`);
    await shot('review-reveal-1800');
    await home();
    await p.waitForTimeout(600);
  }
  if (N('puzzle-setup-dock')) {
    // After Next puzzle the dock always has its buttons: Again/Analyse/Next, then Hint/Solution
    // (disabled while the opponent's first move plays), never an empty bar.
    await setPath({ at: [0, 3, 0] });
    await push({ name: 'puzzle', mode: { kind: 'rated' } });
    await p.waitForTimeout(3500);
    await solveOpen();
    await p.waitForTimeout(6000);
    const sample = p.evaluate(async () => {
      const out = [];
      const t = performance.now();
      while (performance.now() - t < 2600) {
        const d = [...document.querySelectorAll('[data-dock]')].pop();
        out.push(d ? [...d.querySelectorAll('button')].map((b) => (b.disabled ? '-' : '') + (b.getAttribute('aria-label') || b.textContent.trim())).join('|') : 'NO DOCK');
        await new Promise((r) => setTimeout(r, 30));
      }
      return out;
    });
    await p.getByRole('button', { name: 'Next puzzle' }).click();
    await p.waitForFunction(() => /Watch the move/.test(document.body.innerText), null, { timeout: 4000 }).catch(() => {});
    await shot('puzzle-setup-dock');
    const seenDocks = [...new Set(await sample)];
    if (seenDocks.some((x) => x === '' || x === 'NO DOCK')) errors.push(`puzzle-setup-dock: the dock went blank (${seenDocks.join(' → ')})`);
    if (!seenDocks.some((x) => /^-Hint\|-.*Solution$/.test(x))) errors.push(`puzzle-setup-dock: no waiting Hint/Solution (${seenDocks.join(' → ')})`);
    console.log(`  puzzle-setup-dock: ${seenDocks.join(' → ')}`);
    await home();
    await p.waitForTimeout(600);
  }
  if (N('home-switch-mid')) {
    // Home's sides: the card eases to the new side's height while it fades in (frozen 45 ms in).
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ playSide: 'characters', opponentId: 'tom' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    const h0 = await p.evaluate(() => document.querySelector('[data-testid="play-card"]').getBoundingClientRect().height);
    await clickFreeze('[data-testid="play-card"] button[data-value="quick"]', 45);
    const mid = await p.evaluate(() => document.querySelector('[data-testid="play-card"]').getBoundingClientRect().height);
    await shot('home-switch-mid');
    await go();
    await p.waitForTimeout(500);
    const h1 = await p.evaluate(() => document.querySelector('[data-testid="play-card"]').getBoundingClientRect().height);
    if (!(Math.min(h0, h1) + 4 < mid && mid < Math.max(h0, h1) - 4)) errors.push(`home-switch-mid: the card is ${Math.round(mid)}px mid-switch (from ${Math.round(h0)} to ${Math.round(h1)})`);
    console.log(`  home-switch-mid: ${Math.round(h0)} → ${Math.round(mid)} → ${Math.round(h1)}`);
    await p.locator('[data-testid="play-card"] button[data-value="characters"]').click();
    await p.waitForTimeout(600);
  }

  if (N('segmented-mid')) {
    // The pill slides to the chosen option (frozen 60 ms in), then sits exactly under it; the new
    // pane slides in from the side it moved toward.
    await p.evaluate(() => window.__nav.getState().setTab('learn'));
    await p.waitForTimeout(1200);
    const seg = '[data-segmented]:has(button[data-value="practice"])';
    const pill = () => p.evaluate((seg) => {
      const el = document.querySelector(`${seg} [data-testid="seg-pill"]`).getBoundingClientRect();
      const on = document.querySelector(`${seg} button[aria-pressed="true"]`).getBoundingClientRect();
      return { x: Math.round(el.x), w: Math.round(el.width), bx: Math.round(on.x), bw: Math.round(on.width) };
    }, seg);
    const a = await pill();
    await clickFreeze(`${seg} button[data-value="practice"]`, 60);
    const mid = await pill();
    await shot('segmented-mid');
    await go();
    await p.waitForTimeout(500);
    const b = await pill();
    if (!(a.x < mid.x && mid.x < b.x)) errors.push(`segmented-mid: the pill went ${a.x} → ${mid.x} → ${b.x} (no slide)`);
    if (Math.abs(b.x - b.bx) > 1 || Math.abs(b.w - b.bw) > 1) errors.push(`segmented-mid: the pill (${b.x}+${b.w}) isn't under Practice (${b.bx}+${b.bw})`);
    console.log(`  segmented-mid: ${a.x} → ${mid.x} → ${b.x}`);
    await p.locator(`${seg} button[data-value="course"]`).click();
    await p.waitForTimeout(500);
    await home();
    await p.waitForTimeout(600);
  }
  if (N('game-end-sheet')) {
    // The resign confirm is open when the bot mates: the game ending closes it, and only the
    // results sheet shows. The bot's only legal reply is mate (Nf6+ forces Nxf6#, a discovered
    // mate), so it ends the game every time; four moves are already on the record, so Resign
    // (not Abort) is offered.
    const FORCED = '5rkr/1b3pnp/8/3N4/4n3/8/7P/6BK w - - 0 30';
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate((f) => window.__play.getState().newGame('w', 1200, f, 'custom', { match: true }), FORCED);
    await p.waitForTimeout(800);
    await p.evaluate(() => window.__play.getState().endIntro());
    await waitFor(p, ['userTurn'], 60000);
    await p.evaluate((f) => {
      const plies = ['Nc3', 'Nf6', 'Nd5', 'Ne4'].map((san, i) => ({ san, uci: '', fenBefore: f, fenAfter: f, color: i % 2 ? 'b' : 'w', isUser: i % 2 === 0 }));
      window.__play.setState((s) => ({ game: { ...s.game, plies } }));
    }, FORCED);
    await p.waitForTimeout(500);
    await p.locator('[data-dock] button:has-text("Resign")').click();
    await p.waitForTimeout(700);
    const asked = await p.evaluate(() => document.body.innerText.includes('Resign this game?'));
    if (!asked) errors.push('game-end-sheet: the resign confirm did not open');
    await p.evaluate(() => window.__play.getState().userMove({ from: 'd5', to: 'f6' }));
    const ended = await waitFor(p, ['over'], 30000).then(() => true).catch(() => false);
    if (!ended) errors.push('game-end-sheet: the bot did not end the game');
    await p.waitForSelector('[data-testid="results-sheet"]', { timeout: 8000 }).catch(() => errors.push('game-end-sheet: no results sheet'));
    await p.waitForTimeout(1200);
    const left = await p.evaluate(() => ({ confirm: document.body.innerText.includes('Resign this game?'), sheets: document.querySelectorAll('[role="dialog"]').length }));
    if (left.confirm) errors.push('game-end-sheet: "Resign this game?" still shows over the result');
    console.log(`  game-end-sheet: ${JSON.stringify(left)}`);
    await shot('game-end-sheet');
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await home();
    await p.waitForTimeout(800);
  }
  if (N('header-fit')) {
    // Long titles step down to 17px before they're cut (at 360px the lesson's needs it).
    const qgd = await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      return (await import(find('/src/lib/openings/eco.ts') ?? '/src/lib/openings/eco.ts')).ECO.findIndex((o) => o.name === "Queen's Gambit Declined");
    });
    for (const [name, sc, want17] of [['lesson', { name: 'lesson', lessonId: 'checkmate' }, W < 380], ['trap', { name: 'trap', trapId: 'blackburne' }, W < 380], ['opening', { name: 'openingPractice', index: qgd }, false]]) {
      await push(sc);
      await p.waitForTimeout(1600);
      const t = await p.evaluate(() => {
        const h = [...document.querySelectorAll('[data-testid="header-title"]')].pop();
        return h ? { text: h.textContent, fit: h.dataset.fit, cut: h.scrollWidth > h.clientWidth } : null;
      });
      if (!t || t.cut || (want17 && t.fit !== '17')) errors.push(`header-fit-${name}: ${JSON.stringify(t)}`);
      console.log(`  header-fit-${name}: ${JSON.stringify(t)}`);
      await shot(`header-fit-${name}`);
      await p.evaluate(() => window.__nav.getState().pop());
      await p.waitForTimeout(500);
    }
    await home();
    await p.waitForTimeout(600);
  }
  if (N('home-characters-line')) {
    // Grandpa Tom's one-liner wraps to two lines instead of being cut.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ playSide: 'characters', opponentId: 'tom' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    const t = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="opp-tagline"]');
      return { text: el.textContent, lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)), cut: el.scrollHeight > el.clientHeight + 1 };
    });
    if (t.cut) errors.push(`home-characters-line: the line is cut (${JSON.stringify(t)})`);
    console.log(`  home-characters-line: ${JSON.stringify(t)}`);
    await shot('home-characters-line');
  }

  if (N('openings-folded') || N('openings-open')) {
    // The rules fold into one row: search and the first openings are on the first screen.
    await push({ name: 'openings' });
    await p.waitForTimeout(1200);
    const f = await p.evaluate(() => {
      const scr = [...document.querySelectorAll('[data-testid="golden-rules"]')].pop();
      const search = [...document.querySelectorAll('input[placeholder="Search openings…"]')].pop().getBoundingClientRect();
      const first = scr.parentElement.querySelector('section .card')?.getBoundingClientRect();
      return { rules: Math.round(scr.getBoundingClientRect().height), search: Math.round(search.top), first: first ? Math.round(first.top) : null, vh: innerHeight, glyph: /▶/.test(scr.parentElement.innerText) };
    });
    if (f.rules > 90 || !f.first || f.first > f.vh - 80 || f.glyph) errors.push(`openings-folded: ${JSON.stringify(f)}`);
    console.log(`  openings-folded: ${JSON.stringify(f)}`);
    await shot('openings-folded');
    await p.locator('[data-testid="golden-rules"] button').last().click();
    await p.waitForTimeout(500);
    const open = await p.evaluate(() => [...document.querySelectorAll('[data-testid="golden-rules"]')].pop().getBoundingClientRect().height);
    if (open < 250) errors.push(`openings-open: the rules opened to ${open}px`);
    await shot('openings-open');
    // Remembered for the session: still open when you come back.
    await p.evaluate(() => window.__nav.getState().pop());
    await p.waitForTimeout(500);
    await push({ name: 'openings' });
    await p.waitForTimeout(900);
    const again = await p.evaluate(() => [...document.querySelectorAll('[data-testid="golden-rules"]')].pop().hasAttribute('data-open'));
    if (!again) errors.push('openings-open: not remembered for the session');
    await p.locator('[data-testid="golden-rules"] button').last().click();
    await p.waitForTimeout(400);
    await home();
    await p.waitForTimeout(500);
  }
  if (N('achievements-tiles') || N('achievements-sheet') || E('achievements-tiles')) {
    await push({ name: 'achievements' });
    await p.waitForTimeout(1400);
    const lily = await p.evaluate(() => [...document.querySelectorAll('[data-testid="achievement-tile"]')].map((t) => t.innerText.replace(/\s+/g, ' ').trim()).find((t) => t.startsWith('Beat Lily')));
    if (lily !== 'Beat Lily Rated 200') errors.push(`achievements-tiles: Lily's tile reads ${JSON.stringify(lily)}`);
    // Round 11: a title and at most one small line (a date, "Rated N" or "n/m"), never the description.
    const odd = await p.evaluate(() => [...document.querySelectorAll('[data-testid="achievement-tile"]')].map((t) => [...t.querySelectorAll(':scope > span')].map((s) => s.innerText.trim()).filter(Boolean)).filter((x) => x.length > 2 || (x[1] && !/^(\d{1,2} [A-Z][a-z]{2}( \d{4})?|Rated \d+|\d+\/\d+)$/.test(x[1]))));
    if (odd.length) errors.push(`achievements-tiles: ${odd.length} tiles carry more than a title and one small line, e.g. ${JSON.stringify(odd[0])}`);
    await shot('achievements-tiles');
    await p.locator('[data-testid="achievement-tile"]', { hasText: 'Regular' }).first().click();
    await p.waitForTimeout(700);
    const st = await p.locator('[data-testid="achievement-status"]').textContent().catch(() => null);
    if (!st || !/(so far|Earned|Not earned)/.test(st)) errors.push(`achievements-sheet: the status reads ${st}`);
    console.log(`  achievements-sheet: ${st}`);
    await shot('achievements-sheet');
    await p.locator('[data-testid="achievement-sheet"] button:has-text("Done")').click();
    await p.waitForTimeout(500);
    await home();
    await p.waitForTimeout(500);
  }
  if (N('home-quickmatch')) {
    // "Quick match" once: the faces and the line lead.
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await p.evaluate(() => window.__settings.getState().set({ playSide: 'quick' }));
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(300);
    await home();
    await p.waitForTimeout(1200);
    const n = await p.evaluate(() => (document.querySelector('[data-testid="play-card"]').innerText.match(/Quick match/g) ?? []).length);
    if (n !== 1) errors.push(`home-quickmatch: "Quick match" shows ${n} times on the card`);
    await shot('home-quickmatch');
    await p.evaluate(() => window.__settings.getState().set({ playSide: 'characters' }));
    await p.waitForTimeout(500);
  }

  // ---- Round 10 QA: Cups as real tournaments (opt-in: --only=cups, or any of these names) ----
  const T = (k) => !!ONLY && (ONLY.includes(k) || ONLY.includes('cups'));
  const CUP_SCENES = ['cups-notice', 'cups-tab', 'cups-tab-inprogress', 'cup-hub', 'cup-hub-advance', 'cup-prematch', 'cup-game', 'cup-result-through', 'cup-won', 'cup-out-report', 'cup-cabinet', 'home-cup-card', 'cup-busy-sheet', 'cup-won-wear'];
  if (CUP_SCENES.some(T)) {
    await p.evaluate(async () => {
      const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
      window.__cup = (await import(find('/src/cups/store.ts'))).useCup;
      window.__cupsMeta = (await import(find('/src/cups/meta.ts'))).useCupsMeta;
      window.__kv = await import(find('/src/lib/db.ts'));
    });
    await p.evaluate(() => (window.__play.getState().leaveGame?.(), window.__settings.getState().set({ sound: false })));
    const cupPhase = () => p.evaluate(() => window.__play.getState().phase);
    const waitCup = async (ph, ms = 40000) => {
      const t = Date.now();
      while (Date.now() - t < ms) {
        if (ph.includes(await cupPhase())) return true;
        await p.waitForTimeout(200);
      }
      return false;
    };
    const toCups = async () => {
      await p.evaluate(() => window.__nav.getState().setTab('run'));
      await p.waitForTimeout(900);
    };
    /** From the hub: Play the match → Start the game, past the versus card to your first move. */
    const startCupGame = async () => {
      await p.locator('[data-testid="cup-play"]').click();
      await p.waitForTimeout(700);
      await p.locator('[data-testid="prematch-start"]').click();
      await p.waitForTimeout(900);
      await p.evaluate(() => window.__play.getState().endIntro());
      await waitCup(['userTurn']);
    };
    /** Win this round's game for real: a mate in one put on the board (you have White). */
    const mateIn1 = async () => {
      await p.evaluate(() => window.__play.setState((s) => ({ game: { ...s.game, startFen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', plies: [] } })));
      await p.waitForTimeout(300);
      await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
      await waitCup(['over']);
    };
    const cupState = () => p.evaluate(() => window.__cup.getState().cup);

    // cups-notice / cups-tab-inprogress: an old save (Laurels, boons, a cup in progress) migrates once.
    if (T('cups-notice') || T('cups-tab-inprogress')) {
      await p.evaluate(async () => {
        const field = ['lily', 'tom', 'maya', 'jonas', 'priya', 'marcus', 'mei'];
        await window.__kv.kvSet('cupsMeta', { laurels: 9, unlocks: ['drawOdds', 'frame:gold'], recentQuirks: [], history: [{ id: 'gold-1', tier: 'gold', place: 'semi', endedAt: Date.now() - 86400000, moves: 50, charmsUsed: 1, secondChance: false, beaten: ['lily'] }], levels: { rewind: 2 }, heatBest: {}, stars: {}, codex: {}, nemesesBeaten: [], contractsDone: 0 });
        await window.__kv.kvSet('cupState', { v: 2, id: 'bronze-1', tier: 'bronze', seed: 3, startedAt: Date.now(), field, ratings: Object.fromEntries(field.map((f, i) => [f, 100 + i * 33])), rounds: [['you', 'lily', 'tom', 'maya', 'jonas', 'mei', 'priya', 'marcus']], sims: [], yours: [], boons: ['drawOdds'], charms: ['rewind'], gold: 7, flow: 'shop', quirks: { lily: 'speedster' }, levels: {}, heat: [], charmsUsed: 0 });
        window.__cupsMeta.setState({ loaded: false });
        window.__cup.setState({ loaded: false, cup: null });
      });
      await toCups();
      await p.waitForTimeout(600);
      // A migrated cup in progress opens on its hub: the notice shows there too (it shows only once).
      const first = await p.evaluate(() => ({ view: window.__cup.getState().view, notice: !!document.querySelector('[data-testid="cups-notice"]') }));
      if (!first.notice) errors.push(`cups-notice: the tab opened on the ${first.view} without the notice`);
      if (first.view === 'hub') await shot('cups-notice-hub');
      await p.evaluate(() => window.__cup.getState().setView('list'));
      await p.waitForTimeout(600);
      const n = await p.evaluate(() => document.querySelector('[data-testid="cups-notice"]')?.textContent ?? null);
      if (n !== 'Cups are plain tournaments now: no boons, charms or Laurels. Your trophies, stars and cup history are kept.') errors.push(`cups-notice: ${n}`);
      const card = await p.evaluate(() => document.querySelector('[data-testid="cup-card-round"]')?.textContent ?? null);
      if (!/Bronze Cup · Quarter-final/.test(card ?? '')) errors.push(`cups-tab-inprogress: the card reads ${card}`);
      const busy = await p.evaluate(() => [...document.querySelectorAll('[data-tier] span')].some((e) => e.textContent === 'Finish your Bronze Cup first'));
      await shot('cups-notice');
      if (T('cups-tab-inprogress')) await shot('cups-tab-inprogress');
      void busy;
      await p.evaluate(() => window.__cup.getState().close());
      await p.waitForTimeout(500);
    }
    if (T('cups-tab')) {
      await toCups();
      await p.evaluate(() => window.__cup.getState().setView('list'));
      await p.waitForTimeout(600);
      const rows = await p.evaluate(() => [...document.querySelectorAll('[data-testid="cups-tiers"] .card > [data-tier]')].map((e) => e.getAttribute('data-tier') + (e.hasAttribute('data-open') ? '+' : '')));
      if (rows.length !== 7 || rows[0] !== 'bronze+') errors.push(`cups-tab: rows ${rows}`);
      const tags = await p.evaluate(() => ({ level: !!document.querySelector('[data-testid="tag-level"]'), challenge: !!document.querySelector('[data-testid="tag-challenge"]') }));
      if (!tags.level || !tags.challenge) errors.push(`cups-tab: tags ${JSON.stringify(tags)}`);
      await shot('cups-tab');
    }
    // home-cup-card with Black (round 11): the line reads "vs NAME (R) · Black" and wraps, never cut.
    if (T('home-cup-card')) {
      await toCups();
      // A cup's first round is always White and the semi-final always Black (ladder.defaultColor):
      // win the quarter-final to reach a Black round.
      await p.evaluate(() => window.__cup.getState().close());
      await p.evaluate(() => window.__cup.getState().enter('bronze', 1));
      await p.evaluate(() => window.__cup.getState().dev.result('win', 84));
      await p.waitForTimeout(250);
      const black = await p.evaluate(async () => {
        const find = (n) => performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n) && !x.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((x) => x.includes(n));
        const { yourColor } = await import(find('/src/cups/cup.ts'));
        const c = window.__cup.getState().cup;
        return !!c && !c.place && yourColor(c) === 'b';
      });
      await p.evaluate(() => window.__nav.getState().setTab('play'));
      await p.waitForTimeout(1000);
      const line = await p.evaluate(() => {
        const e = document.querySelector('[data-testid="cup-card-opp"]');
        return e && { text: e.textContent, cut: e.scrollHeight > e.clientHeight + 1 };
      });
      if (!black || !line || !/^vs .+ \(\d+\) · Black$/.test(line.text) || line.cut) errors.push(`home-cup-card (Black): ${JSON.stringify(line)}`);
      await shot('home-cup-card-black');
      await p.evaluate(() => window.__cup.getState().close());
      await p.waitForTimeout(400);
    }
    // cup-hub, cup-prematch, cup-game, cup-result-through, cup-hub-advance, cup-won, cup-cabinet: a cup won.
    if (['cup-hub', 'cup-prematch', 'cup-game', 'cup-result-through', 'cup-hub-advance', 'cup-won', 'cup-cabinet', 'home-cup-card', 'cup-won-wear'].some(T)) {
      await toCups();
      // An odd seed: you have White in the final too (the seed decides it).
      await p.evaluate(() => window.__cup.getState().enter('bronze', 9));
      await p.waitForTimeout(900);
      const hub = await p.evaluate(() => ({ next: document.querySelector('[data-testid="cup-next-name"]')?.textContent ?? '', lily: [...document.querySelectorAll('[data-col="0"] [data-player]')].findIndex((e) => e.getAttribute('data-player') === 'lily') }));
      if (!hub.next || hub.lily < 4) errors.push(`cup-hub: ${JSON.stringify(hub)}`);
      // Round 11: the current round's column shows its names in full (the other columns narrow).
      const br = await p.evaluate(() => ({ cur: document.querySelector('[data-testid="cup-bracket"]')?.getAttribute('data-current'), cut: [...document.querySelectorAll('[data-col="0"] [data-player] span')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent) }));
      if (br.cur !== '0' || br.cut.length) errors.push(`cup-hub: bracket ${JSON.stringify(br)}`);
      await shot('cup-hub');
      if (T('home-cup-card')) {
        await p.evaluate(() => window.__nav.getState().setTab('play'));
        await p.waitForTimeout(1000);
        const btn = await p.evaluate(() => document.querySelector('[data-testid="cup-card-go"]')?.textContent ?? null);
        if (btn !== 'Continue the cup') errors.push(`home-cup-card: the button reads ${btn}`);
        await shot('home-cup-card');
        await toCups();
      }
      await p.locator('[data-testid="cup-play"]').click();
      await p.waitForTimeout(800);
      const pre = await p.evaluate(() => ({ types: document.querySelector('[data-testid="prematch-types"]')?.textContent ?? '', terms: document.querySelector('[data-testid="prematch-terms"]')?.textContent ?? '' }));
      if (!/You have White/.test(pre.terms) || !/No help/.test(pre.terms) || !/10 min/.test(pre.terms)) errors.push(`cup-prematch: ${JSON.stringify(pre)}`);
      await shot('cup-prematch');
      await p.locator('[data-testid="prematch-start"]').click();
      await p.waitForTimeout(900);
      await p.evaluate(() => window.__play.getState().endIntro());
      await waitCup(['userTurn']);
      await p.waitForTimeout(500);
      const head = await p.evaluate(() => ({ title: document.querySelector('[data-testid="game-title"]')?.textContent ?? '', cup: document.querySelector('[data-testid="game-cup"]')?.textContent ?? '', tabBar: !!document.querySelector('[data-testid="tab-bar"]') }));
      if (!/^vs /.test(head.title) || head.cup !== 'Bronze Cup · Quarter-final' || head.tabBar) errors.push(`cup-game: ${JSON.stringify(head)}`);
      await shot('cup-game');
      await mateIn1();
      await p.waitForSelector('[data-testid="results-sheet"]', { timeout: 15000 }).catch(() => errors.push('cup-result-through: no result sheet'));
      await p.waitForTimeout(3200);
      const line = await p.evaluate(() => document.querySelector('[data-testid="results-cup-line"]')?.textContent ?? null);
      const rematch = await p.evaluate(() => [...document.querySelectorAll('[data-testid="results-sheet"] button')].some((b) => /Rematch|New bot|New opponent/.test(b.textContent)));
      if (line !== 'Through to the semi-final' || rematch) errors.push(`cup-result-through: line ${line}, rematch ${rematch}`);
      await shot('cup-result-through');
      await clickFreeze('[data-testid="results-back-to-cup"]', 160);
      await p.waitForTimeout(100);
      await shot('cup-hub-advance');
      await go();
      await p.waitForTimeout(700);
      const semi = await p.evaluate(() => !!document.querySelector('[data-col="1"] [data-you]'));
      if (!semi) errors.push('cup-hub-advance: you are not in the semi column');
      await p.evaluate(() => window.__cup.getState().dev.result('win', 84));
      await p.waitForTimeout(700);
      await startCupGame();
      await mateIn1();
      await p.waitForSelector('[data-testid="cup-won"]', { timeout: 15000 }).catch(() => errors.push('cup-won: no cup-won moment'));
      await p.waitForTimeout(700);
      await shot('cup-won-mid');
      await p.waitForTimeout(2600);
      const won = await p.evaluate(() => ({ title: document.querySelector('[data-testid="cup-won-title"]')?.textContent ?? '', frame: !!document.querySelector('[data-testid="cup-won-frame"]'), sheet: !!document.querySelector('[data-testid="results-sheet"]') }));
      if (won.title !== 'Champion' || won.sheet) errors.push(`cup-won: ${JSON.stringify(won)}`);
      // Round 11: the trophy starts well below the top (its padding is no longer wiped by the inset).
      const trophyTop = await p.evaluate(() => Math.round(document.querySelector('.cw-trophy')?.getBoundingClientRect().top ?? -1));
      if (trophyTop < 40) errors.push(`cup-won: the trophy's top is at ${trophyTop}px`);
      await shot('cup-won');
      if (T('cup-won-wear')) {
        // Wear the new frame from here: the button turns into "Wearing" and the frame is on.
        const wear = p.locator('[data-testid="wear-frame"]');
        if (!won.frame || !(await wear.count())) errors.push(`cup-won-wear: no Wear it button (frame card ${won.frame})`);
        else {
          await wear.click();
          await p.waitForTimeout(300);
          const r = await p.evaluate(() => ({ worn: document.querySelector('[data-testid="wear-frame-worn"]')?.textContent?.trim() ?? null, frame: window.__settings.getState().avatarFrame }));
          if (r.worn !== 'Wearing' || r.frame === 'none') errors.push(`cup-won-wear: ${JSON.stringify(r)}`);
          await shot('cup-won-wear');
        }
      }
      await p.locator('[data-testid="cup-won-back"]').click();
      await p.waitForTimeout(800);
      if (await cupState()) errors.push('cup-won: the cup is still open after Back to the cups');
      await p.evaluate(() => window.__cup.getState().setView('cabinet'));
      await p.waitForTimeout(900);
      const lit = await p.evaluate(() => document.querySelectorAll('[data-testid="cabinet-shelf"] svg[data-lit]').length);
      if (lit < 1) errors.push('cup-cabinet: no lit trophy');
      await shot('cup-cabinet');
      await p.evaluate(() => window.__cup.getState().setView('list'));
    }
    // cup-out-report: through the quarter-final, then a real blunder in the semi-final and resign.
    if (T('cup-out-report')) {
      await toCups();
      await p.evaluate(() => window.__cup.getState().enter('bronze', 4));
      await p.waitForTimeout(800);
      await p.evaluate(() => window.__cup.getState().dev.result('win', 80));
      await p.waitForTimeout(700);
      await startCupGame();
      await p.evaluate(() => window.__play.setState((s) => ({ game: { ...s.game, startFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2', plies: [] } })));
      await p.waitForTimeout(300);
      await p.evaluate(() => window.__play.getState().userMove({ from: 'd8', to: 'g5' }));
      await p.waitForTimeout(1500);
      await waitCup(['userTurn']);
      await p.evaluate(() => window.__play.getState().resign());
      await waitCup(['over']);
      await p.waitForSelector('[data-testid="results-sheet"]', { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(3200);
      const line = await p.evaluate(() => document.querySelector('[data-testid="results-cup-line"]')?.textContent ?? null);
      if (line !== 'Out in the semi-final') errors.push(`cup-out-report: the sheet reads ${line}`);
      await p.locator('[data-testid="results-back-to-cup"]').click();
      await p.waitForTimeout(1000);
      const rep = await p.evaluate(() => ({ place: document.querySelector('[data-testid="report-place"]')?.textContent ?? '', move: document.querySelector('[data-testid="report-move"]')?.textContent ?? '', again: document.querySelector('[data-testid="report-again"]')?.textContent ?? '' }));
      if (rep.place !== 'Out in the semi-final' || !/Qg5\?\?/.test(rep.move) || rep.again !== 'Enter the Bronze Cup again') errors.push(`cup-out-report: ${JSON.stringify(rep)}`);
      await shot('cup-out-report');
      await p.evaluate(() => window.__cup.getState().close());
      await p.waitForTimeout(400);
    }
    // cup-busy-sheet: a Play-tab game in progress, then Play the match.
    if (T('cup-busy-sheet')) {
      await p.evaluate(() => window.__play.getState().newGame('w', 400, undefined, 'tom', { match: true }));
      await p.waitForTimeout(800);
      await p.evaluate(() => window.__play.getState().endIntro());
      await p.evaluate(() => window.__play.getState().setAway(true));
      await toCups();
      await p.evaluate(() => window.__cup.getState().enter('bronze', 5));
      await p.waitForTimeout(800);
      await p.locator('[data-testid="cup-play"]').click();
      await p.waitForTimeout(800);
      const title = await p.evaluate(() => document.querySelector('[data-testid="cup-busy"]')?.closest('[role="dialog"], .card')?.textContent ?? document.body.innerText.match(/Finish your game against [^\n]+ first/)?.[0] ?? null);
      if (!/Finish your game against Grandpa Tom first/.test(title ?? '')) errors.push(`cup-busy-sheet: ${title}`);
      await shot('cup-busy-sheet');
      await p.keyboard.press('Escape').catch(() => {});
      await p.evaluate(async () => {
        await window.__play.getState().abandon();
        await window.__cup.getState().leave();
      });
      await p.waitForTimeout(500);
    }
    await home();
    await p.waitForTimeout(600);
  }

  // Round 11, Phase 2: the copy.
  if (E('more-subtitles')) {
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(1200);
    const txt = await p.evaluate(() => document.body.innerText);
    for (const want of ['Every game, with its review', 'Your repeat mistakes', 'Where you win and lose', 'Bring in your chess.com games', 'Boards, pieces and sounds'])
      if (!txt.includes(want)) errors.push(`more-subtitles: "${want}" is missing`);
    if (/—|!/.test(await p.evaluate(() => [...document.querySelectorAll('.card button .text-meta, .card button .text-small')].map((e) => e.innerText).join(' ')))) errors.push('more-subtitles: a subtitle has an em dash or "!"');
    await shot('more-subtitles');
    await home();
  }
  if (E('puzzles-hub-meta')) {
    await p.evaluate(() => window.__nav.getState().setTab('puzzles'));
    await p.waitForTimeout(1800);
    const meta = await p.evaluate(() => [...document.querySelectorAll('p')].map((e) => e.innerText.trim()).find((t) => /^Rating \d/.test(t)) ?? null);
    if (!/^Rating \d+ · Best \d+$/.test(meta ?? '')) errors.push(`puzzles-hub-meta: the meta line reads ${JSON.stringify(meta)}`);
    const rush = await p.evaluate(() => ['3', '5', 'survival'].map((m) => document.querySelector(`[data-testid="rush-${m}"]`)?.innerText.replace(/\s+/g, ' ').trim()));
    if (rush.some((t) => !t || /Try it|Best 0/.test(t))) errors.push(`puzzles-hub-meta: the Rush tiles read ${JSON.stringify(rush)}`);
    const today = await p.evaluate(() => document.querySelector('[data-testid="today-card"]')?.innerText ?? '');
    if (!/New every day/.test(today) || !/Picked for your weak spots/.test(today)) errors.push(`puzzles-hub-meta: the Today card reads ${JSON.stringify(today)}`);
    if (/beat your best/.test(await p.evaluate(() => document.body.innerText))) errors.push('puzzles-hub-meta: "beat your best" is still there');
    await shot('puzzles-hub-meta');
    await home();
  }
  if (E('mistakes-early')) {
    // One game only: earlier scenes (cups, round 4) store games of their own.
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      await Promise.all([db.games.clear(), db.imported.clear()]);
    });
    await newLegal();
    await push({ name: 'mistakes' });
    await p.waitForTimeout(1800);
    const m = await p.evaluate(() => ({
      top: document.querySelector('[data-testid="mistakes-top"]')?.innerText ?? null,
      meta: [...document.querySelectorAll('[data-testid="theme-meta"]')].map((e) => e.innerText),
      sub: [...document.querySelectorAll('header')].map((h) => h.innerText).find((t) => /My mistakes/.test(t)) ?? null,
      pct: [...document.querySelectorAll('.card')].some((c) => /When they happen/.test(c.innerText) && /%/.test(c.innerText)),
    }));
    if (!/^From your first games, the mistake that shows up is .+\. A few more games and this gets sharper\.$/.test(m.top ?? '')) errors.push(`mistakes-early: Sam says ${JSON.stringify(m.top)}`);
    if (!m.meta.length || m.meta.some((t) => !/^Seen in \d+ games?$/.test(t))) errors.push(`mistakes-early: the cards read ${JSON.stringify(m.meta)}`);
    if (!/From 1 game/.test(m.sub)) errors.push(`mistakes-early: the header reads ${JSON.stringify(m.sub)}`);
    if (m.pct) errors.push('mistakes-early: "When they happen" shows percentages from one game');
    await shot('mistakes-early');
    await home();
  }
  if (E('collection-boards')) {
    await push({ name: 'collection' });
    await p.waitForTimeout(1500);
    const c = await p.evaluate(() => ({
      tap: /tap to use/i.test(document.body.innerText),
      locks: [...document.querySelectorAll('[data-testid="unlock-line"]')].map((e) => e.innerText.trim()),
      inUse: [...document.querySelectorAll('.card')].filter((e) => /In use/.test(e.innerText)).length,
    }));
    if (c.tap) errors.push('collection-boards: "Tap to use" is still on a tile');
    if (c.inUse !== 1) errors.push(`collection-boards: ${c.inUse} tiles say In use`);
    const journey = c.locks.filter((t) => /journey/.test(t));
    if (!journey.length || journey.some((t) => !/^\d+ on the journey$/.test(t))) errors.push(`collection-boards: the locked lines read ${JSON.stringify(journey)}`);
    await shot('collection-boards');
    await home();
  }
  if (E('daily-plan')) {
    await push({ name: 'daily' });
    await p.waitForTimeout(1800);
    const d = await p.evaluate(() => ({
      plan: document.querySelector('[data-testid="daily-plan"]')?.parentElement?.innerText ?? '',
      goal: [...document.querySelectorAll('.card .text-meta')].map((e) => e.innerText.trim()).find((t) => /days this week/.test(t)) ?? null,
      para: [...document.querySelectorAll('p')].map((e) => e.innerText).find((t) => /come back after/.test(t)) ?? null,
    }));
    if (/No reviews due/.test(d.plan)) errors.push('daily-plan: the plan still lists "No reviews due"');
    if (!/^\d+ of \d+ days this week$/.test(d.goal ?? '')) errors.push(`daily-plan: the goal line reads ${JSON.stringify(d.goal)}`);
    if (d.para !== 'Mistakes from your games and puzzles come back after 1, 3, 7, 14 and 30 days. Get one wrong and it starts over.') errors.push(`daily-plan: the paragraph reads ${JSON.stringify(d.para)}`);
    await shot('daily-plan');
    await home();
  }

  // Round 11 · 3.1: one accuracy. The result sheet, the stored game and Game Review show the same number.
  if (E('result-review-accuracy')) {
    await p.evaluate(() => window.__play.getState().leaveGame?.());
    await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const { tryMove } = await import(find('/src/lib/chess/game.ts'));
      const start = '6k1/1R6/8/8/8/8/8/R3K3 w - - 0 1';
      const route = ['e1d1', 'd1c1', 'c1c2', 'c2d2', 'd2e2', 'e2f2', 'f2f3', 'f3e3'];
      const loss = [10, 160, 25, 80, 15, 240, 120, 35];
      let fen = start;
      let ev = 900;
      const plies = [];
      route.forEach((u, i) => {
        const w = tryMove(fen, u);
        ev -= loss[i];
        plies.push({ san: w.move.san, uci: u, fenBefore: fen, fenAfter: w.fen, color: 'w', isUser: true, evalAfter: { type: 'cp', value: ev }, classification: loss[i] >= 200 ? 'mistake' : loss[i] >= 90 ? 'inaccuracy' : 'good' });
        fen = w.fen;
        const mv = ['g8h8', 'h8g8'].map((m) => tryMove(fen, m)).find(Boolean);
        ev += 40;
        plies.push({ san: mv.move.san, uci: mv.move.lan, fenBefore: fen, fenAfter: mv.fen, color: 'b', isUser: false, evalAfter: { type: 'cp', value: ev } });
        fen = mv.fen;
      });
      await db.current.put({ id: 'play', userColor: 'w', elo: 400, opponentId: 'tom', startFen: start, startedAt: Date.now() - 300000, plies, takebacks: 0, hintsUsed: 0, told: [] });
    });
    await p.evaluate(() => window.__play.getState().load());
    await waitTurn();
    await p.waitForTimeout(700);
    await p.evaluate(() => window.__play.getState().userMove({ from: 'a1', to: 'a8' }));
    await p.waitForSelector('[data-testid="results-sheet"]', { timeout: 15000 }).catch(() => errors.push('result-review-accuracy: no results sheet'));
    await p.waitForTimeout(4000);
    const sheet = (await p.locator('[data-testid="results-accuracy"]').textContent().catch(() => null))?.trim() ?? null;
    await shot('result-review-accuracy-sheet');
    const stored = await inPage(async () => {
      const find = (x) => performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x) && !y.includes('?t=')) ?? performance.getEntriesByType('resource').map((e) => e.name).find((y) => y.includes(x));
      const { db } = await import(find('/src/lib/db.ts'));
      const g = await db.games.orderBy('endedAt').last();
      return { id: g.id, acc: g.summary?.accuracy ?? null };
    });
    await p.evaluate(() => (window.__play.getState().closeRewards?.(), window.__play.getState().leaveGame?.()));
    await push({ name: 'report', gameId: stored.id });
    await p.waitForSelector('[data-testid="review-acc-me"]', { timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(3500);
    const review = (await p.locator('[data-testid="review-acc-me"]').textContent().catch(() => null))?.trim() ?? null;
    if (!sheet || !/^\d+\.\d$/.test(sheet)) errors.push(`result-review-accuracy: the sheet reads ${JSON.stringify(sheet)}`);
    if (sheet !== review) errors.push(`result-review-accuracy: the sheet says ${sheet}, Game Review says ${review}`);
    if (stored.acc === null || stored.acc.toFixed(1) !== review) errors.push(`result-review-accuracy: the stored game has ${stored.acc}, Game Review says ${review}`);
    await shot('result-review-accuracy');
    await home();
    await p.waitForTimeout(800);
  }
  // Round 11 · 3.2: the Play Coach strength control is the standard segmented control, its track
  // visible on the card in both themes.
  if (E('home-coach-strength')) {
    await home();
    await p.waitForTimeout(1200);
    const card = p.locator('[data-testid="play-coach-card"]');
    await card.scrollIntoViewIfNeeded().catch(() => {});
    const seg = await card.evaluate((c) => {
      const rgba = (s) => (s.match(/[\d.]+/g) ?? []).map(Number);
      const over = (top, under) => { const [r, g, b, a = 1] = rgba(top); const [R, G, B] = rgba(under); return [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)]; };
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (x, y) => { const [a, b] = [lum(x), lum(y)].sort((m, n) => n - m); return (a + 0.05) / (b + 0.05); };
      const t = c.querySelector('[data-segmented]');
      const pill = t?.querySelector('[data-testid="seg-pill"]');
      const on = t?.querySelector('[aria-pressed="true"]');
      const cardBg = getComputedStyle(c).backgroundColor;
      const track = over(getComputedStyle(t).backgroundColor, cardBg);
      const pillBg = over(getComputedStyle(pill).backgroundColor, `rgb(${track.join(',')})`);
      return { track: ratio(track, rgba(cardBg)), pill: ratio(pillBg, track), shown: getComputedStyle(pill).opacity === '1', fits: on ? Math.abs(pill.getBoundingClientRect().width - on.getBoundingClientRect().width) < 1.5 : false, labels: [...t.querySelectorAll('button')].map((b) => b.innerText) };
    }).catch((e) => ({ err: String(e) }));
    if (seg.err) errors.push(`home-coach-strength: ${seg.err}`);
    else {
      if (seg.labels.join(',') !== 'Easier,Your level,Harder') errors.push(`home-coach-strength: the options read ${seg.labels}`);
      if (!seg.shown || !seg.fits) errors.push(`home-coach-strength: the pill is not under the selected option (${JSON.stringify(seg)})`);
      if (seg.track < 1.1) errors.push(`home-coach-strength: the track doesn't show on the card (${seg.track.toFixed(2)}:1)`);
      if (seg.pill < 1.1) errors.push(`home-coach-strength: the pill doesn't show on the track (${seg.pill.toFixed(2)}:1)`);
    }
    await shot('home-coach-strength');
  }
  // Round 11 · 3.3: the placement card can be dismissed; a quiet "Find your level" row stays under the course.
  if (E('learn-placement-dismissed')) {
    await kv('placementDismissed', false);
    await p.evaluate(() => window.__nav.getState().setTab('learn'));
    await p.waitForTimeout(1500);
    const before = await p.evaluate(() => ({ card: !!document.querySelector('[data-testid="placement-card"]'), row: !!document.querySelector('[data-testid="find-level-row"]') }));
    if (!before.card || before.row) errors.push(`learn-placement-dismissed: before dismissing, ${JSON.stringify(before)}`);
    await shot('learn-placement-card');
    const x = await p.locator('[data-testid="placement-dismiss"]').boundingBox().catch(() => null);
    if (!x || x.width < 44 || x.height < 44) errors.push(`learn-placement-dismissed: the × is ${x ? `${Math.round(x.width)}×${Math.round(x.height)}` : 'missing'}`);
    await p.locator('[data-testid="placement-dismiss"]').click().catch(() => {});
    await p.waitForTimeout(500);
    await p.evaluate(() => window.__nav.getState().setTab('more'));
    await p.waitForTimeout(400);
    await p.evaluate(() => window.__nav.getState().setTab('learn'));
    await p.waitForTimeout(1500);
    const after = await p.evaluate(() => ({ card: !!document.querySelector('[data-testid="placement-card"]'), row: document.querySelector('[data-testid="find-level-row"]')?.innerText.trim() ?? null }));
    if (after.card || after.row !== 'Find your level') errors.push(`learn-placement-dismissed: after dismissing, ${JSON.stringify(after)}`);
    await p.locator('[data-testid="find-level-row"]').scrollIntoViewIfNeeded().catch(() => {});
    await shot('learn-placement-dismissed');
    await kv('placementDismissed', false);
    await home();
  }

  // Round 11 · 5: Settings keeps one Play Coach row (and Human-like brain); the row opens Play Coach's sheet.
  if (E('settings-coach-row')) {
    await push({ name: 'settings' });
    await p.waitForTimeout(1200);
    const sec = p.locator('[data-testid="settings-coaching"]');
    await sec.scrollIntoViewIfNeeded().catch(() => {});
    const st = await sec.evaluate((c) => ({ text: c.innerText, toggles: c.querySelectorAll('[role="switch"]').length, row: c.querySelector('[data-testid="settings-coach-row"]')?.innerText.replace(/\s+/g, ' ').trim() ?? null })).catch(() => null);
    if (!st) errors.push('settings-coach-row: no coaching section');
    else {
      if (st.row !== 'Play Coach How Sam helps you') errors.push(`settings-coach-row: the row reads ${JSON.stringify(st.row)}`);
      if (st.toggles) errors.push(`settings-coach-row: ${st.toggles} coaching toggles are still in Settings`);
      if (!/Human-like brain/.test(st.text)) errors.push('settings-coach-row: Human-like brain is missing');
      if (/Sam talks|How chatty/.test(st.text)) errors.push('settings-coach-row: Sam’s settings are still in Settings');
    }
    await shot('settings-coach-row');
    await p.locator('[data-testid="settings-coach-row"]').click();
    await p.waitForSelector('[data-testid="options-sheet"][data-mode="coach"]', { timeout: 4000 }).catch(() => errors.push('settings-coach-row: the row did not open the Play Coach sheet'));
    await p.waitForTimeout(1400);
    await shot('settings-coach-sheet');
    await p.locator('[data-testid="options-sheet"] button:has-text("Done")').click().catch(() => {});
    await p.waitForTimeout(600);
    await home();
  }
  // Round 11 · 5: Home's Play Coach Options sheet holds Sam talks and the six coaching settings, and they work.
  if (E('coach-options')) {
    await home();
    await p.waitForTimeout(1000);
    await p.locator('[data-testid="play-coach-card"] button:has-text("Options")').click();
    await p.waitForSelector('[data-testid="options-sheet"][data-mode="coach"]', { timeout: 4000 }).catch(() => errors.push('coach-options: no Play Coach sheet'));
    await p.waitForTimeout(700);
    const sh = await p.evaluate(() => {
      const el = document.querySelector('[data-testid="options-sheet"]');
      return { titles: [...el.querySelectorAll('.section-title')].map((t) => t.textContent), labels: [...el.querySelectorAll('label')].map((l) => l.innerText.trim()), text: el.innerText };
    });
    if (sh.titles.join(',') !== 'You play,Sam talks') errors.push(`coach-options: the sections are ${sh.titles}`);
    const want = ['Ask “are you sure?” before a risky move', 'Pause and explain mistakes', 'Point out threats from the bot’s moves', 'Safety overlay: hanging pieces and threats', 'Show evaluation bar'];
    if (sh.labels.join('|') !== want.join('|')) errors.push(`coach-options: the toggles read ${JSON.stringify(sh.labels)}`);
    if (!/How chatty is Coach Sam\?/.test(sh.text)) errors.push('coach-options: How chatty is missing');
    await shot('coach-options');
    // A toggle works from here: the eval bar on, then back off.
    const before = await p.evaluate(() => window.__settings.getState().showEvalBar);
    await p.locator('[data-testid="options-sheet"] label:has-text("Show evaluation bar") [role="switch"]').click();
    await p.waitForTimeout(300);
    const after = await p.evaluate(() => window.__settings.getState().showEvalBar);
    if (after === before) errors.push('coach-options: Show evaluation bar did not change the setting');
    await p.locator('[data-testid="options-sheet"] label:has-text("Show evaluation bar") [role="switch"]').click();
    await p.waitForTimeout(300);
    // The bottom of a long sheet is reachable: Done scrolls into view and closes it.
    const done = p.locator('[data-testid="options-sheet"] button:has-text("Done")');
    await done.scrollIntoViewIfNeeded().catch(() => {});
    await p.waitForTimeout(300);
    await shot('coach-options-bottom');
    await done.click().catch(() => errors.push('coach-options: Done is out of reach'));
    await p.waitForTimeout(600);
    if (await p.locator('[data-testid="options-sheet"]').count()) errors.push('coach-options: Done did not close the sheet');
  }

  if (want('collection')) {
    await push({ name: 'collection' });
    await p.waitForTimeout(1500);
    await shot('collection');
    await home();
  }
  if (want('tabs')) {
    for (const t of ['puzzles', 'learn', 'more', 'run']) {
      await p.evaluate((t) => window.__nav.getState().setTab(t), t);
      await p.waitForTimeout(1500);
      await shot(`tab-${t === 'run' ? 'cups' : t}`);
    }
    await home();
  }
  await b.close();
  return errors;
}

mkdirSync(OUT, { recursive: true });
console.log(`Screens → ${OUT}`);
let bad = 0;
for (const size of SIZES)
  for (const scheme of SCHEMES) {
    process.stdout.write(`${size.join('x')} ${scheme} `);
    // One retry: a fresh dev server can still reload the page once while it optimises.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const errors = await run(size, scheme);
        console.log(errors.length ? ` page errors: ${errors.slice(0, 3).join(' | ')}` : ' ok');
        break;
      } catch (e) {
        if (attempt === 2) {
          bad++;
          console.log(` FAILED: ${String(e.message).split('\n')[0]}`);
        } else process.stdout.write(' (retrying) ');
      }
    }
  }
if (found.length || SIZES.some(([w]) => w < 700)) {
  const q = report(OUT);
  console.log(`Quality: ${q.open} open (${q.summary}), ${q.allowed} allowed → ${join(OUT, 'quality.txt')}`);
}
stop();
process.exit(bad ? 1 : 0);
