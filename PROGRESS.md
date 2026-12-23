# Progress

## Direction
Changed by the owner during Phase 0: a polished, stylized game look (The Sims, GTA) instead of strict realism. Light stays physical; surfaces are cleaner and colors richer. All of it is tuned in `STYLE` in `src/config.ts`.

## Scope the owner has asked for
- Homes of every style and size: small cottages, modern, Italian villas, giant houses.
- Tall buildings, up to skyscrapers with working elevators.
- Driveways, landscaping, streets and street lamps, all editable.
- A generated neighborhood, so not everything is made by hand. Any home in it can be opened and edited.
- Describe a building in words and have it built.

What this means for the editor:
- Generated and described buildings must produce the same building document the editor edits. No fake shells.
- Any number of floors from the start, with floors that can repeat, so a tower is not hundreds of separate copies.
- Curved walls and arches, flat and low hip roofs, columns and balconies are needed for villas and modern homes.
- Streets, driveways and planting belong to a neighborhood document that holds many lots.
- Distant buildings need lighter versions.
- Open question: describing in free words needs an AI service, and the site is static with no server. Decide how to reach one before building it.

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
- Trees and shrubs have no lighter versions for distance beyond the far oak model.
- Unused textures (soil) are still shipped.

## Decisions
- three.js 0.188.0, pinned.
- Exposure multiplies color only, never alpha: otherwise the output step undoes it before tone mapping.
- Anything seen by the light captures is built from small triangles. One giant ground sheet shone through walls and lit the lower half of every room.
- Light captures have their own sun with one fixed shadow map; the player's sun shadows follow the camera.
- Furniture is replaced by rough stand-ins when bounced light is baked, to keep re-lighting cheap.
- Lawn bounce light is less green than the lawn, so rooms stay neutral.
