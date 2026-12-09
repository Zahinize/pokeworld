/**
 * The home screens' tunes — scores for the same procedural engine as the boss music (BossMusic.ts).
 *
 * All ORIGINALS, written in the style of the Pokémon anime's melodic cues (the openings, the on-the-road underscore,
 * the rival themes) — the same rule as the boss themes: the game and anime scores are copyrighted, so nothing here
 * quotes them, and nothing here quotes a carol either (USER RULINGS 2026-12-08: the carol medley was dropped — first
 * the music box felt slow, then the 150 BPM battle-rock version didn't impress — and a soothing set was turned down
 * for something MELODIOUS in the anime's own style).
 *
 * Three candidates for the landing; the user chose Road to the Reef (`DEFAULT_MENU_THEME`). `?music=<id>` on the URL
 * auditions any of them, and /dev/music-preview.html lists them beside the boss themes:
 *   `reef-adventure`     — 128 BPM, G major: the classic opening — flute verse, tightening pre-chorus, singalong chorus
 *                          on pulse + brass over power-chord 8ths and rock drums.
 *   `road-to-the-reef`   — 118 BPM, D major: the cheerful travelling cue — bright flute tune, bouncing bass, pluck
 *                          arpeggio, brass answers, a lifting bridge.
 *   `tide-of-champions`  — 136 BPM, E minor → G major: the heroic rival cue — minor verse on the pulse lead that breaks
 *                          into a brass chorus in the major.
 * `reefMenu` stays as the plain music box (84 BPM) for the rest of the year.
 *
 * Grid: 4 beats per bar (the player assumes 4/4). Melody strings: 'E5:1' = E5 for one beat, 'r:1' = rest, bars split by '|'.
 */
import { type BossTheme, type Chord, type Note, type Track, drums, melody, pattern, progression } from './BossMusic';

/** Chord-tone picker helpers over a progression (one chord per bar). */
const tone = (chords: Chord[], bar: number, i: number, oct = 0) => chords[bar % chords.length].tones[i % chords[bar % chords.length].tones.length] + 12 * oct;
const root = (chords: Chord[], bar: number, oct = 0) => chords[bar % chords.length].root + 12 * oct;

/** Lead vel: the bell rings at 0.8 so the tune sits on top without pushing the compressor. */
const LEAD_VEL = 0.8;

// ------------------------------------------------------------------ the shared bed

/**
 * Everything under the lead: pluck answers, choir + pad chords, sub-bass, sleigh bells and the octave sparkle.
 * `P` is the chord per bar (octave 3, so the choir's close voices sit around G3–D4), `lead` the tune the sparkle follows.
 */
