import type { TrainerConfig } from './types';

/**
 * PokeWorld's own trainers (2026-12-21, the third-person trainer feature): three friends who arrive on one boat. Each
 * has an authored 3D model (public/models/trainers/<id>.vrm → src/render/player/trainerVrm.ts); the portrait PNG is
 * rendered from that same model (the dev `#portraits` page), so the card and the body in the water always match. `buddy` is the reef
 * species that rides the boat with them (an existing sprite sheet, shown as it ships).
 */
export const TRAINERS: TrainerConfig[] = [
  { id: 'kai', name: 'Kai', tagline: 'Saltwind Harbour · first one in the water', accent: '#f4623a', avatar: '🤿', buddy: 'totodile',
    image: '/sprites/trainers/kai.png', face: { scale: 1, x: 0, y: 0 } },
  { id: 'marin', name: 'Marin', tagline: 'Pearl Lagoon · reads the currents', accent: '#a78bfa', avatar: '🐚', buddy: 'horsea',
    image: '/sprites/trainers/marin.png', face: { scale: 1, x: 0, y: 0 } },
  { id: 'juno', name: 'Juno', tagline: "Basalt Point · the crew's navigator", accent: '#f59e0b', avatar: '🧭', buddy: 'staryu',
    image: '/sprites/trainers/juno.png', face: { scale: 1, x: 0, y: 0 } },
];

export function getTrainer(id: string | null | undefined): TrainerConfig | undefined {
  return TRAINERS.find((t) => t.id === id);
}
