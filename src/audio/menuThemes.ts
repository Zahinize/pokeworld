/**
 * The home screens' tunes — scores for the same procedural engine as the boss music (BossMusic.ts), but soft.
 *
 * `reefFestival` is a MEDLEY OF PUBLIC-DOMAIN CAROLS, transcribed from memory: "Deck the Halls" (the Welsh "Nos Galan",
 * 16th century), the "Jingle Bells" chorus (James Lord Pierpont, 1857) and "We Wish You a Merry Christmas" (English,
 * traditional). Quoting real tunes is something the boss themes deliberately never do — Pokémon music is copyrighted,
 * so those are originals written in its style — but these carols have been everyone's for over a century.
 * `reefMenu` is an original: a calm pentatonic tune over the same bed, for the rest of the year.
 *
 * Mood: `reefFestival` is the boss music's energy on a sleigh — 150 BPM anime battle rock under the carols (USER RULING
 * 2026-12-08: the music-box medley felt slow). `reefMenu` stays a music box: 84 BPM, a sine bell over a choir, a pad, a
 * soft sub-bass and a shaker-like hat on every 8th — nothing that would wake the reef.
 *
 * Grid: 4 beats per bar (the player assumes 4/4). Melody strings: 'E5:1' = E5 for one beat, 'r:1' = rest, bars split by '|'.
 */
import { type BossTheme, type Chord, type Note, type Track, drums, melody, pattern, progression } from './BossMusic';

/** Chord-tone picker helpers over a progression (one chord per bar). */
const tone = (chords: Chord[], bar: number, i: number, oct = 0) => chords[bar % chords.length].tones[i % chords[bar % chords.length].tones.length] + 12 * oct;
const root = (chords: Chord[], bar: number, oct = 0) => chords[bar % chords.length].root + 12 * oct;

/** Lead vel: the bell rings at 0.8 so the medley sits on top without pushing the compressor. */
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

// ------------------------------------------------------------------ 1. Reef Festival (anime battle rock meets the carols)

const every = (...bars: number[]) => (b: number) => bars.includes(b);
const fillBar = (b: number) => b % 8 === 7;

/**
 * The festival jingle: the carols sung the way an anime opening would — 150 BPM, galloping power chords, a driving
 * kick, sleigh bells on every 8th. Four 8-bar blocks: the Jingle Bells chorus on brass (twice, the second time
 * resolving home), an ORIGINAL anime-style hook on the pulse lead over I–V–vi–IV with a piano-like arpeggio under it,
 * Deck the Halls on brass, and an original finish that climbs to the loop. The carols are public domain (see the header);
 * the hook and the finish are written in the style of the TV series' battle cues, the way the boss themes are.
 */
