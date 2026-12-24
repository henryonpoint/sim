# Outside assets

Everything not listed here was made for this project, by script (`tools/models`, `tools/assets`) or in code.

## Poly Haven
CC0, confirmed on 2026-12-23 at https://polyhaven.com/license: "Our assets are all licensed as CC0", for any purpose including commercial work, no credit required. The page of each asset below also shows CC0.

- Models: modern_arm_chair_01, side_table_01, potted_plant_02, potted_plant_04, ceramic_vase_02, ceramic_vase_04, wooden_bowl_01, modern_coffee_table_01, modern_wooden_cabinet, wooden_display_shelves_01, wicker_basket_02
- Textures: oak_veneer_01, walnut_veneer_02, rough_linen, poly_wool_herringbone, hessian_230, brushed_concrete, asphalt_02, leafy_grass, bark_brown_02
- Address of each: `https://polyhaven.com/a/NAME`

Rejected: mid_century_lounge_chair, a recognizable designer piece.

## MakeHuman
CC0 1.0, read on 2026-12-23 in `LICENSE.ASSETS.md` of https://github.com/makehumancommunity/makehuman (the base mesh, shape targets, skeleton and weights). None of its program code is used.

- `public/assets/people.bin`: bodies shaped from the base mesh by `tools/people/build.py`. Clothes, shoes, eyes' colors and hair are made by that script.

## Made here
The city (streets, river, hills, trees, lamps), its cars, the buildings the game draws and all shop and building names, shop and office pieces with their pictures, the ready-made rooms, styles, room pictures, television pictures, shower, pan, food and bath foam are made in this project's own code.

## Other
- Figtree typeface, SIL Open Font License 1.1 (license file read in the package).
- Rapier physics, `@dimforge/rapier3d-compat` 0.21.0, Apache-2.0 (license read in the package on 2026-12-24).
- Basis Universal transcoder, shipped with three.js.

Some of the models above were given fewer triangles with `tools/models/slim.mjs`; nothing else about them changed.
