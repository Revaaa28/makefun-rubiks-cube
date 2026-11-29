// Coordinate move tables and pruning tables for the two-phase search.
//
// Original implementation of the published symmetry-reduced two-phase
// method: coordinates are stored symmetry-reduced (a class representative
// plus a symmetry index), move tables are built by applying the cube's
// moves to representative states, and pruning tables are breadth-first
// distances over (raw coordinate x symmetry class), generated at startup
// by a bit-parallel BFS. Nothing is shipped as data: every table is
// generated here at runtime, deterministically.
//
// Sizes: UDSliceTwist 495x324, UDSliceFlip 495x336, TwistFlip 2048x324,
// MCPerm 24x2768, EPermCCombP 140x2768 (nibble-packed).

import {
  CubieCube, moveCube, SymMultInv, SymMove, Sym8Move,
  FlipS2R, TwistS2R, EPermS2R, FlipR2S, TwistR2S, EPermR2S, FlipS2RF,
  SymStateTwist, SymStateFlip, SymStatePerm,
  SYM_E2C_MAGIC, ud2std, N_FLIP, N_TWIST_SYM, N_FLIP_SYM, N_PERM_SYM,
  N_SLICE, N_MPERM, initSymmetry,
} from './cube.mjs';

export const N_COMB = 140; // USE_COMBP_PRUN: 70 combinations x parity 2
const P2_PARITY_MOVE = 0xA5;

// ---- move tables (filled by initMoveTables) ----
export const UDSliceMove = Array.from({ length: N_SLICE }, () => new Int32Array(18));
export const TwistMove = Array.from({ length: N_TWIST_SYM }, () => new Int32Array(18));
export const FlipMove = Array.from({ length: N_FLIP_SYM }, () => new Int32Array(18));
export const UDSliceConj = Array.from({ length: N_SLICE }, () => new Int32Array(8));
export const CPermMove = Array.from({ length: N_PERM_SYM }, () => new Int32Array(10));
export const EPermMove = Array.from({ length: N_PERM_SYM }, () => new Int32Array(10));
export const MPermMove = Array.from({ length: N_MPERM }, () => new Int32Array(10));
export const MPermConj = Array.from({ length: N_MPERM }, () => new Int32Array(16));
export const CCombPMove = Array.from({ length: N_COMB }, () => new Int32Array(10));
export const CCombPConj = Array.from({ length: N_COMB }, () => new Int32Array(16));

// ---- pruning tables (nibble-packed Int32Array, value = BFS depth) ----
export const UDSliceTwistPrun = new Int32Array(((N_SLICE * N_TWIST_SYM) >> 3) + 1);
export const UDSliceFlipPrun = new Int32Array(((N_SLICE * N_FLIP_SYM) >> 3) + 1);
export const TwistFlipPrun = new Int32Array(((N_FLIP * N_TWIST_SYM) >> 3) + 1);
export const MCPermPrun = new Int32Array(((N_MPERM * N_PERM_SYM) >> 3) + 1);
export const EPermCCombPPrun = new Int32Array(((N_COMB * N_PERM_SYM) >> 3) + 1);

export function getPruning(table, index) {
  return (table[index >> 3] >> (index << 2)) & 0xf;
}

export function setPruning(table, index, value) {
  table[index >> 3] ^= value << (index << 2);
}

function hasZero(val) {
  return ((val - 0x11111111) & ~val & 0x88888888) !== 0;
}

// ---------------------------------------------------------------- move tables

function initUDSliceMoveConj() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_SLICE; i++) {
    c.setUDSlice(i);
    for (let j = 0; j < 18; j += 3) {
      CubieCube.edgeMult(c, moveCube[j], d);
      UDSliceMove[i][j] = d.getUDSlice();
    }
    for (let j = 0; j < 16; j += 2) {
      CubieCube.edgeConjugate(c, SymMultInv[0][j], d);
      UDSliceConj[i][j >> 1] = d.getUDSlice();
    }
  }
  for (let i = 0; i < N_SLICE; i++) {
    for (let j = 0; j < 18; j += 3) {
      let udslice = UDSliceMove[i][j];
      for (let k = 1; k < 3; k++) {
        udslice = UDSliceMove[udslice][j];
        UDSliceMove[i][j + k] = udslice;
      }
    }
  }
}

function initFlipMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_FLIP_SYM; i++) {
    c.setFlip(FlipS2R[i]);
    for (let j = 0; j < 18; j++) {
      CubieCube.edgeMult(c, moveCube[j], d);
      FlipMove[i][j] = d.getFlipSym();
    }
  }
}

function initTwistMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_TWIST_SYM; i++) {
    c.setTwist(TwistS2R[i]);
    for (let j = 0; j < 18; j++) {
      CubieCube.cornMult(c, moveCube[j], d);
      TwistMove[i][j] = d.getTwistSym();
    }
  }
}

function initCPermMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_PERM_SYM; i++) {
    c.setCPerm(EPermS2R[i]);
    for (let j = 0; j < 10; j++) {
      CubieCube.cornMult(c, moveCube[ud2std[j]], d);
      CPermMove[i][j] = d.getCPermSym();
    }
  }
}

function initEPermMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_PERM_SYM; i++) {
    c.setEPerm(EPermS2R[i]);
    for (let j = 0; j < 10; j++) {
      CubieCube.edgeMult(c, moveCube[ud2std[j]], d);
      EPermMove[i][j] = d.getEPermSym();
    }
  }
}

function initMPermMoveConj() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_MPERM; i++) {
    c.setMPerm(i);
    for (let j = 0; j < 10; j++) {
      CubieCube.edgeMult(c, moveCube[ud2std[j]], d);
      MPermMove[i][j] = d.getMPerm();
    }
    for (let j = 0; j < 16; j++) {
      CubieCube.edgeConjugate(c, SymMultInv[0][j], d);
      MPermConj[i][j] = d.getMPerm();
    }
  }
}

function initCombPMoveConj() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_COMB; i++) {
    c.setCComb(i % 70);
    for (let j = 0; j < 10; j++) {
      CubieCube.cornMult(c, moveCube[ud2std[j]], d);
      CCombPMove[i][j] = d.getCComb() + 70 * (((P2_PARITY_MOVE >> j) & 1) ^ ((i / 70) | 0));
    }
    for (let j = 0; j < 16; j++) {
      CubieCube.cornConjugate(c, SymMultInv[0][j], d);
      CCombPConj[i][j] = d.getCComb() + 70 * ((i / 70) | 0);
    }
  }
}

// ---------------------------------------------------------------- pruning tables

/**
 * Bit-parallel BFS over (raw coordinate x symmetry class).
 * PrunFlag packs: bits 0-3 SYM_SHIFT, bit 4 E2C magic, bit 5 phase 2,
 * bits 8-11 INV_DEPTH, bits 12-15 MAX_DEPTH, bits 16-19 MIN_DEPTH.
 * A null RawMove selects the TwistFlip table (flip raw x twist sym).
 */
