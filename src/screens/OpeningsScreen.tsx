import { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, Play } from 'lucide-react';
import { Collapse, Header } from '../components/ui';
import { formatLine, START_FEN } from '../lib/chess/game';
import { ECO } from '../lib/openings';
import { useNav } from '../lib/nav';

const PRINCIPLES = [
  ['Control the center', 'Pawns and pieces on e4, d4, e5 and d5 give you space and options.'],
  ['Develop your pieces', 'Bring out knights and bishops before moving the same piece twice.'],
  ['Castle early', 'Get your king to safety and connect your rooks.'],
  ["Don't bring the queen out too early", 'She can be chased around while your opponent develops.'],
  ['Connect your rooks', 'Once the pieces between them are out, rooks protect each other.'],
  ['Every move, check for threats', 'Ask what your opponent\'s last move wants to do.'],
];

// The golden rules stay open for the rest of the session once opened.
let rulesOpen = false;

export function OpeningsScreen() {
  const push = useNav((s) => s.push);
  const [q, setQ] = useState('');
  const [open, setOpenState] = useState(rulesOpen);
  const setOpen = (o: boolean) => {
    rulesOpen = o;
    setOpenState(o);
  };
  const groups = useMemo(() => {
    const list = ECO.filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));
    const by = new Map<string, typeof list>();
    for (const o of list) {
      const first = o.moves.split(' ')[0];
      const key = first === 'e4' ? '1. e4' : first === 'd4' ? '1. d4' : 'Other first moves';
      by.set(key, [...(by.get(key) ?? []), o]);
    }
    return [...by.entries()];
  }, [q]);
  return (
    <div className="flex h-full flex-col">
      <Header title="Openings" back />
      <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto p-4">
        {/* The openings come first (round 9): the rules fold into one row that opens in place. */}
        <div className="card !p-0" data-testid="golden-rules" data-open={open || undefined}>
          <button className="flex w-full items-center gap-3 px-3.5 py-3 text-left press" onClick={() => setOpen(!open)} aria-expanded={open}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-brand-100 text-brand-700 dark:bg-brand-700/25 dark:text-brand-500">
              <BookOpen size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold">The {PRINCIPLES.length} golden rules</span>
              <span className="block text-small text-stone-500 dark:text-stone-400">Centre, develop, castle early — tap to read</span>
            </span>
            <ChevronDown size={18} className={`shrink-0 text-stone-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </button>
          <Collapse open={open}>
            <ol className="space-y-1.5 px-3.5 pb-3.5 text-item">
              {PRINCIPLES.map(([t, d], i) => (
                <li key={t}>
                  <span className="font-semibold">{i + 1}. {t}.</span> <span className="text-stone-600 dark:text-stone-300">{d}</span>
                </li>
              ))}
            </ol>
          </Collapse>
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search openings…"
          className="w-full rounded-xl bg-white px-4 py-2.5 ring-1 ring-stone-200 outline-none focus:ring-brand-500 dark:bg-stone-900 dark:ring-stone-700"
        />
        {groups.map(([g, list]) => (
          <section key={g}>
            <h2 className="section-title-plain">{g}</h2>
            <div className="space-y-2">
              {list.map((o) => (
                <div key={o.name + o.moves} className="card !p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{o.name}</span>
                    <span className="text-meta text-stone-500">{o.eco}</span>
                  </div>
                  <div className="text-body text-brand-700 dark:text-brand-500">{formatLine(START_FEN, o.moves.split(' '))}</div>
                  <div className="mt-1 text-body text-stone-600 dark:text-stone-300">{o.idea}</div>
                  <button className="btn-secondary mt-2 !py-1.5 text-meta" onClick={() => push({ name: 'openingPractice', index: ECO.indexOf(o) })}>
                    <Play size={12} className="fill-current" /> Practise
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
