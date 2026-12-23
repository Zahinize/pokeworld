/**
 * DEV only (#frames): every avatar frame at the sizes the game draws it, and the picker as a fresh trainer, a
 * trainer part of the way and a trainer with everything would see it — the review page for the frame art.
 */
import { useState } from 'react';
import { FRAME_ORDER, FRAME_RULES, emptyFrameInputs, FRAMES_DEX_SIZE, type FrameId, type FrameInputs, type ProfileAvatar } from '@/data/frames';
import { Avatar } from '../components/common';
import { FramePicker } from './ProfileScreen';

const FACES: (ProfileAvatar | null)[] = [{ kind: 'pokemon', token: 'kyogre__shiny', emotion: 'Happy' }, { kind: 'trainer', id: 'kai' }, { kind: 'pokemon', token: 'milotic', emotion: 'Normal' }, null];
const STAGES: Record<string, FrameInputs> = {
  'Fresh trainer': emptyFrameInputs(),
  'Part of the way': { completedLevels: [1, 2], kyogreCaught: 0, wailordCaught: 0, flawless: 3, shinyCaught: 7, distinctSpecies: 62, caught: [] },
  'Everything': { completedLevels: [1, 2, 3, 4], kyogreCaught: 2, wailordCaught: 1, flawless: 9, shinyCaught: 40, distinctSpecies: FRAMES_DEX_SIZE, caught: ['kyogre__shiny'] },
};

export function FrameGallery() {
  const [face, setFace] = useState(0);
  const [stage, setStage] = useState('Part of the way');
  const [frame, setFrame] = useState<FrameId>('driftwood');
  const [bg, setBg] = useState('#0b1b33');
  return (
    <div id="frame-gallery" style={{ position: 'fixed', inset: 0, zIndex: 9000, overflow: 'auto', background: bg, color: '#e8f2ff', padding: 24 }}>
      <div className="row wrap" style={{ gap: 8, marginBottom: 18 }}>
        <b style={{ marginRight: 8 }}>Avatar frames</b>
        {FACES.map((_, i) => <button key={i} className={`btn ghost ${face === i ? 'on' : ''}`} style={{ minHeight: 30 }} onClick={() => setFace(i)}>Face {i + 1}</button>)}
        {Object.keys(STAGES).map((k) => <button key={k} className={`btn ghost ${stage === k ? 'on' : ''}`} style={{ minHeight: 30 }} onClick={() => setStage(k)}>{k}</button>)}
        {['#0b1b33', '#16263f', '#e9eef5'].map((c) => <button key={c} className="btn ghost" style={{ minHeight: 30 }} onClick={() => setBg(c)}>{c}</button>)}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 18, marginBottom: 28 }}>
        {FRAME_ORDER.map((id) => (
          <div key={id} data-frame={id} style={{ display: 'grid', justifyItems: 'center', gap: 12, padding: '26px 8px 14px', borderRadius: 16, background: 'rgba(255,255,255,.04)' }}>
            <Avatar avatar={FACES[face]} frame={id} size={132} />
            <div style={{ fontWeight: 800, marginTop: 8 }}>{FRAME_RULES[id].label}</div>
            <div className="row" style={{ gap: 14, alignItems: 'center' }}>
              <Avatar avatar={FACES[face]} frame={id} size={52} /><Avatar avatar={FACES[face]} frame={id} size={42} /><Avatar avatar={FACES[face]} frame={id} size={32} /><Avatar avatar={FACES[face]} frame={id} size={28} /><Avatar avatar={FACES[face]} frame={id} size={22} />
            </div>
          </div>
        ))}
      </div>
      <div style={{ maxWidth: 1000 }}>
        <FramePicker avatar={FACES[face]} current={frame} inputs={STAGES[stage]} onPick={setFrame} />
      </div>
    </div>
  );
}
