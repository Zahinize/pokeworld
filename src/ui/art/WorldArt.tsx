/**
 * The world-picker paintings (USER FEEDBACK 2026-12-13): each world card is a layered scene — hand-drawn SVG scenery in
 * the UI palette plus three iconic Pokémon as PokeAPI's Dream World vector art (public/sprites/dream, `npm run
 * art:worlds`). Layers carry `data-depth` 0–3 (sky → foreground); the card drives `--px` / `--py` from the pointer and
 * CSS shifts each layer by its depth, so the painting is still until hovered.
 */
import type { CSSProperties } from 'react';

export type WorldId = 'sea' | 'forest' | 'volcano';

/** A Pokémon layer: position and width in % of the card; `mirror` flips it to face into the scene. */
function Mon({ id, depth, left, top, width, mirror, tilt, style }: {
  id: string; depth: 1 | 2 | 3; left: number; top: number; width: number; mirror?: boolean; tilt?: number; style?: CSSProperties;
}) {
  const t = [mirror ? 'scaleX(-1)' : '', tilt ? `rotate(${tilt}deg)` : ''].filter(Boolean).join(' ');
  return (
    <img className="wmon" data-depth={depth} src={`/sprites/dream/${id}.svg`} alt="" loading="lazy" decoding="async" draggable={false}
      style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, ['--mt' as string]: t || 'none', ...style } as CSSProperties} />
  );
}

const VB = '0 0 400 300';
const slice = { preserveAspectRatio: 'xMidYMid slice' } as const;

/** Noon over the reef: blue-white sky, clouds, a far island, the wave line, Kyogre breaching with Gyarados and Lapras. */
function Sea() {
  return (
    <>
      <svg className="wl" data-depth={0} viewBox={VB} {...slice}>
        <defs>
          <linearGradient id="w-sea-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c9efff" /><stop offset=".6" stopColor="#6fdcff" /><stop offset="1" stopColor="#35d0ff" /></linearGradient>
          <linearGradient id="w-sea-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#23b4ee" /><stop offset=".45" stopColor="#0b86c4" /><stop offset="1" stopColor="#052b4d" /></linearGradient>
          <radialGradient id="w-sea-sun"><stop offset="0" stopColor="#fff" /><stop offset=".3" stopColor="#fff8dc" stopOpacity=".7" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="400" height="300" fill="url(#w-sea-sky)" />
        <circle cx="332" cy="46" r="78" fill="url(#w-sea-sun)" />
        <g fill="#fff" opacity=".94">
          <ellipse cx="78" cy="64" rx="40" ry="14" /><ellipse cx="60" cy="56" rx="22" ry="14" /><ellipse cx="98" cy="54" rx="26" ry="16" /><ellipse cx="118" cy="66" rx="22" ry="10" />
          <ellipse cx="268" cy="96" rx="34" ry="11" opacity=".8" /><ellipse cx="256" cy="90" rx="18" ry="11" opacity=".8" /><ellipse cx="286" cy="88" rx="20" ry="12" opacity=".8" />
          <ellipse cx="190" cy="40" rx="24" ry="7" opacity=".55" /><ellipse cx="360" cy="120" rx="26" ry="7" opacity=".5" />
        </g>
        <path d="M232 152 q22 -26 62 -18 q24 4 40 18 z" fill="#2c7a86" /><path d="M250 152 q18 -16 44 -10 q10 2 18 10 z" fill="#4caf6a" opacity=".85" />
        <rect y="151" width="400" height="149" fill="url(#w-sea-water)" />
        <rect y="150" width="400" height="2" fill="#f2fcff" opacity=".85" />
        <path d="M0 163 q20 -7 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" fill="none" stroke="#eafbff" strokeWidth="2.2" opacity=".75" />
        <path d="M0 178 q25 -6 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0" fill="none" stroke="#bff0ff" strokeWidth="1.6" opacity=".45" />
      </svg>
      <Mon id="gyarados" depth={2} left={-9} top={7} width={38} />
      <Mon id="kyogre" depth={1} left={16} top={20} width={62} tilt={-6} />
      <svg className="wl" data-depth={2} viewBox={VB} {...slice}>
        <defs><linearGradient id="w-sea-fore" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1aa3e3" stopOpacity=".55" /><stop offset=".35" stopColor="#0b86c4" stopOpacity=".92" /><stop offset="1" stopColor="#052b4d" /></linearGradient></defs>
        <path d="M0 226 q25 -11 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 V300 H0 Z" fill="url(#w-sea-fore)" />
        <path d="M0 226 q25 -11 50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0 t50 0" fill="none" stroke="#f2fcff" strokeWidth="2.4" opacity=".8" />
        <g fill="#fff" opacity=".22"><ellipse cx="90" cy="252" rx="30" ry="2.5" transform="rotate(-8 90 252)" /><ellipse cx="230" cy="268" rx="38" ry="2.5" transform="rotate(-6 230 268)" /><ellipse cx="330" cy="248" rx="26" ry="2" transform="rotate(-10 330 248)" /></g>
      </svg>
      <svg className="wl" data-depth={3} viewBox={VB} {...slice}>
        <g opacity=".92">
          <path d="M-4 300 V284 q10 -22 22 -8 q4 -18 16 -6 q6 -10 14 4 V300 Z" fill="#ff6b6b" />
          <path d="M44 300 V288 q6 -14 14 -4 q3 -12 12 -2 V300 Z" fill="#ff8f70" opacity=".9" />
          <path d="M300 300 V290 q8 -16 18 -4 q4 -14 14 -2 q6 -8 12 6 V300 Z" fill="#b388ff" />
          <path d="M352 300 V286 q10 -20 22 -6 q6 -12 16 2 V300 Z" fill="#ff6b6b" opacity=".85" />
          <path d="M120 300 q-4 -26 6 -44 q4 20 -2 44 Z" fill="#2fbf71" /><path d="M134 300 q2 -22 12 -36 q0 18 -8 36 Z" fill="#35d0a0" opacity=".9" />
          <path d="M262 300 q-6 -22 2 -40 q6 18 2 40 Z" fill="#2fbf71" opacity=".9" />
        </g>
      </svg>
      <Mon id="lapras" depth={3} left={62} top={50} width={37} />
    </>
  );
}