function bed(P: Chord[], bars: number, lead: Note[], o: { fillBars?: number[]; brightHats?: (bar: number) => boolean } = {}): Track[] {
  const fill = new Set(o.fillBars ?? []);
  // pluck: a sparse answer on beats 2 and 4 — the fifth, then the third, under the lead; a little arpeggio where the lead holds
  const pluck: Note[] = pattern(bars, [{ at: 1, dur: 0.5, vel: 0.5 }, { at: 3, dur: 0.5, vel: 0.45 }], (b, i) => (fill.has(b) ? 0 : tone(P, b, i === 0 ? 2 : 1)));
  for (const b of fill) for (let i = 0; i < 4; i++) pluck.push([b * 4 + 1 + i * 0.5, tone(P, b, i % 3, Math.floor(i / 3)), 0.5, 0.5]);
  // choir: root, third, fifth, one chord held almost the whole bar
  const choir: Note[] = [];
  for (let b = 0; b < bars; b++) for (let i = 0; i < 3; i++) choir.push([b * 4, tone(P, b, i), 3.8, 0.8]);
  // pad: root + fifth an octave below the choir
  const pad: Note[] = [...pattern(bars, [{ at: 0, dur: 3.9, vel: 0.8 }], (b) => root(P, b, -1)), ...pattern(bars, [{ at: 0, dur: 3.9, vel: 0.7 }], (b) => tone(P, b, 2, -1))];
  // sub-bass: root on 1, fifth on 3, soft
  const sub: Note[] = pattern(bars, [{ at: 0, dur: 1.5, vel: 0.8 }, { at: 2, dur: 1, vel: 0.6 }], (b, i) => (i === 0 ? root(P, b, -1) : tone(P, b, 2, -1)));
  // sleigh bells: a hat on every 8th, accented like a shaker (the pitch is ignored for drums; 1 just means "hit")
  const shake = [1, 0.55, 0.75, 0.55];
  const bells: Note[] = pattern(bars, Array.from({ length: 8 }, (_, i) => ({ at: i * 0.5, dur: 0.25, vel: shake[i % 4] })), () => 1);
  // sparkle: the lead's first note of each bar, an octave up, on the downbeat
  const sparkle: Note[] = [];
  for (let b = 0; b < bars; b++) {
    const first = lead.find((n) => n[0] >= b * 4 && n[0] < b * 4 + 4);
    if (first && first[0] === b * 4) sparkle.push([b * 4, first[1] + 12, 1.5, 0.55]);
  }
  const tracks: Track[] = [
    { inst: 'pluck', gain: 0.1, notes: pluck, pan: 0.25 },
    { inst: 'choir', gain: 0.08, notes: choir },
    { inst: 'pad', gain: 0.06, notes: pad, pan: -0.1 },
    { inst: 'subbass', gain: 0.12, notes: sub },
    { inst: 'hat', gain: 0.05, notes: bells, pan: 0.3 },
    { inst: 'bell', gain: 0.08, notes: sparkle, pan: -0.3 },
  ];
  if (o.brightHats) tracks.push({ inst: 'hat', gain: 0.08, notes: drums(bars, [0, 2], 0.9, o.brightHats), pan: 0.3 });
  return tracks;
}

// ------------------------------------------------------------------ 1. Reef Adventure (G major, 128 BPM)

const every = (...bars: number[]) => (b: number) => bars.includes(b);
const fillBar = (b: number) => b % 8 === 7;
/** Straight 8ths through the bar. */
const EIGHTHS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];

/**
 * The classic anime OPENING: a verse on a flute-like lead over a bouncing bass, a pre-chorus that tightens, and a big
 * singalong chorus where the pulse lead and brass carry the hook in unison over power-chord 8ths and rock drums,
 * with a chime an octave above. Four 8-bar blocks; the hook is written to be hummed.
 */
