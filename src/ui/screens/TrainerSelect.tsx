import { useState } from 'react';
import { TRAINERS } from '@/data/trainers';
import { useStore } from '@/state/store';
import { OceanBackdrop, Panel, TrainerAvatar } from '../components/common';
import { TrainerStage } from '../components/TrainerStage';
import { Audio } from '@/audio/AudioManager';

/** Choose your trainer: the three divers stand in a line-up (a live 3D stage); a click on a diver or on a card picks
 *  one, who steps forward and waves. (2026-12-21: PokeWorld's own trio, the body you will see in the water.) */
export function TrainerSelect({ onDone }: { onDone?: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const selectTrainer = useStore((s) => s.selectTrainer);
  const setScreen = useStore((s) => s.setScreen);
  // phones and tablets load one model, the picked one (each is ~7 MB); desktop shows the whole line-up
  const isTouch = useStore((s) => s.isTouch);
  const pick = (id: string) => { Audio.init(); Audio.uiClick(); setPicked(id); };
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner" style={{ maxWidth: 760 }}>
          <Panel className="trainer-panel">
            <div className="eyebrow">Trainer Selection</div>
            <h1 className="title" style={{ margin: '6px 0 4px' }}>Choose your Trainer</h1>
            <p className="subtitle">Three friends, one boat. Pick who dives; the other two cheer from the deck. You can change it later in Settings.</p>
            <div className="trainer-stage-wrap">
              {isTouch
                ? picked ? <TrainerStage key={picked} picked={picked} ids={[picked]} /> : <div className="trainer-stage-hint muted">Tap a trainer to meet them</div>
                : <TrainerStage picked={picked} onPick={pick} />}
            </div>
            <div className="trainer-grid">
              {TRAINERS.map((t) => (
                <button key={t.id} className={`card clickable trainer-card ${picked === t.id ? 'selected' : ''}`} onClick={() => pick(t.id)} aria-pressed={picked === t.id}
                  style={picked === t.id ? { borderColor: t.accent, boxShadow: `0 0 0 3px ${t.accent}33` } : undefined}>
                  <TrainerAvatar trainer={t} style={{ borderColor: picked === t.id ? t.accent : undefined }} />
                  <div className="trainer-name" style={picked === t.id ? { color: t.accent } : undefined}>{t.name}</div>
                  <div className="muted small" style={{ marginTop: 4 }}>{t.tagline}</div>
                </button>
              ))}
            </div>
            <div className="row trainer-foot" style={{ justifyContent: 'flex-end' }}>
              <button className="btn primary big" disabled={!picked} onClick={() => { if (!picked) return; Audio.uiConfirm(); selectTrainer(picked); if (onDone) onDone(); else setScreen('menu'); }}>Continue →</button>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
