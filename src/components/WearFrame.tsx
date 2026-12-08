// "Wear it": put on a frame from where you win it (round 11). Once worn it reads "Wearing" with a
// check, so the choice is visible without going to Profile.
import { Check } from 'lucide-react';
import { useSettings } from '../lib/settings';

export function WearFrame({ id, onDark = false }: { id: string; onDark?: boolean }) {
  const worn = useSettings((s) => s.avatarFrame === id);
  if (worn)
    return (
      <span className={`inline-flex h-10 shrink-0 items-center gap-1 px-1 text-[14px] font-bold ${onDark ? 'text-[#7ed957]' : 'text-brand-700 dark:text-brand-500'}`} data-testid="wear-frame-worn">
        <Check size={16} strokeWidth={3} /> Wearing
      </span>
    );
  return (
    <button
      className={`h-10 shrink-0 rounded-[10px] px-3.5 text-[14px] font-bold transition-transform active:scale-[0.97] ${onDark ? 'bg-white/15 text-white ring-1 ring-white/20 active:bg-white/25' : 'btn-secondary !min-h-10 !py-0'}`}
      onClick={(e) => {
        e.stopPropagation();
        useSettings.getState().set({ avatarFrame: id });
      }}
      data-testid="wear-frame"
    >
      Wear it
    </button>
  );
}
