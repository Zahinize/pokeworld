/**
 * The Deepwater system sheet (DEV, theme preview — USER REQUEST 2026-12-25): the palette, the lettering, the plates,
 * the ornament and the instruments on one page, so the system can be judged apart from the pages built with it.
 * Open with `?theme=deepwater#system`.
 */
import { Ic, Waves, Globe, Trophy, Play, BookOpen, LogIn } from '../components/icons';
import { CompassRose, Rule, Head, Dial, Frame } from '../components/DeepWindow';

const INK: [string, string, string][] = [
  ['Abyss', '#060c0e', 'the scrim'], ['Ink', '#0d181b', 'the window'], ['Tile', '#132328', 'tiles'],
  ['Raised', '#1a2f35', 'raised, hover'], ['Ivory', '#f2ebdc', 'lettering'], ['Sage', '#a7b2ac', 'quiet text'],
];
const BRASS: [string, string, string][] = [
  ['Brass light', '#f9e7b4', 'highlight'], ['Brass', '#dcae52', 'the accent'], ['Brass deep', '#8f6522', 'shade'],
  ['Foil', 'linear-gradient(135deg,#f9e7b4,#e6bd62 28%,#c8963a 56%,#f0d48c 78%,#a2742a)', 'rules, marks'],
  ['Kelp', '#7ed0a4', 'state: done'], ['Coral', '#e97a6c', 'state: error'],
];

export default function DeepSpecimen() {
  return (
    <div className="dw-sheet-stage">
      <div className="dw-sheet">
        <Frame />
        <header className="dw-bar"><CompassRose /><h1 className="dw-title">Deepwater</h1><Rule className="long" /><span className="dw-note">PokeWorld · design system · preview</span></header>

        <div className="grid">
          <section>
            <Head title="Ink and ivory" />
            <div className="swatches" style={{ marginTop: 12 }}>{INK.map(([n, c, u]) => <div key={n} className="sw"><i style={{ background: c }} /><b>{n}</b><span>{c}<br />{u}</span></div>)}</div>
          </section>
          <section>
            <Head title="Brass, the one accent" />
            <div className="swatches" style={{ marginTop: 12 }}>{BRASS.map(([n, c, u]) => <div key={n} className="sw"><i style={{ background: c }} /><b>{n}</b><span>{c.startsWith('#') ? c : 'gradient'}<br />{u}</span></div>)}</div>
          </section>

          <section>
            <Head title="Lettering" />
            <div className="type" style={{ marginTop: 6 }}>
              <div><small>Display · Fraunces 600 · 40</small><span className="dw-display" style={{ fontSize: 34 }}>The Sunlit Shallows</span></div>
              <div><small>Window title · 24</small><span className="dw-title">Hall of Fame</span></div>
              <div><small>Section · 17</small><span className="dw-h">Level records</span></div>
              <div><small>Quiet line · italic 15</small><span className="dw-it" style={{ fontSize: 15.5 }}>Sea World, Level I</span></div>
              <div><small>Figure · serif 27</small><span style={{ font: '600 27px var(--dw-serif)', color: 'var(--dw-ivory)' }}>112,766</span></div>
              <div><small>Label · Outfit 600 · 10 caps</small><span className="dw-label">Dive in progress</span></div>
              <div><small>Body · Outfit 13</small><span>Swim over berries to pick them up, then eat one when its moment comes.</span></div>
            </div>
          </section>
          <section>
            <Head title="Plates" />
            <div className="line" style={{ marginTop: 14 }}>
              <button className="btn primary big"><Ic icon={Play} size={14} /> Resume dive</button>
              <button className="btn ghost big"><Ic icon={BookOpen} size={14} /> Collection</button>
            </div>
            <div className="line" style={{ marginTop: 12 }}>
              <button className="btn primary"><Ic icon={LogIn} size={12} /> Sign in</button>
              <button className="btn ghost">Choose avatar</button>
              <button className="btn ghost on">Choose frame</button>
              <span className="badge gold">Primal diver</span><span className="badge">Guest</span><span className="badge green">Cleared</span>
            </div>
            <div style={{ marginTop: 22 }}><Head title="Ornament" /></div>
            <div className="line" style={{ marginTop: 14, gap: 22 }}>
              <CompassRose size={44} />
              <div style={{ flex: 1, display: 'grid', gap: 14 }}>
                <div style={{ display: 'flex' }}><Rule className="long" /></div>
                <div className="dw-rows"><div className="dw-row"><span>Damage dealt</span><b>112,766</b></div><div className="dw-row"><span>Knock-outs</span><b>519</b></div></div>
              </div>
            </div>
          </section>

          <section>
            <Head title="Navigation" />
            <div className="line" style={{ marginTop: 14, alignItems: 'flex-start', gap: 26 }}>
              <div className="rail-demo">
                <button className="dw-nav on"><span className="dw-nav-ic"><Ic icon={Waves} size={14} /></span><span>Sea World</span></button>
                <button className="dw-nav"><span className="dw-nav-ic"><Ic icon={Globe} size={14} /></span><span>Worlds</span></button>
                <button className="dw-nav"><span className="dw-nav-ic"><Ic icon={Trophy} size={14} /></span><span>Hall of Fame</span></button>
              </div>
              <div className="dw-chips"><button className="dw-chip on">The Sea World</button><button className="dw-chip">Level 1</button><button className="dw-chip">Level 2</button></div>
            </div>
          </section>
          <section>
            <Head title="Instruments" />
            <div className="dw-figures" style={{ marginTop: 14 }}>
              <div className="dw-figure"><Dial value={92} max={103} /><b>92<small>of 103</small></b><span>Species caught</span></div>
              <div className="dw-figure"><Dial value={1961} /><b>1,961</b><span>Pokémon caught</span></div>
              <div className="dw-figure"><Dial value={3} max={4} /><b>3<small>of 4</small></b><span>Levels cleared</span></div>
            </div>
          </section>
        </div>

        <section>
          <Head title="The five rules" />
          <div className="rules" style={{ marginTop: 12 }}>
            <div><b>Material.</b> Petrol ink lit from above, a sea chart's depth contours and a fine grain under everything. Surfaces are bevelled, never flat.</div>
            <div><b>Brass is the only accent,</b> and it is a metal: a foil on rules, plates, dials and marks. Colour comes from the art.</div>
            <div><b>Frames.</b> What matters is framed twice, with an engraved bracket in each corner and a keystone on the top edge.</div>
            <div><b>Lettering.</b> Titles, names and figures in the serif; labels in small wide capitals; label and value joined by a dotted leader.</div>
            <div><b>Plates.</b> A button is a riveted plate: brass for the one primary action, ink with a brass rule for the rest.</div>
          </div>
        </section>
      </div>
    </div>
  );
}
