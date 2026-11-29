// Cubie cube model for rubiks-cube-solver-01.
//
// Original implementation of the standard cubie model (Kociemba's
// representation): corners/edges with orientations, packed one cubie per
// byte, plus the 16 UD-axis symmetries and the symmetry-reduced coordinate
// maps used by the two-phase search. Move definitions follow the kit's
// cube.mjs (make.fun baseline, MIT cubejs) and the facelet order of
// RULES.txt / generator/subject/cube.mjs; the algorithm itself is the
// published two-phase method with symmetry reduction (Kociemba; Chen
// Shuang's min2phase describes the same technique). No code is copied
// from any GPL source: every function below is written here, from the
// algorithm's definitions.
//
// Conventions (identical to the kit):
//   faces U,R,F,D,L,B in that order; move m = face*3 + power
//   (power 0 = quarter, 1 = half, 2 = counter-quarter), HTM.
//   corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB = 0..7
//   edges   UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR = 0..11
//   ca[i] = corner cubie | (orientation << 3)
//   ea[i] = (edge cubie << 1) | orientation
//   A cube's arrays map position -> cubie, exactly like the kit's cp/ep.

export const FACES = 'URFDLB';

const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

/** The six face turns as cubie permutations and orientation changes. */
export const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------ combinatorics

export const Cnk = Array.from({ length: 13 }, () => new Int32Array(13));
for (let i = 0; i < 13; i++) {
  Cnk[i][0] = Cnk[i][i] = 1;
  for (let j = 1; j < i; j++) Cnk[i][j] = Cnk[i - 1][j - 1] + Cnk[i - 1][j];
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];

/** Parity of a permutation given by its Lehmer index (0 = even). */
export function getNParity(idx, n) {
  let p = 0;
  for (let i = n - 2; i >= 0; i--) {
    p ^= idx % (n - i);
    idx = (idx / (n - i)) | 0;
  }
  return p & 1;
}

const getVal = (v, isEdge) => (isEdge ? v >> 1 : v & 7);
const setVal = (v0, v, isEdge) => (isEdge ? (v << 1) | (v0 & 1) : v | (v0 & ~7));

/**
 * Lehmer index of the first n entries of arr (a permutation of 0..n-1
 * in those positions). Plain O(n^2) version of the standard factoradic
 * code; matches the reference implementation's numbering exactly.
 */
export function getNPerm(arr, n, isEdge) {
  const rem = [];
  for (let v = 0; v < n; v++) rem.push(v);
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    const v = getVal(arr[i], isEdge);
    const k = rem.indexOf(v);
    idx = idx * (n - i) + k;
    rem.splice(k, 1);
  }
  return idx;
}

/** Inverse of getNPerm: write the permutation of index idx into arr[0..n). */
export function setNPerm(arr, idx, n, isEdge) {
  const rem = [];
  for (let v = 0; v < n; v++) rem.push(v);
  for (let i = 0; i < n - 1; i++) {
    const fac = FACT[n - 1 - i];
    const k = (idx / fac) | 0;
    idx %= fac;
    arr[i] = setVal(arr[i], rem[k], isEdge);
    rem.splice(k, 1);
  }
  arr[n - 1] = setVal(arr[n - 1], rem[0], isEdge);
}

/**
 * Combination index: which 4 of the positions hold cubies whose number
 * satisfies (perm & 0xc) == mask. mask 8 on edges = the UD-slice edges;
 * mask 0 on corners = URF,UFL,ULB,UBR; mask 0 on edges = UR,UF,UL,UB.
 */
export function getComb(arr, mask, isEdge) {
  const end = arr.length - 1;
  let idxC = 0, r = 4;
  for (let i = end; i >= 0; i--) {
    if ((getVal(arr[i], isEdge) & 0xc) === mask) idxC += Cnk[i][r--];
  }
  return idxC;
}

