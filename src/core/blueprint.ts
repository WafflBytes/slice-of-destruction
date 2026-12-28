/**
 * Blueprint builder: every destructible thing (house, fence, tree, lamp post...) is described as convex pieces
 * joined by bonds. Geometry is shared by all instances of a blueprint; colours come from a per-instance palette.
 *
 * Local frame: origin at ground level in the middle of the footprint, Y up, front faces +Z, metres.
 */
import { Mat, MATS, Tex, TEX_SCALE } from './materials.ts';
import { type V2, type V3, type Q4, Rng, add, clipHalf, cross, dot, hull2, clipPoly, norm, polyArea, polyCentroid, qAxis, qIdent, qMul, qRot, rectPoly, sub, clamp } from './math.ts';
import { type BondGraph, makeSolveOut, pairCap, solve } from './solver.ts';

/** How one face looks. tint = palette slot (0 = white). glow = emissive (lamps, lit windows). */
export interface Face { tex: Tex; tint?: number; glow?: boolean; /** ambient occlusion 0..1, default 1 */ ao?: number }
export type FaceSpec = Face | Tex;

export interface PieceOpts {
  mat: Mat;
  /** Only visible from inside: skipped when the building is far away and intact. */
  interior?: boolean;
  /** Extra strength multiplier for this piece's bonds. */
  strong?: number;
  /** Piece has no collision while attached (thin decor). It still becomes a body when broken loose. */
  ghost?: boolean;
  /** Rests on the ground/foundation, i.e. it holds the structure up. Set automatically by anchorBelow(). */
  anchor?: boolean;
}
export interface BoxOpts extends PieceOpts {
  c: V3;               // centre
  s: V3;               // full size
  rot?: Q4;            // orientation, default none
  face: FaceSpec;      // default for all faces
  px?: FaceSpec; nx?: FaceSpec; py?: FaceSpec; ny?: FaceSpec; pz?: FaceSpec; nz?: FaceSpec;
  /** Stretch the texture so it maps exactly once over each face (for Painting, Screen, PizzaSign). */
  fit?: boolean;
}
export interface PanelOpts extends PieceOpts {
  o: V3;               // corner of the panel, back side
  u: V3; v: V3;        // unit axes in the panel plane. The front normal is u x v.
  w: number; h: number;
  t: number;           // thickness, extends from o along u x v
  /** Convex outline in (u,v) metres. Default: the full w x h rectangle. Use it for gables and roof ends. */
  outline?: V2[];
  /** Rectangular openings (doors, windows) in (u,v) metres. */
  holes?: { x: number; y: number; w: number; h: number }[];
  /** voronoi = irregular shards; planks = long boards along u with splintered ends; grid = regular tiles. */
  pattern: 'voronoi' | 'planks' | 'grid';
  /** Shard size in metres. voronoi: average diameter; planks: [length, board height]; grid: [w, h]. */
  cell: number | V2;
  front: FaceSpec; back: FaceSpec; edge: FaceSpec;
  /** uv origin in metres, so that adjacent panels line up. */
  uvo?: V2;
}
export interface MeshOpts extends PieceOpts {
  c: V3;
  /** Vertices relative to c. Non-indexed triangles, 3 per face, counter-clockwise from outside. */
  pos: number[]; nrm?: number[]; uv: number[];
  face: FaceSpec;
  bucket?: 'opaque' | 'foliage';
  /** Collision hull points relative to c. Default: box around pos. */
  hull?: V3[];
  /** Override mass in kg. */
  mass?: number;
}

export interface PieceDef {
  c: V3; hull: V3[]; mat: Mat; mass: number;
  min: V3; max: V3;    // AABB in the local frame (absolute)
  group: number; ghost: boolean; anchor: boolean; strong: number; toughness: number;
  size: number;        // bounding radius
}
export interface Bucket { pos: Float32Array; nrm: Int8Array; uv: Float32Array; info: Uint8Array; piece: Uint16Array; index: Uint32Array; exteriorCount: number }
export interface Slab { x: number; z: number; w: number; d: number; h: number; /** visual */ tex: Tex; tint?: number }
export interface Blueprint {
  name: string; pieces: PieceDef[]; graph: BondGraph;
  opaque: Bucket | null; foliage: Bucket | null; glass: Bucket | null;
  radius: number; min: V3; max: V3;
  /** Non-destructible concrete pads the structure stands on. */
  slabs: Slab[];
  /** Money value, spread over pieces by mass, for the damage bill. */
  value: number;
  /** uniform grid for fast overlap queries */
  grid: { ox: number; oy: number; oz: number; nx: number; ny: number; nz: number; start: Int32Array; items: Int32Array };
}

