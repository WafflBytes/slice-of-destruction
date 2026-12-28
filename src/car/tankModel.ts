/** The armoured delivery vehicle: hull, turret, gun and running gear with real, separately moving track links. */
import * as THREE from 'three';
import type { V2, V3 } from '../core/math.ts';
import { CASTER_LAYER } from '../fx/post/csm.ts';
import { bakeDriver } from './people.ts';
import { REG, type Region, ruv, TOMATO, TREG } from './parts/atlas.ts';
import { at, Buf, cyl, extrude, latheX, NOUV, rbox, type Style, tube } from './parts/geo.ts';
import { pizzaBox, signBox } from './parts/details.ts';
import { carMaterial, Glow } from './parts/paint.ts';
import { coarse, geometry, reindex } from './parts/rig.ts';
import { BLACK, DARK, PAINT, RUBBER, STEEL } from './parts/shell.ts';
import type { VehicleSpec } from './chassis.ts';
import { GEAR, type Tank } from './tank.ts';

const CREAM: Style = { c: 0xe9d8b2, r: 0.42, cc: 1 }, GOLD: Style = { c: 0xe0a526, r: 0.4, cc: 1 }, IRON: Style = { c: 0x4a4b4d, r: 0.55, m: 0.75 }, WORN: Style = { c: 0xa3a19b, r: 0.34, m: 0.95 }, ART: Style = { c: 0xffffff, r: 0.42, cc: 1 };
/** Turret ring in the hull, trunnion in the turret, and muzzle in front of the trunnion. */
export const MOUNT = { ring: [0, 1.52, -0.1] as V3, gun: [0, 0.36, 1.02] as V3, muzzle: 3.05 };

/** Flat picture on the bodywork: c = centre, r and u = half extents to the right and up as seen from outside. */
function decal(b: Buf, c: V3, r: V3, u: V3, reg: Region, s: Style = ART) {
  const n: V3 = [r[1] * u[2] - r[2] * u[1], r[2] * u[0] - r[0] * u[2], r[0] * u[1] - r[1] * u[0]], l = Math.hypot(...n); for (let k = 0; k < 3; k++) n[k] /= l;
  const p = (a: number, e: number) => b.v([0, 1, 2].map(k => c[k] + r[k] * a + u[k] * e + n[k] * 0.008) as V3, n, s, ruv(reg, a * 0.5 + 0.5, 0.5 - e * 0.5)); b.quad(p(-1, -1), p(1, -1), p(1, 1), p(-1, 1));
}
/** Faceted solid through convex outlines (x, z) stacked in y, closed at the top. */
function loft(b: Buf, rings: { o: V2[]; y: number }[], s: Style | ((n: V3) => Style)) {
  const st = (n: V3) => typeof s === 'function' ? s(n) : s; const N = rings[0].o.length;
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) {
    const k = (i + 1) % N, A = rings[j], B = rings[j + 1]; const a: V3 = [A.o[i][0], A.y, A.o[i][1]], c: V3 = [A.o[k][0], A.y, A.o[k][1]], d: V3 = [B.o[k][0], B.y, B.o[k][1]], e: V3 = [B.o[i][0], B.y, B.o[i][1]];
    const u = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], v = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; const out = n[0] * (a[0] + c[0]) + n[2] * (a[2] + c[2]) > 0 ? 1 : -1; n = n.map(x => x / l * out) as V3;
    const S = st(n), q = [a, c, d, e].map(p => b.v(p, n, S)); if (out > 0) b.quad(q[0], q[1], q[2], q[3]); else b.quad(q[0], q[3], q[2], q[1]);
  }
  const T = rings[N ? rings.length - 1 : 0], S = st([0, 1, 0]), ids = T.o.map(p => b.v([p[0], T.y, p[1]], [0, 1, 0], S)); const area = T.o.reduce((q, p, i) => { const w = T.o[(i + 1) % N]; return q + p[0] * w[1] - w[0] * p[1]; }, 0); for (let i = 1; i < N - 1; i++) if (area < 0) b.tri(ids[0], ids[i], ids[i + 1]); else b.tri(ids[0], ids[i + 1], ids[i]);
}
/** Side profile (z, y) drawn out across the tank. */
const across = (b: Buf, prof: V2[], x: number, w: number, s: Style, bevel = 0.02) => b.geo(extrude(prof, w, bevel), at(x, 0, 0, 0, -Math.PI / 2, 0), s);
const mirror = (o: V2[]): V2[] => [...o, ...o.map(p => [-p[0], p[1]] as V2).reverse()];