/** Golden hour under the canopy: sunbeams, a river, Celebi glowing mid-air, Sceptile on the bank, Leafeon in the ferns. */
function Forest() {
  return (
    <>
      <svg className="wl" data-depth={0} viewBox={VB} {...slice}>
        <defs>
          <linearGradient id="w-for-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffe9a8" /><stop offset=".5" stopColor="#d6ecb0" /><stop offset="1" stopColor="#8fd3a8" /></linearGradient>
          <linearGradient id="w-for-ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fdc9a" /><stop offset=".5" stopColor="#4caf6a" /><stop offset="1" stopColor="#246f3f" /></linearGradient>
          <linearGradient id="w-for-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff6cf" stopOpacity=".75" /><stop offset="1" stopColor="#fff6cf" stopOpacity="0" /></linearGradient>
          <radialGradient id="w-for-sun"><stop offset="0" stopColor="#fff9d8" /><stop offset="1" stopColor="#fff9d8" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="400" height="300" fill="url(#w-for-sky)" />
        <circle cx="70" cy="30" r="90" fill="url(#w-for-sun)" />
        <g fill="#5fbf7a">
          <ellipse cx="40" cy="150" rx="46" ry="40" opacity=".55" /><ellipse cx="120" cy="140" rx="54" ry="48" opacity=".6" /><ellipse cx="210" cy="152" rx="48" ry="40" opacity=".5" /><ellipse cx="300" cy="138" rx="60" ry="52" opacity=".6" /><ellipse cx="380" cy="150" rx="46" ry="40" opacity=".55" />
        </g>
        <g fill="#3a9a5c"><ellipse cx="80" cy="170" rx="50" ry="26" /><ellipse cx="180" cy="176" rx="56" ry="24" /><ellipse cx="290" cy="170" rx="58" ry="28" /><ellipse cx="380" cy="176" rx="44" ry="24" /></g>
        <rect y="178" width="400" height="122" fill="url(#w-for-ground)" />
        <path d="M400 196 q-70 10 -120 34 q-50 24 -70 42 q-24 22 -70 28 L100 300 L170 300 q50 -8 76 -36 q22 -26 68 -42 q44 -16 86 -20 Z" fill="#35d0ff" opacity=".7" />
        <path d="M400 203 q-66 8 -116 32 q-48 22 -70 42 q-20 18 -56 24" fill="none" stroke="#eafbff" strokeWidth="1.6" opacity=".6" />
        <g style={{ mixBlendMode: 'screen' }}>
          <polygon points="60,0 110,0 230,300 120,300" fill="url(#w-for-beam)" /><polygon points="140,0 170,0 320,300 250,300" fill="url(#w-for-beam)" opacity=".7" /><polygon points="0,40 20,20 120,300 60,300" fill="url(#w-for-beam)" opacity=".5" />
        </g>
      </svg>
      <Mon id="sceptile" depth={2} left={4} top={24} width={33} mirror />
      <svg className="wl" data-depth={2} viewBox={VB} {...slice}>
        <defs><radialGradient id="w-for-glow"><stop offset="0" stopColor="#fffbe0" stopOpacity=".9" /><stop offset=".5" stopColor="#ffe9a8" stopOpacity=".4" /><stop offset="1" stopColor="#ffe9a8" stopOpacity="0" /></radialGradient></defs>
        <circle cx="214" cy="92" r="62" fill="url(#w-for-glow)" style={{ mixBlendMode: 'screen' }} />
        <g fill="#fff8d0" opacity=".9"><circle cx="170" cy="60" r="2" /><circle cx="258" cy="70" r="1.6" /><circle cx="248" cy="130" r="2.2" /><circle cx="186" cy="136" r="1.4" /><circle cx="236" cy="44" r="1.3" /></g>
      </svg>
      <Mon id="celebi" depth={2} left={43} top={12} width={21} />
      <svg className="wl" data-depth={3} viewBox={VB} {...slice}>
        <g fill="#1a5c33">
          <circle cx="-6" cy="-4" r="54" /><circle cx="40" cy="-18" r="46" /><circle cx="82" cy="-30" r="40" /><circle cx="28" cy="30" r="22" opacity=".9" />
          <circle cx="404" cy="-6" r="50" /><circle cx="360" cy="-22" r="44" /><circle cx="322" cy="-34" r="38" /><circle cx="384" cy="34" r="20" opacity=".9" />
        </g>
        <g fill="#2f8f4e"><circle cx="8" cy="4" r="30" opacity=".9" /><circle cx="56" cy="-10" r="26" opacity=".9" /><circle cx="392" cy="4" r="28" opacity=".9" /><circle cx="346" cy="-14" r="24" opacity=".9" /></g>
        <g fill="none" stroke="#67c26b" strokeWidth="3" strokeLinecap="round" opacity=".95">
          <path d="M8 300 q4 -40 36 -58" /><path d="M20 300 q12 -34 46 -44" /><path d="M0 286 q14 -26 40 -30" /><path d="M300 300 q-6 -30 -28 -40" /><path d="M318 300 q2 -26 20 -40" />
        </g>
        <g fill="#2fbf71"><path d="M60 300 q4 -24 14 -34 q2 18 -4 34 Z" /><path d="M250 300 q-2 -20 8 -30 q2 16 -2 30 Z" opacity=".9" /><path d="M380 300 q0 -22 10 -32 q4 18 -2 32 Z" /></g>
      </svg>
      <Mon id="leafeon" depth={3} left={66} top={52} width={30} />
    </>
  );
}

