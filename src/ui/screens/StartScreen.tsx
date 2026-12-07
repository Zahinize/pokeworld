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
import { SITE } from '@/data/site';
import { SPECIES } from '@/data/species';
import { LEVELS } from '@/data/levels';

const OG = typeof location !== 'undefined' && new URLSearchParams(location.search).has('og');

export function StartScreen({ onPlay, onResume }: { onPlay: (levelId: number) => void; onResume: () => void }) {
  const [news, setNews] = useState(false);
  const nSpecies = Object.keys(SPECIES).length;
  const nLevels = LEVELS.filter((l) => l.status === 'playable').length;
  return (
    <>
      <OceanBackdrop />
      <div className="landing-scrim" aria-hidden />
      <div className={`screen landing ${OG ? 'og' : ''}`}>
        <div className="screen-inner landing-inner">
          <section className="landing-hero">
            <Wordmark className="start-logo" beta onBeta={() => setNews(true)} />
            <Tagline className="start-tagline" text={SITE.tagline} />
            <p className="landing-pitch">{SITE.pitch}</p>
            <ul className="landing-facts" aria-label="At a glance">
              <li>{nSpecies} Pokémon</li><li>{nLevels} levels</li><li>Boss fights</li><li>Free · no install</li>
            </ul>
          </section>
          <AuthCard mode="landing" onPlay={onPlay} onResume={onResume} />
        </div>
        <footer className="landing-foot">
          <p>{SITE.legal}</p>
          <p className="landing-links">
            <a href={SITE.credit.href} target="_blank" rel="noreferrer">{SITE.credit.label}</a>
            {SITE.contact && <> · <a href={`mailto:${SITE.contact}`}>Contact</a> · <a href={`mailto:${SITE.contact}?subject=Content%20removal`}>Content removal</a></>}
          </p>
        </footer>
      </div>
      {news && <WhatsNew onClose={() => setNews(false)} />}
    </>
  );
}