function hull(): Buf {
  const b = new Buf();
  across(b, [[-2.5, 1.1], [-2.42, 0.62], [-2.1, 0.44], [1.8, 0.44], [2.5, 0.86], [2.56, 1.1]], 0, 1.84, { ...PAINT, cc: 0.4 });
  across(b, [[-2.62, 1.13], [2.6, 1.13], [2.66, 1.18], [1.72, 1.52], [-2.62, 1.52]], 0, 2.9, PAINT, 0.03);
  for (const s of [1, -1]) {
    decal(b, [s * 1.45, 1.325, -0.42], [0, 0, -s * 2.14], [0, 0.178, 0], s > 0 ? TREG.hullL : TREG.hullR);
    across(b, [[-2.72, 1.1], [2.7, 1.1], [2.86, 0.98], [2.88, 1.0], [2.72, 1.135], [-2.72, 1.135], [-2.86, 0.99], [-2.84, 0.97]], s * 1.2, 0.54, { c: 0x2a2b2c, r: 0.6 }, 0);
    for (const r of GEAR.rollers) b.geo(cyl(r[2], r[2], 0.3, 14), at(s * 1.17, r[1], r[0], 0, 0, Math.PI / 2), RUBBER);
    for (const z of GEAR.wheels) b.geo(rbox(0.12, 0.1, 0.42, 0.02), at(s * 0.95, 0.52, z + 0.14, 0.45), IRON);
    // lamps with a guard, tow hooks
    b.geo(cyl(0.1, 0.085, 0.11, 18), at(s * 1.12, 1.44, 2.1, Math.PI / 2), BLACK); b.geo(cyl(0.085, 0.085, 0.02, 18), at(s * 1.12, 1.44, 2.16, Math.PI / 2), { c: 0xfff1cf, r: 0.2, glow: s > 0 ? Glow.HeadL : Glow.HeadR });
    b.geo(tube([[s * 0.98, 1.36, 2.2], [s * 0.98, 1.58, 2.2], [s * 1.26, 1.58, 2.2], [s * 1.26, 1.36, 2.2]], 0.014, 6, 12), null, STEEL);
    b.geo(tube([[s * 0.6, 0.78, 2.45], [s * 0.6, 0.78, 2.62], [s * 0.6, 0.92, 2.62], [s * 0.6, 0.92, 2.5]], 0.028, 7, 12), null, STEEL);
    b.geo(rbox(0.2, 0.09, 0.03, 0.01), at(s * 1.24, 1.3, -2.64), { c: 0xa80d0a, r: 0.3, cc: 1, glow: s > 0 ? Glow.TailL : Glow.TailR }); b.geo(rbox(0.09, 0.09, 0.03, 0.01), at(s * 1.07, 1.3, -2.64), { c: 0xd9d6cf, r: 0.3, cc: 1, glow: s > 0 ? Glow.RevL : Glow.RevR });
    // exhausts and stowage
    b.geo(cyl(0.085, 0.085, 0.62, 14), at(s * 1.22, 1.62, -2.15, Math.PI / 2), { c: 0x54402f, r: 0.75, m: 0.5 }); b.geo(cyl(0.05, 0.05, 0.16, 12), at(s * 1.22, 1.66, -2.52, Math.PI / 2 - 0.5), DARK);
    b.geo(rbox(0.36, 0.17, 0.8, 0.03), at(s * 1.24, 1.61, 0.75), { ...PAINT, cc: 0.8 }); b.geo(rbox(0.38, 0.03, 0.05, 0.01), at(s * 1.24, 1.7, 0.55), STEEL); b.geo(rbox(0.38, 0.03, 0.05, 0.01), at(s * 1.24, 1.7, 0.95), STEEL);
  }
  // front: slogan on the lower plate, checks and wide stripes on the glacis
  const g = Math.atan2(0.34, 0.94), gy = Math.sin(g), gz = Math.cos(g); decal(b, [0, 1.355, 2.19], [0.92, 0, 0], [0, gy * 0.42, -gz * 0.42], TREG.wood); decal(b, [0, 0.99, 2.545], [0.86, 0, 0], [0, 0.115, 0.022], TREG.front);
  b.geo(rbox(0.5, 0.05, 0.34, 0.02), at(0.42, 1.55, 1.45), { ...PAINT, cc: 0.8 }); for (const x of [0.3, 0.54]) b.geo(rbox(0.16, 0.06, 0.05, 0.01), at(x, 1.585, 1.64), DARK);
  // engine deck
  b.geo(rbox(1.7, 0.05, 1.05, 0.02), at(0, 1.54, -2.02), { c: 0x232425, r: 0.7 }); for (let i = 0; i < 9; i++) b.geo(rbox(1.56, 0.03, 0.035, 0.008), at(0, 1.575, -1.6 - i * 0.105, 0.5), IRON);
  // back
  decal(b, [0, 1.325, -2.62], [-0.86, 0, 0], [0, 0.164, 0], TREG.rear); decal(b, [0, 0.86, -2.475], [-0.25, 0, 0], [0, 0.122, -0.02], REG.plate0, { c: 0xffffff, r: 0.5 });
  return b;
}