/** Dusk on the island: ember sky, the plume, Groudon rising from the caldera, Charizard overhead, Typhlosion on the basalt. */
function Volcano() {
  return (
    <>
      <svg className="wl" data-depth={0} viewBox={VB} {...slice}>
        <defs>
          <linearGradient id="w-vol-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2a1230" /><stop offset=".42" stopColor="#7a2b4a" /><stop offset=".74" stopColor="#ff8f70" /><stop offset="1" stopColor="#ffd166" /></linearGradient>
          <linearGradient id="w-vol-sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5a2a48" /><stop offset="1" stopColor="#140a1c" /></linearGradient>
          <radialGradient id="w-vol-sun"><stop offset="0" stopColor="#ffe7a0" /><stop offset=".4" stopColor="#ffb866" stopOpacity=".6" /><stop offset="1" stopColor="#ff8f70" stopOpacity="0" /></radialGradient>
        </defs>
        <rect width="400" height="300" fill="url(#w-vol-sky)" />
        <circle cx="322" cy="190" r="64" fill="url(#w-vol-sun)" /><circle cx="322" cy="190" r="22" fill="#ffd166" opacity=".95" />
        <rect y="196" width="400" height="104" fill="url(#w-vol-sea)" />
        <g fill="#ffb866" opacity=".5"><rect x="300" y="200" width="44" height="2" /><rect x="292" y="208" width="60" height="2" opacity=".7" /><rect x="306" y="218" width="36" height="2" opacity=".5" /></g>
        <g fill="#4a3a4a" opacity=".62"><ellipse cx="206" cy="104" rx="36" ry="26" /><ellipse cx="236" cy="72" rx="44" ry="30" /><ellipse cx="276" cy="42" rx="52" ry="32" /><ellipse cx="322" cy="18" rx="60" ry="30" /></g>
        <g fill="#6a4a5a" opacity=".45"><ellipse cx="226" cy="90" rx="22" ry="16" /><ellipse cx="262" cy="56" rx="26" ry="18" /></g>
      </svg>
      <Mon id="groudon" depth={1} left={22} top={8} width={56} />
      <svg className="wl" data-depth={1} viewBox={VB} {...slice}>
        <defs>
          <radialGradient id="w-vol-rim"><stop offset="0" stopColor="#ff8f70" stopOpacity=".7" /><stop offset="1" stopColor="#ff8f70" stopOpacity="0" /></radialGradient>
          <linearGradient id="w-vol-lava" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd166" /><stop offset="1" stopColor="#ff5a5f" /></linearGradient>
        </defs>
        <ellipse cx="200" cy="134" rx="130" ry="44" fill="url(#w-vol-rim)" />
        <polygon points="10,300 148,134 252,134 392,300" fill="#1b0f1a" />
        <polygon points="200,134 252,134 330,300 230,300" fill="#2a1622" />
        <path d="M148 134 q52 10 104 0" fill="none" stroke="#ff8f70" strokeWidth="9" opacity=".35" /><path d="M148 134 q52 10 104 0" fill="none" stroke="#ffd166" strokeWidth="3.5" />
        <g fill="none" strokeLinecap="round">
          <path d="M176 140 q-6 40 -22 70 q-10 20 -14 46" stroke="url(#w-vol-lava)" strokeWidth="9" opacity=".45" /><path d="M176 140 q-6 40 -22 70 q-10 20 -14 46" stroke="url(#w-vol-lava)" strokeWidth="3.5" />
          <path d="M236 140 q10 36 30 66 q14 22 22 50" stroke="url(#w-vol-lava)" strokeWidth="9" opacity=".45" /><path d="M236 140 q10 36 30 66 q14 22 22 50" stroke="url(#w-vol-lava)" strokeWidth="3.5" />
          <path d="M206 142 q2 30 -4 60" stroke="#ffd166" strokeWidth="2" opacity=".8" />
        </g>
      </svg>
      <Mon id="charizard" depth={2} left={67} top={7} width={24} />
      <svg className="wl" data-depth={3} viewBox={VB} {...slice}>
        <g fill="#120a14">
          <polygon points="-4,300 -4,262 30,246 74,258 112,250 150,268 176,300" /><polygon points="240,300 262,270 300,262 346,276 404,258 404,300" />
        </g>
        <g fill="#1e1220"><polygon points="20,300 40,274 82,270 120,284 140,300" /><polygon points="300,300 320,282 360,286 392,300" /></g>
        <g fill="none" stroke="#ff8f70" strokeWidth="1.4" opacity=".55" strokeLinecap="round"><path d="M30 246 l44 12 l38 -8" /><path d="M262 270 l38 -8 l46 14" /></g>
        <g fill="#ffd166"><circle cx="150" cy="200" r="1.6" opacity=".8" /><circle cx="236" cy="176" r="1.3" opacity=".7" /><circle cx="300" cy="236" r="1.8" opacity=".85" /><circle cx="188" cy="214" r="1.1" opacity=".6" /><circle cx="344" cy="150" r="1.4" opacity=".7" /></g>
      </svg>
      <Mon id="typhlosion" depth={3} left={1} top={38} width={26} />
    </>
  );
}

export const WORLD_ART: Record<WorldId, { Painting: () => JSX.Element; glow: string }> = {
  sea: { Painting: Sea, glow: 'rgba(53,208,255,.38)' },
  forest: { Painting: Forest, glow: 'rgba(74,222,128,.36)' },
  volcano: { Painting: Volcano, glow: 'rgba(255,143,112,.42)' },
};

/** The full-bleed painting behind a world card. */
export function WorldPainting({ world }: { world: WorldId }) {
  const { Painting } = WORLD_ART[world];
  return <div className="wpaint" aria-hidden><Painting /></div>;
}
