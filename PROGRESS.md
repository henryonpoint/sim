# Progress

Live: https://henryonpoint.github.io/sim/

## Direction
Changed by the owner during Phase 0: a polished, stylized game look (The Sims, GTA) instead of strict realism. Light stays physical; surfaces are cleaner and colors richer. All of it is tuned in `STYLE` in `src/config.ts`.

## Scope the owner has asked for
- Homes of every style and size: small cottages, modern, Italian villas, giant houses.
- Tall buildings, up to skyscrapers with working elevators.
- Driveways, landscaping, streets and street lamps, all editable.
- A generated neighborhood, so not everything is made by hand. Any home in it can be opened and edited.
- Describe a building in words and have it built.
- A whole world with people living in it, and a first or third person view for the player.
- Above all: huge interiors and exteriors, built with a tool as easy as the one in The Sims.

What this means for the editor:
- Generated and described buildings must produce the same building document the editor edits. No fake shells.
- Any number of floors from the start, with floors that can repeat, so a tower is not hundreds of separate copies.
- Curved walls and arches, flat and low hip roofs, columns and balconies are needed for villas and modern homes.
- Streets, driveways and planting belong to a neighborhood document that holds many lots.
- Distant buildings need lighter versions.
- Open question: describing in free words needs an AI service, and the site is static with no server. Decide how to reach one before building it.

## People, made anew
- Bodies and faces from the CC0 VRoid models (see ASSETS.md), after the owner chose "the one with the white shirt and blue shorts"; everyday American and French hair and modern clothes instead of costumes. Skin and hair are smooth surfaces, light is soft, noses have a bridge and a tip, her waist is slimmer.
- Creator (`src/ui/You.tsx`, the shirt button): body, skin, height, build; 6 and 4 faces with 9 sliders; 23 hairstyles and 12 fronts; tops, dresses, bottoms, shoes; patterns; glasses, hats, earrings; any color for each; "Surprise me" and "Another outfit". Looks are plain data (`src/live/looks.ts`), saved with the settings; older saves carry over.
- Everybody in town is made of the same parts, mostly with natural hair colors.
- Decisions: no ink outlines, no hard shadows on people; costume hair and clothes left out. Families in the homes wait until the owner is happy with the people.
- Refined after "can we make hair more natural looking", "noses not so tiny", "something looks weird and alien, maybe cuter features" and "make girls cute and males more masculine" (pictures from the owner used for the style only). Hair is laid from real locks of the CC0 models, with a soft hairline. Her face is shorter and rounder, eyes a little closer, a soft nose, a touch of color in the cheeks (`SWEET` in `figure.ts`). His has a square jaw, longer chin, narrower eyes, fuller and lower brows and a firm nose (`STRONG`); his frame has broader shoulders, a deeper chest, a solid neck and stronger arms (`strong` in `bake.mjs`, applied to body, clothes and joints alike). Random men no longer wear hearts, dots or pinks. Collars are sewn bands, plain tops have a few drawn folds, hats are roomier.
- Two finished game characters from the owner (Mixamo) were looked at for the craft only; nothing of them is in the game or the repository. What was learned: faces have form painted in (sockets, nostrils, cheekbones, full lips in the chosen lip color: `form` in `atlas.mjs`), hair has fine strands, her eyes are a little smaller, and skin keeps its color in full sun.
- Known: hats are plain domes; hair does not move; long hair can pass through a raised shoulder; hands can poke through short pleated skirts; not tried on a real phone or graphics card.

## Done (Phase 0, not finished)
- One furnished cottage on a lot, built from a plain JSON document.
- Sun path for Houston, sky, bounced light, dusk, night, lamps.
- Yard: grass blades, oaks, crape myrtles, hollies, steps, walk, fence.
- Walking, door, seats, lamps, time of day, settings, performance overlay.
- `node tools/play.cjs` plays the game and fails if any of these stop working.

