/**
 * Everything poured or laid on the ground: house foundations, porch steps, pump islands, kerbs and the road surface itself.
 * A slab is one box (body and instance) until something breaks it. Then it is swapped for convex shards that are cut on the spot,
 * small near the blast and large further out: the ones inside the blast fly off as rubble, the rest stays put at the same height.
 * The flat ground collider is never touched, so the car can always drive. All shards share one mesh and one transform texture.
 */
import * as THREE from 'three';
import { type V2, type V3, clamp, clipHalf, hull2, polyArea, polyCentroid } from '../core/math.ts';
import { Layer, type Physics } from '../core/physics.ts';
import { Ground } from '../world/ground.ts';
import { BOUNDS } from '../world/layout.ts';
import { roadDist } from '../world/texgen/groundGlsl.ts';
import { MAP_X, MAP_Z } from '../world/texgen/marks.ts';

const SLOTS = 4096, NV = 9, VPS = NV * 6, TIS = (NV * 6 - 4) * 3, ROW = 512, MAX_DYN = 100, CELL = 0.25, GX = BOUNDS.x + 4, GZ = BOUNDS.z + 4, NX = Math.ceil(GX * 2), NZ = Math.ceil(GZ * 2);
/** What a face shows: smooth concrete, broken concrete, asphalt, soil. */
const enum K { Cast, Broken, Asphalt, Soil }
interface SlabRec { x: number; z: number; w: number; d: number; h: number; c: number; s: number; yaw: number; body: any; shards: Shard[] | null; gone: Uint8Array | null; nx: number; nz: number }
/** lp = outline in slab space (static shards only). */
interface Shard { slot: number; slab: SlabRec | null; lp: V2[]; poly: V2[]; x: number; y: number; z: number; y0: number; y1: number; r: number; size: number; body: any; bp: number; mp: number; dyn: boolean; age: number; still: number; calm: boolean; asleep: boolean; drawn: boolean; vy: number; cur: Float32Array; prev: Float32Array }
const rnd = (a: number, b: number) => a + (b - a) * Math.random();
const inside = (p: V2[], x: number, y: number) => { for (let i = 0, n = p.length; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; } return true; };

export class Slabs {
  readonly group = new THREE.Group(); readonly materials: THREE.Material[] = [];
  onChips: (x: number, y: number, z: number, n: number) => void = () => { };
  /** Something that others may be resting on has gone. */
  onRemoved: (x: number, y: number, z: number, r: number) => void = () => { };
  /** Hole in the ground; paints itself through the live Ground. */
  onCrater: (x: number, z: number, r: number) => void = (x, z, r) => { Ground.live?.stain(x, z, r, 'crater'); };
  onSoot: (x: number, z: number, r: number) => void = (x, z, r) => { Ground.live?.stain(x, z, r, 'scorch'); };
  /** Does a standing wall bear on the slab here? Such shards stay until the wall has gone. Set by Town. */
  holds: (x: number, y: number, z: number, r: number) => boolean = () => false;
  readonly stats = { cut: 0, shards: 0, loose: 0, ms: 0 };
  private list: SlabRec[] = []; private start = new Int32Array(0); private items = new Int16Array(0); private inst: THREE.InstancedMesh | null = null;
  private mat: THREE.MeshStandardMaterial; private geo = new THREE.BufferGeometry(); private pos = new Float32Array(SLOTS * VPS * 3); private nrm = new Int8Array(SLOTS * VPS * 4); private rest = new Float32Array(SLOTS * VPS * 4);
  private xf = new Float32Array(SLOTS * 8); private tex: THREE.DataTexture; private lo = new Int32Array(SLOTS / ROW).fill(1e9); private hi = new Int32Array(SLOTS / ROW).fill(-1);
  private free: number[] = []; private top = 0; private dyn: Shard[] = []; private scenery: Shard[] = []; private pend: { s: Shard; v: V3; t: number }[] = []; private broken = new Set<string>(); private n = 0; private lastHit = -99; private lastE = 0; private probe = 0; private fx = 0; private fz = 0;

