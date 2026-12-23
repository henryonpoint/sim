#!/bin/sh
# Packs every model. usage: models.sh SCRIPTED_GLB_FOLDER POLYHAVEN_CACHE
D=$(dirname "$0"); args=""
for f in "$1"/*.glb; do args="$args $(basename "$f" .glb)=$f"; done
for p in armchair=modern_arm_chair_01 side-table=side_table_01 plant-floor=potted_plant_02:0.6 plant-small=potted_plant_04 vase-a=ceramic_vase_02 vase-b=ceramic_vase_04 bowl=wooden_bowl_01:0.4 coffee-table=modern_coffee_table_01 cabinet=modern_wooden_cabinet:0.5 bookcase=wooden_display_shelves_01 basket=wicker_basket_02:0.6; do
  n=${p%%=*}; r=${p#*=}; id=${r%%:*}; k=""; [ "$r" != "$id" ] && k=":${r#*:}"; args="$args $n=$2/$id/$id.gltf$k"
done
node "$D/models.mjs" $args 2>&1 | grep 'KB\|rror'