## Done (Phase 1, in progress): the wall editor
- Build mode: a plan view of each floor, flat or angled, and an instant switch to walking through.
- Rooms, walls (typed lengths), 7 doors, 8 windows, stairs with landings, extra floors, gable, hip and flat roofs, ceiling heights.
- Finishes for walls, floors, ceilings, outside and roof, with color palettes. Whole room or one wall.
- Moving walls, corners, openings, stairs and existing furniture. Undo, redo, autosave, several homes, an empty lot.
- Only what can be seen from where you stand is drawn (`src/world/sight.ts`), and a room's light is measured with only the rooms near it.
- Furnish tool: 53 pieces with pictures and search. 29 kinds are made in code (`src/catalog/furniture.ts`): beds, kitchen, bath, dining, storage, lights, rugs. Each part (wood, fabric, metal, stone) can be recolored.
- Pieces snap to walls and to each other, chairs face the table, small things ride along with what they stand on. Solid pieces stay out of walls, doorways, windows, stairs and each other; Alt overrides (`src/edit/furnish.ts`).
- Beds to lie in. A room is named after the first telling piece put in it.
- Furniture follows its house: pieces move with their wall, ceiling lamps with the ceiling, curtains with their window wall. A piece whose room becomes lawn is set on the grass; upstairs it steps into the nearest room, or is put away with a message.
- A new house gets a walk to the street, planting along the front, a colored front door, trim boards and attic vents without being asked. The walk and planting move when the house changes (`src/edit/front.ts`).
- Walls that are pulled into, or dragged across, other walls are joined there, so rooms on both sides survive (`weld` in `src/edit/plan.ts`).
- Stairs follow the ceiling height, go when the floor above goes, and refuse an edit that would run a wall through them (`src/edit/stairs.ts`).
- Doors and windows refuse a place where furniture stands, and say which piece is in the way.
- Soft contact shadows under furniture, one draw per floor (`src/catalog/contacts.ts`). Evenings are dimmer, so lamps make pools of light.
- Saving looks after itself: an edit made just before the page closes is kept, damaged homes are mended when opened, a home changed in two tabs is kept twice, and a home that could not be saved is not closed.
- Touch: tools act when the finger lifts, and two fingers only move the view. Phones show one panel at a time.
- Catalog pictures: run `tools/thumbs.js` in the page kept by `tools/page.sh`, then `python3 tools/thumbs.py`.

### Stress test: a mansion of 54 rooms on 3 floors, 162 pieces of furniture (`tests/mansion.ts`)
| | draw calls, low quality |
| --- | --- |
| Building, seen from above | 376 |
| Outside, whole house in view | 372 |
| Inside a room, doors closed | 204 |
| Inside, five rooms in line through open doors | 418 |

Measuring light adds calls while it runs; it is paced by the time it takes. One edit takes 0.2 to 0.3 s on the build machine, which is slower than a normal computer.

## Done (Phase 2, in progress): a game you can play
Asked for by the owner: faster, more cartoony, third person, doors that connect rooms, more than a building tool, natural people.
- Third person by default, camera behind the player, kept out of walls. V or the person button switches, the wheel moves it closer or back.
- A person with real proportions, a natural walk and run, sitting and lying (`src/live/body.ts`). Bodies, faces, clothes and hair are separate parts that can be mixed and recolored; since replaced, see "new people".
- Faces are drawn as cartoons on purpose (big eyes, button nose, round cheeks, a smile, chunky hair), not modelled on real ones: the owner found the realistic faces weird. They blink, and the mouth opens to talk.
- Walking is twice as fast (3.1 m/s, running 6.2).
- Doors open as you walk up and close behind you. An open door never blocks.
- A door between two rooms that stand up to 80 cm apart pulls the far room onto the shared wall and joins them. Rooms drawn within 45 cm of a wall share it. Homes saved with a door onto such a gap are mended when opened.
- Flat, matte surfaces with clean color instead of photographed relief.
- Automatic quality now really measures the frame rate. It gives up sharpness first, then effects, and remembers.
- `tools/play.cjs` and `tools/play-rooms.cjs` play all of this. `PART=live` and `PART=build` play one half each, side by side.

### Speed, same view and same sharpness, drawn in software on the build machine
| | before (high, the old automatic choice) | now (medium, the new one) |
| --- | --- | --- |
| Living room | 2917 ms, 324 draws, 6.9 M triangles | 1132 ms, 206 draws, 1.1 M |
| Front yard | 3437 ms, 235 draws, 6.8 M triangles | 1214 ms, 124 draws, 0.8 M |

