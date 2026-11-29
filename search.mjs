// Two-phase search driver (original implementation of the published
// symmetry-reduced two-phase method).
//
// A solve is one call: the search iterates phase-1 length upward over the
// 6 URF views (3 axes x inverse), each phase-1 state that reaches the
// subgroup <U,D,R2,F2,L2,B2> is finished by a phase-2 search, and after a
// solution is found the probe driver keeps hunting shorter ones until the
// deterministic probe budget is spent. Pre-moves (short prefixes tried
// before phase 1) break symmetry dead-ends. Budgets are node/probe counts
// only, never the clock, so two runs are byte-identical.

import {
  CubieCube, moveCube, SymMult, SymMove, SymMoveUD, SymMultInv, Sym8Move,
  getPermSymInv, getSkipMoves, urfMove, ud2std, std2ud, ckmv2bit,
  moveCubeSym, Perm2CombP, MPermInv, FlipS2RF,
  N_MPERM, N_SLICE,
} from './cube.mjs';
import {
  UDSliceMove, UDSliceConj, TwistMove, FlipMove, N_COMB,
  CPermMove, EPermMove, MPermMove, MPermConj, CCombPMove, CCombPConj,
  UDSliceTwistPrun, UDSliceFlipPrun, TwistFlipPrun, MCPermPrun, EPermCCombPPrun,
  getPruning, initTables,
} from './coord.mjs';

const MAX_PRE_MOVES = 20;
const MIN_P1LENGTH_PRE = 7;
const MAX_DEPTH2 = 12;

// ------------------------------------------------------------------ coord node

/** Phase-1 state: symmetry-reduced coordinates + pruning value. */
class CoordNode {
  constructor() {
    this.twist = 0; this.tsym = 0;
    this.flip = 0; this.fsym = 0;
    this.slice = 0; this.prun = 0;
    this.twistc = 0; this.flipc = 0;
  }

  set(o) {
    this.twist = o.twist; this.tsym = o.tsym;
    this.flip = o.flip; this.fsym = o.fsym;
    this.slice = o.slice; this.prun = o.prun;
    this.twistc = o.twistc; this.flipc = o.flipc;
  }

  /** Fill from a cubie cube; false when the pruning already exceeds depth. */
  setWithPrun(cc, depth) {
    const tw = cc.getTwistSym();
    const fl = cc.getFlipSym();
    this.tsym = tw & 7;
    this.twist = tw >> 3;
    this.prun = getPruning(TwistFlipPrun, (this.twist << 11) | FlipS2RF[fl ^ this.tsym]);
    if (this.prun > depth) return false;
    this.fsym = fl & 7;
    this.flip = fl >> 3;
    this.slice = cc.getUDSlice();
    this.prun = Math.max(this.prun, Math.max(
      getPruning(UDSliceTwistPrun, this.twist * N_SLICE + UDSliceConj[this.slice][this.tsym]),
      getPruning(UDSliceFlipPrun, this.flip * N_SLICE + UDSliceConj[this.slice][this.fsym])));
    if (this.prun > depth) return false;
    const pc = new CubieCube();
    CubieCube.cornConjugate(cc, 1, pc);
    CubieCube.edgeConjugate(cc, 1, pc);
    this.twistc = pc.getTwistSym();
    this.flipc = pc.getFlipSym();
    this.prun = Math.max(this.prun, getPruning(TwistFlipPrun,
      ((this.twistc >> 3) << 11) | FlipS2RF[this.flipc ^ (this.twistc & 7)]));
    return this.prun <= depth;
  }

  /** Child state after move m from parent cc; returns the pruning value. */
  doMovePrun(cc, m) {
    this.slice = UDSliceMove[cc.slice][m];
    const fl = FlipMove[cc.flip][Sym8Move[(m << 3) | cc.fsym]];
    this.fsym = (fl & 7) ^ cc.fsym;
    this.flip = fl >> 3;
    const tw = TwistMove[cc.twist][Sym8Move[(m << 3) | cc.tsym]];
    this.tsym = (tw & 7) ^ cc.tsym;
    this.twist = tw >> 3;
    this.prun = Math.max(
      Math.max(
        getPruning(UDSliceTwistPrun, this.twist * N_SLICE + UDSliceConj[this.slice][this.tsym]),
        getPruning(UDSliceFlipPrun, this.flip * N_SLICE + UDSliceConj[this.slice][this.fsym])),
      getPruning(TwistFlipPrun, (this.twist << 11) | FlipS2RF[(this.flip << 3) | (this.fsym ^ this.tsym)]));
    return this.prun;
  }

