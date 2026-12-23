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

/** How rare a frame is — the picker tags each with it (lowest first). */
export const FRAME_RARITIES = ['Starter', 'Rare', 'Epic', 'Legendary', 'Mythic'] as const;
export type FrameRarity = (typeof FRAME_RARITIES)[number];
/** How far a trainer is toward a frame: `have` of `need` (capped at `need`), counted in `unit`; `left` says in plain
 *  words what is still missing (empty once unlocked). */
export interface FrameProgress { have: number; need: number; unit: string; left: string }

export interface FrameRule {
  /** The frame's name (Pokémon-themed since 2026-12-24). */
  label: string;
  /** How it is unlocked, as one plain sentence — shown word for word, on locked and unlocked frames alike. */
  hint: string;
  title: string;
  rarity: FrameRarity;
  unlocked: (s: FrameInputs) => boolean;
  /** The count behind `unlocked`: the same inputs, so a progress bar can never disagree with the unlock. */
  progress: (s: FrameInputs) => FrameProgress;
}
const count = (have: number, need: number, unit: string, one: string, many: string): FrameProgress => {
  const h = Math.max(0, Math.min(need, Math.floor(have))), gap = need - h;
  return { have: h, need, unit, left: gap <= 0 ? '' : `${gap} more ${gap === 1 ? one : many} to go` };
};
const once = (done: boolean, unit: string, left: string): FrameProgress => ({ have: done ? 1 : 0, need: 1, unit, left: done ? '' : left });
/**
 * In tier order: the LAST unlocked rule names the trainer's title.
 *
 * REDESIGNED 2026-12-24 (USER FEEDBACK: frames "need to be designer, a bit dramatic and gorgeous so the users feel
 * compelled to grind and unlock them. Give them a pokemon-related and friendly name. Be very clear on how these
 * frames will be unlocked." + "Add a progress bar for a frame so users can see progress to unlock their favourite
 * frame."). The ids and the unlock rules are what they were — ids are stored in saves and on the server, and nobody
 * loses a frame they earned; the names, the unlock sentences, the rarity and the progress are new. The art is
 * src/ui/components/AvatarFrame.tsx. The level names in the sentences are checked against LEVELS (scripts/checks.ts).
 */
export const FRAME_RULES: Record<FrameId, FrameRule> = {
  driftwood: { label: 'Magikarp Splash', rarity: 'Starter', hint: 'Yours from the start.', title: 'Reef Diver', unlocked: () => true, progress: () => once(true, 'yours', '') },
  coral: { label: 'Corsola Reef', rarity: 'Rare', hint: 'Clear Level 1 — The Sunlit Shallows.', title: 'Shallows Scout', unlocked: (s) => s.completedLevels.includes(1), progress: (s) => once(s.completedLevels.includes(1), 'level cleared', 'Level 1 not cleared yet') },
  kelp: { label: 'Dragalge Kelp', rarity: 'Rare', hint: 'Clear Level 2 — The Dusk Reef.', title: 'Dusk Wader', unlocked: (s) => s.completedLevels.includes(2), progress: (s) => once(s.completedLevels.includes(2), 'level cleared', 'Level 2 not cleared yet') },
  moonlit: { label: 'Lumineon Moonlight', rarity: 'Rare', hint: 'Clear Level 3 — The Night Reef.', title: 'Night Diver', unlocked: (s) => s.completedLevels.includes(3), progress: (s) => once(s.completedLevels.includes(3), 'level cleared', 'Level 3 not cleared yet') },
  abyss: { label: 'Lanturn Deep', rarity: 'Epic', hint: 'Clear Level 4 — The Deep Trench.', title: 'Abyss Walker', unlocked: (s) => s.completedLevels.includes(4), progress: (s) => once(s.completedLevels.includes(4), 'level cleared', 'Level 4 not cleared yet') },
  flawless: { label: 'Milotic Grace', rarity: 'Epic', hint: 'Finish 5 dives without losing a lifeline.', title: 'Flawless Diver', unlocked: (s) => s.flawless >= 5, progress: (s) => count(s.flawless, 5, 'flawless dives', 'flawless dive', 'flawless dives') },
  gilded: { label: 'Shiny Charm', rarity: 'Epic', hint: 'Catch 10 shiny Pokémon.', title: 'Shiny Hunter', unlocked: (s) => s.shinyCaught >= 10, progress: (s) => count(s.shinyCaught, 10, 'shinies', 'shiny', 'shinies') },
  tide: { label: 'Kyogre’s Tide', rarity: 'Legendary', hint: 'Catch Kyogre.', title: 'Tide Caller', unlocked: (s) => s.kyogreCaught >= 1, progress: (s) => once(s.kyogreCaught >= 1, 'Kyogre caught', 'Kyogre not caught yet') },
  leviathan: { label: 'Wailord’s Wake', rarity: 'Legendary', hint: 'Catch Wailord.', title: 'Leviathan Tamer', unlocked: (s) => s.wailordCaught >= 1, progress: (s) => once(s.wailordCaught >= 1, 'Wailord caught', 'Wailord not caught yet') },
  dexmaster: { label: 'Pokédex Master', rarity: 'Mythic', hint: `Catch all ${FRAMES_DEX_SIZE} species.`, title: 'Dex Master', unlocked: (s) => s.distinctSpecies >= FRAMES_DEX_SIZE, progress: (s) => count(s.distinctSpecies, FRAMES_DEX_SIZE, 'species', 'species', 'species') },
  primal: { label: 'Primordial Sea', rarity: 'Mythic', hint: 'Catch a shiny Kyogre.', title: 'Primal Diver', unlocked: (s) => s.caught.includes('kyogre__shiny'), progress: (s) => once(s.caught.includes('kyogre__shiny'), 'shiny Kyogre caught', 'Shiny Kyogre not caught yet') },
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