Measured before the new person was added (about 14,000 triangles close up). The old choice also drew up to 2.25 times as many pixels on a sharp screen, the new one up to 1.56.

## Done (Phase 3, in progress): villas and modern homes
- Two more ready-made homes: an Italian villa (arched loggia, balcony, barrel tile, shutters, fountain, pool) and a modern home (thin slab roofs, tall glass, sliding doors, terraces, lap pool). Both are ordinary documents drawn with the editor's own functions (`tests/homes.ts`; `node tools/homes.mjs` writes them again).
- Porches, terraces, loggias and balconies are ordinary rooms with an open edge: columns, arches, railing, half wall or nothing (`src/model/outdoors.ts`, `src/build/edges.ts`). Covered or open to the sky.
- Roofs: gable, hip, flat and modern slab, a chosen overhang, separate roofs over lower floors, real barrel tiles.
- Windows and doors with round tops, fanlights and shutters; floor-to-ceiling glass; sliding doors.
- 19 pieces for outside: pools, loungers, parasol, garden seating, fire pit that can be lit, fountain, cypress, pots, hedge, garden lamps.
- `node tools/play-homes.cjs villa|modern` walks through a whole home: front steps, every room, stairs, balcony, pool edge.

## Done: a faster game
Asked for by the owner: much faster, even at a small cost in looks.
- The sun's shadows are one drawing of the lot, kept until something moves. They were drawn again every second or third frame. People bring their own shadow (`src/live/shade.ts`).
- Lamps are added up in one go. On low and medium they cast no shadows; the cones of light above and below a shade are calculated instead (`src/engine/lamps.ts`).
- Bounced light is measured in a separate, very simple copy of the house (`engine.rough`), rooms in sight first.
- Furniture of a room is drawn together while walking (`src/catalog/batches.ts`), and one by one while building.
- 19 models have about a third of their triangles (`tools/models/slim.mjs`). Trim and handles are simpler; small things far away are left out.
- `node tools/bench.cjs villa low '&webgl'` measures all this.

| Italian villa, low quality | front yard | living room | garden |
| --- | --- | --- | --- |
| Draws, before and now | 390, 239 | 235, 120 | 349, 241 |
| Thousand triangles, before and now | 971, 410 | 954, 312 | 1023, 371 |

## Done: playful building
Asked for by the owner: faster and more fun, less fuss about light.
- 17 furnished rooms to drop in (`src/content/rooms.json`). They snap to the house, share its walls and get a door by themselves; small things and sofas step aside for it. Held over an existing room, they furnish that room instead.
- A picked room can be dragged with its walls, windows and furniture, turned and copied (`src/edit/whole.ts`). One undo takes any of it back.
- 12 styles that change walls, floor, furniture and counters together, for one room or the whole home (`src/content/styles.json`, `src/edit/style.ts`).
- Things to do: cook and eat, get a snack, wash hands, bath, shower, three TV channels (`src/live/deeds.ts`, `src/catalog/shows.ts`). A new walk-in shower.
- A new room built against a long wall no longer makes furniture on that wall slide away.
- `node tools/play-whole.cjs` plays all of it. `node tools/rooms.cjs` photographs the rooms for the panel.

## Done: the neighborhood
- Maple Street: ten lots, sidewalks, street lamps that light at dusk, trees, hills, a river and a park. Walk to any home and press E; it opens where it stands, without a page reload.
- A map (button or M): visit a lot, build on it, put another home there, or let the game draw one. "Surprise me with new neighbors" redraws only homes the player never changed.
- Homes drawn from a number (`src/town/architect.ts`): furnished, 8 looks, one or two floors. They are ordinary documents, so every one can be edited; the first edit makes it the player's own.
- The open home is always at the origin in full detail. The others are light pictures of the real homes, made in a worker (`src/world/facade.ts`). `src/world/townview.ts` moves the street around the open home.
- The street is stored next to the homes (`src/town/neighborhood.ts`, IndexedDB version 2; older saves move over by themselves).
- An independent review found eight defects, among them homes lost with two tabs open. All eight are fixed; the lost-home cases have tests in `tests/town.test.ts`.
- `node tools/play-town.cjs` plays all of it.