const F = (f: FaceSpec): Required<Face> => typeof f === 'number' ? { tex: f, tint: 0, glow: false, ao: 1 } : { tint: 0, glow: false, ao: 1, ...f };
/** Layers whose pattern must stay upright instead of following the longest side. */
const UPRIGHT = new Set<Tex>([Tex.Siding, Tex.Brick, Tex.Books, Tex.Wallpaper, Tex.Stone, Tex.Painting, Tex.PizzaSign, Tex.Tile, Tex.Checker, Tex.Shingle, Tex.RoofTile]);

const HOLLOW: Partial<Record<Mat, number>> = { [Mat.Metal]: 32, [Mat.Wood]: 28, [Mat.Ceramic]: 26, [Mat.Plastic]: 14, [Mat.Fabric]: 16, [Mat.Tile]: 26 };

interface RawBucket { pos: number[]; nrm: number[]; uv: number[]; info: number[]; piece: number[]; ext: number[]; int: number[] }
const raw = (): RawBucket => ({ pos: [], nrm: [], uv: [], info: [], piece: [], ext: [], int: [] });

export class BlueprintBuilder {
  readonly rng: Rng;
  readonly name: string;
  pieces: PieceDef[] = [];
  slabs: Slab[] = [];
  value = 1000;
  private buckets = { opaque: raw(), foliage: raw(), glass: raw() };
  private group = 0; private groups = 0;
  private stack: { p: V3; q: Q4 }[] = [{ p: [0, 0, 0], q: qIdent }];
  private extra: { a: number; b: number; cap: number }[] = [];

  constructor(name: string, seed = 1) { this.name = name; this.rng = new Rng(seed); }

  /* ---- transform stack: everything added between push/pop is placed relative to it ---- */
  push(p: V3, rotY = 0, q?: Q4) {
    const t = this.stack[this.stack.length - 1]; const lq = q ?? qAxis([0, 1, 0], rotY);
    this.stack.push({ p: add(t.p, qRot(t.q, p)), q: qMul(t.q, lq) }); return this;
  }
  pop() { if (this.stack.length > 1) this.stack.pop(); return this; }
  private X(v: V3): V3 { const t = this.stack[this.stack.length - 1]; return add(t.p, qRot(t.q, v)); }
  private D(v: V3): V3 { return qRot(this.stack[this.stack.length - 1].q, v); }

  /**
   * Pieces in the same group are nailed together. Pieces of different groups only rest on each other, so loose
   * furniture must be its own group: b.loose(() => { ...add a sofa... }). Group 0 is the building itself.
   */
  loose<T>(fn: () => T): T { const g = this.group; this.group = ++this.groups; const r = fn(); this.group = g; return r; }

  /** Lowest level: a convex solid. verts in the current transform, faces wind counter-clockwise from outside. */
  addSolid(verts: V3[], faces: { i: number[]; f: FaceSpec; uv?: V2[]; fit?: boolean }[], o: PieceOpts, bucket: 'opaque' | 'glass' = 'opaque'): number {
    const W = verts.map(v => this.X(v));
    const c: V3 = [0, 0, 0];
    const min: V3 = [1e9, 1e9, 1e9], max: V3 = [-1e9, -1e9, -1e9];
    for (const v of W) for (let k = 0; k < 3; k++) { if (v[k] < min[k]) min[k] = v[k]; if (v[k] > max[k]) max[k] = v[k]; }
    for (const v of W) for (let k = 0; k < 3; k++) c[k] += v[k] / W.length;
    const rel = W.map(v => sub(v, c));
    // volume by divergence theorem
    let vol = 0;
    for (const f of faces) for (let k = 1; k + 1 < f.i.length; k++) vol += dot(rel[f.i[0]], cross(rel[f.i[k]], rel[f.i[k + 1]])) / 6;
    const id = this.newPiece(c, rel, min, max, Math.max(1e-5, Math.abs(vol)) * MATS[o.mat].density, o);
    const jit: V2 = [this.rng.next() * 7, this.rng.next() * 7];
    for (const f of faces) {
      const p = f.i.map(i => rel[i]);
      const n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      const spec = F(f.f);
      this.emitFace(this.buckets[bucket], id, p, n, f.uv ?? this.planarUV(p.map(q => add(q, c)), n, spec.tex, jit, f.fit), spec, !!o.interior);
    }
    return id;
  }

  private newPiece(c: V3, hull: V3[], min: V3, max: V3, mass: number, o: PieceOpts): number {
    let r = 0; for (const h of hull) r = Math.max(r, Math.hypot(h[0], h[1], h[2]));
    const sz = clamp((max[0] - min[0]) * (max[1] - min[1]) + (max[1] - min[1]) * (max[2] - min[2]) + (max[0] - min[0]) * (max[2] - min[2]), 0.05, 2.5);
    // Big blocks of these materials are cabinets, fridges, mattresses...: shells, not solid stock.
    const shell = HOLLOW[o.mat]; if (shell && mass > shell) mass = shell + (mass - shell) * 0.08;
    this.pieces.push({ c, hull, mat: o.mat, mass, min, max, group: this.group, ghost: !!o.ghost, anchor: !!o.anchor, strong: o.strong ?? 1, toughness: MATS[o.mat].toughness * sz, size: r });
    return this.pieces.length - 1;
  }

