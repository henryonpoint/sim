#!/bin/sh
# Rebuilds every hand-scripted model. usage: all.sh PYTHON_WITH_BPY OUTPUT_FOLDER
P=$1; O=$2; D=$(dirname "$0")
printf '%s\n' "sofa.py $O/sofa.glb" "pillow.py $O/pillow-a.glb 0.5 6f7d72 5" "pillow.py $O/pillow-b.glb 0.45 b07f58 8" \
 "lamps.py $O/lamp-floor.glb floor" "lamps.py $O/lamp-table.glb table" "rug.py $O/rug.glb" "curtain.py $O/curtain-a.glb 0.52 3" "curtain.py $O/curtain-b.glb 0.42 7" \
 "books.py $O/books-a.glb 11 1" "books.py $O/books-b.glb 8 4" "books.py $O/books-c.glb 3 9 stack" "frame.py $O/frame-a.glb 0.62 0.82" "frame.py $O/frame-b.glb 1.1 0.78" \
 | xargs -P 3 -I{} sh -c "$P $D/{} 2>&1 | grep 'MODEL\|Error\|line '"
