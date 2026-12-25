/**
 * One icon system for the whole product (lucide), replacing ad-hoc emojis.
 * `Ic` normalizes size/stroke/alignment so icons sit correctly inside buttons,
 * chips and badges; the Group/Objective maps translate game taxonomy to icons.
 */
import type { LucideIcon } from 'lucide-react';
import {
  Anchor, BookOpen, Bird, Compass, Crown, Fish, Flame, Gem, Globe, Home, Hourglass,
  Lock, Map, Medal, Moon, Pause, Play, Search, Settings, Shield, Sparkles, Star,
  Sun, Sunset, Swords, Target, Timer, Trees, Trophy, Wand2, Waves, Wind, Zap,
  AlertTriangle, LifeBuoy, LogIn, LogOut, User, ArrowLeft, Smartphone, Heart, Maximize, Minimize,
  Crosshair, Skull, Info, Save, UserPlus, X, Mail, ChevronRight, Gamepad2, Volume2, VolumeX, Music, Lightbulb, Check,
} from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import { forwardRef, type CSSProperties } from 'react';

export function Ic({ icon: I, size = 16, color, style }: { icon: LucideIcon; size?: number; color?: string; style?: CSSProperties }) {
  return <I size={size} strokeWidth={2.2} style={{ verticalAlign: '-3px', flexShrink: 0, color, ...style }} aria-hidden />;
}

export {
  Lightbulb, Check,
  Anchor, BookOpen, Bird, Compass, Crown, Fish, Flame, Gem, Globe, Home, Hourglass,
  Lock, Map, Medal, Moon, Pause, Play, Search, Settings, Shield, Sparkles, Star,
  Sun, Sunset, Swords, Target, Timer, Trees, Trophy, Wand2, Waves, Wind, Zap,
  AlertTriangle, LifeBuoy, LogIn, LogOut, User, ArrowLeft, Smartphone, Heart, Maximize, Minimize,
  Crosshair, Skull, Info, Save, UserPlus, X, Mail, ChevronRight, Gamepad2, Volume2, VolumeX, Music,
};

/**
 * The shiny mark: a filled four-point sparkle with two satellites — the classic "shiny" glint, drawn
 * solid so it still reads at 11 px beside a name (lucide's outline Sparkles turned to mush there).
 * Same props as a lucide icon, so it drops into `Ic`.
 */
const star = (cx: number, cy: number, r: number, k = 0.2) => {
  const i = r * k;
  return `M${cx} ${cy - r}Q${cx + i} ${cy - i} ${cx + r} ${cy}Q${cx + i} ${cy + i} ${cx} ${cy + r}Q${cx - i} ${cy + i} ${cx - r} ${cy}Q${cx - i} ${cy - i} ${cx} ${cy - r}Z`;
};
export const Shiny = forwardRef<SVGSVGElement, LucideProps>(function Shiny({ size = 24, color = 'currentColor', style, className, ...rest }, ref) {
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="none" style={style} className={className} {...rest}>
      <path d={star(10, 13.5, 9.5)} />
      <path d={star(19, 5.5, 4.5)} />
      <path d={star(20, 16.5, 2.6)} />
      <path d={star(10, 13.5, 4.2, 0.26)} fill="#fff" fillOpacity={0.45} />
    </svg>
  );
}) as unknown as LucideIcon;

/**
 * The podium trophy: a solid cup with handles, stem and plinth, drawn filled (like `Shiny`) so it keeps its silhouette
 * at 14–16 px where lucide's outline Medal turned to a ring. Tinted by `color` (gold / silver / bronze on the boards)
 * with a soft highlight. Same props as a lucide icon, so it drops into `Ic`.
 */
export const TrophyCup = forwardRef<SVGSVGElement, LucideProps>(function TrophyCup({ size = 24, color = 'currentColor', style, className, ...rest }, ref) {
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill={color} stroke="none" style={style} className={className} {...rest}>
      {/* handles */}
      <path d="M5.2 5.5H2.6a.9.9 0 0 0-.9.95c.2 3.1 1.9 5.3 4.6 6.1l-.6-2.2C4.5 9.7 3.8 8.5 3.6 7.1h1.9z" fillOpacity={0.85} />
      <path d="M18.8 5.5h2.6a.9.9 0 0 1 .9.95c-.2 3.1-1.9 5.3-4.6 6.1l.6-2.2c1.2-.65 1.9-1.85 2.1-3.25h-1.9z" fillOpacity={0.85} />
      {/* cup */}
      <path d="M6.2 3.2h11.6c.5 0 .9.4.85.9l-.5 5.1c-.3 3.1-2.3 5.3-5.15 5.9V17h2.1c.5 0 .9.4.9.9v.6H8v-.6c0-.5.4-.9.9-.9H11v-1.9C8.15 14.5 6.15 12.3 5.85 9.2l-.5-5.1c-.05-.5.35-.9.85-.9z" />
      {/* plinth */}
      <path d="M6.6 19.2h10.8c.55 0 1 .45 1 1v.9H5.6v-.9c0-.55.45-1 1-1z" fillOpacity={0.9} />
      {/* highlight */}
      <path d="M8.1 4.9h1.6l.5 5.2c.1 1.1.5 2 1.1 2.7-1.5-.5-2.5-1.8-2.7-3.6z" fill="#fff" fillOpacity={0.4} />
    </svg>
  );
}) as unknown as LucideIcon;

/** Behavior groups → icons (replaces BEHAVIOR_GROUPS[..].icon emojis in the UI). */
export const GROUP_ICONS: Record<string, LucideIcon> = {
  schooling: Fish,
  passive: Waves,
  curious: Search,
  predator: Zap,
  bottom: Gem,
  defensive: Shield,
  giant: Anchor,
  sky: Bird,
};

/** Mission objective kinds → icons (HUD pill + mission brief rows). */
export const OBJECTIVE_ICONS: Record<string, LucideIcon> = {
  school: Fish,
  passive: Waves,
  curious: Search,
  bottom: Gem,
  defensive: Shield,
  stageCatch: Star,
  boss: Swords,
};
