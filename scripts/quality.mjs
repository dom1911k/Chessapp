// Quality sweep for the screenshot harness (round 11, Phase 6). After each screenshot, `audit`
// runs in the page and lists, for the visible screen:
//   cut       text an ellipsis or line clamp is actually cutting
//   size      a font size off the type scale (art exempt: svg text, [data-art] subtrees)
//   weight    a font weight off the scale
//   contrast  text under 18 px below 4.5:1, or bold text 18 px and over below 3:1
//   target    a button or link under 40 px in either dimension (a `hit-*` pad counts)
//   press     a wide button (a row or a card) without a row or card press state, so it would scale
//   muted     a working (enabled) button that looks disabled
// `report` writes .cache/screens/<label>/quality.txt: every finding not on the allow-list, then the
// allowed ones with their reasons.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Type scale (index.css @theme): font sizes in px and weights. */
export const SCALE = { sizes: [11, 12, 13, 14, 15, 16, 17, 20, 24, 28, 34], weights: [450, 600, 700, 800] };

/** Findings that stay, with a one-line reason each. kind, then regexes on scene and text. */
export const ALLOW = [
  { kind: 'cut', text: /./, scene: /bracket|cup-hub/, why: 'the bracket’s narrow columns cut long names at 12 characters by design' },
  { kind: 'cut', scene: /review|report/, text: /./, where: /move-list|moves/, why: 'the move list scrolls sideways' },
  { kind: 'cut', where: /chat|coach-line/, why: 'chat lines fade out as they scroll' },
  { kind: 'cut', where: /why-clamp|why-line/, why: '“Why it works” opens to the full text on tap' },
  { kind: 'contrast', scene: /(-mid|crossfade|reveal-\d+)$/, why: 'captured mid-transition on purpose: the colours are a passing frame' },
  { kind: 'contrast', where: /^(level-text|moment-layer)$/, why: 'celebration overlays: the text sits on a dark scrim and art the audit cannot composite' },
  { kind: 'contrast', scene: /opponent-picker/, why: 'the neighbouring cards peek in dimmed; the centred card is full strength' },
  { kind: 'target', where: /^opponent-dots$/, why: 'the carousel’s page dots: 44 px tall and as wide as ten fit in the row; swiping is the main way through' },
  { kind: 'target', text: /^Cancel promotion$/, why: 'chess.com’s half-square ×; a tap anywhere off the strip also cancels' },
  { kind: 'muted', scene: /opponent-picker|opponents?$/, why: 'the neighbouring cards peek in dimmed; the centred card is full strength' },
  { kind: 'target', scene: /analys/, text: /^(\d+(\.|…)\s?)?[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?$|^O-O(-O)?[+#]?$/, why: 'analysis notation is running text: each move is a word in a line, as on chess.com; the arrows under the board step through it' },
];

/** In the page: the findings for what is on screen now. */
export function audit(scale) {
  const SIZES = new Set(scale.sizes);
  const WEIGHTS = new Set(scale.weights);
  const out = [];
  const W = innerWidth;
  const H = innerHeight;
  const txt = (el) => (el.innerText || el.textContent || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const where = (el) => {
    const t = el.closest('[data-testid]');
    return t ? t.getAttribute('data-testid') : '';
  };
  const onScreen = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return false;
    for (let a = el; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) return false;
      if (a.getAttribute('aria-hidden') === 'true' && a !== document.body) return false;
    }
    // Covered by something else (a sheet, a modal): only what the eye sees counts.
    const x = Math.min(W - 1, Math.max(0, r.left + Math.min(r.width / 2, 8)));
    const y = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
    const top = document.elementFromPoint(x, y);
    if (top && top !== el && !el.contains(top) && !top.contains(el)) {
      // Something sits on top: fine if it is see-through for pointers only (overlays with no paint).
      const cs = getComputedStyle(top);
      const painted = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || top.childElementCount > 0 || (top.textContent ?? '').trim();
      if (painted) return false;
    }
    return true;
  };
  const art = (el) => !!el.closest('svg, [data-art], canvas');
  // Mid-animation (a word fading in, a sheet sliding): its colour is a passing frame, so contrast waits.
  const moving = new Set(document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.effect?.target).filter(Boolean));
  const animating = (el) => {
    for (let a = el; a; a = a.parentElement) if (moving.has(a)) return true;
    return false;
  };

  // ---- Colour ----
  const parse = (c) => {
    const m = c.match(/^rgba?\(([^)]+)\)$/);
    if (!m) return null;
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const cv = document.createElement('canvas').getContext('2d');
  const toRgba = (c) => {
    const d = parse(c);
    if (d) return d;
    // oklch()/color(): let the canvas resolve it.
    cv.clearRect(0, 0, 1, 1);
    cv.fillStyle = '#000';
    cv.fillStyle = c;
    cv.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = cv.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a: a / 255 };
  };
  const gradAvg = (bi) => {
    const cols = [...bi.matchAll(/(rgba?\([^)]+\)|oklch\([^)]+\)|#[0-9a-f]{3,8})/gi)].map((m) => toRgba(m[1]));
    if (!cols.length) return null;
    const n = cols.length;
    return cols.reduce((s, c) => ({ r: s.r + c.r / n, g: s.g + c.g / n, b: s.b + c.b / n, a: s.a + c.a / n }), { r: 0, g: 0, b: 0, a: 0 });
  };
  // Premultiplied "src over dst".
  const over = (s, d) => ({ r: s.r + d.r * (1 - s.a), g: s.g + d.g * (1 - s.a), b: s.b + d.b * (1 - s.a), a: s.a + d.a * (1 - s.a) });
  const pm = (c) => ({ r: (c.r * c.a) / 255, g: (c.g * c.a) / 255, b: (c.b * c.a) / 255, a: c.a });
  const canvasBg = (() => {
    const b = toRgba(getComputedStyle(document.body).backgroundColor);
    const h = toRgba(getComputedStyle(document.documentElement).backgroundColor);
    return over(pm(b), over(pm(h), { r: 1, g: 1, b: 1, a: 1 }));
  })();
  /** The colour at a text pixel and just beside it, through every ancestor's background and opacity. */
  const colours = (el) => {
    const chain = [];
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) chain.push(a);
    let fg = pm(toRgba(getComputedStyle(el).color));
    let bg = { r: 0, g: 0, b: 0, a: 0 };
    let unknown = false;
    for (const a of chain) {
      const cs = getComputedStyle(a);
      let back = pm(toRgba(cs.backgroundColor));
      if (cs.backgroundImage && cs.backgroundImage !== 'none') {
        if (/url\(/.test(cs.backgroundImage)) unknown = true;
        const g = gradAvg(cs.backgroundImage);
        if (g) back = over(pm(g), back);
      }
      fg = over(fg, back);
      bg = over(bg, back);
      const o = Number(cs.opacity);
      if (o < 1) {
        fg = { r: fg.r * o, g: fg.g * o, b: fg.b * o, a: fg.a * o };
        bg = { r: bg.r * o, g: bg.g * o, b: bg.b * o, a: bg.a * o };
      }
    }
    fg = over(fg, canvasBg);
    bg = over(bg, canvasBg);
    return { fg, bg, unknown };
  };
  const lum = (c) => {
    const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const isBrand = (c) => Math.abs(c.r * 255 - 129) < 14 && Math.abs(c.g * 255 - 182) < 14 && Math.abs(c.b * 255 - 76) < 14;

  // ---- Text ----
  const seen = new Set();
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (tw.nextNode()) {
    const t = tw.currentNode;
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    if (el.closest('script, style, [data-quality-skip]')) continue;
    if (!onScreen(el)) continue;
    const cs = getComputedStyle(el);
    const text = txt(el);
    const w = where(el);
    // Cut: this element or the nearest block that clips it.
    for (let a = el, i = 0; a && i < 3; a = a.parentElement, i++) {
      const s = getComputedStyle(a);
      const clamp = s.webkitLineClamp && s.webkitLineClamp !== 'none';
      if (s.textOverflow === 'ellipsis' && a.scrollWidth > a.clientWidth + 1) {
        out.push({ kind: 'cut', text: txt(a), value: `${a.scrollWidth}>${a.clientWidth}px`, where: where(a) });
        break;
      }
      if (clamp && a.scrollHeight > a.clientHeight + 1) {
        out.push({ kind: 'cut', text: txt(a), value: `clamp ${s.webkitLineClamp}`, where: where(a) });
        break;
      }
    }
    if (art(el)) continue;
    const fs = Math.round(parseFloat(cs.fontSize) * 100) / 100;
    const fw = Number(cs.fontWeight);
    if (!SIZES.has(fs)) out.push({ kind: 'size', text, value: `${fs}px`, where: w });
    if (!WEIGHTS.has(fw)) out.push({ kind: 'weight', text, value: String(fw), where: w });
    if (cs.webkitTextFillColor && cs.webkitTextFillColor !== cs.color && /transparent|rgba\(0, 0, 0, 0\)/.test(cs.webkitTextFillColor)) continue;
    if (animating(el)) continue;
    // An inactive control (disabled) is exempt from contrast, as in WCAG.
    if (el.closest('button:disabled, [aria-disabled="true"], fieldset:disabled')) continue;
    const { fg, bg, unknown } = colours(el);
    if (unknown) continue;
    const r = ratio(fg, bg);
    // The brief's rule: under 18 px needs 4.5:1; bold at 18 px and over needs 3:1 (regular 18+ too).
    const need = fs >= 18 ? 3 : 4.5;
    const white = fg.r > 0.97 && fg.g > 0.97 && fg.b > 0.97;
    if (r < need && !(white && isBrand(bg))) out.push({ kind: 'contrast', text, value: `${r.toFixed(2)} ${hex(fg)} on ${hex(bg)}`, where: w });
  }

  // ---- Targets ----
  const targets = document.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="switch"], [role="radio"], [role="checkbox"], [role="link"], select, input:not([type="hidden"])');
  for (const el of targets) {
    if (el.disabled || el.closest('[data-quality-skip]')) continue;
    // The board's pieces are dnd-kit draggables (role="button"): the square is the target.
    if (el.matches('[aria-roledescription]')) continue;
    if (el.parentElement?.closest('button, a[href], [role="button"]')) continue;
    if (!onScreen(el)) continue;
    // A switch inside its <label> takes taps anywhere on the label's row.
    const r = (el.closest('label') ?? el).getBoundingClientRect();
    // A `hit-*` pad (index.css) counts: --hit-x / --hit-y are registered lengths, so they read in px.
    const cs = getComputedStyle(el);
    const padded = /\bhit-/.test(el.getAttribute('class') ?? '');
    const w = r.width + (padded ? 2 * (parseFloat(cs.getPropertyValue('--hit-x')) || 0) : 0);
    const h = r.height + (padded ? 2 * (parseFloat(cs.getPropertyValue('--hit-y')) || 0) : 0);
    if (w < 40 || h < 40) out.push({ kind: 'target', text: txt(el) || el.getAttribute('aria-label') || el.tagName.toLowerCase(), value: `${Math.round(w)}x${Math.round(h)}`, where: where(el) });
    // Press (round 11, 4.2): buttons scale 0.97 and darken; a row or a card tints (`press` / `tile`)
    // and never scales. A wide control with none of these would scale like a button.
    const own = el.getBoundingClientRect();
    if (el.matches('button, [role="button"]') && own.width >= 240 && own.height >= 44 && !el.matches('.press, .tile, .btn, .btn-primary, .btn-secondary, .btn-ghost, [data-no-press], [data-lip], [role="switch"]') && !el.closest('[data-segmented]'))
      out.push({ kind: 'press', text: txt(el) || el.getAttribute('aria-label') || 'button', value: `${Math.round(own.width)}x${Math.round(own.height)}`, where: where(el) });
    // Disabled versus muted (4.3): a working button never looks disabled (40% is for disabled ones).
    if (!animating(el) && Number(getComputedStyle(el).opacity) < 0.75)
      out.push({ kind: 'muted', text: txt(el) || el.getAttribute('aria-label') || 'button', value: `opacity ${getComputedStyle(el).opacity}`, where: where(el) });
  }
  return out;
}

/** Findings collected over a run: { tag, scene, kind, text, value, where }. */
export const found = [];

export function allowed(f) {
  return ALLOW.find((a) => a.kind === f.kind && (!a.scene || a.scene.test(f.scene)) && (!a.text || a.text.test(f.text)) && (!a.where || a.where.test(f.where ?? '')));
}

export function report(dir) {
  const key = (f) => `${f.kind}\t${f.scene}\t${f.text}`;
  const uniq = new Map();
  for (const f of found) {
    const k = key(f);
    const u = uniq.get(k);
    if (u) u.tags.add(f.tag);
    else uniq.set(k, { ...f, tags: new Set([f.tag]) });
  }
  const all = [...uniq.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.scene.localeCompare(b.scene) || a.text.localeCompare(b.text));
  const open = all.filter((f) => !allowed(f));
  const ok = all.filter((f) => allowed(f));
  const line = (f) => `${f.kind.padEnd(8)} ${f.scene.padEnd(26)} ${JSON.stringify(f.text).padEnd(48)} ${f.value}${f.where ? `  [${f.where}]` : ''}  (${[...f.tags].join(', ')})`;
  const count = (list) => Object.entries(list.reduce((m, f) => ((m[f.kind] = (m[f.kind] ?? 0) + 1), m), {})).map(([k, n]) => `${k} ${n}`).join(' · ') || 'none';
  const body = [
    `Quality sweep: ${open.length} open (${count(open)}), ${ok.length} allowed`,
    '',
    ...open.map(line),
    '',
    '---- Allowed ----',
    ...ok.map((f) => `${line(f)}  — ${allowed(f).why}`),
    '',
  ].join('\n');
  writeFileSync(join(dir, 'quality.txt'), body);
  writeFileSync(join(dir, 'quality.json'), JSON.stringify(all.map((f) => ({ ...f, tags: [...f.tags], allowed: !!allowed(f) }))));
  return { open: open.length, allowed: ok.length, summary: count(open) };
}
