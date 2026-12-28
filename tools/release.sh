#!/usr/bin/env bash
# Safe release: typecheck, build aside, play the built file for a few seconds in a real browser, and only then replace
# dist/index.html. A failing check leaves the last playable build untouched. The previous build is kept in shots/last-good.html.
# Usage: bash tools/release.sh [source folder with index.html + src, default: the project]
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; mkdir -p "$ROOT/shots"; cd "${1:-$ROOT}" || exit 1; TSC="$ROOT/node_modules/.bin/tsc"
if [ -f tsconfig.json ]; then E=$("$TSC" --noEmit | head -5); [ -n "$E" ] && { echo "NOT RELEASED, type errors:"; echo "$E"; exit 1; }; fi
"$ROOT/node_modules/.bin/vite" build --outDir "$ROOT/shots/candidate" --emptyOutDir > "$ROOT/shots/build.log" 2>&1 || { echo "NOT RELEASED, build failed"; tail -5 "$ROOT/shots/build.log"; exit 1; }
cd "$ROOT"; URL="file:///$(cygpath -m "$ROOT" | sed 's/ /%20/g')/shots/candidate/index.html?auto=shift"
OUT=$(timeout 58 node tools/shot.mjs "$URL" shots/release.png --t 40 --inject tools/play.js --eval "(()=>{P.home(5,17,0,17);const i=P.go(3,{throttle:1},6);const g=__game;return {ok:g.playing&&g.damageBill>1000&&g.car.pos.every(Number.isFinite)&&g.orders.list.length===4,bill:i.bill,v:i.v}})()" 2>&1)
if echo "$OUT" | grep -q '"ok":true' && ! echo "$OUT" | grep -q "PAGEERROR\|^error\|^ERROR"; then [ -f dist/index.html ] && cp dist/index.html shots/last-good.html; mkdir -p dist; cp shots/candidate/index.html dist/index.html; echo "RELEASED $(date +%H:%M) $(echo "$OUT" | grep '"ok"')"; else echo "NOT RELEASED, smoke test failed:"; echo "$OUT" | grep -v "^log" | head -8; exit 1; fi
