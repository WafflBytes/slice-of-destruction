/** Template geometry (shared by all cars of a kind) and the per-car instance that can be dented, stripped and repaired. */
import * as THREE from 'three';
import type { V3 } from '../../core/math.ts';
import { simplify } from '../../core/lod.ts';
import { CASTER_LAYER } from '../../fx/post/csm.ts';
import { Buf } from './geo.ts';
import { carMaterial, Glow, glassMaterial } from './paint.ts';
import type { CarSpec, Shell } from './shell.ts';
import { clamp } from './surface.ts';

interface Layer { pos: Float32Array; nrm: Float32Array; uv: Float32Array; col: Uint8Array; mat: Uint8Array; flex: Float32Array; noise: Float32Array; idx: Uint32Array; geo: THREE.BufferGeometry;
  /** smoothing group per vertex, triangles per group (CSR), and the group's area-weighted normal at rest */ weld: Int32Array; gs: Int32Array; gt: Int32Array; gn: Float32Array }
interface Range { v0: number; v1: number; i0: number; i1: number }
export interface PartT { name: string; o: Range; g: Range; min: V3; max: V3 }
export interface PaneT { name: string; part: number; r: Range; min: V3; max: V3; c: V3 }
export interface WheelT { l: THREE.BufferGeometry; r: THREE.BufferGeometry }
export interface Template { spec: CarSpec; opaque: Layer; glass: Layer; parts: PartT[]; panes: PaneT[]; wheel: WheelT; hulls: V3[][]; height: number; driver: THREE.BufferGeometry | null; tops?: Float32Array; /** coarse index lists: outline for shadows, body and wheel as seen from afar */ low?: { cast: THREE.BufferAttribute; castWheel: THREE.BufferAttribute[]; body: THREE.BufferGeometry; wheel: THREE.BufferGeometry[]; /** for a body with dents: no triangle spans two parts */ live: Uint32Array } }

/** Same vertices, other index. */
export const reindex = (g: THREE.BufferGeometry, index: THREE.BufferAttribute): THREE.BufferGeometry => { const r = new THREE.BufferGeometry(); for (const k in g.attributes) r.setAttribute(k, g.attributes[k]); r.setIndex(index); r.boundingSphere = g.boundingSphere; return r; };
export const coarse = (g: THREE.BufferGeometry, cell: number, key?: (i: number) => number) => new THREE.BufferAttribute(simplify(g.attributes.position.array, g.index!.array, cell, key), 1);
/** Keeps faces of different direction, colour and material apart. */
const look = (g: THREE.BufferGeometry) => { const n = g.attributes.normal.array, c = g.attributes.aCol.array, m = g.attributes.aMat.array; return (i: number) => { const x = n[i * 3], y = n[i * 3 + 1], z = n[i * 3 + 2], a = Math.abs(x), b = Math.abs(y), e = Math.abs(z); return (a > b && a > e ? (x > 0 ? 0 : 1) : b > e ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5) + 6 * ((c[i * 4] >> 5) + 8 * (c[i * 4 + 1] >> 5) + 64 * (c[i * 4 + 2] >> 5) + 512 * c[i * 4 + 3] + 131072 * m[i * 4]); }; };
/** Which part a vertex belongs to, 0 = the shell. */
const partOf = (t: Template) => { const p = new Uint8Array(t.opaque.geo.attributes.position.count); t.parts.forEach((q, i) => p.fill(i + 1, q.o.v0, q.o.v1)); return p; };
const apart = (t: Template) => { const l = look(t.opaque.geo), p = partOf(t); return (i: number) => l(i) * 64 + p[i]; };
const lowOf = (t: Template) => t.low ??= { live: coarse(t.opaque.geo, 0.035, apart(t)).array as Uint32Array, cast: coarse(t.opaque.geo, 0.07), castWheel: [coarse(t.wheel.l, 0.09), coarse(t.wheel.r, 0.09)], body: reindex(t.opaque.geo, coarse(t.opaque.geo, 0.045, look(t.opaque.geo))), wheel: [t.wheel.l, t.wheel.r].map(w => reindex(w, coarse(w, 0.05, look(w)))) };

const hash = (x: number, y: number, z: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function vnoise(x: number, y: number, z: number) { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k; const f = (t: number) => t * t * (3 - 2 * t), a = f(u), b = f(v), c = f(w); const L = (p: number, q: number, t: number) => p + (q - p) * t; return L(L(L(hash(i, j, k), hash(i + 1, j, k), a), L(hash(i, j + 1, k), hash(i + 1, j + 1, k), a), b), L(L(hash(i, j, k + 1), hash(i + 1, j, k + 1), a), L(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), a), b), c); }

export function geometry(b: Buf, dirt = 0): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = b.count; g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  g.setAttribute('aCol', new THREE.BufferAttribute(Uint8Array.from(b.col), 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(Uint8Array.from(b.mat), 4, true)); const d = new Uint8Array(n * 4); if (dirt) for (let i = 1; i < d.length; i += 4) d[i] = dirt * 255; g.setAttribute('aDmg', new THREE.BufferAttribute(d, 4, true));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? Uint32Array.from(b.idx) : Uint16Array.from(b.idx), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}

