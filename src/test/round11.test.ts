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
