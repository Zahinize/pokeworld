import type { ReactNode } from 'react';
import { seasonActive } from '@/data/season';
import { Ic, Compass, TrophyCup } from './icons';
import { FrameArt } from './AvatarFrame';
import { getTrainer } from '@/data/trainers';
import type { FrameId, ProfileAvatar } from '@/data/frames';
import { useId, useState } from 'react';
import { SPECIES, baseSpeciesId, isShinyToken, tokenLabel } from '@/data/species';
import { PORTRAITS } from '@/data/portraitManifest';
import type { TrainerConfig } from '@/data/types';
import { BALLS } from '@/data/balls';
import type { BallId } from '@/data/types';
import { DEEP } from '../theme';
import { Frame } from './Ornament';

/** Gold, silver, bronze — the leaderboard's top three, on the boards and the landing card alike. */
export const MEDAL_COLORS = ['#ffd166', '#c9d3e0', '#d29a6b'];

/** The podium trophy's metals: light, body, shade and glow — a vertical metal gradient with a bright band near the top. */
const TROPHY_METAL = [
  { hi: '#fff6c9', mid: '#ffd166', lo: '#c98a0c', rim: '#fff1a8', glow: 'rgba(255, 200, 70, .75)' },    // gold
  { hi: '#ffffff', mid: '#cfd9e6', lo: '#7f8ea3', rim: '#f4f8fd', glow: 'rgba(200, 220, 245, .65)' },   // silver
  { hi: '#ffe1c2', mid: '#d99a66', lo: '#8f5326', rim: '#f6c9a0', glow: 'rgba(235, 150, 90, .65)' },    // bronze
];
const TROPHY_CUP = 'M6.2 3.2h11.6c.5 0 .9.4.85.9l-.5 5.1c-.3 3.1-2.3 5.3-5.15 5.9V17h2.1c.5 0 .9.4.9.9v.6H8v-.6c0-.5.4-.9.9-.9H11v-1.9C8.15 14.5 6.15 12.3 5.85 9.2l-.5-5.1c-.05-.5.35-.9.85-.9z';
const TROPHY_HANDLES = 'M5.2 5.5H2.6a.9.9 0 0 0-.9.95c.2 3.1 1.9 5.3 4.6 6.1l-.6-2.2C4.5 9.7 3.8 8.5 3.6 7.1h1.9zM18.8 5.5h2.6a.9.9 0 0 1 .9.95c-.2 3.1-1.9 5.3-4.6 6.1l.6-2.2c1.2-.65 1.9-1.85 2.1-3.25h-1.9z';
const TROPHY_PLINTH = 'M6.6 19.2h10.8c.55 0 1 .45 1 1v.9H5.6v-.9c0-.55.45-1 1-1z';

/**
 * The podium trophy, polished (USER REQUEST 2026-12-24: "make the trophies bigger and shiny so they are
 * highlighted"): the TrophyCup shape in a metal gradient, a glow in its own metal, a band of light that sweeps
 * across the cup every few seconds and a small star that twinkles on its rim. The sweep and the twinkle are CSS
 * (`.shiny-trophy`), offset by rank so a card's three trophies never flash together; reduced motion keeps the metal
 * and the glow and drops the movement.
 */
export function ShinyTrophy({ rank, size = 26 }: { rank: number; size?: number }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const m = TROPHY_METAL[Math.min(2, Math.max(0, rank - 1))];
  return (
    <svg className={`shiny-trophy t${rank}`} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" aria-hidden
      style={{ flexShrink: 0, overflow: 'visible', filter: `drop-shadow(0 0 ${Math.max(2, size * 0.16)}px ${m.glow}) drop-shadow(0 1px 1px rgba(0,0,0,.5))` }}>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={m.hi} /><stop offset=".3" stopColor={m.mid} /><stop offset=".62" stopColor={m.lo} /><stop offset=".8" stopColor={m.mid} /><stop offset="1" stopColor={m.lo} />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".95" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}c`}><path d={TROPHY_CUP} /><path d={TROPHY_HANDLES} /><path d={TROPHY_PLINTH} /></clipPath>
      </defs>
      <path d={TROPHY_HANDLES} fill={`url(#${id}m)`} />
      <path d={TROPHY_CUP} fill={`url(#${id}m)`} stroke={m.rim} strokeWidth=".45" strokeOpacity=".7" />
      <path d={TROPHY_PLINTH} fill={`url(#${id}m)`} />
      {/* the standing highlight down the cup's left side */}
      <path d="M8.1 4.9h1.6l.5 5.2c.1 1.1.5 2 1.1 2.7-1.5-.5-2.5-1.8-2.7-3.6z" fill="#fff" fillOpacity=".55" />
      {/* the sweep of light, kept inside the trophy's outline */}
      <g clipPath={`url(#${id}c)`}><rect className="sheen" x="-9" y="-2" width="7" height="28" fill={`url(#${id}s)`} transform="skewX(-18)" /></g>
      {/* the twinkle on the rim */}
      <path className="glint" d="M18.6 0.6l.75 2.15 2.15.75-2.15.75-.75 2.15-.75-2.15-2.15-.75 2.15-.75z" fill="#fff" />
    </svg>
  );
}

