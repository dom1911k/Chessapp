import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');
const files = (d = SRC, out: string[] = []): string[] => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) {
      if (f !== 'test') files(p, out);
    } else if (/\.tsx?$/.test(f)) out.push(p);
  }
  return out;
};
const SOURCES = files().map((f) => ({ f: f.slice(SRC.length + 1), s: readFileSync(f, 'utf8') }));
/** Every string literal / template chunk that looks like a class list. */
const classLists = (s: string) => [...s.matchAll(/(?:className|panelClass|backdropClass|class)=\{?[`'"]([^`'"]+)[`'"]/g)].map((m) => m[1]);

describe('safe areas add to padding', () => {
  it('never puts safe-top / safe-bottom next to padding it would replace', () => {
    const bad: string[] = [];
    for (const { f, s } of SOURCES)
      for (const c of classLists(s)) {
        const k = c.split(/\s+/);
        if (k.includes('safe-top') && k.some((x) => /^!?(pt|py|p)-/.test(x))) bad.push(`${f}: ${c}`);
        if (k.includes('safe-bottom') && k.some((x) => /^!?(pb|py|p)-/.test(x))) bad.push(`${f}: ${c}`);
      }
    expect(bad).toEqual([]);
  });

  it('defines safe-pt / safe-pb as the padding plus the inset', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    expect(css).toMatch(/@utility safe-pt-\* \{\s*padding-top: calc\(var\(--spacing\) \* --value\(number\) \+ env\(safe-area-inset-top\)\)/);
    expect(css).toMatch(/@utility safe-pb-\* \{\s*padding-bottom: calc\(var\(--spacing\) \* --value\(number\) \+ env\(safe-area-inset-bottom\)\)/);
  });
});

describe('the bracket names', () => {
  it('shows names in full up to 14 characters and cuts longer ones at 12 with "…"', async () => {
    const { bracketName } = await import('../cups/ui/Bracket');
    expect(bracketName('gambit_steady')).toBe('gambit_steady');
    expect(bracketName('raven-chiaroscur')).toBe('raven-chiaro…');
    expect(bracketName('fourteen_chars')).toBe('fourteen_chars');
    expect(bracketName('fifteen_chars__')).toBe('fifteen_char…');
  });
});

describe('numbers read the same everywhere', () => {
  it('shows accuracy with one decimal and no % sign', async () => {
    const { fmtAcc } = await import('../lib/numbers');
    expect(fmtAcc(58)).toBe('58.0');
    expect(fmtAcc(57.04)).toBe('57.0');
    expect(fmtAcc(null)).toBe('–');
    expect(fmtAcc(undefined, '—')).toBe('—');
  });
  it('never prints accuracy with a % sign in the screens', () => {
    const bad = SOURCES.filter(({ f }) => f.endsWith('.tsx')).flatMap(({ f, s }) => [...s.matchAll(/ccuracy[A-Za-z]*\)?\}%|ccuracy[A-Za-z]*\)?\}\s*%/g)].map((m) => `${f}: ${m[0]}`));
    expect(bad).toEqual([]);
  });
});

// WCAG contrast between two #rrggbb colours.
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const LIGHT = ['#ffffff', '#f1f0ee'];
const DARK = ['#262421', '#312e2b', '#3c3a37'];

describe('coloured text reads in both themes', () => {
  it('writes skill tier names in inks that reach 4.5:1', async () => {
    const { TIERS, tierInk } = await import('../lib/rewards/skills');
    for (const t of TIERS) {
      for (const bg of LIGHT) expect(contrast(t.ink, bg), `${t.name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      for (const bg of DARK) expect(contrast(t.inkDark, bg), `${t.name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(tierInk(1).style).toEqual({ '--ti': '#8f5523', '--td': '#e0a066' });
  });
  it('gives the streak number a deep ink on light surfaces', async () => {
    const { flameInk } = await import('../components/path/PathUI');
    for (const n of [1, 5, 10]) for (const bg of LIGHT) expect(contrast(flameInk(n), bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('keeps brand-700 and danger-700 at 4.5:1 on the page and on pale pills', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    const v = (name: string) => css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6})`))![1];
    for (const bg of [...LIGHT, v('brand-100')]) expect(contrast(v('brand-700'), bg), `brand-700 on ${bg}`).toBeGreaterThanOrEqual(4.5);
    for (const bg of LIGHT) expect(contrast(v('danger-700'), bg), `danger-700 on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it('has text-ok and text-bad switch ink in dark mode and back inside light surfaces', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    expect(css).toMatch(/\.dark \{\s*--ink-ok: var\(--color-brand-500\);\s*--ink-bad: var\(--color-danger-300\);/);
    expect(css).toMatch(/\.dark \.surface-light \{\s*--ink-ok: var\(--color-brand-700\);/);
    // No green or red ink left without a dark-mode partner.
    const bare = SOURCES.filter(({ f }) => f.endsWith('.tsx')).flatMap(({ f, s }) => s.split('\n').filter((l) => /(?<![\w:-])text-(brand|danger)-700(?![\w/-])/.test(l) && !/dark:text-(brand|danger)|dark:text-\[/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 80)}`));
    expect(bare).toEqual([]);
  });
});

describe('My mistakes speaks to the evidence', () => {
  const t = { games: 1, share: 1, phases: { opening: 1, middlegame: 0, endgame: 0 } };
  it('says "Seen in 1 game" and no shares under 5 games', async () => {
    const { themeMeta, topLine } = await import('../lib/games/mistakes');
    expect(themeMeta(t, 1)).toBe('Seen in 1 game');
    expect(themeMeta({ ...t, games: 3 }, 4)).toBe('Seen in 3 games');
    const line = topLine(t, 1, 'Spotting threats').join('');
    expect(line).toBe('From your first games, the mistake that shows up is spotting threats. A few more games and this gets sharper.');
    expect(line).not.toMatch(/%|most often/);
  });
  it('gives counts and the main phase from 5 games', async () => {
    const { themeMeta, topLine } = await import('../lib/games/mistakes');
    const big = { games: 3, share: 3 / 8, phases: { opening: 4, middlegame: 1, endgame: 0 } };
    expect(themeMeta(big, 8)).toBe('In 3 of 8 games · mostly in the opening');
    expect(topLine(big, 8, 'Forks')).toEqual(['Your most common mistake is ', 'forks', ': it came up in 3 of 8 games (38%), mostly in the opening.']);
  });
});

describe('achievement tiles carry one small line', () => {
  it('shows the date once earned, "Rated N" for a character, else progress, never the description', async () => {
    const { ACHIEVEMENTS, tileLine } = await import('../lib/progress/achievements');
    const games = ACHIEVEMENTS.find((a) => a.id === 'games-25')!;
    const maya = ACHIEVEMENTS.find((a) => a.portrait)!;
    const now = new Date(2026, 11, 8).getTime();
    expect(tileLine(games, new Date(2026, 11, 7).getTime(), null, now)).toBe('7 Dec');
    expect(tileLine(maya, undefined, null, now)).toMatch(/^Rated \d+$/);
    expect(tileLine(games, undefined, { games: 1 } as never, now)).toBe('1/25');
    expect(tileLine(ACHIEVEMENTS.find((a) => a.id === 'checkmate')!, undefined, null, now)).toBe('');
  });
});

describe('one accuracy for a game', () => {
  it('the result sheet and the review show the same accuracy for the same game', async () => {
    const { tryMove, START_FEN } = await import('../lib/chess/game');
    const { finalSummary, reviewGame } = await import('../lib/review');
    const { summarize } = await import('../lib/report');
    const { fmtAcc } = await import('../lib/numbers');
    // Legal's mate with you as Black: a mistake on move 4 and a blunder on move 5, and per-move
    // accuracies from the game that differ from the review's own (the round 11 bug: 57.0 vs 58.0).
    const LEGAL = ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'c8g4', 'b1c3', 'g7g6', 'f3e5', 'g4d1', 'c4f7', 'e8e7', 'c3d5'];
    const CP = [30, 30, 30, 40, 40, 80, 80, 300, 300, 900, 900, 900, null];
    const CLS: Record<number, 'mistake' | 'blunder'> = { 7: 'mistake', 9: 'blunder' };
    let fen = START_FEN;
    const plies = LEGAL.map((u, i) => {
      const r = tryMove(fen, u)!;
      const ply = { san: r.move.san, uci: u, fenBefore: fen, fenAfter: r.fen, color: (i % 2 ? 'b' : 'w') as 'w' | 'b', isUser: i % 2 === 1, evalAfter: CP[i] === null ? undefined : ({ type: 'cp', value: CP[i] } as const), classification: i % 2 === 1 ? (CLS[i] ?? 'best') : undefined, accuracy: i % 2 === 1 ? (CLS[i] ? 20 : 97) : undefined };
      fen = r.fen;
      return ply;
    });
    const game = { plies: plies as never, userColor: 'b' as const, startFen: START_FEN, userResult: 'loss' as const, reason: 'checkmate' };
    const sheet = finalSummary(game).accuracy;
    const review = reviewGame({ ...game, summary: finalSummary(game) }).me.accuracy;
    expect(fmtAcc(sheet)).toBe(fmtAcc(review));
    // The old quick number (from the moves' own accuracies) would have disagreed.
    expect(fmtAcc(summarize(game.plies).accuracy)).not.toBe(fmtAcc(review));
  });
});

describe('the placement card knows when to go', () => {
  it('shows until the placement is done, 3 lessons are complete, or it is dismissed', async () => {
    const { placementCardShown } = await import('../lib/course');
    expect(placementCardShown({ placed: false, lessonsDone: 0, dismissed: false })).toBe(true);
    expect(placementCardShown({ placed: false, lessonsDone: 2, dismissed: false })).toBe(true);
    expect(placementCardShown({ placed: true, lessonsDone: 0, dismissed: false })).toBe(false);
    expect(placementCardShown({ placed: false, lessonsDone: 3, dismissed: false })).toBe(false);
    expect(placementCardShown({ placed: false, lessonsDone: 0, dismissed: true })).toBe(false);
  });
});

describe('no shares from one game', () => {
  it('Insights rows under 3 games show the record without a % or a bar', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { ResultRow } = await import('../screens/InsightsScreen');
    const one = renderToStaticMarkup(createElement(ResultRow, { label: 'With White', row: { key: 'w', score: { w: 0, d: 0, l: 1 }, pct: 0 } as never }));
    expect(one.replace(/<!-- -->/g, '')).toContain('0W 0D 1L');
    expect(one).not.toMatch(/%<|rounded-full bg-stone-200/);
    const three = renderToStaticMarkup(createElement(ResultRow, { label: 'With White', row: { key: 'w', score: { w: 2, d: 0, l: 1 }, pct: 67 } as never }));
    expect(three).toContain('67%');
    expect(three).toContain('bg-danger-500');
  });
});

describe('round 11 · 4 touch and feedback', async () => {
  const css = readFileSync(join(SRC, 'index.css'), 'utf8');
  const { PRESS_SEL } = await import('../lib/press');
  it('every button holds its press for a quick tap, rows and cards too', () => {
    for (const sel of ['button', '[role="button"]:not([aria-roledescription])', '.press', '.tile']) expect(PRESS_SEL.split(',').map((x) => x.trim())).toContain(sel);
  });
  it('buttons scale to 0.97 and darken; rows and cards tint instead; reduced motion keeps only the darken', () => {
    const rule = css.match(/:where\(button, \[role='button'\]:not\(\[aria-roledescription\]\)\):where\(:not\(:disabled, \[aria-disabled='true'\], \.press, \.tile, \[data-no-press\]\)\):is\(:active, \[data-down\]\) \{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/scale: 0\.97/);
    expect(rule?.[1]).toMatch(/filter: brightness\(0\.9\)/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*:where\(button, \[role='button'\]:not\(\[aria-roledescription\]\)\):is\(:active, \[data-down\]\) \{ scale: none !important; \}/);
  });
  it('no control brings its own press scale', () => {
    expect(SOURCES.filter(({ s }) => /active:scale-/.test(s)).map(({ f }) => f)).toEqual([]);
  });
  it('disabled is 40% everywhere', () => {
    expect(css).toMatch(/:where\(:disabled, \[aria-disabled='true'\]\) \{\s*opacity: 0\.4;/);
    const off = SOURCES.flatMap(({ f, s }) => [...s.matchAll(/disabled:opacity-(\d+)/g)].filter((m) => m[1] !== '40').map(() => f));
    expect(off).toEqual([]);
  });
  it('tap pads: hit-N, hit-x-N and hit-y-N are registered lengths the harness can read', () => {
    expect(css).toMatch(/@property --hit-x \{ syntax: '<length>'/);
    expect(css).toMatch(/@property --hit-y \{ syntax: '<length>'/);
    for (const u of ['hit-*', 'hit-x-*', 'hit-y-*']) expect(css).toContain(`@utility ${u} {`);
  });
  it('the brief’s small controls have their pads: header back and gear, Options, the ⋮, sheet ×, review move chips', () => {
    const ui = readFileSync(join(SRC, 'components/ui.tsx'), 'utf8');
    expect(ui).toMatch(/hit-0\.5 flex h-10 w-10[^"]*" onClick=\{onBack \?\? pop\} aria-label="Back"/);
    expect(ui).toMatch(/aria-label=\{label\} onClick=\{onClick\} className="hit-0\.5 flex h-10 w-10/); // IconButton: gear, ⋮
    expect(readFileSync(join(SRC, 'screens/play/SetupView.tsx'), 'utf8')).toMatch(/hit-y-3 [^"]*" onClick=\{onOptions\}>Options/);
    expect(readFileSync(join(SRC, 'components/RewardsOverlay.tsx'), 'utf8')).toMatch(/hit-2 absolute top-1\.5 right-1\.5.*aria-label="Close"/);
    expect(readFileSync(join(SRC, 'screens/review/StepView.tsx'), 'utf8')).toMatch(/hit-y-2 flex min-w-11 shrink-0/);
    // The game's move strip too: a 44 px strip, each move at least 44 wide.
    const strip = readFileSync(join(SRC, 'components/MoveList.tsx'), 'utf8');
    expect(strip).toMatch(/no-scrollbar flex h-11 shrink-0/);
    expect(strip).toMatch(/hit-y-2 flex min-w-11 items-center justify-center/);
  });
  it('react-chessboard’s pieces (dnd-kit draggables) are not buttons to the press and disabled rules', () => {
    // A piece you can’t move has aria-disabled: it must not dim to 40%, and a dragged piece must not shrink.
    expect(css).not.toMatch(/:where\(button, \[role='button'\]\)/);
    expect(PRESS_SEL).not.toMatch(/\[role="button"\](?!:not\(\[aria-roledescription\]\))/);
  });
  it('cards and rows that open something tint when pressed (tile / press), never a bare button', () => {
    const tiles: [string, RegExp][] = [
      ['components/path/SkillStrip.tsx', /<button className="tile /],
      ['cups/screens/CupsTab.tsx', /<button className="card tile [^"]*" onClick=\{\(\) => cups\.setView\('cabinet'\)\}/],
      ['cups/ui/CupCard.tsx', /<button className="tile relative/],
      ['screens/PuzzlesScreen.tsx', /role="button" tabIndex=\{0\} className="tile /],
      ['screens/LearnScreen.tsx', /className="press [^"]*" onClick=\{\(\) => push\(\{ name: 'placement' \}\)\}/],
      ['screens/MistakesScreen.tsx', /<button className="press [^"]*" onClick=\{onToggle\}>/],
    ];
    for (const [f, re] of tiles) expect(readFileSync(join(SRC, f), 'utf8'), f).toMatch(re);
  });
});

describe('round 11 · 5 Play Coach’s settings in one place', () => {
  it('the Play Coach sheet has Sam talks, then the six coaching settings, in the brief’s order', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { CoachHelp } = await import('../components/PlayCoachOptions');
    const html = renderToStaticMarkup(createElement(CoachHelp)).replace(/<!-- -->/g, '');
    const order = ['Sam talks', 'How chatty is Coach Sam?', 'Ask “are you sure?” before a risky move', 'Pause and explain mistakes', 'Point out threats from the bot’s moves', 'Safety overlay', 'Show evaluation bar'];
    const at = order.map((t) => html.indexOf(t));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it('Settings keeps one Play Coach row (it opens the same sheet) and Human-like brain', () => {
    const src = readFileSync(join(SRC, 'screens/SettingsScreen.tsx'), 'utf8');
    for (const key of ['coachLevel', 'coachStyle', 'checkBeforeMove', 'pauseOnMistakes', 'botNotes', 'safetyOverlay', 'showEvalBar']) expect(src).not.toContain(key);
    expect(src).toContain('data-testid="settings-coach-row"');
    expect(src).toMatch(/<span className="block text-body font-semibold">Play Coach<\/span>\s*<span className="block text-meta text-stone-500">How Sam helps you<\/span>/);
    expect(src).toContain('<PlayCoachSheet open={coachSheet}');
    expect(src).toContain('Human-like brain');
    expect(readFileSync(join(SRC, 'screens/play/SetupView.tsx'), 'utf8')).toContain("<PlayCoachSheet open={sheet === 'coach'}");
  });
  it('no setting changed its default', async () => {
    const { useSettings } = await import('../lib/settings');
    const s = useSettings.getState();
    expect({ coachLevel: s.coachLevel, coachStyle: s.coachStyle, checkBeforeMove: s.checkBeforeMove, pauseOnMistakes: s.pauseOnMistakes, botNotes: s.botNotes, safetyOverlay: s.safetyOverlay, showEvalBar: s.showEvalBar, maiaVersion: s.maiaVersion }).toEqual({
      coachLevel: 'full', coachStyle: 'gentle', checkBeforeMove: true, pauseOnMistakes: true, botNotes: true, safetyOverlay: false, showEvalBar: false, maiaVersion: 'maia3',
    });
  });
});

describe('round 11 · 6 wrapping leftovers', () => {
  it('a cup’s rating range never breaks at its dash', async () => {
    const { bandText } = await import('../cups/ui/bits');
    expect(bandText('bronze')).toMatch(/^\d+–\u2060\d+$/);
  });
  it('the cup-won stars line never starts a line with its “·”', () => {
    expect(readFileSync(join(SRC, 'cups/screens/CupWon.tsx'), 'utf8')).toContain("join('\\u00a0· ')");
  });
});
