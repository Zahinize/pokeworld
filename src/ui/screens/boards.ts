/**
 * The leaderboard's boards — titles, icons, units and value formatting — shared by the Hall of Fame, the full-board
 * page and the landing card's top-3 carousel.
 */
import type { LucideIcon } from 'lucide-react';
import { Target, Map, Waves, Anchor, Sparkles, BookOpen, Timer, Crosshair, Shield, Fish } from '../components/icons';
import { fmtTime } from '../components/common';
import type { GlobalBoardKey, LevelBoardKey } from '@/net/api';
import { DEX_SIZE } from '@/data/species';

export const SPECIES_TOTAL = DEX_SIZE;

/** `time` formats seconds (h:mm:ss past an hour); `pct` appends %; `×` sits on the number; a plain unit follows it.
 *  `blurb` is the plain-English note behind the (i) on the heading. */
export interface BoardDef<K extends string> { key: K; icon: LucideIcon; title: string; unit: string; fmt?: 'time' | 'pct'; blurb: string }

export const GLOBAL_BOARDS: BoardDef<GlobalBoardKey>[] = [
  { key: 'topCatchers', icon: Target, title: 'Top Catchers', unit: 'caught',
    blurb: 'Every Pokémon you have ever caught, across all your dives. If two trainers are level, the one who has caught more different species ranks higher.' },
  { key: 'levelCompletion', icon: Map, title: 'Level Completion', unit: 'levels',
    blurb: 'How many of the four levels you have cleared at least once. If two trainers are level, the quicker combined best time ranks higher.' },
  { key: 'kyogre', icon: Waves, title: 'Kyogre Catchers', unit: '×',
    blurb: 'How many times you have defeated Kyogre, the ruler of the Deep Trench.' },
  { key: 'wailord', icon: Anchor, title: 'Wailord Catchers', unit: '×',
    blurb: 'How many times you have defeated Wailord in the Deep Trench.' },
  { key: 'shinyHunters', icon: Sparkles, title: 'Shiny Hunters', unit: 'shinies',
    blurb: 'Shiny Pokémon caught, counting every catch, not just the first of each kind.' },
  { key: 'speciesCollectors', icon: BookOpen, title: 'Species Collectors', unit: 'species',
    blurb: 'How many different species you have caught at least once, out of everything that lives in the reef and the sky above it.' },
];

/** One board per skill: speed, precision, survival, exploration. */
export const LEVEL_BOARDS: BoardDef<LevelBoardKey>[] = [
  { key: 'fastestDive', icon: Timer, title: 'Fastest Dive', unit: '', fmt: 'time',
    blurb: 'Your quickest clear of this level, from the first splash to the last mission catch. Lower is better.' },
  { key: 'fewestBalls', icon: Crosshair, title: 'Fewest Balls', unit: 'balls',
    blurb: 'The fewest throws you have needed to clear this level. Launcher rounds and laser shots count as throws. Lower is better.' },
  { key: 'flawless', icon: Shield, title: 'Flawless Clears', unit: 'no lifeline lost',
    blurb: 'How many times you have cleared this level without losing a single lifeline.' },
  { key: 'biggestHaul', icon: Fish, title: 'Biggest Haul', unit: 'in one dive',
    blurb: 'The most Pokémon you have caught in one dive here, mission targets or not. A dive you did not finish still counts.' },
];

function fmtLong(sec: number) {
  if (sec < 3600) return fmtTime(sec);
  const h = Math.floor(sec / 3600);
  return `${h}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}
export const fmtValue = (v: number, fmt?: 'time' | 'pct') => (fmt === 'time' ? fmtLong(v) : fmt === 'pct' ? `${v}%` : `${v}`);