  constructor(private ph: Physics) {
    this.tex = new THREE.DataTexture(this.xf, ROW * 2, SLOTS / ROW, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
    const ix = new Uint32Array(SLOTS * TIS), sl = new Float32Array(SLOTS * VPS), T: number[] = []; const A = NV, B = NV * 3, C = NV * 5;
    for (let i = 1; i < NV - 1; i++) T.push(0, i + 1, i, C, C + i, C + i + 1); for (let i = 0; i < NV; i++) { const a = A + i * 2, b = B + i * 2, j = (i + 1) % NV; T.push(i, j, a, j, a + 1, a, a, a + 1, b, a + 1, b + 1, b); }
    for (let s = 0; s < SLOTS; s++) { for (let k = 0; k < TIS; k++) ix[s * TIS + k] = T[k] + s * VPS; sl.fill(s, s * VPS, (s + 1) * VPS); }
    const at = (k: string, a: THREE.TypedArray, n: number, norm = false) => { const b = new THREE.BufferAttribute(a, n, norm); this.geo.setAttribute(k, b); }; at('position', this.pos, 3); at('normal', this.nrm, 4, true); at('aRest', this.rest, 4); at('aSlot', sl, 1); this.geo.setIndex(new THREE.BufferAttribute(ix, 1)); this.geo.setDrawRange(0, 3); this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
    this.mat = this.concrete(); this.materials.push(this.mat); const m = new THREE.Mesh(this.geo, this.mat); m.name = 'slab-shards'; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true;
    const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); d.onBeforeCompile = s => { s.uniforms.uShard = { value: this.tex }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + FETCH).replace('#include <begin_vertex>', 'fetchShard(); vec3 transformed = qr(xb, position)*step(.5, xa.w) + xa.xyz;'); }; d.customProgramCacheKey = () => 'slab_depth'; m.customDepthMaterial = d; this.group.add(m);
  }

  /** Slabs of one blueprint placed at x, z, yaw. */
  add(l: { x: number; z: number; w: number; d: number; h: number }[], x: number, z: number, yaw: number): void { const c = Math.cos(yaw), s = Math.sin(yaw); for (const b of l) this.list.push({ x: x + c * b.x + s * b.z, z: z - s * b.x + c * b.z, w: b.w, d: b.d, h: b.h, c, s, yaw, body: null, shards: null, gone: null, nx: 0, nz: 0 }); }
  /** All slabs are known: pour them. */
  finish(): void {
    const n = this.list.length, whole = this.concrete() /* its own copy: shared with the shards, three.js would set it up twice a frame */, im = this.inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), whole, Math.max(1, n)); this.materials.push(whole); im.name = 'slabs'; im.count = n; im.receiveShadow = true; im.frustumCulled = false; const M = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), cells = new Map<number, number[]>();
    this.list.forEach((b, i) => {
      b.body = this.ph.body(this.ph.box([b.w / 2, b.h / 2 + 0.5, b.d / 2], 1), [b.x, b.h / 2 - 0.5, b.z], [0, Math.sin(b.yaw / 2), 0, Math.cos(b.yaw / 2)], false, Layer.World, { friction: 0.9 }); im.setMatrixAt(i, M.compose(new THREE.Vector3(b.x, b.h / 2, b.z), q.setFromAxisAngle(Y, b.yaw), new THREE.Vector3(b.w, b.h, b.d)));
      const ex = Math.abs(b.c) * b.w / 2 + Math.abs(b.s) * b.d / 2, ez = Math.abs(b.s) * b.w / 2 + Math.abs(b.c) * b.d / 2; for (let gz = Math.max(0, Math.floor(b.z - ez + GZ)); gz <= Math.min(NZ - 1, Math.floor(b.z + ez + GZ)); gz++) for (let gx = Math.max(0, Math.floor(b.x - ex + GX)); gx <= Math.min(NX - 1, Math.floor(b.x + ex + GX)); gx++) { const k = gz * NX + gx, c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]); }
    });
    this.start = new Int32Array(NX * NZ + 1); const it: number[] = []; for (let k = 0; k < NX * NZ; k++) { this.start[k] = it.length; const c = cells.get(k); if (c) it.push(...c); } this.start[NX * NZ] = it.length; this.items = Int16Array.from(it); this.group.add(im);
  }

  private at(x: number, z: number, holes: boolean): SlabRec | null {
    const gx = Math.floor(x + GX), gz = Math.floor(z + GZ); if (!(gx >= 0 && gz >= 0 && gx < NX && gz < NZ) || !this.start.length) return null; const k = gz * NX + gx; let best: SlabRec | null = null;
    for (let e = this.start[k], n = this.start[k + 1]; e < n; e++) {
      const b = this.list[this.items[e]], dx = x - b.x, dz = z - b.z, lx = b.c * dx - b.s * dz + b.w / 2, lz = b.s * dx + b.c * dz + b.d / 2; if (lx < 0 || lz < 0 || lx > b.w || lz > b.d || (best && best.h >= b.h)) continue;
      if (holes && b.gone && b.gone[Math.min(b.nz - 1, (lz / CELL) | 0) * b.nx + Math.min(b.nx - 1, (lx / CELL) | 0)]) continue; best = b;
    }
    return best;
  }
  /** Top of the ground slab at a world point, 0 elsewhere and in holes. */
  floor(x: number, z: number): number { return this.at(x, z, true)?.h ?? 0; }

  /* ------------------------------ breaking ------------------------------ */
  /** An explosion at ground level with blast radius r. Returns the number of new shards. */
  blast(x: number, z: number, r: number): number {
    const t0 = performance.now(), R = clamp(r * 0.36, 0.7, 3.2); let n = 0; this.fx = x; this.fz = z; const tf = (d: number) => d < R ? 0.42 + 0.26 * d / R : clamp(0.68 + 0.42 * (d - R), 0.68, 2.8);
    for (const b of this.list) {
      if (this.dist(b, x, z) > r * 0.8) continue; n += this.crack(b, x, z, tf); let chips = 0;
      for (const s of [...b.shards ?? []]) {
        const dx = s.x - x, dz = s.z - z, D = Math.hypot(dx, dz) || 1e-3; if (D > R + 1.5) continue; const k = clamp(1 - D / (R + 0.6), 0, 1), held = this.holds(s.x, b.h, s.z, s.size * 0.4);
        if (D < R * rnd(0.92, 1.12)) { const m = rnd(0.45, 1.25) * clamp(0.75 / s.size, 0.7, 1.4), u = (3 + 7 * Math.sqrt(k)) * m, a = rnd(-0.6, 0.6), ca = Math.cos(a), sa = Math.sin(a), v: V3 = [(dx * ca - dz * sa) / D * u, (2.4 + 6 * k) * m * rnd(0.7, 1.2), (dx * sa + dz * ca) / D * u]; if (held) this.pend.push({ s, v, t: 0 }); else if (D < R * 0.5 && Math.random() < 0.35) { this.remove(s); this.drop(s); chips++; } else { s.cur[1] += 0.08 + rnd(0.05, 0.4) * k; this.launch(s, v, 9); } }
        else if (!held) this.tilt(s, dx / D, dz / D, rnd(0.03, 0.1) * (1 - (D - R) / 1.6));
      }
      for (let i = 0; i < Math.min(3, chips); i++) this.onChips(x + rnd(-1, 1) * R * 0.4, b.h, z + rnd(-1, 1) * R * 0.4, 14);
    }
    this.onCrater(x, z, (R + 0.45) / 0.72); this.onSoot(x, z, R * 2.1); n += this.kerbs(x, z, R + 0.3, 6); n += this.chunks(x, z, R, Math.min(22, Math.round(4 + R * R * 2)), 1); this.onChips(x, 0.1, z, 24); this.stats.ms = performance.now() - t0; return n;
  }

  /** Something heavy came down or crashed here. */
  hit(x: number, y: number, z: number, energy: number): void {
    if (!(energy > 12000) || (this.n - this.lastHit < 8 && energy < this.lastE * 2)) return; const b = this.at(x, z, true), top = b?.h ?? 0; if (y > top + 2.5) return; this.lastHit = this.n; this.lastE = energy; this.fx = x; this.fz = z;
    const k = clamp(energy / 2e5, 0, 1), R = 0.45 + 1.3 * k;
    if (b) {
      if (energy < 18000) return; this.crack(b, x, z, d => clamp(0.75 + 0.6 * Math.max(0, d - R), 0.75, 3)); let n = 0;
      for (const s of [...b.shards ?? []]) { const dx = s.x - x, dz = s.z - z, D = Math.hypot(dx, dz) || 1e-3; if (D > R + 0.3 || this.holds(s.x, b.h, s.z, s.size * 0.4)) continue; if (energy > 60000 && n < 3 && s.size < 1.3 && Math.random() < 0.3 + 0.5 * k) { n++; this.launch(s, [dx / D * rnd(0.3, 1.2), rnd(1.2, 2.2) + k, dz / D * rnd(0.3, 1.2)], 2); this.onCrater(s.x, s.z, s.size * 1.1); } else this.tilt(s, dx / D, dz / D, -rnd(0.01, 0.045) * (1 + k)); }
      this.onChips(x, b.h, z, Math.round(8 + 14 * k)); return;
    }
    const e = this.edge(x, z, 0.9); if (e && energy > 15000 && !this.broken.has(e.key)) { this.onCrater(e.x, e.z, 0.55 + 0.4 * k); this.kerbs(e.x, e.z, 0.45 + 0.5 * k, 1.6); this.onChips(e.x, 0.08, e.z, 10); return; }
    if (energy > 60000 && this.chunks(x, z, 0.3 + 0.5 * k, 2 + Math.round(2 * k), 0.35)) { this.onCrater(x, z, 0.7 + 0.8 * k); this.onChips(x, 0.05, z, 10); }
  }

  private dist(b: SlabRec, x: number, z: number) { const dx = x - b.x, dz = z - b.z; return Math.hypot(Math.max(0, Math.abs(b.c * dx - b.s * dz) - b.w / 2), Math.max(0, Math.abs(b.s * dx + b.c * dz) - b.d / 2)); }
  /** Swap the slab for shards, or cut large shards further. tf = wanted size at a distance from the point. */
  private crack(b: SlabRec, x: number, z: number, tf: (d: number) => number): number {
    const dx = x - b.x, dz = z - b.z, px = b.c * dx - b.s * dz, pz = b.s * dx + b.c * dz; let n = 0;
    if (!b.shards) {
      this.stats.cut++; const W = b.w / 2, D = b.d / 2, cells = this.split([[-W, -D], [W, -D], [W, D], [-W, D]], px, pz, tf); if (this.room() < cells.length) { this.stats.cut--; return 0; }
      this.ph.remove(b.body); b.body = null; const im = this.inst!, i = this.list.indexOf(b); im.instanceMatrix.array.fill(0, i * 16, i * 16 + 15); im.instanceMatrix.addUpdateRange(i * 16, 16); im.instanceMatrix.needsUpdate = true;
      b.shards = []; b.nx = Math.ceil(b.w / CELL); b.nz = Math.ceil(b.d / CELL); b.gone = new Uint8Array(b.nx * b.nz); for (const p of cells) if (this.shard(b, p)) n++; return n;
    }
    for (const s of [...b.shards]) { const c = polyCentroid(s.lp), near = Math.max(0, Math.hypot(c[0] - px, c[1] - pz) - s.r); if (s.size < 1.5 * tf(near)) continue; const cells = this.split(s.lp, px, pz, tf); if (cells.length < 2 || this.room() < cells.length) continue; this.unstatic(s); this.drop(s); for (const p of cells) if (this.shard(b, p)) n++; }
    return n;
  }
  /** Voronoi cells inside a convex outline, denser towards px, pz. */
  private split(poly: V2[], px: number, pz: number, tf: (d: number) => number): V2[][] {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [a, b] of poly) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); } const g = tf(Math.hypot(Math.max(0, x0 - px, px - x1), Math.max(0, y0 - pz, pz - y1))) * 0.6, c: V2[] = [];
    for (let a = x0; a < x1; a += g) for (let b = y0; b < y1; b += g) { const q: V2 = [a + rnd(0, g), b + rnd(0, g)]; if (inside(poly, q[0], q[1])) c.push(q); } for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
    const S: V2[] = []; for (const q of c) { const t = tf(Math.hypot(q[0] - px, q[1] - pz)) * 0.86; if (S.every(o => (o[0] - q[0]) ** 2 + (o[1] - q[1]) ** 2 > t * t)) S.push(q); } if (S.length < 2) return [poly];
    return S.map(a => { let p = poly; for (const b of S) { if (a === b || !p.length) continue; const nx = b[0] - a[0], ny = b[1] - a[1]; p = clipHalf(p, nx, ny, (b[0] * b[0] + b[1] * b[1] - a[0] * a[0] - a[1] * a[1]) / 2); } return p; }).filter(p => p.length > 2 && polyArea(p) > 0.004);
  }

  /* ------------------------------ shards ------------------------------ */
  private room() { return this.free.length + SLOTS - this.top + this.scenery.length; }
  private slot(): number { const f = this.free.pop(); if (f !== undefined) return f; if (this.top < SLOTS) { this.geo.setDrawRange(0, (this.top + 1) * TIS); return this.top++; } const o = this.scenery.shift(); if (!o) return -1; this.drop(o); return this.free.pop()!; }
  private make(poly: V2[], x: number, y0: number, y1: number, z: number, kind: K, side: (a: V2, b: V2) => K, taper: number, chamfer: number): Shard | null {
    while (poly.length > NV) { let m = 1e9, k = 0; poly.forEach((p, i) => { const a = poly[(i + poly.length - 1) % poly.length], b = poly[(i + 1) % poly.length], t = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])); if (t < m) { m = t; k = i; } }); poly = poly.filter((_, i) => i !== k); }
    const slot = this.slot(); if (slot < 0) return null; const n = poly.length, y = (y0 + y1) / 2, hh = (y1 - y0) / 2, P = this.pos, N = this.nrm, Q = this.rest, o = slot * VPS; const at = (i: number) => poly[i < n ? i : 0];
    const put = (i: number, a: number, b: number, c: number, nx: number, ny: number, nz: number, k: K) => { const e = (o + i) * 3, f = (o + i) * 4; P[e] = a; P[e + 1] = b; P[e + 2] = c; N[f] = nx * 127; N[f + 1] = ny * 127; N[f + 2] = nz * 127; Q[f] = x + a; Q[f + 1] = y + b; Q[f + 2] = z + c; Q[f + 3] = k; };
    for (let i = 0; i < NV; i++) {
      const a = at(i), b = at(i + 1), la = Math.hypot(a[0], a[1]) || 1, t = Math.max(0, 1 - chamfer / la); put(i, a[0] * t, hh, a[1] * t, 0, 1, 0, kind); put(NV * 5 + i, a[0] * taper, -hh, a[1] * taper, 0, -1, 0, kind === K.Cast ? K.Broken : kind);
      let nx = b[1] - a[1], nz = a[0] - b[0]; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; const k = kind === K.Cast ? side(a, b) : kind; const v = NV + i * 2, w = NV * 3 + i * 2; put(v, a[0], hh - chamfer, a[1], nx, 0, nz, k); put(v + 1, b[0], hh - chamfer, b[1], nx, 0, nz, k); put(w, a[0] * taper, -hh, a[1] * taper, nx, 0, nz, k); put(w + 1, b[0] * taper, -hh, b[1] * taper, nx, 0, nz, k);
    }
    for (const [k, m] of [['position', 3], ['normal', 4], ['aRest', 4]] as const) { const b = this.geo.getAttribute(k) as THREE.BufferAttribute; b.addUpdateRange(o * m, VPS * m); b.needsUpdate = true; }
    let r = 0; for (const p of poly) r = Math.max(r, Math.hypot(p[0], p[1])); const s: Shard = { slot, slab: null, lp: [], poly, x, y, z, y0, y1, r, size: Math.sqrt(Math.abs(polyArea(poly))), body: null, bp: 0, mp: 0, dyn: false, age: 0, still: 0, calm: false, asleep: false, drawn: false, vy: 0, cur: new Float32Array([x, y, z, 0, 0, 0, 1]), prev: new Float32Array([x, y, z, 0, 0, 0, 1]) };
    this.write(s, s.cur, s.cur, 1, 1); this.stats.shards++; return s;
  }
  private shard(b: SlabRec, lp: V2[]): Shard | null {
    const c = polyCentroid(lp), X = b.x + b.c * c[0] + b.s * c[1], Z = b.z - b.s * c[0] + b.c * c[1]; const poly = lp.map(p => { const u = p[0] - c[0], v = p[1] - c[1]; return [b.c * u + b.s * v, -b.s * u + b.c * v] as V2; });
    const rim = (p: V2, q: V2) => { const wx = X + (p[0] + q[0]) / 2 - b.x, wz = Z + (p[1] + q[1]) / 2 - b.z, lx = b.c * wx - b.s * wz, lz = b.s * wx + b.c * wz; return Math.abs(lx) > b.w / 2 - 0.004 || Math.abs(lz) > b.d / 2 - 0.004 ? K.Cast : K.Broken; };
    const s = this.make(poly, X, -0.03, b.h, Z, K.Cast, rim, 1, 0.009); if (!s) return null; s.slab = b; s.lp = lp; this.solid(s); b.shards!.push(s); return s;
  }
  private hull(s: Shard, deep: number) { const hh = (s.y1 - s.y0) / 2, k = Math.max(0.5, 1 - 0.006 / s.r), p: V3[] = []; for (const [a, b] of s.poly) p.push([a * k, hh, b * k], [a * k, -hh - deep, b * k]); return this.ph.hull(p, 2300) ?? this.ph.box([s.size * 0.4, hh, s.size * 0.4], 2300); }
  /** Static body at the current pose. It reaches down into the ground so that nothing can slip underneath. */
  private solid(s: Shard) { if (s.body) this.ph.remove(s.body); const c = s.cur, h = this.hull(s, 0.2), o = h.GetCenterOfMass(); void o; s.body = this.ph.body(h, [c[0], c[1], c[2]], [c[3], c[4], c[5], c[6]], false, Layer.World, { friction: 0.9 }); h.Release(); }
  private unstatic(s: Shard) { if (s.body) this.ph.remove(s.body); s.body = null; const l = s.slab?.shards; if (l) { const i = l.indexOf(s); if (i >= 0) l.splice(i, 1); } }
  /** Take a shard out of its slab: the floor has a hole there from now on. */
  private remove(s: Shard) {
    const b = s.slab; this.unstatic(s); if (b?.gone) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [u, v] of s.lp) { x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v); } const f = (v: number, h: number, n: number) => clamp(Math.floor((v + h) / CELL), 0, n - 1); for (let j = f(z0, b.d / 2, b.nz); j <= f(z1, b.d / 2, b.nz); j++) for (let i = f(x0, b.w / 2, b.nx); i <= f(x1, b.w / 2, b.nx); i++) if (inside(s.lp, (i + 0.5) * CELL - b.w / 2, (j + 0.5) * CELL - b.d / 2)) b.gone[j * b.nx + i] = 1; }
    this.onRemoved(s.x, s.y1, s.z, s.r + 0.2);
  }
  private drop(s: Shard) { this.write(s, s.cur, s.cur, 1, 0); this.free.push(s.slot); this.stats.shards--; }
  /** Lift one side of a shard that stays (a > 0: the side facing the blast rises, a < 0: it sinks and the far side rises). ux, uz point away from the blast. */
  private tilt(s: Shard, ux: number, uz: number, a: number) { if (s.size > 1.8) return; const q = s.cur, S = Math.sin(a / 2); q[3] = uz * S; q[4] = 0; q[5] = -ux * S; q[6] = Math.cos(a / 2); q[1] = s.y + (a > 0 ? Math.sin(a) * s.size * 0.45 : -Math.abs(Math.sin(a)) * s.size * 0.2); s.prev.set(q); this.solid(s); this.write(s, q, q, 1, 1); this.onRemoved(s.x, s.y1, s.z, s.r); }
  private launch(s: Shard, v: V3, spin: number) { if (s.slab) this.remove(s); s.slab = null; this.free3(s, v, spin); }
  private free3(s: Shard, v: V3, spin: number) {
    const h = this.hull(s, 0), c = s.cur, big = s.size * s.size * (s.y1 - s.y0) * 2300 > 24; s.body = this.ph.body(h, [c[0], c[1] + 0.03, c[2]], [c[3], c[4], c[5], c[6]], true, big ? Layer.Big : Layer.Small, { friction: 0.8, restitution: 0.08, linDamp: 0.04, angDamp: 0.3, maxAng: 12, v, w: [rnd(-1, 1) * spin, rnd(-1, 1) * spin * 0.6, rnd(-1, 1) * spin], rubble: true }); h.Release(); if (!s.body) { this.drop(s); return; }
    s.dyn = true; s.age = s.still = 0; s.calm = s.asleep = s.drawn = false; s.vy = v[1]; s.bp = this.ph.bodyPtr(s.body); s.mp = this.ph.motionPtr(s.body); s.prev.set(c); this.dyn.push(s);
  }

  /** Nearest point on a kerb within m metres of its line, with the direction along it. */
  private edge(x: number, z: number, m: number) {
    const d = roadDist(x, z); if (d < -m || d > m + 0.15) return null; const e = 0.05; let gx = roadDist(x + e, z) - roadDist(x - e, z), gz = roadDist(x, z + e) - roadDist(x, z - e); const l = Math.hypot(gx, gz); if (l < 1e-4) return null; gx /= l; gz /= l;
    const X = x - gx * (d - 0.08), Z = z - gz * (d - 0.08); return { x: X, z: Z, nx: gx, nz: gz, key: `k${Math.round(X / 0.55)},${Math.round(Z / 0.55)}` };
  }
  /** Knock kerb stones out within r. */
  private kerbs(x: number, z: number, r: number, power: number): number {
    if (Math.abs(roadDist(x, z)) > r + 0.6) return 0; let n = 0; for (let a = -r; a <= r && n < 10; a += 0.3) for (let b = -r; b <= r && n < 10; b += 0.3) {
      if (a * a + b * b > r * r) continue; const e = this.edge(x + a, z + b, 0.2); if (!e || this.broken.has(e.key) || this.at(e.x, e.z, false)) continue; this.broken.add(e.key); if (Math.random() < 0.2) { this.onChips(e.x, 0.1, e.z, 6); continue; }
      const L = rnd(0.2, 0.32), T = rnd(0.06, 0.08), tx = -e.nz, tz = e.nx, c = rnd(-0.05, 0.05), p = ([[-L, -T], [L + c, -T], [L - c, T], [-L + c, T]] as V2[]).map(q => [tx * q[0] + e.nx * q[1], tz * q[0] + e.nz * q[1]] as V2); if (polyArea(p) < 0) p.reverse();
      const s = this.make(p, e.x, -0.02, 0.11, e.z, K.Cast, (u, v) => (Math.hypot(u[0] - v[0], u[1] - v[1]) < T * 3 ? K.Broken : K.Cast), 0.94, 0.012); if (!s) return n; const dx = e.x - x, dz = e.z - z, D = Math.hypot(dx, dz) || 1, k = 0.4 + 0.6 * (1 - D / (r + 0.5)); this.free3(s, [(dx / D + e.nx * rnd(-0.4, 0.4)) * power * k, power * rnd(0.6, 1.1) * k + 0.6, (dz / D + e.nz * rnd(-0.4, 0.4)) * power * k], power); n++;
    }
    return n;
  }
  /** Pieces of the road, the forecourt or the lawn. */
  private chunks(x: number, z: number, r: number, count: number, power: number): number {
    let n = 0; for (let i = 0; i < count * 2 && n < count; i++) {
      const a = Math.random() * 6.283, q = Math.sqrt(Math.random()) * r, X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q, key = `g${Math.round(X / 0.6)},${Math.round(Z / 0.6)}`; if (this.broken.has(key) || this.at(X, Z, false)) continue; this.broken.add(key); const sf = Ground.live?.surfaceAt(X, Z) ?? 'asphalt', soil = sf === 'grass'; if (soil && Math.random() < 0.4) continue;
      const S = soil ? rnd(0.08, 0.17) : rnd(0.16, 0.36), pts: V2[] = [], m = 7, o = Math.random() * 6; for (let k = 0; k < m; k++) { const t = o + (k + rnd(-0.3, 0.3)) / m * 6.283, u = S * rnd(0.65, 1.1); pts.push([Math.cos(t) * u, Math.sin(t) * u * 0.8]); } let p = hull2(pts); const c = polyCentroid(p); p = p.map(v => [v[0] - c[0], v[1] - c[1]] as V2); if (polyArea(p) < 0) p.reverse();
      const s = this.make(p, X, soil ? 0 : -0.05, soil ? S : rnd(0.04, 0.07), Z, soil ? K.Soil : sf === 'asphalt' ? K.Asphalt : K.Cast, () => K.Broken, rnd(0.72, 0.92), 0.012); if (!s) return n; s.cur[1] += 0.06; const k = 1 - q / (r + 0.4), f = rnd(0.12, 1.1) * power, u = (rnd(1, 3.5) + 5 * k) * f; this.free3(s, [Math.cos(a) * u, (rnd(2.5, 4.5) + 5 * k) * f + 0.5, Math.sin(a) * u], 8 * f + 1); n++;
    }
    return n;
  }

  /* ------------------------------ per step and per frame ------------------------------ */
  /** After the physics step. */
  step(dt: number): void {
    this.n++; const h = this.ph.heap;
    if (this.pend.length && this.n % 6 === 0) this.pend = this.pend.filter(p => { p.t += dt * 6; const s = p.s; if (!s.body || s.dyn || !s.slab?.shards?.includes(s)) return false; if (this.holds(s.x, s.y1, s.z, s.size * 0.4)) return p.t < 4; const k = p.t < 0.15 ? 1 : 0.22; this.launch(s, [p.v[0] * k, p.v[1] * k, p.v[2] * k], 4 * k); return false; });
    let dead = false; for (const s of this.dyn) {
      const act = this.ph.isActive(s.body, s.mp); if (!act) { if (!s.asleep) { s.asleep = true; s.drawn = false; this.read(s); s.prev.set(s.cur); } continue; }
      s.asleep = s.drawn = false; s.age += dt; const t = s.prev; s.prev = s.cur; s.cur = t; this.read(s); const vx = h[s.mp], vy = h[s.mp + 1], vz = h[s.mp + 2], v2 = vx * vx + vy * vy + vz * vz;
      if (vy - s.vy > 3.5 && s.age > 0.1) this.onChips(s.cur[0], h[s.bp + 9] + 0.03, s.cur[2], 3); s.vy = vy;
      if (!s.calm && s.age > 1.5 && v2 < 1.5) { s.calm = true; this.ph.calm(s.body); } if (v2 < 0.01 && h[s.mp + 4] ** 2 + h[s.mp + 5] ** 2 + h[s.mp + 6] ** 2 < 0.05) { if (++s.still > 24) { s.still = 0; this.ph.sleep(s.body); } } else s.still = 0;
      if (s.cur[1] < -2) { this.ph.remove(s.body); s.body = null; this.drop(s); dead = true; }
    }
    if (dead) this.dyn = this.dyn.filter(s => s.body);
    // Whatever a resting shard lay on may be gone: wake one at a time to find out.
    if (this.n % 20 === 0 && this.dyn.length) { this.probe = (this.probe + 1) % this.dyn.length; const s = this.dyn[this.probe]; if (s.asleep && h[s.bp + 9] > this.floor(s.cur[0], s.cur[2]) + 0.06) this.ph.wake(s.body); }
    if (this.n % 15 === 0 && this.dyn.length > MAX_DYN) {
      const D = (s: Shard) => Math.hypot(s.cur[0] - this.fx, s.cur[2] - this.fz) + s.age * 0.5 + (s.asleep ? 1000 : 0); this.dyn.sort((a, b) => D(a) - D(b));
      while (this.dyn.length > MAX_DYN) { const s = this.dyn[this.dyn.length - 1]; if (!s.asleep && this.dyn.length < MAX_DYN * 1.6) break; this.dyn.pop(); const rest = s.asleep; this.ph.remove(s.body); s.body = null; s.dyn = false; if (rest) { this.write(s, s.cur, s.cur, 1, 1); this.scenery.push(s); } else this.drop(s); }
    }
    this.stats.loose = this.dyn.length;
  }
  private read(s: Shard) { const h = this.ph.heap, p = s.bp, o = s.cur; o[0] = h[p]; o[1] = h[p + 1]; o[2] = h[p + 2]; o[3] = h[p + 4]; o[4] = h[p + 5]; o[5] = h[p + 6]; o[6] = h[p + 7]; }
  private write(s: Shard, a: Float32Array, b: Float32Array, t: number, vis: number) {
    const o = s.slot * 8, d = this.xf, f = a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1; let x = a[3] * f, y = a[4] * f, z = a[5] * f, w = a[6] * f; x += (b[3] - x) * t; y += (b[4] - y) * t; z += (b[5] - z) * t; w += (b[6] - w) * t; const l = 1 / Math.hypot(x, y, z, w);
    d[o] = a[0] + (b[0] - a[0]) * t; d[o + 1] = a[1] + (b[1] - a[1]) * t; d[o + 2] = a[2] + (b[2] - a[2]) * t; d[o + 3] = vis; d[o + 4] = x * l; d[o + 5] = y * l; d[o + 6] = z * l; d[o + 7] = w * l; const r = Math.floor(s.slot / ROW), c = s.slot % ROW; if (c < this.lo[r]) this.lo[r] = c; if (c > this.hi[r]) this.hi[r] = c;
  }
  /** Before rendering. alpha = how far between the last two physics steps. */
  frame(alpha: number): void {
    for (const s of this.dyn) { if (s.drawn) continue; this.write(s, s.prev, s.cur, s.asleep ? 1 : alpha, 1); if (s.asleep) s.drawn = true; }
    let any = false; for (let r = 0; r < this.lo.length; r++) { if (this.hi[r] < 0) continue; this.tex.addUpdateRange((r * ROW + this.lo[r]) * 8, (this.hi[r] - this.lo[r] + 1) * 8); this.lo[r] = 1e9; this.hi[r] = -1; any = true; } if (any) this.tex.needsUpdate = true;
  }

  /* ------------------------------ look ------------------------------ */
  /** Same concrete as the walks (ground detail layers, world scale), aggregate on broken faces. One material for the intact slabs (instanced) and the shards. */
  private concrete(): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }); m.name = 'slab'; m.onBeforeCompile = s => {
      const u = Ground.live?.detail; if (u) Object.assign(s.uniforms, u); s.uniforms.uShard = { value: this.tex };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n#ifndef USE_INSTANCING\n' + FETCH + '#endif\n' + VARY)
        .replace('#include <beginnormal_vertex>', /* glsl */`
#ifdef USE_INSTANCING
          vec3 objectNormal = normal; vRN = normalize(mat3(instanceMatrix)*normal); vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vLp = position*sc; vHs = sc*.5;
#else
          fetchShard(); vec3 objectNormal = qr(xb, normal); vRN = normal; vLp = vec3(0.0); vHs = vec3(9.0);
#endif
`).replace('#include <begin_vertex>', /* glsl */`
#ifdef USE_INSTANCING
          vec3 transformed = position; vRest = vec4((instanceMatrix*vec4(position, 1.0)).xyz, 0.0);
#else
          vec3 transformed = qr(xb, position)*step(.5, xa.w) + xa.xyz; vRest = aRest;
#endif
`);
      if (!u) { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb = vec3(.38,.37,.33);'); return; }
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG).replace('#include <map_fragment>', 'slabSurface(); diffuseColor.rgb = sCol;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(sR, .05, 1.0);')
        .replace('#include <normal_fragment_maps>', /* glsl */`{ vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 a0 = dFdx(sUv), a1 = dFdy(sUv); vec3 N = normal, q1p = cross(q1, N), q0p = cross(N, q0), T = q1p*a0.x + q0p*a1.x, B = q1p*a0.y + q0p*a1.y; float det = max(dot(T,T), dot(B,B)), k = det == 0.0 ? 0.0 : inversesqrt(det); normal = normalize(T*(sNm.x*k) + B*(sNm.y*k) + N*sqrt(max(.05, 1.0 - dot(sNm, sNm)))); }`)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= sAo; reflectedLight.indirectSpecular *= sAo*sAo; reflectedLight.directDiffuse *= mix(1.0, sAo, .35);');
    };
    m.customProgramCacheKey = () => 'slab' + (Ground.live ? 1 : 0); return m;
  }
}