function initRawSymPrun(prunTable, rawMove, rawConj, symMove, symState, prunFlag, fullInit) {
  const SYM_SHIFT = prunFlag & 0xf;
  const SYM_E2C = ((prunFlag >> 4) & 1) === 1 ? SYM_E2C_MAGIC : 0;
  const IS_PHASE2 = ((prunFlag >> 5) & 1) === 1;
  const INV_DEPTH = (prunFlag >> 8) & 0xf;
  const MAX_DEPTH = (prunFlag >> 12) & 0xf;
  const MIN_DEPTH = (prunFlag >> 16) & 0xf;
  const SEARCH_DEPTH = fullInit ? MAX_DEPTH : MIN_DEPTH;

  const SYM_MASK = (1 << SYM_SHIFT) - 1;
  const ISTFP = rawMove === null;
  const N_RAW = ISTFP ? N_FLIP : rawMove.length;
  const N_SIZE = N_RAW * symMove.length;
  const N_MOVES = IS_PHASE2 ? 10 : 18;
  const NEXT_AXIS_MAGIC = N_MOVES === 10 ? 0x42 : 0x92492;

  let depth = getPruning(prunTable, N_SIZE) - 1;
  let done = 0;

  if (depth === -1) {
    for (let i = 0; i < prunTable.length; i++) prunTable[i] = 0x11111111;
    setPruning(prunTable, 0, 0 ^ 1);
    depth = 0;
    done = 1;
  }

  while (depth < SEARCH_DEPTH) {
    const mask = ((depth + 1) * 0x11111111) ^ 0xffffffff;
    for (let i = 0; i < prunTable.length; i++) {
      let val = prunTable[i] ^ mask;
      val &= val >> 1;
      prunTable[i] += val & (val >> 2) & 0x11111111;
    }

    const inv = depth > INV_DEPTH;
    const select = inv ? depth + 2 : depth;
    const selArrMask = select * 0x11111111;
    const check = inv ? depth : depth + 2;
    depth++;
    const xorVal = depth ^ (depth + 1);
    let val = 0;
    for (let i = 0; i < N_SIZE; i++, val >>= 4) {
      if ((i & 7) === 0) {
        val = prunTable[i >> 3];
        if (!hasZero(val ^ selArrMask)) {
          i += 7;
          continue;
        }
      }
      if ((val & 0xf) !== select) continue;
      const raw = i % N_RAW;
      const sym = (i / N_RAW) | 0;
      let flip = 0, fsym = 0;
      if (ISTFP) {
        flip = FlipR2S[raw];
        fsym = flip & 7;
        flip >>= 3;
      }

      for (let m = 0; m < N_MOVES; m++) {
        const symx0 = symMove[sym][m];
        let rawx;
        if (ISTFP) {
          rawx = FlipS2RF[FlipMove[flip][Sym8Move[(m << 3) | fsym]] ^ fsym ^ (symx0 & SYM_MASK)];
        } else {
          rawx = rawConj[rawMove[raw][m]][symx0 & SYM_MASK];
        }
        const symx = symx0 >> SYM_SHIFT;
        const idx = symx * N_RAW + rawx;
        const prun = getPruning(prunTable, idx);
        if (prun !== check) {
          if (prun < depth - 1) m += (NEXT_AXIS_MAGIC >> m) & 3;
          continue;
        }
        done++;
        if (inv) {
          setPruning(prunTable, i, xorVal);
          break;
        }
        setPruning(prunTable, idx, xorVal);
        for (let j = 1, symStateVal = symState[symx]; (symStateVal >>= 1) !== 0; j++) {
          if ((symStateVal & 1) !== 1) continue;
          let idxx = symx * N_RAW;
          if (ISTFP) idxx += FlipS2RF[FlipR2S[rawx] ^ j];
          else idxx += rawConj[rawx][j ^ ((SYM_E2C >> (j << 1)) & 3)];
          if (getPruning(prunTable, idxx) === check) {
            setPruning(prunTable, idxx, xorVal);
            done++;
          }
        }
      }
    }
  }
  return done;
}

// ------------------------------------------------------------------ init

let _moveReady = false;
let _prunReady = false;
export const initTimes = { symmetry: 0, moves: 0, pruning: 0 };

/** Build every table (full depth). Returns milliseconds per stage. */
export function initTables() {
  if (_prunReady) return initTimes;
  let t0 = Date.now();
  initSymmetry();
  initTimes.symmetry = Date.now() - t0;
  t0 = Date.now();
  if (!_moveReady) {
    initUDSliceMoveConj();
    initFlipMove();
    initTwistMove();
    initCPermMove();
    initEPermMove();
    initMPermMoveConj();
    initCombPMoveConj();
    _moveReady = true;
  }
  initTimes.moves = Date.now() - t0;
  t0 = Date.now();
  initRawSymPrun(MCPermPrun, MPermMove, MPermConj, CPermMove, SymStatePerm, 0x8ea34, true);
  initRawSymPrun(EPermCCombPPrun, CCombPMove, CCombPConj, EPermMove, SymStatePerm, 0x7d824, true);
  initRawSymPrun(UDSliceTwistPrun, UDSliceMove, UDSliceConj, TwistMove, SymStateTwist, 0x69603, true);
  initRawSymPrun(UDSliceFlipPrun, UDSliceMove, UDSliceConj, FlipMove, SymStateFlip, 0x69603, true);
  initRawSymPrun(TwistFlipPrun, null, null, TwistMove, SymStateTwist, 0x19603, true);
  initTimes.pruning = Date.now() - t0;
  _prunReady = true;
  return initTimes;
}

/** Max pruning value over a table (sanity: 0 at index 0, no 15s left over). */
export function tableStats(table, nSize) {
  let max = 0, n15 = 0, sum = 0;
  for (let i = 0; i < nSize; i++) {
    const v = getPruning(table, i);
    if (v > max) max = v;
    if (v === 15) n15++;
    sum += v;
  }
  return { max, n15, sum, zero: getPruning(table, 0) };
}
