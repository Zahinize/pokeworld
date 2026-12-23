/**
 * The avatar frames' art (REDESIGNED 2026-12-24 — USER FEEDBACK: the frames "need to be designer, a bit dramatic
 * and gorgeous so the users feel compelled to grind and unlock them"). Each of the eleven frames (src/data/frames.ts)
 * is an original ornament drawn here in SVG, themed on a Pokémon of the game's own roster: motifs and colours only —
 * no sprites, no official artwork.
 *
 * One drawing space for all of them: a 120 × 120 box drawn 30 % larger than the avatar, so the avatar's own edge is
 * at radius 46 around (60, 60), the ring sits at radius 42 (its band 38.5–45.5, just outside the face at 36) and an
 * ornament has from there to the edge of the box — 15 % of the avatar's size beyond its edge — to grow into.
 *
 * Three levels of detail by the size it is drawn at, so a frame reads wherever it appears:
 *   2 (64 px and up — the profile card, the picker): every ornament, and its gentle movement (CSS, `.fa-*`);
 *   1 (36–63 px — menus, the landing card): every ornament, still;
 *   0 (under 36 px — leaderboard rows, the in-game partner tag): the ring in the frame's colours and one signature
 *     accent — no glow, nothing moving — so a board of a hundred rows stays light.
 */
import { useId, type ReactNode } from 'react';
import type { FrameId } from '@/data/frames';

const C = 60, R = 42;
/** A point on a circle around the middle: 0° is the top, angles run clockwise. */
const pt = (deg: number, r: number): [number, number] => { const a = ((deg - 90) * Math.PI) / 180; return [C + Math.cos(a) * r, C + Math.sin(a) * r]; };
const f = (n: number) => n.toFixed(2);
/** An arc of the circle of radius r from a0 to a1 (clockwise, degrees). */
const arc = (r: number, a0: number, a1: number) => { const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r); return `M${f(x0)} ${f(y0)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`; };
/** A local frame standing on the circle: origin at the point, −y pointing outward, +x along the clockwise tangent. */
const at = (deg: number, r: number, scale = 1) => { const [x, y] = pt(deg, r); return `translate(${f(x)} ${f(y)}) rotate(${deg})${scale !== 1 ? ` scale(${scale})` : ''}`; };
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** A four-point sparkle of half-size s around the origin. */
const spark = (s: number) => `M0 ${-s}Q0 0 ${s} 0Q0 0 0 ${s}Q0 0 ${-s} 0Q0 0 0 ${-s}Z`;
/** A leaf standing on the origin, pointing outward (−y): length l, half-width w. */
const leaf = (l: number, w: number) => `M0 0Q${w} ${-l / 2} 0 ${-l}Q${-w} ${-l / 2} 0 0Z`;
/** A water drop around the origin, point up, of size s. */
const drop = (s: number) => `M0 ${-s}C${s * 0.9} ${-s * 0.1} ${s * 0.75} ${s} 0 ${s}C${-s * 0.75} ${s} ${-s * 0.9} ${-s * 0.1} 0 ${-s}Z`;
/** A small cut gem (a rhombus) of half-size s around the origin. */
const gem = (s: number) => `M0 ${-s}L${s * 0.72} 0L0 ${s}L${-s * 0.72} 0Z`;

interface Art { defs: ReactNode; body: ReactNode }
type Draw = (u: (name: string) => string, d: 0 | 1 | 2) => Art;
const stops = (colors: (string | [string, number])[]) => colors.map((c, i) => {
  const [col, op] = typeof c === 'string' ? [c, 1] : c;
  return <stop key={i} offset={colors.length === 1 ? 0 : i / (colors.length - 1)} stopColor={col} stopOpacity={op} />;
});
const vgrad = (id: string, colors: string[]) => <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">{stops(colors)}</linearGradient>;
const dgrad = (id: string, colors: string[]) => <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">{stops(colors)}</linearGradient>;
/** A halo that hugs the ring: clear over the face, brightest at the ring, gone by the edge of the box. */
const halo = (id: string, color: string, strength = 0.6) => (
  <radialGradient id={id} cx="60" cy="60" r="60" gradientUnits="userSpaceOnUse">
    <stop offset="0.58" stopColor={color} stopOpacity="0" /><stop offset="0.75" stopColor={color} stopOpacity={strength} /><stop offset="1" stopColor={color} stopOpacity="0" />
  </radialGradient>
);
/** The ring itself, with a light rim outside and a dark one inside so it reads as a band of metal or shell. */
const ring = (fill: string, d: number, o: { w?: number; rimOut?: string; rimIn?: string } = {}) => {
  const w = o.w ?? (d === 0 ? 8 : 7);
  return (
    <>
      <circle cx={C} cy={C} r={R} fill="none" stroke={fill} strokeWidth={w} />
      {d > 0 && <circle cx={C} cy={C} r={R + w / 2} fill="none" stroke={o.rimOut ?? '#fff'} strokeOpacity=".55" strokeWidth=".8" />}
      {d > 0 && <circle cx={C} cy={C} r={R - w / 2} fill="none" stroke={o.rimIn ?? '#000'} strokeOpacity=".45" strokeWidth=".8" />}
    </>
  );
};
const glow = (id: string) => <circle cx={C} cy={C} r="60" fill={`url(#${id})`} />;

// ---------------------------------------------------------------------------------------------------------------
// The eleven frames
// ---------------------------------------------------------------------------------------------------------------