function reefAdventure(): BossTheme {
  const bars = 32;
  const names = [
    'G', 'D', 'Em', 'C', 'G', 'D', 'C', 'D',      // verse
    'Em', 'C', 'G', 'D', 'Em', 'C', 'D', 'D',     // pre-chorus
    'G', 'D', 'Em', 'C', 'G', 'D', 'C', 'D',      // chorus
    'G', 'D', 'Em', 'C', 'Em', 'C', 'D', 'G',     // chorus, home
  ];
  const P = progression(names, 3);
  const PW = progression(names.map((n) => n.replace('m', '') + '5'), 2);
  const verse = melody(
    'D5:0.5 G5:0.5 B5:1 A5:1 G5:1 | A5:1.5 F#5:0.5 D5:2 | E5:0.5 G5:0.5 B5:1 A5:0.5 G5:0.5 E5:1 | G5:1.5 E5:0.5 C5:2 |' +
    'D5:0.5 G5:0.5 B5:1 D6:1 B5:1 | A5:1 F#5:1 D5:1 E5:1 | E5:0.5 G5:0.5 C6:1 B5:1 G5:1 | A5:3 r:1 |' +
    'B5:1 G5:1 E5:1 G5:1 | A5:1.5 G5:0.5 E5:2 | G5:1 B5:1 D6:1.5 B5:0.5 | A5:2 F#5:2 |' +
    'B5:1 G5:1 E5:1 G5:1 | A5:1 B5:1 C6:2 | D6:1 C6:1 B5:1 A5:1 | A5:2 r:0.5 D5:0.5 F#5:0.5 A5:0.5',
    4, 0.8,
  );
  const chorus = melody(
    'B5:1 B5:0.5 A5:0.5 G5:1 D5:1 | A5:1.5 B5:0.5 A5:1 F#5:1 | G5:1 G5:0.5 A5:0.5 B5:1 E5:1 | G5:1.5 A5:0.5 G5:1 E5:1 |' +
    'B5:1 B5:0.5 A5:0.5 G5:1 D6:1 | D6:1 B5:1 A5:2 | C6:1 B5:0.5 A5:0.5 G5:1 E5:1 | A5:3 r:0.5 D5:0.5 |' +
    'G5:0.5 B5:0.5 D6:1 D6:0.5 E6:0.5 D6:1 | A5:0.5 D6:0.5 F#6:1 E6:0.5 D6:0.5 A5:1 | B5:0.5 E6:0.5 G6:1 F#6:0.5 E6:0.5 B5:1 | C6:1 E6:1 G6:1 A6:1 |' +
    'G6:1 E6:1 B5:1 D6:1 | E6:1 C6:1 A5:1 C6:1 | D6:1 B5:0.5 A5:0.5 F#5:1 A5:1 | G5:3 r:1',
    4, 0.9, 16,
  );
  const chime: Note[] = chorus.map((n) => [n[0], n[1] + 12, n[2], n[3] * 0.45] as Note);
  // verse bass bounces (root, root, fifth, root); the chorus runs straight 8ths with the octave on the last
  const bounce: Note[] = pattern(16, [{ at: 0, dur: 0.7 }, { at: 1.5, dur: 0.4, vel: 0.7 }, { at: 2, dur: 0.7 }, { at: 3.5, dur: 0.4, vel: 0.7 }], (b, i) => (i === 2 ? tone(PW, b, 1, -1) : root(PW, b, -1)));
  const run: Note[] = [];
  for (let b = 16; b < bars; b++) EIGHTHS.forEach((at, i) => run.push([b * 4 + at, root(PW, b, -1) + (i === 7 ? 12 : 0), 0.45, i % 2 === 0 ? 0.9 : 0.7]));
  // power chords: offbeat chops in the pre-chorus, 8ths through the chorus
  const power: Note[] = [];
  for (let b = 8; b < 16; b++) for (const at of [1.5, 3.5]) power.push([b * 4 + at, root(PW, b), 0.4, 0.8]);
  for (let b = 16; b < bars; b++) EIGHTHS.forEach((at, i) => power.push([b * 4 + at, root(PW, b), 0.45, i % 2 === 0 ? 0.9 : 0.7]));
  // a pluck arpeggio under the verse (r 5 3' 5), the choir under the pre-chorus and chorus
  const shape = [[0, 0], [2, 0], [1, 1], [2, 0]] as const;
  const arp: Note[] = [];
  for (let b = 0; b < 8; b++) for (let i = 0; i < 8; i++) arp.push([b * 4 + i * 0.5, tone(P, b, shape[i % 4][0], shape[i % 4][1] + 1), 0.5, i % 2 === 0 ? 0.85 : 0.6]);
  const choir: Note[] = [];
  for (let b = 8; b < bars; b++) for (let i = 0; i < 3; i++) choir.push([b * 4, tone(P, b, i), 3.8, 0.7]);
  const pad: Note[] = pattern(bars, [{ at: 0, dur: 3.9, vel: 0.7 }], (b) => root(P, b, -1));
  // brass: the chorus hook in unison, plus a two-note answer at the end of each verse phrase
  const stabs: Note[] = [];
  for (const b of [3, 7, 11, 15]) { stabs.push([b * 4 + 2, root(P, b, 1), 0.5, 0.8]); stabs.push([b * 4 + 3, tone(P, b, 2, 1), 0.5, 0.7]); }
  const tracks: Track[] = [
    { inst: 'tri', gain: 0.2, notes: verse, pan: -0.05 },
    { inst: 'pulse', gain: 0.12, notes: chorus, pan: -0.1 },
    { inst: 'brass', gain: 0.15, notes: [...chorus.map((n) => [n[0], n[1], n[2], n[3] * 0.9] as Note), ...stabs], pan: 0.15 },
    { inst: 'bell', gain: 0.07, notes: chime, pan: -0.3 },
    { inst: 'pluck', gain: 0.13, notes: arp, pan: 0.3 },
    { inst: 'power', gain: 0.14, notes: power, pan: -0.25 },
    { inst: 'bass', gain: 0.24, notes: [...bounce, ...run] },
    { inst: 'choir', gain: 0.06, notes: choir },
    { inst: 'pad', gain: 0.05, notes: pad, pan: -0.1 },
    { inst: 'kick', gain: 0.55, notes: [...drums(16, [0, 2.5], 0.85), ...drums(bars, [0, 1.5, 2, 2.5], 0.9, (b) => b >= 16)] },
    { inst: 'snare', gain: 0.38, notes: [...drums(bars, [1, 3]), ...drums(bars, [3.25, 3.5, 3.75], 0.7, fillBar)] },
    { inst: 'hat', gain: 0.1, notes: pattern(bars, EIGHTHS.map((at, i) => ({ at, dur: 0.2, vel: i % 2 === 0 ? 0.9 : 0.6 })), () => 1), pan: 0.3 },
    { inst: 'crash', gain: 0.22, notes: drums(bars, [0], 0.9, every(0, 8, 16, 24)) },
  ];
  return {
    id: 'reef-adventure', name: 'Reef Adventure',
    tagline: 'The classic anime opening at 128 BPM — a flute verse, a tightening pre-chorus and a singalong chorus on pulse and brass.',
    inspiration: "An original in the style of the series' opening themes: a hummable hook, power-chord 8ths and rock drums.",
    key: 'G major', bpm: 128, bars, tracks,
  };
}