function turret(): Buf {
  const b = new Buf(); const O = mirror([[0.42, 1.2], [1.0, 0.72], [1.14, -0.5], [0.94, -1.28]]), sc = (k: number, d = 0) => O.map(p => [p[0] * k, p[1] * k + d] as V2);
  b.geo(cyl(0.93, 0.95, 0.08, 32), at(0, 0.03, 0), DARK); loft(b, [{ o: sc(0.9), y: 0.06 }, { o: O, y: 0.2 }, { o: sc(0.88, -0.03), y: 0.64 }, { o: sc(0.84, -0.03), y: 0.67 }], PAINT);
  // side artwork lies on the slanted cheeks
  for (const s of [1, -1]) { const a = O[1], c = O[2], mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2, k = 0.94; const dx = (c[0] - a[0]) / 2 * 0.95, dz = (c[1] - a[1]) / 2 * 0.95; decal(b, [s * mx * k, 0.42, mz * k - 0.015], s > 0 ? [dx * k, 0, dz * k] : [dx * k, 0, -dz * k], [-s * mx * 0.056, 0.2, 0], s > 0 ? TREG.turL : TREG.turR); }
  decal(b, [0, 0.42, -1.235], [-0.8, 0, 0], [0, 0.1, 0.035], TREG.check);
  // glowing slice on two rails, commander's hatch with the driver looking out, loader's hatch
  for (const z of [-0.12, 0.12]) b.geo(rbox(0.9, 0.03, 0.05, 0.01), at(0, 0.69, -0.72 + z), STEEL); const q = new Buf(); signBox(q, 0, 0); for (let i = 0; i < q.pos.length; i += 3) { q.pos[i] *= 1.35; q.pos[i + 1] = q.pos[i + 1] * 1.35 + 0.7; q.pos[i + 2] = q.pos[i + 2] * 1.35 - 0.72; } b.merge(q);
  b.geo(cyl(0.33, 0.35, 0.1, 24, true), at(0.42, 0.71, -0.02), IRON); b.geo(cyl(0.3, 0.3, 0.01, 24), at(0.42, 0.68, -0.02), DARK); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283 + 0.2; b.geo(rbox(0.12, 0.07, 0.04, 0.01), at(0.42 + Math.sin(a) * 0.34, 0.76, -0.02 + Math.cos(a) * 0.34, 0, a), DARK); } b.geo(cyl(0.29, 0.29, 0.035, 24), at(0.42, 0.98, -0.36, Math.PI / 2 - 0.2), PAINT);
  bakeDriver(b, at(0.42, 0.02, -0.02)); b.geo(cyl(0.3, 0.32, 0.05, 24), at(-0.45, 0.69, 0.02), { ...PAINT, cc: 0.8 }); b.geo(tube([[-0.55, 0.72, 0.1], [-0.55, 0.78, 0.1], [-0.35, 0.78, 0.1], [-0.35, 0.72, 0.1]], 0.012, 6, 10), null, STEEL);
  // hot bag rack: boxes strapped on at the back
  b.geo(rbox(1.5, 0.04, 0.5, 0.01), at(0, 0.2, -1.5), IRON); for (const x of [-0.72, 0, 0.72]) b.geo(tube([[x, 0.2, -1.24], [x, 0.2, -1.74], [x, 0.5, -1.74]], 0.016, 6, 8), null, IRON); b.geo(tube([[-0.72, 0.5, -1.74], [0.72, 0.5, -1.74]], 0.016, 6, 2), null, IRON);
  [[-0.47, 6, 0.05], [0, 7, -0.08], [0.47, 5, 0.03]].forEach(([x, n, a]) => { for (let i = 0; i < n; i++) pizzaBox(b, at(x + Math.sin(i * 2.1 + x) * 0.012, 0.25 + i * 0.054, -1.49 + Math.cos(i * 1.7) * 0.01, 0, a + Math.sin(i * 3.3) * 0.05)); });
  // whip aerial with a pennant
  b.geo(tube([[-0.75, 0.66, -0.85], [-0.77, 1.3, -0.9], [-0.83, 2.0, -1.0]], 0.008, 5, 10), null, BLACK); { const n: V3 = [1, 0, 0], v = (y: number, z: number, s: Style) => [b.v([-0.822, y, z], n, s), b.v([-0.826, y, z], [-1, 0, 0], s)]; const s = CREAM, a = v(1.98, -1.0, s), c = v(1.74, -0.97, s), d = v(1.85, -1.42, s); b.tri(a[0], c[0], d[0]); b.tri(a[1], d[1], c[1]); }
  return b;
}

