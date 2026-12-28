/** Cheaper index lists over the same vertices: what is hidden inside a wall, or too fine to see, is left out. */
import type { Blueprint } from './blueprint.ts';

/**
 * Vertex clustering: vertices in the same cell (edge length `cell`, m) become one, triangles that collapse are dropped.
 * `key` keeps apart what must not be merged, such as other colours; leave it out for shadows, where only the outline counts.
 */
export function simplify(pos: ArrayLike<number>, idx: ArrayLike<number>, cell: number, key?: (i: number) => number): Uint32Array {
  const n = pos.length / 3, to = new Int32Array(n).fill(-1), first = new Map<string, number>(), out: number[] = [], seen = new Set<string>();
  for (let q = 0; q < idx.length; q++) { const i = idx[q]; if (to[i] >= 0) continue; const k = `${Math.round(pos[i * 3] / cell)},${Math.round(pos[i * 3 + 1] / cell)},${Math.round(pos[i * 3 + 2] / cell)},${key ? key(i) : 0}`; const f = first.get(k); if (f === undefined) { first.set(k, i); to[i] = i; } else to[i] = f; }
  for (let t = 0; t < idx.length; t += 3) { const a = to[idx[t]], b = to[idx[t + 1]], c = to[idx[t + 2]]; if (a === b || b === c || a === c) continue; const m = Math.min(a, b, c), k = m === a ? `${a},${b},${c}` : m === b ? `${b},${c},${a}` : `${c},${a},${b}`; if (seen.has(k)) continue; seen.add(k); out.push(a, b, c); }
  return Uint32Array.from(out);
}

/** Index lists for a bucket seen from afar, one per cell size. Faces of another direction, texture or colour stay apart, and so do the pieces if they may move. */
export function distant(bp: Blueprint, idx: ArrayLike<number>, cells: number[], loose: boolean): Uint32Array[] {
  const m = bp.opaque!, P = bp.pieces, N = m.nrm, F = m.info, at = new Float32Array(m.pos.length); for (let i = 0; i < at.length / 3; i++) { const c = P[m.piece[i]].c; for (let a = 0; a < 3; a++) at[i * 3 + a] = m.pos[i * 3 + a] + c[a]; }
  const key = (i: number) => { const x = N[i * 4], y = N[i * 4 + 1], z = N[i * 4 + 2], a = Math.abs(x), b = Math.abs(y), e = Math.abs(z); return (a > b && a > e ? (x > 0 ? 0 : 1) : b > e ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5) + 6 * (F[i * 4] + 64 * F[i * 4 + 1]) + (loose ? 1e6 * m.piece[i] : 0); };
  return cells.map(c => simplify(at, idx, c, key));
}

/** 1 for every triangle of the opaque bucket that lies flat against another piece: nobody can see it while the building is intact. */
export function covered(bp: Blueprint): Uint8Array {
  const m = bp.opaque!, P = bp.pieces, G = bp.grid, I = m.index, nt = I.length / 3, hid = new Uint8Array(nt), nrm = new Float32Array(nt * 3), planes: number[][] = P.map(() => []); const v = new Float32Array(nt * 9);
  for (let t = 0; t < nt; t++) {
    const p = m.piece[I[t * 3]], c = P[p].c, o = t * 9; for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) v[o + k * 3 + a] = m.pos[I[t * 3 + k] * 3 + a] + c[a];
    const ax = v[o + 3] - v[o], ay = v[o + 4] - v[o + 1], az = v[o + 5] - v[o + 2], bx = v[o + 6] - v[o], by = v[o + 7] - v[o + 1], bz = v[o + 8] - v[o + 2]; let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const l = Math.hypot(x, y, z); if (l < 1e-9) { hid[t] = 1; continue; }
    x /= l; y /= l; z /= l; nrm[t * 3] = x; nrm[t * 3 + 1] = y; nrm[t * 3 + 2] = z; const L = planes[p]; let known = false; for (let i = 0; i < L.length; i += 4) if (L[i] * x + L[i + 1] * y + L[i + 2] * z > 0.9999) { known = true; break; } if (!known) L.push(x, y, z, x * v[o] + y * v[o + 1] + z * v[o + 2]);
  }
  /** Is there another piece at this point? Pieces are convex, so being behind all their faces means being inside. */
  const solid = (x: number, y: number, z: number, own: number) => {
    const cx = Math.floor(x - G.ox), cy = Math.floor(y - G.oy), cz = Math.floor(z - G.oz); if (cx < 0 || cy < 0 || cz < 0 || cx >= G.nx || cy >= G.ny || cz >= G.nz) return false; const c = cx + G.nx * (cy + G.ny * cz);
    for (let e = G.start[c]; e < G.start[c + 1]; e++) { const i = G.items[e], q = P[i], L = planes[i]; if (i === own || !L.length || x < q.min[0] || y < q.min[1] || z < q.min[2] || x > q.max[0] || y > q.max[1] || z > q.max[2]) continue; let inside = true; for (let k = 0; k < L.length; k += 4) if (L[k] * x + L[k + 1] * y + L[k + 2] * z > L[k + 3] + 1e-4) { inside = false; break; } if (inside) return true; }
    return false;
  };
  for (let t = 0; t < nt; t++) {
    if (hid[t]) continue; const o = t * 9, p = m.piece[I[t * 3]], x = nrm[t * 3] * 0.012, y = nrm[t * 3 + 1] * 0.012, z = nrm[t * 3 + 2] * 0.012, gx = (v[o] + v[o + 3] + v[o + 6]) / 3, gy = (v[o + 1] + v[o + 4] + v[o + 7]) / 3, gz = (v[o + 2] + v[o + 5] + v[o + 8]) / 3;
    let all = solid(gx + x, gy + y, gz + z, p); for (let k = 0; k < 3 && all; k++) all = solid(v[o + k * 3] * 0.94 + gx * 0.06 + x, v[o + k * 3 + 1] * 0.94 + gy * 0.06 + y, v[o + k * 3 + 2] * 0.94 + gz * 0.06 + z, p); if (all) hid[t] = 1;
  }
  return hid;
}