/** Magikarp Splash — the starter: red-orange scales, the golden crown fin, long barbels, a white tail and a splash. */
const magikarp: Draw = (u, d) => ({
  defs: <>{vgrad(u('g'), ['#ffb85a', '#ff7a2f', '#d63a22'])}{vgrad(u('c'), ['#fff0a0', '#ffcf3f', '#e39a16'])}{halo(u('h'), '#ff9a4a', 0.45)}{vgrad(u('t'), ['#ffffff', '#ffe9d6'])}</>,
  body: <>
    {d > 0 && glow(u('h'))}
    {ring(`url(#${u('g')})`, d, { rimOut: '#ffe0b0' })}
    {d > 0 && range(22).map((i) => <path key={i} d="M-3 1.6A3 3 0 0 1 3 1.6" transform={at(i * (360 / 22) + 8, R)} fill="none" stroke="#ffe2b8" strokeOpacity=".8" strokeWidth=".9" />)}
    {d > 0 && <>
      {/* the barbels: long whiskers sweeping out and curling back */}
      <path d="M98 78C110 79 115 90 107 96C102.5 99 97.5 95.5 100 91" fill="none" stroke={`url(#${u('c')})`} strokeWidth="2.3" strokeLinecap="round" />
      <path d="M22 78C10 79 5 90 13 96C17.5 99 22.5 95.5 20 91" fill="none" stroke={`url(#${u('c')})`} strokeWidth="2.3" strokeLinecap="round" />
      {/* the tail: three white lobes edged in red */}
      <g transform={at(180, R + 2.2)}>
        {[-30, 30, 0].map((a) => <path key={a} d="M0 1.5C4.4 -3 5 -10 0.8 -14.5C-3 -10 -3.6 -3.5 0 1.5Z" transform={`rotate(${a}) scale(${a ? 0.82 : 1})`} fill={`url(#${u('t')})`} stroke="#d8452b" strokeWidth=".7" strokeLinejoin="round" />)}
      </g>
      {/* the splash */}
      {[[40, 55, 3.2], [56, 54, 2.1], [320, 55, 3.2], [304, 54, 2.1], [24, 57, 1.6], [336, 57, 1.6]].map(([a, r, s], i) => (
        <g key={i} transform={at(a, r)}><path className={d === 2 ? 'fa-bob' : undefined} style={{ animationDelay: `${i * -0.45}s` }} d={drop(s)} fill="#9fe6ff" stroke="#fff" strokeOpacity=".85" strokeWidth=".4" /></g>
      ))}
    </>}
    {/* the crown fin */}
    <path d="M-9.5 2.5L-7 -8.5L-3.4 -1.5L0 -12L3.4 -1.5L7 -8.5L9.5 2.5Z" transform={at(0, R + 3, d === 0 ? 0.6 : 1.18)} fill={`url(#${u('c')})`} stroke="#b46a08" strokeWidth=".8" strokeLinejoin="round" />
    {d > 0 && <circle cx="60" cy="13" r="1.5" fill="#fff" fillOpacity=".9" />}
  </>,
});

/** Corsola Reef — pink coral branches with pale tips growing out of the ring, pearls between them. */
const corsola: Draw = (u, d) => {
  const branch = (deg: number, s: number, key: number) => (
    <g key={key} transform={at(deg, R + 2.4, s)}>
      <path d="M0 2.5L0 -7M0 -2.6L-4.4 -8M0 -4.4L4.2 -9.4" fill="none" stroke={`url(#${u('b')})`} strokeWidth="3.4" strokeLinecap="round" />
      <path d="M0 2.5L0 -7M0 -2.6L-4.4 -8M0 -4.4L4.2 -9.4" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth=".9" strokeLinecap="round" />
      <circle cx="0" cy="-7.4" r="1.6" fill="#fff6f9" /><circle cx="-4.6" cy="-8.3" r="1.5" fill="#fff6f9" /><circle cx="4.4" cy="-9.7" r="1.5" fill="#fff6f9" />
    </g>
  );
  return {
    defs: <>{vgrad(u('g'), ['#ffd0e0', '#ff86ad', '#ec4b7c'])}{vgrad(u('b'), ['#ffb1c9', '#ff6f9c'])}{halo(u('h'), '#ff7fa8', 0.5)}
      <radialGradient id={u('p')} cx=".35" cy=".3" r=".8">{stops(['#ffffff', '#ffe3ee', '#f3a9c4'])}</radialGradient></>,
    body: <>
      {d > 0 && glow(u('h'))}
      {ring(`url(#${u('g')})`, d, { rimOut: '#fff0f5', rimIn: '#8a1f48' })}
      {d === 0 ? branch(0, 0.6, 0) : <>
        {[[-50, 1.25], [50, 1.25], [-112, 1.15], [112, 1.15], [-160, 1], [160, 1], [0, 1.6]].map(([a, s], i) => branch(a, s, i))}
        {[-25, 25, -81, 81, -137, 137, 180].map((a, i) => { const [x, y] = pt(a, R + 0.2); return <circle key={i} cx={x} cy={y} r={a === 180 ? 3.6 : 2.9} fill={`url(#${u('p')})`} stroke="#fff" strokeOpacity=".75" strokeWidth=".35" />; })}
        {d === 2 && [[-72, 57, 1.7], [74, 58, 1.3], [140, 58, 1.5], [-132, 57, 1.1]].map(([a, r, s], i) => (
          <g key={i} transform={at(a, r)}><circle className="fa-rise" style={{ animationDelay: `${i * -0.9}s` }} r={s} fill="none" stroke="#fff" strokeOpacity=".9" strokeWidth=".55" /></g>
        ))}
      </>}
    </>,
  };
};

