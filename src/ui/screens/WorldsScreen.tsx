/**
 * The dashboard: pick a world. Sea World is live; Forest World and Volcanic Island
 * are on the horizon. Header carries the account chip, a Home door back to the landing page, the
 * leaderboard door and the account button (Home replaced Fullscreen here, USER FEEDBACK 2026-12-16;
 * fullscreen stays on the landing's icon row, the level picker and the F hotkey).
 */
import { OceanBackdrop, Panel, Avatar } from '../components/common';
import { ownAvatar } from '@/net/sync';
import { useStore } from '@/state/store';
import { useAuth } from '@/state/auth';
import { getTrainer } from '@/data/trainers';
import { Audio } from '@/audio/AudioManager';
import { Ic, Home, Trophy, LogIn, LogOut, Waves, Trees, Flame } from '../components/icons';
import { WorldPainting, WORLD_ART, type WorldId } from '../art/WorldArt';
import type { CSSProperties, PointerEvent } from 'react';
import { DEEP } from '../theme';
import { DeepWindow, Head } from '../components/DeepWindow';

const WORLDS: { id: WorldId; icon: typeof Waves; name: string; blurb: string; status: 'playable' | 'comingSoon' }[] = [
  { id: 'sea', icon: Waves, name: 'Sea World', blurb: 'Four levels of living reef — schools, predators, bosses and the open sky above the waves.', status: 'playable' },
  { id: 'forest', icon: Trees, name: 'Forest World', blurb: 'Tangled canopies, river Pokémon and creatures of the undergrowth.', status: 'comingSoon' },
  { id: 'volcano', icon: Flame, name: 'Volcanic Island', blurb: 'Ash skies, lava flows and fire-forged Pokémon.', status: 'comingSoon' },
];

/** Hover parallax: --px / --py in −1…1 from the pointer's place on the card; the layers shift by depth in CSS. */
const parallax = (e: PointerEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--px', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
  e.currentTarget.style.setProperty('--py', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
};
const settle = (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.setProperty('--px', '0'); e.currentTarget.style.setProperty('--py', '0'); };

export function WorldsScreen() {
  const setScreen = useStore((s) => s.setScreen);
  const openProfile = useStore((s) => s.openProfile);
  const save = useStore((s) => s.save);
  const { status, user, offline, logout } = useAuth();
  const trainer = save.trainer ? getTrainer(save.trainer.id) : undefined;

  const grid = (
    <div className="level-grid">
      {WORLDS.map((w) => {
        const open = w.status === 'playable';
        return (
          <button key={w.id} className={`card world-card ${open ? 'clickable open' : 'locked'}`} disabled={!open}
            title={w.blurb} aria-label={`${w.name} — ${w.blurb}`} style={{ ['--wglow' as string]: WORLD_ART[w.id].glow } as CSSProperties}
            onPointerMove={open ? parallax : undefined} onPointerLeave={open ? settle : undefined}
            onClick={() => { if (!open) return; Audio.uiConfirm(); setScreen('menu'); }}>
            <WorldPainting world={w.id} />
            <span className="wcap">
              <b><Ic icon={w.icon} size={15} /> {w.name}</b>
          {DEEP && <span className="wblurb">{w.blurb}</span>}
              {open
                ? <span className="badge green">Level {save.progression.unlockedLevel} unlocked</span>
                : <span className="badge">Coming soon</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
  // Deepwater: the worlds in the window; the account line and its door sit in the footer.
  if (DEEP) return (
    <>
      <OceanBackdrop />
      <DeepWindow title="Worlds" active="worlds" onClose={() => setScreen('start')} closeLabel="Home"
        footer={<>
          <span className="dw-tip"><span>{status === 'authed' && user ? <>Signed in as <b>{user.displayName}</b>, on the Hall of Fame.</> : 'Diving as a guest: progress is kept on this device only.'}{offline ? ' Offline.' : ''}</span></span>
          {status === 'authed'
            ? <button className="btn ghost" onClick={() => { Audio.uiClick(); void logout(); setScreen('login'); }}><Ic icon={LogOut} size={12} /> Log out</button>
            : <button className="btn primary" onClick={() => { Audio.uiClick(); setScreen('login'); }}><Ic icon={LogIn} size={12} /> Sign in</button>}
        </>}>
        <section className="dw-sec">
          <Head title="Where will you explore?" note={`${WORLDS.filter((w) => w.status === 'playable').length} of ${WORLDS.length} open`} />
          {grid}
        </section>
      </DeepWindow>
    </>
  );
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner" style={{ maxWidth: 860 }}>
          <div className="row between wrap" style={{ marginBottom: 14 }}>
            <button type="button" className="row card-chip" onClick={() => { Audio.uiClick(); openProfile(null); }} title="Your trainer card">
              <Avatar avatar={ownAvatar(save)} frame={save.profile.frame} size={48} />
              <div>
                <div style={{ fontWeight: 800, fontFamily: 'var(--font-display)' }}>
                  {status === 'authed' && user ? user.displayName : trainer?.name ?? 'Trainer'}
                  {status === 'guest' && <span className="badge" style={{ marginLeft: 8 }}>Guest</span>}
                  {offline && <span className="badge gold" style={{ marginLeft: 8 }}>Offline</span>}
                </div>
                <div className="muted small">
                  {status === 'authed' && user ? `@${user.username} · on the leaderboard` : 'Local progress only'}
                </div>
              </div>
            </button>
            <div className="row">
              <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); setScreen('start'); }}><Ic icon={Home} size={15} /> Home</button>
              <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); setScreen('leaderboard'); }}><Ic icon={Trophy} size={15} /> Leaderboard</button>
              {status === 'authed'
                ? <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); void logout(); setScreen('login'); }}><Ic icon={LogOut} size={15} /> Log out</button>
                : <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); setScreen('login'); }}><Ic icon={LogIn} size={15} /> Sign in</button>}
            </div>
          </div>
          <Panel style={{ padding: 22 }}>
            <div className="eyebrow">Choose your world</div>
            <h1 className="title" style={{ fontSize: 'clamp(24px,4vw,38px)', marginBottom: 14 }}>Where will you explore?</h1>
            {grid}
          </Panel>
        </div>
      </div>
    </>
  );
}