function layer(b: Buf, partOf: Int32Array): Layer {
  const n = b.count, pos = Float32Array.from(b.pos), nrm = Float32Array.from(b.nrm), idx = Uint32Array.from(b.idx); const noise = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; noise[i * 2] = vnoise(x * 6 + 40, y * 6, z * 6 + 40) * 0.65 + vnoise(x * 15 + 90, y * 15, z * 15 + 9) * 0.35; noise[i * 2 + 1] = vnoise(x * 7 + 70, y * 7 + 3, z * 7 + 20) * 0.68 + vnoise(x * 16 + 11, y * 16, z * 16 + 30) * 0.32; }
  // weld vertices that share position, part and (roughly) direction
  const weld = new Int32Array(n), map = new Map<string, number[]>(); let groups = 0;
  for (let i = 0; i < n; i++) {
    const k = partOf[i] + ':' + Math.round(pos[i * 3] * 5e3) + ',' + Math.round(pos[i * 3 + 1] * 5e3) + ',' + Math.round(pos[i * 3 + 2] * 5e3); let l = map.get(k); if (!l) map.set(k, l = []); let f = -1;
    for (const j of l) if (nrm[i * 3] * nrm[j * 3] + nrm[i * 3 + 1] * nrm[j * 3 + 1] + nrm[i * 3 + 2] * nrm[j * 3 + 2] > 0.9) { f = weld[j]; break; } weld[i] = f >= 0 ? f : groups++; l.push(i);
  }
  const gs = new Int32Array(groups + 1); for (const v of idx) gs[weld[v] + 1]++; for (let i = 0; i < groups; i++) gs[i + 1] += gs[i]; const fill = gs.slice(), gt = new Int32Array(idx.length); for (let t = 0; t < idx.length; t++) gt[fill[weld[idx[t]]]++] = (t / 3) | 0;
  const gn = new Float32Array(groups * 3); for (let t = 0; t < idx.length; t += 3) { const [a, c, d] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3]; const ux = pos[c] - pos[a], uy = pos[c + 1] - pos[a + 1], uz = pos[c + 2] - pos[a + 2], vx = pos[d] - pos[a], vy = pos[d + 1] - pos[a + 1], vz = pos[d + 2] - pos[a + 2]; const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (let k = 0; k < 3; k++) { const g = weld[idx[t + k]] * 3; gn[g] += x; gn[g + 1] += y; gn[g + 2] += z; } }
  for (let g = 0; g < groups * 3; g += 3) { const l = Math.hypot(gn[g], gn[g + 1], gn[g + 2]) || 1; gn[g] /= l; gn[g + 1] /= l; gn[g + 2] /= l; }
  const geo = geometry(b); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 3.4); geo.boundingBox = null;
  return { pos, nrm, uv: Float32Array.from(b.uv), col: Uint8Array.from(b.col), mat: Uint8Array.from(b.mat), flex: Float32Array.from(b.flex), noise, idx, geo, weld, gs, gt, gn };
}

export function makeTemplate(sh: Shell, wheelL: Buf, wheelR: Buf, height: number): Template {
  const o = new Buf(), g = new Buf(), parts: PartT[] = [], panes: PaneT[] = [], po: number[] = [], pg: number[] = []; const names = [...sh.parts.keys()];
  const box = (b: Buf, r: Range, mn: V3, mx: V3) => { for (let i = r.v0; i < r.v1; i++) for (let k = 0; k < 3; k++) { const v = b.pos[i * 3 + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; } };
  names.forEach((name, pi) => {
    const b = sh.parts.get(name)!, r: Range = { v0: o.count, v1: 0, i0: o.idx.length, i1: 0 }; o.merge(b); r.v1 = o.count; r.i1 = o.idx.length; for (let i = r.v0; i < r.v1; i++) po.push(pi);
    const min: V3 = [9, 9, 9], max: V3 = [-9, -9, -9]; box(o, r, min, max); const gr: Range = { v0: g.count, v1: 0, i0: g.idx.length, i1: 0 };
    // panes with the same name (e.g. both lamps on one side) are merged into one
    const mine = sh.panes.filter(p => p.part === name), nm = [...new Set(mine.map(p => p.name))]; for (const q of nm) { const r2: Range = { v0: g.count, v1: 0, i0: g.idx.length, i1: 0 }; for (const p of mine) if (p.name === q) g.merge(p.buf); r2.v1 = g.count; r2.i1 = g.idx.length; const mn: V3 = [9, 9, 9], mx: V3 = [-9, -9, -9]; box(g, r2, mn, mx); panes.push({ name: q, part: pi, r: r2, min: mn, max: mx, c: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2] }); }
    gr.v1 = g.count; gr.i1 = g.idx.length; for (let i = gr.v0; i < gr.v1; i++) pg.push(pi); parts.push({ name, o: r, g: gr, min, max });
  });
  const s = sh.s; const low: V3[] = []; for (const u of [0.8, 1.55, 3, 4.5, 5.2]) for (const d of [1, -1]) { const p = sh.ring.P(u, 3), q = sh.ring.P(u, sh.n + 0.6); low.push([p[0] * d, 0.27, p[2]], [q[0] * d, q[1], q[2]]); } for (const d of [1, -1]) { low.push([d * 0.3, 0.27, s.F], [d * 0.3, 0.27, s.R]); }
  const cab: V3[] = []; for (const u of [0.85, 1.8, 4.2, 5.15]) for (const d of [1, -1]) { const p = sh.house.P(u, 0), q = sh.house.P(u, 1.35); cab.push([p[0] * d, p[1] - 0.05, p[2]], [q[0] * d, q[1], q[2]]); }
  return { spec: s, opaque: layer(o, Int32Array.from(po)), glass: layer(g, Int32Array.from(pg)), parts, panes, wheel: { l: geometry(wheelL, 0.1), r: geometry(wheelR, 0.1) }, hulls: [low, cab], height, driver: sh.driver ? geometry(sh.driver) : null };
}