/** Inverse of getComb. */
export function setComb(arr, idxC, mask, isEdge) {
  const end = arr.length - 1;
  let r = 4, fill = end;
  for (let i = end; i >= 0; i--) {
    if (idxC >= Cnk[i][r]) {
      idxC -= Cnk[i][r--];
      arr[i] = setVal(arr[i], r | mask, isEdge);
    } else {
      if ((fill & 0xc) === mask) fill -= 4;
      arr[i] = setVal(arr[i], fill--, isEdge);
    }
  }
}

// ------------------------------------------------------------------ cubie cube

export class CubieCube {
  constructor() {
    this.ca = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
    this.ea = new Uint8Array([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
    this._tmp = null;
  }

  copy(c) {
    this.ca.set(c.ca);
    this.ea.set(c.ea);
    return this;
  }

  clone() {
    const c = new CubieCube();
    return c.copy(this);
  }

  equals(c) {
    for (let i = 0; i < 8; i++) if (this.ca[i] !== c.ca[i]) return false;
    for (let i = 0; i < 12; i++) if (this.ea[i] !== c.ea[i]) return false;
    return true;
  }

  /** this = a * b (corners only). */
  static cornMult(a, b, prod) {
    for (let c = 0; c < 8; c++) {
      const oriA = a.ca[b.ca[c] & 7] >> 3;
      const oriB = b.ca[c] >> 3;
      prod.ca[c] = (a.ca[b.ca[c] & 7] & 7) | (((oriA + oriB) % 3) << 3);
    }
    return prod;
  }

  /** this = a * b (corners), with mirrored orientation values 3..5 allowed. */
  static cornMultFull(a, b, prod) {
    for (let c = 0; c < 8; c++) {
      const oriA = a.ca[b.ca[c] & 7] >> 3;
      const oriB = b.ca[c] >> 3;
      let ori = oriA + (oriA < 3 ? oriB : 6 - oriB);
      ori = (ori % 3) + ((oriA < 3) === (oriB < 3) ? 0 : 3);
      prod.ca[c] = (a.ca[b.ca[c] & 7] & 7) | (ori << 3);
    }
    return prod;
  }

  /** this = a * b (edges only). */
  static edgeMult(a, b, prod) {
    for (let e = 0; e < 12; e++) prod.ea[e] = a.ea[b.ea[e] >> 1] ^ (b.ea[e] & 1);
    return prod;
  }

  /** b = S_idx^-1 * a * S_idx (corners only). */
  static cornConjugate(a, idx, b) {
    const sinv = CubeSym[SymMultInv[0][idx]];
    const s = CubeSym[idx];
    for (let c = 0; c < 8; c++) {
      const oriA = sinv.ca[a.ca[s.ca[c] & 7] & 7] >> 3;
      const oriB = a.ca[s.ca[c] & 7] >> 3;
      const ori = oriA < 3 ? oriB : (3 - oriB) % 3;
      b.ca[c] = (sinv.ca[a.ca[s.ca[c] & 7] & 7] & 7) | (ori << 3);
    }
    return b;
  }

  /** b = S_idx^-1 * a * S_idx (edges only). */
  static edgeConjugate(a, idx, b) {
    const sinv = CubeSym[SymMultInv[0][idx]];
    const s = CubeSym[idx];
    for (let e = 0; e < 12; e++) {
      b.ea[e] = sinv.ea[a.ea[s.ea[e] >> 1] >> 1] ^ (a.ea[s.ea[e] >> 1] & 1) ^ (s.ea[e] & 1);
    }
    return b;
  }

  /** Apply move number m (face*3+power) to this cube. */
  turn(m) {
    if (!this._tmp) this._tmp = new CubieCube();
    const t = this._tmp;
    CubieCube.cornMult(this, moveCube[m], t);
    CubieCube.edgeMult(this, moveCube[m], t);
    return this.copy(t);
  }

  /** this = inverse of this. */
  invCubieCube() {
    if (!this._tmp) this._tmp = new CubieCube();
    const t = this._tmp;
    for (let e = 0; e < 12; e++) t.ea[this.ea[e] >> 1] = (e << 1) | (this.ea[e] & 1);
    for (let c = 0; c < 8; c++) t.ca[this.ca[c] & 7] = c | (((0x20 >> (this.ca[c] >> 3)) & 0x18));
    return this.copy(t);
  }

  /** this = S_urf^-1 * this * S_urf (the URF axis rotation). */
  urfConjugate() {
    if (!this._tmp) this._tmp = new CubieCube();
    const t = this._tmp;
    CubieCube.cornMult(urf2, this, t);
    CubieCube.cornMult(t, urf1, this);
    CubieCube.edgeMult(urf2, this, t);
    CubieCube.edgeMult(t, urf1, this);
    return this;
  }

  /** 0 when solvable, else a negative error code (same numbering as the kit). */
  verify() {
    let sum = 0, edgeMask = 0;
    for (let e = 0; e < 12; e++) {
      edgeMask |= 1 << (this.ea[e] >> 1);
      sum ^= this.ea[e] & 1;
    }
    if (edgeMask !== 0xfff) return -2;
    if (sum !== 0) return -3;
    let cornMask = 0;
    sum = 0;
    for (let c = 0; c < 8; c++) {
      cornMask |= 1 << (this.ca[c] & 7);
      sum += this.ca[c] >> 3;
    }
    if (cornMask !== 0xff) return -4;
    if (sum % 3 !== 0) return -5;
    if ((getNParity(getNPerm(this.ea, 12, true), 12) ^ getNParity(this.getCPerm(), 8)) !== 0) return -6;
    return 0;
  }

  // ---- coordinates ----
  getFlip() {
    let idx = 0;
    for (let i = 0; i < 11; i++) idx = (idx << 1) | (this.ea[i] & 1);
    return idx;
  }

  setFlip(idx) {
    let parity = 0;
    for (let i = 10; i >= 0; i--, idx >>= 1) {
      const val = idx & 1;
      parity ^= val;
      this.ea[i] = (this.ea[i] & ~1) | val;
    }
    this.ea[11] = (this.ea[11] & ~1) | parity;
  }

  getFlipSym() { return FlipR2S[this.getFlip()]; }

  getTwist() {
    let idx = 0;
    for (let i = 0; i < 7; i++) idx = idx * 3 + (this.ca[i] >> 3);
    return idx;
  }

  setTwist(idx) {
    let twst = 15;
    for (let i = 6; i >= 0; i--, idx = (idx / 3) | 0) {
      const val = idx % 3;
      twst -= val;
      this.ca[i] = (this.ca[i] & 0x7) | (val << 3);
    }
    this.ca[7] = (this.ca[7] & 0x7) | ((twst % 3) << 3);
  }

  getTwistSym() { return TwistR2S[this.getTwist()]; }

  getUDSlice() { return 494 - getComb(this.ea, 8, true); }
  setUDSlice(idx) { setComb(this.ea, 494 - idx, 8, true); }

  getCPerm() { return getNPerm(this.ca, 8, false); }
  setCPerm(idx) { setNPerm(this.ca, idx, 8, false); }
  getCPermSym() { return eSym2CSym(EPermR2S[this.getCPerm()]); }

  getEPerm() { return getNPerm(this.ea, 8, true); }
  setEPerm(idx) { setNPerm(this.ea, idx, 8, true); }
  getEPermSym() { return EPermR2S[this.getEPerm()]; }

  getMPerm() { return getNPerm(this.ea, 12, true) % 24; }
  setMPerm(idx) { setNPerm(this.ea, idx, 12, true); }

  getCComb() { return getComb(this.ca, 0, false); }
  setCComb(idx) { setComb(this.ca, idx, 0, false); }

  /** Bitmask of the cube's self-symmetries (bit urfInv*16+i). */
  selfSymmetry() {
    const c = this.clone();
    const d = new CubieCube();
    const cperm = c.getCPermSym() >> 4;
    let sym = 0n;
    for (let urfInv = 0; urfInv < 6; urfInv++) {
      const cpermx = c.getCPermSym() >> 4;
      if (cperm === cpermx) {
        for (let i = 0; i < 16; i++) {
          CubieCube.cornConjugate(c, SymMultInv[0][i], d);
          // NOTE: compare corners only here (d.ea is not filled yet), and
          // against THIS cube's arrays, not c's (c rotates through the URF
          // conjugates). Comparing a half-filled d with equals() always
          // fails and yields an all-zero symmetry mask.
          if (d.ca.every((v, idx) => v === this.ca[idx])) {
            CubieCube.edgeConjugate(c, SymMultInv[0][i], d);
            if (d.ea.every((v, idx) => v === this.ea[idx])) {
              sym |= 1n << BigInt(Math.min((urfInv << 4) | i, 48));
            }
          }
        }
      }
      c.urfConjugate();
      if (urfInv % 3 === 2) c.invCubieCube();
    }
    return sym;
  }

  /** The facelet string of this cube. */
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + (this.ca[i] >> 3)) % 3]] = CORNER_COLOR[this.ca[i] & 7][n];
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + (this.ea[i] & 1)) % 2]] = EDGE_COLOR[this.ea[i] >> 1][n];
    }
    return out.join('');
  }

  /** The cube a facelet string names, or null when it names none. */
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new CubieCube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.ca[i] = j | (ori << 3);
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]];
      const b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ea[i] = (j << 1) | o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