  /** Conjugated pruning of the child after move m from parent cc. */
  doMovePrunConj(cc, m) {
    const mm = SymMove[3][m];
    const fc = FlipMove[cc.flipc >> 3][Sym8Move[(mm << 3) | (cc.flipc & 7)]] ^ (cc.flipc & 7);
    const tc = TwistMove[cc.twistc >> 3][Sym8Move[(mm << 3) | (cc.twistc & 7)]] ^ (cc.twistc & 7);
    this.flipc = fc;
    this.twistc = tc;
    return getPruning(TwistFlipPrun, ((tc >> 3) << 11) | FlipS2RF[fc ^ (tc & 7)]);
  }
}

// ------------------------------------------------------------------ solution assembly

/** Merges appended moves: same-face powers combine, opposite faces commute. */
class SolutionBuilder {
  constructor() {
    this.moves = [];
    this.depth1 = 0;
    this.urfIdx = 0;
  }

  appendSolMove(curMove) {
    const L = this.moves.length;
    if (L === 0) {
      this.moves.push(curMove);
      return;
    }
    const axisCur = (curMove / 3) | 0;
    const axisLast = (this.moves[L - 1] / 3) | 0;
    if (axisCur === axisLast) {
      const pow = ((curMove % 3) + (this.moves[L - 1] % 3) + 1) % 4;
      if (pow === 3) this.moves.pop();
      else this.moves[L - 1] = axisCur * 3 + pow;
      return;
    }
    if (L > 1 && axisCur % 3 === axisLast % 3 && axisCur === ((this.moves[L - 2] / 3) | 0)) {
      const pow = ((curMove % 3) + (this.moves[L - 2] % 3) + 1) % 4;
      if (pow === 3) {
        this.moves[L - 2] = this.moves[L - 1];
        this.moves.pop();
      } else {
        this.moves[L - 2] = axisCur * 3 + pow;
      }
      return;
    }
    this.moves.push(curMove);
  }

  /** Final move list in standard numbering, mapped out of the URF view. */
  toMoves() {
    const urf = this.urfIdx;
    const out = [];
    if (urf < 3) {
      for (let s = 0; s < this.moves.length; s++) out.push(urfMove[urf][this.moves[s]]);
    } else {
      for (let s = this.moves.length - 1; s >= 0; s--) out.push(urfMove[urf][this.moves[s]]);
    }
    return out;
  }
}

// ------------------------------------------------------------------ the search

export class Solver {
  constructor() {
    this.move = new Int32Array(31);
    this.nodeUD = Array.from({ length: 21 }, () => new CoordNode());
    this.phase1Cubie = Array.from({ length: 21 }, () => new CubieCube());
    this.urfCubieCube = Array.from({ length: 6 }, () => new CubieCube());
    this.urfCoordCube = Array.from({ length: 6 }, () => new CoordNode());
    this.preMoveCubes = Array.from({ length: MAX_PRE_MOVES + 1 }, () => new CubieCube());
    this.preMoves = new Int32Array(MAX_PRE_MOVES);
    this.cc = new CubieCube();
    this.solution = null;
    this.solLen = 0;
    this.probe = 0;
    this.probeMax = 0;
    this.probeMin = 0;
    this.length1 = 0;
    this.depth1 = 0;
    this.maxDep2 = 0;
    this.urfIdx = 0;
    this.valid1 = 0;
    this.allowShorter = false;
    this.isRec = false;
    this.selfSym = 0n;
    this.conjMask = 0;
    this.preMoveLen = 0;
    this.maxPreMoves = 0;
  }

  /**
   * Solve one facelet string. Returns { moves, length, probes, error }.
   * maxDepth caps the total length; probeMin/probeMax bound the hunt for
   * shorter solutions (probeMin == probeMax == budget is the usual call).
   */
  solve(facelets, maxDepth, probeMax, probeMin) {
    const cc = CubieCube.fromFacelets(facelets);
    if (cc === null) return { moves: null, length: 0, probes: 0, error: 'bad facelets' };
    if (cc.verify() !== 0) return { moves: null, length: 0, probes: 0, error: 'unsolvable' };
    this.cc = cc;
    this.solLen = maxDepth + 1;
    this.probe = 0;
    this.probeMax = probeMax;
    this.probeMin = Math.min(probeMin, probeMax);
    this.solution = null;
    this.isRec = false;
    this.valid1 = 0;
    this.depth1 = 0;
    this.length1 = 0;
    this.urfIdx = 0;
    this.initSearch();
    const found = this.search();
    if (!found) return { moves: null, length: 0, probes: this.probe, error: 'no solution' };
    return { moves: found.toMoves(), length: found.moves.length, probes: this.probe, error: null };
  }