function reefFestival(): BossTheme {
  const bars = 32;
  const bpm = 150;
  // power chords (root + fifth voicings, octave 2) bar by bar
  const PW = progression([
    'G5', 'G5', 'G5', 'G5', 'C5', 'G5', 'D5', 'D5',   // Jingle bells, jingle bells, jingle all the way / oh what fun…
    'G5', 'G5', 'G5', 'G5', 'C5', 'G5', 'D5', 'G5',   // …and home
    'G5', 'D5', 'E5', 'C5', 'G5', 'D5', 'C5', 'D5',   // the hook: I V vi IV | I V IV V
    'G5', 'C5', 'D5', 'G5', 'E5', 'C5', 'D5', 'G5',   // Deck the halls, then the finish
  ], 2);
  // full chords (octave 3) for the choir and the arpeggio
  const P = progression([
    'G', 'G', 'G', 'G', 'C', 'G', 'D7', 'D7', 'G', 'G', 'G', 'G', 'C', 'G', 'D7', 'G',
    'G', 'D', 'Em', 'C', 'G', 'D', 'C', 'D', 'G', 'C', 'D7', 'G', 'Em', 'C', 'D', 'G',
  ], 3);
  // galloping power chords, Showdown's gallop
  const gallop = [{ at: 0, dur: 0.45 }, { at: 0.5, dur: 0.45 }, { at: 1, dur: 0.22, vel: 0.8 }, { at: 1.5, dur: 0.45 }, { at: 2, dur: 0.45 }, { at: 2.5, dur: 0.45 }, { at: 3, dur: 0.22, vel: 0.8 }, { at: 3.5, dur: 0.45 }];
  const power: Note[] = pattern(bars, gallop, (b) => root(PW, b));
  // 8th-note bass, the octave on the 4th and 8th
  const bass: Note[] = pattern(bars, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => ({ at, dur: 0.45 })), (b, i) => root(PW, b, -1) + (i === 3 || i === 7 ? 12 : 0));
  // the carols on brass: Jingle Bells chorus ×2, silence through the hook, Deck the Halls, then the finish in unison with the pulse
  const carols = melody(
    'B4:1 B4:1 B4:2 | B4:1 B4:1 B4:2 | B4:1 D5:1 G4:1.5 A4:0.5 | B4:3.5 r:0.5 |' +
    'C5:1 C5:1 C5:1.5 C5:0.5 | C5:1 B4:1 B4:1 B4:0.5 B4:0.5 | B4:1 A4:1 A4:1 B4:1 | A4:2 D5:2 |' +
    'B4:1 B4:1 B4:2 | B4:1 B4:1 B4:2 | B4:1 D5:1 G4:1.5 A4:0.5 | B4:3.5 r:0.5 |' +
    'C5:1 C5:1 C5:1.5 C5:0.5 | C5:1 B4:1 B4:1 B4:0.5 B4:0.5 | D5:1 D5:1 C5:1 A4:1 | G4:3 r:1 |' +
    'r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 |' +
    'D5:1.5 C5:0.5 B4:1 A4:1 | G4:1 A4:1 B4:1 G4:1 | A4:0.5 B4:0.5 C5:1 A4:1 B4:1 | A4:1.5 G4:0.5 F#4:1 G4:1 |' +
    'G4:0.5 B4:0.5 D5:1 E5:1 D5:1 | C5:0.5 D5:0.5 E5:1 G5:1 E5:1 | D5:1 B4:1 A4:1 F#4:1 | G4:3 D4:0.5 D4:0.5',
    4, 0.9,
  );
  // the hook on the pulse lead (bars 17–24), and the finish an octave over the brass (bars 29–32)
  const hook = melody(
    'r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | r:4 |' +
    'D5:0.5 G5:0.5 B5:1 A5:0.5 G5:0.5 D5:1 | A5:0.5 F#5:0.5 D5:1 E5:0.5 F#5:0.5 A5:1 | G5:0.5 B5:0.5 E6:1 D6:0.5 B5:0.5 G5:1 | E5:1 G5:1 A5:2 |' +
    'B5:0.5 A5:0.5 G5:1 D5:0.5 G5:0.5 B5:1 | A5:1 F#5:1 D5:1.5 E5:0.5 | E5:0.5 G5:0.5 C6:1 B5:0.5 A5:0.5 G5:1 | A5:1 B5:1 D6:2 |' +
    'r:4 | r:4 | r:4 | r:4 |' +
    'G5:0.5 B5:0.5 D6:1 E6:1 D6:1 | C6:0.5 D6:0.5 E6:1 G6:1 E6:1 | D6:1 B5:1 A5:1 F#5:1 | G5:3 D5:0.5 D5:0.5',
    4, 0.85,
  );
  // the sparkle: the carols an octave up on the bell, softer — the music box is still in there
  const sparkle: Note[] = carols.map((n) => [n[0], n[1] + 12, n[2], n[3] * 0.55] as Note);
  // a piano-like 8th-note arpeggio under the hook only: r 5 3' 5 r' 5 3' 5
  const arpShape = [[0, 0], [2, 0], [1, 1], [2, 0], [0, 1], [2, 0], [1, 1], [2, 0]] as const;
  const arp: Note[] = [];
  for (let b = 16; b < 24; b++) for (let i = 0; i < 8; i++) arp.push([b * 4 + i * 0.5, tone(P, b, arpShape[i][0], arpShape[i][1] + 1), 0.5, i % 2 === 0 ? 0.9 : 0.65]);
  // brass stabs on the hook's downbeats and the "and" of 2
  const stabs: Note[] = [];
  for (let b = 16; b < 24; b++) { stabs.push([b * 4, root(P, b, 1), 0.6, 0.85]); stabs.push([b * 4 + 2.5, tone(P, b, 2, 1), 0.4, 0.75]); }
  // the choir holds the chord under the carols (not the hook: the arpeggio owns that room)
  const choir: Note[] = [];
  for (let b = 0; b < bars; b++) if (b < 16 || b >= 24) for (let i = 0; i < 3; i++) choir.push([b * 4, tone(P, b, i), 3.8, 0.7]);
  // sleigh bells: a hat on every 8th, accented like a shaker; the crash opens each block
  const shake = [1, 0.55, 0.75, 0.55];
  const bells: Note[] = pattern(bars, Array.from({ length: 8 }, (_, i) => ({ at: i * 0.5, dur: 0.25, vel: shake[i % 4] })), () => 1);
  const tracks: Track[] = [
    { inst: 'power', gain: 0.17, notes: power, pan: -0.25 },
    { inst: 'bass', gain: 0.26, notes: bass },
    { inst: 'brass', gain: 0.19, notes: carols, pan: 0.1 },
    { inst: 'pulse', gain: 0.13, notes: hook, pan: -0.1 },
    { inst: 'bell', gain: 0.09, notes: sparkle, pan: -0.3 },
    { inst: 'pluck', gain: 0.15, notes: arp, pan: 0.3 },
    { inst: 'brass', gain: 0.12, notes: stabs, pan: 0.35 },
    { inst: 'choir', gain: 0.06, notes: choir },
    { inst: 'kick', gain: 0.6, notes: drums(bars, [0, 0.75, 2, 2.5]) },
    { inst: 'snare', gain: 0.4, notes: [...drums(bars, [1, 3]), ...drums(bars, [1.5, 3.5], 0.5, (b) => b >= 16 && b < 24), ...drums(bars, [3.25, 3.5, 3.75], 0.7, fillBar)] },
    { inst: 'hat', gain: 0.12, notes: bells, pan: 0.3 },
    { inst: 'crash', gain: 0.24, notes: drums(bars, [0], 0.9, every(0, 8, 16, 24)) },
  ];
  return {
    id: 'reef-festival', name: 'Reef Festival',
    tagline: 'Anime battle rock at 150 BPM — galloping power chords and sleigh bells under the carols on brass, with an original hook between them.',
    inspiration: 'The Jingle Bells chorus (Pierpont, 1857) and Deck the Halls (Nos Galan, Welsh, 16th c.) — public domain — set to the TV series battle-cue feel of the Showdown boss theme; the hook and the finish are originals in that style.',
    key: 'G major', bpm, bars, tracks,
  };
}

// ------------------------------------------------------------------ 2. Reef Menu (an original, for the rest of the year)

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
    inspiration: 'An original; the same instruments and tempo as the Reef Festival, without the carols.',
    key: 'G major', bpm: 84, bars, tracks,
  };
}

// ------------------------------------------------------------------ exports

/** Lazy builders by id: a theme is only assembled when something asks for it. */
export const MENU_THEMES: Record<string, () => BossTheme> = { 'reef-festival': reefFestival, 'reef-menu': reefMenu };

const built = new Map<string, BossTheme>();

/** The theme with this id (built once and cached); an unknown id falls back to the Reef Festival. */
export function menuTheme(id = 'reef-festival'): BossTheme {
  const key = id in MENU_THEMES ? id : 'reef-festival';
  let t = built.get(key);
  if (!t) { t = MENU_THEMES[key](); built.set(key, t); }
  return t;
}

export { reefFestival, reefMenu };