const FETCH = /* glsl */`uniform highp sampler2D uShard; attribute vec4 aRest; attribute float aSlot; vec4 xa; vec4 xb;
vec3 qr(vec4 q, vec3 v){ vec3 t = 2.0*cross(q.xyz, v); return v + q.w*t + cross(q.xyz, t); }
void fetchShard(){ int i = int(aSlot + .5); ivec2 c = ivec2((i % ${ROW})*2, i/${ROW}); xa = texelFetch(uShard, c, 0); xb = texelFetch(uShard, c + ivec2(1,0), 0); }
`;
const VARY = 'varying vec4 vRest; varying vec3 vRN; varying vec3 vLp; varying vec3 vHs;\n';
const FRAG = /* glsl */`uniform highp sampler2DArray uGA; uniform highp sampler2DArray uGN; uniform sampler2D uMacro; uniform sampler2D uStain;
${VARY}vec3 sCol; vec2 sNm; vec2 sUv; float sR; float sAo;
#define SS(a,b,x) smoothstep(a,b,x)
void slabSurface(){
  vec3 n = normalize(vRN), p = vRest.xyz; bool top = abs(n.y) > .6; vec2 uv = top ? p.xz : vec2(dot(p.xz, normalize(vec2(-n.z, n.x) + 1e-5)), p.y); sUv = uv; float k = vRest.w;
  vec4 M = texture(uMacro, p.xz/47.0), M2 = texture(uMacro, p.xz/9.3 + .31), M3 = texture(uMacro, (uv + p.y)/1.7 + .13); vec3 c; vec4 N;
  if (k < 1.5) {
    vec4 A = texture(uGA, vec3(uv/2.0, 1.0)); N = texture(uGN, vec3(uv/2.0, 1.0)); c = A.rgb*(.80 + .32*M.y)*(.88 + .24*M2.x)*(.86 + .22*M3.x); c = mix(c, c*vec3(.80,.74,.62), SS(.50,.74,M2.z)*.6)*.93;
    vec4 C = texture(uGA, vec3(uv/6.0, 6.0)); c *= 1.0 - .55*C.r*SS(.50,.64,M2.y);
    if (top) { vec2 e = vHs.xz - abs(vLp.xz); float d = min(e.x, e.y), w = max(fwidth(d), 1e-4); c *= 1.0 - .28*clamp((.006 - abs(d - .05))/w + .5, 0.0, 1.0)*min(1.0, .012/w); c *= 1.0 + .16*SS(.03, .0, d)*(.4 + M3.y); }
    else { float g = SS(.10, .0, p.y); c *= vec3(.66,.69,.73); c = mix(c, vec3(.155,.125,.085), g*(.25 + .6*M3.x)); c *= 1.0 - .30*SS(.02, .0, p.y); }
    float b = SS(.35, .75, k); if (b > 0.0) { vec4 G = texture(uGA, vec3(uv/.8, 4.0)), Gn = texture(uGN, vec3(uv/.8, 4.0)); vec3 q = mix(A.rgb*vec3(.80,.82,.84), G.rgb*vec3(.60,.64,.70), SS(.35,.7,G.a))*(.66 + .26*M3.y); q = mix(q, vec3(.17,.135,.09), .35*SS(.06,-.02,p.y)); c = mix(c, q, b); N = mix(N, Gn, b); }
  } else if (k < 2.5) { vec4 A = texture(uGA, vec3(uv/1.3, 0.0)); N = texture(uGN, vec3(uv/1.3, 0.0)); c = mix(vec3(.052,.050,.049), A.rgb, .72)*(.85 + .3*M3.x)*(top && n.y > 0.0 ? 1.05 : .82); }
  else { vec4 A = texture(uGA, vec3(uv/.9, 3.0)); N = texture(uGN, vec3(uv/.9, 3.0)); c = A.rgb*vec3(.72,.66,.60)*(.8 + .4*M3.x); }
  sNm = (N.rg*2.0 - 1.0)*(k > .7 && k < 1.5 ? 1.2 : 1.0); sR = N.b; sAo = N.a;
  vec4 st = texture(uStain, p.xz/vec2(${(MAP_X * 2).toFixed(2)},${(MAP_Z * 2).toFixed(2)}) + .5 + (M3.xy - .5)*vec2(${(0.55 / MAP_X / 2).toFixed(6)},${(0.55 / MAP_Z / 2).toFixed(6)}));
  if (st.r + st.g > .01 && n.y > -.5) { c = mix(c, vec3(.014,.013,.012)*(1.0 + M3.y), SS(.06,.75, st.r + .5*(M3.x - .5)*SS(0.0,.2,st.r))*(top ? .84 : .5)); c = mix(c, vec3(.46,.42,.36), SS(.05,1.0,st.g)*.6); }
  sCol = c;
}
`;