// ------------------------------------------------------------------ 2. Road to the Reef (D major, 118 BPM)

/**
 * The cheerful "on the road" cue — the gang walking to the next town: a bright flute lead with a chime shadow, a
 * bouncing bass, a pluck arpeggio, a light beat with hats on the 8ths and a brass answer at the end of each phrase.
 * Sixteen bars of tune, then an 8-bar bridge that lifts before the loop.
 */
function roadToTheReef(): BossTheme {
  const bars = 24;
  const P = progression([
    'D', 'A', 'Bm', 'G', 'D', 'A', 'G', 'A',
    'D', 'A', 'Bm', 'G', 'Em', 'A7', 'D', 'D',
    'G', 'A', 'F#m', 'Bm', 'Em', 'A7', 'D', 'A',
  ], 3);
  const lead = melody(
    'F#5:0.5 A5:0.5 D6:1 A5:1 F#5:1 | E5:1 F#5:0.5 E5:0.5 C#5:2 | D5:0.5 F#5:0.5 B5:1 A5:0.5 F#5:0.5 D5:1 | B4:1 D5:1 G5:2 |' +
    'F#5:0.5 A5:0.5 D6:1 E6:1 D6:1 | C#6:1 A5:1 E5:2 | G5:1 B5:1 D6:1 B5:1 | A5:3 r:1 |' +
    'A5:1 F#5:1 D5:1 F#5:1 | E5:1.5 C#5:0.5 A4:2 | B4:0.5 D5:0.5 F#5:1 B5:1 A5:1 | G5:1.5 F#5:0.5 D5:2 |' +
    'E5:1 G5:1 B5:1 E6:1 | C#6:1 A5:1 E5:1 G5:1 | F#5:1 A5:1 D6:2 | D6:2 r:1 A5:0.5 B5:0.5 |' +
    'D6:1 B5:1 G5:1 B5:1 | C#6:1 A5:1 E5:2 | F#5:1 A5:1 C#6:1 A5:1 | B5:1.5 A5:0.5 F#5:2 |' +
    'G5:1 B5:1 E6:1 D6:1 | C#6:1 E6:1 A5:2 | F#6:1 D6:1 A5:1 F#5:1 | E5:1 A5:2 r:1',
    4, 0.82,
  );
  const shadow: Note[] = lead.map((n) => [n[0], n[1] + 12, n[2], n[3] * 0.4] as Note);
  const shape = [[0, 0], [2, 0], [1, 1], [2, 0]] as const;
  const arp: Note[] = [];
  for (let b = 0; b < bars; b++) for (let i = 0; i < 8; i++) arp.push([b * 4 + i * 0.5, tone(P, b, shape[i % 4][0], shape[i % 4][1]), 0.5, i % 2 === 0 ? 0.85 : 0.6]);
  const bass: Note[] = pattern(bars, [{ at: 0, dur: 0.7 }, { at: 1.5, dur: 0.4, vel: 0.7 }, { at: 2, dur: 0.7 }, { at: 3.5, dur: 0.4, vel: 0.7 }], (b, i) => (i === 2 ? tone(P, b, 2, -1) : i === 3 ? root(P, b) : root(P, b, -1)));
  // brass answers on the held notes (bars 4, 8, 12, 16, 24) and chords through the bridge
  const brass: Note[] = [];
  for (const b of [3, 7, 11, 15]) { brass.push([b * 4 + 2, tone(P, b, 1, 1), 0.45, 0.8]); brass.push([b * 4 + 2.5, tone(P, b, 2, 1), 0.45, 0.7]); brass.push([b * 4 + 3, root(P, b, 2), 0.9, 0.85]); }
  for (let b = 16; b < 22; b++) for (let i = 0; i < 3; i++) brass.push([b * 4, tone(P, b, i, 1), 1.6, 0.55]);
  const choir: Note[] = [];
  for (let b = 8; b < bars; b++) for (let i = 0; i < 3; i++) choir.push([b * 4, tone(P, b, i), 3.8, 0.65]);
  const pad: Note[] = pattern(bars, [{ at: 0, dur: 3.9, vel: 0.7 }], (b) => root(P, b, -1));
  const tracks: Track[] = [
    { inst: 'tri', gain: 0.22, notes: lead, pan: -0.05 },
    { inst: 'bell', gain: 0.07, notes: shadow, pan: -0.3 },
    { inst: 'pluck', gain: 0.13, notes: arp, pan: 0.3 },
    { inst: 'bass', gain: 0.22, notes: bass },
    { inst: 'brass', gain: 0.12, notes: brass, pan: 0.2 },
    { inst: 'choir', gain: 0.06, notes: choir },
    { inst: 'pad', gain: 0.05, notes: pad, pan: -0.1 },
    { inst: 'kick', gain: 0.45, notes: drums(bars, [0, 2], 0.8) },
    { inst: 'snare', gain: 0.28, notes: [...drums(bars, [1, 3], 0.8), ...drums(bars, [3.5, 3.75], 0.6, fillBar)] },
    { inst: 'hat', gain: 0.09, notes: pattern(bars, EIGHTHS.map((at, i) => ({ at, dur: 0.2, vel: i % 2 === 0 ? 0.9 : 0.6 })), () => 1), pan: 0.3 },
    { inst: 'crash', gain: 0.18, notes: drums(bars, [0], 0.8, every(0, 16)) },
  ];
  return {
    id: 'road-to-the-reef', name: 'Road to the Reef',
    tagline: 'The cheerful travelling cue at 118 BPM — a bright flute tune over a bouncing bass, with brass answering every phrase.',
    inspiration: "An original in the style of the series' on-the-road underscore, the walk to the next gym.",
    key: 'D major', bpm: 118, bars, tracks,
  };
}