/** A row's place on a board: the podium trophy in its metal plus the number for 1–3, a dim number for the rest
 *  (every row is numbered — boards run to 15 and beyond, USER FEEDBACK 2026-12-13). `trophy` (a size in px) asks for
 *  the big polished trophy the leaderboard page shows; without it the small flat one (the landing card). */
export function RankBadge({ rank, size = 15, trophy }: { rank: number; size?: number; trophy?: number }) {
  const i = rank - 1;
  return (
    <span className={`rank-badge ${i < 3 ? `podium p${rank}` : ''} ${trophy ? 'big' : ''}`} style={{ fontSize: size - 2, minWidth: trophy ? trophy + 14 : undefined }}>
      {i < 3 && (trophy ? <ShinyTrophy rank={rank} size={trophy} /> : <Ic icon={TrophyCup} size={size} color={MEDAL_COLORS[i]} />)}
      <span className="rank-n">{rank}</span>
    </span>
  );
}

/** The trainer's framed avatar: a Pokémon portrait or the trainer picture inside its frame (the art is FrameArt,
 *  AvatarFrame.tsx — drawn over the face, a fifth larger than it, in a level of detail that suits `size`).
 *  No avatar → the frame alone around a compass, so a row keeps its shape. */
export function Avatar({ avatar, frame = 'driftwood', size = 28, className = '', title }: { avatar: ProfileAvatar | null | undefined; frame?: FrameId; size?: number; className?: string; title?: string }) {
  const inner = Math.round(size * 0.78);
  let face: ReactNode;
  if (avatar?.kind === 'pokemon') face = <Portrait token={avatar.token} emotion={avatar.emotion} size={inner} className="av-face" />;
  else if (avatar?.kind === 'trainer') face = <TrainerAvatar trainer={getTrainer(avatar.id)} size={inner} style={{ border: 'none', boxShadow: 'none' }} />;
  else face = <span className="av-face av-empty" style={{ width: inner, height: inner }}><Ic icon={Compass} size={Math.round(inner * 0.55)} /></span>;
  return <span className={`av av-frame ${frame} ${className}`} style={{ width: size, height: size }} title={title} aria-hidden={!title}>{face}<FrameArt id={frame} size={size} /></span>;
}

export function OceanBackdrop() {
  const bubbles = Array.from({ length: 18 }, (_, i) => i);
  return (
    <div className={`ocean-bg ${seasonActive() ? 'festive' : ''}`} aria-hidden>
      <div className="ray" /><div className="ray" /><div className="ray" /><div className="ray" />
      {bubbles.map((i) => (
        <span key={i} className="bubble" style={{ left: `${(i * 53) % 100}%`, width: 6 + (i % 4) * 4, height: 6 + (i % 4) * 4, animationDuration: `${14 + (i % 7) * 3}s`, animationDelay: `${-(i * 1.7) % 20}s` }} />
      ))}
      <div className="floor" />
    </div>
  );
}

/** The official type symbol (pre-cropped from PokeAPI's badge sprites to a true square). */
export function TypeIcon({ type, size = 16 }: { type: string; size?: number }) {
  return <img className="type-icon" src={`/sprites/types/${type}-icon.png`} alt={type} title={type} style={{ width: size, height: size }} />;
}

export function SpriteImg({ id, size = 64, unseen = false, shiny = false, className = '', style }: { id: string; size?: number; unseen?: boolean; shiny?: boolean; className?: string; style?: React.CSSProperties }) {
  const s = SPECIES[id];
  if (!s) return null;
  const src = shiny ? s.sprite.replace('/sprites/pokemon/', '/sprites/pokemon/shiny/') : s.sprite;
  return <img className={`sprite ${unseen ? 'unseen' : ''} ${className}`} src={src} width={size} height={size} alt={unseen ? 'Unknown Pokémon' : shiny ? `Shiny ${s.name}` : s.name} loading="lazy" draggable={false} style={style} />;
}