/** Dragalge Kelp — a full wreath of kelp in dusk colours climbing both sides of the ring to a crimson plume. */
const dragalge: Draw = (u, d) => {
  const outer = ['#8fd45f', '#dab242', '#5aa85b', '#c9d65a'];
  const side = (s: 1 | -1, n: number) => range(n).map((i) => {
    const deg = s * (27 + i * (124 / Math.max(1, n - 1)));
    return (
      <g key={`${s}${i}`}>
        {d > 0 && <path d={leaf(9, 3.3)} transform={`${at(deg + 12 * s, R + 2.6)} rotate(${-22 * s})`} fill="#c2507a" stroke="#3a1230" strokeOpacity=".7" strokeWidth=".4" />}
        <path d={leaf(d === 0 ? 9 : 15.5 - i * 0.6, d === 0 ? 3.4 : 5.4)} transform={`${at(deg, R + 1.6)} rotate(${-52 * s})`} fill={outer[i % outer.length]} stroke="#1f2a1a" strokeOpacity=".75" strokeWidth=".5" />
        {d > 0 && <path d={`M0 -1L0 ${-(11.5 - i * 0.6)}`} transform={`${at(deg, R + 1.6)} rotate(${-52 * s})`} stroke="#1f2a1a" strokeOpacity=".4" strokeWidth=".5" strokeLinecap="round" />}
      </g>
    );
  });
  return {
    defs: <>{vgrad(u('g'), ['#9a62b4', '#573378', '#2e2046'])}{halo(u('h'), '#b070dc', 0.5)}{vgrad(u('p'), ['#ff7fa6', '#b83b68'])}</>,
    body: <>
      {d > 0 && glow(u('h'))}
      {ring(`url(#${u('g')})`, d, { rimOut: '#e2c2f5', rimIn: '#150c22' })}
      {d > 0 && <circle cx={C} cy={C} r={R} fill="none" stroke="#d9a8f0" strokeOpacity=".5" strokeWidth=".8" strokeDasharray="2 5" />}
      {d === 0 ? <>{side(1, 2)}{side(-1, 2)}</> : <>
        <g className={d === 2 ? 'fa-sway' : undefined}>{side(1, 6)}</g>
        <g className={d === 2 ? 'fa-sway rev' : undefined}>{side(-1, 6)}</g>
        {/* the plume */}
        <g transform={at(0, R + 2.4)}>
          <path d={leaf(12.5, 3.9)} transform="rotate(-34)" fill="#dab242" stroke="#3a2a10" strokeOpacity=".7" strokeWidth=".45" />
          <path d={leaf(12.5, 3.9)} transform="rotate(34)" fill="#dab242" stroke="#3a2a10" strokeOpacity=".7" strokeWidth=".45" />
          <path d={leaf(17, 4.8)} fill={`url(#${u('p')})`} stroke="#4a1230" strokeOpacity=".8" strokeWidth=".5" />
          <circle cy="0.5" r="2.4" fill="#ffd166" stroke="#fff" strokeOpacity=".8" strokeWidth=".4" />
        </g>
        <path d={gem(4.8)} transform={at(180, R)} fill="#dc86ee" stroke="#fff" strokeOpacity=".85" strokeWidth=".5" />
        <path d="M0 -4.8L3.5 0L0 0Z" transform={at(180, R)} fill="#fff" fillOpacity=".4" />
      </>}
    </>,
  };
};

/** Lumineon Moonlight — a night-blue ring traced in neon, a crescent moon, wide fin flares and stars that twinkle. */
const lumineon: Draw = (u, d) => ({
  defs: <>{dgrad(u('g'), ['#4034b0', '#17124a', '#5234b8'])}{halo(u('h'), '#8a6bff', 0.6)}{vgrad(u('f'), ['#3a2fb0', '#1b1560'])}
    <radialGradient id={u('m')} cx=".5" cy=".5" r=".5">{stops([['#fff6c0', 0.6], ['#fff6c0', 0]])}</radialGradient></>,
  body: <>
    {d > 0 && glow(u('h'))}
    {ring(`url(#${u('g')})`, d, { rimOut: '#ff6fd8', rimIn: '#6fe8ff' })}
    {d === 0 && <circle cx={C} cy={C} r={R + 3.6} fill="none" stroke="#ff6fd8" strokeWidth="1.3" />}
    {d > 0 && <>
      <circle cx={C} cy={C} r={R} fill="none" stroke="#ff6fd8" strokeWidth="1.1" strokeDasharray="16 5 3 5" className={d === 2 ? 'fa-spin slow' : undefined} />
      {/* the fin flares: two wide wings and two small ones, edged in neon */}
      {[126, 234].map((a, i) => (
        <g key={i} transform={`${at(a, R + 2.2)} scale(${i ? -1 : 1} 1)`}>
          <path d="M0 2.5C11 -1 14 -13 5 -18.5C-3.5 -13 -5.5 -4 0 2.5Z" fill={`url(#${u('f')})`} stroke="#ff6fd8" strokeWidth="1.1" strokeLinejoin="round" />
          <path d="M1 -1C6 -4 7.5 -10 4.5 -14.5" fill="none" stroke="#6fe8ff" strokeWidth=".8" strokeLinecap="round" />
        </g>
      ))}
      {[98, 262].map((a, i) => <path key={i} d="M0 2C6.5 -1 8 -9 3 -12.5C-2.5 -8.5 -3.5 -2.5 0 2Z" transform={`${at(a, R + 2.2)} scale(${i ? -1 : 1} 1)`} fill="#2d2596" stroke="#6fe8ff" strokeWidth=".8" strokeLinejoin="round" />)}
      <path d="M0 2C4.5 -2 4.5 -9 0 -13C-4.5 -9 -4.5 -2 0 2Z" transform={at(180, R + 2.4)} fill={`url(#${u('f')})`} stroke="#ff6fd8" strokeWidth=".9" strokeLinejoin="round" />
    </>}
    {/* the moon */}
    <g transform={`${at(d === 0 ? 0 : 36, R + (d === 0 ? 4 : 9.5), d === 0 ? 0.7 : 1.3)} rotate(${d === 0 ? 0 : -36})`}>
      {d > 0 && <circle r="12" fill={`url(#${u('m')})`} className={d === 2 ? 'fa-pulse' : undefined} />}
      <path d="M1.5 -7.2A7.2 7.2 0 1 0 6.6 3A5.6 5.6 0 1 1 1.5 -7.2Z" fill="#fff3b0" stroke="#ffe27a" strokeWidth=".4" />
    </g>
    {d > 0 && [[-52, 55, 4], [-22, 57, 2.4], [70, 57, 2.6], [-84, 57, 2.4], [8, 56, 1.8], [-112, 58, 1.7]].map(([a, r, s], i) => (
      <g key={i} transform={at(a, r)}><path className={d === 2 ? 'fa-twinkle' : undefined} style={{ animationDelay: `${i * -0.7}s` }} d={spark(s)} fill={i % 2 ? '#bff4ff' : '#ffffff'} /></g>
    ))}
  </>,
});

