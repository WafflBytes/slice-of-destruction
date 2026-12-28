/**
 * Destruction runtime. A Structure is an instance of a Blueprint standing in the world. Its pieces are
 *   attached (static, bonded, checked by the load solver)  ->  dynamic (part of an Actor: one rigid body with 1..n pieces)  ->  gone.
 * The car breaks pieces *before* the physics step touches them and pays for it in momentum, so it ploughs through
 * walls instead of stopping dead. Whatever loses its load path falls as big clusters, which split again on impact.
 */
import * as THREE from 'three';
import type { Blueprint } from './blueprint.ts';
import type { DestructEvents, FX } from './iface.ts';
import { MATS, Mat } from './materials.ts';
import type { V3 } from './math.ts';
import { FIXED_DT, GRAVITY, Layer, type Physics } from './physics.ts';
import { type SolveOut, makeSolveOut, solve } from './solver.ts';
import type { RenderHandle, StructRenderer } from './structRender.ts';

const ATT = 1, DYN = 2, GONE = 3;
const rnd = (a: number, b: number) => a + (b - a) * Math.random();

export class Structure {
  health: Float32Array | null = null; out: SolveOut | null = null;
  bodies: any[] | null = null; cursor = 0; loaded = false;
  dirty = false; nextSolve = 0; lostMass = 0; totalMass = 0; broken = 0; settledAt = 0; lastHit = -1e9;
  readonly c: number; readonly s: number;
  constructor(readonly id: number, readonly bp: Blueprint, readonly base: number, readonly x: number, readonly z: number, readonly yaw: number, readonly handle: RenderHandle, readonly tag: any) {
    this.c = Math.cos(yaw); this.s = Math.sin(yaw); for (const p of bp.pieces) this.totalMass += p.mass;
  }
  wx(lx: number, lz: number) { return this.x + this.c * lx + this.s * lz; }
  wz(lx: number, lz: number) { return this.z - this.s * lx + this.c * lz; }
  lx(x: number, z: number) { return this.c * (x - this.x) - this.s * (z - this.z); }
  lz(x: number, z: number) { return this.s * (x - this.x) + this.c * (z - this.z); }
  /** 0..1 share of the building that is no longer standing. */
  get destroyed() { return this.lostMass / this.totalMass; }
}

interface Actor {
  st: Structure; pieces: number[]; rel: Float32Array; /** local point the shape origin sits at */ com: V3;
  body: any; bp: number; mp: number; mass: number; n: number; mat: Mat; layer: Layer;
  cur: Float32Array; prev: Float32Array; v: V3; asleep: boolean; settled: boolean; age: number; r: number; dead: boolean; calm: boolean; still: number; frozen: boolean; /** age at which it last started to fly */ since: number;
}
export interface RamBox { /** centre, world */ p: V3; /** world axes of the box, unit */ ax: V3; ay: V3; az: V3; half: V3; v: V3; w: V3; /** centre of mass, world */ com: V3; mass: number; push: number }
export interface RamHit { j: V3; at: V3 }

export class Destruction {
  readonly structures: Structure[] = [];
  private state: Uint8Array; private actorOf: (Actor | null)[]; private actors: Actor[] = [];
  private cells = new Map<number, Structure[]>(); private shapes = new Map<Blueprint, any[]>();
  private step = 0; private stamp: Uint32Array; private stampN = 0; private budget = 0; private dirtyList = new Set<Structure>();
  private loadedSet = new Set<Structure>(); private maxR = 0;
  /** Weak computer: shells grind small pieces to dust and rubble comes to rest sooner, since moving rubble is what costs time. */ light = false;
  stats = { actors: 0, awake: 0, statics: 0, solves: 0, bodies: 0 };
  maxActors = 14000;
  /** Top of the ground or foundation slab at a world point. */
  ground: (x: number, z: number) => number = () => 0;
  private eye: V3 = [0, 0, 0];
  /** Ambient dust while things fall. */
  private dustT = 0;

  constructor(private ph: Physics, private sr: StructRenderer, private fx: FX, private ev: DestructEvents, capacity: number) {
    this.state = new Uint8Array(capacity); this.actorOf = new Array(capacity).fill(null); this.stamp = new Uint32Array(70000);
  }