  /** Continue hunting for a shorter solution; null when none was found. */
  next(probeMax, probeMin) {
    this.probe = 0;
    this.probeMax = probeMax;
    this.probeMin = Math.min(probeMin, probeMax);
    this.solution = null;
    this.isRec = true;
    const found = this.search();
    return found;
  }

  initSearch() {
    this.conjMask = 0;
    this.selfSym = this.cc.selfSymmetry();
    if (((this.selfSym >> 16n) & 0xffffn) !== 0n) this.conjMask |= 0x12;
    if (((this.selfSym >> 32n) & 0xffffn) !== 0n) this.conjMask |= 0x24;
    if (((this.selfSym >> 48n) & 0xffffn) !== 0n) this.conjMask |= 0x38;
    this.selfSym &= 0xffffffffffffn;
    this.maxPreMoves = this.conjMask > 7 ? 0 : MAX_PRE_MOVES;
    const cc = this.cc.clone();
    for (let i = 0; i < 6; i++) {
      this.urfCubieCube[i].copy(cc);
      this.urfCoordCube[i].setWithPrun(this.urfCubieCube[i], 20);
      cc.urfConjugate();
      if (i % 3 === 2) cc.invCubieCube();
    }
  }

  search() {
    for (this.length1 = this.isRec ? this.length1 : 0; this.length1 < this.solLen; this.length1++) {
      this.maxDep2 = Math.min(MAX_DEPTH2, this.solLen - this.length1 - 1);
      for (this.urfIdx = this.isRec ? this.urfIdx : 0; this.urfIdx < 6; this.urfIdx++) {
        if ((this.conjMask & (1 << this.urfIdx)) !== 0) continue;
        if (this.phase1PreMoves(this.maxPreMoves, -30, this.urfCubieCube[this.urfIdx], Number(this.selfSym & 0xffffn)) === 0) {
          return this.solution;
        }
      }
    }
    return this.solution;
  }

  phase1PreMoves(maxl, lm, cc, ssym) {
    this.preMoveLen = this.maxPreMoves - maxl;
    if (this.isRec
      ? this.depth1 === this.length1 - this.preMoveLen
      : (this.preMoveLen === 0 || ((0x36FB7 >> lm) & 1) === 0)) {
      this.depth1 = this.length1 - this.preMoveLen;
      this.phase1Cubie[0] = cc;
      this.allowShorter = this.depth1 === MIN_P1LENGTH_PRE && this.preMoveLen !== 0;
      if (this.nodeUD[this.depth1 + 1].setWithPrun(cc, this.depth1)
        && this.phase1(this.nodeUD[this.depth1 + 1], ssym, this.depth1, -1) === 0) {
        return 0;
      }
    }
    if (maxl === 0 || this.preMoveLen + MIN_P1LENGTH_PRE >= this.length1) return 1;
    const skipMoves = getSkipMoves(ssym) | ((maxl === 1 || this.preMoveLen + 1 + MIN_P1LENGTH_PRE >= this.length1) ? 0x36FB7 : 0);
    const lmAxis = ((lm / 3) | 0) * 3;
    for (let m = 0; m < 18; m++) {
      if (m === lmAxis || m === lmAxis - 9 || m === lmAxis + 9) {
        m += 2;
        continue;
      }
      if ((this.isRec && m !== this.preMoves[this.maxPreMoves - maxl]) || (skipMoves & (1 << m)) !== 0) continue;
      CubieCube.cornMult(moveCube[m], cc, this.preMoveCubes[maxl]);
      CubieCube.edgeMult(moveCube[m], cc, this.preMoveCubes[maxl]);
      this.preMoves[this.maxPreMoves - maxl] = m;
      const ret = this.phase1PreMoves(maxl - 1, m, this.preMoveCubes[maxl], ssym & moveCubeSym[m]);
      if (ret === 0) return 0;
    }
    return 1;
  }