// ------------------------------------------------------------------ 3. Tide of Champions (E minor → G major, 136 BPM)

/**
 * The heroic one — the "rival appears" cue that turns into a chorus: a minor verse on the pulse lead over driving
 * power-chord 8ths and a choir, then the relative major breaks open and brass takes the tune with the pulse, a chime
 * above and a crash on the turn. Rock drums with a fill every eight bars.
 */
function tideOfChampions(): BossTheme {
  const bars = 32;
  const names = [
    'Em', 'C', 'G', 'D', 'Em', 'C', 'D', 'B7',    // verse
    'Em', 'C', 'G', 'D', 'Em', 'C', 'D', 'B7',
    'G', 'D', 'Em', 'C', 'G', 'D', 'C', 'D',      // chorus, in the relative major
    'G', 'D', 'Em', 'C', 'Em', 'C', 'D', 'D',
  ];
  const P = progression(names, 3);
  const PW = progression(names.map((n) => n.replace(/m|7/g, '') + '5'), 2);
  const verse = melody(
    'E5:1 G5:0.5 A5:0.5 B5:2 | C6:1 B5:0.5 A5:0.5 G5:2 | B5:1 D6:1 B5:1 G5:1 | A5:1.5 F#5:0.5 D5:2 |' +
    'E5:1 G5:0.5 A5:0.5 B5:1.5 E6:0.5 | E6:1 D6:0.5 C6:0.5 B5:2 | A5:1 B5:1 D6:1 A5:1 | B5:3 r:1 |' +
    'B5:1 E6:1 D6:0.5 B5:0.5 G5:1 | A5:1 C6:1 B5:0.5 A5:0.5 G5:1 | B5:1 D6:1 G6:1 F#6:1 | D6:3 r:1 |' +
    'E6:1 D6:0.5 B5:0.5 G5:1 B5:1 | C6:1 B5:0.5 A5:0.5 G5:1 E5:1 | F#5:1 A5:1 D6:1 F#6:1 | F#6:1 D#6:1 B5:1 D6:0.5 F#6:0.5',
    4, 0.85,
  );
  const chorus = melody(
    'G6:1 D6:0.5 B5:0.5 G5:1 B5:1 | A5:1.5 B5:0.5 D6:2 | E6:1 D6:0.5 B5:0.5 G5:1 E5:1 | G5:1.5 A5:0.5 C6:2 |' +
    'B5:1 D6:0.5 G6:0.5 F#6:1 D6:1 | A5:1 D6:1 F#6:1 A6:1 | G6:1 E6:1 C6:1 E6:1 | D6:3 r:0.5 D5:0.5 |' +
    'G5:0.5 B5:0.5 D6:1 G6:1 F#6:1 | D6:1 A5:1 F#5:2 | E5:0.5 G5:0.5 B5:1 E6:1 D6:1 | C6:1.5 B5:0.5 A5:1 G5:1 |' +
    'B5:1 E6:1 G6:1 E6:1 | C6:1 E6:1 A6:1 G6:1 | F#6:1 D6:1 A5:1 C6:1 | B5:1 A5:1 F#5:1 D5:1',
    4, 0.9, 16,
  );
  const chime: Note[] = chorus.map((n) => [n[0], n[1] + 12, n[2], n[3] * 0.45] as Note);
  const power: Note[] = [];
  for (let b = 0; b < bars; b++) EIGHTHS.forEach((at, i) => power.push([b * 4 + at, root(PW, b), 0.45, i % 2 === 0 ? 0.9 : 0.7]));
  const bass: Note[] = [];
  for (let b = 0; b < bars; b++) EIGHTHS.forEach((at, i) => bass.push([b * 4 + at, root(PW, b, -1) + (i === 7 ? 12 : 0), 0.45, i % 2 === 0 ? 0.9 : 0.7]));
  const choir: Note[] = [];
  for (let b = 0; b < bars; b++) for (let i = 0; i < 3; i++) choir.push([b * 4, tone(P, b, i), 3.8, 0.7]);
  // brass: the chorus tune in unison, and a rising three-note call at the end of each verse half (bars 8 and 16)
  const calls: Note[] = [];
  for (const b of [7, 15]) { calls.push([b * 4 + 1, root(P, b, 1), 0.45, 0.8]); calls.push([b * 4 + 2, tone(P, b, 1, 1), 0.45, 0.85]); calls.push([b * 4 + 3, tone(P, b, 2, 1), 0.9, 0.9]); }
  const tracks: Track[] = [
    { inst: 'pulse', gain: 0.13, notes: [...verse, ...chorus], pan: -0.1 },
    { inst: 'brass', gain: 0.16, notes: [...chorus.map((n) => [n[0], n[1], n[2], n[3] * 0.9] as Note), ...calls], pan: 0.15 },
    { inst: 'bell', gain: 0.07, notes: chime, pan: -0.3 },
    { inst: 'power', gain: 0.16, notes: power, pan: -0.25 },
    { inst: 'bass', gain: 0.26, notes: bass },
    { inst: 'choir', gain: 0.07, notes: choir },
    { inst: 'kick', gain: 0.6, notes: drums(bars, [0, 1.5, 2, 2.5], 0.9) },
    { inst: 'snare', gain: 0.4, notes: [...drums(bars, [1, 3]), ...drums(bars, [3.25, 3.5, 3.75], 0.7, fillBar)] },
    { inst: 'hat', gain: 0.11, notes: pattern(bars, EIGHTHS.map((at, i) => ({ at, dur: 0.2, vel: i % 2 === 0 ? 0.9 : 0.6 })), () => 1), pan: 0.3 },
    { inst: 'crash', gain: 0.24, notes: drums(bars, [0], 0.9, every(0, 8, 16, 24)) },
  ];
  return {
    id: 'tide-of-champions', name: 'Tide of Champions',
    tagline: 'A heroic rival cue at 136 BPM — a minor verse on the pulse lead that breaks into a brass chorus in the major.',
    inspiration: "An original in the style of the series' battle-recap and rival themes: minor to major, power chords and a brass hook.",
    key: 'E minor → G major', bpm: 136, bars, tracks,
  };
}