  private planarUV(p: V3[], n: V3, tex: Tex, jit: V2, fit?: boolean): V2[] {
    let v: V3, u: V3;
    if (Math.abs(n[1]) > 0.9) { u = [1, 0, 0]; v = [0, 0, -Math.sign(n[1])]; }
    else { u = norm(cross([0, 1, 0], n)); v = cross(n, u); }
    if (fit) {
      const a = p.map(q => dot(q, u)), b = p.map(q => dot(q, v));
      const a0 = Math.min(...a), a1 = Math.max(...a), b0 = Math.min(...b), b1 = Math.max(...b);
      return p.map((_, i) => [(a[i] - a0) / (a1 - a0 || 1), (b[i] - b0) / (b1 - b0 || 1)]);
    }
    const s = TEX_SCALE[tex];
    if (UPRIGHT.has(tex)) return p.map(q => [dot(q, u) / s, dot(q, v) / s]);
    // grain follows the longest edge
    let best = 0, dir: V3 = u;
    for (let i = 0; i < p.length; i++) { const e = sub(p[(i + 1) % p.length], p[i]); const l = Math.hypot(...e); if (l > best) { best = l; dir = norm(e); } }
    let gu = dir, gv = cross(n, gu);
    if (tex === Tex.Bark) { gv = dir; gu = cross(gv, n); }
    return p.map(q => [dot(q, gu) / s + jit[0], dot(q, gv) / s + jit[1]]);
  }

  private emitFace(b: RawBucket, id: number, p: V3[], n: V3, uv: V2[], f: Required<Face>, interior: boolean) {
    const base = b.pos.length / 3;
    for (let i = 0; i < p.length; i++) {
      b.pos.push(p[i][0], p[i][1], p[i][2]);
      b.nrm.push(Math.round(n[0] * 127), Math.round(n[1] * 127), Math.round(n[2] * 127), 0);
      b.uv.push(uv[i][0], uv[i][1]);
      b.info.push(f.tex, f.tint, Math.round(f.ao * 255), (interior ? 1 : 0) | (f.glow ? 2 : 0));
      b.piece.push(id);
    }
    const ix = interior ? b.int : b.ext;
    for (let i = 1; i + 1 < p.length; i++) ix.push(base, base + i, base + i + 1);
  }

  addBox(o: BoxOpts): number {
    const [hx, hy, hz] = [o.s[0] / 2, o.s[1] / 2, o.s[2] / 2]; const q = o.rot ?? qIdent;
    const v: V3[] = [];
    for (let i = 0; i < 8; i++) v.push(add(o.c, qRot(q, [i & 1 ? hx : -hx, i & 2 ? hy : -hy, i & 4 ? hz : -hz])));
    const f = o.face, fit = o.fit;
    return this.addSolid(v, [
      { i: [1, 3, 7, 5], f: o.px ?? f, fit }, { i: [4, 6, 2, 0], f: o.nx ?? f, fit },
      { i: [2, 6, 7, 3], f: o.py ?? f, fit }, { i: [0, 1, 5, 4], f: o.ny ?? f, fit },
      { i: [4, 5, 7, 6], f: o.pz ?? f, fit }, { i: [1, 0, 2, 3], f: o.nz ?? f, fit },
    ], o);
  }

  /** Beam (rectangular section) from a to b. Split into `parts` lengths with slanted, splintered joints. */
  addBeam(o: PieceOpts & { a: V3; b: V3; w: number; h: number; face: FaceSpec; end?: FaceSpec; parts?: number; up?: V3 }): number[] {
    const dir = norm(sub(o.b, o.a)), L = Math.hypot(...sub(o.b, o.a));
    let up = o.up ?? (Math.abs(dir[1]) > 0.95 ? [0, 0, 1] as V3 : [0, 1, 0] as V3);
    const side = norm(cross(dir, up)); up = cross(side, dir);
    const parts = o.parts ?? 1; const ids: number[] = [];
    const cuts: V2[] = [[0, 0]];
    for (let i = 1; i < parts; i++) cuts.push([(i + this.rng.range(-0.25, 0.25)) / parts * L, this.rng.range(-0.8, 0.8) * o.h]);
    cuts.push([L, 0]);
    const P = (t: number, s: number, u: number): V3 => add(o.a, [dir[0] * t + side[0] * s + up[0] * u, dir[1] * t + side[1] * s + up[1] * u, dir[2] * t + side[2] * s + up[2] * u]);
    for (let i = 0; i < parts; i++) {
      const [t0, k0] = cuts[i], [t1, k1] = cuts[i + 1]; const w = o.w / 2, h = o.h / 2;
      const v = [P(t0 - k0, -w, -h), P(t0 - k0, w, -h), P(t0 + k0, w, h), P(t0 + k0, -w, h), P(t1 - k1, -w, -h), P(t1 - k1, w, -h), P(t1 + k1, w, h), P(t1 + k1, -w, h)];
      const e = o.end ?? Tex.WoodRaw;
      // side x up = -dir, so [0,1,2,3] seen from -dir is counter-clockwise
      ids.push(this.addSolid(v, [
        { i: [0, 1, 2, 3], f: e }, { i: [5, 4, 7, 6], f: e }, { i: [1, 5, 6, 2], f: o.face }, { i: [4, 0, 3, 7], f: o.face },
        { i: [3, 2, 6, 7], f: o.face }, { i: [4, 5, 1, 0], f: o.face },
      ], o));
    }
    return ids;
  }