// ------------------------------------------------------------------ symmetries

export const N_FLIP = 2048, N_TWIST = 2187, N_PERM = 40320;
export const N_SLICE = 495, N_MPERM = 24;
export const N_FLIP_SYM = 336, N_TWIST_SYM = 324, N_PERM_SYM = 2768;

export const SYM_E2C_MAGIC = 0x00DDDD00;
export function eSym2CSym(idx) {
  return idx ^ ((SYM_E2C_MAGIC >> ((idx & 0xf) << 1)) & 3);
}

/** The 18 move cubes, built from BASIC. */
export const moveCube = [];
/** The 16 UD-axis symmetries. */
export const CubeSym = [];
export const SymMult = [];
export const SymMultInv = [];
export const SymMove = [];
export const Sym8Move = new Int32Array(8 * 18);
export const SymMoveUD = [];
export const moveCubeSym = new Array(18).fill(0);
export const firstMoveSym = new Int32Array(48);

export const FlipS2R = new Int32Array(N_FLIP_SYM);
export const TwistS2R = new Int32Array(N_TWIST_SYM);
export const EPermS2R = new Int32Array(N_PERM_SYM);
export const FlipR2S = new Int32Array(N_FLIP);
export const TwistR2S = new Int32Array(N_TWIST);
export const EPermR2S = new Int32Array(N_PERM);
export const FlipS2RF = new Int32Array(N_FLIP_SYM * 8);
export const SymStateTwist = new Uint16Array(N_TWIST_SYM);
export const SymStateFlip = new Uint16Array(N_FLIP_SYM);
export const SymStatePerm = new Uint16Array(N_PERM_SYM);
export const Perm2CombP = new Uint8Array(N_PERM_SYM);
export const PermInvEdgeSym = new Int32Array(N_PERM_SYM);
export const MPermInv = new Uint8Array(N_MPERM);

