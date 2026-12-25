/**
 * Deepwater's engraved pieces (USER RULING 2026-12-25): the compass rose, the corner brackets and keystone of a frame,
 * the engraved rule, a section head and the brass dial. Pure drawings with no dependency on the rest of the UI, so any
 * component (the window, a panel, the landing card) can wear them.
 */
import type { ReactNode } from 'react';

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

/** The four corner brackets and the keystone of a framed surface (the window, the landing card, the sheet).
 *  `inside`: for a panel that may clip its edges — the brackets sit inside the border and there is no keystone. */
export function Frame({ inside = false }: { inside?: boolean }) {
  return <><Corner at="tl" /><Corner at="tr" /><Corner at="bl" /><Corner at="br" />{!inside && <i className="dw-key" aria-hidden />}</>;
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