| Low quality | draw calls | triangles |
| --- | --- | --- |
| The street and everything on it, without the open home | 27 | 268,000 |
| The same on medium and high | 31 | 440,000 |

Memory stays level over repeated visits. Moving between homes takes about 1.5 s of the game's own work, before drawing.

## Done: the city
- Forty lots on four streets: Maple Street (homes), Elm Street (brownstones and a playground), Main Street (shops) and Grand Street (offices, hotels, flats, a library, a museum). The plan is `src/model/city.ts`. Player homes and changed lots from the single street keep their place on Maple Street.
- Every building can be entered and edited. A lot nobody changed is stored only as a number (`draw:<zone>:<seed>`) and drawn again from it (`src/town/draw.ts`); the first edit makes it a normal home of the player's.
- Shops with counters, shelves and signs that can be renamed. 57 shop pieces and 5 office pieces, all made in code.
- Things to do in town: buy coffee, pastry, ice cream or popcorn, try on clothes, look at books, smell flowers, hug a toy, use the slide and the swing.
- Working elevators: call, choose a floor, ride (`src/live/elevator.ts`). In the editor: place, move, turn, resize and undo an elevator, and "Repeat this floor" for tall buildings of up to 40 floors.
- In buildings of more than 4 floors only the floors near the player are set up in full (`src/world/house.ts`).
- People walk the sidewalks, sit on benches, chat and say hello; cars drive, park and stop for people (`src/life/`).
- `?template=homes-5`, `rows-1`, `shops-3` or `downtown-2` opens one drawn lot by itself.
- Play-throughs: `tools/play-town.cjs`, `tools/play-life.cjs`, `tools/play-tower.cjs`.
- The city is stored under its own name (`city`); the old street (`town`) is only read, so a tab that still runs the old version cannot overwrite it.
- An independent review found five defects: an old tab wiping the new streets, an edit lost when two tabs changed one lot, an elevator ending on a floor that was not solid and a visit left half done when a download failed, and crowded phone tools. All five are fixed; the first four were played again with the reviewer's own steps.

| Low quality, whole city standing, the cottage open | draw calls | triangles |
| --- | --- | --- |
| Maple Street, busiest direction | 108 | 567,000 |
| Elm Street | 83 | 515,000 |
| Main Street | 95 | 568,000 |
| Grand Street | 96 | 626,000 |
| Map of the whole city | 103 | 427,000 |

With a brownstone open: up to 386 draw calls from the street. Shops: up to 351. Towers: up to 239, and up to 568 in single frames that draw the sun's shadows again (budget 500).

## Done: driving
- Walk up to any parked car and press E. W A S D to drive, Space for the handbrake (the tail slides), H for the horn, V for the view over the hood, C to paint the car or swap it for one of six kinds, E to stop and get out. On a phone: the stick, two buttons and the dashboard.
- Rapier finds the contacts (`src/drive/physics.ts`); it is downloaded (1.7 MB) only when somebody first comes near a car. Engine and tires are a simple model made to be fun. The car always stands upright on the ground under its wheels, so it cannot end up on its roof.
- Houses, fences, trees, lamps and benches stop the car. Parked cars can be nudged. Traffic keeps its distance, waits and honks. People jump aside and say something about it; nobody is ever run over (tested on every step of 90 seconds up and down a busy sidewalk).
- The car stays where it is left, also after a reload. When its owner travels by map it waits at the nearest free curb. One left in the way of traffic goes to the curb once nobody sees it. The map shows it.
- Engine, tires, horn and bumps are made in code (`src/drive/sound.ts`) and can be turned off in the settings.
- An independent review found seven faults, all fixed: invisible cars left behind, being pulled into a car after walking away, traffic driving through pushed cars, a bus thrown when swapped into a tight spot, a stuck touch stick after the map, a car left behind on going home, and a stale saved place.
- Driving takes about 0.3 ms per frame on the build machine for traffic, people and physics together (99% of frames under 1.5 ms).
- `node tools/play-drive.cjs` plays all of this.