/** Lanturn Deep — an almost black ring lit from within, the two-orb lure blazing above it, lights adrift in the dark. */
const lanturn: Draw = (u, d) => {
  const fin = (deg: number, flip: number, key: number) => (
    <g key={key} transform={`${at(deg, R + 2)} rotate(${-42 * flip})`}>
      <path d={leaf(14.5, 5)} fill={`url(#${u('f')})`} stroke="#35d0ff" strokeWidth=".8" strokeLinejoin="round" />
      <path d="M0 -14.5Q2.6 -11 2.4 -8.2Q0 -9.4 -2.4 -8.2Q-2.6 -11 0 -14.5Z" fill="#ffd84a" />
    </g>
  );
  return {
    defs: <>{vgrad(u('g'), ['#164a9e', '#060f26', '#0e2a66'])}{halo(u('h'), '#35d0ff', 0.6)}{vgrad(u('f'), ['#2a66d8', '#0d2a70'])}
      <radialGradient id={u('o')} cx=".4" cy=".35" r=".7">{stops(['#fffde0', '#ffe04a', '#f0a51a'])}</radialGradient>
      <radialGradient id={u('l')} cx=".5" cy=".5" r=".5">{stops([['#ffe04a', 0.75], ['#ffe04a', 0.18], ['#ffe04a', 0]])}</radialGradient></>,
    body: <>
      {d > 0 && glow(u('h'))}
      {ring(`url(#${u('g')})`, d, { rimOut: '#35d0ff', rimIn: '#35d0ff' })}
      {/* the yellow bands */}
      {[[66, 114], [246, 294]].map(([a0, a1], i) => <path key={i} d={arc(R, a0, a1)} fill="none" stroke="#ffd84a" strokeWidth={d === 0 ? 3 : 2.6} strokeLinecap="round" />)}
      {d > 0 && <>
        <path d={arc(R, 150, 210)} fill="none" stroke="#7fe6ff" strokeWidth="1.6" strokeLinecap="round" strokeDasharray=".5 4.4" />
        {fin(128, 1, 0)}{fin(232, -1, 1)}
      </>}
      {/* the lure */}
      {d === 0 ? <circle cx="60" cy="14" r="4.8" fill={`url(#${u('o')})`} /> : <>
        <circle cx="72.5" cy="6.5" r="17" fill={`url(#${u('l')})`} className={d === 2 ? 'fa-pulse' : undefined} />
        <path d="M59.5 16C57.5 6 63 0.5 70 4" fill="none" stroke="#3a78e6" strokeWidth="2.1" strokeLinecap="round" />
        {range(8).map((i) => { const a = (i * 45 * Math.PI) / 180; return <path key={i} d={`M${f(72.5 + Math.cos(a) * 7.6)} ${f(6.5 + Math.sin(a) * 7.6)}L${f(72.5 + Math.cos(a) * 10.6)} ${f(6.5 + Math.sin(a) * 10.6)}`} stroke="#fff3a0" strokeOpacity=".85" strokeWidth=".9" strokeLinecap="round" />; })}
        <circle cx="72.5" cy="6.5" r="5.6" fill={`url(#${u('o')})`} stroke="#fff" strokeOpacity=".8" strokeWidth=".45" />
        <circle cx="61.4" cy="3.2" r="2.6" fill={`url(#${u('o')})`} stroke="#fff" strokeOpacity=".7" strokeWidth=".35" />
        {range(10).map((i) => { const a = 50 + i * 29 + (i % 2) * 6, [x, y] = pt(a, 54 + (i % 3) * 1.8); return (a > 115 && a < 141) || (a > 219 && a < 245) ? null : <circle key={i} cx={x} cy={y} r={1.1 + (i % 3) * 0.5} fill={i % 2 ? '#7fe6ff' : '#ffe27a'} className={d === 2 ? 'fa-twinkle' : undefined} style={{ animationDelay: `${i * -0.45}s` }} />; })}
      </>}
    </>,
  };
};

