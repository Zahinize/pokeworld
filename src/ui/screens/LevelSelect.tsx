import { LEVELS, missionTotal } from '@/data/levels';
import { Ic, Lock, Play } from '../components/icons';
import { useStore } from '@/state/store';
import { OceanBackdrop, Panel, fmtTime } from '../components/common';
import { Audio } from '@/audio/AudioManager';
import { FullscreenButton } from '../components/FullscreenButton';

import { DEEP } from '../theme';
import { DeepWindow, Head } from '../components/DeepWindow';

export function LevelSelect({ onPlay, onResume }: { onPlay: (levelId: number) => void; onResume: () => void }) {
  const save = useStore((s) => s.save);
  // the level with a dive in progress resumes it (clock, catches and tallies carry on); starting over is its own, smaller button
  const run = save.currentRun && save.currentRun.total > 0 ? save.currentRun : null;
  const setScreen = useStore((s) => s.setScreen);
  const grid = (
    <div className="level-grid">
      {LEVELS.map((lv) => {
        const unlocked = lv.id <= save.progression.unlockedLevel && lv.status === 'playable';
        const done = save.progression.completedLevels.includes(lv.id);
        const best = save.progression.bestTimes[String(lv.id)];
        const resumable = run && run.levelId === lv.id && unlocked ? run : null;
        return (
          <div key={lv.id} className="level-cell">
            <button className={`card level-card ${unlocked ? 'clickable' : 'locked'}`} disabled={!unlocked} onClick={() => { Audio.uiConfirm(); if (resumable) onResume(); else onPlay(lv.id); }}>
              <div className="row between">
                <div className="level-num">{lv.id}</div>
                {resumable ? <span className="badge gold"><Ic icon={Play} size={12} /> Resume · {resumable.caught} / {resumable.total}</span> : done ? <span className="badge green">✓ Complete</span> : lv.status === 'comingSoon' ? <span className="badge">Coming soon</span> : unlocked ? <span className="badge aqua">Open</span> : <span className="badge"><Ic icon={Lock} size={12} /> Locked</span>}
              </div>
              <h3>{lv.subtitle}</h3>
              <div className="muted small">{missionTotal(lv.mission)} Pokémon required</div>
              {resumable && <div className="dim small" style={{ marginTop: 6 }}>{fmtTime(resumable.elapsed ?? 0)} on the clock{(resumable.sittings ?? 1) > 1 ? ` · ${resumable.sittings} sittings` : ''}</div>}
              {best && <div className="dim small" style={{ marginTop: 6 }}>Best {fmtTime(best)}</div>}
            </button>
            {resumable && <button className="btn ghost block" style={{ minHeight: 32, fontSize: 12.5 }} onClick={() => { Audio.uiClick(); onPlay(lv.id); }}>Start over · the saved dive is dropped</button>}
          </div>
        );
      })}
    </div>
  );
  // Deepwater: the four dives in the window.
  if (DEEP) return (
    <>
      <OceanBackdrop />
      <DeepWindow title="Levels" active="levels" onClose={() => setScreen('menu')} closeLabel="Back to the Sea World"
        footer={<><span className="dw-tip"><span>Missions stay the same. The Pokémon you meet never do.</span></span><span className="dw-foot-right"><FullscreenButton variant="icon" /></span></>}>
        <section className="dw-sec">
          <Head title="Choose a dive" note="Sea World" />
          {grid}
        </section>
      </DeepWindow>
    </>
  );
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner">
          <Panel style={{ padding: 24 }}>
            <div className="row between wrap" style={{ marginBottom: 18 }}>
              <div>
                <div className="eyebrow">Sea World</div>
                <h1 className="title">Choose a dive</h1>
                <p className="subtitle">Missions stay the same. The Pokémon you meet never do.</p>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <FullscreenButton />
                <button className="btn ghost" onClick={() => { Audio.uiClick(); setScreen('menu'); }}>← Menu</button>
              </div>
            </div>
            {grid}
          </Panel>
        </div>
      </div>
    </>
  );
}