/* ---------- breakable parts ---------- */
interface Break { /** accumulated damage at which it hangs loose / falls off */ ajar: number; off: number; mass: number; /** pose when ajar, side = which side was hit */ pose?: (m: THREE.Matrix4, t: Template, side: number, k: number) => void }
const hinge = (m: THREE.Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number) => { m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz)); m.multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z)); m.premultiply(new THREE.Matrix4().makeTranslation(x, y, z)); };
const door = (s: number): Break['pose'] => (m, t, _d, k) => { const d = t.parts.find(p => p.name.startsWith('door') && p.max[0] * s > 0.4 && p.min[0] * s > -0.2)!; hinge(m, s * 0.8, 0, d.max[2], 0, -s * (0.35 + 0.4 * k), 0); };
const BREAK: Record<string, Break> = {
  bumperF: { ajar: 0.22, off: 0.5, mass: 7, pose: (m, _t, d, k) => hinge(m, -d * 0.7, 0.4, 1.75, 0.05, d * 0.03, -d * (0.05 + 0.035 * k)) },
  bumperR: { ajar: 0.22, off: 0.5, mass: 7, pose: (m, _t, d, k) => hinge(m, -d * 0.7, 0.45, -1.7, -0.05, -d * 0.03, -d * (0.06 + 0.04 * k)) },
  hood: { ajar: 0.3, off: 0.85, mass: 15, pose: (m, t, d, k) => { const p = t.parts.find(q => q.name === 'hood')!; hinge(m, 0, p.max[1] - 0.05, p.min[2], -(0.28 + 0.3 * k), d * 0.03, d * 0.03); } },
  hatch: { ajar: 0.34, off: 0.95, mass: 19, pose: (m, t, d, k) => { const p = t.parts.find(q => q.name === 'hatch')!; const deck = p.max[1] < 1.15; hinge(m, 0, p.max[1] - 0.02, p.max[2], 0.25 + 0.35 * k, deck ? d * 0.03 : 0, 0); } },
  mirrorL: { ajar: 9, off: 0.07, mass: 1.2 }, mirrorR: { ajar: 9, off: 0.07, mass: 1.2 },
  sign: { ajar: 0.16, off: 0.42, mass: 9, pose: (m, _t, d, k) => hinge(m, 0, 1.47, -0.28, -0.06, 0.3 * k * d, -d * (0.1 + 0.12 * k)) },
};
for (const n of ['door', 'doorF', 'doorB']) { BREAK[n + 'L'] = { ajar: 0.4, off: 1.0, mass: 24, pose: door(1) }; BREAK[n + 'R'] = { ajar: 0.4, off: 1.0, mass: 24, pose: door(-1) }; }

/** Where falling and dragging debris marks the car behind the point of impact, so that the chase view tells the story too. */
const DINGS: [V3, V3][] = [[[0.7, 0.72, -1.85], [-0.6, -0.2, 0.8]], [[-0.3, 1.4, -1.0], [0, -1, 0]], [[-0.84, 0.72, -1.2], [1, 0, 0.1]], [[0.15, 0.7, -1.95], [0, -0.1, 1]], [[-0.72, 0.62, -1.85], [0.6, 0, 0.8]], [[0.35, 1.4, -0.75], [0, -1, 0.1]], [[0.84, 0.66, -0.7], [-1, 0, 0]], [[-0.4, 0.45, -1.95], [0, 0.1, 1]], [[0.6, 1.3, -1.15], [-0.7, -0.7, 0]], [[-0.84, 0.7, 0.1], [1, 0, 0]]];

