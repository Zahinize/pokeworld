/**
 * Trainer profile rules shared by the client and the API (api/* imports this file by relative path, so it must
 * stay self-contained: no `@/` imports, no DOM). Frames are rings around the profile avatar, each unlocked by a
 * milestone the synced stats can prove; the title is the highest tier a trainer has reached, never stored.
 * (Profile page + framed avatars on the leaderboard, USER FEEDBACK 2026-12-13.)
 */
export const TOKEN_RE = /^[a-z0-9-]{1,32}(__shiny)?(#[1-9]\d?)?$/; // species token, or a party token naming one caught individual (#k = its kit)
export const MOVE_ID_RE = /^[a-zA-Z0-9]{1,32}$/;

export const FRAME_IDS = ['driftwood', 'coral', 'kelp', 'moonlit', 'abyss', 'tide', 'leviathan', 'flawless', 'gilded', 'dexmaster', 'primal'] as const;
export type FrameId = (typeof FRAME_IDS)[number];
export const isFrameId = (v: unknown): v is FrameId => typeof v === 'string' && (FRAME_IDS as readonly string[]).includes(v);

/** The dex size the Dex Master frame asks for; scripts/checks.ts asserts it equals DEX_SIZE. */
export const FRAMES_DEX_SIZE = 103;
/** The portrait moods vendored by scripts/fetchPortraits.mjs. */
export const PORTRAIT_EMOTIONS = ['Normal', 'Happy', 'Joyous', 'Determined'] as const;
export type PortraitEmotion = (typeof PORTRAIT_EMOTIONS)[number];
/** The playable trainers (src/data/trainers.ts); scripts/checks.ts keeps this in step. PokeWorld's own trio since
 *  2026-12-21 (the third-person trainer feature). */
export const TRAINER_IDS = ['kai', 'marin', 'juno'] as const;
/** The picker's ids before 2026-12-21: a save or a profile card that still carries one maps onto the new trio. */
export const LEGACY_TRAINER_IDS: Readonly<Record<string, string>> = { ash: 'kai', misty: 'marin' };
/** A saved trainer id as today's roster knows it (legacy ids map forward, anything else passes through). */
export const currentTrainerId = (id: string): string => LEGACY_TRAINER_IDS[id] ?? id;

export type ProfileAvatar = { kind: 'pokemon'; token: string; emotion: PortraitEmotion } | { kind: 'trainer'; id: string };
export interface Profile { avatar: ProfileAvatar | null; frame: FrameId }
export const defaultProfile = (): Profile => ({ avatar: null, frame: 'driftwood' });

/** Shape check only (no unlock or caught verification): a bad emotion becomes Normal, anything else malformed is null. */
export function parseAvatar(v: unknown): ProfileAvatar | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Record<string, unknown>;
  if (a.kind === 'pokemon' && typeof a.token === 'string' && TOKEN_RE.test(a.token)) {
    const emotion = (PORTRAIT_EMOTIONS as readonly string[]).includes(a.emotion as string) ? (a.emotion as PortraitEmotion) : 'Normal';
    return { kind: 'pokemon', token: a.token, emotion };
  }
  if (a.kind === 'trainer' && typeof a.id === 'string') {
    const id = currentTrainerId(a.id);
    if ((TRAINER_IDS as readonly string[]).includes(id)) return { kind: 'trainer', id };
  }
  return null;
}
/** Shape check for a whole profile: unknown frame → driftwood. */
export function parseProfile(v: unknown): Profile {
  if (!v || typeof v !== 'object') return defaultProfile();
  const p = v as Record<string, unknown>;
  return { avatar: parseAvatar(p.avatar), frame: isFrameId(p.frame) ? p.frame : 'driftwood' };
}

/** What the unlock rules read — derivable from the local save and from the synced UserStats alike. */
export interface FrameInputs {
  completedLevels: number[];
  kyogreCaught: number;
  wailordCaught: number;
  /** Flawless clears across every level (Σ levels[*].flawless). */
  flawless: number;
  shinyCaught: number;
  distinctSpecies: number;
  /** Every token caught at least once (`kingdra`, `kyogre__shiny`). */
  caught: string[];
}
export const emptyFrameInputs = (): FrameInputs => ({ completedLevels: [], kyogreCaught: 0, wailordCaught: 0, flawless: 0, shinyCaught: 0, distinctSpecies: 0, caught: [] });

export interface FrameRule { label: string; hint: string; title: string; unlocked: (s: FrameInputs) => boolean }
/** In tier order: the LAST unlocked rule names the trainer's title. */
export const FRAME_RULES: Record<FrameId, FrameRule> = {
  driftwood: { label: 'Driftwood', hint: 'Every trainer starts here.', title: 'Reef Diver', unlocked: () => true },
  coral: { label: 'Coral', hint: 'Clear Level 1.', title: 'Shallows Scout', unlocked: (s) => s.completedLevels.includes(1) },
  kelp: { label: 'Kelp', hint: 'Clear Level 2.', title: 'Dusk Wader', unlocked: (s) => s.completedLevels.includes(2) },
  moonlit: { label: 'Moonlit', hint: 'Clear Level 3.', title: 'Night Diver', unlocked: (s) => s.completedLevels.includes(3) },
  abyss: { label: 'Abyss', hint: 'Clear Level 4.', title: 'Abyss Walker', unlocked: (s) => s.completedLevels.includes(4) },
  flawless: { label: 'Flawless', hint: 'Clear five dives without losing a lifeline.', title: 'Flawless Diver', unlocked: (s) => s.flawless >= 5 },
  gilded: { label: 'Gilded', hint: 'Catch ten shiny Pokémon.', title: 'Shiny Hunter', unlocked: (s) => s.shinyCaught >= 10 },
  tide: { label: 'Tide', hint: 'Catch Kyogre.', title: 'Tide Caller', unlocked: (s) => s.kyogreCaught >= 1 },
  leviathan: { label: 'Leviathan', hint: 'Catch Wailord.', title: 'Leviathan Tamer', unlocked: (s) => s.wailordCaught >= 1 },
  dexmaster: { label: 'Dex Master', hint: `Catch every species (${FRAMES_DEX_SIZE}).`, title: 'Dex Master', unlocked: (s) => s.distinctSpecies >= FRAMES_DEX_SIZE },
  primal: { label: 'Primal', hint: 'Catch a shiny Kyogre.', title: 'Primal Diver', unlocked: (s) => s.caught.includes('kyogre__shiny') },
};
/** Frames in tier order (the order FRAME_RULES lists them, lowest first). */
export const FRAME_ORDER = Object.keys(FRAME_RULES) as FrameId[];
export const frameUnlocked = (id: FrameId, s: FrameInputs) => FRAME_RULES[id].unlocked(s);
export const unlockedFrames = (s: FrameInputs): FrameId[] => FRAME_ORDER.filter((id) => FRAME_RULES[id].unlocked(s));
/** The trainer's title: the highest tier reached. */
export function titleFor(s: FrameInputs): string {
  let title = FRAME_RULES.driftwood.title;
  for (const id of FRAME_ORDER) if (FRAME_RULES[id].unlocked(s)) title = FRAME_RULES[id].title;
  return title;
}
