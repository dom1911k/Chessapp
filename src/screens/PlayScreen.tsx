// The Play tab: the setup screen (opponent, mode, Play) or the game in progress. The parts live
// in ./play/ (SetupView, GameView, PlayerBar, CoachCard, GameActions, ChatBubble).
import { usePlay } from '../lib/store/play';
import { Spinner } from '../components/ui';
import { GameView } from './play/GameView';
import { SetupView } from './play/SetupView';
import { PairingView } from './play/PairingView';

export { SettingsButton } from './play/SetupView';

export function PlayScreen() {
  const phase = usePlay((s) => s.phase);
  const game = usePlay((s) => s.game);
  const away = usePlay((s) => s.away);
  const pairing = usePlay((s) => s.pairing);
  if (phase === 'loading') return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  // Quick match: "Finding an opponent…" until the game starts.
  if (pairing) return <PairingView />;
  // A cup game plays full screen from the Cups tab (round 10); here, Home's cup card resumes it.
  if (!game || phase === 'setup' || away || game.cup) return <SetupView />;
  return <GameView />;
}
