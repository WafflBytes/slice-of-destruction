import { MATS, Mat } from './materials.ts';

/** Bond graph of a blueprint in CSR form plus everything the load solver needs. */
export interface BondGraph {
  n: number;
  mass: Float32Array;          // kg per piece
  anchored: Uint8Array;        // 1 = rests on the foundation / ground
  adjStart: Int32Array; adjPiece: Int32Array; adjBond: Int32Array;
  bondA: Int32Array; bondB: Int32Array;
  bondFixed: Uint8Array;       // 1 = nailed/glued, 0 = merely resting on top
  bondCap: Float32Array;       // N
  costAB: Float32Array;        // support distance when A is carried by B
  costBA: Float32Array;        // support distance when B is carried by A
  bx: Float32Array; by: Float32Array; bz: Float32Array; // contact centre
}

const TAU = 0.35;
/** Design load factor: structures are calibrated to stand at this many g, so losing a few supports really hurts. */
export const LOAD = { k: 27 };
let heapN = 0;
let heapI = new Int32Array(8192), heapD = new Float32Array(8192);
function push(i: number, d: number) {
  if (heapN >= heapI.length) { const a = new Int32Array(heapN * 2), b = new Float32Array(heapN * 2); a.set(heapI); b.set(heapD); heapI = a; heapD = b; }
  let k = heapN++;
  while (k > 0) { const p = (k - 1) >> 1; if (heapD[p] <= d) break; heapD[k] = heapD[p]; heapI[k] = heapI[p]; k = p; }
  heapD[k] = d; heapI[k] = i;
}
function pop(): number {
  const r = heapI[0]; heapN--;
  if (heapN > 0) {
    const d = heapD[heapN], i = heapI[heapN]; let k = 0;
    for (;;) { let c = 2 * k + 1; if (c >= heapN) break; if (c + 1 < heapN && heapD[c + 1] < heapD[c]) c++; if (heapD[c] >= d) break; heapD[k] = heapD[c]; heapI[k] = heapI[c]; k = c; }
    heapD[k] = d; heapI[k] = i;
  }
  return r;
}

export interface SolveOut { dist: Float32Array; load: Float32Array; ratio: Float32Array; order: Int32Array; count: number }
export const makeSolveOut = (n: number, nb: number): SolveOut => ({ dist: new Float32Array(n), load: new Float32Array(n), ratio: new Float32Array(nb), order: new Int32Array(n), count: 0 });

/**
 * Load-path solver. Dijkstra from the foundation gives every piece its "support distance"
 * (cheap straight down, expensive sideways, very expensive hanging). Weight then flows down that
 * gradient, shared between neighbours by stiffness, which yields a stress ratio per bond.
 * Pieces with dist = Infinity have lost all support.
 */
export function solve(g: BondGraph, attached: Uint8Array | null, off: number, health: Float32Array | null, out: SolveOut) {
  const { n, adjStart, adjPiece, adjBond, bondA, bondFixed, bondCap, costAB, costBA } = g;
  const { dist, load, ratio, order } = out;
  dist.fill(Infinity, 0, n); ratio.fill(0); heapN = 0; let cnt = 0;
  for (let i = 0; i < n; i++) {
    load[i] = g.mass[i] * 9.81 * LOAD.k;
    if (g.anchored[i] && (!attached || attached[off + i] === 1)) { dist[i] = 0; push(i, 0); }
  }
  while (heapN > 0) {
    const d = heapD[0]; const j = pop();
    if (d > dist[j]) continue;
    order[cnt++] = j;
    for (let k = adjStart[j]; k < adjStart[j + 1]; k++) {
      const i = adjPiece[k], b = adjBond[k];
      if (attached && attached[off + i] !== 1) continue;
      if (health && health[b] <= 0) continue;
      const c = bondA[b] === i ? costAB[b] : costBA[b]; // i carried by j
      const nd = Math.fround(d + c);
      if (nd < dist[i]) { dist[i] = nd; push(i, nd); }
    }
  }
  out.count = cnt;
  for (let q = cnt - 1; q >= 0; q--) {
    const i = order[q]; if (dist[i] === 0) continue;
    let sum = 0;
    const s = adjStart[i], e = adjStart[i + 1];
    for (let k = s; k < e; k++) {
      const j = adjPiece[k], b = adjBond[k];
      if (!(dist[j] < dist[i]) || (health && health[b] <= 0)) continue;
      const c = bondA[b] === i ? costAB[b] : costBA[b]; if (c === Infinity) continue;
      sum += bondCap[b] * Math.exp(-(c + dist[j] - dist[i]) / TAU);
    }
    if (sum <= 0) continue;
    const L = load[i] / sum;
    for (let k = s; k < e; k++) {
      const j = adjPiece[k], b = adjBond[k];
      if (!(dist[j] < dist[i]) || (health && health[b] <= 0)) continue;
      const c = bondA[b] === i ? costAB[b] : costBA[b]; if (c === Infinity) continue;
      const share = L * bondCap[b] * Math.exp(-(c + dist[j] - dist[i]) / TAU);
      load[j] += share;
      const h = health ? health[b] : 1;
      // Sideways and hanging transfers are far more stressful than pure compression.
      const stress = c < 0.2 ? 0.15 : 0.6 + c * 1.6;
      const r = share * stress / (bondCap[b] * h);
      if (r > ratio[b]) ratio[b] = r;
    }
  }
  void bondFixed;
}

export const pairCap = (a: Mat, b: Mat, area: number) => {
  const A = MATS[a], B = MATS[b];
  return Math.max(Math.min(A.minCap, B.minCap), Math.min(A.strength, B.strength) * area);
};
