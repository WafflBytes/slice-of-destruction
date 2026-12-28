/** Modelling helpers on top of BlueprintBuilder: smooth-shaded tubes, lathes, rounded boxes, decals, lettering, leaf clusters. */
import { BlueprintBuilder, type Blueprint, type Face, type FaceSpec, type PieceDef, type PieceOpts, type PanelOpts } from '../../core/blueprint.ts';
import { Mat, MATS, Tex, TEX_SCALE } from '../../core/materials.ts';
import { type Q4, type V2, type V3, add, clamp, cross, dot, len, mad, mul, norm, qAxis, qIdent, qRot, sub } from '../../core/math.ts';

export type B = BlueprintBuilder;
/** Same shape as PropModel in props.ts (kept here so that the helper files do not import it in a circle). */
export interface Built { bp: Blueprint; palettes: number[][]; explosive?: number; water?: boolean; lamp?: V3; batch: boolean }
export const WHITE = 0xffffff;
/** Palette of 16 colours, slot 0 white, missing slots light grey. */
export const pal = (...c: number[]): number[] => { const r = [WHITE, ...c]; while (r.length < 16) r.push(0xd8d8d8); return r; };
export const f = (tex: Tex, tint = 0, ao = 1): Face => ({ tex, tint, ao });
export const glow = (tint = 0): Face => ({ tex: Tex.Glow, tint, glow: true });
export const RX = (a: number): Q4 => qAxis([1, 0, 0], a);
export const RY = (a: number): Q4 => qAxis([0, 1, 0], a);
export const RZ = (a: number): Q4 => qAxis([0, 0, 1], a);
const full = (s: FaceSpec): Required<Face> => typeof s === 'number' ? { tex: s, tint: 0, glow: false, ao: 1 } : { tint: 0, glow: false, ao: 1, ...s };

interface SFace { i: number[]; f: FaceSpec; uv?: V2[]; fit?: boolean; n?: V3[] }
/** addSolid with optional per-corner shading normals. */
export function solid(b: B, verts: V3[], faces: SFace[], o: PieceOpts): number {
  const k = b['buckets'].opaque; let p = k.nrm.length; const id = b.addSolid(verts, faces, o);
  for (const q of faces) { if (q.n) q.n.forEach((v, i) => { const d = norm(b['D'](v)); for (let c = 0; c < 3; c++) k.nrm[p + i * 4 + c] = Math.round(d[c] * 127); }); p += q.i.length * 4; }
  return id;
}

const basis = (dir: V3): [V3, V3] => { const h: V3 = Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]; let e1 = norm(cross(h, dir)); if (Math.abs(dir[1]) > 0.9) e1 = norm(sub(h, mul(dir, dot(h, dir)))); return [e1, cross(e1, dir)]; };