/** URF axis rotation cubes (URF conjugation), as (cperm, twist, eperm, flip). */
const urf1 = cubieFromCoords(2531, 1373, 67026819, 1367);
const urf2 = cubieFromCoords(2089, 1906, 322752913, 2040);
export const urfMove = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  [6, 7, 8, 0, 1, 2, 3, 4, 5, 15, 16, 17, 9, 10, 11, 12, 13, 14],
  [3, 4, 5, 6, 7, 8, 0, 1, 2, 12, 13, 14, 15, 16, 17, 9, 10, 11],
  [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15],
  [8, 7, 6, 2, 1, 0, 5, 4, 3, 17, 16, 15, 11, 10, 9, 14, 13, 12],
  [5, 4, 3, 8, 7, 6, 2, 1, 0, 14, 13, 12, 17, 16, 15, 11, 10, 9],
];

function cubieFromCoords(cperm, twist, eperm, flip) {
  const c = new CubieCube();
  c.setCPerm(cperm);
  c.setTwist(twist);
  setNPerm(c.ea, eperm, 12, true);
  c.setFlip(flip);
  return c;
}

function initMove() {
  for (let f = 0; f < 6; f++) {
    const c = new CubieCube();
    for (let i = 0; i < 8; i++) c.ca[i] = BASIC[f].cp[i] | (BASIC[f].co[i] << 3);
    for (let i = 0; i < 12; i++) c.ea[i] = (BASIC[f].ep[i] << 1) | BASIC[f].eo[i];
    moveCube[f * 3] = c;
  }
  for (let a = 0; a < 18; a += 3) {
    for (let p = 0; p < 2; p++) {
      const c = new CubieCube();
      CubieCube.edgeMult(moveCube[a + p], moveCube[a], c);
      CubieCube.cornMult(moveCube[a + p], moveCube[a], c);
      moveCube[a + p + 1] = c;
    }
  }
}

