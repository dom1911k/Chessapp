import { useEffect, useState } from 'react';
import { Check, Lock } from 'lucide-react';
import { CosmeticPreview } from '../components/CosmeticPreview';
import { Header, Segmented, usePaneSlide } from '../components/ui';
import { useCelebrate } from '../lib/celebrate';
import { COSMETICS, equip, isEquipped, isUnlocked, unlockContext, unlockText, type Cosmetic, type CosmeticKind, type UnlockContext } from '../lib/rewards/cosmetics';
import { useSettings } from '../lib/settings';
import { previewPack } from '../lib/sound';

const KINDS: CosmeticKind[] = ['board', 'pieces', 'fx', 'hl', 'snd'];
const TAB: Record<CosmeticKind, string> = { board: 'Boards', pieces: 'Pieces', fx: 'Effects', hl: 'Colours', snd: 'Sounds' };

/** Boards, pieces, celebrations, move colours and sounds — unlocked by playing. */
export function CollectionScreen() {
  const [kind, setKind] = useState<CosmeticKind>('board');
  // A new tab's tiles slide in from the side the pill moved toward (round 9).
  const pane = usePaneSlide(kind, KINDS);
  const [ctx, setCtx] = useState<UnlockContext | null>(null);
  const settings = useSettings();
  useEffect(() => void unlockContext().then(setCtx), []);
  const total = COSMETICS.length;
  const owned = ctx ? COSMETICS.filter((c) => isUnlocked(c, ctx)).length : 0;
  const items = COSMETICS.filter((c) => c.kind === kind);

  const tap = (c: Cosmetic) => {
    if (!ctx || !isUnlocked(c, ctx)) return;
    equip(c);
    if (c.kind === 'snd') previewPack(c.key);
    if (c.kind === 'fx') useCelebrate.getState().confetti({ style: c.key, force: true });
  };

  return (
    <div className="flex h-full flex-col">
      <Header title="Collection" subtitle={ctx ? `${owned} of ${total} unlocked` : undefined} back />
      <div className="mx-auto w-full max-w-xl px-4 pb-2">
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
          <div className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-500 transition-all duration-700" style={{ width: `${(owned / total) * 100}%` }} />
        </div>
        <div className="-mx-1 overflow-x-auto px-1">
          <Segmented value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k, label: TAB[k] }))} />
        </div>
      </div>
      <div ref={pane} className="mx-auto grid w-full max-w-xl flex-1 auto-rows-min grid-cols-2 gap-2.5 overflow-y-auto px-4 pb-4 land:max-w-4xl land:grid-cols-4" data-pane={kind}>
        {items.map((c) => {
          const open = !!ctx && isUnlocked(c, ctx);
          const on = isEquipped(c, settings);
          return (
            <button
              key={c.id}
              onClick={() => tap(c)}
              className={`card flex flex-col items-center gap-2 !p-3 text-center transition active:scale-[0.98] ${on ? '!ring-2 !ring-brand-500' : ''}`}
            >
              <div className="relative">
                <div className={open ? '' : 'opacity-75 grayscale-[0.7]'}>
                  <CosmeticPreview c={c} size={72} />
                </div>
                {!open && (
                  <span className="absolute -right-1.5 -bottom-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-stone-700 text-white ring-2 ring-white dark:ring-stone-900">
                    <Lock size={14} />
                  </span>
                )}
                {on && (
                  <span className="absolute -right-1.5 -bottom-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-brand-700 text-white ring-2 ring-white dark:ring-stone-900">
                    <Check size={15} strokeWidth={3} />
                  </span>
                )}
              </div>
              <span className="text-body leading-tight font-semibold">{c.name}</span>
              {on ? (
                <span className="text-meta leading-tight font-semibold text-brand-700 dark:text-brand-500">In use</span>
              ) : !open ? (
                <span className="text-meta leading-tight text-stone-500 dark:text-stone-400" data-testid="unlock-line">
                  {c.unlock.kind === 'rating' ? <><b className="text-stone-700 tabular-nums dark:text-stone-200">{c.unlock.n}</b> on the journey</> : unlockText(c.unlock)}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