/** Milotic Grace — a pearl ring with an iridescent sheen, long ribbons sweeping round it and the great tail fan below. */
const milotic: Draw = (u, d) => {
  const fan = (n: number, s: number) => (
    <g transform={at(180, R + 2, s)}>
      {range(n).map((i) => { const k = i - (n - 1) / 2; return (
        <g key={i} transform={`rotate(${k * 24}) scale(${1 - Math.abs(k) * 0.07})`}>
          <path d="M0 1.5C5 -5 5.4 -14 0 -19.5C-5.4 -14 -5 -5 0 1.5Z" fill={i % 2 ? '#f0537a' : '#3f86e6'} stroke="#1c2a5c" strokeWidth=".65" strokeLinejoin="round" />
          <path d="M0 -3L0 -15" stroke="#fff" strokeOpacity=".45" strokeWidth=".7" strokeLinecap="round" />
        </g>
      ); })}
      <circle cy=".8" r="2.8" fill="#fff7e6" stroke="#caa56e" strokeWidth=".45" />
    </g>
  );
  return {
    defs: <>{vgrad(u('g'), ['#fffdf5', '#f6e2c4', '#e3c193'])}{dgrad(u('i'), ['#ffc9e2', '#cfeeff', '#fff2b8', '#d9c9ff'])}{halo(u('h'), '#ffe9c9', 0.55)}{dgrad(u('r'), ['#ff8fab', '#e83e68'])}</>,
    body: <>
      {d > 0 && glow(u('h'))}
      {d > 0 && <>
        {/* the ribbons, behind the ring, curling at their ends */}
        <path d="M62 14C88 3 116 27 112.5 58C111 71 106 80 100.5 85.5C96.5 89 92.5 86.5 94.5 82.5" fill="none" stroke={`url(#${u('r')})`} strokeWidth="3.4" strokeLinecap="round" />
        <path d="M58 14C32 3 4 27 7.5 58C9 71 14 80 19.5 85.5C23.5 89 27.5 86.5 25.5 82.5" fill="none" stroke={`url(#${u('r')})`} strokeWidth="3.4" strokeLinecap="round" />
        <path d="M64.5 17.5C86 10 108 30 107 56C106.6 64 104.5 71 101 76.5" fill="none" stroke="#5aa2f2" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M55.5 17.5C34 10 12 30 13 56C13.4 64 15.5 71 19 76.5" fill="none" stroke="#5aa2f2" strokeWidth="1.5" strokeLinecap="round" />
      </>}
      {ring(`url(#${u('g')})`, d, { rimOut: '#ffffff', rimIn: '#9c7a4a' })}
      <circle cx={C} cy={C} r={R} fill="none" stroke={`url(#${u('i')})`} strokeOpacity=".65" strokeWidth={d === 0 ? 4 : 3.4} className={d === 2 ? 'fa-spin slow' : undefined} />
      {d === 0 ? fan(3, 0.5) : <>
        {/* the scales */}
        {range(8).map((i) => { const a = 117 + i * 18; return a > 160 && a < 200 ? null : <path key={i} d={gem(2.8)} transform={at(a, R)} fill={i % 2 ? '#3f86e6' : '#f0537a'} stroke="#fff" strokeOpacity=".8" strokeWidth=".35" />; })}
        {/* the pearls of the crown */}
        {[[-17, 1.8], [-9, 2.4], [0, 3.4], [9, 2.4], [17, 1.8]].map(([a, r], i) => { const [x, y] = pt(a, R + 5.6 + (a === 0 ? 1 : 0)); return <circle key={i} cx={x} cy={y} r={r} fill="#ffffff" stroke="#e7c58f" strokeWidth=".45" />; })}
        {fan(5, 1)}
      </>}
    </>,
  };
};

/** Shiny Charm — beaded gold with a crown of sparkles and a light that travels round the ring. */
const charm: Draw = (u, d) => ({
  defs: <>{dgrad(u('g'), ['#fff6c2', '#ffd166', '#c98a0c', '#ffe08a', '#b87a0a'])}{halo(u('h'), '#ffd166', 0.75)}{vgrad(u('s'), ['#ffffff', '#fff1a8'])}</>,
  body: <>
    {d > 0 && glow(u('h'))}
    {ring(`url(#${u('g')})`, d, { rimOut: '#fff8d6', rimIn: '#7a4e05' })}
    {d > 0 && <>
      {range(30).map((i) => { const [x, y] = pt(i * 12 + 6, R + 5.6); return <circle key={i} cx={x} cy={y} r="1.35" fill="#ffe59a" stroke="#a86c07" strokeWidth=".3" />; })}
      <path d={arc(R + 1.2, -64, -16)} fill="none" stroke="#fff" strokeOpacity=".8" strokeWidth="1.6" strokeLinecap="round" />
      {d === 2 && <circle cx={C} cy={C} r={R} fill="none" stroke="#fff" strokeOpacity=".85" strokeWidth="6" strokeDasharray="9 255" strokeLinecap="round" className="fa-spin" />}
      {[90, 270].map((a) => <path key={a} d={gem(3.6)} transform={at(a, R)} fill="#fff4c2" stroke="#b87a0a" strokeWidth=".45" />)}
      <path d={gem(5.4)} transform={at(180, R)} fill="#8ff2ff" stroke="#fff" strokeWidth=".55" />
      <path d="M0 -5.4L3.9 0L0 0Z" transform={at(180, R)} fill="#fff" fillOpacity=".5" />
      {[[130, 55, 5.4], [230, 55, 5.4], [50, 56, 3.6], [310, 56, 3.6], [90, 58, 2.3], [270, 58, 2.3], [26, 58, 1.8], [334, 58, 1.8]].map(([a, r, s], i) => (
        <g key={i} transform={at(a, r)}><path className={d === 2 ? 'fa-twinkle' : undefined} style={{ animationDelay: `${i * -0.5}s` }} d={spark(s)} fill={`url(#${u('s')})`} /></g>
      ))}
    </>}
    <g transform={at(0, R + (d === 0 ? 4.5 : 8.6))}><path className={d === 2 ? 'fa-twinkle soft' : undefined} d={spark(d === 0 ? 5 : 10.5)} fill={`url(#${u('s')})`} stroke="#e0a52e" strokeWidth=".35" /></g>
  </>,
});

