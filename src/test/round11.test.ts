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
