/** Small modelling helpers on top of BlueprintBuilder: multi-box pieces, rounded boxes, turned shapes, prisms. */
import { type BlueprintBuilder, type FaceSpec, type PieceOpts } from '../../core/blueprint.ts';
import { Mat, Tex, TEX_SCALE } from '../../core/materials.ts';
import { type Q4, type V2, type V3, add, cross, dot, norm, qAxis, qIdent, qRot, sub } from '../../core/math.ts';

/** Palette slots shared by all houses. Slot 0 is always white. */
export const C = { white: 0, ext: 1, trim: 2, roof: 3, acc: 4, wallA: 5, wallB: 6, wallC: 7, lamp: 8, floor: 9, fabA: 10, fabB: 11, woodD: 12, woodL: 13, cab: 14, dark: 15 } as const;
export const f = (tex: Tex, tint = 0, ao = 1): FaceSpec => ({ tex, tint, ao });
export const glow = (tint: number = C.lamp): FaceSpec => ({ tex: Tex.Glow, tint, glow: true });
export const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1];
export const rx = (a: number) => qAxis(X, a), ry = (a: number) => qAxis(Y, a), rz = (a: number) => qAxis(Z, a);

export interface BoxPart { c: V3; s: V3; f: FaceSpec; rot?: Q4; px?: FaceSpec; nx?: FaceSpec; py?: FaceSpec; ny?: FaceSpec; pz?: FaceSpec; nz?: FaceSpec; fit?: boolean; /** omit hidden faces, e.g. 'ny nz' */ skip?: string; /** explicit texture window [u0,u1,v0,v1] on the front (+z) face */ uvz?: [number, number, number, number] }
export interface CylPart { c: V3; r: number; r2?: number; h: number; seg?: number; f: FaceSpec; cap?: FaceSpec; rot?: Q4; open?: boolean }
export type Part = BoxPart | CylPart;
type HullBox = [V3, V3];
/** A box given by its two corners. */
export const bx = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, face: FaceSpec, extra: Partial<BoxPart> = {}): BoxPart => ({ c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], s: [x1 - x0, y1 - y0, z1 - z0], f: face, ...extra });

/** One physical piece made of several visual boxes/cylinders. Collision is a single box (hull) around them unless given. */
export function combo(b: BlueprintBuilder, o: PieceOpts & { hull?: HullBox }, parts: Part[]): number {
  const v: V3[] = []; const faces: { i: number[]; f: FaceSpec; fit?: boolean; uv?: V2[] }[] = [];
  for (const p of parts) {
    const q = p.rot ?? qIdent, k = v.length;
    if ('s' in p) {
      const h: V3 = [p.s[0] / 2, p.s[1] / 2, p.s[2] / 2]; const skip = p.skip ?? '';
      for (let i = 0; i < 8; i++) v.push(add(p.c, qRot(q, [i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]])));
      const add1 = (n: string, i: number[], fc?: FaceSpec) => { if (!skip.includes(n)) faces.push({ i: i.map(a => a + k), f: fc ?? p.f, fit: p.fit }); };
      add1('px', [1, 3, 7, 5], p.px); add1('nx', [4, 6, 2, 0], p.nx); add1('py', [2, 6, 7, 3], p.py); add1('ny', [0, 1, 5, 4], p.ny); add1('pz', [4, 5, 7, 6], p.pz); if (p.uvz) { const [a, c, d, e] = p.uvz; faces[faces.length - 1].uv = [[a, d], [c, d], [c, e], [a, e]]; } add1('nz', [1, 0, 2, 3], p.nz);
    } else {
      const n = p.seg ?? 8, r2 = p.r2 ?? p.r;
      for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = j ? r2 : p.r; v.push(add(p.c, qRot(q, [Math.cos(a) * r, j ? p.h / 2 : -p.h / 2, Math.sin(a) * r]))); }
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push({ i: [k + i, k + n + i, k + n + j, k + j], f: p.f }); }
      if (!p.open) { faces.push({ i: Array.from({ length: n }, (_, i) => k + i), f: p.cap ?? p.f }); faces.push({ i: Array.from({ length: n }, (_, i) => k + n + (n - 1 - i)), f: p.cap ?? p.f }); }
    }
  }
  const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
  for (const p of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const [a, c] = o.hull ?? [lo, hi]; const m = v.length;
  for (let i = 0; i < 8; i++) v.push([i & 1 ? c[0] : a[0], i & 2 ? c[1] : a[1], i & 4 ? c[2] : a[2]]);
  const id = b.addSolid(v, faces, o); const p = b.pieces[id];
  setHull(b, id, p.hull.slice(m)); return id;
}
/** Replace the collision hull (points relative to the piece centre, already in blueprint orientation). */
function setHull(b: BlueprintBuilder, id: number, hull: V3[]) {
  const p = b.pieces[id]; p.hull = hull; p.min = [1e9, 1e9, 1e9]; p.max = [-1e9, -1e9, -1e9]; p.size = 0;
  for (const h of hull) { for (let k = 0; k < 3; k++) { p.min[k] = Math.min(p.min[k], p.c[k] + h[k]); p.max[k] = Math.max(p.max[k], p.c[k] + h[k]); } p.size = Math.max(p.size, Math.hypot(...h)); }
}
const corners = (h: V3): V3[] => Array.from({ length: 8 }, (_, i) => [i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]] as V3);

