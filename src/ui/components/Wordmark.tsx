import type { CSSProperties } from 'react';
import { Tagline } from './common';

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
export function Wordmark({ className = '', beta = false, onBeta, sub, tagline, style }: {
  className?: string; beta?: boolean; onBeta?: () => void; sub?: string; tagline?: string; style?: CSSProperties;
}) {
  return (
    <div className={`logo ${className}`} style={style}>
      <span className="logo-word" role="img" aria-label="PokeWorld">
        <span className="logo-text" aria-hidden><Letters /></span>
        <span className="logo-glint" aria-hidden><Letters /></span>
        <span className="pokeball-icon logo-ball" aria-hidden />
      </span>
      {beta && (onBeta
        ? <button className="logo-beta fresh" onClick={onBeta} title="What's new in this build"><b>Beta</b> {__APP_VERSION__}</button>
        : <span className="logo-beta">Beta {__APP_VERSION__}</span>)}
      {sub && <small>{sub}</small>}
      {tagline && <Tagline className="logo-tagline" text={tagline} />}
    </div>
  );
}
