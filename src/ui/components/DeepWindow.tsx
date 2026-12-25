/**
 * The Deepwater window (theme preview, USER REQUEST 2026-12-25; second design, after the first was dropped as ordinary).
 *
 *   ┌ title bar: compass rose · serif title · the engraved rule · chips · close ┐
 *   │ rail │ main (scrolls)                              │ detail (optional)   │
 *   └ footer: one line of secondary information ────────────────────────────────┘
 *
 * The look is a ship's instrument case: petrol ink, ivory lettering, brass. The frame is a double rule with an
 * engraved bracket in each corner and a brass keystone on the top edge; a faint sea-chart (depth contours) lies under
 * everything. The rail is the game's navigation: the page you are on is a brass-ruled plate with a diamond marker.
 * The trainer's medallion sits in a compass bezel at the rail's foot. `art` stands past the window's right edge.
 * Rendered only while the preview is on (src/ui/theme.ts).
 */
import type { ReactNode } from 'react';
import { useStore } from '@/state/store';
import { useAuth } from '@/state/auth';
import { getTrainer } from '@/data/trainers';
import { ownAvatar } from '@/net/sync';
import { Audio } from '@/audio/AudioManager';
import { Avatar } from './common';
import { Ic, Home, Waves, Globe, Map, BookOpen, Trophy, User, Settings, X } from './icons';
import { CompassRose, Frame, Rule } from './Ornament';

export { CompassRose, Frame, Rule, Head, Dial } from './Ornament';

export type RailKey = 'menu' | 'worlds' | 'levels' | 'collection' | 'leaderboard' | 'profile' | 'settings';

/** `short` is the label on a phone, where the rail is a strip along the bottom. Home leads the list: it is the way
 *  back to the landing page from every window, and never the page you are on (USER REQUEST 2026-12-26). */
const RAIL: { key: RailKey | 'home'; label: string; short: string; icon: typeof Waves }[] = [
  { key: 'home', label: 'Home', short: 'Home', icon: Home },
  { key: 'menu', label: 'Sea World', short: 'Sea', icon: Waves },
  { key: 'worlds', label: 'Worlds', short: 'Worlds', icon: Globe },
  { key: 'levels', label: 'Levels', short: 'Levels', icon: Map },
  { key: 'collection', label: 'Collection', short: 'Dex', icon: BookOpen },
  { key: 'leaderboard', label: 'Hall of Fame', short: 'Fame', icon: Trophy },
  { key: 'profile', label: 'Trainer card', short: 'Card', icon: User },
  { key: 'settings', label: 'Settings', short: 'Settings', icon: Settings },
];

export function DeepWindow({ title, icon, active, chips, footer, detail, art, onClose, closeLabel = 'Close', className = '', children }: {
  title: string;
  /** Kept for the phone layout's bottom strip; the title bar always wears the compass rose. */
  icon?: typeof Waves;
  /** The rail item this page is. A page outside the rail (another trainer's card) passes none. */
  active?: RailKey;
  /** Filter chips, at the right of the title bar. */
  chips?: ReactNode;
  footer?: ReactNode;
  /** A second column at the right of the main one. */
  detail?: ReactNode;
  /** Art that stands past the window's right edge (the trainer's diver). */
  art?: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  void icon;
  const save = useStore((s) => s.save);
  const setScreen = useStore((s) => s.setScreen);
  const openProfile = useStore((s) => s.openProfile);
  const { status, user } = useAuth();
  const trainer = getTrainer(save.trainer?.id);
  const name = status === 'authed' && user ? user.displayName : trainer?.name ?? 'Trainer';
  const go = (key: RailKey | 'home') => {
    Audio.uiClick();
    if (key === active) return;
    if (key === 'profile') openProfile(null); else setScreen(key === 'home' ? 'start' : key);
  };
  return (
    <div className="dw-stage">
      <div className={`dw-window ${detail ? 'has-detail' : ''} ${art ? 'has-art' : ''} ${className}`}>
        <Frame />
        <header className="dw-bar">
          <CompassRose />
          <h1 className="dw-title">{title}</h1>
          <Rule className="long" />
          {chips && <div className="dw-chips" role="tablist">{chips}</div>}
          <button type="button" className="dw-close" aria-label={closeLabel} title={closeLabel} onClick={() => { Audio.uiClick(); onClose(); }}><Ic icon={X} size={14} /></button>
        </header>
        <nav className="dw-rail" aria-label="Sections">
          <ul>
            {RAIL.map((r) => (
              <li key={r.key}>
                <button type="button" className={`dw-nav ${r.key === active ? 'on' : ''}`} aria-current={r.key === active ? 'page' : undefined} onClick={() => go(r.key)}>
                  <span className="dw-nav-ic"><Ic icon={r.icon} size={14} /></span><span className="l">{r.label}</span><span className="s" aria-hidden>{r.short}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="dw-medal" onClick={() => go('profile')} title="Your trainer card">
            <span className="dw-bezel"><Avatar avatar={ownAvatar(save)} frame={save.profile.frame} size={58} /></span>
            <span className="dw-medal-name">{name}</span>
            <span className="dw-medal-sub">{status === 'guest' ? 'Guest · ' : ''}Level {save.progression.unlockedLevel} unlocked</span>
          </button>
        </nav>
        <main className="dw-main">{children}</main>
        {detail && <aside className="dw-detail">{detail}</aside>}
        <footer className="dw-foot">{footer}</footer>
        {art && <div className="dw-art" aria-hidden>{art}</div>}
      </div>
    </div>
  );
}

/** A filter chip for the title bar. */
export function DeepChip({ on, onClick, title, children }: { on: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return <button type="button" role="tab" aria-selected={on} title={title} className={`dw-chip ${on ? 'on' : ''}`} onClick={() => { Audio.uiClick(); onClick(); }}>{children}</button>;
}