/** The portrait emotions vendored by scripts/fetchPortraits.mjs. */
export type PortraitEmotion = 'Normal' | 'Happy' | 'Joyous' | 'Determined';
/** A PMD Sprite Collab face (public/portraits, CC BY-NC 4.0) for a species token: the asked emotion if that species has
 *  it, else Normal; the shiny set for a shiny token when it exists, else the plain one; null when there is no portrait. */
export function portraitSrc(token: string, emotion: PortraitEmotion = 'Normal'): string | null {
  const dex = SPECIES[baseSpeciesId(token)]?.dexId;
  const m = dex ? PORTRAITS[dex] : undefined;
  if (!m) return null;
  const pick = (list: string[]) => (list.includes(emotion) ? emotion : list.includes('Normal') ? 'Normal' : list[0]);
  if (isShinyToken(token) && m.s.length) return `/portraits/${dex}/shiny/${pick(m.s)}.png`;
  if (m.n.length) return `/portraits/${dex}/${pick(m.n)}.png`;
  return null;
}
/** A 40×40 portrait drawn pixel-crisp at `size`; falls back to the walking sprite for a species without one. */
export function Portrait({ token, emotion = 'Normal', size = 26, className = '', style }: { token: string; emotion?: PortraitEmotion; size?: number; className?: string; style?: React.CSSProperties }) {
  const src = portraitSrc(token, emotion);
  const shiny = isShinyToken(token);
  if (!src) return <SpriteImg id={baseSpeciesId(token)} shiny={shiny} size={size} className={className} style={style} />;
  const label = tokenLabel(token);
  return <img className={`portrait ${shiny ? 'shiny' : ''} ${className}`} src={src} width={size} height={size} alt={label} title={label} loading="lazy" draggable={false} style={style} />;
}

export function PokeballIcon({ ball, size = 30 }: { ball: BallId; size?: number }) {
  return <span className="pokeball-icon" style={{ ['--top' as any]: BALLS[ball].colors.top, width: size, height: size }} />;
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => <button key={o.value} className={o.value === value ? 'on' : ''} role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Panel({ children, className = '', style }: { children: ReactNode; className?: string; style?: React.CSSProperties }) {
  // Deepwater: a dialog or a feature panel (`strong`, `framed`) is a framed case — the double rule, and the engraved
  // corner brackets unless the panel scrolls (they would scroll away with its content)
  if (DEEP && /(^|\s)(strong|framed|trainer-panel|brief)(\s|$)/.test(className)) {
    const scrolls = style?.overflow === 'auto' || style?.overflowY === 'auto';
    return <div className={`glass ${className} dw-framed`} style={style}>{!scrolls && <Frame inside />}{children}</div>;
  }
  return <div className={`glass ${className}`} style={style}>{children}</div>;
}

export function fmtTime(sec: number) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Trainer avatar: in-game sprite with an icon fallback if the image cannot load. The box and the face crop are sized by the `--av`
 *  custom property: `size` sets it inline; leave it out and the stylesheet's `.trainer-avatar` rules size it, which lets a screen shrink
 *  it per viewport (the trainer picker's cards on phones). */
export function TrainerAvatar({ trainer, size, style }: { trainer?: TrainerConfig; size?: number; style?: React.CSSProperties }) {
  const [failed, setFailed] = useState(false);
  const av = size === undefined ? {} : ({ '--av': `${size}px` } as React.CSSProperties);
  return (
    <div className="trainer-avatar" style={{ ...av, ...style }}>
      {trainer && !failed
        ? <img src={trainer.image} alt={trainer.name} draggable={false} onError={() => setFailed(true)} style={{ height: `calc(var(--av) * ${trainer.face.scale})`, left: `calc(var(--av) * ${trainer.face.x})`, top: `calc(var(--av) * ${trainer.face.y})` }} />
        : <span><Ic icon={Compass} size={Math.round((size ?? 96) * 0.42)} /></span>}
    </div>
  );
}

/** The tagline, letter by letter: each glyph rises in on a stagger, then the line keeps a slow wave of light
 *  running along it (one glow pulse per letter, offset down the line) and a gentle float. White, as ruled. */
export function Tagline({ text, className = '' }: { text: string; className?: string }) {
  return (
    <p className={`tagline ${className}`} aria-label={text}>
      {Array.from(text).map((ch, i) => (
        <span key={i} aria-hidden style={{ animationDelay: `${0.35 + i * 0.045}s, ${1.3 + i * 0.09}s` }}>{ch === ' ' ? ' ' : ch}</span>
      ))}
    </p>
  );
}