  phase1(node, ssym, maxl, lm) {
    if (node.prun === 0 && maxl < 5) {
      if (this.allowShorter || maxl === 0) {
        this.depth1 -= maxl;
        const ret = this.initPhase2Pre();
        this.depth1 += maxl;
        return ret;
      }
      return 1;
    }
    const skipMoves = getSkipMoves(ssym);
    for (let axis = 0; axis < 18; axis += 3) {
      if (axis === lm || axis === lm - 9) continue;
      for (let power = 0; power < 3; power++) {
        const m = axis + power;
        if ((this.isRec && m !== this.move[this.depth1 - maxl])
          || (skipMoves !== 0 && (skipMoves & (1 << m)) !== 0)) continue;
        const prun = this.nodeUD[maxl].doMovePrun(node, m);
        if (prun > maxl) break;
        if (prun === maxl) continue;
        const prunC = this.nodeUD[maxl].doMovePrunConj(node, m);
        if (prunC > maxl) break;
        if (prunC === maxl) continue;
        this.move[this.depth1 - maxl] = m;
        this.valid1 = Math.min(this.valid1, this.depth1 - maxl);
        const ret = this.phase1(this.nodeUD[maxl], ssym & moveCubeSym[m], maxl - 1, axis);
        if (ret === 0) return 0;
        if (ret >= 2) break;
      }
    }
    return 1;
  }

  initPhase2Pre() {
    this.isRec = false;
    if (this.probe >= (this.solution === null ? this.probeMax : this.probeMin)) return 0;
    ++this.probe;
    for (let i = this.valid1; i < this.depth1; i++) {
      CubieCube.cornMult(this.phase1Cubie[i], moveCube[this.move[i]], this.phase1Cubie[i + 1]);
      CubieCube.edgeMult(this.phase1Cubie[i], moveCube[this.move[i]], this.phase1Cubie[i + 1]);
    }
    this.valid1 = this.depth1;

    let p2corn = this.phase1Cubie[this.depth1].getCPermSym();
    let p2csym = p2corn & 0xf;
    p2corn >>= 4;
    let p2edge = this.phase1Cubie[this.depth1].getEPermSym();
    let p2esym = p2edge & 0xf;
    p2edge >>= 4;
    let p2mid = this.phase1Cubie[this.depth1].getMPerm();
    let edgei = getPermSymInv(p2edge, p2esym, false);
    let corni = getPermSymInv(p2corn, p2csym, true);

    const lastMove = this.depth1 === 0 ? -1 : this.move[this.depth1 - 1];
    const lastPre = this.preMoveLen === 0 ? -1 : this.preMoves[this.preMoveLen - 1];

    let ret = 0;
    const p2switchMax = (this.preMoveLen === 0 ? 1 : 2) * (this.depth1 === 0 ? 1 : 2);
    for (let p2switch = 0, p2switchMask = (1 << p2switchMax) - 1; p2switch < p2switchMax; p2switch++) {
      if ((p2switchMask >> p2switch & 1) !== 0) {
        p2switchMask &= ~(1 << p2switch);
        ret = this.initPhase2(p2corn, p2csym, p2edge, p2esym, p2mid, edgei, corni);
        if (ret === 0 || ret > 2) break;
        if (ret === 2) p2switchMask &= 0x4 << p2switch;
      }
      if (p2switchMask === 0) break;
      if ((p2switch & 1) === 0 && this.depth1 > 0) {
        const m = std2ud[(((lastMove / 3) | 0) * 3) + 1];
        this.move[this.depth1 - 1] = ud2std[m] * 2 - this.move[this.depth1 - 1];
        p2mid = MPermMove[p2mid][m];
        p2corn = CPermMove[p2corn][SymMoveUD[p2csym][m]];
        p2csym = SymMult[p2corn & 0xf][p2csym];
        p2corn >>= 4;
        p2edge = EPermMove[p2edge][SymMoveUD[p2esym][m]];
        p2esym = SymMult[p2edge & 0xf][p2esym];
        p2edge >>= 4;
        corni = getPermSymInv(p2corn, p2csym, true);
        edgei = getPermSymInv(p2edge, p2esym, false);
      } else if (this.preMoveLen > 0) {
        const m = std2ud[(((lastPre / 3) | 0) * 3) + 1];
        this.preMoves[this.preMoveLen - 1] = ud2std[m] * 2 - this.preMoves[this.preMoveLen - 1];
        p2mid = MPermInv[MPermMove[MPermInv[p2mid]][m]];
        p2corn = CPermMove[corni >> 4][SymMoveUD[corni & 0xf][m]];
        corni = (p2corn & ~0xf) | SymMult[p2corn & 0xf][corni & 0xf];
        p2corn = getPermSymInv(corni >> 4, corni & 0xf, true);
        p2csym = p2corn & 0xf;
        p2corn >>= 4;
        p2edge = EPermMove[edgei >> 4][SymMoveUD[edgei & 0xf][m]];
        edgei = (p2edge & ~0xf) | SymMult[p2edge & 0xf][edgei & 0xf];
        p2edge = getPermSymInv(edgei >> 4, edgei & 0xf, false);
        p2esym = p2edge & 0xf;
        p2edge >>= 4;
      }
    }
    if (this.depth1 > 0) this.move[this.depth1 - 1] = lastMove;
    if (this.preMoveLen > 0) this.preMoves[this.preMoveLen - 1] = lastPre;
    return ret === 0 ? 0 : 2;
  }

