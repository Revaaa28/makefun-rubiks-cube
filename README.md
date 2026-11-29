[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Revaaa28/makefun-rubiks-cube/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Revaaa28/makefun-rubiks-cube/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

# Rubik's Cube Solver — make.fun entry

Two-phase (Kociemba) solver for `rubiks-cube-solver-01-run-20261129`
($175 pot, top 50 paid). Original implementation of the published
two-phase technique: symmetry-reduced coordinates, pruning tables generated
at startup, all 6 URF conjugate views searched in one pass, and a
probe-count driver that hunts for shorter solutions.

## Files

- `main.ts` — entry point. Reads `MAKEFUN_INPUT_DIR` (default `/input`),
  writes `solution.txt` per instance under `MAKEFUN_OUTPUT_DIR`
  (default `/output`). Safety-first driver (see below).
- `cube.mjs` — packed cubie model, 16 UD-axis symmetries, symmetry tables,
  coordinates (flip/twist/UDSlice/CPerm/EPerm/MPerm/CComb), conjugates.
- `coord.mjs` — move tables and nibble-packed pruning tables, all generated
  at startup by bit-parallel BFS (~1 s).
- `search.mjs` — the two-phase search (phase 1 to the subgroup, phase 2 to
  solved), pre-moves, the p2switch last-move/pre-move flip, and the
  probe driver.
- `LICENSE`, `NOTICE` — licence and attribution.

## Determinism

Every budget is a probe (node) count. No clock, no randomness anywhere in
the output path. Two runs on the same input are byte-identical (verified).

## Driver (safety-first)

- Phase A: solve every cube with a small probe budget (1,000) and write its
  solution immediately, so every cube has a valid answer on disk within a
  few seconds even if the run is cut short.
- Phase B: continue each cube's hunt (`next()`) to the full probe budget
  (10,000) and overwrite a file only when a strictly shorter solution is
  found.

Probe budget calibrated on the lab VM (Node 22, 1 CPU): the full run takes
~24–34 s wall on the practice set, inside the 60 s limit with headroom for
a slower grader CPU.

## Calibration (practice set, official scorer)

| probes/cube | score (official) | lengths (i001–i010) |
|---|---|---|
| 100 | 697,500* | 16,21,20,20,18,20,20,19,18,17 |
| 2,000 | 758,500* | 16,20,20,15,18,16,19,19,18,17 |
| 10,000 | **803,177** | 16,17,18,15,17,16,18,18,18,17 |
| 25,000 | 816,300* | 16,17,18,15,17,16,16,18,18,17 |

\* integer estimate from per-cube lengths (the scorer uses exact fractions,
so the official number is a few hundred lower; 10,000 was scored officially).

Reference points: house baseline (kit two-phase, first solution ≤ 22)
**564,967**; the same search in the reference Java implementation reaches
**829,200** at 100,000 probes/cube, but that probe count does not fit the
60 s wall in this Node implementation (~3× slower than the JVM), so the
entry ships at 10,000 probes/cube. At every probe count tested (100 / 2,000 /
10,000 / 25,000) this implementation reproduces the reference implementation's
lengths exactly.

Per-cube lengths at 10,000 probes vs par (par = scramble length − 2):
i001 16/14, i002 17/15, i003 18/14, i004 15/14, i005 17/16,
i006 16/14, i007 18/14, i008 18/15, i009 18/16, i010 17/15.

## Run locally (practice set)

```
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
MAKEFUN_OUTPUT_DIR=out MAKEFUN_REFERENCE_DIR=<kit>/practice/reference \
  MAKEFUN_SCORES_DIR=scores node <kit>/program/scorer/score.ts
```

Node 22 required (`main.ts` uses type stripping; the solver files are
plain `.mjs`).

## Verification notes

- All move/pruning/symmetry tables were verified hash-identical to the
  reference Java implementation (FNV-1a over every table).
- Two independent bugs were found and fixed by that comparison: (1) the
  `ud2std` map was truncated to the 10 phase-2 moves instead of the full
  18, which corrupted `SymMoveUD` and with it every phase-2 coordinate
  update conjugating the U move; (2) `selfSymmetry` compared a half-filled
  cube with `equals()` and against the rotating conjugate instead of the
  original cube, yielding an all-zero symmetry mask (no skip pruning).
