/**
 * The music switch on the home screens: one tap mutes the seasonal tune (and the boss themes) and remembers it in
 * the settings. Shown only while there is a tune to switch — the Reef Festival weeks (src/data/season.ts).
 */
import { useStore } from '@/state/store';
import { Audio } from '@/audio/AudioManager';
import { seasonActive } from '@/data/season';
import { syncMenuMusic } from '@/audio/menuMusic';
import { Ic, Volume2, VolumeX } from './icons';

export function SoundToggle({ className = '' }: { className?: string }) {
  const on = useStore((s) => s.save.settings.musicEnabled);
  const setSettings = useStore((s) => s.setSettings);
  if (!seasonActive()) return null;
  const toggle = () => {
    const v = !on;
    setSettings({ musicEnabled: v });
    Audio.init(); Audio.setMusicEnabled(v);
    if (v) { Audio.uiClick(); syncMenuMusic(); }
  };
  return (
    <button className={`icon-btn ${className}`} onClick={toggle} title={on ? 'Music off' : 'Music on'} aria-label={on ? 'Turn music off' : 'Turn music on'} aria-pressed={on}>
      <Ic icon={on ? Volume2 : VolumeX} size={16} />
    </button>
  );
}