export interface TubeOpts extends PieceOpts { a: V3; b: V3; r: number; r2?: number; seg?: number; face: FaceSpec; cap?: FaceSpec; phase?: number }
/** Round bar between two points. */
export function tube(b: B, o: TubeOpts): number {
  const dir = norm(sub(o.b, o.a)); const [e1, e2] = basis(dir);
  return ringSeg(b, o.a, o.b, o.r, o.r2 ?? o.r, [e1, e2], [e1, e2], o.seg ?? 8, o.face, o.cap ?? o.face, o, 0, 0, o.phase ?? 0);
}
/** Wood figure runs along U in the texture; turn it so that it follows the axis of round parts. */
const GRAIN = new Set<Tex>([Tex.WoodFine, Tex.WoodRaw, Tex.WoodFloor]);
const grain = (fc: FaceSpec, uv: V2[]): V2[] => GRAIN.has(full(fc).tex) ? uv.map(p => [p[1], p[0]]) : uv;
function ringSeg(b: B, a: V3, c: V3, r1: number, r2: number, f1: [V3, V3], f2: [V3, V3], n: number, face: FaceSpec, cap: FaceSpec, o: PieceOpts, v0: number, reps: number, phase = 0): number {
  const s = TEX_SCALE[full(face).tex], L = len(sub(c, a)), verts: V3[] = [], dir = norm(sub(c, a)), slope = (r1 - r2) / L;
  const at = (p: V3, r: number, fr: [V3, V3], i: number): V3 => { const t = (i / n) * Math.PI * 2 + phase; return mad(mad(p, fr[0], Math.cos(t) * r), fr[1], Math.sin(t) * r); };
  for (let i = 0; i < n; i++) verts.push(at(a, r1, f1, i)); for (let i = 0; i < n; i++) verts.push(at(c, r2, f2, i));
  const N = (fr: [V3, V3], i: number): V3 => norm(mad(at([0, 0, 0], 1, fr, i), dir, slope));
  const wrap = reps || Math.max(0.25, Math.PI * 2 * Math.max(r1, r2) / s); const faces: SFace[] = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, u0 = i / n * wrap, u1 = (i + 1) / n * wrap; faces.push({ i: [i, n + i, n + j, j], f: face, uv: grain(face, [[u0, v0 / s], [u0, (v0 + L) / s], [u1, (v0 + L) / s], [u1, v0 / s]]), n: [N(f1, i), N(f2, i), N(f2, j), N(f1, j)] }); }
  const rings = full(cap).tex === Tex.WoodRings; const cuv = (i: number): V2 => { const t = i / n * Math.PI * 2; return [0.5 + 0.48 * Math.cos(t), 0.5 + 0.48 * Math.sin(t)]; };
  const lo = Array.from({ length: n }, (_, i) => i), hi = lo.map(i => n - 1 - i);
  faces.push({ i: lo, f: cap, uv: rings ? lo.map(cuv) : undefined }, { i: hi.map(i => n + i), f: cap, uv: rings ? hi.map(cuv) : undefined });
  return solid(b, verts, faces, o);
}
/** A chain of tapered tube segments whose rings meet exactly: tree trunks, bent pipes, lamp arms. Returns one piece per segment. */
export function chain(b: B, pts: V3[], radii: number[], o: PieceOpts & { seg?: number; face: FaceSpec; cap?: FaceSpec; phase?: number }): number[] {
  const n = pts.length, dirs = pts.slice(1).map((p, i) => norm(sub(p, pts[i]))); const fr: [V3, V3][] = [];
  let [e1] = basis(dirs[0]);
  for (let i = 0; i < n; i++) { const t = norm(i === 0 ? dirs[0] : i === n - 1 ? dirs[n - 2] : add(dirs[i - 1], dirs[i])); e1 = norm(sub(e1, mul(t, dot(e1, t)))); fr.push([e1, cross(e1, t)]); }
  const s = TEX_SCALE[full(o.face).tex], reps = Math.max(1, Math.round(Math.PI * 2 * radii[0] / s)); const ids: number[] = []; let v = 0;
  for (let i = 0; i + 1 < n; i++) { ids.push(ringSeg(b, pts[i], pts[i + 1], radii[i], radii[i + 1], fr[i], fr[i + 1], o.seg ?? 8, o.face, o.cap ?? o.face, o, v, reps, o.phase ?? 0)); v += len(sub(pts[i + 1], pts[i])); }
  return ids;
}

export interface LatheOpts extends PieceOpts { c: V3; /** [radius, y] from bottom to top */ prof: V2[]; seg?: number; rot?: Q4; face: FaceSpec; /** per band override */ bands?: (FaceSpec | undefined)[]; cap?: FaceSpec; squash?: V2; /** crease angle cosine */ crease?: number; phase?: number }
/** Body of revolution about local Y as one piece, smooth shaded except at sharp creases. */
export function lathe(b: B, o: LatheOpts): number {
  const n = o.seg ?? 10, q = o.rot ?? qIdent, P = o.prof, sq = o.squash ?? [1, 1], m = P.length, verts: V3[] = [], faces: SFace[] = [], ph = o.phase ?? 0;
  for (const [r, y] of P) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + ph; verts.push(add(o.c, qRot(q, [Math.cos(a) * r * sq[0], y, Math.sin(a) * r * sq[1]]))); }
  const bn = P.slice(1).map((p, k) => { const dr = p[0] - P[k][0], dy = p[1] - P[k][1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l] as V2; }); const cr = o.crease ?? 0.6;
  const vn = (band: number, ring: number): V2 => { const other = ring === band ? band - 1 : band + 1; const x = bn[band], y = bn[other]; if (!y || x[0] * y[0] + x[1] * y[1] < cr) return x; const l = Math.hypot(x[0] + y[0], x[1] + y[1]) || 1; return [(x[0] + y[0]) / l, (x[1] + y[1]) / l]; };
  const N = (t: V2, i: number): V3 => { const a = i / n * Math.PI * 2 + ph; return qRot(q, [Math.cos(a) * t[0] / sq[0], t[1], Math.sin(a) * t[0] / sq[1]]); };
  let v = 0; const rm = Math.max(...P.map(p => p[0]));
  for (let k = 0; k + 1 < m; k++) {
    const face = o.bands?.[k] ?? o.face, s = TEX_SCALE[full(face).tex], L = Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]); const n0 = vn(k, k), n1 = vn(k, k + 1), w = Math.max(1, Math.round(Math.PI * 2 * rm / s)) / n;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = k * n, C = A + n; const z0 = P[k][0] < 1e-4, z1 = P[k + 1][0] < 1e-4;
      let idx = [A + i, C + i, C + j, A + j], uv: V2[] = [[i * w, v / s], [i * w, (v + L) / s], [(i + 1) * w, (v + L) / s], [(i + 1) * w, v / s]], nn = [N(n0, i), N(n1, i), N(n1, j), N(n0, j)];
      const drop = z0 ? 3 : z1 ? 2 : -1; if (drop >= 0) { idx = idx.filter((_, x) => x !== drop); uv = uv.filter((_, x) => x !== drop); nn = nn.filter((_, x) => x !== drop); }
      faces.push({ i: idx, f: face, uv: grain(face, uv), n: nn });
    } v += L;
  }
  if (P[0][0] > 1e-4) faces.push({ i: Array.from({ length: n }, (_, i) => i), f: o.cap ?? o.face });
  if (P[m - 1][0] > 1e-4) faces.push({ i: Array.from({ length: n }, (_, i) => (m - 1) * n + n - 1 - i), f: o.cap ?? o.face });
  return solid(b, verts, faces, o);
}
export const ball = (b: B, c: V3, r: number, face: FaceSpec, o: PieceOpts & { seg?: number; rings?: number; sy?: number; squash?: V2; rot?: Q4 }): number => { const k = o.rings ?? 5; return lathe(b, { ...o, c, face, seg: o.seg ?? 8, crease: -1, prof: Array.from({ length: k + 1 }, (_, i) => { const t = -Math.PI / 2 + Math.PI * i / k; return [i === 0 || i === k ? 0 : Math.cos(t) * r, Math.sin(t) * r * (o.sy ?? 1)] as V2; }) }); };