function gun(): Buf {
  const b = new Buf(), z0 = 0.12, M = MOUNT.muzzle; b.geo(rbox(0.62, 0.42, 0.34, 0.08), at(0, 0, 0.02), PAINT); b.geo(cyl(0.13, 0.17, 0.3, 24), at(0, 0, 0.3, Math.PI / 2), IRON);
  const L = M - z0 - 0.42; b.geo(cyl(0.072, 0.095, L, 24), at(0, 0, z0 + 0.1 + L / 2, Math.PI / 2), PAINT); for (const [t, w, s] of [[0.3, 0.06, GOLD], [0.38, 0.2, CREAM], [0.52, 0.06, GOLD], [0.72, 0.05, CREAM], [0.79, 0.05, CREAM], [0.86, 0.05, CREAM]] as [number, number, Style][]) { const r = 0.1 - t * 0.023; b.geo(cyl(r, r, w, 24), at(0, 0, z0 + 0.1 + L * t, Math.PI / 2), s); }
  b.geo(cyl(0.125, 0.125, 0.3, 24), at(0, 0, z0 + 0.1 + L * 0.6, Math.PI / 2), PAINT); b.geo(latheX([[0.045, 0], [0.12, 0], [0.125, 0.02], [0.125, 0.13], [0.085, 0.15], [0.085, 0.2], [0.125, 0.22], [0.125, 0.34], [0.05, 0.36], [0.05, 0.1]], 24), at(0, 0, M - 0.36, 0, -Math.PI / 2, 0), IRON); return b;
}