## Done: the people of So Fashion, and looser movement
Asked for by the owner: "a bit more organic ... more people that look nice, maybe a little more cartoony ... the characters from So Fashion".
- New proportions and a new face layout, after a fifth picture from the owner ("still weird looking characters"; the picture was used for the style only). `tools/people/recast.mjs` reshapes the finished figures, joints included: a bigger head on a short neck, sloping shoulders, a compact body, short legs, big shoes, the same height as before. Faces: eyes lower, wider apart and tucked under the lid so no white shows all around, a tiny nose, a small mouth close to it, round cheeks and a short chin. Long hair is one sweep fanned out from a side part, ending in curls (`hair.mjs`, `long`). Skin is judged in the game's own daylight, not in the neutral viewer, where pale tones look fine and then wash out. Heads up close went from about 9,400 to at most 15,000 triangles.
- Second round on the same, after a sixth picture ("closer but not there yet"), measured side by side: head about 1 in 3.2 of the height (it had been 1 in 2.5), longer legs, a smaller forehead framed by hair, thick straight brows close to the eye, almond eyes with a winged lash line and darker irises. Loose hair hangs as one mass in shared waves. The puffy jacket and hems lost their sharp folds; Nia's torn waist frill is gone. All proportions are in `CAST` in `recast.mjs`.
- Smoother all over, asked for next: hair is lit as one round mass with a hint of the single locks (normals in `hair.mjs`), with fewer, wider locks on short styles; skin rolls softly from light to shade (`sculpt.mjs`, `figure.ts`); brows, lashes, iris, nostrils and lips are painted as soft shapes without single strokes.
- Faces made again after a seventh picture ("facial quality not good", "smoother features"), measured beside it: wide round cheeks and jaw, nose and mouth close under the eyes, a button nose lit by its own shape, one bold lash line with a wing, a large quiet iris with one highlight, brows as solid tapered forms, one smile line. Whole head subdivided and smoothed (ears, jaw, chin). Painted at 432 px a face instead of 320 (`faces.webp` 2.3 MB). Zadie wears clear, chunky glasses. Long hair is about 23,000 triangles up close.
- Grown anime characters, asked for next, with drawings from the owner as the measure of style only. Bodies (`recast.mjs`): a head about a seventh of the height, long legs and arms, square shoulders, a waist, smaller hands and shoes. Faces (`sculpt.mjs`, `shape.mjs`, `faces.html`): longer and narrower, one line from ear to chin, a profile with a dip at the brow, a small raised nose, lips and a chin; tall bright eyes with sharp lashes, colored lips. The skin is fitted from the outside in, or a nose that stands out is cut off. Hair (`hair.mjs`, `figure.ts`): pointed locks, streaks of light with sharp ends. Drawing (`src/live/ink.ts`): light in two steps for everybody, an ink outline for full bodies only (the figure drawn once more, from behind). From afar there is no outline.
- Folds in the clothes (`tools/people/drape.mjs`): soft rolls above cuffs and ankles, creases at elbows and knees, cloth gathered over hems, a soft sheen in `figure.ts`. Made when the people are packed, so it costs the game only triangles (outfits up close about 15,000). Straps and prints copy the movement of the cloth under them. Outfits at a distance are about 3,300 triangles; bare arms need at least 200 or they collapse. Known: braids, buns and tails are still the old hair.
- Sculpted hair (`tools/people/hair.mjs`), after a fourth picture from the owner: each style is a few dozen thick, grooved, tapered locks grown over the skull, or fat curls on a ball; braids, buns and tails stay as baked. Heads are 8% narrower (`face.wide`), brows heavier, black hair has a shine of its own.
- Faces, third pass, after three pictures of animated-film characters from the owner (used for the style only; no picture or character was copied): `tools/people/sculpt.mjs` sculpts each face from round forms melted together (skull, cheeks, chin, ball nose, sockets, lids, lips), refines the mesh there and wraps the head onto it; `tools/people/shape.mjs` holds each person's proportions, shared with the painter `faces.html`, so eyes land in their sockets. The square of painted features is smaller and sharper (320 px cells). To make them again: `pack.mjs OUT.json`, `faces.cjs OUT.json`, `portraits.cjs`.
- 24 people with their own face, hair and clothes, taken from the owner's other game So Fashion (all made in code there). `tools/people/fashion` takes them apart into heads and outfits on one skeleton, `pack.mjs` packs them; after the first 24 they come again in other colors.
- Any head goes with any outfit. The shirt button at the top right lets you choose who you are and what you wear; the person turns round to be looked at. The choice is kept.
- Movement is on springs: soft starts, a little overshoot, weight shifting from leg to leg, leaning into bends, hair and hems that trail behind, blinking. Four ways of walking and standing, one per person.
- Close by they are drawn in full (about 18,000 triangles), further off as a simple figure (about 4,200); up to 64 are out at the busiest hour, 46 on medium.