/** Box with soft, smoothly shaded edges: 44 triangles. r = rounding per axis. For cushions, mattresses, appliances. */
export function round(b: BlueprintBuilder, o: PieceOpts & { c: V3; s: V3; r: number | V3; face: FaceSpec; rot?: Q4; mass?: number }): number {
  const h: V3 = [o.s[0] / 2, o.s[1] / 2, o.s[2] / 2]; const r0 = typeof o.r === 'number' ? [o.r, o.r, o.r] : o.r; const r = r0.map((v, k) => Math.min(v, h[k] * 0.98)); const q = o.rot ?? qIdent;
  const pos: number[] = [], nrm: number[] = [], uv: number[] = []; const s = TEX_SCALE[typeof o.face === 'number' ? o.face : o.face.tex]; const j0 = b.rng.next() * 5, j1 = b.rng.next() * 5;
  const V = (k: number, g: V3): { p: V3; n: V3 } => ({ p: [0, 1, 2].map(i => g[i] * (i === k ? h[i] : h[i] - r[i])) as V3, n: [0, 1, 2].map(i => i === k ? g[i] : 0) as V3 });
  const tri = (a: { p: V3; n: V3 }, c: { p: V3; n: V3 }, d: { p: V3; n: V3 }) => {
    const m = add(add(a.n, c.n), d.n); if (dot(cross(sub(c.p, a.p), sub(d.p, a.p)), m) < 0) [c, d] = [d, c];
    const ax = Math.abs(m[1]) >= Math.abs(m[0]) && Math.abs(m[1]) >= Math.abs(m[2]) ? 1 : Math.abs(m[0]) > Math.abs(m[2]) ? 0 : 2;
    for (const t of [a, c, d]) { pos.push(...qRot(q, t.p)); nrm.push(...qRot(q, t.n)); uv.push((ax === 0 ? t.p[2] : t.p[0]) / s + j0, (ax === 1 ? t.p[2] : t.p[1]) / s + j1); }
  };
  const S = [-1, 1];
  for (let k = 0; k < 3; k++) { const [l, m] = [(k + 1) % 3, (k + 2) % 3]; const g = (a: number, c: number, d: number): V3 => { const e: V3 = [0, 0, 0]; e[k] = a; e[l] = c; e[m] = d; return e; };
    for (const a of S) { tri(V(k, g(a, -1, -1)), V(k, g(a, 1, -1)), V(k, g(a, 1, 1))); tri(V(k, g(a, -1, -1)), V(k, g(a, 1, 1)), V(k, g(a, -1, 1)));
      for (const c of S) { tri(V(k, g(a, c, -1)), V(k, g(a, c, 1)), V(l, g(a, c, 1))); tri(V(k, g(a, c, -1)), V(l, g(a, c, 1)), V(l, g(a, c, -1))); } } }
  for (const a of S) for (const c of S) for (const d of S) tri(V(0, [a, c, d]), V(1, [a, c, d]), V(2, [a, c, d]));
  return b.addMesh({ ...o, c: o.c, pos, nrm, uv, hull: corners([h[0] * 0.97, h[1] * 0.98, h[2] * 0.97]).map(v => qRot(q, v)) });
}