/** Road wheel lying across x, outer face towards +x. Every one is a pizza. */
function roadWheel(r: number, face: number): Buf {
  const b = new Buf(), w = 0.17; b.geo(latheX([[r - 0.07, -w], [r - 0.01, -w], [r, -w + 0.02], [r, w - 0.02], [r - 0.01, w], [r - 0.07, w]], 28), null, RUBBER); b.geo(latheX([[0.06, -w + 0.02], [r - 0.07, -w + 0.02]], 20), null, DARK);
  b.geo(latheX([[r - 0.06, w - 0.02], [r - 0.065, w + 0.018], [r - 0.09, w + 0.03], [r - 0.115, w + 0.012], [r - 0.12, w - 0.015]], 28), null, { c: 0xb9702c, r: 0.6 });
  const n = 28, R = r - 0.115, c = b.v([w - 0.005, 0, 0], [1, 0, 0], ART, ruv(TREG.pizza, 0.5, 0.5)), o: number[] = []; for (let i = 0; i < n; i++) { const a = i / n * 6.2832; o.push(b.v([w - 0.005, Math.cos(a) * R, Math.sin(a) * R], [1, 0, 0], ART, ruv(TREG.pizza, 0.5 + Math.sin(a) * face, 0.5 - Math.cos(a) * face))); } for (let i = 0; i < n; i++) b.tri(c, o[i], o[(i + 1) % n]);
  b.geo(cyl(0.055, 0.07, 0.05, 16), at(w + 0.015, 0, 0, 0, 0, -Math.PI / 2), STEEL); return b;
}
function toothed(r: number, teeth: number): Buf {
  const b = new Buf(); for (const x of [-0.14, 0.14]) { b.geo(cyl(r - 0.03, r - 0.03, 0.05, 30), at(x, 0, 0, 0, 0, -Math.PI / 2), IRON); for (let i = 0; i < teeth; i++) { const a = i / teeth * 6.2832; b.geo(new THREE.BoxGeometry(0.05, 0.075, 0.07), at(x, Math.cos(a) * (r - 0.005), Math.sin(a) * (r - 0.005), a), WORN); } }
  b.geo(cyl(0.12, 0.12, 0.4, 16), at(0, 0, 0, 0, 0, -Math.PI / 2), IRON); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.2832; b.geo(cyl(0.05, 0.05, 0.012, 10), at(0.17, Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, 0, 0, -Math.PI / 2), CREAM); } b.geo(cyl(0.07, 0.09, 0.08, 14), at(0.2, 0, 0, 0, 0, -Math.PI / 2), PAINT); return b;
}
function link(pitch: number): Buf {
  const b = new Buf(), B = (w: number, h: number, d: number, x: number, y: number, z: number, s: Style) => b.geo(new THREE.BoxGeometry(w, h, d), at(x, y, z), s); const w = GEAR.width;
  B(w - 0.06, 0.035, pitch * 0.86, 0, 0, 0, IRON); for (const s of [1, -1]) { B(w * 0.4, 0.03, pitch * 0.6, s * w * 0.22, 0.03, 0, RUBBER); B(0.035, 0.05, pitch * 0.95, s * (w / 2 - 0.018), 0, pitch * 0.5, WORN); } B(0.05, 0.08, pitch * 0.42, 0, -0.055, 0, WORN); return b;
}