## Done: a larger city that bends
- 73 lots on eight streets (was 40 on four). New: Willow Lane (11 homes, villas and moderns on a winding road), River Walk (8 lots of shops and brownstones along the river), Park Crescent (10 lots around a park) and Acorn Court (4 homes, a dead end with a circle). West and East Avenue bend. The four old streets and their 40 lots stayed where they were.
- Between them: a promenade on the river with railing and cafe tables, a park with a pond, gravel paths, flowers and a bandstand, groves with clearings, brush along the water.
- Roads, sidewalks, traffic, walkers and paths all follow one `Path` (`src/model/path.ts`), measured in meters. The plan is still `src/model/city.ts`; everything that is no street or lot is in `src/world/land.ts`.
- A lot can stand at any angle: `Frame.yaw` replaces the half turn. Town yaw to lot yaw is minus `frame.yaw`.
- Saved cities: version 2 of the town document, stored as `metro`. The older ones (`city`, `town`) are only read. Old lots keep place, home and name; the new ones are added.
- Cars more than 42 m away are drawn as simple shapes and trees more than about 120 m away as two balls on a stick. That pays for the larger city.
- `tools/play-town.cjs` visits five lots that stand askew; `tools/play-drive.cjs` drives all of Willow Lane.

| Medium quality, busiest of 8 directions, all passes counted, the cottage open | draw calls | triangles | before: draw calls | triangles |
| --- | --- | --- | --- | --- |
| Maple Street | 105 | 416,000 | 104 | 768,000 |
| Elm Street | 113 | 461,000 | 102 | 685,000 |
| Main Street | 116 | 485,000 | 108 | 785,000 |
| Grand Street | 116 | 488,000 | 118 | 832,000 |
| Corner of West Avenue and Main Street | 115 | 465,000 | 118 | 871,000 |
| Willow Lane | 122 | 532,000 | | |
| River Walk | 119 | 569,000 | | |
| Park Crescent | 115 | 588,000 | | |
| The park | 115 | 509,000 | | |
| Acorn Court | 125 | 628,000 | | |
| Map of the whole city | 101 | 483,000 | 112 | 351,000 |

The numbers move with the people and cars that happen to be about. Memory on the graphics side: 231 MB, before 236 MB.

## Next
1. Traffic lights, a garage for more cars, driving over the bridge.
2. People who live in particular homes; designing a face of your own (now you choose one of 24).
3. Driveways, paths and planting by hand.
4. Curved walls, turning stairs.
5. Buildings from a description (needs a decision about an AI service).

