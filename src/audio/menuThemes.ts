/**
 * The home screens' tunes — scores for the same procedural engine as the boss music (BossMusic.ts), but soft.
 *
 * `reefFestival` is a MEDLEY OF PUBLIC-DOMAIN CAROLS, transcribed from memory: "Deck the Halls" (the Welsh "Nos Galan",
 * 16th century), the "Jingle Bells" chorus (James Lord Pierpont, 1857) and "We Wish You a Merry Christmas" (English,
 * traditional). Quoting real tunes is something the boss themes deliberately never do — Pokémon music is copyrighted,
 * so those are originals written in its style — but these carols have been everyone's for over a century.
 * `reefMenu` is an original: a calm pentatonic tune over the same bed, for the rest of the year.
 *
 * Mood: a music box by the fireplace. 84 BPM, G major, 4/4; a sine bell carries the tune, a pluck answers it, a choir
 * and a pad hold one warm chord per bar, a soft sub-bass walks root–fifth, and a shaker-like hat on every 8th note
 * plays the sleigh bells. No kick, no snare, no brass, no power chords — nothing that would wake the reef.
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

// ------------------------------------------------------------------ 1. Reef Festival (the carol medley)

function reefFestival(): BossTheme {
  const bars = 32;
  const P = progression([
    // Deck the Halls, first half: "Deck the halls with boughs of holly, fa la la la la, la la la la" (×2)
    'G', 'C', 'D7', 'G', 'G', 'Em', 'D7', 'G',
    // Jingle Bells chorus
    'G', 'Em', 'G', 'G', 'C', 'G', 'D7', 'D7',
    // We Wish You a Merry Christmas (the 3/4 carol, each phrase given a breath to sit in 4/4)
    'G', 'C', 'A', 'D', 'Em', 'C', 'D', 'G',
    // Deck the Halls, second half: "Don we now our gay apparel … Troll the ancient Yuletide carol"
    'D7', 'G', 'C', 'D', 'G', 'C', 'D7', 'G',
  ], 3);
  const lead = melody(
    // Deck the halls with boughs of holly, fa la la la la, la la la la
    'D5:1.5 C5:0.5 B4:1 A4:1 | G4:1 A4:1 B4:1 G4:1 | A4:0.5 B4:0.5 C5:1 A4:1 B4:1 | A4:1.5 G4:0.5 F#4:1 G4:1 |' +
    // 'Tis the season to be jolly, fa la la la la, la la la la
    'D5:1.5 C5:0.5 B4:1 A4:1 | G4:1 A4:1 B4:1 G4:1 | A4:0.5 B4:0.5 C5:1 A4:1 B4:1 | A4:1.5 G4:0.5 F#4:1 G4:1 |' +
    // Jingle bells, jingle bells, jingle all the way
    'B4:1 B4:1 B4:2 | B4:1 B4:1 B4:2 | B4:1 D5:1 G4:1.5 A4:0.5 | B4:3 r:1 |' +
    // Oh what fun it is to ride in a one-horse open sleigh (hey!) — and the "hey" doubles as the pickup "We…"
    'C5:1 C5:1 C5:1.5 C5:0.5 | C5:1 B4:1 B4:1 B4:0.5 B4:0.5 | B4:1 A4:1 A4:1 B4:1 | A4:2 r:1 D4:1 |' +
    // We wish you a merry Christmas (×3), and a happy New Year
    'G4:1 G4:0.5 A4:0.5 G4:0.5 F#4:0.5 E4:1 | E4:1.5 r:1.5 E4:1 | A4:1 A4:0.5 B4:0.5 A4:0.5 G4:0.5 F#4:1 | D4:1.5 r:1.5 D4:1 |' +
    'B4:1 B4:0.5 C5:0.5 B4:0.5 A4:0.5 G4:1 | E4:1.5 r:0.5 D4:1 D4:1 | E4:1 A4:1 F#4:2 | G4:3 r:1 |' +
    // Don we now our gay apparel, fa la la, la la la, la la la
    'A4:1 B4:1 C5:1 A4:1 | B4:1 C5:1 D5:1 A4:1 | B4:0.5 C5:0.5 D5:1 C5:0.5 D5:0.5 E5:1 | D5:1 E5:1 F#5:1.5 r:0.5 |' +
    // Troll the ancient Yuletide carol, fa la la la la, la la la la — the last G rings into the loop
    'D5:1.5 C5:0.5 B4:1 A4:1 | G4:1 A4:1 B4:1 G4:1 | A4:0.5 B4:0.5 C5:1 A4:1 B4:1 | A4:1 G4:0.5 F#4:0.5 G4:2',
    4, LEAD_VEL,
  );
  const tracks: Track[] = [
    { inst: 'bell', gain: 0.22, notes: lead },
    ...bed(P, bars, lead, { fillBars: [11, 23], brightHats: (b) => b >= 8 && b < 16 }),
  ];
  return {
    id: 'reef-festival', name: 'Reef Festival',
    tagline: 'A music box by the fireplace at 84 BPM — a bell carries the carols, a choir holds the chord, sleigh bells shake on every 8th.',
    inspiration: 'A medley of public-domain carols: Deck the Halls (Nos Galan, Welsh, 16th c.), the Jingle Bells chorus (Pierpont, 1857) and We Wish You a Merry Christmas (English, traditional).',
    key: 'G major', bpm: 84, bars, tracks,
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
