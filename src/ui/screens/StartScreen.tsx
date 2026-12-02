import { OceanBackdrop, Tagline } from '../components/common';
import { Audio } from '@/audio/AudioManager';
import { Ic, Maximize } from '../components/icons';
import { fullscreenSupported, toggleFullscreen } from '../components/FullscreenButton';

export function StartScreen({ onStart }: { onStart: () => void }) {
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner center start-screen">
          <div className="logo start-logo"><span className="logo-text">PokeWorld</span><span className="logo-beta">Beta {__APP_VERSION__}</span></div>
          <Tagline className="start-tagline" text="Where Pokémon live wild." />
          <button className="btn start-btn" onClick={() => { Audio.init(); Audio.uiConfirm(); onStart(); }} autoFocus>
            <span>Game Start</span>
          </button>
          {fullscreenSupported() && (
            <button className="btn ghost start-fs" onClick={() => { Audio.init(); Audio.uiConfirm(); void toggleFullscreen(true); onStart(); }}>
              <Ic icon={Maximize} size={15} /> Play in fullscreen
            </button>
          )}
        </div>
      </div>
    </>
  );
}
