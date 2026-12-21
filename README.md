# PokeWorld — Sea Reef

Where Pokémon live wild: explore a procedurally generated underwater reef, observe schools, guardians,
predators and gentle giants behaving naturally, and catch the Pokémon your mission asks for — before the ecosystem gets
there first. Every Pokémon fights with two real moves; from Level 3 you bring a party of your own caught Pokémon,
duel wild ones to weaken them, and face the bosses of the deep. React + React Three Fiber + Three.js, no heavyweight
game engine.

**The Sea World (4 levels):** 1 · Sunlit Shallows → 2 · Dusk Reef → 3 · Night Reef (companions unlock; boss:
Dondozo + Tatsugiri) → 4 · Deep Trench (bosses: Wailord, then Kyogre). Defeat Kyogre to complete the world.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production bundle in dist/
```

## Controls

The first dive opens a plain-language **How to Play** card (seven short steps — swim, throw, pause, berries, the treasure chest, its loot, mission & collection — with the hotkeys shown as key chips; touch devices read the same steps with their gestures). The full key legend below also lives in the pause menu.

| Desktop | |
| --- | --- |
| `W A S D` / arrows | swim (you swim where you look) |
| Mouse | look · **left click** throws the selected ball · **right click** cycles balls (levels 1–2) |
| `Shift` | swim faster |
| `Space` / `Ctrl` (or `X`) | swim up / down |
| `1–4` | select Poké / Great / Ultra / Master Ball (or right-click to cycle) |
| `E` | lure (15 s, nearby Pokémon circle you) — one use every 5 minutes |
| **Right click** | quick attack (levels 3–4): fires the best ready companion move at your crosshair |
| `5` `6` · `7` `8` | specific companion moves, slot 1 · slot 2 (levels 3–4) — same aiming as a ball |
| `Tab` | mission details · `C` collection · `P` / `Esc` pause |

Touch: left stick swims, drag anywhere to look, the Poké Ball circle on the right aims and throws (tap = quick throw), the centre Poké Ball button switches balls; vertical swim and sprint are automatic.

## Deploy (Vercel)

PokeWorld is a fully static single-page app — **no backend and no environment variables**. Player saves live in the
browser's localStorage; Pokémon base stats come from the public PokeAPI (fetched client-side, cached in localStorage,
with embedded fallback stats if it is unreachable). All sprites and trainer portraits are vendored under
`public/sprites/`, so the game does not depend on any third-party image host. The leaderboard's Pokémon faces are
PMD Sprite Collab portraits (CC BY-NC 4.0) vendored under `public/portraits/` by `npm run portraits`, with the
artists listed in `public/portraits/CREDITS.md`. Trainer cards (`/api/profile`) and the frame rules in `src/data/frames.ts` are shared by the
client and the API, so that file must stay free of `@/` imports. The world-picker paintings (`src/ui/art/WorldArt.tsx`) are hand-drawn SVG scenes
with PokeAPI's Dream World vector art for the Pokémon, vendored under `public/sprites/dream/` by `npm run art:worlds`.

1. Push the repository to GitHub and import it at [vercel.com/new](https://vercel.com/new).
2. Vercel auto-detects Vite; the included [`vercel.json`](vercel.json) pins the settings and adds cache headers:

   | Setting | Value |
   | --- | --- |
   | Framework preset | Vite |
   | Build command | `npm run build` |
   | Output directory | `dist` |
   | Install command | `npm install` |
   | Node.js version | 18 or newer |

3. Deploy. No rewrites are needed (all screens are in-app state, not URL routes).
4. Analytics: `index.html` carries the Google tag (container `GTM-M5GFDZJR`) first in `<head>`; the dev server strips it
   (`googleTag` in `vite.config.ts`), so only the built site reports visits. Change the id in `index.html` only.

### Accounts & leaderboard (serverless API)

The `api/` folder holds Vercel Node functions for signup/login, stats sync and the
leaderboard. User data is stored as JSON documents — plain files under `data/` in local
dev, **Vercel Blob** in production.

The client derives a full stats snapshot from its local save (`src/net/sync.ts`) and POSTs
it after every catch (throttled), level clear and dive result; the server merges rather than
replaces, so stats never regress (`api/stats.ts`: counters take max, completed levels union,
best times and the per-level "fewest balls" record take min with 0 meaning unset). `api/leaderboard.ts` ranks the top 20 per board:

The same post carries the **cloud save**: the client's whole save, stored per account in its own
HMAC-keyed document (`api/_lib/cloudSave.ts`, `data/saves/` in dev) and handed back by login and
`/api/auth/me`. A device that has never played as that trainer adopts it; otherwise the copy further
along wins (levels cleared, then catches — `src/persistence/progress.ts`), and only between level copies
does the later local write win. So a login on any device resumes the journey, and a fresh device's empty
save can never roll it back. Settings stay per device. Every save change syncs: milestones (a clear, a dive
result, a trainer pick) and the page-hide flush at once, the rest on a 15 s throttle.

- **Global** — Top Catchers, Level Completion, Kyogre and Wailord Catchers, Shiny Hunters,
  Species Collectors.
- **Per level (L1–L4)** — one board per skill: Fastest Dive (speed), Fewest Balls
  (precision), Flawless Clears (survival: no lifeline lost), Biggest Haul (exploration:
  catches in one dive, wipes included).

The dive tallies live on `GameSession.run`, are saved with the resumable run (so a resumed dive
keeps its clock and counts) and are folded into `save.progression.levels` / `save.stats` by
`recordRunResult` when the dive ends. One-time setup on the Vercel dashboard:

1. **Storage → Create Database → Blob** on this project and connect it to Production.
   Modern stores connect via OIDC: Vercel injects `BLOB_STORE_ID` and the runtime
   provides `VERCEL_OIDC_TOKEN` — no read-write token needed (a classic
   `BLOB_READ_WRITE_TOKEN` also works if you prefer one). All documents are written
   with `access: 'private'` — they are never publicly fetchable.
2. **Settings → Environment Variables**: add `SESSION_SECRET` = 32+ random characters
   (e.g. `openssl rand -hex 32`). This signs session cookies AND derives the unguessable
   blob keys for user documents — never rotate it casually (existing sessions and doc
   keys derive from it).
3. Redeploy (env/storage connections only apply to new deployments). Verify: sign up in
   the deployed app, then check Storage → Blob — user files appear as
   `users/<64-hex>.json` (never a guessable username), and the session cookie is
   `HttpOnly; Secure; SameSite=Lax`.
4. **Sign in with Google** (optional; the card has no Google button until this is set). In Google
   Cloud → APIs & Services → Credentials create an *OAuth client ID* of type *Web application* with
   the authorized JavaScript origins `https://getpokeworld.app`, `http://localhost:5173` and
   `http://localhost` (no redirect URIs: the button uses a popup), publish the consent screen
   (External, non-sensitive scopes only — no verification needed), then add
   `VITE_GOOGLE_CLIENT_ID` = the client id (…`.apps.googleusercontent.com`) to the environment
   variables (Production + Preview) and redeploy. Locally put it in `.env.local` (see
   `.env.example`). No client secret is involved: the page gets an ID token from Google, and
   `api/auth/google.ts` verifies it against Google's public keys (`api/_lib/google.ts`, no
   dependency). A linked Google account signs straight in; a new one picks a trainer name first
   (a ten-minute signed ticket carries the verified identity between the two calls), gets an
   account with no password (`passwordHash: ''` — the password form refuses it with a hint) and a
   `gidx/<64-hex>.json` link from the Google subject to the trainer name.