/** Grid on which a tank presses a car down. */
export const GX = 5, GZ = 10, /** what stays of a car when nothing more gives */ PRESSED = 0.3;
const topsOf = (t: Template): Float32Array => t.tops ??= (() => {
  const g = new Float32Array(GX * GZ), P = t.opaque.pos, s = t.spec, W = s.W + s.flare; for (let i = 0; i < P.length; i += 3) { const x = P[i], z = P[i + 2]; if (Math.abs(x) > W) continue; const k = Math.min(GX - 1, Math.floor((x + W) / (2 * W) * GX)) + GX * clamp(Math.floor((z - s.R) / (s.F - s.R) * GZ), 0, GZ - 1); if (P[i + 1] > g[k]) g[k] = P[i + 1]; }
  for (let k = 0; k < g.length; k++) if (g[k] < 0.5) g[k] = Math.max(0.6, g[k - GX] ?? 0); return g;
})();
const DYN = ['position', 'normal', 'aDmg', 'aMat', 'aCol'];
interface Live { t: Layer; geo: THREE.BufferGeometry; pos: Float32Array; nrm: Float32Array; dmg: Uint8Array; mat: Uint8Array; col: Uint8Array; idx: Uint32Array | Uint16Array; /** undamaged reference, moves with ajar parts */ rest: Float32Array; na: Float32Array; gn: Float32Array; stamp: Int32Array }
const live = (t: Layer): Live => {
  const g = new THREE.BufferGeometry(); for (const k in t.geo.attributes) { const a = t.geo.attributes[k] as THREE.BufferAttribute; g.setAttribute(k, DYN.includes(k) ? new THREE.BufferAttribute(a.array.slice(), a.itemSize, a.normalized).setUsage(THREE.DynamicDrawUsage) : a); }
  g.setIndex(new THREE.BufferAttribute(t.geo.index!.array.slice(), 1)); g.boundingSphere = t.geo.boundingSphere!.clone(); const A = (k: string) => g.attributes[k].array as any;
  return { t, geo: g, pos: A('position'), nrm: A('normal'), dmg: A('aDmg'), mat: A('aMat'), col: A('aCol'), idx: g.index!.array as any, rest: t.pos.slice(), na: t.nrm.slice(), gn: t.gn.slice(), stamp: new Int32Array(t.gn.length / 3) };
};

export interface Loose { mesh: THREE.Object3D; half: V3; mass: number; name: string }

export class CarBody {
  readonly group = new THREE.Group(); readonly wheels: THREE.Object3D[] = []; damage = 0;
  readonly spec: { wheelBase: number; track: number; wheelRadius: number; wheelWidth: number; hubY: number; length: number; width: number; height: number; hulls: V3[][] };
  readonly materials: THREE.Material[];
  private readonly paint; private readonly wheelMat; private readonly glass; private readonly mesh: THREE.Mesh; private readonly gmesh: THREE.Mesh;
  private o: Live | null = null; private g: Live | null = null; private hp: Float32Array; private state: Uint8Array; private pane: Float32Array; private loose: Loose[] = []; private pending: number[] = []; private shards: V3[] = []; private stamp = 0; private broken = new Set<Glow>(); private lights = [false, false, false]; private touched: Int32Array | null = null; private driver: THREE.Mesh | null = null; private ding = 0; private readonly dusty: boolean;
  private readonly t: Template; private readonly shade: THREE.Mesh; /** drawn with few triangles */ private low = false; private lowGeo: THREE.BufferGeometry | null = null;

  constructor(t: Template, color: number, precopy = false) {
    this.t = t; this.dusty = precopy; const s = t.spec; this.paint = carMaterial(color, precopy ? 0.35 : 0.22); this.wheelMat = carMaterial(color, 0); this.glass = glassMaterial(); this.materials = [this.paint, this.wheelMat, this.glass];
    this.mesh = new THREE.Mesh(t.opaque.geo, this.paint); this.mesh.receiveShadow = true; const L = lowOf(t), cast = (g: THREE.BufferGeometry, i: THREE.BufferAttribute, m: THREE.Material) => { const c = new THREE.Mesh(reindex(g, i), m); c.castShadow = true; c.layers.set(CASTER_LAYER); return c; }; this.shade = cast(t.opaque.geo, L.cast, this.paint); this.mesh.add(this.shade); this.gmesh = new THREE.Mesh(t.glass.geo, this.glass); this.gmesh.renderOrder = 6; this.group.add(this.mesh, this.gmesh);
    for (const [z, d] of [[s.zf, 1], [s.zf, -1], [s.zr, 1], [s.zr, -1]]) { const w = new THREE.Mesh(d > 0 ? t.wheel.l : t.wheel.r, this.wheelMat); w.receiveShadow = true; w.add(cast(d > 0 ? t.wheel.l : t.wheel.r, L.castWheel[d > 0 ? 0 : 1], this.wheelMat)); w.position.set(d * s.track / 2, s.wheelR, z); this.wheels.push(w); this.group.add(w); }
    this.spec = { wheelBase: s.zf - s.zr, track: s.track, wheelRadius: s.wheelR, wheelWidth: s.wheelW, hubY: s.wheelR, length: s.F - s.R, width: (s.W + s.flare) * 2, height: t.height, hulls: t.hulls };
    this.hp = new Float32Array(t.parts.length); this.state = new Uint8Array(t.parts.length); this.pane = new Float32Array(t.panes.length); if (precopy) this.wake(); this.setLights(false, false, false);
  }
  private wake() { if (this.o) return; this.o = live(this.t.opaque); this.g = live(this.t.glass); this.lowGeo = reindex(this.o.geo, new THREE.BufferAttribute(lowOf(this.t).live.slice(), 1)); this.mesh.geometry = this.low ? this.lowGeo : this.o.geo; this.shade.geometry = reindex(this.o.geo, lowOf(this.t).cast); this.gmesh.geometry = this.g.geo; this.touched = new Int32Array(Math.max(this.o.pos.length, this.g.pos.length) / 3); }

