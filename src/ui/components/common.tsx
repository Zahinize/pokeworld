import type { ReactNode } from 'react';
import { seasonActive } from '@/data/season';
import { Ic, Compass } from './icons';
import { useState } from 'react';
import { SPECIES } from '@/data/species';
import type { TrainerConfig } from '@/data/types';
import { BALLS } from '@/data/balls';
import type { BallId } from '@/data/types';

/** Gold, silver, bronze — the leaderboard's top three, on the boards and the landing card alike. */
export const MEDAL_COLORS = ['#ffd166', '#c9d3e0', '#d29a6b'];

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