Local dev needs nothing: `npm run dev` serves `/api/*` through a Vite middleware and
writes JSON files to `./data` (gitignored). `npm run check:api` runs the API test suite.

Any other static host (Netlify, Cloudflare Pages, GitHub Pages, an S3 bucket) works the same way: build, then serve `dist/`.

## Combat & companions (levels 3–4)

- Every species has **two moves** (≥1 damage, never 2 utility) driven by normalized PokeAPI stats; predators hunt
  with their kits, wild Pokémon retaliate — against predators *and* against you after a failed catch. Guardians fight
  for their schools, and a school that loses its guardian takes revenge as a group.
- **You have HP.** Provoke the wrong Pokémon and you'll pay for it; at 0 HP you recover for 5 s and wake at a random
  safe spot in the reef. No progress is ever lost.
- **Party of 6, two swimming ahead of you** (back sprites and all). Aim with the crosshair and fire their moves like
  a Poké Ball; the first hit locks a 1v1 duel with automatic exchanges on real cooldowns. A wild your team KOs is
  **caught automatically** — straight into your collection, with mission credit if it's a target. Guardians strike
  back at trainers who catch their group members, so stay alert.
- **Bosses** (Dondozo + Tatsugiri, Wailord, Kyogre) exist only in the boss fights that end levels 3–4 — they never
  swim the reef as ordinary spawns, and Poké Balls glance off them. Defeat one with your companions' moves and it
  joins your collection as a trophy — usable as a companion in future dives. If a boss wipes your whole party,
  you're defeated (restart or pick another level). Full design: [docs/moves-combat-design.md](docs/moves-combat-design.md).

## Verification

```bash
npm run check   # data checks: move kits, stat normalization, damage-formula clamps
npm run sim     # headless ecosystem sim: balance targets, boss flows, perf budget (ms/step)
```

## Architecture

```
src/
  data/           species roster (role matrix), behavior groups, balls, damage table, trainers, levels/1–5
  engine/
    rng.ts         seeded PRNG (every dive has a reproducible seed)
    world/         zones + terrain heightfield, day/night lighting model, Ecosystem (entity lifecycle, LOD AI, HP)
    ai/            steering helpers + data-driven behavior systems (schooling/boids, guardians, predators, curious,
                   bottom dwellers, defensive, gentle giants, drifters) — no rendering code
    sim/           damage formula, move execution (projectiles/cooldowns/effects), catching, missions, balls, duels
    ecosystem/     seeded level generator → groups, spawns, obstacles, mission objectives
    sim/           catching rules, ball physics, mission state
    player/        swimming controller (inertia, damping, sway)
    GameSession.ts orchestrates a level: sim ↔ store ↔ audio, lure, restoration, reinforcement, completion
  pokeapi/        PokeAPI client with persistent cache + deterministic HP normalisation (offline fallback stats)
  persistence/    save schema (versioned), migration/recovery, storage adapter (localStorage today, API later)
  state/          zustand store (UI state, save mirror, HUD, toasts)
  render/         R3F: instanced billboard sprites (GIF → spritesheet, shader-animated), reef environment,
                  health bars, balls + FX, camera rig + desktop input
  ui/             screens (trainer, menu, levels, brief, complete, collection, settings), HUD, touch controls
  audio/          procedural WebAudio soundscape (drone, current, bubbles, whale calls, SFX)
```

Key design rules: AI decisions are throttled (10 / 4 / 1.5 Hz by distance), movement interpolates every frame,
mission state is event-driven, every Pokémon is one instance in a per-species `InstancedMesh`, and the only per-frame
GPU uploads are instance matrices/attributes. PokeAPI is read once, cached, and never touched per frame.

Gameplay tunables live in `src/data/gameConfig.ts`, `src/data/damageRules.ts`, `src/data/balls.ts` and the level
configs under `src/data/levels/`.