  /** Cylinder/cone frustum along +Y (rotate with rot). */
  addCylinder(o: PieceOpts & { c: V3; r: number; r2?: number; h: number; seg?: number; rot?: Q4; face: FaceSpec; cap?: FaceSpec }): number {
    const n = o.seg ?? 8, r2 = o.r2 ?? o.r, q = o.rot ?? qIdent; const v: V3[] = [];
    for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r = k ? r2 : o.r; v.push(add(o.c, qRot(q, [Math.cos(a) * r, k ? o.h / 2 : -o.h / 2, Math.sin(a) * r]))); }
    const faces: { i: number[]; f: FaceSpec; uv?: V2[] }[] = []; const s = TEX_SCALE[F(o.face).tex];
    const jit = this.rng.next() * 4;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const u0 = i / n * Math.PI * 2 * o.r / s, u1 = (i + 1) / n * Math.PI * 2 * o.r / s;
      faces.push({ i: [i, n + i, n + j, j], f: o.face, uv: [[u0, jit], [u0, jit + o.h / s], [u1, jit + o.h / s], [u1, jit]] });
    }
    faces.push({ i: Array.from({ length: n }, (_, i) => i), f: o.cap ?? o.face });
    faces.push({ i: Array.from({ length: n }, (_, i) => n + (n - 1 - i)), f: o.cap ?? o.face });
    return this.addSolid(v, faces, o);
  }

  /** Arbitrary visual mesh with a simple convex collision hull. Use bucket 'foliage' for alpha-tested leaf cards. */
  addMesh(o: MeshOpts): number {
    const c = this.X(o.c); const nT = o.pos.length / 9;
    const P: V3[] = []; for (let i = 0; i < o.pos.length; i += 3) P.push(this.D([o.pos[i], o.pos[i + 1], o.pos[i + 2]]));
    let hull = o.hull?.map(h => this.D(h));
    if (!hull) {
      const lo: V3 = [1e9, 1e9, 1e9], hi: V3 = [-1e9, -1e9, -1e9];
      for (const p of P) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
      hull = []; for (let i = 0; i < 8; i++) hull.push([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]);
    }
    const min: V3 = [1e9, 1e9, 1e9], max: V3 = [-1e9, -1e9, -1e9];
    for (const h of hull) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], c[k] + h[k]); max[k] = Math.max(max[k], c[k] + h[k]); }
    const vol = (max[0] - min[0]) * (max[1] - min[1]) * (max[2] - min[2]) * 0.6;
    const id = this.newPiece(c, hull, min, max, o.mass ?? Math.max(1e-4, vol) * MATS[o.mat].density, o);
    const b = this.buckets[o.bucket ?? 'opaque']; const f = F(o.face);
    for (let t = 0; t < nT; t++) {
      const p = [P[t * 3], P[t * 3 + 1], P[t * 3 + 2]]; const fn = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      const base = b.pos.length / 3;
      for (let k = 0; k < 3; k++) {
        const vi = t * 3 + k; const n = o.nrm ? norm(this.D([o.nrm[vi * 3], o.nrm[vi * 3 + 1], o.nrm[vi * 3 + 2]])) : fn;
        b.pos.push(...p[k]); b.nrm.push(Math.round(n[0] * 127), Math.round(n[1] * 127), Math.round(n[2] * 127), 0);
        b.uv.push(o.uv[vi * 2], o.uv[vi * 2 + 1]); b.info.push(f.tex, f.tint, Math.round(f.ao * 255), (o.interior ? 1 : 0) | (f.glow ? 2 : 0)); b.piece.push(id);
      }
      (o.interior ? b.int : b.ext).push(base, base + 1, base + 2);
    }
    return id;
  }

  /** Window pane. Shatters into shards. Same (o,u,v,w,h) convention as addPanel; thickness defaults to 8 mm. */
  addGlass(o: { o: V3; u: V3; v: V3; w: number; h: number; t?: number; interior?: boolean; tint?: number }): number {
    const n = cross(o.u, o.v), t = o.t ?? 0.012; const P = (a: number, b: number, d: number): V3 => [0, 1, 2].map(k => o.o[k] + o.u[k] * a + o.v[k] * b + n[k] * d) as V3;
    const v = [P(0, 0, 0), P(o.w, 0, 0), P(o.w, o.h, 0), P(0, o.h, 0), P(0, 0, t), P(o.w, 0, t), P(o.w, o.h, t), P(0, o.h, t)];
    const f: Face = { tex: Tex.Glow, tint: o.tint ?? 0 };
    return this.addSolid(v, [{ i: [4, 5, 6, 7], f }, { i: [1, 0, 3, 2], f }], { mat: Mat.Glass, interior: o.interior }, 'glass');
  }

  /** A flat sheet (wall skin, floor, ceiling, roof plane) pre-fractured into convex shards around its openings. */
  addPanel(o: PanelOpts): number[] {
    const n = cross(o.u, o.v); const outline = o.outline ?? rectPoly(0, 0, o.w, o.h);
    const cells = this.cells(o, outline); const ids: number[] = []; const uvo = o.uvo ?? [0, 0];
    const front = F(o.front), back = F(o.back), edge = F(o.edge);
    const sf = TEX_SCALE[front.tex], sb = TEX_SCALE[back.tex], se = TEX_SCALE[edge.tex];
    const P = (p: V2, d: number): V3 => [0, 1, 2].map(k => o.o[k] + o.u[k] * p[0] + o.v[k] * p[1] + n[k] * d) as V3;
    for (const parts of cells) {
      parts.sort((a, b) => polyArea(b) - polyArea(a));
      const main = parts[0];
      const mk = (poly: V2[]) => {
        const m = poly.length; const v: V3[] = [...poly.map(p => P(p, 0)), ...poly.map(p => P(p, o.t))];
        const faces: { i: number[]; f: FaceSpec; uv?: V2[] }[] = [
          { i: poly.map((_, i) => m + i), f: front, uv: poly.map(p => [(p[0] + uvo[0]) / sf, (p[1] + uvo[1]) / sf]) },
          { i: poly.map((_, i) => m - 1 - i), f: back, uv: poly.slice().reverse().map(p => [-(p[0] + uvo[0]) / sb, (p[1] + uvo[1]) / sb]) },
        ];
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m, L = Math.hypot(poly[j][0] - poly[i][0], poly[j][1] - poly[i][1]) / se, r = (poly[i][0] + poly[i][1]) / se;
          faces.push({ i: [i, j, m + j, m + i], f: edge, uv: [[r, 0], [r + L, 0], [r + L, o.t / se], [r, o.t / se]] });
        }
        return { v, faces };
      };
      const a = mk(main); const id = this.addSolid(a.v, a.faces, o); ids.push(id);
      // slivers left over beside openings are glued visually to their neighbour
      for (let k = 1; k < parts.length; k++) {
        if (polyArea(parts[k]) > 0.03) { const s = mk(parts[k]); ids.push(this.addSolid(s.v, s.faces, o)); continue; }
        const s = mk(parts[k]); const c = this.pieces[id].c; const W = s.v.map(v => sub(this.X(v), c));
        for (const f of s.faces) { const p = f.i.map(i => W[i]); this.emitFace(this.buckets.opaque, id, p, norm(cross(sub(p[1], p[0]), sub(p[2], p[0]))), f.uv!, F(f.f), !!o.interior); }
        this.pieces[id].mass += polyArea(parts[k]) * o.t * MATS[o.mat].density;
      }
    }
    return ids;
  }

  private cells(o: PanelOpts, outline: V2[]): V2[][][] {
    const R = this.rng; const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); const W = x1 - x0, H = y1 - y0;
    let polys: V2[][] = [];
    if (o.pattern === 'voronoi') {
      const s = typeof o.cell === 'number' ? o.cell : o.cell[0];
      const nx = Math.max(1, Math.round(W / s)), ny = Math.max(1, Math.round(H / s)); const pts: V2[] = [];
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pts.push([x0 + (i + 0.5 + R.range(-0.38, 0.38)) * W / nx, y0 + (j + 0.5 + R.range(-0.38, 0.38)) * H / ny]);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const c = pts[j * nx + i]; let p = outline;
        for (let dj = -2; dj <= 2 && p.length; dj++) for (let di = -2; di <= 2 && p.length; di++) {
          const a = i + di, b = j + dj; if ((!di && !dj) || a < 0 || b < 0 || a >= nx || b >= ny) continue;
          const q = pts[b * nx + a]; const nxx = q[0] - c[0], nyy = q[1] - c[1];
          p = clipHalf(p, nxx, nyy, (nxx * (q[0] + c[0]) + nyy * (q[1] + c[1])) / 2);
        }
        if (p.length) polys.push(p);
      }
    } else if (o.pattern === 'planks') {
      const [cl, ch] = typeof o.cell === 'number' ? [o.cell, 0.2] : o.cell; const rows = Math.max(1, Math.round(H / ch)), rh = H / rows;
      for (let r = 0; r < rows; r++) {
        let x = x0, k = 0; const ya = y0 + r * rh, yb = ya + rh; let first = true;
        while (x < x1 - 1e-6) {
          let nxt = x + cl * R.range(0.6, 1.4) * (first ? R.range(0.4, 1) : 1); first = false; let k2 = R.range(-0.9, 0.9) * Math.min(rh, 0.25);
          if (nxt > x1 - cl * 0.35) { nxt = x1; k2 = 0; }
          const p = clipPoly([[x - k, ya], [nxt - k2, ya], [nxt + k2, yb], [x + k, yb]], outline); if (p.length) polys.push(p);
          x = nxt; k = k2;
        }
      }
    } else {
      const [cw, ch] = typeof o.cell === 'number' ? [o.cell, o.cell] : o.cell; const nx = Math.max(1, Math.round(W / cw)), ny = Math.max(1, Math.round(H / ch));
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = clipPoly(rectPoly(x0 + i * W / nx, y0 + j * H / ny, W / nx, H / ny), outline); if (p.length) polys.push(p); }
    }
    polys = polys.filter(p => polyArea(p) > 1e-5);
    return polys.map(p => {
      let parts = [p];
      for (const h of o.holes ?? []) {
        const next: V2[][] = [];
        for (const q of parts) {
          const inside = clipPoly(q, rectPoly(h.x, h.y, h.w, h.h)); if (!inside.length || polyArea(inside) < 1e-6) { next.push(q); continue; }
          const L = clipHalf(q, 1, 0, h.x), r = clipHalf(q, -1, 0, -(h.x + h.w));
          const mid = clipHalf(clipHalf(q, -1, 0, -h.x), 1, 0, h.x + h.w);
          const B = mid.length ? clipHalf(mid, 0, 1, h.y) : [], T = mid.length ? clipHalf(mid, 0, -1, -(h.y + h.h)) : [];
          for (const z of [L, r, B, T]) if (z.length && polyArea(z) > 1e-6) next.push(z);
        }
        parts = next;
      }
      return parts;
    }).filter(p => p.length);
  }

  /** Concrete pad under the structure: solid, driveable, not destructible. */
  addSlab(s: Slab) { this.slabs.push(s); return this; }
  /** Force a bond between two pieces (e.g. a hanging lamp). cap in newtons. */
  bond(a: number, b: number, cap = 5000) { this.extra.push({ a, b, cap }); return this; }
  /** Every piece of the building (group 0) whose underside is at or below y stands on the foundation. */
  anchorBelow(y: number) { for (const p of this.pieces) if (p.min[1] <= y + 0.02 && MATS[p.mat].name !== 'foliage') p.anchor = true; return this; }

  build(): Blueprint {
    const P = this.pieces, n = P.length; if (n > 65535) throw new Error(`${this.name}: too many pieces`);
    const EPS = 0.045;
    // spatial hash broad phase
    const cs = 1.2; const map = new Map<number, number[]>(); const key = (x: number, y: number, z: number) => (x + 512) + (y + 512) * 1024 + (z + 512) * 1048576;
    const A: number[] = [], B: number[] = [], cap: number[] = [], fix: number[] = [], cab: number[] = [], cba: number[] = [], bx: number[] = [], by: number[] = [], bz: number[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) {
      const p = P[i]; const a = p.min.map(v => Math.floor((v - EPS) / cs)), b = p.max.map(v => Math.floor((v + EPS) / cs));
      for (let x = a[0]; x <= b[0]; x++) for (let y = a[1]; y <= b[1]; y++) for (let z = a[2]; z <= b[2]; z++) {
        const k = key(x, y, z); let l = map.get(k); if (!l) map.set(k, l = []);
        for (const j of l) {
          const q = P[j];
          if (p.min[0] > q.max[0] + EPS || q.min[0] > p.max[0] + EPS || p.min[1] > q.max[1] + EPS || q.min[1] > p.max[1] + EPS || p.min[2] > q.max[2] + EPS || q.min[2] > p.max[2] + EPS) continue;
          const id = j * 65536 + i; if (seen.has(id)) continue; seen.add(id);
          const c = contact(p, q, EPS); if (!c) continue;
          this.addBondRec(i, j, c.area, c.n, c.p, A, B, cap, fix, cab, cba, bx, by, bz);
        }
        l.push(i);
      }
    }
    for (const e of this.extra) {
      const a = P[e.a], b = P[e.b]; const d = sub(a.c, b.c); const L = Math.hypot(...d) || 1;
      A.push(e.a); B.push(e.b); cap.push(e.cap); fix.push(1); const up = d[1] / L;
      cab.push(up > 0.7 ? 0.1 : 0.4); cba.push(up < -0.7 ? 0.1 : 0.4);
      bx.push((a.c[0] + b.c[0]) / 2); by.push((a.c[1] + b.c[1]) / 2); bz.push((a.c[2] + b.c[2]) / 2);
    }
    const nb = A.length; const adjStart = new Int32Array(n + 1);
    for (let b = 0; b < nb; b++) { adjStart[A[b] + 1]++; adjStart[B[b] + 1]++; }
    for (let i = 0; i < n; i++) adjStart[i + 1] += adjStart[i];
    const at = adjStart.slice(), adjPiece = new Int32Array(nb * 2), adjBond = new Int32Array(nb * 2);
    for (let b = 0; b < nb; b++) { adjPiece[at[A[b]]] = B[b]; adjBond[at[A[b]]++] = b; adjPiece[at[B[b]]] = A[b]; adjBond[at[B[b]]++] = b; }
    const graph: BondGraph = {
      n, mass: Float32Array.from(P, p => p.mass), anchored: Uint8Array.from(P, p => p.anchor ? 1 : 0), adjStart, adjPiece, adjBond,
      bondA: Int32Array.from(A), bondB: Int32Array.from(B), bondFixed: Uint8Array.from(fix), bondCap: Float32Array.from(cap), costAB: Float32Array.from(cab), costBA: Float32Array.from(cba),
      bx: Float32Array.from(bx), by: Float32Array.from(by), bz: Float32Array.from(bz),
    };
    // Calibrate: an undamaged structure must stand with margin, whatever the generator produced.
    const out = makeSolveOut(n, nb);
    for (let it = 0; it < 4; it++) { solve(graph, null, 0, null, out); let bad = 0; for (let b = 0; b < nb; b++) if (out.ratio[b] > 0.4) { graph.bondCap[b] *= out.ratio[b] / 0.36; bad++; } if (!bad) break; }
    solve(graph, null, 0, null, out);
    const floating: number[] = []; for (let i = 0; i < n; i++) if (out.dist[i] === Infinity) floating.push(i);
    if (floating.length) console.warn(`[blueprint ${this.name}] ${floating.length}/${n} pieces have no path to the ground, e.g.`, floating.slice(0, 5).map(i => `${MATS[P[i].mat].name}@${P[i].c.map(v => v.toFixed(2))}`).join(' '));
    this.floating = floating;

    const min: V3 = [1e9, 1e9, 1e9], max: V3 = [-1e9, -1e9, -1e9]; for (const p of P) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p.min[k]); max[k] = Math.max(max[k], p.max[k]); }
    let radius = 0; for (const p of P) radius = Math.max(radius, Math.hypot(...p.c) + p.size);
    // query grid
    const gx = Math.floor(max[0] - min[0]) + 1, gy = Math.floor(max[1] - min[1]) + 1, gz = Math.floor(max[2] - min[2]) + 1; const cellOf: number[][] = Array.from({ length: gx * gy * gz }, () => []);
    for (let i = 0; i < n; i++) { const p = P[i]; for (let x = Math.floor(p.min[0] - min[0]); x <= Math.floor(p.max[0] - min[0]); x++) for (let y = Math.floor(p.min[1] - min[1]); y <= Math.floor(p.max[1] - min[1]); y++) for (let z = Math.floor(p.min[2] - min[2]); z <= Math.floor(p.max[2] - min[2]); z++) if (x >= 0 && y >= 0 && z >= 0 && x < gx && y < gy && z < gz) cellOf[x + gx * (y + gy * z)].push(i); }
    const start = new Int32Array(cellOf.length + 1); for (let i = 0; i < cellOf.length; i++) start[i + 1] = start[i] + cellOf[i].length;
    const items = new Int32Array(start[cellOf.length]); cellOf.forEach((c, i) => items.set(c, start[i]));
    const bk = (r: RawBucket): Bucket | null => r.pos.length ? { pos: Float32Array.from(r.pos), nrm: Int8Array.from(r.nrm), uv: Float32Array.from(r.uv), info: Uint8Array.from(r.info), piece: Uint16Array.from(r.piece), index: Uint32Array.from(r.ext.concat(r.int)), exteriorCount: r.ext.length } : null;
    return { name: this.name, pieces: P, graph, opaque: bk(this.buckets.opaque), foliage: bk(this.buckets.foliage), glass: bk(this.buckets.glass), radius, min, max, slabs: this.slabs, value: this.value, grid: { ox: min[0], oy: min[1], oz: min[2], nx: gx, ny: gy, nz: gz, start, items } };
  }
  /** After build(): pieces with no load path to the ground. Must be empty for a correct structure. */
  floating: number[] = [];

  private addBondRec(i: number, j: number, area: number, nn: V3, cp: V3, A: number[], B: number[], cap: number[], fix: number[], cab: number[], cba: number[], bx: number[], by: number[], bz: number[]) {
    const a = this.pieces[i], b = this.pieces[j]; const fixed = a.group === b.group;
    const ma = MATS[a.mat], mb = MATS[b.mat];
    let c = pairCap(a.mat, b.mat, area) * a.strong * b.strong;
    const dy = a.c[1] - b.c[1]; const hd = Math.hypot(a.c[0] - b.c[0], a.c[2] - b.c[2]);
    const stiff = (Math.min(ma.minCap, mb.minCap) >= 5000 ? 0.55 : ma.brittle > 0.9 || mb.brittle > 0.9 ? 1.8 : 1);
    let ab: number, ba: number; // cost of a carried by b, b carried by a
    if (Math.abs(nn[1]) > 0.6) { // stacked
      const down = 0.04 + Math.abs(dy) * 0.03 + hd * 0.15, hang = (0.5 + Math.abs(dy) * 0.4 + hd * 0.5) * stiff;
      if (dy > 0) { ab = down; ba = hang; } else { ab = hang; ba = down; }
    } else { ab = ba = (0.25 + hd * 0.7 + Math.abs(dy) * 0.1) * stiff; }
    if (!fixed) {
      if (Math.abs(nn[1]) <= 0.6) return; // things standing side by side do not hold each other
      if (dy > 0) { ba = Infinity; ab = 0.05; } else { ab = Infinity; ba = 0.05; }
      c = Math.max(c, 4000);
    }
    A.push(i); B.push(j); cap.push(c); fix.push(fixed ? 1 : 0); cab.push(ab); cba.push(ba); bx.push(cp[0]); by.push(cp[1]); bz.push(cp[2]);
  }
}