/** Rectangular beam from a to b in `parts` lengths with slanted joints (same options as BlueprintBuilder.addBeam, whose faces are wound inside out at the time of writing). */
export function timber(b: B, o: PieceOpts & { a: V3; b: V3; w: number; h: number; face: FaceSpec; end?: FaceSpec; parts?: number; up?: V3 }): number[] {
  const dir = norm(sub(o.b, o.a)), L = len(sub(o.b, o.a)), side = norm(cross(dir, o.up ?? (Math.abs(dir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0]))), up = cross(side, dir), n = o.parts ?? 1, cuts: V2[] = [[0, 0]], ids: number[] = [], e = o.end ?? Tex.WoodRaw, w = o.w / 2, h = o.h / 2;
  for (let i = 1; i < n; i++) cuts.push([(i + b.rng.range(-0.25, 0.25)) / n * L, b.rng.range(-0.8, 0.8) * Math.min(o.h, L / n * 0.3)]); cuts.push([L, 0]);
  const P = (t: number, s: number, u: number): V3 => mad(mad(mad(o.a, dir, t), side, s), up, u);
  for (let i = 0; i < n; i++) { const [t0, k0] = cuts[i], [t1, k1] = cuts[i + 1]; ids.push(b.addSolid([P(t0 - k0, -w, -h), P(t0 - k0, w, -h), P(t0 + k0, w, h), P(t0 + k0, -w, h), P(t1 - k1, -w, -h), P(t1 - k1, w, -h), P(t1 + k1, w, h), P(t1 + k1, -w, h)], [{ i: [0, 1, 2, 3], f: e }, { i: [5, 4, 7, 6], f: e }, { i: [1, 5, 6, 2], f: o.face }, { i: [4, 0, 3, 7], f: o.face }, { i: [3, 2, 6, 7], f: o.face }, { i: [4, 5, 1, 0], f: o.face }], o)); }
  return ids;
}