  /** Fewer triangles for a car in the distance. */
  /** Shadows from the full mesh, as sharp as the finest shadow map can show them, or from the coarse one. */
  crisp(on: boolean) { for (const m of [this.mesh, ...this.wheels as THREE.Mesh[]]) { m.castShadow = on; for (const c of m.children) if (c.layers.mask === 1 << CASTER_LAYER) c.visible = !on; } }
  far(on: boolean) {
    if (on === this.low) return; this.low = on; const t = this.t, L = lowOf(t); this.mesh.geometry = this.o ? (on ? this.lowGeo! : this.o.geo) : on ? L.body : t.opaque.geo;
    this.wheels.forEach((w, i) => { const s = i % 2; (w as THREE.Mesh).geometry = on ? L.wheel[s] : s ? t.wheel.r : t.wheel.l; });
  }
  setLights(head: boolean, brake: boolean, reverse: boolean) {
    this.lights = [head, brake, reverse]; if (head && this.t.driver && !this.driver) { const d = this.driver = new THREE.Mesh(this.t.driver, this.wheelMat); d.castShadow = d.receiveShadow = true; this.group.add(d); } const u = this.paint.car.uGlow.value, k = (g: Glow, v: number) => { u[g] = this.broken.has(g) ? 0 : v; };
    k(Glow.HeadL, head ? 7 : 0); k(Glow.HeadR, head ? 7 : 0); const t = (head ? 0.7 : 0.05) + (brake ? 2.9 : 0); k(Glow.TailL, t); k(Glow.TailR, t); k(Glow.RevL, reverse ? 2.4 : 0); k(Glow.RevR, reverse ? 2.4 : 0); u[Glow.Sign] = 0.9; u[Glow.Amber] = 0.03;
  }

  /** Contacts are reported where the wall stood, often half a metre ahead of the bumper: move them onto the sheet metal, or they would miss it. */
  private onSkin(p: V3): V3 {
    const s = this.t.spec, W = s.W + s.flare, x = clamp(p[0], -W, W), y = clamp(p[1], 0.3, this.t.height), z = clamp(p[2], s.R, s.F), P = this.o!.pos; let b = -1, d = 0.6 * 0.6;
    for (let i = 0; i < P.length; i += 15) { const u = P[i] - x, v = P[i + 1] - y, w = P[i + 2] - z, q = u * u + v * v + w * w; if (q < d) { d = q; b = i; } } return b < 0 || d < 0.0064 ? [x, y, z] : [P[b], P[b + 1], P[b + 2]];
  }
  dent(p: V3, dir: V3, strength: number) {
    if (!(strength > 0.002)) return; this.wake(); p = this.onSkin(p); const t = this.t, o = this.o!, g = this.g!; strength = Math.min(strength, 0.45); const l = Math.hypot(dir[0], dir[1], dir[2]) || 1, d: V3 = [dir[0] / l, dir[1] / l, dir[2] / l]; const R = clamp(0.2 + strength * 1.35, 0.2, 0.72);
    this.damage = Math.min(1, this.damage + strength * 0.22); if (this.dusty) this.paint.car.uDust.value = Math.min(1, this.paint.car.uDust.value + 0.02 + strength * 0.22); this.deform(o, true, p, d, strength, R); this.deform(g, false, p, d, strength, R);
    if (this.dusty && strength > 0.045) { const [a, b] = DINGS[this.ding++ % DINGS.length], k = Math.min(0.085, strength * 0.7), q = this.onSkin(a); this.deform(o, true, q, b, k, 0.3); this.deform(g, false, q, b, k, 0.3); }
    const boxDist = (mn: V3, mx: V3) => Math.hypot(Math.max(mn[0] - p[0], 0, p[0] - mx[0]), Math.max(mn[1] - p[1], 0, p[1] - mx[1]), Math.max(mn[2] - p[2], 0, p[2] - mx[2]));
    // glass and lamps
    t.panes.forEach((q, i) => {
      if (this.pane[i] >= 1 || this.state[q.part] === 2) return; const lamp = q.name.startsWith('lamp'), dist = boxDist(q.min, q.max), reach = R * (lamp ? 0.8 : 1.35); if (dist > reach) return;
      const add = strength * (1 - dist / reach) * (lamp ? 9 : 4.2); let v = this.pane[i] + add; if (v < 0.12) { this.pane[i] = v; return; } v = v >= 1 ? 1 : Math.max(0.3, v); this.pane[i] = v; const a = v >= 1 ? 255 : Math.min(0.94, v) * 255;
      for (let k = q.r.v0; k < q.r.v1; k++) g.mat[k * 4 + 1] = a; const at = g.geo.attributes.aMat as THREE.BufferAttribute; at.addUpdateRange(q.r.v0 * 4, (q.r.v1 - q.r.v0) * 4); at.needsUpdate = true;
      if (v >= 1) { this.shards.push([...q.c]); if (lamp) { this.broken.add(q.name === 'lampL' ? Glow.HeadL : Glow.HeadR); this.setLights(...(this.lights as [boolean, boolean, boolean])); } }
    });
    const tb = t.spec.tail; for (const s of [1, -1]) { const G = s > 0 ? Glow.TailL : Glow.TailR; if (!this.broken.has(G) && strength > 0.05 && Math.hypot(p[0] - s * tb[0], p[1] - tb[1], p[2] - t.spec.R) < R * 0.75) { this.broken.add(G); this.broken.add(s > 0 ? Glow.RevL : Glow.RevR); this.shards.push([s * tb[0], tb[1], t.spec.R]); this.setLights(...(this.lights as [boolean, boolean, boolean])); } }
    // fixings
    t.parts.forEach((q, i) => {
      const b = BREAK[q.name]; if (!b || this.state[i] === 2) return; const dist = boxDist(q.min, q.max), reach = 0.3; if (dist > reach) return; const w = 1 - dist / reach; this.hp[i] += strength * w * w * (q.name === 'sign' && d[1] < -0.5 ? 2 : 1);
      if (this.hp[i] >= b.off) { this.state[i] = 2; this.pending.push(i); } else if (this.hp[i] >= b.ajar && this.state[i] === 0) { this.state[i] = 1; if (b.pose) this.swing(i, b, p); }
    });
  }

