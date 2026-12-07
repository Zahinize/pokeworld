import type { CSSProperties } from 'react';
import { Tagline } from './common';
import { seasonActive } from '@/data/season';

const LETTERS = Array.from('PokeWorld');
/** One <i> per glyph so each letter can hop on its own; the glint layer repeats the same markup so the two stay aligned. */
function Letters() {
  return <>{LETTERS.map((ch, i) => <i key={i} style={{ ['--i' as string]: i } as CSSProperties}>{ch}</i>)}</>;
}

/**
 * The PokeWorld wordmark, shared by every screen that shows it: the Pokémon logo's yellow-and-blue lettering
 * (USER RULING 2026-11-24) with a hard navy drop, a 2° tilt, an idle hop that runs letter to letter every few
 * seconds, a glint that sweeps across now and then, and a Poké Ball riding the last letter. `beta` adds the
 * release tag; with `onBeta` it becomes the "What's new" button.
 */
export function Wordmark({ className = '', beta = false, onBeta, sub, tagline, style, festive = seasonActive() }: {
  className?: string; beta?: boolean; onBeta?: () => void; sub?: string; tagline?: string; style?: CSSProperties;
  /** Reef Festival dressing: a Santa hat on the P and a gold-and-red glint (src/data/season.ts). */
  festive?: boolean;
}) {
  return (
    <div className={`logo ${className} ${festive ? 'festive' : ''}`} style={style}>
      <span className="logo-word" role="img" aria-label="PokeWorld">
        <span className="logo-text" aria-hidden><Letters /></span>
        <span className="logo-glint" aria-hidden><Letters /></span>
        <span className="pokeball-icon logo-ball" aria-hidden />
        {festive && (
          <span className="logo-hat" aria-hidden>
            <svg viewBox="0 0 64 52" xmlns="http://www.w3.org/2000/svg">
              <path d="M13 41 C 15 24, 19 14, 15 13 C 34 6, 50 18, 56 41 Z" fill="#d9323c" stroke="#8d1c27" strokeWidth="2.5" strokeLinejoin="round" />
              <path d="M22 38 C 24 26, 28 19, 26 17 C 38 16, 48 26, 51 38 Z" fill="#ec5260" opacity=".55" />
              <rect x="7" y="37" width="52" height="12" rx="6" fill="#f6f9ff" stroke="#b9c7dd" strokeWidth="2" />
              <circle cx="14" cy="12" r="7.5" fill="#f6f9ff" stroke="#b9c7dd" strokeWidth="2" />
            </svg>
          </span>
        )}
      </span>
      {beta && (onBeta
        ? <button className="logo-beta fresh" onClick={onBeta} title="What's new in this build"><b>Beta</b> {__APP_VERSION__}</button>
        : <span className="logo-beta">Beta {__APP_VERSION__}</span>)}
      {sub && <small>{sub}</small>}
      {tagline && <Tagline className="logo-tagline" text={tagline} />}
    </div>
  );
}