/** Box with rounded edges (one bevel strip, smooth normals). */
export function rbox(b: B, o: PieceOpts & { c: V3; s: V3; r: number; face: FaceSpec; rot?: Q4; px?: FaceSpec; nx?: FaceSpec; py?: FaceSpec; ny?: FaceSpec; pz?: FaceSpec; nz?: FaceSpec }): number {
  const h = mul(o.s, 0.5), r = Math.min(o.r, h[0] * 0.95, h[1] * 0.95, h[2] * 0.95), q = o.rot ?? qIdent; const v: V3[] = [];
  const S = (k: number): V3 => [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
  for (let k = 0; k < 8; k++) { const s = S(k); for (let a = 0; a < 3; a++) v.push(add(o.c, qRot(q, [0, 1, 2].map(i => s[i] * (i === a ? h[i] : h[i] - r)) as V3))); }
  const id = (k: number, a: number) => k * 3 + a; const N = (k: number, a: number): V3 => { const z: V3 = [0, 0, 0]; z[a] = S(k)[a]; return qRot(q, z); }; const faces: SFace[] = [];
  const side = [[o.nx, o.px], [o.ny, o.py], [o.nz, o.pz]];
  const mk = (c: [number, number][], fs: FaceSpec) => { const p = c.map(([k, a]) => v[id(k, a)]); const n = cross(sub(p[1], p[0]), sub(p[2], p[0])); const mid = mul(c.reduce((s, [k, a]) => add(s, N(k, a)), [0, 0, 0] as V3), 1); if (dot(n, mid) < 0) c = c.slice().reverse(); faces.push({ i: c.map(([k, a]) => id(k, a)), f: fs, n: c.map(([k, a]) => N(k, a)) }); };
  for (let a = 0; a < 3; a++) { const u = 1 << ((a + 1) % 3), w = 1 << ((a + 2) % 3); for (const s of [0, 1]) { const k = s << a; mk([[k, a], [k | u, a], [k | u | w, a], [k | w, a]], side[a][s] ?? o.face); } }
  for (let a = 0; a < 3; a++) { const p = (a + 1) % 3, t = (a + 2) % 3; for (const s of [0, 1]) for (const g of [0, 1]) { const k = (s << p) | (g << t); mk([[k, p], [k | (1 << a), p], [k | (1 << a), t], [k, t]], o.face); } }
  for (let k = 0; k < 8; k++) mk([[k, 0], [k, 1], [k, 2]], o.face);
  return solid(b, v, faces, o);
}
/** Convex outline (u,v metres, counter-clockwise) extruded by t. Wood figure follows the longer side. */
export function prism(b: B, o: Omit<PanelOpts, 'w' | 'h' | 'pattern' | 'cell' | 'back' | 'edge'> & { outline: V2[]; back?: FaceSpec; edge?: FaceSpec }): number {
  let { u, v, outline } = o, uvo = o.uvo; const span = (k: 0 | 1) => Math.max(...outline.map(p => p[k])) - Math.min(...outline.map(p => p[k]));
  if (GRAIN.has(full(o.front).tex)) { if (span(1) > span(0)) { [u, v] = [v, mul(u, -1)]; outline = outline.map(p => [p[1], -p[0]]); } uvo ??= [b.rng.next() * 9, b.rng.next() * 9]; }
  return b.addPanel({ back: o.front, edge: o.front, ...o, u, v, outline, uvo, w: 1, h: 1, pattern: 'grid', cell: 1e4 })[0];
}
/** Catmull-Rom resampling of a centre line and its radii. */
export function smoothLine(p: V3[], r: number[], sub = 3): [V3[], number[]] {
  const P: V3[] = [], Q: number[] = []; for (let i = 0; i + 1 < p.length; i++) { const a = p[Math.max(0, i - 1)], c = p[i], d = p[i + 1], e = p[Math.min(p.length - 1, i + 2)]; for (let k = 0; k < sub; k++) { const t = k / sub, t2 = t * t, t3 = t2 * t; P.push([0, 1, 2].map(j => 0.5 * (2 * c[j] + (d[j] - a[j]) * t + (2 * a[j] - 5 * c[j] + 4 * d[j] - e[j]) * t2 + (3 * c[j] - a[j] - 3 * d[j] + e[j]) * t3)) as V3); Q.push(r[i] + (r[i + 1] - r[i]) * t); } } P.push(p[p.length - 1]); Q.push(r[r.length - 1]); return [P, Q];
}
const D26: V3[] = []; for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) if (x || y || z) D26.push(norm([x, y, z]));
/** Everything added inside fn becomes a single rigid piece (its hull is the convex hull of the parts). */
export function fuse(b: B, o: Partial<PieceOpts> & { mass?: number; /** use a plain box as hull */ box?: boolean }, fn: () => void): number {
  const p0 = b.pieces.length; const K = [b['buckets'].opaque, b['buckets'].glass, b['buckets'].foliage]; const st = K.map(k => k.piece.length); fn();
  const ps = b.pieces.splice(p0); if (!ps.length) throw new Error(b.name + ': empty fuse');
  let mass = 0; let c: V3 = [0, 0, 0]; const min: V3 = [1e9, 1e9, 1e9], max: V3 = [-1e9, -1e9, -1e9];
  for (const p of ps) { mass += p.mass; c = mad(c, p.c, p.mass); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.min[k]); max[k] = Math.max(max[k], p.max[k]); } } c = mul(c, 1 / mass);
  let hull: V3[] = [];
  if (o.box) for (let i = 0; i < 8; i++) hull.push([(i & 1 ? max[0] : min[0]) - c[0], (i & 2 ? max[1] : min[1]) - c[1], (i & 4 ? max[2] : min[2]) - c[2]]);
  else { const pts = ps.flatMap(p => p.hull.map(h => sub(add(h, p.c), c))); const use = new Set<number>(); if (pts.length <= 24) hull = pts; else { for (const d of D26) { let m = -1e9, w = 0; pts.forEach((q, i) => { const s = dot(q, d); if (s > m) { m = s; w = i; } }); use.add(w); } hull = [...use].map(i => pts[i]); } }
  const size = Math.max(...hull.map(len)), d = sub(max, min), sz = clamp(d[0] * d[1] + d[1] * d[2] + d[0] * d[2], 0.05, 2.5); const mat = o.mat ?? ps[0].mat;
  const q: PieceDef = { c, hull, mat, mass: o.mass ?? mass, min, max, group: ps[0].group, ghost: !!(o.ghost ?? ps[0].ghost), anchor: !!o.anchor, strong: o.strong ?? ps[0].strong, toughness: MATS[mat].toughness * sz, size };
  K.forEach((k, i) => { for (let v = st[i]; v < k.piece.length; v++) { const e = sub(ps[k.piece[v] - p0].c, c); for (let a = 0; a < 3; a++) k.pos[v * 3 + a] += e[a]; k.piece[v] = p0; } });
  b.pieces.push(q); return p0;
}

