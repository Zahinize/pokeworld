import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useStore } from '@/state/store';
import { session } from '@/engine/GameSession';
import { preloadSpeciesData } from '@/pokeapi/client';
import { LoadingScreen } from './ui/screens/LoadingScreen';
import { TrainerSelect } from './ui/screens/TrainerSelect';
import { AuthScreen } from './ui/screens/AuthScreen';
import { WorldsScreen } from './ui/screens/WorldsScreen';
import { LeaderboardScreen, BoardScreen } from './ui/screens/LeaderboardScreen';
import { ProfileScreen } from './ui/screens/ProfileScreen';
import { useAuth } from './state/auth';
import { nextLevelId } from './state/nextLevel';
import { pushStats, startSync } from './net/sync';
import { StartScreen } from './ui/screens/StartScreen';
import { installFullscreenHotkey } from './ui/components/FullscreenButton';
import { armMenuMusic } from './audio/menuMusic';
import { MainMenu } from './ui/screens/MainMenu';
import { LevelSelect } from './ui/screens/LevelSelect';
import { MissionBrief } from './ui/screens/MissionBrief';
import { LevelComplete } from './ui/screens/LevelComplete';
import { DefeatScreen } from './ui/screens/DefeatScreen';
import { CollectionScreen } from './ui/screens/CollectionScreen';
import { SettingsScreen } from './ui/screens/SettingsScreen';
import { ArenaScreen } from './ui/screens/ArenaScreen';
import { Scene } from './render/Scene';
import { HUD, ControlsPrompt, RotateGate } from './ui/hud/HUD';
import { ArrivalOverlay } from './ui/hud/ArrivalOverlay';
import { TouchControls } from './ui/controls/TouchControls';
import { requestPointerLock } from './render/player/CameraRig';
import { Audio } from './audio/AudioManager';
import type { CurrentRun } from './persistence';
import { LEVELS } from './data/levels';
import { TRAINERS } from './data/trainers';

/**
 * Masks the reef's first frames (shader compile, texture upload) behind a deep-sea fade,
 * so entering a level transitions as smoothly as every other screen. Mounted fresh on
 * each dive; reveals after the canvas has had two frames to draw underneath.
 */
function SceneCurtain() {
  const [off, setOff] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let done = false; let raf2 = 0; let t: ReturnType<typeof setTimeout> | undefined;
    const reveal = () => { if (done) return; done = true; setOff(true); t = setTimeout(() => setGone(true), 1000); };
    const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(reveal); });
    // rAF stalls in backgrounded tabs — the curtain must lift on a clock, never trap the player
    const fallback = setTimeout(reveal, 700);
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); clearTimeout(fallback); if (t) clearTimeout(t); };
  }, []);
  if (gone) return null;
  return <div className={`scene-curtain ${off ? 'off' : ''}`} aria-hidden />;
}