/** Turned shape around +Y with smooth shading. prof = [radius, height] from bottom to top, relative to c. */
export function lathe(b: BlueprintBuilder, o: PieceOpts & { c: V3; prof: V2[]; seg?: number; face: FaceSpec; rot?: Q4; /** also draw the inside (cups, shades) */ inner?: boolean; squash?: number; mass?: number }): number {
  const n = o.seg ?? 10, q = o.rot ?? qIdent, P = o.prof, sq = o.squash ?? 1; const pos: number[] = [], nrm: number[] = [], uv: number[] = [];
  const s = TEX_SCALE[typeof o.face === 'number' ? o.face : o.face.tex]; const seg = P.slice(1).map((p, i) => { const d: V2 = [p[0] - P[i][0], p[1] - P[i][1]]; const l = Math.hypot(...d) || 1; return [d[1] / l, -d[0] / l] as V2; });
  const nAt = (i: number, side: 0 | 1): V2 => { const a = seg[i], c = side ? seg[i + 1] : seg[i - 1]; if (!c || a[0] * c[0] + a[1] * c[1] < 0.6) return a; const l = Math.hypot(a[0] + c[0], a[1] + c[1]); return [(a[0] + c[0]) / l, (a[1] + c[1]) / l]; };
  const R = Math.max(...P.map(p => p[0]));
  const put = (r: number, y: number, a: number, m: V2, u: number, v: number, flip: number) => { pos.push(...qRot(q, [Math.cos(a) * r, y, Math.sin(a) * r * sq])); nrm.push(...qRot(q, norm([Math.cos(a) * m[0] * flip, m[1] * flip, Math.sin(a) * m[0] * flip / sq]))); uv.push(u, v); };
  let L = 0;
  for (let i = 0; i < seg.length; i++) { const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); const n0 = nAt(i, 0), n1 = nAt(i, 1);
    for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2, c = (k + 1) / n * Math.PI * 2, ua = a * R / s, uc = c * R / s, v0 = L / s, v1 = (L + l) / s; const [A, B] = [P[i], P[i + 1]];
      for (const fl of o.inner ? [1, -1] : [1]) {
        const T: [number, number][][] = []; if (B[0] > 1e-6) T.push(fl > 0 ? [[0, 0], [1, 0], [1, 1]] : [[0, 0], [1, 1], [1, 0]]); if (A[0] > 1e-6) T.push(fl > 0 ? [[0, 0], [1, 1], [0, 1]] : [[0, 0], [0, 1], [1, 1]]);
        for (const t of T) for (const [e, g] of t) put(e ? B[0] : A[0], e ? B[1] : A[1], g ? c : a, e ? n1 : n0, g ? uc : ua, e ? v1 : v0, fl);
      } } L += l; }
  const y0 = Math.min(...P.map(p => p[1])), y1 = Math.max(...P.map(p => p[1])); const hull: V3[] = [];
  const rl = Math.max(0.005, Math.max(...P.filter(p => p[1] < y0 + (y1 - y0) * 0.35 + 1e-6).map(p => p[0]))), rh = Math.max(0.005, Math.max(...P.filter(p => p[1] > y0 + (y1 - y0) * 0.65 - 1e-6).map(p => p[0])));
  for (const [r, y] of [[rl, y0], [rh, y1]]) for (let k = 0; k < 6; k++) hull.push(qRot(q, [Math.cos(k * Math.PI / 3) * r, y, Math.sin(k * Math.PI / 3) * r * sq]));
  return b.addMesh({ ...o, pos, nrm, uv, hull });
}