/** Flat polygon painted on an existing piece (current transform, counter-clockwise from the visible side). */
export function decal(b: B, id: number, pts: V3[], face: FaceSpec, uv?: V2[], interior = false) {
  const c = b.pieces[id].c, p = pts.map(v => sub(b['X'](v), c)), n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0]))), F = full(face);
  b['emitFace'](b['buckets'].opaque, id, p, n, uv ?? b['planarUV'](p, n, F.tex, [0, 0]), F, interior);
}
/** After addPanel with a picture layer: map the picture once over w x h metres instead of repeating every TEX_SCALE metres. */
export function fitUV(b: B, from: number, tex: Tex, w: number, h: number) { const k = b['buckets'].opaque, s = TEX_SCALE[tex]; for (let v = from; v < k.piece.length; v++) if (k.info[v * 4] === tex) { k.uv[v * 2] *= s / w; k.uv[v * 2 + 1] *= s / h; } }
/** Repaint the core-coloured edges that show on the outside of a wall corner, i.e. faces at world |x| = x0 pointing along X. */
export function finishCorners(b: B, x0: number, core: Tex, tex: Tex, tint: number) {
  const k = b['buckets'].opaque, s = TEX_SCALE[tex];
  for (let v = 0; v < k.piece.length; v++) {
    const c = b.pieces[k.piece[v]].c, x = k.pos[v * 3] + c[0], sg = Math.sign(x); // vertices are stored relative to the piece centre
    if (k.info[v * 4] !== core || k.nrm[v * 4] * sg < 120 || Math.abs(Math.abs(x) - x0) > 0.004) continue;
    k.info[v * 4] = tex; k.info[v * 4 + 1] = tint; k.uv[v * 2] = -sg * (k.pos[v * 3 + 2] + c[2]) / s; k.uv[v * 2 + 1] = (k.pos[v * 3 + 1] + c[1]) / s;
  }
}
export const vertCount = (b: B) => b['buckets'].opaque.piece.length;

