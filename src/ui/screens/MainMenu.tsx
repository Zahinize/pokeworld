import { useStore } from '@/state/store';
import { useAuth } from '@/state/auth';
import { Ic, Home, Globe, Settings, Play, Waves, Map, BookOpen, Lightbulb } from '../components/icons';
import { getTrainer } from '@/data/trainers';
import { getLevel } from '@/data/levels';
import { OceanBackdrop, Panel, Avatar } from '../components/common';
import { deriveCounts, ownAvatar } from '@/net/sync';
import { Wordmark } from '../components/Wordmark';
import { SoundToggle } from '../components/SoundToggle';
import { nextLevelId } from '@/state/nextLevel';
import { Audio } from '@/audio/AudioManager';
import { DEEP } from '../theme';
import { DeepWindow, Dial, Head } from '../components/DeepWindow';
import { TrainerStage } from '../components/TrainerStage';
import { WorldPainting } from '../art/WorldArt';
import { LEVELS } from '@/data/levels';
import { DEX_SIZE } from '@/data/species';
import { fmtTime } from '../components/common';
import { Check, Lock, ChevronRight } from '../components/icons';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'];

export function MainMenu({ onPlay, onResume }: { onPlay: (levelId: number) => void; onResume: () => void }) {
  const save = useStore((s) => s.save);
  const setScreen = useStore((s) => s.setScreen);
  const openProfile = useStore((s) => s.openProfile);
  const loadStatus = useStore((s) => s.loadStatus);
  const trainer = getTrainer(save.trainer?.id);
  const { status, user } = useAuth();
  // the account's name on the card (the avatar is one of the three divers, the trainer is whoever signed in); guests go by the avatar
  const name = status === 'authed' && user ? user.displayName : trainer?.name ?? 'Trainer';
  const run = save.currentRun;
  const caughtSpecies = deriveCounts(save).distinctSpecies; // distinct species: a shiny form is the same species (USER FEEDBACK 2026-12-13: "110 / 103")
  const { id: nextLevel, worldDone } = nextLevelId(save);
  if (DEEP) {
    // The Deepwater preview (USER REQUEST 2026-12-25): the same doors, in the window. The dive owns the main column
    // (the world's painting in a double frame), three brass dials read the lifetime figures, the four levels are the
    // legs of a voyage, and the trainer's own diver stands past the window's right edge.
    const live = run && run.total > 0 ? run : null;
    const level = getLevel(live ? live.levelId : nextLevel);
    const playable = LEVELS.filter((l) => l.status === 'playable');
    const cleared = save.progression.completedLevels;
    return (
      <>
        <OceanBackdrop />
        <DeepWindow title="Sea World" icon={Waves} active="menu" onClose={() => setScreen('start')} closeLabel="Home"
          art={trainer ? <TrainerStage picked={trainer.id} ids={[trainer.id]} className="dw-diver" fov={31} /> : undefined}
          footer={<>
            <span className="dw-tip"><Ic icon={Lightbulb} size={13} /><span><b className="tag">Tip</b> Explore the reef, observe the ecosystem, catch what the mission asks for.</span></span>
            <span className="dw-foot-right">{loadStatus === 'recovered' && <span className="badge gold">Save recovered</span>}<SoundToggle /></span>
          </>}>
          <section className="dw-dive">
            <WorldPainting world="sea" />
            <div className="dw-dive-body">
              <div className="dw-label">{live ? 'Dive in progress' : worldDone ? 'World complete' : 'Next dive'}</div>
              <h2 className="dw-display">{level.subtitle}</h2>
              <div className="dw-sub dw-it">Sea World, Level {ROMAN[level.id - 1] ?? level.id}</div>
              {live && (
                <div className="dw-meter" role="progressbar" aria-valuemin={0} aria-valuemax={live.total} aria-valuenow={live.caught}>
                  <span><b>{live.caught}</b> of {live.total} mission catches</span>
                  <i><em style={{ width: `${Math.max(1.5, Math.round((live.caught / live.total) * 100))}%` }} /></i>
                </div>
              )}
              <div className="dw-actions">
                {live
                  ? <button className="btn primary big" onClick={() => { Audio.uiConfirm(); onResume(); }}><Ic icon={Play} size={14} /> Resume dive</button>
                  : <button className="btn primary big" onClick={() => { Audio.uiConfirm(); onPlay(nextLevel); }}><Ic icon={Waves} size={14} /> {worldDone ? 'Replay Level 1' : 'Dive in'}</button>}
                <button className="btn ghost big" onClick={() => { Audio.uiClick(); setScreen('collection'); }}><Ic icon={BookOpen} size={14} /> Collection</button>
              </div>
            </div>
          </section>
          <section className="dw-figures" aria-label="Lifetime">
            <div className="dw-figure"><Dial value={caughtSpecies} max={DEX_SIZE} /><b>{caughtSpecies}<small>of {DEX_SIZE}</small></b><span>Species caught</span></div>
            <div className="dw-figure"><Dial value={save.stats.totalCaught} /><b>{save.stats.totalCaught.toLocaleString()}</b><span>Pokémon caught</span></div>
            <div className="dw-figure"><Dial value={cleared.length} max={playable.length} /><b>{cleared.length}<small>of {playable.length}</small></b><span>Levels cleared</span></div>
          </section>
          <section className="dw-sec">
            <Head title="The voyage" note="Best time" />
            <div className="dw-voyage">
              {playable.map((l) => {
                const open = l.id <= save.progression.unlockedLevel;
                const done = cleared.includes(l.id);
                const best = save.progression.bestTimes[String(l.id)];
                return (
                  <button key={l.id} type="button" className={`dw-leg ${done ? 'done' : open ? 'now' : ''}`} disabled={!open} onClick={() => { Audio.uiConfirm(); onPlay(l.id); }}
                    aria-label={`Level ${l.id}, ${l.subtitle}: ${done ? 'cleared' : open ? 'open' : 'locked'}`}>
                    <span className="seal"><Ic icon={done ? Check : open ? ChevronRight : Lock} size={12} /></span>
                    <span className="num">{ROMAN[l.id - 1] ?? l.id}</span>
                    <span className="t">{l.subtitle}</span>
                    <span className="v">{best ? <><i>best</i>{fmtTime(best)}</> : done ? 'Cleared' : open ? <i>Open water</i> : <i>Uncharted</i>}</span>
                  </button>
                );
              })}
            </div>
          </section>
        </DeepWindow>
      </>
    );
  }
  return (
    <>
      <OceanBackdrop />
      <div className="screen">
        <div className="screen-inner" style={{ maxWidth: 760 }}>
          <div className="center" style={{ marginBottom: 26 }}>
            <Wordmark beta tagline="Where Pokémon live wild" />
          </div>
          <Panel style={{ padding: 22 }}>
            {/* the trainer chip and the Home / Worlds / Settings row sit centred, on one line or two (USER RULING 2026-12-08) */}
            <div className="row wrap" style={{ marginBottom: 14, justifyContent: 'center' }}>
              <button type="button" className="row card-chip" onClick={() => { Audio.uiClick(); openProfile(null); }} title="Your trainer card">
                <Avatar avatar={ownAvatar(save)} frame={save.profile.frame} size={48} />
                <div>
                  <div style={{ fontWeight: 800, fontFamily: 'var(--font-display)' }}>{name}{status === 'guest' && <span className="badge" style={{ marginLeft: 8 }}>Guest</span>}</div>
                  <div className="muted small">{caughtSpecies} species caught · {save.stats.totalCaught} total · Level {save.progression.unlockedLevel} unlocked</div>
                </div>
              </button>
              <div className="row menu-nav">
                {loadStatus === 'recovered' && <span className="badge gold">Save recovered</span>}
                <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); setScreen('start'); }}><Ic icon={Home} size={15} /> Home</button>
                <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); setScreen('worlds'); }}><Ic icon={Globe} size={15} /> Worlds</button>
                <button className="btn ghost" style={{ minHeight: 38 }} onClick={() => { Audio.uiClick(); setScreen('settings'); }}><Ic icon={Settings} size={15} /> Settings</button>
                <SoundToggle className="menu-sound" />
              </div>
            </div>
            <div className="menu-list">
              {/* a resumable run owns the spotlight: the start button would duplicate it (Choose Level covers the rest) */}
              {run && run.total > 0 ? (
                <button className="btn primary big block" onClick={() => { Audio.uiConfirm(); onResume(); }}>
                  <Ic icon={Play} size={16} /> Resume {getLevel(run.levelId).title} <span className="badge" style={{ marginLeft: 6, color: '#fff', background: 'rgba(0,0,0,.22)', borderColor: 'transparent' }}>{run.caught} / {run.total}</span>
                </button>
              ) : (
                <button className="btn primary big block" onClick={() => { Audio.uiConfirm(); onPlay(nextLevel); }}>
                  <Ic icon={Waves} size={16} /> Sea World · {worldDone ? 'Replay Level 1' : `Level ${nextLevel}`}
                </button>
              )}
              <div className="row" style={{ gap: 10 }}>
                <button className="btn ghost block" onClick={() => { Audio.uiClick(); setScreen('levels'); }}><Ic icon={Map} size={15} /> Choose Level</button>
                <button className="btn ghost block" onClick={() => { Audio.uiClick(); setScreen('collection'); }}><Ic icon={BookOpen} size={15} /> Collection</button>
              </div>
            </div>
          </Panel>
          <p className="center small" style={{ marginTop: 14, color: '#fff', textShadow: '0 1px 2px rgba(0,0,0,.55)' }}><b className="tip-tag"><Ic icon={Lightbulb} size={13} /> Tip:</b> Explore the reef · observe the ecosystem · catch what the mission asks for. The reef never behaves the same way twice.</p>
        </div>
      </div>
    </>
  );
}