function initSym() {
  const f2 = cubieFromCoords(28783, 0, 259268407, 0);
  const u4 = cubieFromCoords(15138, 0, 119765538, 7);
  const lr2 = cubieFromCoords(5167, 0, 83473207, 0);
  for (let i = 0; i < 8; i++) lr2.ca[i] |= 3 << 3;

  let c = new CubieCube();
  let d = new CubieCube();
  for (let i = 0; i < 16; i++) {
    CubeSym[i] = c.clone();
    CubieCube.cornMultFull(c, u4, d);
    CubieCube.edgeMult(c, u4, d);
    [c, d] = [d, c];
    if (i % 4 === 3) {
      CubieCube.cornMultFull(c, lr2, d);
      CubieCube.edgeMult(c, lr2, d);
      [c, d] = [d, c];
    }
    if (i % 8 === 7) {
      CubieCube.cornMultFull(c, f2, d);
      CubieCube.edgeMult(c, f2, d);
      [c, d] = [d, c];
    }
  }
  for (let i = 0; i < 16; i++) {
    SymMult[i] = new Int32Array(16);
    SymMultInv[i] = new Int32Array(16);
  }
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      CubieCube.cornMultFull(CubeSym[i], CubeSym[j], c);
      for (let k = 0; k < 16; k++) {
        if (CubeSym[k].ca.every((v, idx) => v === c.ca[idx])) {
          SymMult[i][j] = k;
          SymMultInv[k][j] = i;
          break;
        }
      }
    }
  }
  for (let j = 0; j < 18; j++) {
    for (let s = 0; s < 16; s++) {
      if (!SymMove[s]) SymMove[s] = new Int32Array(18);
      if (!SymMoveUD[s]) SymMoveUD[s] = new Int32Array(18);
      CubieCube.cornConjugate(moveCube[j], SymMultInv[0][s], c);
      for (let m = 0; m < 18; m++) {
        if (moveCube[m].ca.every((v, idx) => v === c.ca[idx])) {
          SymMove[s][j] = m;
          SymMoveUD[s][std2ud[j]] = std2ud[m];
          break;
        }
      }
      if (s % 2 === 0) Sym8Move[(j << 3) | (s >> 1)] = SymMove[s][j];
    }
  }
  for (let i = 0; i < 18; i++) {
    moveCubeSym[i] = Number(moveCube[i].selfSymmetry());
    let j = i;
    for (let s = 0; s < 48; s++) {
      if (SymMove[s % 16][j] < i) firstMoveSym[s] |= 1 << i;
      if (s % 16 === 15) j = urfMove[2][j];
    }
  }
}