/* ---------- lettering: a condensed sign-painter stroke font on a 4 x 6 grid ---------- */
const GL: Record<string, string> = {
  A: '00 26 40|12 32', B: '00 06 36 45 44 33 03|33 42 41 30 00', C: '45 36 16 05 01 10 30 41', D: '00 06 26 44 42 20 00', E: '46 06 00 40|03 33', F: '46 06 00|03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '06 00|46 40|03 43',
  I: '00 06', J: '46 41 30 10 01', K: '06 00|46 03 40', L: '06 00 40', M: '00 06 23 46 40', N: '00 06 40 46', O: '16 05 01 10 30 41 45 36 16', P: '00 06 36 45 44 33 03', Q: '16 05 01 10 30 41 45 36 16|22 40', R: '00 06 36 45 44 33 03|23 40',
  S: '45 36 16 05 04 13 33 42 41 30 10 01', T: '06 46|26 20', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 24 30 46', X: '06 40|00 46', Y: '06 23 46|23 20', Z: '06 46 00 40',
  0: '16 05 01 10 30 41 45 36 16', 1: '04 26 20', 2: '05 16 36 45 44 00 40', 3: '05 16 36 45 44 33 13|33 42 41 30 10 01', 4: '30 36 02 42', 5: '46 06 03 33 42 41 30 10 01', 6: '45 36 16 05 01 10 30 41 42 33 03', 7: '06 46 10', 8: '13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33', 9: '43 13 04 05 16 36 45 41 30 10 01',
  '-': '13 33', '.': '00 01', "'": '06 04', '&': '40 05 16 25 24 02 01 10 20 42', '/': '00 46', '!': '06 02|00 01',
};
const NARROW: Record<string, number> = { I: 0.8, '.': 0.8, "'": 0.8, '!': 0.8, '1': 2.6, M: 4.6, W: 4.8 };
const adv = (c: string) => (c === ' ' ? 2.4 : (NARROW[c] ?? 4) + 1.9);
export const textWidth = (t: string, h: number, sq = 0.82) => ([...t.toUpperCase()].reduce((s, c) => s + adv(c), 0) - 1.9) * h / 6 * sq;
/** Stroke strips of one glyph as quads in (x,y), unit = 1/6 of the letter height. */
function strips(ch: string, w: number): V2[][] {
  const wide = (NARROW[ch] ?? 4) / 4; const out: V2[][] = [];
  for (const pl of (GL[ch] ?? '').split('|')) {
    if (!pl) continue; const p = pl.split(' ').map(s => [+s[0] * (ch === 'I' || ch === '.' || ch === "'" || ch === '!' ? 1 : wide), +s[1]] as V2); const n = p.length, closed = n > 3 && p[0][0] === p[n - 1][0] && p[0][1] === p[n - 1][1];
    const dir = (i: number): V2 => { const a = p[i], c = p[i + 1], l = Math.hypot(c[0] - a[0], c[1] - a[1]); return [(c[0] - a[0]) / l, (c[1] - a[1]) / l]; };
    const off: V2[] = p.map((_, i) => { let a = i > 0 ? dir(i - 1) : closed ? dir(n - 2) : null, c = i < n - 1 ? dir(i) : closed ? dir(0) : null; a ??= c!; c ??= a; const x = -(a[1] + c[1]), y = a[0] + c[0], l = Math.hypot(x, y); if (l < 0.35) return [-a[1] * w / 2, a[0] * w / 2]; const k = Math.min(1.5, 2 / l) * w / 2; return [x / l * k, y / l * k]; });
    for (let i = 0; i + 1 < n; i++) { const e0 = i === 0 && !closed ? w * 0.5 : 0, e1 = i === n - 2 && !closed ? w * 0.5 : 0, d = dir(i); const A: V2 = [p[i][0] - d[0] * e0, p[i][1] - d[1] * e0], C: V2 = [p[i + 1][0] + d[0] * e1, p[i + 1][1] + d[1] * e1]; out.push([[A[0] - off[i][0], A[1] - off[i][1]], [C[0] - off[i + 1][0], C[1] - off[i + 1][1]], [C[0] + off[i + 1][0], C[1] + off[i + 1][1]], [A[0] + off[i][0], A[1] + off[i][1]]]); }
  }
  return out;
}
export interface TextOpts { /** centre of the baseline */ o: V3; u: V3; v: V3; h: number; weight?: number; face: FaceSpec; squash?: number; interior?: boolean }
/** Painted lettering on a piece. The visible side is u x v. */
export function text(b: B, id: number, s: string, o: TextOpts) {
  const k = o.h / 6, sq = o.squash ?? 0.82; let x = -textWidth(s, o.h, sq) / 2;
  for (const ch of s.toUpperCase()) { for (const q of strips(ch, o.weight ?? 1)) decal(b, id, q.map(p => mad(mad(o.o, o.u, x + p[0] * k * sq), o.v, p[1] * k)), o.face, q.map(p => [p[0] / 6, p[1] / 6] as V2), o.interior); x += adv(ch) * k * sq; }
}
/** Free-standing channel letters: every character is its own piece, `depth` thick, with a separate face for the lit front. */
export function letters(b: B, s: string, o: TextOpts & { depth: number; side: FaceSpec; strong?: number; /** marquee bulbs along the strokes */ bulbs?: { face: FaceSpec; r: number; gap: number }; back?: FaceSpec }): number[] {
  const k = o.h / 6, sq = o.squash ?? 0.82, n = cross(o.u, o.v), ids: number[] = []; let x = -textWidth(s, o.h, sq) / 2;
  for (const ch of s.toUpperCase()) {
    const q = strips(ch, o.weight ?? 1);
    if (q.length) {
      const P = (p: V2, d: number): V3 => mad(mad(mad(o.o, o.u, x + p[0] * k * sq), o.v, p[1] * k), n, d);
      const all = q.flat(), x0 = Math.min(...all.map(p => p[0])), x1 = Math.max(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), y1 = Math.max(...all.map(p => p[1])); const c = P([(x0 + x1) / 2, (y0 + y1) / 2], o.depth / 2);
      const hull = [0, 1, 2, 3, 4, 5, 6, 7].map(i => sub(P([i & 1 ? x1 : x0, i & 2 ? y1 : y0], i & 4 ? o.depth : 0), c)); const pos: number[] = [], uv: number[] = [];
      for (const r of q) for (const [i, j] of [[0, 1], [2, 3]]) { const a = sub(P(r[i], 0), c), d = sub(P(r[j], 0), c), a2 = sub(P(r[i], o.depth), c), d2 = sub(P(r[j], o.depth), c); for (const t of [a, d, d2, a, d2, a2]) { pos.push(...t); uv.push(0.3, 0.3); } }
      const id = b.addMesh({ mat: Mat.Metal, c, pos, uv, hull, face: o.side, mass: o.h * 6, strong: o.strong }); ids.push(id);
      for (const r of q) { decal(b, id, r.map(p => P(p, o.depth)), o.face, r.map(p => [p[0] / 6, p[1] / 6] as V2)); if (o.back) decal(b, id, r.slice().reverse().map(p => P(p, 0)), o.back); }
      if (o.bulbs) { const seen: V2[] = []; const { r: br, gap } = o.bulbs; for (const r of q) { const A: V2 = [(r[0][0] + r[3][0]) / 2, (r[0][1] + r[3][1]) / 2], C: V2 = [(r[1][0] + r[2][0]) / 2, (r[1][1] + r[2][1]) / 2]; const L = Math.hypot((C[0] - A[0]) * k * sq, (C[1] - A[1]) * k), m = Math.max(1, Math.round(L / gap)); for (let i = 0; i <= m; i++) { const t = m === 1 ? i : i / m, p: V2 = [A[0] + (C[0] - A[0]) * t, A[1] + (C[1] - A[1]) * t]; if (seen.some(z => Math.hypot((z[0] - p[0]) * k * sq, (z[1] - p[1]) * k) < gap * 0.62)) continue; seen.push(p); const w = P(p, o.depth); const ring = (rr: number, d: number, a: number) => mad(mad(mad(w, o.u, Math.cos(a) * rr), o.v, Math.sin(a) * rr), n, d); decal(b, id, Array.from({ length: 6 }, (_, j) => ring(br * 0.62, br * 0.9, j / 6 * 6.28318)), o.bulbs.face, undefined); for (let j = 0; j < 6; j++) decal(b, id, [ring(br, 0.002, j / 6 * 6.28318), ring(br, 0.002, (j + 1) / 6 * 6.28318), ring(br * 0.62, br * 0.9, (j + 1) / 6 * 6.28318), ring(br * 0.62, br * 0.9, j / 6 * 6.28318)], o.bulbs.face); } } }
    } x += adv(ch) * k * sq;
  }
  return ids;
}

