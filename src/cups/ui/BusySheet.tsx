// One game at a time (round 10): with a Play-tab game in progress, a cup match waits.
import { Dialog } from '../../components/ui';
import { opponentById } from '../../lib/people';
import { useNav } from '../../lib/nav';
import { usePlay } from '../../lib/store/play';

export function BusySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const g = usePlay((s) => s.game);
  const who = opponentById(g?.opponentId)?.name ?? g?.stranger?.name ?? (g?.coach ? 'Coach Sam' : 'your opponent');
  return (
    <Dialog open={open} onClose={onClose} title={`Finish your game against ${who} first`}>
      <div data-testid="cup-busy">
        <p className="text-[15px] text-stone-600 dark:text-stone-300">The cup waits: one game at a time.</p>
        <div className="mt-4 flex gap-2">
          <button className="btn-secondary flex-1" onClick={onClose}>
            Not now
          </button>
          <button
            className="btn-primary flex-1"
            onClick={() => {
              onClose();
              usePlay.getState().setAway(false);
              useNav.getState().setTab('play');
            }}
            data-testid="cup-busy-resume"
          >
            Resume
          </button>
        </div>
      </div>
    </Dialog>
  );
}