/** Belt around circles visited clockwise as seen from +x with z to the right: the direction in which the links travel when driving forward. */
class Belt {
  private c: { z: number; y: number; r: number; wrap: boolean }[]; private pz = new Float32Array(200); private py = new Float32Array(200); private ps = new Float32Array(200); private n = 0; length = 0;
  constructor() { const T = GEAR.belt / 2, k = (g: V3, wrap: boolean) => ({ z: g[0], y: g[1], r: g[2] + T, wrap }); this.c = [k(GEAR.idler, true), ...[...GEAR.wheels].reverse().map(z => k([z, GEAR.hub, GEAR.r], false)), k(GEAR.sprocket, true), ...GEAR.rollers.map(r => k(r, false))]; this.update(() => 0); }
  /** lift(i) = how far road wheel i (rear to front) has moved up. */
  update(lift: (i: number) => number) {
    const C = this.c, W = GEAR.wheels.length, N = C.length; for (let i = 0; i < W; i++) C[1 + i].y = GEAR.hub + lift(W - 1 - i); this.n = 0; this.length = 0;
    const nz: number[] = [], ny: number[] = []; for (let i = 0; i < N; i++) { const a = C[i], b = C[(i + 1) % N], dz = b.z - a.z, dy = b.y - a.y, D = Math.hypot(dz, dy), e = dz / D, f = dy / D, q = (a.r - b.r) / D, p = Math.sqrt(Math.max(0, 1 - q * q)); nz.push(q * e - p * f); ny.push(q * f + p * e); }
    for (let i = 0; i < N; i++) {
      const j = (i + N - 1) % N, a = C[i], t0 = Math.atan2(ny[j], nz[j]); let d = t0 - Math.atan2(ny[i], nz[i]); d = Math.atan2(Math.sin(d), Math.cos(d)); if (a.wrap && d < 0) d += Math.PI * 2; const k = d <= 0.02 ? 0 : Math.ceil(d / 0.22);
      for (let q = 0; q <= k; q++) { const t = k ? t0 - d * q / k : t0 - d / 2; this.add(a.z + Math.cos(t) * a.r, a.y + Math.sin(t) * a.r); }
      if (i > W) { const b = C[(i + 1) % N], z0 = a.z + nz[i] * a.r, y0 = a.y + ny[i] * a.r, z1 = b.z + nz[i] * b.r, y1 = b.y + ny[i] * b.r; for (let q = 1; q < 5; q++) { const t = q / 5; this.add(z0 + (z1 - z0) * t, y0 + (y1 - y0) * t - 0.03 * 4 * t * (1 - t)); } } // slack on the return run
    }
    this.add(this.pz[0], this.py[0]);
  }
  private add(z: number, y: number) { const n = this.n; if (n) this.length += Math.hypot(z - this.pz[n - 1], y - this.py[n - 1]); this.pz[n] = z; this.py[n] = y; this.ps[n] = this.length; this.n++; }
  /** Write the matrices of all links, the first one at distance s along the belt. */
  place(out: Float32Array, o: number, count: number, x: number, s: number) {
    const L = this.length, p = L / count; let i = 1; s = ((s % p) + p) % p; const at = (u: number) => { if (u >= L) { u -= L; i = 1; } while (i < this.n - 1 && this.ps[i] < u) i++; const t = (u - this.ps[i - 1]) / (this.ps[i] - this.ps[i - 1] || 1); az = this.pz[i - 1] + (this.pz[i] - this.pz[i - 1]) * t; ay = this.py[i - 1] + (this.py[i] - this.py[i - 1]) * t; }; let az = 0, ay = 0; at(s); let bz = az, by = ay;
    for (let k = 0; k < count; k++) { const z = bz, y = by; at(s + (k + 1) * p); bz = az; by = ay; const dz = bz - z, dy = by - y, l = Math.hypot(dz, dy) || 1, uz = dz / l, uy = dy / l; const m = o + k * 16; out[m] = 1; out[m + 1] = out[m + 2] = out[m + 3] = out[m + 4] = 0; out[m + 5] = uz; out[m + 6] = -uy; out[m + 7] = 0; out[m + 8] = 0; out[m + 9] = uy; out[m + 10] = uz; out[m + 11] = 0; out[m + 12] = x; out[m + 13] = (y + by) / 2; out[m + 14] = (z + bz) / 2; out[m + 15] = 1; }
  }
}

export class TankModel {
  readonly group = new THREE.Group(); readonly turret = new THREE.Group(); readonly gun = new THREE.Group(); readonly materials: THREE.Material[];
  readonly spec: VehicleSpec = { wheelBase: 3.12, track: GEAR.half * 2, wheelRadius: GEAR.hub, wheelWidth: GEAR.width, hubY: GEAR.hub, length: 5.4, width: 2.94, height: 2.25, hulls: [
    [[-2.6, 1.12], [2.6, 1.12], [2.62, 1.2], [1.72, 1.52], [-2.6, 1.52]].flatMap(([z, y]) => [[1.45, y, z], [-1.45, y, z]] as V3[]), [[-2.5, 1.12], [-2.3, 0.6], [-1.9, 0.46], [1.5, 0.46], [2.4, 0.86], [2.55, 1.12]].flatMap(([z, y]) => [[1.4, y, z], [-1.4, y, z]] as V3[]), [[1.0, 0.85], [1.05, -0.7], [0.8, -1.7], [0.4, 1.1]].flatMap(([x, z]) => [1, -1].flatMap(s => [[s * x, 1.5, z], [s * x * 0.88, 2.2, z * 0.9 - 0.1]] as V3[]))] };
  private paint = carMaterial(TOMATO, 0.4); private metal = carMaterial(TOMATO, 0); private bodies: THREE.Mesh[] = []; private belts = [new Belt(), new Belt()]; private count: number; private links: THREE.InstancedMesh; private road: THREE.InstancedMesh; private drive: THREE.InstancedMesh; private idle: THREE.InstancedMesh; private kick = 0;