/* ---------- foliage ---------- */
export interface LeafOpts { /** where it hangs on the wood */ tip: V3; c: V3; r: V3; n: number; size: V2; tex: Tex; tint: number; /** crown centre and radii for shading */ cc: V3; cr: V3; /** 0 = cards face outward, 1 = random */ wild?: number; mass?: number; strong?: number; aoMin?: number; aspect?: number; anchor?: boolean; upright?: number; lump?: number; hullK?: number; fold?: number; /** cards stand upright on the ground */ stand?: boolean }
/** A clump of alpha-tested leaf cards shaded as part of a round crown. */
export function leaves(b: B, o: LeafOpts): number {
  const R = b.rng, pos: number[] = [], uv: number[] = [], nrm: number[] = [], ao: number[] = [], wild = o.wild ?? 0.55; const out = norm(sub(o.c, o.cc)), lump = o.lump ?? 0.45;
  const shade = (v: V3): V3 => { const a = norm([(v[0] - o.cc[0]) / o.cr[0], (v[1] - o.cc[1]) / o.cr[1], (v[2] - o.cc[2]) / o.cr[2]]), l = norm([(v[0] - o.c[0]) / o.r[0], (v[1] - o.c[1]) / o.r[1], (v[2] - o.c[2]) / o.r[2]]); return norm(add(add(mul(a, 1 - lump), mul(l, lump)), [0, 0.12, 0])); };
  for (let i = 0; i < o.n; i++) {
    // fibonacci directions keep the clump evenly covered
    const y = 1 - (i + 0.5) / o.n * 2, a = i * 2.39996 + R.range(-0.4, 0.4), s = Math.sqrt(1 - y * y); let d: V3 = [Math.cos(a) * s, y, Math.sin(a) * s]; if (dot(d, out) < -0.35) d = norm(mad(d, out, 0.8));
    const loose = i % 3 === 1 ? 1.5 : wild, k = i % 3 === 1 ? R.range(0.35, 0.72) : R.range(0.55, 0.92); const p: V3 = [o.c[0] + d[0] * o.r[0] * k, o.c[1] + d[1] * o.r[1] * k, o.c[2] + d[2] * o.r[2] * k];
    let g = norm(add(add(mul(shade(p), 1), mul(out, 0.25)), [R.range(-loose, loose), R.range(-loose, loose), R.range(-loose, loose)]));
    if (o.stand) { g = norm([g[0] + R.range(-0.3, 0.3), 0, g[2] + 0.001]); p[1] = o.c[1] + R.range(-0.02, 0.02); }
    let e1 = norm(cross(Math.abs(g[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], g)), e2 = cross(g, e1); const roll = (1 - (o.upright ?? 0)) * R.range(-Math.PI, Math.PI) + R.range(-0.25, 0.25); const c1 = Math.cos(roll), s1 = Math.sin(roll); [e1, e2] = [add(mul(e1, c1), mul(e2, s1)), add(mul(e2, c1), mul(e1, -s1))];
    const h = R.range(o.size[0], o.size[1]) / 2, w = h * (o.aspect ?? 1), fl = R.chance(0.5) ? 1 : 0, bend = h * R.range(0.25, 0.6) * (o.fold ?? 1);
    // the quad is folded along its diagonal, which gives every spray some body from all sides
    const back = mad(p, g, -bend), fore = mad(p, g, bend * 0.4); const q: [V3, V2][] = [[mad(mad(fore, e1, -w), e2, -h), [fl, 0]], [mad(mad(back, e1, w), e2, -h), [1 - fl, 0]], [mad(mad(fore, e1, w), e2, h), [1 - fl, 1]], [mad(mad(back, e1, -w), e2, h), [fl, 1]]];
    for (const j of [0, 1, 2, 0, 2, 3]) {
      const [v, t] = q[j]; pos.push(...sub(v, o.c)); uv.push(...t); nrm.push(...shade(v));
      const rr = Math.hypot((v[0] - o.cc[0]) / o.cr[0], (v[1] - o.cc[1]) / o.cr[1], (v[2] - o.cc[2]) / o.cr[2]), e = clamp((rr - 0.4) / 0.6, 0, 1), low = clamp(((v[1] - o.cc[1]) / o.cr[1] + 1.1) / 1.5, 0, 1); const am = o.aoMin ?? 0.3; ao.push((am + (1 - am) * e * e * (3 - 2 * e)) * (0.62 + 0.38 * low));
    }
  }
  // spindle-shaped hull that starts at the twig and fills the middle of the clump
  const ax = sub(o.c, o.tip), l0 = len(ax), dir = l0 > 1e-3 ? mul(ax, 1 / l0) : out, [e1, e2] = basis(dir), hk = o.hullK ?? 0.5, rr = Math.min(o.r[0], o.r[1], o.r[2]) * hk; const st = mad(o.tip, dir, -0.03), end = mad(o.c, dir, rr), mid = o.c;
  const hull = [st, mad(st, e1, 0.03), mad(st, e2, 0.03), end, mad(mid, e1, rr), mad(mid, e1, -rr), mad(mid, e2, rr), mad(mid, e2, -rr)].map(v => sub(v, o.c));
  const id = b.addMesh({ mat: Mat.Foliage, bucket: 'foliage', c: o.c, pos, uv, nrm, hull, face: { tex: o.tex, tint: o.tint }, mass: o.mass ?? 6, strong: o.strong, anchor: o.anchor });
  const k = b['buckets'].foliage, s0 = k.piece.length - ao.length; ao.forEach((v, i) => { k.info[(s0 + i) * 4 + 2] = Math.round(clamp(v, 0, 1) * 255); });
  return id;
}