/* Contact between two convex hulls: separating axis from face-ish axes, then the overlap area on that plane. */
const AX: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
function axesOf(p: PieceDef): V3[] {
  const c = (p as any)._ax as V3[] | undefined; if (c) return c;
  const h = p.hull, r: V3[] = AX.slice();
  const push = (n: V3) => { const l = Math.hypot(...n); if (l < 1e-7) return; const m: V3 = [n[0] / l, n[1] / l, n[2] / l]; for (const a of r) if (Math.abs(dot(a, m)) > 0.9995) return; r.push(m); };
  // supporting planes of the hull through vertex triples (hulls are tiny, 6..24 vertices)
  const N = Math.min(h.length, 16);
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) for (let k = j + 1; k < N; k++) {
    const n = cross(sub(h[j], h[i]), sub(h[k], h[i])); const l = Math.hypot(...n); if (l < 1e-6) continue; const m: V3 = [n[0] / l, n[1] / l, n[2] / l]; const d = dot(m, h[i]);
    let lo = 0, hi = 0; for (const q of h) { const s = dot(m, q) - d; if (s > hi) hi = s; if (s < lo) lo = s; } if (hi > 1e-4 && lo < -1e-4) continue; push(m); if (r.length > 14) { (p as any)._ax = r; return r; }
  }
  (p as any)._ax = r; return r;
}
function contact(a: PieceDef, b: PieceDef, eps: number): { area: number; n: V3; p: V3 } | null {
  let best = -1e9, bn: V3 = [0, 1, 0]; let bd = 0; const d = sub(b.c, a.c);
  for (const set of [axesOf(a), axesOf(b)]) for (const ax of set) {
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; const o = dot(ax, d);
    for (const q of a.hull) { const s = dot(ax, q); if (s < a0) a0 = s; if (s > a1) a1 = s; }
    for (const q of b.hull) { const s = dot(ax, q) + o; if (s < b0) b0 = s; if (s > b1) b1 = s; }
    const s1 = b0 - a1, s2 = a0 - b1; const s = Math.max(s1, s2); if (s > eps) return null;
    if (s > best + 1e-6) { best = s; bn = s1 >= s2 ? ax : [-ax[0], -ax[1], -ax[2]]; bd = s1 >= s2 ? (a1 + b0) / 2 : -(a0 + b1) / 2; }
  }
  // project the material near the contact plane
  const t: V3 = Math.abs(bn[1]) < 0.9 ? norm(cross([0, 1, 0], bn)) : [1, 0, 0]; const u = cross(bn, t);
  const band = Math.max(0.05, -best + 0.03);
  const pa: V2[] = [], pb: V2[] = [];
  for (const q of a.hull) if (dot(bn, q) > bd - band) pa.push([dot(q, t), dot(q, u)]);
  for (const q of b.hull) { const w = add(q, d); if (dot(bn, w) < bd + band) pb.push([dot(w, t), dot(w, u)]); }
  const ha = hull2(pa), hb = hull2(pb); let area = 0; let c2: V2 | null = null;
  if (ha.length >= 3 && hb.length >= 3 && polyArea(ha) > 1e-6 && polyArea(hb) > 1e-6) { const x = clipPoly(ha, hb); if (x.length) { area = polyArea(x); c2 = polyCentroid(x); } }
  if (!c2) { const all = [...pa, ...pb]; if (!all.length) return null; c2 = [all.reduce((s, q) => s + q[0], 0) / all.length, all.reduce((s, q) => s + q[1], 0) / all.length]; }
  const p: V3 = [0, 1, 2].map(k => a.c[k] + bn[k] * bd + t[k] * c2![0] + u[k] * c2![1]) as V3;
  return { area: Math.max(area, 0.0008), n: bn, p };
}
