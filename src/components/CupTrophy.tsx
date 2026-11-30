// The cup trophy (round 10), drawn as one SVG used everywhere a tier appears: a bowl with two
// handles, a stem and a base with a plaque, in a metallic three-stop gradient per tier with a white
// shine. Diamond gets two facet lines, Champions a gold rim. Not won yet: the same shape in stone.
// The markup is a string, so the shared cup image draws the very same trophy.
import { useId } from 'react';

export const TROPHY_COLORS: Record<string, [string, string, string]> = {
  bronze: ['#ffd9b5', '#d08a52', '#7a4520'],
  silver: ['#ffffff', '#c3ccd6', '#6f7b88'],
  gold: ['#fff4b8', '#f2b51c', '#9a6a08'],
  platinum: ['#f2fffa', '#9fe3cf', '#3f8f7a'],
  diamond: ['#eefcff', '#9be7ff', '#5b6fd0'],
  elite: ['#d9ffec', '#34c486', '#0d6644'],
  champions: ['#f5e6ff', '#a87bff', '#4b2aa8'],
};
const STONE: [string, string, string] = ['#5c5955', '#4a4744', '#2f2d2a'];

/** The trophy's inner SVG (viewBox 0 0 64 72); `uid` keeps gradient ids unique on the page. */
export function trophyMarkup(tier: string, lit: boolean, uid: string): string {
  const [light, mid, dark] = lit ? (TROPHY_COLORS[tier] ?? TROPHY_COLORS.gold) : STONE;
  const m = `cm${uid}`;
  const sd = `cs${uid}`;
  const rim = tier === 'champions' && lit ? `<path d="M13 7.5 Q32 13 51 7.5" fill="none" stroke="#f2b51c" stroke-width="2.4" stroke-linecap="round"/>` : '';
  const facets = tier === 'diamond' && lit ? `<path d="M23 10 L28 39" stroke="${light}" stroke-width="1.1" opacity="0.75"/><path d="M41 10 L36 39" stroke="${dark}" stroke-width="1.1" opacity="0.45"/>` : '';
  return (
    `<defs><linearGradient id="${m}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="${mid}"/><stop offset="0.38" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient>` +
    `<linearGradient id="${sd}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>` +
    // Handles
    `<path d="M15 13 C5 13 4 30 19 33" fill="none" stroke="${dark}" stroke-width="4.5" stroke-linecap="round"/>` +
    `<path d="M49 13 C59 13 60 30 45 33" fill="none" stroke="${dark}" stroke-width="4.5" stroke-linecap="round"/>` +
    `<path d="M15 13 C6.5 13 6 28 19 31.5" fill="none" stroke="${mid}" stroke-width="2" stroke-linecap="round" opacity="0.9"/>` +
    `<path d="M49 13 C57.5 13 58 28 45 31.5" fill="none" stroke="${mid}" stroke-width="2" stroke-linecap="round" opacity="0.9"/>` +
    // Bowl, rim, facets, shine
    `<path d="M13 7 H51 V19 C51 34 42.5 42 32 42 C21.5 42 13 34 13 19 Z" fill="url(#${m})" stroke="${dark}" stroke-width="1.2"/>` +
    `<ellipse cx="32" cy="7.5" rx="19" ry="2.6" fill="${lit ? light : '#6a6662'}" stroke="${dark}" stroke-width="1"/>` +
    rim +
    facets +
    `<path d="M19.5 12 C18.5 21 20.5 29.5 25.5 35" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity="${lit ? 0.75 : 0.18}"/>` +
    // Stem, knot, base with a plaque
    `<rect x="28.5" y="41" width="7" height="8" fill="url(#${sd})"/>` +
    `<ellipse cx="32" cy="45" rx="5.5" ry="2" fill="${mid}" stroke="${dark}" stroke-width="0.8"/>` +
    `<rect x="21" y="49" width="22" height="6" rx="1.2" fill="url(#${m})" stroke="${dark}" stroke-width="1"/>` +
    `<path d="M17 55 H47 L49.5 66 H14.5 Z" fill="url(#${m})" stroke="${dark}" stroke-width="1.2" stroke-linejoin="round"/>` +
    `<rect x="25" y="58" width="14" height="5" rx="1" fill="${lit ? dark : '#262422'}" opacity="${lit ? 0.55 : 0.9}"/>`
  );
}

/** A whole SVG document of the trophy (for drawing it on a canvas). */
export const trophySvg = (tier: string, lit = true) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 72">${trophyMarkup(tier, lit, 'x')}</svg>`;

/** `size`: the trophy's height in px. `lit`: won (the tier's metal) or not yet (stone). */
export function CupTrophy({ tier, size = 48, lit = true, className = '' }: { tier: string; size?: number; lit?: boolean; className?: string }) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 64 72"
      width={(size * 64) / 72}
      height={size}
      className={className}
      role="img"
      aria-label={`${tier[0].toUpperCase()}${tier.slice(1)} Cup${lit ? '' : ' (not won yet)'}`}
      data-tier={tier}
      data-lit={lit || undefined}
      dangerouslySetInnerHTML={{ __html: trophyMarkup(tier, lit, uid) }}
    />
  );
}
