/**
 * Seasonal dressing of the home screens. The reef itself never changes with the calendar — a dive is a
 * dive — but the landing page and the menu reef behind it put on a show for a few weeks each year.
 * `SEASON` is resolved once at import from today's date; `?season=christmas` / `?season=none` in the URL
 * overrides it for testing and for the social-card screenshot. Node (sim/check scripts) sees the date only.
 */
export type SeasonId = 'christmas';

export interface Season {
  id: SeasonId | null;
  name: string;
  startsAt: Date;
  endsAt: Date;
}

/** Each season's window as [month, day] (1-based months), inclusive; a window may wrap the New Year. */
export const SEASON_WINDOWS: Record<SeasonId, { name: string; from: [number, number]; to: [number, number] }> = {
  christmas: { name: 'Reef Festival', from: [12, 1], to: [1, 6] },
};

function windowFor(id: SeasonId, now: Date): { startsAt: Date; endsAt: Date; active: boolean } {
  const w = SEASON_WINDOWS[id];
  const y = now.getFullYear();
  const wraps = w.from[0] > w.to[0] || (w.from[0] === w.to[0] && w.from[1] > w.to[1]);
  // the end is exclusive: the day after `to`, at midnight local time
  let startsAt = new Date(y, w.from[0] - 1, w.from[1]);
  let endsAt = new Date(wraps ? y + 1 : y, w.to[0] - 1, w.to[1] + 1);
  if (wraps && now < startsAt) { startsAt = new Date(y - 1, w.from[0] - 1, w.from[1]); endsAt = new Date(y, w.to[0] - 1, w.to[1] + 1); }
  return { startsAt, endsAt, active: now >= startsAt && now < endsAt };
}

/** The season in force at `now` (null outside every window), ignoring any URL override. */
export function seasonAt(now: Date = new Date()): Season {
  for (const id of Object.keys(SEASON_WINDOWS) as SeasonId[]) {
    const w = windowFor(id, now);
    if (w.active) return { id, name: SEASON_WINDOWS[id].name, startsAt: w.startsAt, endsAt: w.endsAt };
  }
  return { id: null, name: '', startsAt: now, endsAt: now };
}

function resolve(): Season {
  const now = new Date();
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('season') : null;
  if (q === 'none') return { id: null, name: '', startsAt: now, endsAt: now };
  if (q && q in SEASON_WINDOWS) { const id = q as SeasonId; const w = windowFor(id, now); return { id, name: SEASON_WINDOWS[id].name, startsAt: w.startsAt, endsAt: w.endsAt }; }
  return seasonAt(now);
}

export const SEASON: Season = resolve();

export const seasonActive = (id: SeasonId = 'christmas'): boolean => SEASON.id === id;
