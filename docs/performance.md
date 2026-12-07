# Memory & performance

How PokeWorld keeps its browser footprint and battery use down. USER RULING 2026-12-03: game UX, moves and
Pokémon counts are fixed — every saving here comes from how things are stored and drawn, not from what is shown.

## Where the memory was (measured 2026-12-03, M1 Pro, retina, 1024×768 pane)

| Bucket | Before | After |
|---|---|---|
| Sprite sheets on the GPU, level 4 | 122–129 MB (70–73 sheets) | ~23 MB (65 sheets) |
| Sprite sheets on the GPU, menu reef | 85 MB | ~20 MB |
| CPU copies of sheets | 23–57 MB until first upload | ~0 |
| Framebuffer | dpr 2 × 4-sample MSAA ≈ 108 MB (≈210 MB full-window) | dpr 1.5, no MSAA ≈ 14 MB (≈27 MB) |

## Sprite sheets: palette-indexed textures (`src/render/pokemon/spriteBake.ts`, `sprites.ts`)

Showdown GIFs are palette art. Every frame is still baked at native resolution into one sheet per species,
but the sheet stores a **palette index per texel** (1 byte; 2 bytes for the ~30 sheets with more than 256
colours) plus a 256-wide RGBA colour table. The shader (`SHEET_GLSL`, shared by the reef and sky sprite
layers) looks each of the four nearest texels up in the table and blends them with the bilinear weights —
exactly what `LinearFilter` did on the old RGBA sheet, so the picture is pixel-identical at a quarter of the
bytes. The table is an sRGB texture, so the blend happens in linear light like the hardware filter did.

Decoding runs in a small **Worker pool** (`spriteWorker.ts`; synchronous fallback where Workers are missing),
so a level's prepare no longer stalls the main thread. Once a sheet is uploaded its typed array is dropped
(`releaseOnUpload`); the compressed GIF (a few KB) is kept so a sheet can be rebaked after a context loss or
when a new renderer mounts (`bindTextureUploader`).

## Sprite sheets: loaded when needed (`GameSession.prepare`, `ensureSheets`)

A level preloads the sheets of what the reef shows from the start plus the everyday sky
(`SKY_COMMON_SPECIES_IDS`). The bosses (5–9 MB each) load when their wave rises (`unleashWave`), the sky
legendaries (5–10 MB each) when one is on its way, and a legendary's sheet is released when it leaves
(`legendaryVanish`), unless it is a mount or party member. `ensureSheets` runs once a second in play and in
the menu reef: any Pokémon alive in the reef or the sky without a sheet gets one loading, so nothing swims
invisible after a resume or a late arrival.

## Pixels: resolution, multisampling, adaptation (`src/render/Scene.tsx`)

- `DPR_MAX = 1.5`: the canvas never renders above 1.5 device pixels per CSS pixel (56% of the pixels of
  dpr 2; retina text and pixel art stop gaining past this).
- MSAA only on 1× displays: it smooths geometry edges (kelp, coral), which 1.5× already handles, and a
  4-sample retina framebuffer was the single largest allocation in the page.
- `AdaptiveDpr`: averaged over a second, two slow seconds (> 1/45 s per frame) step the resolution down
  (1.5 → 1.25 → 1) and six comfortable seconds (< 1/58 s) step it back up. Works in every browser, so a
  throttled or hot GPU sheds pixels rather than frames.

## Battery saver (`src/render/power.ts`, Settings → Battery saver)

`auto` (default) switches on while the device is discharging at or under 30% (Chrome's battery API; where
the API is missing only `AdaptiveDpr` adapts), `on` / `off` force it. Active, it means: 1× resolution, a
30 fps render cap (`FrameCap`: the canvas renders on demand, the simulation still steps by real time), a
`low-power` WebGL context (a dual-GPU laptop keeps its discrete chip asleep), and Auto graphics quality one
tier down (a chosen tier is the player's call and stays).

## Things checked and left alone

- Move lights are a fixed count per tier (4 / 2 / 0) and only change intensity — no shader recompiles.
- HUD writes are event-driven or diffed (`syncChestHud`, berries, fps once a second).
- Frame dedupe / trimming of sprite sheets saves under 1% — not worth the complexity.
- Instanced buffers (balls, health bars, motes, damage numbers) are a few hundred KB in all.
