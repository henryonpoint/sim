#!/bin/sh
# Opens the game for checks: tools/page.sh "query" port size
cd "$(dirname "$0")/.."; setsid node tools/live-page.cjs "$1" "$2" "$3" > "/tmp/page-$2.log" 2>&1 &