/** Kyogre's Tide — sea blue cut with red glyph lines, a wave breaking over the top and the great fins below. */
const kyogre: Draw = (u, d) => {
  const marks: [number, number][] = [[24, 54], [68, 96], [116, 148]];
  const fin = (deg: number, key: number) => (
    <g key={key} transform={at(deg, R + 2, 1.3)}>
      {[-1, 0, 1].map((k) => <g key={k} transform={`rotate(${k * 25})`}><path d="M-2.2 1.5L-2.2 -8.6L2.2 -8.6L2.2 1.5Z" fill="#2460d4" stroke="#0a2466" strokeWidth=".5" /><path d="M-2.2 -8.6H2.2V-11.8H-2.2Z" fill="#f4f8ff" stroke="#0a2466" strokeWidth=".5" /></g>)}
    </g>
  );
  return {
    defs: <>{vgrad(u('g'), ['#4a8ef5', '#1746b0', '#0a2670'])}{halo(u('h'), '#3f9cff', 0.65)}{vgrad(u('w'), ['#d2f1ff', '#55a8f5', '#1f5fd0'])}</>,
    body: <>
      {d > 0 && glow(u('h'))}
      {ring(`url(#${u('g')})`, d, { rimOut: '#a9d6ff', rimIn: '#04123f' })}
      <g className={d === 2 ? 'fa-pulse strong' : undefined}>
        {marks.flatMap(([a0, a1]) => [[a0, a1], [360 - a1, 360 - a0]]).map(([a0, a1], i) => (
          <g key={i}>
            <path d={arc(R, a0, a1)} fill="none" stroke="#ff4d4d" strokeWidth={d === 0 ? 2.4 : 1.9} strokeLinecap="round" />
            {d > 0 && [a0, a1].map((a, k) => { const [x0, y0] = pt(a, R - 2.5), [x1, y1] = pt(a, R + 2.5); return <path key={k} d={`M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`} stroke="#ff4d4d" strokeWidth="1.6" strokeLinecap="round" />; })}
          </g>
        ))}
      </g>
      {[167, 193].map((a, i) => { const [x, y] = pt(a, R); return <ellipse key={i} cx={x} cy={y} rx={d === 0 ? 2.2 : 2.3} ry={d === 0 ? 2.2 : 1.8} fill="#f4f8ff" />; })}
      {d > 0 && <>
        {fin(128, 0)}{fin(232, 1)}
        {/* the wave */}
        <g transform="translate(-15 -1) scale(1.25)">
          <path d="M39 18C43 6 56 -2 68.5 2.5C76 5.5 78 12.5 73 15.5C70 17.3 66.4 15.8 66.6 12.6C66.8 10 63.4 8.4 59.6 10.6C55.2 13.2 54.2 17.4 56.4 20.6Z" fill={`url(#${u('w')})`} stroke="#eaf6ff" strokeWidth=".7" strokeLinejoin="round" />
          <path d="M45 15C49 8.5 57 4.5 64.5 5.5" fill="none" stroke="#fff" strokeOpacity=".9" strokeWidth=".9" strokeLinecap="round" />
          <path d="M49.5 17C52 12 56.5 9 61 8.6" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth=".7" strokeLinecap="round" />
          {[[72.5, 5, 1.7], [77, 9.5, 1.3], [66.5, 1.4, 1.1], [80, 14.5, 1], [76.5, 3, 0.8]].map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} fill="#fff" className={d === 2 ? 'fa-twinkle soft' : undefined} style={{ animationDelay: `${i * -0.5}s` }} />)}
        </g>
      </>}
    </>,
  };
};