  constructor() {
    this.materials = [this.paint, this.metal]; const add = (b: Buf, to: THREE.Object3D) => { const g = geometry(b), m = new THREE.Mesh(g, this.paint); m.receiveShadow = true; const c = new THREE.Mesh(reindex(g, coarse(g, 0.09)), this.paint); c.castShadow = true; c.layers.set(CASTER_LAYER); m.add(c); this.bodies.push(m); to.add(m); };
    add(hull(), this.group); add(turret(), this.turret); add(gun(), this.gun); this.turret.position.set(...MOUNT.ring); this.gun.position.set(...MOUNT.gun); this.turret.add(this.gun); this.group.add(this.turret); this.group.name = 'tank';
    const L = this.belts[0].length; this.count = Math.round(L / 0.15); const inst = (b: Buf, n: number, dirt: number) => { const m = new THREE.InstancedMesh(geometry(b, dirt), this.metal, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.receiveShadow = true; this.group.add(m); return m; };
    this.links = inst(link(L / this.count), this.count * 2, 0.45); this.road = inst(roadWheel(GEAR.r, 0.47), 10, 0.12); this.drive = inst(toothed(GEAR.sprocket[2], 13), 2, 0.2); this.idle = inst(roadWheel(GEAR.idler[2], 0.47), 2, 0.12);
    // The belts cast the shadow of one solid block each.
    const b = new Buf(); for (const s of [1, -1]) across(b, [[-2.4, 0.5], [-1.7, 0.03], [1.7, 0.03], [2.4, 0.5], [2.55, 0.8], [2.3, 1.08], [-2.3, 1.08], [-2.58, 0.8]], s * GEAR.half, GEAR.width, BLACK, 0); const c = new THREE.Mesh(geometry(b), this.metal); c.castShadow = true; c.layers.set(CASTER_LAYER); this.group.add(c); this.setLights(false, false); void NOUV;
    this.pose(null, 0, 0, 0, 0);
  }
  crisp(on: boolean) { for (const m of this.bodies) { m.castShadow = on; m.children[0].visible = !on; } }
  setLights(brake: boolean, reverse: boolean) { const u = this.paint.car.uGlow.value; u[Glow.HeadL] = u[Glow.HeadR] = 7; u[Glow.TailL] = u[Glow.TailR] = brake ? 3.6 : 0.7; u[Glow.RevL] = u[Glow.RevR] = reverse ? 2.4 : 0; u[Glow.Sign] = 1.05; u[Glow.Amber] = 0.03; }
  /** The barrel jumps back. */
  recoil() { this.kick = 1; }
  private static M = new THREE.Matrix4(); private static Q = new THREE.Quaternion(); private static X = new THREE.Vector3(1, 0, 0); private static P = new THREE.Vector3(); private static ONE = new THREE.Vector3(1, 1, 1); private static FLIP = new THREE.Quaternion(0, 1, 0, 0);
  /** Everything that moves: belts and wheels by the distance each track has run, turret and gun by where they point. */
  pose(t: Tank | null, a: number, yaw: number, pitch: number, dt: number) {
    const { M, Q, X, P, ONE, FLIP } = TankModel; const N = GEAR.wheels.length; const put = (m: THREE.InstancedMesh, i: number, side: number, y: number, z: number, ang: number) => { Q.setFromAxisAngle(X, ang); if (side) Q.multiply(FLIP); m.setMatrixAt(i, M.compose(P.set((side ? -1 : 1) * GEAR.half, y, z), Q, ONE)); };
    for (let s = 0; s < 2; s++) {
      const run = t ? t.run(s, a) : 0, lift = (i: number) => t ? t.lift(s * N + i, a) : 0; this.belts[s].update(lift); this.belts[s].place(this.links.instanceMatrix.array as Float32Array, s * this.count * 16, this.count, (s ? -1 : 1) * GEAR.half, run);
      for (let i = 0; i < N; i++) put(this.road, s * N + i, s, GEAR.hub + lift(i), GEAR.wheels[i], run / GEAR.hub + i * 0.7); put(this.drive, s, s, GEAR.sprocket[1], GEAR.sprocket[0], run / (GEAR.sprocket[2] + GEAR.belt / 2)); put(this.idle, s, s, GEAR.idler[1], GEAR.idler[0], run / (GEAR.idler[2] + GEAR.belt / 2));
    }
    for (const m of [this.links, this.road, this.drive, this.idle]) m.instanceMatrix.needsUpdate = true;
    this.turret.rotation.y = yaw; this.gun.rotation.x = -pitch; this.kick *= Math.exp(-dt * 6); this.gun.position.z = MOUNT.gun[2] - 0.34 * this.kick;
  }
}
