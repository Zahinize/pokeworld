/**
 * The home screens' background tune (in season: an anime-style original, src/audio/menuThemes.ts).
 * Browsers only let audio start inside a user gesture, so the first click or key anywhere on a home screen
 * unlocks the context and starts the music; afterwards `syncMenuMusic` keeps it in step with the screen and
 * the settings — playing on the menus, stopping (quickly, so a dive click never blips) when a dive begins.
 */
import { Audio } from './AudioManager';
import { useStore, type Screen } from '@/state/store';
import { seasonActive } from '@/data/season';

const MENU_SCREENS = new Set<Screen>(['start', 'login', 'worlds', 'menu', 'levels', 'trainer', 'leaderboard', 'board', 'profile', 'settings', 'collection']);
let armed = false;
let unlocked = false; // a user gesture has happened on this page, so the AudioContext may run

/** The finale's last shot (the boat leaving for the Forest World) brings the landing page's tune in early, under
 *  the picture, so it is already playing when the landing page arrives (USER REQUEST 2026-12-22). */
let early = false;
export function setMenuMusicEarly(on: boolean) { if (early === on) return; early = on; syncMenuMusic(); }

/** Is there a tune to play right now, and is this a screen that plays it? */
export function menuMusicWanted(): boolean {
  const s = useStore.getState();
  return seasonActive() && s.save.settings.audioEnabled && s.save.settings.musicEnabled && (early || MENU_SCREENS.has(s.screen));
}

/** Start or stop the tune to match the current screen and settings. Safe to call often. */
export function syncMenuMusic() {
  if (menuMusicWanted()) { if (unlocked && !Audio.menuMusicPlaying) { Audio.init(); Audio.startMenuMusic(); } }
  else Audio.stopMenuMusic(0.4);
}

/** Install the gesture listeners once (App). */
export function armMenuMusic() {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  const gesture = () => { unlocked = true; if (menuMusicWanted() && !Audio.menuMusicPlaying) { Audio.init(); Audio.startMenuMusic(); } };
  window.addEventListener('pointerdown', gesture, { capture: true });
  window.addEventListener('keydown', gesture, { capture: true });
  useStore.subscribe((s, prev) => {
    if (s.screen !== prev.screen || s.save.settings.musicEnabled !== prev.save.settings.musicEnabled || s.save.settings.audioEnabled !== prev.save.settings.audioEnabled) syncMenuMusic();
  });
}
