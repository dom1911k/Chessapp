// The trophy cabinet (round 10): a shelf of all seven trophies on dark wood, your record per cup,
// the styles you've beaten, and your nemesis.
import { Header, useBackHandler } from '../../components/ui';
import { CupTrophy } from '../../components/CupTrophy';
import { TypeIcon } from '../../components/TypeIcon';
import { QUIRKS } from '../../lib/playerTypes';
import { TIERS, tierInfo, type CupTier } from '../ladder';
import { useCupsMeta } from '../meta';
import { useCup } from '../store';
import { stylesBeaten } from '../mastery';
import { Stars, tierName } from '../ui/bits';

export function Cabinet({ onBack }: { onBack: () => void }) {
  const meta = useCupsMeta();
  const trophies = useCup((s) => s.trophies);
  useBackHandler(() => (onBack(), true));
  const entered = TIERS.filter((t) => meta.history.some((h) => h.tier === t));
  const beaten = stylesBeaten(meta.codex);
  const nem = meta.nemesis;
  const nemName = nem ? (nem.stranger?.name ?? meta.history.flatMap((h) => Object.entries(h.names ?? {})).find(([id]) => id === nem.id)?.[1] ?? nem.id) : '';
  return (
    <div className="flex h-full flex-col" data-testid="cup-cabinet">
      <Header title="Trophy cabinet" back onBack={onBack} />
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4 pt-2">
        {/* The shelf: every trophy, lit when won, on dark wood. */}
        <section className="overflow-hidden rounded-[14px] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.08)]" style={{ background: 'linear-gradient(180deg, #4a3523, #2e2015 60%, #22170e)' }} data-testid="cabinet-shelf">
          <div className="grid grid-cols-4 gap-y-1">
            {TIERS.map((t) => {
              const n = trophies[t] ?? 0;
              return (
                <div key={t} className="flex flex-col items-center border-b-[5px] border-[#1a110a] px-1 pt-2 pb-1 text-center" style={{ boxShadow: '0 6px 0 -1px rgba(255,214,150,.08)' }}>
                  <span className="relative">
                    <CupTrophy tier={t} size={52} lit={n > 0} className={n > 0 ? 'drop-shadow-[0_4px_8px_rgba(0,0,0,.5)]' : 'opacity-70'} />
                    {n > 1 && <span className="absolute -top-1 -right-2 rounded-full bg-[#f2b51c] px-1.5 text-[11px] font-extrabold text-[#3a2a00]">×{n}</span>}
                  </span>
                  <span className={`mt-1 text-[11px] leading-tight font-bold ${n > 0 ? 'text-[#f7e2b0]' : 'text-[#bfa98a]/55'}`}>{tierInfo(t).name.replace(' Cup', '')}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section data-testid="cabinet-cups">
          <h2 className="mb-1.5 section-title">Your cups</h2>
          {entered.length ? (
            <div className="card divide-y divide-stone-100 !p-0 dark:divide-white/[0.06]">
              {entered.map((t) => (
                <CupRow key={t} t={t} />
              ))}
            </div>
          ) : (
            <p className="card !p-3.5 text-[14px] text-stone-600 dark:text-stone-300">Your cups will be listed here once you've played one.</p>
          )}
        </section>

        {meta.history.length > 0 && (
          <section data-testid="cabinet-history">
            <h2 className="mb-1.5 section-title">Recent cups</h2>
            <div className="card divide-y divide-stone-100 !p-0 dark:divide-white/[0.06]">
              {[...meta.history]
                .sort((a, b) => b.endedAt - a.endedAt)
                .slice(0, 8)
                .map((h) => (
                  <div key={h.id} className="flex items-center gap-3 px-3.5 py-2.5 text-[13.5px]" data-tier={h.tier}>
                    <CupTrophy tier={h.tier} size={26} lit={h.place === 'winner'} className="shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {tierInfo(h.tier as CupTier)?.name ?? 'Cup'} · {PLACE[h.place]}
                      </span>
                      <span className="block truncate text-[12px] text-stone-500 dark:text-stone-400">
                        {[h.perf !== undefined ? `perf. ${h.perf}` : '', new Date(h.endedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </div>
                ))}
            </div>
          </section>
        )}

        <section data-testid="cabinet-styles">
          <h2 className="mb-1.5 section-title">
            Styles you've beaten · {beaten} of {QUIRKS.length}
          </h2>
          <div className="card flex flex-wrap gap-1.5 !p-3">
            {QUIRKS.map((q) => {
              const on = (meta.codex[q.id]?.beaten ?? 0) > 0;
              return (
                <span key={q.id} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-semibold ${on ? 'bg-[#f2b51c]/20 text-stone-800 ring-1 ring-[#f2b51c]/50 dark:text-[#f7e2b0]' : 'bg-stone-100 text-stone-400 dark:bg-white/[0.04] dark:text-stone-500'}`} data-on={on || undefined}>
                  <TypeIcon type={q.id} size={12} />
                  {q.name}
                </span>
              );
            })}
          </div>
        </section>

        {nem && (
          <section data-testid="cabinet-nemesis">
            <h2 className="mb-1.5 section-title">Your nemesis</h2>
            <div className="card !p-3.5 text-[14px] text-stone-700 dark:text-stone-200">
              <b>{nemName}</b> knocked you out of the {tierName(nem.tier as CupTier)}
              {nem.grudge > 1 ? ` ${nem.grudge} times` : ''}. Beat them in your next {tierName(nem.tier as CupTier)} to settle it.
              {meta.nemesesBeaten.length > 0 && <span className="mt-1 block text-[13px] text-stone-500">Nemeses beaten so far: {meta.nemesesBeaten.length}</span>}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

const PLACE = { winner: 'Won', final: 'Final', semi: 'Semi-final', quarter: 'Quarter-final' } as const;

/** "Won 2× · fastest 19 moves · best perf. 512", with the tier's stars. */
function CupRow({ t }: { t: CupTier }) {
  const meta = useCupsMeta();
  const mine = meta.history.filter((h) => h.tier === t);
  const wins = mine.filter((h) => h.place === 'winner');
  const fastest = wins.length ? Math.min(...wins.map((h) => h.moves)) : null;
  const perfs = mine.map((h) => h.perf).filter((p): p is number => typeof p === 'number');
  const parts = [wins.length ? `Won ${wins.length}×` : `Played ${mine.length}×`, fastest !== null ? `fastest ${fastest} moves` : '', perfs.length ? `best perf. ${Math.max(...perfs)}` : ''].filter(Boolean);
  return (
    <div className="flex items-center gap-3 px-3.5 py-3" data-tier={t}>
      <CupTrophy tier={t} size={36} lit={wins.length > 0} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{tierName(t)}</span>
        <span className="block truncate text-[12.5px] text-stone-500 dark:text-stone-400">{parts.join(' · ')}</span>
      </span>
      <Stars have={meta.stars[t] ?? [false, false, false]} />
    </div>
  );
}