  initPhase2(p2corn, p2csym, p2edge, p2esym, p2mid, edgei, corni) {
    const prun = Math.max(
      getPruning(EPermCCombPPrun,
        ((edgei >> 4) * N_COMB) + CCombPConj[Perm2CombP[corni >> 4] & 0xff][SymMultInv[edgei & 0xf][corni & 0xf]]),
      Math.max(
        getPruning(EPermCCombPPrun,
          p2edge * N_COMB + CCombPConj[Perm2CombP[p2corn] & 0xff][SymMultInv[p2esym][p2csym]]),
        getPruning(MCPermPrun, p2corn * N_MPERM + MPermConj[p2mid][p2csym])));
    if (prun > this.maxDep2) return prun - this.maxDep2;

    let depth2;
    for (depth2 = this.maxDep2; depth2 >= prun; depth2--) {
      const r = this.phase2(p2edge, p2esym, p2corn, p2csym, p2mid, depth2, this.depth1, 10);
      if (r < 0) break;
      depth2 -= r;
      this.solLen = 0;
      const sol = new SolutionBuilder();
      sol.depth1 = this.depth1;
      sol.urfIdx = this.urfIdx;
      for (let i = 0; i < this.depth1 + depth2; i++) sol.appendSolMove(this.move[i]);
      for (let i = this.preMoveLen - 1; i >= 0; i--) sol.appendSolMove(this.preMoves[i]);
      this.solution = sol;
      this.solLen = sol.moves.length;
    }
    if (depth2 !== this.maxDep2) {
      this.maxDep2 = Math.min(MAX_DEPTH2, this.solLen - this.length1 - 1);
      return this.probe >= this.probeMin ? 0 : 1;
    }
    return 1;
  }

  phase2(edge, esym, corn, csym, mid, maxl, depth, lm) {
    if (edge === 0 && corn === 0 && mid === 0) return maxl;
    const moveMask = ckmv2bit[lm];
    for (let m = 0; m < 10; m++) {
      if ((moveMask >> m & 1) !== 0) {
        m += (0x42 >> m) & 3;
        continue;
      }
      const midx = MPermMove[mid][m];
      let cornx = CPermMove[corn][SymMoveUD[csym][m]];
      const csymx = SymMult[cornx & 0xf][csym];
      cornx >>= 4;
      let edgex = EPermMove[edge][SymMoveUD[esym][m]];
      const esymx = SymMult[edgex & 0xf][esym];
      edgex >>= 4;
      const edgei = getPermSymInv(edgex, esymx, false);
      const corni = getPermSymInv(cornx, csymx, true);
      let prun = getPruning(EPermCCombPPrun,
        ((edgei >> 4) * N_COMB) + CCombPConj[Perm2CombP[corni >> 4] & 0xff][SymMultInv[edgei & 0xf][corni & 0xf]]);
      if (prun > maxl + 1) return maxl - prun + 1;
      if (prun >= maxl) {
        m += ((0x42 >> m) & 3) & (maxl - prun);
        continue;
      }
      prun = Math.max(
        getPruning(MCPermPrun, cornx * N_MPERM + MPermConj[midx][csymx]),
        getPruning(EPermCCombPPrun, edgex * N_COMB + CCombPConj[Perm2CombP[cornx] & 0xff][SymMultInv[esymx][csymx]]));
      if (prun >= maxl) {
        m += ((0x42 >> m) & 3) & (maxl - prun);
        continue;
      }
      const ret = this.phase2(edgex, esymx, cornx, csymx, midx, maxl - 1, depth + 1, m);
      if (ret >= 0) {
        this.move[depth] = ud2std[m];
        return ret;
      }
      if (ret < -2) break;
      if (ret < -1) m += (0x42 >> m) & 3;
    }
    return -1;
  }
}

export { initTables };