/** Wailord's Wake — deep navy above and cream below, grooved like the great belly, a fluke raised over the top. */
const wailord: Draw = (u, d) => ({
  defs: <>{vgrad(u('n'), ['#4573cc', '#1b3878'])}{vgrad(u('c'), ['#fffaf0', '#e9dab6'])}{halo(u('h'), '#7fb4ff', 0.5)}{vgrad(u('f'), ['#5585e0', '#17306c'])}</>,
  body: <>
    {d > 0 && glow(u('h'))}
    {(() => { const w = d === 0 ? 8 : 7; return <>
      <path d={arc(R, -98, 98)} fill="none" stroke={`url(#${u('n')})`} strokeWidth={w} />
      <path d={arc(R, 98, 262)} fill="none" stroke={`url(#${u('c')})`} strokeWidth={w} />
      {d > 0 && <><circle cx={C} cy={C} r={R + w / 2} fill="none" stroke="#fff" strokeOpacity=".55" strokeWidth=".8" /><circle cx={C} cy={C} r={R - w / 2} fill="none" stroke="#000" strokeOpacity=".4" strokeWidth=".8" /></>}
    </>; })()}
    {d > 0 && range(13).map((i) => { const a = 108 + i * 12, [x0, y0] = pt(a, R - 2.8), [x1, y1] = pt(a, R + 2.8); return <path key={i} d={`M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`} stroke="#b7a377" strokeWidth=".85" strokeLinecap="round" />; })}
    {d > 0 && <>
      {/* the wake: foam along the bottom, spray thrown up at the sides */}
      {[[142, 2.2], [153, 3], [164, 2.1], [174, 3.3], [186, 3.3], [196, 2.1], [207, 3], [218, 2.2]].map(([a, r], i) => { const [x, y] = pt(a, R + 6.8 + (i % 2) * 1.8); return <circle key={i} cx={x} cy={y} r={r} fill="#ffffff" fillOpacity=".96" stroke="#bcd8ff" strokeWidth=".4" />; })}
      {[[52, 55, 3], [66, 55, 2], [308, 55, 3], [294, 55, 2], [40, 58, 1.5], [320, 58, 1.5]].map(([a, r, s], i) => (
        <g key={i} transform={at(a, r)}><path className={d === 2 ? 'fa-bob' : undefined} style={{ animationDelay: `${i * -0.5}s` }} d={drop(s)} fill="#bfe6ff" stroke="#fff" strokeOpacity=".85" strokeWidth=".4" /></g>
      ))}
    </>}
    {/* the fluke */}
    <g transform={at(0, R + 2.2, d === 0 ? 0.5 : 1.22)}>
      <path d="M0 3C-2 -3 -9 -9.5 -21 -9.5C-18 -4.5 -14 1.5 -5 3.6C-3 4 -1 3.8 0 3C1 3.8 3 4 5 3.6C14 1.5 18 -4.5 21 -9.5C9 -9.5 2 -3 0 3Z" fill={`url(#${u('f')})`} stroke="#0d2152" strokeWidth=".8" strokeLinejoin="round" />
      {d > 0 && <><path d="M-17.5 -8.3C-11 -7.6 -6 -4 -2.5 0.5" fill="none" stroke="#b9d6ff" strokeOpacity=".85" strokeWidth=".7" strokeLinecap="round" /><path d="M17.5 -8.3C11 -7.6 6 -4 2.5 0.5" fill="none" stroke="#b9d6ff" strokeOpacity=".45" strokeWidth=".7" strokeLinecap="round" /></>}
    </g>
  </>,
});

/** Pokédex Master — the ring of a Poké Ball, red over white, set with a gem for the kinds caught, in a prism rim. */
const dex: Draw = (u, d) => {
  const gems: [number, string, number][] = [[0, '#4aa8ff', 6.2], [45, '#5fd06a', 4.4], [135, '#ff6fb1', 4.4], [180, '#ffd84a', 5.4], [225, '#7a5cff', 4.4], [315, '#ff8a3c', 4.4]];
  const w = d === 0 ? 8 : 7;
  return {
    defs: <>{vgrad(u('r'), ['#ff6b6f', '#d62839'])}{vgrad(u('w'), ['#ffffff', '#d9e2ec'])}{halo(u('h'), '#b388ff', 0.6)}
      <linearGradient id={u('p')} x1="0" y1="0" x2="1" y2="1">{stops(['#ff6b6b', '#ffd166', '#4ade80', '#35d0ff', '#b388ff', '#ff6b6b'])}</linearGradient></>,
    body: <>
      {d > 0 && glow(u('h'))}
      <path d={arc(R, -90, 90)} fill="none" stroke={`url(#${u('r')})`} strokeWidth={w} />
      <path d={arc(R, 90, 270)} fill="none" stroke={`url(#${u('w')})`} strokeWidth={w} />
      {d > 0 && <path d={arc(R + 1.4, -66, -22)} fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="1.3" strokeLinecap="round" />}
      {d > 0 && <circle cx={C} cy={C} r={R - w / 2} fill="none" stroke="#000" strokeOpacity=".45" strokeWidth=".8" />}
      <circle cx={C} cy={C} r={R + w / 2 + 1.3} fill="none" stroke={`url(#${u('p')})`} strokeWidth={d === 0 ? 1.4 : 2.2} className={d === 2 ? 'fa-spin slow' : undefined} />
      {d > 0 && <circle cx={C} cy={C} r={R + w / 2 + 4.4} fill="none" stroke={`url(#${u('p')})`} strokeOpacity=".55" strokeWidth=".8" strokeDasharray="1.5 4" />}
      {/* the band and its two buttons */}
      {[90, 270].map((a) => (
        <g key={a} transform={at(a, R)}>
          <path d={`M-1.9 ${-w / 2 - 0.4}V${w / 2 + 0.4}H1.9V${-w / 2 - 0.4}Z`} fill="#1b1f2a" />
          <circle r={d === 0 ? 3.6 : 5} fill="#1b1f2a" /><circle r={d === 0 ? 1.9 : 2.9} fill="#ffffff" />{d > 0 && <circle r="1.3" fill="#dfe6ee" />}
        </g>
      ))}
      {d > 0 && gems.map(([a, c, s], i) => (
        <g key={i} transform={at(a, R)}>
          <path d={gem(s)} fill={c} stroke="#fff" strokeWidth=".6" strokeLinejoin="round" />
          <path d={`M0 ${-s}L${s * 0.72} 0L0 0Z`} fill="#fff" fillOpacity=".5" />
        </g>
      ))}
      {d > 0 && [[20, 3.6], [340, 3.6], [200, 2.6], [160, 2.6], [68, 2.2], [292, 2.2]].map(([a, s], i) => (
        <g key={i} transform={at(a, R + 10.5)}><path className={d === 2 ? 'fa-twinkle' : undefined} style={{ animationDelay: `${i * -0.7}s` }} d={spark(s)} fill="#fff" /></g>
      ))}
    </>,
  };
};