  add(bp: Blueprint, x: number, z: number, yaw: number, palette: number[], batched: boolean, tag: any = null): Structure {
    const base = this.sr.alloc(bp.pieces.length); const h = this.sr.add(bp, base, this.sr.palette(palette), new THREE.Vector3(x, 0, z), batched);
    const st = new Structure(this.structures.length, bp, base, x, z, yaw, h, tag); this.structures.push(st);
    const qy = Math.sin(yaw / 2), qw = Math.cos(yaw / 2);
    for (let i = 0; i < bp.pieces.length; i++) { const c = bp.pieces[i].c; this.state[base + i] = ATT; this.sr.set(base + i, st.wx(c[0], c[2]), c[1], st.wz(c[0], c[2]), 1, 0, qy, 0, qw); }
    const k = this.key(x, z); let l = this.cells.get(k); if (!l) this.cells.set(k, l = []); l.push(st); if (bp.radius > this.maxR) this.maxR = bp.radius;
    return st;
  }
  private key(x: number, z: number) { return Math.floor(x / 16) * 4096 + Math.floor(z / 16); }
  near(x: number, z: number, r: number, fn: (s: Structure) => void) {
    const R = r + this.maxR; const x0 = Math.floor((x - R) / 16), x1 = Math.floor((x + R) / 16), z0 = Math.floor((z - R) / 16), z1 = Math.floor((z + R) / 16);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const l = this.cells.get(i * 4096 + j); if (l) for (const s of l) { const d = r + s.bp.radius; if ((s.x - x) ** 2 + (s.z - z) ** 2 < d * d) fn(s); } }
  }

  /* ------------------------------ static collision streaming ------------------------------ */
  private shape(bp: Blueprint, i: number): any {
    let l = this.shapes.get(bp); if (!l) this.shapes.set(bp, l = new Array(bp.pieces.length)); let sh = l[i]; if (sh) return sh;
    const p = bp.pieces[i]; const m = [0, 0, 0]; for (const h of p.hull) for (let k = 0; k < 3; k++) m[k] = Math.max(m[k], Math.abs(h[k]));
    // Shrink a little so that neighbours do not start in contact when they come loose.
    const sc = m.map(h => h > 0.02 ? (h - 0.006) / h : 1) as V3;
    let pts = p.hull; if (pts.length > 24) pts = pts.filter((_, k) => k % Math.ceil(p.hull.length / 24) === 0);
    sh = this.ph.hull(pts.map(h => [h[0] * sc[0], h[1] * sc[1], h[2] * sc[2]]), Math.max(20, p.mass / Math.max(1e-6, this.hullVol(p.hull, m as V3))));
    if (!sh) sh = this.ph.box([Math.max(m[0], 0.01), Math.max(m[1], 0.01), Math.max(m[2], 0.01)], Math.max(20, p.mass / Math.max(1e-5, 8 * m[0] * m[1] * m[2])), 0.003);
    l[i] = sh; return sh;
  }
  /** Rough hull volume: prisms and boxes dominate, so mass / density is close enough. */
  private hullVol(_h: V3[], m: V3) { return Math.max(8 * m[0] * m[1] * m[2] * 0.75, 1e-5); }

  /** aim = a second place that is about to be hit from afar. */
  stream(x: number, z: number, speed: number, aim?: { x: number; z: number } | null) {
    this.eye = [x, 0, z]; const quota = this.load(x, z, speed, 260, performance.now()); if (aim && quota > 0) this.load(aim.x, aim.z, 0, quota, performance.now(), 3);
    if (this.step % 30 === 0) for (const s of this.loadedSet) {
      if (Math.hypot(s.x - x, s.z - z) < s.bp.radius + 70 || s.lastHit > this.step - 600 || aim && Math.hypot(s.x - aim.x, s.z - aim.z) < s.bp.radius + 12) continue;
      if (s.broken && this.stats.statics < 50000) continue; // its rubble still lies on these floors
      for (const b of s.bodies!) if (b) { this.ph.remove(b); this.stats.statics--; } s.bodies = null; s.loaded = false; this.loadedSet.delete(s);
    }
  }
  private load(x: number, z: number, speed: number, quota: number, t0: number, R = 14 + speed * 1.3) {
    this.near(x, z, R, s => {
      if (s.loaded) return; if (!s.bodies) { s.bodies = new Array(s.bp.pieces.length).fill(null); s.cursor = 0; this.loadedSet.add(s); }
      const n = s.bp.pieces.length; const qy = Math.sin(s.yaw / 2), qw = Math.cos(s.yaw / 2);
      // A house that is still a while away may take several steps, so that approaching a street does not make the picture stutter.
      const wait = R < 14 || Math.hypot(s.x - x, s.z - z) - s.bp.radius > 5 + speed * 0.6;
      while (s.cursor < n && quota > 0) {
        if (wait && s.cursor % 16 === 0 && performance.now() - t0 > 2.5) return;
        const i = s.cursor++; const p = s.bp.pieces[i]; if (p.ghost || p.mat === Mat.Foliage || this.state[s.base + i] !== ATT) continue;
        const m = MATS[p.mat]; s.bodies[i] = this.ph.body(this.shape(s.bp, i), [s.wx(p.c[0], p.c[2]), p.c[1], s.wz(p.c[0], p.c[2])], [0, qy, 0, qw], false, Layer.Struct, { friction: m.friction, restitution: m.restitution });
        this.stats.statics++; quota--;
      }
      if (s.cursor >= n) s.loaded = true;
    });
    return quota;
  }

  /** Does a standing wall of `s` (not furniture) cross the straight line between two world points at body height? */
  wallBetween(s: Structure, x0: number, z0: number, x1: number, z1: number, y0 = 0.45, y1 = 1.6): boolean {
    const a = s.lx(x0, z0), b = s.lz(x0, z0), dx = s.lx(x1, z1) - a, dz = s.lz(x1, z1) - b; let hit = false;
    this.query(s, Math.min(a, a + dx), y0, Math.min(b, b + dz), Math.max(a, a + dx), y1, Math.max(b, b + dz), i => {
      if (hit) return; const p = s.bp.pieces[i]; if (p.group !== 0) return; let t0 = 0, t1 = 1;
      for (const [o, d, lo, hi] of [[a, dx, p.min[0], p.max[0]], [b, dz, p.min[2], p.max[2]]]) { if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) return; continue; } const u = (lo - o) / d, v = (hi - o) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 > t1) return; } hit = true;
    });
    return hit;
  }

  /** Distance along a straight line to the first thing that stops a shell: standing pieces or heavy rubble, not leaves or glass. Infinity = nothing. Panes on the way are passed to onGlass. */
  trace(p: V3, dir: V3, len: number, rubble = 25, onGlass?: (s: Structure, i: number) => void): number {
    const inv = dir.map(d => 1 / (Math.abs(d) < 1e-9 ? 1e-9 : d)); let best = Infinity; const h = this.ph.heap;
    for (const a of this.actors) { if (a.dead || !a.body || a.mass < rubble || a.mat === Mat.Foliage) continue; const B = a.bp; let t0 = 0, t1 = Math.min(best, len); for (let k = 0; k < 3; k++) { const u = (h[B + 8 + k] - p[k]) * inv[k], v = (h[B + 12 + k] - p[k]) * inv[k]; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 > t1) break; } if (t0 <= t1) best = t0; }
    const STEP = 4; for (let d = 0; d < Math.min(len, best); d += STEP) {
      const l = Math.min(STEP, len - d), m = d + l / 2; let found = Infinity;
      this.near(p[0] + dir[0] * m, p[2] + dir[2] * m, l / 2 + 0.1, s => {
        const o: V3 = [s.lx(p[0], p[2]), p[1], s.lz(p[0], p[2])], q: V3 = [s.c * dir[0] - s.s * dir[2], dir[1], s.s * dir[0] + s.c * dir[2]], a = q.map((v, k) => o[k] + v * d), b = q.map((v, k) => o[k] + v * (d + l));
        this.query(s, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2]), i => {
          const P = s.bp.pieces[i]; if (P.ghost || P.mat === Mat.Foliage) return; let t0 = d, t1 = d + l; for (let k = 0; k < 3; k++) { const e = Math.abs(q[k]) < 1e-9 ? 1e-9 : q[k], u = (P.min[k] - o[k]) / e, v = (P.max[k] - o[k]) / e; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 > t1) return; }
          if (P.mat === Mat.Glass) { onGlass?.(s, i); return; } found = Math.min(found, t0);
        });
      });
      if (found < Infinity) { best = Math.min(best, found); break; }
    }
    return best <= len ? best : Infinity;
  }
  /** Smash a single pane. */
  shatter(s: Structure, i: number, v: V3) { if (this.state[s.base + i] === ATT) this.knock(s, i, v, [0, 0, 0], true, 10); }

  /* ------------------------------ breaking ------------------------------ */
  private healthOf(s: Structure) { return s.health ??= new Float32Array(s.bp.graph.bondA.length).fill(1); }
  private touch(s: Structure) { s.dirty = true; s.lastHit = this.step; this.dirtyList.add(s); }
  private detach(s: Structure, i: number) {
    const g = s.base + i; this.state[g] = DYN; const p = s.bp.pieces[i]; s.lostMass += p.mass; s.broken++;
    const b = s.bodies?.[i]; if (b) { this.ph.remove(b); s.bodies![i] = null; this.stats.statics--; }
    if (!s.handle.batched) s.handle.damaged = true; // from now on faces between the pieces may show
    this.touch(s);
  }
  private hide(s: Structure, i: number) { const g = s.base + i, d = this.sr.data; this.state[g] = GONE; this.actorOf[g] = null; this.sr.set(g, d[g * 8], d[g * 8 + 1], d[g * 8 + 2], 0, 0, 0, 0, 1); }

  /** Knock one attached piece out with a velocity. */
  private knock(s: Structure, i: number, v: V3, w: V3, byCar: boolean, energy: number, dust = false) {
    const p = s.bp.pieces[i], m = MATS[p.mat]; const x = s.wx(p.c[0], p.c[2]), y = p.c[1], z = s.wz(p.c[0], p.c[2]);
    this.detach(s, i); const val = s.bp.value * p.mass / s.totalMass; this.ev.onBreak(p.mat, x, y, z, energy, byCar, val, s, i);
    const sp = Math.hypot(v[0], v[1], v[2]); const area = Math.min(1.5, p.size);
    this.fx.chips(m.chip, x, y, z, v[0] * 0.7, v[1] * 0.7 + 0.8, v[2] * 0.7, Math.ceil((p.mat === Mat.Glass ? 26 : 3) * area + Math.min(4, sp * 0.2)), 1 + sp * 0.18);
    if (m.dust > 0.2 && Math.random() < 0.55) this.fx.dust(x, y, z, v[0] * 0.25, 0.2, v[2] * 0.25, 0.35 + area * 0.4, m.dust * 0.7, m.dustColor[0], m.dustColor[1], m.dustColor[2]);
    if (p.mat === Mat.Glass) { this.hide(s, i); return; }
    // Hard hits pulverise brittle sheets instead of leaving perfect tiles.
    if (m.shatter > 0 && sp > m.shatter && Math.random() < 0.55 || dust) { this.fx.chips(m.chip, x, y, z, v[0] * 0.6, v[1], v[2] * 0.6, 7, 2.2); this.hide(s, i); return; }
    this.spawn(s, [i], [x, y, z], [0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)], v, w);
  }

  /** One rigid body from pieces that keep their relative places. `at` = world position of the centre of pieces[0]. */
  private spawn(s: Structure, pieces: number[], at: V3, q: number[], v: V3, w: V3): Actor | null {
    const bp = s.bp; const o = bp.pieces[pieces[0]].c; let shape: any, own = false;
    if (pieces.length === 1) shape = this.shape(bp, pieces[0]);
    else { shape = this.ph.compound(pieces.map(i => { const c = bp.pieces[i].c; return { shape: this.shape(bp, i), p: [c[0] - o[0], c[1] - o[1], c[2] - o[2]] as V3 }; })); own = true; if (!shape) { for (const i of pieces) this.hide(s, i); return null; } }
    let mass = 0, mm = -1, mat = Mat.Wood, r = 0; const by = new Map<Mat, number>();
    for (const i of pieces) { const p = bp.pieces[i]; mass += p.mass; const t = (by.get(p.mat) ?? 0) + p.mass; by.set(p.mat, t); if (t > mm) { mm = t; mat = p.mat; } }
    const M = MATS[mat]; const layer = pieces.length === 1 && (mass < 5 || mat === Mat.Foliage) ? Layer.Small : Layer.Big;
    const leafy = mat === Mat.Foliage || by.has(Mat.Foliage);
    const b = this.ph.body(shape, at, q, true, layer, { friction: M.friction, restitution: M.restitution, v, w, mass: Math.max(0.3, mass), linDamp: leafy ? 0.25 : 0.04, angDamp: leafy ? 0.5 : 0.25, maxAng: 14, rubble: true });
    const c = shape.GetCenterOfMass(); const com: V3 = [c.GetX(), c.GetY(), c.GetZ()]; if (own) shape.Release();
    if (!b) { for (const i of pieces) this.hide(s, i); return null; }
    const rel = new Float32Array(pieces.length * 3);
    pieces.forEach((i, k) => { const p = bp.pieces[i]; for (let a = 0; a < 3; a++) rel[k * 3 + a] = p.c[a] - o[a] - com[a]; r = Math.max(r, Math.hypot(rel[k * 3], rel[k * 3 + 1], rel[k * 3 + 2]) + p.size); });
    const a: Actor = { st: s, pieces, rel, com, body: b, bp: this.ph.bodyPtr(b), mp: this.ph.motionPtr(b), mass, n: pieces.length, mat, layer, cur: new Float32Array(7), prev: new Float32Array(7), v: [v[0], v[1], v[2]], asleep: false, settled: false, age: 0, r, dead: false, calm: false, still: 0, frozen: false, since: 0 };
    this.readPose(a, a.cur); a.prev.set(a.cur); for (const i of pieces) { this.state[s.base + i] = DYN; this.actorOf[s.base + i] = a; }
    this.actors.push(a); this.budget--; return a;
  }
  private readPose(a: Actor, o: Float32Array) { const h = this.ph.heap, p = a.bp; o[0] = h[p]; o[1] = h[p + 1]; o[2] = h[p + 2]; o[3] = h[p + 4]; o[4] = h[p + 5]; o[5] = h[p + 6]; o[6] = h[p + 7]; }
  private kill(a: Actor) { if (a.dead) return; a.dead = true; if (a.body) this.ph.remove(a.body); a.body = null; }

  /** Weaken bonds around a point; brittle joints open further out than nailed timber. */
  private shock(s: Structure, lx: number, ly: number, lz: number, r: number, amt: number) {
    const H = this.healthOf(s), g = s.bp.graph; let any = false;
    this.query(s, lx - r, ly - r, lz - r, lx + r, ly + r, lz + r, i => {
      const p = s.bp.pieces[i]; const d = Math.hypot(p.c[0] - lx, p.c[1] - ly, p.c[2] - lz); const m = MATS[p.mat];
      if (p.mat === Mat.Glass && d < r * 1.4 && amt > 0.25) { this.knock(s, i, [rnd(-1, 1), 0.3, rnd(-1, 1)], [0, 0, 0], true, 10); return; }
      if (d > r) return; const k = amt * (1 - d / r) * (0.35 + m.brittle) * 260 / (180 + p.toughness);
      for (let e = g.adjStart[i]; e < g.adjStart[i + 1]; e++) { const b = g.adjBond[e]; if (H[b] > 0) { H[b] -= k * rnd(0.2, 1.3); any = true; } }
    });
    if (any) this.touch(s);
  }

  /** Attached pieces whose local AABB overlaps the box. */
  private query(s: Structure, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, fn: (i: number) => void) {
    const G = s.bp.grid; const f = (v: number, o: number, n: number) => { const k = Math.floor(v - o); return k < 0 ? 0 : k >= n ? n - 1 : k; };
    if (x1 < G.ox || y1 < G.oy || z1 < G.oz || x0 > G.ox + G.nx || y0 > G.oy + G.ny || z0 > G.oz + G.nz) return;
    const a0 = f(x0, G.ox, G.nx), a1 = f(x1, G.ox, G.nx), b0 = f(y0, G.oy, G.ny), b1 = f(y1, G.oy, G.ny), c0 = f(z0, G.oz, G.nz), c1 = f(z1, G.oz, G.nz);
    const st = this.stamp, n = ++this.stampN, P = s.bp.pieces; const found: number[] = [];
    for (let c = c0; c <= c1; c++) for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) { const k = a + G.nx * (b + G.ny * c); for (let e = G.start[k]; e < G.start[k + 1]; e++) { const i = G.items[e]; if (st[i] === n) continue; st[i] = n; if (this.state[s.base + i] !== ATT) continue; const p = P[i]; if (p.min[0] > x1 || p.max[0] < x0 || p.min[1] > y1 || p.max[1] < y0 || p.min[2] > z1 || p.max[2] < z0) continue; found.push(i); } }
    for (const i of found) if (this.state[s.base + i] === ATT) fn(i);
  }

  /** The car (or anything heavy) sweeps through the attached pieces. Returns the impulses it pays. */
  ram(b: RamBox, dt: number, hits: RamHit[]): number {
    const sp = Math.hypot(b.v[0], b.v[1], b.v[2]); if (sp < 0.25 && b.push < 0.1) return 0;
    const lead = dt * 1.6; const reach = Math.hypot(...b.half) + sp * lead + 0.1; let total = 0;
    const dot = (a: V3, c: V3) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    const vl: V3 = [dot(b.v, b.ax), dot(b.v, b.ay), dot(b.v, b.az)];
    const hh: V3 = [0, 1, 2].map(k => b.half[k] + Math.abs(vl[k]) * lead / 2 + 0.02) as V3; const cp: V3 = [0, 1, 2].map(k => b.p[k] + b.v[k] * lead / 2) as V3;
    this.near(cp[0], cp[2], reach, s => {
      const L = (v: V3): V3 => [s.c * v[0] - s.s * v[2], v[1], s.s * v[0] + s.c * v[2]];
      const c: V3 = [s.lx(cp[0], cp[2]), cp[1], s.lz(cp[0], cp[2])]; const A = [L(b.ax), L(b.ay), L(b.az)];
      const e = [0, 1, 2].map(k => Math.abs(A[0][k]) * hh[0] + Math.abs(A[1][k]) * hh[1] + Math.abs(A[2][k]) * hh[2]);
      const cand: { i: number; d: number }[] = []; const vL = L(b.v); const P = s.bp.pieces;
      this.query(s, c[0] - e[0], c[1] - e[1], c[2] - e[2], c[0] + e[0], c[1] + e[1], c[2] + e[2], i => {
        const p = P[i]; const q: V3 = [(p.min[0] + p.max[0]) / 2 - c[0], (p.min[1] + p.max[1]) / 2 - c[1], (p.min[2] + p.max[2]) / 2 - c[2]]; const h: V3 = [(p.max[0] - p.min[0]) / 2, (p.max[1] - p.min[1]) / 2, (p.max[2] - p.min[2]) / 2];
        for (let k = 0; k < 3; k++) { const a = A[k]; if (Math.abs(dot(q, a)) > hh[k] + h[0] * Math.abs(a[0]) + h[1] * Math.abs(a[1]) + h[2] * Math.abs(a[2])) return; }
        cand.push({ i, d: sp > 0.1 ? (p.c[0] * vL[0] + p.c[1] * vL[1] + p.c[2] * vL[2]) / sp : 0 });
      });
      if (!cand.length) return; cand.sort((x, y) => x.d - y.d);
      let sx = 0, sy = 0, sz = 0, nk = 0; let left = sp; const cd = (c[0] * vL[0] + c[1] * vL[1] + c[2] * vL[2]) / (sp || 1);
      for (const { i, d } of cand) {
        if (this.state[s.base + i] !== ATT) continue; const p = P[i], m = MATS[p.mat];
        const x = s.wx(p.c[0], p.c[2]), y = p.c[1], z = s.wz(p.c[0], p.c[2]); const rx = x - b.com[0], ry = y - b.com[1], rz = z - b.com[2];
        const vp: V3 = [b.v[0] + b.w[1] * rz - b.w[2] * ry, b.v[1] + b.w[2] * rx - b.w[0] * rz, b.v[2] + b.w[0] * ry - b.w[1] * rx]; const sv = Math.hypot(vp[0], vp[1], vp[2]);
        if (d < cd - b.half[2] * 1.05 && sv < 4) continue; // already behind us
        const eff = Math.max(Math.min(sv, left + 1), b.push * 3.4); const need = m.breakSpeed * (0.7 + 0.3 * Math.min(1.6, p.strong));
        if (eff < need || 0.5 * b.mass * eff * eff < p.toughness * 0.6) { if (eff > 0.6) { const H = this.healthOf(s), g = s.bp.graph, k = (eff / need) ** 2 * dt * 5 * (b.push > 0.5 ? 2 : 1); for (let q = g.adjStart[i]; q < g.adjStart[i + 1]; q++) H[g.adjBond[q]] -= k; this.touch(s); let held = false; for (let q = g.adjStart[i]; q < g.adjStart[i + 1]; q++) if (H[g.adjBond[q]] > 0) { held = true; break; } if (held) continue; /* only its footing is left: it topples */ } else continue; }
        const u = 1 / (sv || 1); const J = Math.min(b.mass * 0.25 * sv, Math.min(p.mass, 25 + p.mass * 0.4) * 0.8 * sv + p.toughness * 1.5 / Math.max(3, sv)); left -= J / b.mass; total += J;
        hits.push({ j: [-vp[0] * u * J, -vp[1] * u * J * 0.3, -vp[2] * u * J], at: [x, Math.min(y, b.com[1] + 0.35), z] });
        const f = rnd(0.45, 0.95), side = sv * 0.14; const ox = x - b.p[0], oz = z - b.p[2], ol = Math.hypot(ox, oz) || 1;
        this.knock(s, i, [vp[0] * f + ox / ol * side * rnd(0, 1), Math.max(0, vp[1] * 0.4) + sv * rnd(0, 0.16) + (y > b.p[1] + 0.4 ? sv * 0.08 : 0), vp[2] * f + oz / ol * side * rnd(0, 1)], [rnd(-1, 1) * sv * 0.5, rnd(-1, 1) * sv * 0.4, rnd(-1, 1) * sv * 0.5], true, p.toughness + 0.5 * p.mass * sv * sv);
        sx += p.c[0]; sy += p.c[1]; sz += p.c[2]; nk++;
      }
      if (nk && sp > 2.5) this.shock(s, sx / nk, sy / nk, sz / nk, Math.min(2.2, 0.75 + sp * 0.06), Math.min(1.1, sp * 0.055));
    });
    return total;
  }

  /** At rest means pinned by us or put to sleep by Jolt; neither notices when its support disappears. */
  private resting(a: Actor) { return !a.dead && a.body && (a.frozen || a.asleep) && a.st.loaded; }
  private wakeUp(a: Actor) { if (!this.resting(a)) return; a.still = 0; a.asleep = false; if (a.frozen) { a.frozen = false; this.ph.thaw(a.body); } else this.ph.wake(a.body); }
  /** Height of its lowest point above the ground or slab. */
  private clearance(a: Actor) { return this.ph.heap[a.bp + 9] - this.ground(a.cur[0], a.cur[2]); }
  /** Unpin resting rubble around a point. */
  thaw(x: number, y: number, z: number, r: number) { for (const a of this.actors) if ((a.frozen || a.asleep) && !a.dead && Math.abs(a.cur[0] - x) < r + a.r && Math.abs(a.cur[2] - z) < r + a.r && Math.abs(a.cur[1] - y) < r + a.r + 1) this.wakeUp(a); }

  private jam = 0;
  /**
   * Rubble under the car gets ground down, so 1.3 tonnes do not end up beached on a few bricks. toLocal maps world to car space.
   * `drive` is the signed throttle: leaning on it while stuck works the jam loose, first under the car, then ahead of it.
   * Returns how jammed the car is, 0..1. heavy = a tank: longer, and little of what it rolls over stays whole.
   */
  crush(x: number, z: number, toLocal: (p: V3) => V3, hw: number, hl: number, speed: number, drive = 0, heavy = false): number {
    const on = Math.abs(drive) > 0.4; this.jam = on && speed < 3 ? Math.min(1, this.jam + 1 / 40) : Math.max(0, this.jam - 1 / 15); const jam = this.jam;
    if (speed > 0.3 || on) this.thaw(x, 0.6, z, (heavy ? hl + 0.4 : 2.6) + speed * 0.05); if (!heavy && this.step % 3 || (speed < 0.4 && !on)) return jam; let n = 0; const reach = heavy ? hl + 0.8 : 3.4, most = heavy ? 16 : 5; const low = heavy ? 0.8 : 0.5, top = low + jam * 0.9, ahead = jam * 0.8 + (heavy ? 0.25 + speed * 0.05 : 0), dir = Math.sign(drive) || 1; const h = this.ph.heap; const o = toLocal([x + 1, 0, z]), o0 = toLocal([x, 0, z]), ax = Math.min(1, Math.abs(o[0] - o0[0])), az = Math.min(1, Math.abs(o[2] - o0[2]));
    for (const a of this.actors) {
      if (a.dead || !a.body || n > most + jam * 10) continue; if (Math.abs(a.cur[0] - x) > reach + a.r || Math.abs(a.cur[2] - z) > reach + a.r) continue; // The bounding box decides, not the centre: a long slab can pin the car while its middle is well outside.
      const B = a.bp, cx = (h[B + 8] + h[B + 12]) / 2, cy = (h[B + 9] + h[B + 13]) / 2, cz = (h[B + 10] + h[B + 14]) / 2, ex = (h[B + 12] - h[B + 8]) * 0.42, ey = (h[B + 13] - h[B + 9]) * 0.42, ez = (h[B + 14] - h[B + 10]) * 0.42; const l = toLocal([cx, cy, cz]);
      const wx = ax * ex + az * ez, wz = az * ex + ax * ez; if (Math.abs(l[0]) - wx > hw + jam * 0.2 || l[2] * dir - wz > hl + ahead || l[2] * dir + wz < -hl || l[1] - ey > (heavy ? 1.9 : top)) { if (a.layer === Layer.Ghost) { a.layer = Layer.Small; this.ph.setLayer(a.body, Layer.Small); } continue; }
      const m = MATS[a.mat]; if (a.n > 1) { if (heavy) this.split(a, [0, 16, 0], 16, [0, 0, 0]); else if (Math.random() < 0.3 + jam * 0.4) this.split(a, [0, 6 + jam * 10, 0], 6 + jam * 10, [0, 0, 0]); n++; continue; }
      if (m.brittle >= (heavy ? 0.4 : 0.75) && a.mass > 2 && l[1] < low && Math.random() < 0.5) { n++; this.fx.chips(m.chip, a.cur[0], a.cur[1], a.cur[2], 0, 0.6, 0, 8, 1.8); this.fx.dust(a.cur[0], a.cur[1], a.cur[2], 0, 0.3, 0, 0.5, m.dust * 0.5, m.dustColor[0], m.dustColor[1], m.dustColor[2]); this.ev.onBreak(a.mat, a.cur[0], a.cur[1], a.cur[2], 60, true, 0, a.st, a.pieces[0]); this.hide(a.st, a.pieces[0]); this.kill(a); }
      else if (jam > 0.5 && a.layer !== Layer.Ghost) { n++; a.layer = Layer.Ghost; this.ph.setLayer(a.body, Layer.Ghost); }
      else if (a.layer === Layer.Big && l[1] < low) { n++; a.layer = Layer.Small; this.ph.setLayer(a.body, Layer.Small); }
    }
    return jam;
  }

  /** Falling or thrown mass hits standing structure. */
  private smash(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, energy: number, v: V3, self: Structure | null) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; let left = energy, n = 0; void self;
    this.near(cx, cz, Math.hypot(x1 - x0, z1 - z0) / 2, s => {
      if (left <= 0 || n > 14) return; const hx = (x1 - x0) / 2, hz = (z1 - z0) / 2; const ex = Math.abs(s.c) * hx + Math.abs(s.s) * hz, ez = Math.abs(s.s) * hx + Math.abs(s.c) * hz; const lx = s.lx(cx, cz), lz = s.lz(cx, cz);
      this.query(s, lx - ex, y0, lz - ez, lx + ex, y1, lz + ez, i => {
        if (left <= 0 || n > 14) return; const p = s.bp.pieces[i]; const need = p.toughness * 1.6 * p.strong;
        if (left > need) { left -= need; n++; this.knock(s, i, [v[0] * 0.4, v[1] * 0.4, v[2] * 0.4], [rnd(-2, 2), rnd(-1, 1), rnd(-2, 2)], false, need); }
        else { const H = this.healthOf(s), g = s.bp.graph, k = left / need; for (let q = g.adjStart[i]; q < g.adjStart[i + 1]; q++) H[g.adjBond[q]] -= k * 0.6; left = 0; this.touch(s); }
      });
    });
  }

  explode(x: number, y: number, z: number, R: number, power: number) {
    let n = 0;
    this.near(x, z, R, s => {
      const lx = s.lx(x, z), lz = s.lz(x, z); const hit: { i: number; d: number }[] = [];
      this.query(s, lx - R, y - R, lz - R, lx + R, y + R, lz + R, i => { const c = s.bp.pieces[i].c; const d = Math.hypot(c[0] - lx, c[1] - y, c[2] - lz); if (d < R) hit.push({ i, d }); });
      hit.sort((a, b) => a.d - b.d);
      for (const { i, d } of hit) {
        const p = s.bp.pieces[i]; const k = 1 - d / R; const P = power * k * k * 1000;
        if (n < 420 && P > p.toughness * rnd(0.6, 2) && this.state[s.base + i] === ATT) { n++; const wx = s.wx(p.c[0], p.c[2]) - x, wy = p.c[1] - y + 0.6, wz = s.wz(p.c[0], p.c[2]) - z, l = Math.hypot(wx, wy, wz) || 1, v = Math.min(22, 4 + 26 * k * Math.min(1, 30 / (p.mass + 8))) * rnd(0.6, 1.1); this.knock(s, i, [wx / l * v, wy / l * v, wz / l * v], [rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)], true, p.toughness, this.light && p.mass < 6 + 14 * k && Math.random() < 0.35 + k * 0.6); }
      }
      this.shock(s, lx, y, lz, R * 1.15, 1);
    });
    this.thaw(x, y, z, R); for (const a of this.actors) { if (a.dead || !a.body) continue; const wx = a.cur[0] - x, wy = a.cur[1] - y + 0.5, wz = a.cur[2] - z, d = Math.hypot(wx, wy, wz); if (d > R || d < 1e-3) continue; const v = 14 * (1 - d / R) * Math.min(1, 60 / (a.mass + 20)); this.ph.wake(a.body); this.ph.addVel(a.body, [wx / d * v, wy / d * v, wz / d * v]); }
  }

  /* ------------------------------ structural integrity ------------------------------ */
  private components(s: Structure, list: number[], maxN: number): number[][] {
    const g = s.bp.graph, H = s.health; const id = new Map<number, number>(); for (const i of list) id.set(i, -1); const out: number[][] = [];
    for (const i of list) {
      if (id.get(i) !== -1) continue; const comp: number[] = [i]; const k = out.length; id.set(i, k);
      for (let h = 0; h < comp.length; h++) { const a = comp[h]; for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) { const b = g.adjBond[e], j = g.adjPiece[e]; if (!g.bondFixed[b] || (H && H[b] <= 0) || id.get(j) !== -1) continue; id.set(j, k); comp.push(j); } }
      if (comp.length <= maxN) { out.push(comp); continue; }
      // Real buildings fold into sections: grow several seeds and cut between them.
      const want = Math.ceil(comp.length / (maxN * 0.6)); const own = new Map<number, number>(); const fr: number[][] = []; const parts: number[][] = [];
      for (let q = 0; q < want; q++) { const sd = comp[Math.floor(Math.random() * comp.length)]; if (own.has(sd)) continue; own.set(sd, parts.length); fr.push([sd]); parts.push([sd]); }
      for (let live = true; live;) { live = false; for (let q = 0; q < parts.length; q++) { const nx: number[] = []; for (const a of fr[q]) for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) { const b = g.adjBond[e], j = g.adjPiece[e]; if (!g.bondFixed[b] || (H && H[b] <= 0) || id.get(j) !== k || own.has(j)) continue; own.set(j, q); nx.push(j); parts[q].push(j); } fr[q] = nx; if (nx.length) live = true; } }
      const HH = this.healthOf(s); for (const a of comp) for (let e = g.adjStart[a]; e < g.adjStart[a + 1]; e++) { const j = g.adjPiece[e]; if (id.get(j) === k && own.get(j) !== own.get(a)) HH[g.adjBond[e]] = 0; }
      for (const p of parts) out.push(p);
    }
    return out;
  }

  private settle(s: Structure) {
    const g = s.bp.graph, out = s.out ??= makeSolveOut(g.n, g.bondA.length), H = this.healthOf(s); this.stats.solves++;
    solve(g, this.state, s.base, H, out); s.dirty = false;
    const fall: number[] = []; for (let i = 0; i < g.n; i++) if (this.state[s.base + i] === ATT && out.dist[i] === Infinity) fall.push(i);
    if (s.broken !== s.settledAt) { s.settledAt = s.broken; for (const a of this.actors) if (a.st === s && this.resting(a) && this.clearance(a) > 0.08) this.wakeUp(a); }
    if (fall.length) {
      const q = [0, Math.sin(s.yaw / 2), 0, Math.cos(s.yaw / 2)]; let mass = 0, mx = 0, my = 0, mz = 0;
      for (const i of fall) { const p = s.bp.pieces[i]; mass += p.mass; mx += p.c[0] * p.mass; my += p.c[1] * p.mass; mz += p.c[2] * p.mass; this.detach(s, i); this.ev.onBreak(p.mat, s.wx(p.c[0], p.c[2]), p.c[1], s.wz(p.c[0], p.c[2]), 0, false, s.bp.value * p.mass / s.totalMass, s, i); }
      for (const comp of this.components(s, fall, 56)) {
        if (comp.length === 1 && s.bp.pieces[comp[0]].mat === Mat.Glass) { const p = s.bp.pieces[comp[0]]; this.fx.chips('glass', s.wx(p.c[0], p.c[2]), p.c[1], s.wz(p.c[0], p.c[2]), 0, 0, 0, 18, 1.2); this.hide(s, comp[0]); continue; }
        const c = s.bp.pieces[comp[0]].c; this.spawn(s, comp, [s.wx(c[0], c[2]), c[1], s.wz(c[0], c[2])], q, [rnd(-0.15, 0.15), 0, rnd(-0.15, 0.15)], [rnd(-0.2, 0.2), rnd(-0.1, 0.1), rnd(-0.2, 0.2)]);
      }
      if (mass > 150) { const X = s.wx(mx / mass, mz / mass), Z = s.wz(mx / mass, mz / mass); this.ev.onCollapse(X, my / mass, Z, mass); }
      s.dirty = true;
    }
    let creak = 0, cx = 0, cy = 0, cz = 0, more = false;
    for (let b = 0; b < H.length; b++) {
      const r = out.ratio[b]; if (r <= 0.75 || H[b] <= 0) continue; creak += r; cx = g.bx[b]; cy = g.by[b]; cz = g.bz[b];
      if (r > 1) { H[b] -= Math.min(0.45, (r - 1) * 0.2 + 0.05) * rnd(0.3, 1.4); more = true; }
    }
    if (creak > 0.5) { const X = s.wx(cx, cz), Z = s.wz(cx, cz); this.ev.onCreak(X, cy, Z, Math.min(1, creak * 0.06)); if (Math.random() < 0.5) this.fx.dust(X, cy, Z, 0, -0.4, 0, 0.25, 0.35, 0.85, 0.82, 0.76); }
    if (more) s.dirty = true;
    if (!s.handle.batched) this.sr.openness(s.handle, Math.min(1, s.destroyed * 1.7));
    s.nextSolve = this.step + (s.bp.pieces.length > 400 ? 4 : 2);
  }

  /* ------------------------------ dynamic bodies ------------------------------ */
  private split(a: Actor, d: V3, dv: number, pre: V3) {
    const s = a.st, g = s.bp.graph, H = this.healthOf(s); const q = a.cur; const x = -q[3], y = -q[4], z = -q[5], w = q[6];
    // impact side in the body frame
    const k = 1 / dv; const v: V3 = [-d[0] * k, -d[1] * k, -d[2] * k]; const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
    const n: V3 = [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
    let lo = 1e9, hi = -1e9; const T = new Map<number, number>(); a.pieces.forEach((i, e) => { const t = a.rel[e * 3] * n[0] + a.rel[e * 3 + 1] * n[1] + a.rel[e * 3 + 2] * n[2]; T.set(i, t); if (t < lo) lo = t; if (t > hi) hi = t; }); const span = Math.max(0.2, hi - lo);
    let broke = false;
    for (const i of a.pieces) for (let e = g.adjStart[i]; e < g.adjStart[i + 1]; e++) {
      const j = g.adjPiece[e]; if (j < i || !T.has(j)) continue; const b = g.adjBond[e]; if (H[b] <= 0) continue;
      const A = s.bp.pieces[i], B = s.bp.pieces[j]; const br = Math.max(MATS[A.mat].brittle, MATS[B.mat].brittle); const t = ((T.get(i)! + T.get(j)!) / 2 - lo) / span;
      const vb = (2.6 + 9 * (1 - br)) * Math.min(3, A.strong * B.strong) * (0.4 + 0.6 * H[b]); const l = dv * (0.35 + 0.65 * t) * rnd(0.55, 1.5);
      if (l > vb) { H[b] = 0; broke = true; } else H[b] = Math.max(0.02, H[b] - 0.3 * l / vb);
    }
    if (!broke) return; const comps = this.components(s, a.pieces, 1e9); if (comps.length < 2 || comps.length > Math.max(30, this.budget)) { if (comps.length < 2) return; }
    const h = this.ph.heap, W: V3 = [h[a.mp + 4], h[a.mp + 5], h[a.mp + 6]]; const post: V3 = [h[a.mp], h[a.mp + 1], h[a.mp + 2]]; const Q = [q[3], q[4], q[5], q[6]]; const idx = new Map<number, number>(); a.pieces.forEach((i, e) => idx.set(i, e)); const C: V3 = [q[0], q[1], q[2]];
    this.kill(a);
    for (const c of comps) {
      const e = idx.get(c[0])!; const r = this.rot(Q, a.rel[e * 3], a.rel[e * 3 + 1], a.rel[e * 3 + 2]); let t = 0; for (const i of c) t += (T.get(i)! - lo) / span; t /= c.length;
      if (c.length === 1 && s.bp.pieces[c[0]].mat === Mat.Glass) { this.fx.chips('glass', C[0] + r[0], C[1] + r[1], C[2] + r[2], post[0], post[1], post[2], 16, 1.4); this.hide(s, c[0]); continue; }
      const f = 0.55 * (1 - t); // the far side keeps falling: that is what makes it crumple
      const V: V3 = [post[0] * (1 - f) + pre[0] * f + W[1] * r[2] - W[2] * r[1] + rnd(-0.5, 0.5), post[1] * (1 - f) + pre[1] * f + W[2] * r[0] - W[0] * r[2] + rnd(0, 0.5), post[2] * (1 - f) + pre[2] * f + W[0] * r[1] - W[1] * r[0] + rnd(-0.5, 0.5)];
      this.spawn(s, c, [C[0] + r[0], C[1] + r[1], C[2] + r[2]], Q, V, [W[0] + rnd(-1, 1), W[1] + rnd(-1, 1), W[2] + rnd(-1, 1)]);
    }
  }
  private rot(q: number[], a: number, b: number, c: number): V3 { const [x, y, z, w] = q; const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; }

  /** Before the physics step. */
  private probe = 0;
  /** Pinned rubble above the ground is released in turn: whatever lost its support falls, the rest pins itself again within half a second. */
  private recheck() {
    const A = this.actors; let n = Math.min(A.length, 120), woke = 0;
    while (n-- > 0 && woke < 2) { this.probe = (this.probe + 1) % A.length; const a = A[this.probe]; if (this.resting(a) && this.clearance(a) > 0.08) { this.wakeUp(a); woke++; } }
  }

  preStep() {
    if (this.step % 2 === 0) this.recheck();
    this.step++; this.budget = 220;
    for (const s of this.dirtyList) { if (!s.dirty) { this.dirtyList.delete(s); continue; } if (s.nextSolve <= this.step) this.settle(s); }
  }
  /** After the physics step: read poses, find impacts, split and shatter. */
  postStep() {
    const h = this.ph.heap; /* far rubble settles sooner when much is moving */ const busy = this.stats.awake > (this.light ? 180 : 450), near = this.light ? 64 : 625; const hit: { a: Actor; d: V3; dv: number; pre: V3 }[] = []; let awake = 0; this.dustT += FIXED_DT; const puff = this.dustT > 0.08; if (puff) this.dustT = 0;
    for (const a of this.actors) {
      if (a.dead || !a.body) continue; const act = this.ph.isActive(a.body, a.mp);
      if (!act) { if (!a.asleep) { a.asleep = true; a.prev.set(a.cur); this.readPose(a, a.cur); a.prev.set(a.cur); a.settled = false; a.v[0] = a.v[1] = a.v[2] = 0; } continue; }
      a.asleep = false; a.settled = false; awake++; a.age += FIXED_DT; const t = a.prev; a.prev = a.cur; a.cur = t; this.readPose(a, a.cur);
      const vx = h[a.mp], vy = h[a.mp + 1], vz = h[a.mp + 2]; const dx = vx - a.v[0], dy = vy - a.v[1] + GRAVITY * FIXED_DT, dz = vz - a.v[2]; const dv = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dv > 1.6 && a.age > 0.04) hit.push({ a, d: [dx, dy, dz], dv, pre: [a.v[0], a.v[1], a.v[2]] });
      a.v[0] = vx; a.v[1] = vy; a.v[2] = vz;
      const v2 = vx * vx + vy * vy + vz * vz; const far = busy && (a.cur[0] - this.eye[0]) ** 2 + (a.cur[2] - this.eye[2]) ** 2 > near;
      if (a.calm) { if (v2 > 4) { a.calm = false; a.since = a.age; this.ph.uncalm(a.body, a.mat === Mat.Foliage); } } else if (a.age - a.since > (far ? 0.8 : 1.6) && v2 < 1.2) { a.calm = true; this.ph.calm(a.body); }
      // One restless plank keeps a whole pile awake, so pieces at rest are pinned until something disturbs them.
      if (vx * vx + vy * vy + vz * vz < 0.006 && h[a.mp + 4] ** 2 + h[a.mp + 5] ** 2 + h[a.mp + 6] ** 2 < 0.03) { if (++a.still > (far ? 10 : 28)) { a.frozen = true; a.still = 0; this.ph.freeze(a.body); } } else a.still = 0;
      if (a.cur[1] < -3) { for (const i of a.pieces) this.hide(a.st, i); this.kill(a); continue; }
      if (puff && a.n > 8 && vy < -2 && Math.random() < 0.3) { const m = MATS[a.mat]; this.fx.dust(a.cur[0], a.cur[1] + a.r * 0.4, a.cur[2], vx * 0.2, vy * 0.2, vz * 0.2, 0.5 + a.r * 0.3, 0.4, m.dustColor[0], m.dustColor[1], m.dustColor[2]); }
    }
    if (hit.length > 1) hit.sort((x, y) => y.dv * y.a.mass - x.dv * x.a.mass);
    let n = 0;
    for (const { a, d, dv, pre } of hit) {
      if (a.dead) continue; if (n++ > 70) break; const m = MATS[a.mat], [x, y, z] = [a.cur[0], a.cur[1], a.cur[2]]; const P = a.bp; const bx0 = h[P + 8], by0 = h[P + 9], bz0 = h[P + 10], bx1 = h[P + 12], by1 = h[P + 13], bz1 = h[P + 14];
      this.ev.onImpact(a.mat, x, y, z, dv, a.mass);
      if (dv > 2.5) {
        if (m.dust > 0.2 && (a.mass > 8 || Math.random() < 0.3)) this.fx.dust(x, by0 + 0.1, z, d[0] * 0.1, 0.4, d[2] * 0.1, Math.min(2.2, 0.4 + a.r * 0.5), Math.min(1, m.dust * (0.25 + a.mass * 0.004) * dv * 0.2), m.dustColor[0], m.dustColor[1], m.dustColor[2]);
        if (Math.random() < 0.5) this.fx.chips(m.chip, x, by0 + 0.05, z, d[0] * 0.2, 1, d[2] * 0.2, Math.min(8, 1 + Math.ceil(a.mass * 0.06)), 1 + dv * 0.15);
      }
      const E = 0.5 * a.mass * dv * dv; if (E > 500) this.thaw(x, y, z, a.r + 0.3); if (E > 160) this.smash(bx0 - 0.08, by0 - 0.12, bz0 - 0.08, bx1 + 0.08, by1 + 0.08, bz1 + 0.08, E * 0.45, pre, a.st);
      if (a.n > 1) { if (this.budget > 0) this.split(a, d, dv, pre); }
      else if (m.shatter > 0 && dv > m.shatter) { this.fx.chips(m.chip, x, y, z, d[0] * 0.2, 1, d[2] * 0.2, 8, 1.8); if (m.dust > 0.5) this.fx.dust(x, y, z, 0, 0.3, 0, 0.5, 0.5, m.dustColor[0], m.dustColor[1], m.dustColor[2]); this.hide(a.st, a.pieces[0]); this.kill(a); }
    }
    if (this.step % 20 === 0) this.gc();
    this.stats.awake = awake; this.stats.actors = this.actors.length;
  }
  private gc() {
    this.actors = this.actors.filter(a => !a.dead); let over = this.actors.length - this.maxActors; if (over <= 0) return;
    // Small rubble lying on the ground furthest away becomes scenery: still visible, no longer simulated.
    const d2 = (a: Actor) => (a.cur[0] - this.eye[0]) ** 2 + (a.cur[2] - this.eye[2]) ** 2; const L = this.actors.filter(a => (a.asleep || a.frozen) && a.settled && a.n <= 2 && a.mass <= 30 && this.clearance(a) < 0.3).sort((a, b) => d2(b) - d2(a)); for (const a of L) { if (over-- <= 0) break; this.kill(a); }
    this.actors = this.actors.filter(a => !a.dead);
  }

  /** Write interpolated piece transforms for rendering. */
  frame(alpha: number) {
    const sr = this.sr; let k = 0;
    for (const a of this.actors) {
      if (a.dead || a.settled) continue; const p = a.prev, c = a.cur; const t = a.asleep ? 1 : alpha;
      let x = p[3] + (c[3] - p[3]) * t, y = p[4] + (c[4] - p[4]) * t, z = p[5] + (c[5] - p[5]) * t, w = p[6] + (c[6] - p[6]) * t;
      if (p[3] * c[3] + p[4] * c[4] + p[5] * c[5] + p[6] * c[6] < 0) { x = c[3]; y = c[4]; z = c[5]; w = c[6]; }
      const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w); x *= l; y *= l; z *= l; w *= l;
      const X = p[0] + (c[0] - p[0]) * t, Y = p[1] + (c[1] - p[1]) * t, Z = p[2] + (c[2] - p[2]) * t; const R = a.rel, B = a.st.base; const dusty = 1 + Math.min(0.85, a.age * 0.35);
      for (let i = 0; i < a.n; i++) { const u = R[i * 3], v = R[i * 3 + 1], s = R[i * 3 + 2]; const tx = 2 * (y * s - z * v), ty = 2 * (z * u - x * s), tz = 2 * (x * v - y * u); sr.set(B + a.pieces[i], X + u + w * tx + y * tz - z * ty, Y + v + w * ty + z * tx - x * tz, Z + s + w * tz + x * ty - y * tx, dusty, x, y, z, w); }
      if (a.asleep) a.settled = true; if ((this.step + k++) % 12 === 0 || a.asleep) sr.reach(a.st.handle, X, Y, Z);
    }
  }
  /** Rubble height under a point, coarse: used for walking people and particles. */
  isStanding(s: Structure, i: number) { return this.state[s.base + i] === ATT; }
}