/** Convex polygon extruded along an axis. axis 'x': poly = (z, y), 'z': poly = (x, y), 'y': poly = (x, z). */
export function prism(b: BlueprintBuilder, o: PieceOpts & { axis: 'x' | 'y' | 'z'; poly: V2[]; a: number; b: number; face: FaceSpec; cap0?: FaceSpec; cap1?: FaceSpec }): number {
  const n = o.poly.length; const at = (p: V2, t: number): V3 => o.axis === 'x' ? [t, p[1], p[0]] : o.axis === 'z' ? [p[0], p[1], t] : [p[0], t, p[1]];
  const v = [...o.poly.map(p => at(p, o.a)), ...o.poly.map(p => at(p, o.b))]; const I = Array.from({ length: n }, (_, i) => i);
  const faces: { i: number[]; f: FaceSpec }[] = [{ i: I, f: o.cap0 ?? o.face }, { i: I.map(i => i + n), f: o.cap1 ?? o.face }]; for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push({ i: [i, j, n + j, n + i], f: o.face }); }
  return convex(b, v, faces, o);
}
/** addSolid that fixes the winding of every face itself. */
export function convex(b: BlueprintBuilder, v: V3[], faces: { i: number[]; f: FaceSpec }[], o: PieceOpts): number {
  const c: V3 = [0, 0, 0]; for (const p of v) for (let k = 0; k < 3; k++) c[k] += p[k] / v.length;
  return b.addSolid(v, faces.map(g => { const p = g.i.map(i => v[i]); return dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), sub(p[0], c)) < 0 ? { ...g, i: g.i.slice().reverse() } : g; }), o);
}

/** Hanging cloth with folds, drawn from both sides. Local x = width, y = 0..h, thin in z. */
export function pleat(b: BlueprintBuilder, o: PieceOpts & { c: V3; w: number; h: number; folds: number; depth?: number; face: FaceSpec; gather?: number }): number {
  const n = o.folds * 4, d = o.depth ?? 0.035; const pos: number[] = [], nrm: number[] = [], uv: number[] = []; const s = TEX_SCALE[typeof o.face === 'number' ? o.face : o.face.tex]; const g = o.gather ?? 0;
  const xz = (i: number): [number, number, number] => { const t = i / n, a = t * o.folds * Math.PI * 2; return [(t - 0.5) * o.w, Math.sin(a) * d, -Math.cos(a) * d * o.folds * Math.PI * 2 / o.w]; };
  for (let i = 0; i < n; i++) { const A = xz(i), B = xz(i + 1); const quad = [[A, 0], [B, 0], [B, 1], [A, 0], [B, 1], [A, 1]] as [[number, number, number], number][];
    for (const fl of [1, -1]) for (let t = 0; t < 6; t += 3) for (const k of fl > 0 ? [0, 1, 2] : [0, 2, 1]) { const [p, y] = quad[t + k]; const kx = y ? 1 : 1 - g; pos.push(p[0] * kx, y * o.h, p[1]); nrm.push(...norm([p[2] * fl, 0, fl])); uv.push((p[0] + Math.abs(p[1])) * 1.4 / s, y * o.h / s); } }
  return b.addMesh({ ...o, pos, nrm, uv, hull: [0, 1, 2, 3, 4, 5, 6, 7].map(i => [(i & 1 ? 0.5 : -0.5) * o.w, i & 2 ? o.h : 0, i & 4 ? d : -d] as V3) });
}