## Known problems
- The larger city: the four old streets are still straight, only what joins them bends. The lots on the inside of a bend leave wedges of plain grass. The river ends in the hills at both ends of the map. Under a street tree the third person camera can end up inside the leaves. At the edge of the whole-city map the grass ends in gray.
- Driving: no driver shows behind the dark windows. The bridge over the river is for walking only. Traffic waits behind a car that blocks the lane instead of going round it, and turned-over cars, damage and traffic lights do not exist. Moving cars cannot be taken, only parked ones. How the steering feels was judged from numbers and pictures, not with hands on a real keyboard at full speed.
- Neighbors' homes are closed until you visit them: from the street you see plain glass, not their rooms. Visiting covers the picture for a moment.
- If two tabs change the same lot at once, the edited building is kept but can end up on another free lot.
- The city was looked at in software drawing only, mostly at low quality.
- People on the street belong to no home, and shops have no staff: you help yourself and nothing costs money. The streets and the 73 lots cannot be moved or added to.
- The city appears lot by lot after the start, nearest first. On the slow build machine the last street took up to three and a half minutes with other work running.
- The upper floors of tall buildings are plain outsides with dark windows until you ride there. Towers have elevators but no stairs.
- In an elevator the third person camera sits close behind the head; on an upright phone the view changes to first person there.
- A few facades have more triangles than planned (up to 16,500 for a brownstone, target 12,000).
- Drawn homes share a few floor plans; the looks differ more than the layouts.
- Only some of the 8 looks were judged from inside.
- A room with stairs in it, or one that wraps around another, cannot be dragged as a whole; it says why.
- Where kitchen counters or bathroom fixtures fill the shared wall, a dropped room gets a door to the garden instead of to its neighbor.
- People: from afar, tight curls become one soft mass and small prints get coarse. A long knitted dress shows its inside at a full run. Everyone has the same height within a few percent; there are no children or old bodies, only grey hair.
- Nobody undresses: people bathe and shower in their clothes. Only cars make a sound.
- Older pieces without recolorable parts (armchair, coffee table, bookcase) keep their color when a style is applied.
- The cottage front is still flat; the new porches and roofs are used only in the villa and the modern home. There are no bays or curved walls.
- A courtyard with rooms all around it cannot be opened to the sky: a roof covers the whole outline. The choice is not offered there.
- At low quality some light specks show along wall and roof edges at dusk.
- Pools are for looking at: they stop you at the edge, there is no swimming yet.
- The villa and the modern home were looked at in software drawing at low quality only.
- At dusk the lawn is too dark and a few light specks remain on siding at low quality.
- At reduced resolution, thin moldings and ceiling edges show dotted highlights.
- Two outside doors on one side of a house get one walk. Walks and planting cannot be edited by hand yet.
- Phone layout was checked in an emulated phone only, never on a real one.
- Phones start on WebGL 2 with the low picture. A start that crashes, hangs or is thrown out by the browser is remembered, and the next one is lighter (`src/engine/start.ts`). Checked in WebKit (Safari's engine) and an emulated phone, both with software drawing. In software drawing the WebGPU path still loses the graphics device on the first full picture; the cause is unknown, and it falls back by itself.
- Older furniture models can only be recolored where they were made for it (sofa, cushions, lamps, frames).
- Lower floors can have their own roof, but parts of one floor cannot be roofed separately yet.
- In a very big house, light in far rooms takes a while to settle after an edit. The room you are in goes first.
- Frame rate has never been measured on a real graphics card. The build machine draws in software.
- WebGPU was checked at low quality only. High was looked at on WebGL 2 only. Medium was looked at on WebGL 2. Ultra is unchecked.
- Evenings outside are too dark: at 8 PM the player and the yard can hardly be seen beside the bright windows.
- The new people have been looked at on software WebGL 2 and WebGPU, not on a phone or a real graphics card.
- Clothes are fitted to one build per body. Hems can open slightly in extreme poses.

## Decisions
- Roads meet squarely: every road leaves a crossing straight for some 9 m and bends after that. So one kind of corner, crosswalk and turn fits everywhere.
- Lots are flat rectangles of 40 x 44 m on every street. On the outside of a bend they fan out, and the front walk is made longer to reach the sidewalk.
- Light bouncing indoors keeps only part of its color (`STYLE.bounceColor`), as eyes do. With all of it, wood floors turned every white wall orange.
- Rooms are exposed brighter than the outdoors: an average exposure turns a pale room gray.
- Pages is published by the GitHub Action on every push to main.
- Stairs need 0.75 m of clear floor at both ends, so a straight flight needs a room about 4.7 m long. Turning stairs would fit smaller rooms; not built yet.
- A door placed over a window replaces it. A window placed where it does not fit gets narrower.
- First load is 31 MB (limit 40).
- three.js 0.188.0, pinned.
- Exposure multiplies color only, never alpha: otherwise the output step undoes it before tone mapping.
- Anything seen by the light captures is built from small triangles. One giant ground sheet shone through walls and lit the lower half of every room.
- Bounced light is measured in its own scene with its own sun. Anything new that should bounce or block light has to be put there too.
- Bounced lamp light is turned up by hand (`BOUNCE` in `src/engine/lamps.ts`): the simple scene gives less of it than the full one did.
- Lawn bounce light is less green than the lawn, so rooms stay neutral.
