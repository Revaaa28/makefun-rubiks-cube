// Rubik's cube solver entry for rubiks-cube-solver-01-run-20261129.
//
// Two-phase (Kociemba) search with symmetry-reduced coordinates, pruning
// tables generated at startup, all 6 URF conjugate views searched in one
// pass, and a probe-count driver that hunts for shorter solutions.
// Original implementation of the published two-phase technique (see
// README.md); no third-party solver code is included.
//
// Determinism: every budget is a probe (node) count. No clock, no randomness
// anywhere in the output path, so two runs on the same input are
// byte-identical.
//
// Safety-first driver: phase A writes a valid solution for every cube as
// soon as it is found (small probe budget), so even if the run is cut short
// every cube already has a scored answer on disk. Phase B then continues
// each cube's hunt to the full probe budget and overwrites a file only when
// a strictly shorter solution is found.
//
// Usage (kit convention):
//   MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moveName } from './cube.mjs';
import { Solver, initTables } from './search.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Length cap for the first solution (the house baseline's first solutions
// are 21-22 moves; 22 keeps the safety pass fast while never missing one).
const MAX_DEPTH = 22;
// Phase A: fast valid solution for every cube.
const SAFETY_PROBES = 1000;
// Phase B: total probes per cube. Calibrated on the lab VM (Node 22, 1 CPU):
// 10k probes solves the practice set in ~25 s wall, inside the 60 s limit
// with headroom for a slower grader CPU.
const FULL_PROBES = 10000;

function writeSol(id, moves) {
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}

initTables();

const ids = readdirSync(I).sort();
const best = new Map();

// Phase A (safety): a valid solution for every cube, written immediately.
for (const id of ids) {
  const face = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const solver = new Solver();
  let r = solver.solve(face, MAX_DEPTH, SAFETY_PROBES, SAFETY_PROBES);
  if (!r.moves) {
    // Extremely defensive: retry once with the full budget before giving up.
    r = solver.solve(face, MAX_DEPTH, FULL_PROBES, FULL_PROBES);
  }
  if (r.moves) {
    best.set(id, { solver, moves: r.moves });
    writeSol(id, r.moves);
  } else {
    // No solution found: write an empty file so the instance still exists.
    writeSol(id, []);
  }
}

// Phase B (improvement): continue each cube's hunt to FULL_PROBES and
// overwrite only when a strictly shorter solution is found.
for (const id of ids) {
  const entry = best.get(id);
  if (!entry) continue;
  const extra = FULL_PROBES - SAFETY_PROBES;
  const better = entry.solver.next(extra, extra);
  if (better && better.moves.length < entry.moves.length) {
    const moves = better.toMoves();
    if (moves.length < entry.moves.length) {
      entry.moves = moves;
      writeSol(id, moves);
    }
  }
}