  get tops() { return topsOf(this.t); }
  private caps: Float32Array | null = null;
  press(to: Float32Array) {
    this.wake(); const s = this.t.spec, W = s.W + s.flare, was = this.caps ??= this.tops.slice(), f = new Float32Array(GX * GZ); let any = false; for (let k = 0; k < f.length; k++) { const n = Math.min(was[k], to[k]); f[k] = (n - 0.1) / (was[k] - 0.1); if (f[k] < 0.999) any = true; was[k] = n; } if (!any) return;
    const at = (x: number, z: number) => { const u = clamp((x + W) / (2 * W) * GX - 0.5, 0, GX - 1.001), v = clamp((z - s.R) / (s.F - s.R) * GZ - 0.5, 0, GZ - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, k = i + GX * j; return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + GX] * (1 - a) + f[k + GX + 1] * a) * b; };
    for (const L of [this.o!, this.g!]) {
      const { pos, rest, dmg } = L, { noise, weld } = L.t, list = this.touched!, st = ++this.stamp; let n = 0, lo = 1e9, hi = -1;
      for (let i = 0; i < weld.length; i++) {
        const j = i * 3, k = at(pos[j], pos[j + 2]); if (k > 0.998) continue; const q = 1 - k, n0 = noise[i * 2] - 0.5, n1 = noise[i * 2 + 1] - 0.5, up = Math.min(1, pos[j + 1] * 2), dx = pos[j] * 0.1 * q + n1 * 0.34 * q * up, dy = (pos[j + 1] - 0.1) * -q + n0 * 0.2 * q * up, dz = n0 * 0.3 * q * up;
        for (const A of [pos, rest]) { A[j] += dx; A[j + 1] = Math.max(0.06, A[j + 1] + dy); A[j + 2] += dz; } if (L === this.o) { const e = i * 4; dmg[e] = Math.min(225, dmg[e] + q * 260 * (0.4 + noise[i * 2])); dmg[e + 1] = Math.min(150, dmg[e + 1] + q * 90); }
        if (i < lo) lo = i; hi = i; const g = weld[i]; if (L.stamp[g] !== st) { L.stamp[g] = st; list[n++] = g; }
      }
      if (n) this.normals(L, { v0: lo, v1: hi + 1, i0: 0, i1: 0 }, lo, hi, list, n, st);
    }
    this.wheels.forEach(w => { const r = s.wheelR, i = w.position.x > 0 ? GX - 1 : 0, j = clamp(Math.floor((w.position.z - s.R) / (s.F - s.R) * GZ), 0, GZ - 1), k = Math.min(1, was[i + GX * j] / (2 * r)); if (k < 1) { w.rotation.x = 0; w.scale.set(1 + (1 - k) * 0.3, k, 1 + (1 - k) * 0.12); w.position.y = r * k; } });
  }

  private deform(L: Live, opaque: boolean, p: V3, d: V3, strength: number, R: number) {
    const t = this.t, s = t.spec, { pos, rest, dmg } = L, { flex, noise, weld } = L.t, R2 = R * R, touched = this.touched!; const kr = s.wheelR + 0.028, x0 = s.track / 2 - s.wheelW / 2 - 0.03, x1 = s.track / 2 + s.wheelW / 2 + 0.03; const px = p[0], py = p[1], pz = p[2];
    for (let q = 0; q < t.parts.length; q++) {
      if (this.state[q] === 2) continue; const P = t.parts[q], r = opaque ? P.o : P.g; if (r.v0 === r.v1) continue;
      if (this.state[q] === 0 && (px < P.min[0] - R - 0.35 || px > P.max[0] + R + 0.35 || py < P.min[1] - R - 0.35 || py > P.max[1] + R + 0.35 || pz < P.min[2] - R - 0.35 || pz > P.max[2] + R + 0.35)) continue;
      let n = 0, lo = 1e9, hi = -1; const st = ++this.stamp;
      for (let i = r.v0; i < r.v1; i++) {
        const j = i * 3, dx = pos[j] - px, dy = pos[j + 1] - py, dz = pos[j + 2] - pz, q2 = dx * dx + dy * dy + dz * dz; if (q2 >= R2) continue; const f = flex[i]; if (f === 0) continue;
        const w0 = 1 - q2 / R2, w = w0 * w0 * f, n0 = noise[i * 2], n1 = noise[i * 2 + 1] - 0.5; const m = strength * w * (0.55 + 0.9 * n0), c = strength * w0 * f * n1 * 0.5;
        let X = pos[j] + d[0] * m + L.na[j] * c - rest[j], Y = pos[j + 1] + d[1] * m + L.na[j + 1] * c - rest[j + 1], Z = pos[j + 2] + d[2] * m + L.na[j + 2] * c - rest[j + 2];
        const M = (0.24 + 0.16 * n0) * Math.min(1, f * 1.2), ln = Math.sqrt(X * X + Y * Y + Z * Z); if (ln > M) { const k = M / ln; X *= k; Y *= k; Z *= k; } if (rest[j + 1] > 1.15 && Y < -0.15) Y = -0.15; // keep the driver's head inside
        X += rest[j]; Y += rest[j + 1]; Z += rest[j + 2]; const ax = X < 0 ? -X : X;
        if (ax > x0 && ax < x1 + 0.04) for (let e = 0; e < 2; e++) { const wz = Z - (e ? s.zr : s.zf), wy = Y - s.wheelR, wr = Math.sqrt(wz * wz + wy * wy); if (wr < kr) { if (wr > 0.18) { const k = kr / wr; Z += wz * (k - 1); Y += wy * (k - 1); } else { X = (X < 0 ? -1 : 1) * Math.max(ax, x1); } } }
        pos[j] = X; pos[j + 1] = Y < 0.12 ? 0.12 : Y; pos[j + 2] = Z; if (opaque) { const e = i * 4, a = dmg[e] + strength * w0 * w0 * 400 * (0.35 + n0); dmg[e] = a > 235 ? 235 : a; const b = dmg[e + 1] + strength * w0 * 150; dmg[e + 1] = b > 150 ? 150 : b; }
        if (i < lo) lo = i; if (i > hi) hi = i; const k = weld[i]; if (L.stamp[k] !== st) { L.stamp[k] = st; touched[n++] = k; }
      }
      if (!n) continue; this.normals(L, r, lo, hi, touched, n, st);
    }
  }
  /** New normal = designed normal + change of the faceted normal, so undamaged curvature stays smooth. */
  private nx = new Float32Array(0);
  private normals(L: Live, r: Range, lo: number, hi: number, list: Int32Array, n: number, st: number) {
    const { pos, nrm, na, gn, stamp } = L, { gs, gt, idx, weld } = L.t; if (this.nx.length < stamp.length * 3) this.nx = new Float32Array(stamp.length * 3); const nx = this.nx;
    for (let i = 0; i < n; i++) {
      const g = list[i]; let x = 0, y = 0, z = 0; for (let k = gs[g]; k < gs[g + 1]; k++) { const t = gt[k] * 3, a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3; const ax = pos[a], ay = pos[a + 1], az = pos[a + 2], ux = pos[b] - ax, uy = pos[b + 1] - ay, uz = pos[b + 2] - az, vx = pos[c] - ax, vy = pos[c + 1] - ay, vz = pos[c + 2] - az; x += uy * vz - uz * vy; y += uz * vx - ux * vz; z += ux * vy - uy * vx; }
      const l = Math.sqrt(x * x + y * y + z * z) || 1; nx[g * 3] = x / l - gn[g * 3]; nx[g * 3 + 1] = y / l - gn[g * 3 + 1]; nx[g * 3 + 2] = z / l - gn[g * 3 + 2];
    }
    for (let i = lo; i <= hi; i++) { const g = weld[i]; if (stamp[g] !== st) continue; const j = i * 3, x = na[j] + nx[g * 3], y = na[j + 1] + nx[g * 3 + 1], z = na[j + 2] + nx[g * 3 + 2], l = Math.sqrt(x * x + y * y + z * z) || 1; nrm[j] = x / l; nrm[j + 1] = y / l; nrm[j + 2] = z / l; }
    void r; for (const [k, w] of [['position', 3], ['normal', 3], ['aDmg', 4]] as const) { const a = L.geo.attributes[k] as THREE.BufferAttribute; a.addUpdateRange(lo * w, (hi - lo + 1) * w); a.needsUpdate = true; }
  }

  /** Bake an ajar pose into a part: hood popped, door hanging open, bumper dragging. */
  private swing(i: number, b: Break, p: V3) {
    const m = new THREE.Matrix4(), t = this.t, q = t.parts[i]; b.pose!(m, t, p[0] >= 0 ? 1 : -1, (this.hp[i] * 7.3) % 1); const e = m.elements;
    const rot = (A: Float32Array, k: number, w: number) => { const x = A[k], y = A[k + 1], z = A[k + 2]; A[k] = e[0] * x + e[4] * y + e[8] * z + e[12] * w; A[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13] * w; A[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] * w; };
    for (const [L, r] of [[this.o!, q.o], [this.g!, q.g]] as const) { if (r.v0 === r.v1) continue; const st = ++this.stamp; for (let v = r.v0; v < r.v1; v++) { rot(L.pos, v * 3, 1); rot(L.rest, v * 3, 1); rot(L.nrm, v * 3, 0); rot(L.na, v * 3, 0); const g = L.t.weld[v]; if (L.stamp[g] !== st) { L.stamp[g] = st; rot(L.gn, g * 3, 0); } } for (const k of ['position', 'normal']) { const a = L.geo.attributes[k] as THREE.BufferAttribute; a.addUpdateRange(r.v0 * 3, (r.v1 - r.v0) * 3); a.needsUpdate = true; } }
  }

  private detach(i: number) {
    const t = this.t, q = t.parts[i], b = BREAK[q.name]; const mn: V3 = [9, 9, 9], mx: V3 = [-9, -9, -9], pos = this.o!.pos; for (let v = q.o.v0; v < q.o.v1; v++) for (let k = 0; k < 3; k++) { const x = pos[v * 3 + k]; if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x; } const c = mn.map((a, k) => (a + mx[k]) / 2) as V3;
    const cut = (L: Live, r: Range, mat: THREE.Material) => {
      const g = new THREE.BufferGeometry(), n = r.v1 - r.v0; for (const k in L.geo.attributes) { const a = L.geo.attributes[k] as THREE.BufferAttribute; g.setAttribute(k, new THREE.BufferAttribute(a.array.slice(r.v0 * a.itemSize, r.v1 * a.itemSize), a.itemSize, a.normalized)); }
      const P = g.attributes.position.array; for (let v = 0; v < n; v++) { P[v * 3] -= c[0]; P[v * 3 + 1] -= c[1]; P[v * 3 + 2] -= c[2]; } if (mat === this.paint) { const C = g.attributes.aCol.array; for (let v = 3; v < C.length; v += 4) C[v] = 0; const D = g.attributes.aDmg.array; for (let v = 0; v < n; v++) D[v * 4 + 1] = Math.max(D[v * 4 + 1], 70); }
      const I = new Uint32Array(r.i1 - r.i0); for (let k = 0; k < I.length; k++) I[k] = L.t.idx[r.i0 + k] - r.v0; g.setIndex(new THREE.BufferAttribute(n > 65535 ? I : Uint16Array.from(I), 1)); g.computeBoundingSphere();
      L.idx.fill(0, r.i0, r.i1); L.geo.index!.addUpdateRange(r.i0, r.i1 - r.i0); L.geo.index!.needsUpdate = true; return new THREE.Mesh(g, mat);
    };
    const li = this.lowGeo!.index!, la = li.array; for (let k = 0; k < la.length; k += 3) if (la[k] >= q.o.v0 && la[k] < q.o.v1) la[k] = la[k + 1] = la[k + 2] = 0; li.needsUpdate = true;
    const m = cut(this.o!, q.o, this.paint); m.castShadow = m.receiveShadow = true; if (q.g.v1 > q.g.v0) { const gm = cut(this.g!, q.g, this.glass); gm.renderOrder = 6; m.add(gm); }
    m.name = q.name; this.group.updateWorldMatrix(true, false); new THREE.Matrix4().multiplyMatrices(this.group.matrixWorld, new THREE.Matrix4().makeTranslation(...c)).decompose(m.position, m.quaternion, m.scale); this.loose.push({ mesh: m, half: [(mx[0] - mn[0]) / 2, (mx[1] - mn[1]) / 2, (mx[2] - mn[2]) / 2], mass: b.mass, name: q.name });
  }
  takeLoose(): Loose[] { if (!this.pending.length) return []; for (const i of this.pending) this.detach(i); this.pending.length = 0; const r = this.loose; this.loose = []; return r; }
  /** Centres (car space) of panes and lamps that shattered since the last call, for glass chips and sound. */
  takeShattered(): V3[] { if (!this.shards.length) return []; const r = this.shards; this.shards = []; return r; }

  repair() {
    if (this.caps) { this.caps = null; for (const w of this.wheels) { w.scale.setScalar(1); w.position.y = this.t.spec.wheelR; } } this.damage = 0; this.ding = 0; this.paint.car.uDust.value = 0; this.hp.fill(0); this.state.fill(0); this.pane.fill(0); this.broken.clear(); this.loose = []; this.pending.length = 0; this.shards = []; this.setLights(...(this.lights as [boolean, boolean, boolean])); if (!this.o) return;
    for (const L of [this.o, this.g!]) { L.pos.set(L.t.pos); L.rest.set(L.t.pos); L.nrm.set(L.t.nrm); L.na.set(L.t.nrm); L.gn.set(L.t.gn); L.dmg.fill(0); L.mat.set(L.t.mat); L.col.set(L.t.col); L.idx.set(L.t.idx); for (const k of DYN) { const a = L.geo.attributes[k] as THREE.BufferAttribute; a.clearUpdateRanges(); a.needsUpdate = true; } L.geo.index!.clearUpdateRanges(); L.geo.index!.needsUpdate = true; } this.lowGeo!.index!.array.set(lowOf(this.t).live); this.lowGeo!.index!.needsUpdate = true;
  }
}
