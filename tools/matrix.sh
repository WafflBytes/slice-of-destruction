#!/usr/bin/env bash
# Crash matrix, 5 at a time: every house, three lines, two speeds. One row per run; "STUCK" = never got out.
cd "$(dirname "$0")/.."; mkdir -p shots; export NODE_NO_WARNINGS=1 SLOW=${SLOW:-60}
for k in ${KINDS:-0 1 2 3 4 5 6}; do for x in ${XS:--2 0 2}; do for v in ${VS:-14 19}; do echo "$k $v $x"; done; done; done | xargs -P 5 -L 1 sh -c 'timeout 50 node --experimental-transform-types tools/sim.ts house $0 $1 $2 7 > shots/mx_$0_$1_$2.txt 2>&1; python tools/matrixrow.py shots/mx_$0_$1_$2.txt' | sort