/** Build the class-index <-> representative maps for one coordinate. */
function initSym2Raw(nRaw, sym2Raw, raw2Sym, symState, coord) {
  const c = new CubieCube();
  const d = new CubieCube();
  let count = 0;
  const symInc = coord >= 2 ? 1 : 2;
  const isEdge = coord !== 1;
  for (let i = 0; i < nRaw; i++) {
    if (raw2Sym[i] !== 0) continue;
    if (coord === 0) c.setFlip(i);
    else if (coord === 1) c.setTwist(i);
    else c.setEPerm(i);
    for (let s = 0; s < 16; s += symInc) {
      if (isEdge) CubieCube.edgeConjugate(c, s, d);
      else CubieCube.cornConjugate(c, s, d);
      let idx;
      if (coord === 0) idx = d.getFlip();
      else if (coord === 1) idx = d.getTwist();
      else idx = d.getEPerm();
      if (coord === 0) FlipS2RF[(count << 3) | (s >> 1)] = idx;
      if (idx === i) symState[count] |= 1 << (s / symInc);
      raw2Sym[idx] = ((count << 4) | s) / symInc;
    }
    sym2Raw[count++] = i;
  }
  return count;
}

function initPermSym2Raw() {
  initSym2Raw(N_PERM, EPermS2R, EPermR2S, SymStatePerm, 2);
  const cc = new CubieCube();
  for (let i = 0; i < N_PERM_SYM; i++) {
    cc.setEPerm(EPermS2R[i]);
    Perm2CombP[i] = getComb(cc.ea, 0, true) + getNParity(EPermS2R[i], 8) * 70;
    cc.invCubieCube();
    PermInvEdgeSym[i] = cc.getEPermSym();
  }
  for (let i = 0; i < N_MPERM; i++) {
    cc.setMPerm(i);
    cc.invCubieCube();
    MPermInv[i] = cc.getMPerm();
  }
}

// ------------------------------------------------------------------ move index maps

/** Phase-2 moves in standard numbering: U,U2,U',R2,F2,D,D2,D',L2,B2. */
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
/**
 * ud2std: all 18 std moves, phase-2 moves first (indices 0-9), then the 8
 * remaining moves (indices 10-17). The full 18-element form is required:
 * SymMoveUD is built by indexing std2ud over ALL 18 moves, and a 10-element
 * ud2std leaves std2ud incomplete, which corrupts SymMoveUD (column 0 wrong
 * for syms 4-15, columns 10-17 zero) and with it every phase-2 coordinate
 * update that conjugates the U move.
 */
export const ud2std = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16, 3, 5, 6, 8, 12, 14, 15, 17];
export const std2ud = new Int32Array(18);
for (let i = 0; i < 18; i++) std2ud[ud2std[i]] = i;
/** ckmv2bit[i]: bitmask of phase-2 moves disallowed after move i. */
export const ckmv2bit = new Int32Array(11);
for (let i = 0; i < 10; i++) {
  const ix = ((ud2std[i] / 3) | 0);
  let mask = 0;
  for (let j = 0; j < 10; j++) {
    const jx = ((ud2std[j] / 3) | 0);
    if (ix === jx || (ix % 3 === jx % 3 && ix >= jx)) mask |= 1 << j;
  }
  ckmv2bit[i] = mask;
}

/** Symmetry index of the inverse of a sym-reduced perm coordinate. */
export function getPermSymInv(idx, sym, isCorner) {
  let idxi = PermInvEdgeSym[idx];
  if (isCorner) idxi = eSym2CSym(idxi);
  return (idxi & 0xfff0) | SymMult[idxi & 0xf][sym];
}

/** Moves to skip for a state with self-symmetry mask ssym (32-bit). */
export function getSkipMoves(ssym) {
  let ret = 0;
  for (let i = 1; (ssym >>>= 1) !== 0; i++) {
    if ((ssym & 1) === 1) ret |= firstMoveSym[i];
  }
  return ret;
}

let _symReady = false;
/** Build all symmetry tables (once). Must run before any coordinate use. */
export function initSymmetry() {
  if (_symReady) return;
  initMove();
  initSym();
  initSym2Raw(N_FLIP, FlipS2R, FlipR2S, SymStateFlip, 0);
  initSym2Raw(N_TWIST, TwistS2R, TwistR2S, SymStateTwist, 1);
  initPermSym2Raw();
  _symReady = true;
}