/** Primordial Sea — a ring of deep night veined with molten gold, a crest of blades, embers rising in its aura. */
const primal: Draw = (u, d) => {
  const marks: [number, number][] = [[14, 46], [58, 80], [96, 148], [160, 176]];
  const blade = (deg: number, s: number, key: number) => (
    <path key={key} d="M-3.4 1.5L0 -14L3.4 1.5Z" transform={at(deg, R + 2.4, s)} fill={`url(#${u('b')})`} stroke={`url(#${u('m')})`} strokeWidth=".9" strokeLinejoin="round" />
  );
  return {
    defs: <>{dgrad(u('g'), ['#2a1a6e', '#0a0720', '#2d1260'])}{vgrad(u('m'), ['#fff4b0', '#ffc23a', '#ff7a1a'])}{vgrad(u('b'), ['#5a3ad0', '#150c3a'])}
      <radialGradient id={u('h')} cx="60" cy="60" r="60" gradientUnits="userSpaceOnUse">
        <stop offset="0.58" stopColor="#ff5a1f" stopOpacity="0" /><stop offset="0.74" stopColor="#ff8a2a" stopOpacity=".85" /><stop offset="0.9" stopColor="#ff2d55" stopOpacity=".32" /><stop offset="1" stopColor="#ff2d55" stopOpacity="0" />
      </radialGradient></>,
    body: <>
      {d > 0 && <circle cx={C} cy={C} r="60" fill={`url(#${u('h')})`} className={d === 2 ? 'fa-pulse strong' : undefined} />}
      {ring(`url(#${u('g')})`, d, { rimOut: '#ffb347', rimIn: '#ff7a1a' })}
      {d === 0 && <circle cx={C} cy={C} r={R + 4.4} fill="none" stroke="#ff8a2a" strokeWidth="1.3" />}
      {d > 0 && <circle cx={C} cy={C} r={R + 6.6} fill="none" stroke={`url(#${u('m')})`} strokeOpacity=".75" strokeWidth=".9" strokeDasharray="10 3 2 3" className={d === 2 ? 'fa-spin slow' : undefined} />}
      {/* the molten lines */}
      <g className={d === 2 ? 'fa-pulse' : undefined}>
        {marks.flatMap(([a0, a1]) => [[a0, a1], [360 - a1, 360 - a0]]).map(([a0, a1], i) => (
          <g key={i}>
            <path d={arc(R, a0, a1)} fill="none" stroke={`url(#${u('m')})`} strokeWidth={d === 0 ? 2.6 : 2} strokeLinecap="round" />
            {d > 0 && [a0, a1].map((a, k) => { const [x0, y0] = pt(a, R - 2.6), [x1, y1] = pt(a, R + (k ? 6.6 : 2.6)); return <path key={k} d={`M${f(x0)} ${f(y0)}L${f(x1)} ${f(y1)}`} stroke={`url(#${u('m')})`} strokeWidth="1.6" strokeLinecap="round" />; })}
          </g>
        ))}
      </g>
      {/* the crest */}
      {d === 0 ? blade(0, 0.55, 0) : <>
        {blade(-27, 0.9, 1)}{blade(27, 0.9, 2)}{blade(0, 1.3, 0)}
        {blade(118, 0.95, 3)}{blade(242, 0.95, 4)}{blade(180, 0.8, 5)}{blade(62, 0.6, 6)}{blade(298, 0.6, 7)}
        <path d={gem(3.4)} transform={at(0, R)} fill="#ffe27a" stroke="#fff" strokeWidth=".45" />
        {d === 2 && [[40, 1.6], [78, 1.2], [-52, 1.5], [-88, 1.1], [150, 1.3], [-150, 1.4], [8, 1.1], [-20, 1]].map(([a, s], i) => (
          <g key={i} transform={at(a, 55)}><circle className="fa-ember" style={{ animationDelay: `${i * -0.5}s` }} r={s} fill={i % 2 ? '#ffd166' : '#ff7a3a'} /></g>
        ))}
      </>}
    </>,
  };
};

const DRAW: Record<FrameId, Draw> = { driftwood: magikarp, coral: corsola, kelp: dragalge, moonlit: lumineon, abyss: lanturn, flawless: milotic, gilded: charm, tide: kyogre, leviathan: wailord, dexmaster: dex, primal };

/** The colour that stands for each frame (progress bars, rarity accents). */
export const FRAME_TINT: Record<FrameId, string> = {
  driftwood: '#ff8a3c', coral: '#ff7fa8', kelp: '#a56bd0', moonlit: '#8a6bff', abyss: '#35d0ff', flawless: '#f6dcb4',
  gilded: '#ffd166', tide: '#3f84f0', leviathan: '#7fb4ff', dexmaster: '#ff6b6f', primal: '#ff8a2a',
};

/** The frame's art, laid over an avatar of `size` px (it is 30 % larger than the avatar: ornaments reach past the edge). */
export function FrameArt({ id, size }: { id: FrameId; size: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const d: 0 | 1 | 2 = size >= 64 ? 2 : size >= 36 ? 1 : 0;
  const art = (DRAW[id] ?? DRAW.driftwood)((name) => `${uid}${name}`, d);
  return (
    <svg className={`frame-art d${d}`} viewBox="0 0 120 120" aria-hidden focusable="false">
      <defs>{art.defs}</defs>
      {art.body}
    </svg>
  );
}
