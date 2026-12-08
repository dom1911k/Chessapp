// Small pieces shared by the Cups screens (round 10: the app's own style, gold for cup things only).
import type { ReactNode } from 'react';
import { Star } from 'lucide-react';
import { Portrait } from '../../components/Coach';
import { StrangerAvatar } from '../../components/StrangerAvatar';
import { UserAvatar } from '../../components/UserAvatar';
import { TypeIcon } from '../../components/TypeIcon';
import { quirkById } from '../../lib/playerTypes';
import { YOU, tierInfo, type CupTier } from '../ladder';
import type { CupState } from '../cup';
import type { CupSummary } from '../meta';

/** Gold for cup things: #f2b51c fills; small caps labels in #e3b341 (a deeper gold on light). */
export const GOLD = '#f2b51c';
export const goldText = 'text-[#8a6416] dark:text-[#e3b341]';

/** "YOUR CUP", "GOLD CUP · SEMI-FINAL". */
export function GoldLabel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`text-label font-extrabold uppercase ${goldText} ${className}`}>{children}</div>;
}

/** A player's face: you, a character's portrait, or a stranger's default avatar. */
export function PlayerAvatar({ c, id, size = 40, className = '' }: { c: CupState; id: string; size?: number; className?: string }) {
  if (id === YOU) return <UserAvatar size={size} className={className} />;
  const p = c.players[id];
  if (p?.stranger) return <StrangerAvatar avatar={p.stranger.avatar} size={size} className={className} />;
  return <Portrait id={p?.character ?? id} size={size} className={`rounded-md ${className}`} />;
}

/** A player's types as small chips with their icons. */
export function TypeChips({ types, className = '' }: { types: string[]; className?: string }) {
  const qs = types.map(quirkById).filter((q): q is NonNullable<typeof q> => !!q);
  if (!qs.length) return null;
  return (
    <span className={`flex flex-wrap gap-1.5 ${className}`}>
      {qs.map((q) => (
        <span key={q.id} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-meta font-semibold text-stone-700 dark:bg-stone-800 dark:text-stone-200" data-type={q.id}>
          <TypeIcon type={q.id} size={12} className="text-stone-500 dark:text-stone-400" />
          {q.name}
        </span>
      ))}
    </span>
  );
}

/** Three stars: earned in gold, the rest as quiet outlines. */
export function Stars({ have, size = 14, className = '' }: { have: boolean[]; size?: number; className?: string }) {
  return (
    <span className={`inline-flex gap-0.5 ${className}`} aria-label={`${have.filter(Boolean).length} of 3 stars`} data-testid="cup-stars">
      {[0, 1, 2].map((i) => (
        <Star key={i} size={size} strokeWidth={2} className={have[i] ? 'fill-[#f2b51c] text-[#c9910b]' : 'text-stone-300 dark:text-stone-600'} data-on={have[i] || undefined} />
      ))}
    </span>
  );
}

export const tierName = (t: CupTier) => tierInfo(t).name;
/** "100–300": a word joiner after the dash keeps the range on one line. */
export const bandText = (t: CupTier) => tierInfo(t).band.join('–\u2060');

const PLACE_RANK = { winner: 4, final: 3, semi: 2, quarter: 1 } as const;
const PLACE_BEST = { winner: 'won', final: 'final', semi: 'semi-final', quarter: 'quarter-final' } as const;

/** "Won twice", "Best: semi-final", or '' before your first cup of the tier. */
export function bestFinish(history: CupSummary[], tier: string): string {
  const mine = history.filter((h) => h.tier === tier);
  if (!mine.length) return '';
  const wins = mine.filter((h) => h.place === 'winner').length;
  if (wins) return wins === 1 ? 'Won once' : wins === 2 ? 'Won twice' : `Won ${wins}×`;
  const best = mine.reduce((a, b) => (PLACE_RANK[b.place] > PLACE_RANK[a.place] ? b : a));
  return `Best: ${PLACE_BEST[best.place]}`;
}

/** "You have Black · a draw sends you through". */
export const colourLine = (color: 'w' | 'b') => (color === 'w' ? 'You have White' : 'You have Black · a draw sends you through');

/** The one-time notice, in gold. */
export function CupsNotice({ notice }: { notice: string[] }) {
  return (
    <>
      {notice.map((n) => (
        <p key={n} className="rounded-[10px] bg-[#f2b51c]/15 px-3.5 py-2.5 text-small text-stone-700 ring-1 ring-[#f2b51c]/40 dark:text-stone-200" data-testid="cups-notice">
          {n}
        </p>
      ))}
    </>
  );
}
