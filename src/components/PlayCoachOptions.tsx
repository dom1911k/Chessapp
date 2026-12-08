// Play Coach's options in one place (round 11): which colour you play, and how Sam helps. Home's
// Play Coach card opens this sheet, and so does Settings' "Play Coach" row. No setting changed its
// value or its key; they only moved here from Settings' Coaching section.
import { useEffect, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { Dialog, Segmented, Toggle } from './ui';
import { onChange } from '../lib/changes';
import { colourChip, getLastColour } from '../lib/colour';
import { useSettings } from '../lib/settings';
import type { Color } from '../lib/chess/pos';

/** The colour dot: white, black, half and half (Alternate), or the shuffle icon (Random). */
export function ColourDot({ kind, size }: { kind: 'w' | 'b' | 'half' | 'random'; size: number }) {
  if (kind === 'random') return <Shuffle size={size} className="shrink-0" />;
  const bg = kind === 'w' ? '#ffffff' : kind === 'b' ? '#1c1917' : 'linear-gradient(90deg, #ffffff 50%, #1c1917 50%)';
  return <span className="block shrink-0 rounded-full ring-1 ring-stone-400 dark:ring-stone-500" style={{ width: size, height: size, background: bg }} />;
}

/** "You play": White, Black, Alternate or Random, with the next game's colour under Alternate. */
export function YouPlay() {
  const settings = useSettings();
  const [last, setLast] = useState<Color | null>(null);
  useEffect(() => {
    const read = () => void getLastColour().then(setLast);
    read();
    return onChange('colour', read);
  }, []);
  const chip = colourChip(settings.colorPref, last);
  return (
    <div>
      <div className="section-title">You play</div>
      {/* Four choices: on a small phone the dots go so the words fit. */}
      <Segmented
        dense
        value={settings.colorPref}
        onChange={(v) => settings.set({ colorPref: v })}
        options={[
          { value: 'w', label: <><span className="max-[380px]:hidden"><ColourDot kind="w" size={13} /></span> White</> },
          { value: 'b', label: <><span className="max-[380px]:hidden"><ColourDot kind="b" size={13} /></span> Black</> },
          { value: 'alternate', label: <><span className="max-[380px]:hidden"><ColourDot kind="half" size={13} /></span> Alternate</> },
          { value: 'random', label: <><span className="max-[380px]:hidden"><ColourDot kind="random" size={13} /></span> Random</> },
        ]}
      />
      {settings.colorPref === 'alternate' && (
        <p className="mt-1.5 px-1 text-meta text-stone-500" data-testid="colour-hint">
          Like chess.com: you switch colours every game, and Rematch swaps too. <b className="font-semibold text-stone-700 dark:text-stone-300">Next game: {chip.label}.</b>
        </p>
      )}
    </div>
  );
}

/** How Sam helps in Play Coach: how much he talks, and the aids on the board. */
export function CoachHelp() {
  const s = useSettings();
  return (
    <div data-testid="coach-help">
      <div className="section-title">Sam talks</div>
      <Segmented
        value={s.coachLevel === 'full' ? 'full' : 'warnings'}
        onChange={(v) => s.set({ coachLevel: v, coachLevelSince: Date.now() })}
        options={[
          { value: 'full', label: 'All' },
          { value: 'warnings', label: 'Only when it matters' },
        ]}
      />
      <p className="mt-1.5 px-1 text-meta text-stone-500">
        {s.coachLevel === 'full' ? 'Sam comments on your moves, warns you, shows threats and explains his own moves.' : 'Sam only speaks up before a real mistake, and when you ask.'} No clock in Play Coach.
      </p>
      <div className="mt-4 mb-1.5 text-body">How chatty is Coach Sam?</div>
      <Segmented
        value={s.coachStyle}
        onChange={(v) => s.set({ coachStyle: v })}
        options={[
          { value: 'gentle', label: 'Gentle' },
          { value: 'detailed', label: 'Every move' },
          { value: 'off', label: 'Off' },
        ]}
      />
      <p className="mt-1.5 px-1 text-meta text-stone-500">
        {s.coachStyle === 'gentle'
          ? 'Sam only speaks up when a move really costs you, and cheers you on now and then. Full details are in the game report.'
          : s.coachStyle === 'detailed'
            ? 'Sam comments on every move, including small slips and missed chances.'
            : 'Sam stays quiet while you play and you see the move list instead. Tap a move to look back. Hints still work, and the game report has all the feedback.'}
      </p>
      <div className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
        <Toggle checked={s.checkBeforeMove} onChange={(v) => s.set({ checkBeforeMove: v })} label="Ask “are you sure?” before a risky move" />
        <Toggle checked={s.pauseOnMistakes} onChange={(v) => s.set({ pauseOnMistakes: v })} label="Pause and explain mistakes" />
        <Toggle checked={s.botNotes} onChange={(v) => s.set({ botNotes: v })} label="Point out threats from the bot’s moves" />
        <Toggle checked={s.safetyOverlay} onChange={(v) => s.set({ safetyOverlay: v })} label="Safety overlay: hanging pieces and threats" />
        <Toggle checked={s.showEvalBar} onChange={(v) => s.set({ showEvalBar: v })} label="Show evaluation bar" />
      </div>
      <p className="mt-2 px-1 text-meta text-stone-500">Games against the characters and Quick match are real games, with no help.</p>
    </div>
  );
}

/** The Play Coach options sheet, from Home's Play Coach card or Settings. */
export function PlayCoachSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Play Coach options">
      <div className="space-y-4" data-testid="options-sheet" data-mode="coach">
        <YouPlay />
        <CoachHelp />
        <button className="btn-primary w-full" onClick={onClose}>Done</button>
      </div>
    </Dialog>
  );
}
