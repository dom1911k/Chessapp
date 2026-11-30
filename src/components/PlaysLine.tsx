// "Plays: Turtle · Endgame Grinder" under a character's name: their player types with their icons
// (round 10: lucide, as everywhere types appear), 12px. Mei's change per game, so hers reads
// "Plays one of:". (Round 7.)
import { quirkById } from '../lib/playerTypes';
import type { Opponent } from '../lib/people';
import { TypeIcon } from './TypeIcon';

export function PlaysLine({ o }: { o: Opponent }) {
  const ids = o.typePool ?? o.types ?? [];
  const qs = ids.map(quirkById).filter((q): q is NonNullable<typeof q> => !!q);
  if (!qs.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12px]" data-testid="plays-line">
      <span className="text-stone-500 dark:text-stone-400">{o.typePool ? 'Plays one of:' : 'Plays:'}</span>
      {qs.map((q) => (
        <span key={q.id} className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 font-semibold text-stone-700 dark:bg-stone-800 dark:text-stone-200" data-type={q.id}>
          <TypeIcon type={q.id} size={12} className="text-stone-500 dark:text-stone-400" />
          {q.name}
        </span>
      ))}
    </div>
  );
}
