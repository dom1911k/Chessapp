// A player type's icon (round 10: lucide icons everywhere types appear, replacing the old Cups
// pixel glyphs): "Plays:" lines, cup scouting, chips and the cabinet.
import { Axe, Castle, Cog, Copy, Crown, Dices, Feather, Flame, HandCoins, Hourglass, Moon, Shield, Skull, Sunrise, Zap, type LucideIcon } from 'lucide-react';
import { quirkById } from '../lib/playerTypes';

export const GLYPH_ICON: Record<string, LucideIcon> = {
  bolt: Zap,
  hourglass: Hourglass,
  dice: Dices,
  skull: Skull,
  crown: Crown,
  shield: Shield,
  flame: Flame,
  feather: Feather,
  moon: Moon,
  candle: Sunrise,
  gear: Cog,
  axe: Axe,
  bag: HandCoins,
  cards: Copy,
  tower: Castle,
};

export function TypeIcon({ type, size = 14, className = '' }: { type: string; size?: number; className?: string }) {
  const q = quirkById(type);
  const Icon = (q && GLYPH_ICON[q.glyph]) || Shield;
  return <Icon size={size} strokeWidth={2.2} className={className} aria-hidden />;
}