/** Bunch of leaf cards. */
export function leaves(b: BlueprintBuilder, c: V3, r: number, n: number, size: number, tex: Tex, o: Partial<PieceOpts> & { up?: number; flat?: number } = {}): number {
  const R = b.rng, pos: number[] = [], nrm: number[] = [], uv: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + R.range(-0.4, 0.4), e = R.range(-0.25, 1) * (o.flat ?? 1); const out: V3 = norm([Math.cos(a) * Math.cos(e), Math.sin(e) + (o.up ?? 0.3), Math.sin(a) * Math.cos(e)]);
    const side = norm(cross(Y, out)), v = cross(out, side), tw = R.range(-0.6, 0.6); const u: V3 = norm([side[0] + v[0] * tw, side[1] + v[1] * tw, side[2] + v[2] * tw]); const w = norm(cross(out, u)); const k = size * R.range(0.75, 1.15);
    const ctr: V3 = [out[0] * r * 0.62, out[1] * r * 0.62, out[2] * r * 0.62]; const P = (s: number, t: number): V3 => [0, 1, 2].map(j => ctr[j] + u[j] * s * k + w[j] * t * k + out[j] * (s * s + t * t) * -k * 0.3) as V3;
    for (const [s, t] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) { pos.push(...P(s, t)); nrm.push(...norm([out[0], out[1] + 0.5, out[2]])); uv.push(s + 0.5, t + 0.5); }
  }
  return b.addMesh({ mat: Mat.Foliage, interior: true, ghost: true, ...o, c, pos, nrm, uv, face: tex, bucket: 'foliage', hull: corners([r * 0.75, r * 0.75, r * 0.75]) });
}

/** Thin rod between two points, as a part for combo(). */
export function tube(a: V3, c: V3, r: number, fc: FaceSpec, seg = 5): CylPart {
  const d = sub(c, a), L = Math.hypot(...d) || 1, n: V3 = [d[0] / L, d[1] / L, d[2] / L]; const ax = cross(Y, n), s = Math.hypot(...ax); const rot: Q4 = s < 1e-6 ? (n[1] > 0 ? qIdent : [1, 0, 0, 0]) : qAxis([ax[0] / s, ax[1] / s, ax[2] / s], Math.atan2(s, n[1]));
  return { c: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], r, h: L, seg, f: fc, rot };
}

/** Plump cushion: thick in the middle, pinched at the corners. 2 x n x n quads, thin along z. */
export function pillow(b: BlueprintBuilder, o: PieceOpts & { c: V3; w: number; h: number; t: number; face: FaceSpec; rot?: Q4; n?: number }): number {
  const n = o.n ?? 5, q = o.rot ?? qIdent; const pos: number[] = [], nrm: number[] = [], uv: number[] = []; const s = TEX_SCALE[typeof o.face === 'number' ? o.face : o.face.tex];
  const S = (i: number, j: number, k: number): V3 => { const a = Math.sin((i / n - 0.5) * Math.PI), c = Math.sin((j / n - 0.5) * Math.PI); const pin = 1 - 0.07 * (1 - a * a * 0) * (Math.abs(c) > 0.99 ? 1 - a * a : 0), pin2 = 1 - 0.07 * (Math.abs(a) > 0.99 ? 1 - c * c : 0); return [a * o.w / 2 * pin2, c * o.h / 2 * pin, k * o.t / 2 * Math.pow((1 - a ** 4) * (1 - c ** 4), 0.45)]; };
  const N = (i: number, j: number, k: number): V3 => { const e = 0.25, x = (v: number) => Math.min(n, Math.max(0, v)); const du = sub(S(x(i + e), j, k), S(x(i - e), j, k)), dv = sub(S(i, x(j + e), k), S(i, x(j - e), k)); const m = cross(du, dv); return norm([m[0] * k, m[1] * k, m[2] * k + 1e-6 * k]); };
  for (const k of [1, -1]) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const [a, c] of k > 0 ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]]) { const p = S(i + a, j + c, k); pos.push(...qRot(q, p)); nrm.push(...qRot(q, N(i + a, j + c, k))); uv.push(p[0] / s, p[1] / s); }
  return b.addMesh({ ...o, pos, nrm, uv, hull: corners([o.w * 0.46, o.h * 0.46, o.t * 0.42]).map(v => qRot(q, v)) });
}
