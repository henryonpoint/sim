# Progress

## Direction
Changed by the owner during Phase 0: a polished, stylized game look (The Sims, GTA) instead of strict realism. Light stays physical; surfaces are cleaner and colors richer. All of it is tuned in `STYLE` in `src/config.ts`.

## Done (Phase 0, not finished)
- One furnished cottage on a lot, built from a plain JSON document.
- Sun path for Houston, sky, bounced light, dusk, night, lamps.
- Yard: grass blades, oaks, crape myrtles, hollies, steps, walk, fence.
- Walking, door, seats, lamps, time of day, settings, performance overlay.
- `node tools/play.cjs` plays the game and fails if any of these stop working.

## Next
1. Turn GitHub Pages on (owner, once), then check the live site.
2. The core of the next phase: a top-down wall editor for each floor with an instant switch to walking through, plus a growing catalog of materials, furniture and color palettes.
3. Remaining Phase 0 work: a stretch of street, independent look review with scores.

## Known problems
- Nothing is live: the Pages step of the deployment fails until Pages is switched on.
- Frame rate has never been measured on a real graphics card. The build machine draws in software.
- WebGPU was checked at low quality only. High was looked at on WebGL 2 only. Medium and ultra are unchecked.
- A bright band runs across the lower half of the walls by day, on low and high quality. It comes from how bounced light is blended between sample points. Fix this first.
- Trees and shrubs have no lighter versions for distance beyond the far oak model.
- Unused textures (soil) are still shipped.
- Poly Haven licenses are not confirmed at the source.

## Decisions
- three.js 0.188.0, pinned.
- Exposure multiplies color only, never alpha: otherwise the output step undoes it before tone mapping.
- Furniture is replaced by rough stand-ins when bounced light is baked, to keep re-lighting cheap.
- Lawn bounce light is less green than the lawn, so rooms stay neutral.
