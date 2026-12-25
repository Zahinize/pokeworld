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
import { Ic, Waves, Globe, Map, BookOpen, Trophy, User, Settings, X } from './icons';

export type RailKey = 'menu' | 'worlds' | 'levels' | 'collection' | 'leaderboard' | 'profile' | 'settings';

/** `short` is the label on a phone, where the rail is a strip of seven along the bottom. */
const RAIL: { key: RailKey; label: string; short: string; icon: typeof Waves }[] = [
  { key: 'menu', label: 'Sea World', short: 'Sea', icon: Waves },
  { key: 'worlds', label: 'Worlds', short: 'Worlds', icon: Globe },
  { key: 'levels', label: 'Levels', short: 'Levels', icon: Map },
  { key: 'collection', label: 'Collection', short: 'Dex', icon: BookOpen },
  { key: 'leaderboard', label: 'Hall of Fame', short: 'Fame', icon: Trophy },
  { key: 'profile', label: 'Trainer card', short: 'Card', icon: User },
  { key: 'settings', label: 'Settings', short: 'Settings', icon: Settings },
];

/** The brass gradient every engraved piece is filled with (one <defs> per SVG keeps each piece self-contained). */
function Brass({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f9e7b4" /><stop offset=".45" stopColor="#dcae52" /><stop offset="1" stopColor="#8f6522" />
      </linearGradient>
    </defs>
  );
}

/** A compass rose: a ring, four long points and four short ones. The mark of every title bar. */
export function CompassRose({ size = 22 }: { size?: number }) {
  return (
    <svg className="dw-rose" width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <Brass id="dw-rose-g" />
      <circle cx="24" cy="24" r="21.5" fill="none" stroke="url(#dw-rose-g)" strokeWidth="1.2" opacity=".75" />
      <circle cx="24" cy="24" r="16" fill="none" stroke="url(#dw-rose-g)" strokeWidth=".8" opacity=".4" strokeDasharray="1.2 3" />
      <path d="M24 9 L27.2 20.8 L39 24 L27.2 27.2 L24 39 L20.8 27.2 L9 24 L20.8 20.8 Z" fill="url(#dw-rose-g)" opacity=".5" transform="rotate(45 24 24)" />
      <path d="M24 2 L27.6 20.4 L46 24 L27.6 27.6 L24 46 L20.4 27.6 L2 24 L20.4 20.4 Z" fill="url(#dw-rose-g)" />
      <circle cx="24" cy="24" r="2.4" fill="#0e191c" />
    </svg>
  );
}

/** An engraved corner bracket: two rules turning the corner, a lozenge where they meet. Drawn for the top-left;
 *  the other three corners are the same piece mirrored in CSS. */
function Corner({ at }: { at: 'tl' | 'tr' | 'bl' | 'br' }) {
  return (
    <svg className={`dw-corner ${at}`} width="46" height="46" viewBox="0 0 46 46" aria-hidden>
      <Brass id={`dw-corner-${at}`} />
      <path d="M1 45 V13 Q1 1 13 1 H45" fill="none" stroke={`url(#dw-corner-${at})`} strokeWidth="1.4" />
      <path d="M7 34 V15 Q7 7 15 7 H34" fill="none" stroke={`url(#dw-corner-${at})`} strokeWidth=".9" opacity=".55" />
      <path d="M12.5 8.5 L16.5 12.5 L12.5 16.5 L8.5 12.5 Z" fill={`url(#dw-corner-${at})`} />
      <circle cx="40" cy="7" r="1.1" fill={`url(#dw-corner-${at})`} opacity=".7" /><circle cx="7" cy="40" r="1.1" fill={`url(#dw-corner-${at})`} opacity=".7" />
    </svg>
  );
}

/** The four corner brackets and the keystone of a framed surface (the window, the landing card, the sheet). */
export function Frame() {
  return <><Corner at="tl" /><Corner at="tr" /><Corner at="bl" /><Corner at="br" /><i className="dw-key" aria-hidden /></>;
}

/** The engraved rule: a line, a lozenge between two dots, a line that fades. Fills the room it is given. */
export function Rule({ className = '' }: { className?: string }) {
  return <span className={`dw-rule ${className}`} aria-hidden><i /><b /><i /></span>;
}

/** A section's head: a serif title, the engraved rule, an optional note at its right. */
export function Head({ title, note }: { title: string; note?: ReactNode }) {
  return <div className="dw-head"><h3 className="dw-h">{title}</h3><Rule />{note && <span className="dw-note">{note}</span>}</div>;
}

/** A brass dial: a bezel with tick marks and an arc for `value / max` (a full dotted ring when there is no max). */
export function Dial({ value, max, size = 64 }: { value: number; max?: number; size?: number }) {
  const r = 24, c = 2 * Math.PI * r;
  const f = max ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <svg className="dw-dial" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <Brass id="dw-dial-g" />
      <circle cx="32" cy="32" r="30.5" fill="none" stroke="url(#dw-dial-g)" strokeWidth="1" opacity=".55" />
      <circle cx="32" cy="32" r="27.5" fill="none" stroke="rgba(241,234,219,.22)" strokeWidth="3" strokeDasharray=".8 6.4" />
      <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(241,234,219,.09)" strokeWidth="3.4" />
      {max
        ? <circle cx="32" cy="32" r={r} fill="none" stroke="url(#dw-dial-g)" strokeWidth="3.4" strokeLinecap="round" strokeDasharray={`${Math.max(f * c, f > 0 ? 2 : 0)} ${c}`} transform="rotate(-90 32 32)" />
        : <circle cx="32" cy="32" r={r} fill="none" stroke="url(#dw-dial-g)" strokeWidth="3.4" strokeDasharray="1.6 4.7" opacity=".85" />}
      <path d="M32 13 L34 18 L32 16.6 L30 18 Z" fill="url(#dw-dial-g)" />
    </svg>
  );
}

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
  const go = (key: RailKey) => {
    Audio.uiClick();
    if (key === active) return;
    if (key === 'profile') openProfile(null); else setScreen(key);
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