/** DEV: #frames opens the avatar-frame gallery (the review page for the frame art) over whatever screen is up. */
const DEV_GALLERY = !!(import.meta as { env?: { DEV?: boolean } }).env?.DEV;
const FrameGallery = lazy(() => import('./ui/screens/FrameGallery').then((m) => ({ default: m.FrameGallery })));
function useHash(): string {
  const [hash, setHash] = useState(() => (typeof window === 'undefined' ? '' : window.location.hash));
  useEffect(() => { const f = () => setHash(window.location.hash); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return hash;
}

export default function App() {
  const hash = useHash();
  const screen = useStore((s) => s.screen);
  const setScreen = useStore((s) => s.setScreen);
  const save = useStore((s) => s.save);
  const isTouch = useStore((s) => s.isTouch);
  const setIsTouch = useStore((s) => s.setIsTouch);
  const setOverlay = useStore((s) => s.setOverlay);
  const paused = useStore((s) => s.paused);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Fetching Pokédex…');
  const [brief, setBrief] = useState<{ levelId: number; seed?: number; resume?: CurrentRun | null }>({ levelId: 1 });
  const [dived, setDived] = useState(false);
  const demoLive = useStore((s) => s.demoLive);
  const arrival = useStore((s) => s.arrival) !== false;   // the boat scene before a trainer's first dive is playing
  const reducedMotion = save.settings.reducedMotion;
  // The reef canvas mounts as soon as the brief's prepare() finishes (hidden behind the
  // brief screen). That gives the "Enter Reef" click a live canvas to point-lock
  // SYNCHRONOUSLY — browsers only trust a lock request made inside the click itself.
  const [briefReady, setBriefReady] = useState(false);
  useEffect(() => {
    if (screen !== 'brief') { setBriefReady(false); return; }
    const check = () => { if (session.phase === 'ready') setBriefReady(true); };
    check();
    const off = session.onChange(check);
    return () => { off(); };
  }, [screen]);

  useEffect(() => { installFullscreenHotkey(); armMenuMusic(); }, []); // F toggles fullscreen on every screen; the first gesture may start the menu tune
  // A trainer card link: #trainer/<username> opens that trainer's profile from any menu screen (the card's "Copy link").
  useEffect(() => {
    const tryOpen = () => {
      const m = /^#trainer\/([A-Za-z0-9_]{3,20})$/.exec(window.location.hash);
      if (!m) return;
      const st = useStore.getState();
      if (st.screen === 'loading' || st.screen === 'play' || st.screen === 'brief' || st.screen === 'arena') return;
      st.openProfile(m[1].toLowerCase());
      history.replaceState(null, '', window.location.pathname + window.location.search); // consumed: leaving the card must not reopen it
    };
    tryOpen();
    window.addEventListener('hashchange', tryOpen);
    return () => window.removeEventListener('hashchange', tryOpen);
  }, [screen]);

  // The move dojo (DEV): #arena jumps straight into the testing stage from any menu screen.
  useEffect(() => {
    if (!(import.meta as { env?: { DEV?: boolean } }).env?.DEV) return;
    const tryEnter = () => {
      if (window.location.hash !== '#arena') return;
      const sc = useStore.getState().screen;
      if (sc === 'loading' || sc === 'arena' || sc === 'play' || sc === 'brief') return;
      session.endDemo();
      void session.startArena().then(() => useStore.getState().setScreen('arena'));
    };
    tryEnter();
    window.addEventListener('hashchange', tryEnter);
    return () => window.removeEventListener('hashchange', tryEnter);
  }, [screen]);

  // The finale on its own (DEV): #finale prepares the last level and plays the Sea World's closing scene straight
  // away — for watching it without clearing Level 4 first. Nothing is saved; it ends on the landing page.
  useEffect(() => {
    if (!(import.meta as { env?: { DEV?: boolean } }).env?.DEV) return;
    const tryPlay = () => {
      if (window.location.hash !== '#finale') return;
      const st = useStore.getState();
      if (st.screen === 'loading' || st.screen === 'arena' || st.screen === 'play' || st.screen === 'brief') return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      session.endDemo(); session.end();
      if (!st.save.trainer) st.selectTrainer(TRAINERS[0].id);
      void session.prepare(LEVELS[LEVELS.length - 1].id).then(() => {
        if (!session.previewFinale()) return;
        st.setCompleteStats({ levelId: session.level.id, total: 0, caught: 0, timeSec: 0, ballsUsed: 0, worldComplete: true });
        st.setOverlay('none'); st.setScreen('play');
      });
    };
    tryPlay();
    window.addEventListener('hashchange', tryPlay);
    return () => window.removeEventListener('hashchange', tryPlay);
  }, [screen]);

  // Attract mode: the live reef behind the menu. It loads once, keeps simulating only
  // while its canvas is mounted, and is torn down the moment a real dive begins.
  useEffect(() => {
    if (screen === 'brief' || screen === 'play' || screen === 'complete' || screen === 'defeat') session.endDemo();
    else if (screen !== 'loading' && !reducedMotion) void session.startDemo();
  }, [screen, reducedMotion]);

  // Boot: load the signed-in trainer's save (or the guest's), detect touch, warm PokeAPI cache
  useEffect(() => {
    useAuth.getState().init();  // binds and loads the save (store.boot), then re-validates /me in the background — never blocks
    startSync();                // leaderboard stats push on save changes
    const touch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window && navigator.maxTouchPoints > 0;
    setIsTouch(touch);
    let done = false;
    const t0 = performance.now();
    setLoadLabel('Fetching Pokédex…');
    preloadSpeciesData(undefined, (d, t) => setLoadProgress(d / t)).finally(() => {
      const wait = Math.max(0, 900 - (performance.now() - t0));
      setTimeout(() => { if (done) return; done = true; useStore.getState().setScreen('start'); }, wait);
    });
    // hard cap so a slow network never blocks the menu
    const cap = setTimeout(() => { if (done) return; done = true; useStore.getState().setScreen('start'); }, 9000);
    return () => clearTimeout(cap);
  }, [setIsTouch]);

  // Flush run progress when the tab is hidden / closed — locally, then to the cloud save (keepalive: the request may
  // outlive the page), so a dive abandoned by closing the tab is still where another device picks it up
  useEffect(() => {
    const f = (e: Event) => { session.flush(); if (e.type === 'pagehide' || document.visibilityState === 'hidden') pushStats(true, true); };
    window.addEventListener('pagehide', f); document.addEventListener('visibilitychange', f);
    return () => { window.removeEventListener('pagehide', f); document.removeEventListener('visibilitychange', f); };
  }, []);

  // Apply audio settings
  useEffect(() => { Audio.setEnabled(save.settings.audioEnabled); Audio.setVolume(save.settings.volume); Audio.setMusicEnabled(save.settings.musicEnabled); }, [save.settings.audioEnabled, save.settings.volume, save.settings.musicEnabled]);
  useEffect(() => { session.player.sensitivity = 0.0022; session.player.invertY = save.settings.invertY; }, [save.settings.invertY]);

  const goBrief = useCallback((levelId: number, seed?: number, resume?: CurrentRun | null) => {
    session.end();
    setBrief({ levelId, seed, resume: resume ?? null });
    setDived(false);
    setOverlay('none');
    setScreen('brief');
  }, [setScreen, setOverlay]);

  const enterReef = useCallback(() => {
    // Unlock WebAudio here, inside the "Enter Reef" click — returning players skip the
    // controls prompt entirely, so this is the last guaranteed user gesture before play.
    Audio.init();
    // Capture the mouse NOW, synchronously in the click: the reef canvas already sits
    // behind the brief, so the lock has a target and the browser has its gesture.
    // First-timers keep their cursor for the controls screen; its Dive-in click locks.
    if (useStore.getState().save.settings.controlsSeen) requestPointerLock();
    setScreen('play');
    setOverlay('none');
    // A trainer's first dive opens with the arrival scene (the boat, the goodbye, the dive in); when it ends the
    // session starts and pauses itself, exactly as below.
    if (session.wantsArrival(!!brief.resume)) { session.startArrival(); setDived(false); return; }
    // Veterans dive straight in (ControlsPrompt auto-skips); first-timers read "How to Play".
    session.start(); session.pause(); setDived(false);
  }, [setScreen, setOverlay, brief.resume]);

  const dive = useCallback(() => { setDived(true); session.resume(); requestPointerLock(); }, []);

  const quitToMenu = useCallback(() => { session.end(); setOverlay('none'); setScreen('menu'); }, [setScreen, setOverlay]);
  // The Sea World is complete: the finale plays over the reef the last level was won in (the thumbs-up, the swim up,
  // the boat, the island ahead) and ends on the landing page; where it cannot play, the landing page comes at once.
  const sailOn = useCallback(() => {
    setOverlay('none');
    if (session.startFinale()) { setScreen('play'); return; }
    session.end(); setScreen('start');
  }, [setScreen, setOverlay]);

  const view = (() => {
    switch (screen) {
      case 'loading': return <LoadingScreen progress={loadProgress} label={loadLabel} />;
      case 'start': return <StartScreen onPlay={(id) => goBrief(id)} onResume={() => { const r = useStore.getState().save.currentRun; if (r) goBrief(r.levelId, r.seed, r); }} />; // the store's run, not this render's: a login may have just adopted the cloud save
      case 'login': return <AuthScreen onDone={() => setScreen(useStore.getState().save.trainer ? 'worlds' : 'trainer')} />; // read the store, not this render: a login may have just adopted the cloud save
      case 'worlds': return <WorldsScreen />;
      case 'leaderboard': return <LeaderboardScreen />;
      case 'board': return <BoardScreen />;
      case 'profile': return <ProfileScreen />;
      case 'trainer': return <TrainerSelect onDone={() => goBrief(nextLevelId(save).id)} />; // a first-timer's pick leads straight into the dive
      case 'menu': return <MainMenu onPlay={(id) => goBrief(id)} onResume={() => { const r = save.currentRun; if (r) goBrief(r.levelId, r.seed, r); }} />;
      case 'levels': return <LevelSelect onPlay={(id) => goBrief(id)} onResume={() => { const r = save.currentRun; if (r) goBrief(r.levelId, r.seed, r); }} />;
      case 'collection': return <CollectionScreen />;
      case 'arena': return <ArenaScreen onExit={() => { session.endArena(); window.location.hash = ''; setScreen('worlds'); }} />;
      case 'settings': return <SettingsScreen />;
      case 'brief': return <MissionBrief levelId={brief.levelId} seed={brief.seed} resume={brief.resume} onEnter={enterReef} onBack={() => { session.end(); setScreen('menu'); }} />;
      case 'play':
      case 'complete':
      case 'defeat':
        return (
          <>
            {screen === 'play' && !arrival && <SceneCurtain />}
            {screen === 'play' && arrival && <ArrivalOverlay />}
            {screen === 'play' && !arrival && <HUD onQuit={quitToMenu} />}
            {screen === 'play' && !arrival && isTouch && !paused && <TouchControls />}
            {screen === 'play' && !arrival && !dived && <ControlsPrompt onDive={dive} isTouch={isTouch} />}
            {screen === 'play' && <RotateGate />}
            {screen === 'defeat' && (
              <DefeatScreen onRestart={() => goBrief(brief.levelId)} onLevels={() => { session.end(); setScreen('levels'); }} />
            )}
            {screen === 'complete' && (
              <LevelComplete
                onContinue={() => { const next = brief.levelId + 1; if (LEVELS.some((l) => l.id === next && l.status === 'playable')) goBrief(next); else { session.end(); setScreen('levels'); } }}
                onReplay={() => goBrief(brief.levelId)}
                onMenu={quitToMenu}
                onFinale={sailOn}
              />
            )}
          </>
        );
      default: return null;
    }
  })();

  // The living menu: the real reef idles behind the home screens (PokeSurvivor-style).
  // Only mounted on screens that show it — on brief/play the real Scene takes over.
  const demoScreens = screen === 'start' || screen === 'login' || screen === 'worlds' || screen === 'menu' || screen === 'levels' || screen === 'trainer' || screen === 'leaderboard' || screen === 'board' || screen === 'profile';
  const playish = screen === 'play' || screen === 'complete' || screen === 'defeat' || screen === 'arena';
  return (
    <>
      {/* one persistent canvas from "reef ready" on the brief all the way through play —
          no remount between Enter Reef and the dive, so the click's pointer lock holds */}
      {(playish || (screen === 'brief' && briefReady)) && <Scene />}
      {demoLive && demoScreens && (
        <div className="demo-scene" aria-hidden>
          <Scene />
          <div className="demo-scrim" />
        </div>
      )}
      {view}
      {DEV_GALLERY && hash === '#frames' && <Suspense fallback={null}><FrameGallery /></Suspense>}
    </>
  );
}
