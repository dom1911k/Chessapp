// The Cups tab (round 10): short knockout tournaments at a fixed chess.com rating, played as real
// games. The list of cups (with a cup in progress on top), the hub, the pre-match screen, the
// cabinet; a cup game plays full screen here.
import { useEffect, useState } from 'react';
import { ChevronRight, Lock, Trophy } from 'lucide-react';
import { Header, IconButton } from '../../components/ui';
import { CupTrophy } from '../../components/CupTrophy';
import { kvGet, kvSet } from '../../lib/db';
import { usePlay } from '../../lib/store/play';
import { getPlayerRating } from '../../lib/playerRating';
import { GameView } from '../../screens/play/GameView';
import { TIERS, tierInfo, tierOpen, tierTag, tierIndex, type CupTier } from '../ladder';
import { NOTICE_KEY, useCupsMeta } from '../meta';
import { allStars, starCount } from '../mastery';
import { useCup } from '../store';
import { CupCard } from '../ui/CupCard';
import { CupsNotice, Stars, bandText, bestFinish, tierName } from '../ui/bits';
import { Cabinet } from './Cabinet';
import { CupHub } from './CupHub';
import { PreMatch } from './PreMatch';

export function CupsTab() {
  const cups = useCup();
  const game = usePlay((s) => s.game);
  const phase = usePlay((s) => s.phase);
  const away = usePlay((s) => s.away);
  const [notice, setNotice] = useState<string[]>([]);
  useEffect(() => {
    void cups.load().then(async () => {
      const n = await kvGet<string[]>(NOTICE_KEY, []);
      if (n.length) {
        setNotice(n);
        await kvSet(NOTICE_KEY, []);
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cups.loaded) return null;
  // A cup game: the board gets the whole screen (no tab bar), as on the Play tab.
  if (cups.cup && game?.cup?.id === cups.cup.id && !away && phase !== 'setup' && phase !== 'loading')
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-stone-100 dark:bg-stone-950" data-testid="cup-game">
        <GameView />
      </div>
    );
  if (cups.view === 'cabinet') return <Cabinet onBack={() => cups.setView('list')} />;
  if (cups.cup && cups.view === 'prematch') return <PreMatch c={cups.cup} />;
  // The one-time notice (the old cups' migration) shows wherever the tab opens: a migrated cup in
  // progress opens on its hub.
  if (cups.cup && cups.view === 'hub') return <CupHub c={cups.cup} notice={notice} />;
  return <CupList notice={notice} />;
}

function CupList({ notice }: { notice: string[] }) {
  const cups = useCup();
  const meta = useCupsMeta();
  const rating = getPlayerRating();
  const won = TIERS.reduce((n, t) => n + (cups.trophies[t] ?? 0), 0);
  const c = cups.cup;
  return (
    <div className="flex h-full flex-col" data-testid="cups-tab">
      <Header
        title="Cups"
        right={
          <IconButton label="Trophy cabinet" onClick={() => cups.setView('cabinet')}>
            <Trophy size={21} />
          </IconButton>
        }
      />
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4 pt-2">
        <CupsNotice notice={notice} />
        {c && <CupCard c={c} onOpen={() => cups.setView('hub')} />}

        {/* The trophy shelf */}
        <button className="card tile block w-full !p-3.5 text-left" onClick={() => cups.setView('cabinet')} data-testid="cups-shelf">
          <div className="flex items-end justify-between gap-1 border-b-[3px] border-stone-200 pb-1 dark:border-white/10">
            {TIERS.map((t) => {
              const n = cups.trophies[t] ?? 0;
              return (
                <span key={t} className="relative flex flex-1 justify-center">
                  <CupTrophy tier={t} size={38} lit={n > 0} className={n > 0 ? 'drop-shadow-[0_2px_4px_rgba(0,0,0,.25)]' : 'opacity-60'} />
                  {n > 1 && <span className="absolute -top-1 right-0 rounded-full bg-[#f2b51c] px-1 text-caption font-extrabold text-[#3a2a00]">×{n}</span>}
                </span>
              );
            })}
          </div>
          <div className="mt-2 flex items-center text-small text-stone-600 dark:text-stone-300">
            <span className="min-w-0 flex-1">
              {won} {won === 1 ? 'trophy' : 'trophies'} · {starCount(meta.stars)} of {allStars()} stars
            </span>
            <span className="flex items-center font-bold text-brand-700 dark:text-brand-500">
              Trophy cabinet <ChevronRight size={15} />
            </span>
          </div>
        </button>

        <section data-testid="cups-tiers">
          <h2 className="section-title">Tournaments</h2>
          <div className="card divide-y divide-stone-100 !p-0 dark:divide-white/[0.06]">
            {TIERS.map((t) => (
              <TierRow key={t} t={t} rating={rating} />
            ))}
          </div>
        </section>
        <p className="px-1 pb-2 text-center text-meta text-stone-500 dark:text-stone-400">Eight players, three rounds, 10 min. Real games: no help. With Black, a draw sends you through.</p>
      </div>
    </div>
  );
}

function TierRow({ t, rating }: { t: CupTier; rating: number }) {
  const cups = useCup();
  const meta = useCupsMeta();
  const open = tierOpen(t, cups.trophies, rating);
  const tag = tierTag(t, rating);
  const busy = cups.cup && !cups.cup.place ? cups.cup : null;
  const won = (cups.trophies[t] ?? 0) > 0;
  const best = bestFinish(meta.history, t);
  const prev = TIERS[tierIndex(t) - 1];
  const sub = !open ? `Win the ${tierName(prev)} first` : busy && busy.tier !== t ? `Finish your ${tierName(busy.tier)} first` : [bandText(t), best].filter(Boolean).join(' · ');
  return (
    <div className="flex items-center gap-3 px-3.5 py-3" data-tier={t} data-open={open || undefined}>
      {/* Locked: only the trophy dims (round 11); the text stays readable and the lock says why. */}
      <CupTrophy tier={t} size={40} lit={won} className={`shrink-0 ${open ? '' : 'opacity-45 grayscale'}`} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={`truncate font-bold ${open ? '' : 'text-stone-600 dark:text-stone-300'}`}>{tierInfo(t).name}</span>
          {tag === 'level' && <span className="shrink-0 rounded-full bg-brand-50 px-1.5 py-px text-caption font-extrabold text-brand-800 ring-1 ring-brand-500/30 dark:bg-brand-500/15 dark:text-brand-100 dark:ring-0" data-testid="tag-level">Your level</span>}
          {tag === 'challenge' && <span className="shrink-0 rounded-full bg-stone-800 px-1.5 py-px text-caption font-extrabold text-[#f2b51c] dark:bg-stone-700" data-testid="tag-challenge">Challenge</span>}
        </span>
        <span className="mt-0.5 flex items-center gap-1 text-meta text-stone-500 dark:text-stone-400">
          {!open && <Lock size={11} className="shrink-0" />}
          <span className="truncate">{sub}</span>
        </span>
        <Stars have={meta.stars[t] ?? [false, false, false]} size={12} className="mt-1" />
      </span>
      {open && busy?.tier !== t && (
        <button className="btn-primary hit-y-1 !min-h-9 shrink-0 !px-4 !py-1.5 text-body" disabled={!!busy} onClick={() => void cups.enter(t)} data-testid={`enter-${t}`}>
          Enter
        </button>
      )}
      {busy?.tier === t && (
        <button className="btn-secondary hit-y-1 !min-h-9 shrink-0 !px-3 !py-1.5 text-body" onClick={() => cups.setView('hub')}>
          Open
        </button>
      )}
    </div>
  );
}