// ------------------------------------------------------------------ 4. Reef Menu (the plain music box, for the rest of the year)

function reefMenu(): BossTheme {
  const bars = 16;
  const P = progression(['G', 'Em', 'C', 'D', 'G', 'Em', 'C', 'D', 'G', 'Em', 'C', 'G', 'Em', 'D', 'D7', 'G'], 3);
  // G-major pentatonic (G A B D E): nothing to clash with, like wind chimes over the water
  const lead = melody(
    'D5:1 E5:1 G5:2 | E5:1 D5:1 B4:2 | A4:1 B4:1 D5:1.5 E5:0.5 | D5:3 r:1 |' +
    'G5:1 E5:1 D5:2 | B4:1 D5:1 E5:2 | G5:1.5 E5:0.5 D5:1 B4:1 | A4:3 r:1 |' +
    'B4:1 D5:1 E5:1 G5:1 | A5:2 G5:1 E5:1 | D5:1 E5:1 G5:1.5 E5:0.5 | D5:3 r:1 |' +
    'E5:1 D5:1 B4:2 | A4:1 B4:1 D5:2 | E5:1.5 D5:0.5 B4:1 A4:1 | G4:3 r:1',
    4, LEAD_VEL,
  );
  const tracks: Track[] = [
    { inst: 'bell', gain: 0.22, notes: lead },
    ...bed(P, bars, lead, { fillBars: [7, 15] }),
  ];
  return {
    id: 'reef-menu', name: 'Reef Menu',
    tagline: 'Calm pentatonic bells over a warm chord bed at 84 BPM — the reef at rest.',
    inspiration: 'An original; a sine bell over a choir, a pad and a shaker — nothing that would wake the reef.',
    key: 'G major', bpm: 84, bars, tracks,
  };
}

