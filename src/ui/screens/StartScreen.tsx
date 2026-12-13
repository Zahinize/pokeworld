/**
 * The landing page: the wordmark and pitch on the left, the welcome card on the right, the live reef
 * behind both (the attract-mode Scene mounts in App). One click from here is a dive. `?og` strips the
 * page down to the wordmark for the social-card screenshot.
 */
import { useState } from 'react';
import { OceanBackdrop, Tagline } from '../components/common';
import { Wordmark } from '../components/Wordmark';
import { AuthCard } from '../components/AuthCard';
import { WhatsNew } from '../components/WhatsNew';
import { FullscreenButton } from '../components/FullscreenButton';
import { SoundToggle } from '../components/SoundToggle';
import { Ic, Settings } from '../components/icons';
import { useStore } from '@/state/store';
import { Audio } from '@/audio/AudioManager';
import { SITE } from '@/data/site';
import { seasonActive } from '@/data/season';

const OG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('og');

export function StartScreen({ onPlay, onResume }: { onPlay: (levelId: number) => void; onResume: () => void }) {
  const [news, setNews] = useState(false);
  const setScreen = useStore((s) => s.setScreen);
  return (
    <>
      <OceanBackdrop />
      <div className={`landing-scrim ${seasonActive() ? 'festive' : ''}`} aria-hidden />
      <div className={`screen landing ${OG ? 'og' : ''}`}>
        <div className="landing-top">
          <SoundToggle />
          <FullscreenButton variant="icon" />
          <button className="icon-btn" title="Settings" aria-label="Settings" onClick={() => { Audio.uiClick(); setScreen('settings', 'start'); }}><Ic icon={Settings} size={16} /></button>
        </div>
        <div className="screen-inner landing-inner">
          <section className="landing-hero">
            <Wordmark className="start-logo" beta onBeta={() => setNews(true)} />
            <Tagline className="start-tagline" text={SITE.tagline} />
            <p className="landing-pitch"><strong>{SITE.pitch}</strong></p>
          </section>
          <AuthCard mode="landing" onPlay={onPlay} onResume={onResume} />
        </div>
        <footer className="landing-foot">
          <p>{SITE.legal}</p>
          <p className="landing-links">
            {SITE.credits.map((c, i) => (
              <span key={c.href}>{i > 0 && ' · '}<a href={c.href} target="_blank" rel="noreferrer">{c.label}</a>{c.credits && <> (<a href={c.credits} target="_blank" rel="noreferrer">artist credits</a>)</>}</span>
            ))}
            {SITE.contact && <> · <a href={`mailto:${SITE.contact}`}>Contact</a> · <a href={`mailto:${SITE.contact}?subject=Content%20removal`}>Content removal</a></>}
            {SITE.social.discord && <> · <a href={SITE.social.discord} target="_blank" rel="noreferrer">Discord</a></>}
            {SITE.social.x && <> · <a href={SITE.social.x} target="_blank" rel="noreferrer">X</a></>}
            {' · '}{SITE.builders.lead}{' '}
            {SITE.builders.names.map((b, i) => (
              <span key={b.name}>
                {i > 0 && ' and '}
                {b.href ? <a className="builder" href={b.href} target="_blank" rel="noreferrer">{b.name}</a> : <b className="builder">{b.name}</b>}
              </span>
            ))}
          </p>
        </footer>
      </div>
      {news && <WhatsNew onClose={() => setNews(false)} />}
    </>
  );
}
