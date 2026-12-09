/**
 * The landing page's words, in one place: the browser title, the pitch, the guest perks and the
 * legal footer. `contact` is the PokeWorld support address behind the footer's Contact / Content removal links.
 */
export const SITE = {
  name: 'PokeWorld',
  /** The browser/tab title and social card title (USER COPY 2026-12-07). */
  title: 'PokeWorld · Free 3D Pokémon game in your browser',
  tagline: 'Where Pokémon live wild.',
  pitch: 'Dive a living reef where wild Pokémon school, hunt and hide. Catch what the mission asks for, grow your collection, and face the bosses of the deep. No install — it plays on your phone and your desktop.',
  /** Public contact for the footer's Contact and Content removal links; empty hides them. */
  contact: 'zahin.alwa@gmail.com',
  /** Shown as "Welcome, Trainer!" → the guest tab's three reassurances, PokéBonk-style. */
  perks: [
    { icon: 'zap', text: 'Play instantly, no sign-up.' },
    { icon: 'save', text: 'Your progress is saved on this device.' },
    { icon: 'trophy', text: 'Make it an account any time to join the leaderboard.' },
  ] as const,
  legal: 'Unofficial, free, non-profit fan game. Not affiliated with Nintendo, The Pokémon Company, Creatures Inc. or GAME FREAK inc.',
  /** Community links for the footer; left out until there is somewhere to send people. */
  social: {} as { discord?: string; x?: string },
  credit: { label: 'Pokémon sprites and data via PokeAPI', href: 'https://pokeapi.co/' },
  /** The builders' line at the end of the footer (USER COPY 2026-12-09): the names stand out in the display face;
   *  a name with an `href` links out. */
  builders: { lead: '3D OpenWorld fangame built by', names: [{ name: 'Zahin', href: 'https://x.com/zahinize' }, { name: 'Neha' }] as { name: string; href?: string }[] },
};