// ------------------------------------------------------------------ exports

/** Lazy builders by id: a theme is only assembled when something asks for it. */
export const MENU_THEMES: Record<string, () => BossTheme> = { 'reef-adventure': reefAdventure, 'road-to-the-reef': roadToTheReef, 'tide-of-champions': tideOfChampions, 'reef-menu': reefMenu };

/** What the landing plays unless the URL says otherwise. */
export const DEFAULT_MENU_THEME = 'road-to-the-reef'; // USER'S PICK 2026-12-08 of the three candidates

/** The theme id to play: `?music=<id>` on the URL auditions a candidate; anything else is the default. */
export function menuThemeId(): string {
  if (typeof window === 'undefined') return DEFAULT_MENU_THEME;
  const q = new URLSearchParams(window.location.search).get('music');
  return q && q in MENU_THEMES ? q : DEFAULT_MENU_THEME;
}

const built = new Map<string, BossTheme>();

/** The theme with this id (built once and cached); an unknown id falls back to the default. */
export function menuTheme(id = menuThemeId()): BossTheme {
  const key = id in MENU_THEMES ? id : DEFAULT_MENU_THEME;
  let t = built.get(key);
  if (!t) { t = MENU_THEMES[key](); built.set(key, t); }
  return t;
}

export { reefAdventure, roadToTheReef, tideOfChampions, reefMenu };
