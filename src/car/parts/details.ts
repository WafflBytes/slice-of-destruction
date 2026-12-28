/** Everything on the delivery car that is not sheet metal: lamps, grille, mirrors, roof sign, engine bay, cabin. */
import * as THREE from 'three';
import type { V2, V3 } from '../../core/math.ts';
import { REG, type Region, ruv, TOMATO } from './atlas.ts';
import { at, ball, Buf, cyl, extrude, latheX, rbox, rounded, type Style, tube } from './geo.ts';
import { Glow } from './paint.ts';
import { BLACK, CHROME, DARK, GLOSS, PAINT, PLASTIC, RUBBER, type Shell, STEEL } from './shell.ts';
import { clamp, emit, type Sdf, sdBox } from './surface.ts';

/** split every interval so that thin decals are not missed between grid lines */
const fine = (v: number[], k = 6) => v.flatMap((a, i) => i === v.length - 1 ? [a] : Array.from({ length: k }, (_, j) => a + (v[i + 1] - a) * j / k));
const RED: Style = { c: TOMATO, r: 0.4, cc: 1 }, PI = Math.PI;
/** latheX points along +X; turn it to face +Z */
const faceZ = (x: number, y: number, z: number, back = false) => at(x, y, z, 0, back ? PI / 2 : -PI / 2, 0);

export function heroDetails(sh: Shell) {
  const { s } = sh, body = sh.part('body'), bf = sh.part('bumperF'), br = sh.part('bumperR');
  const patch = (b: Buf, f: Sdf, st: Style, off: number, rear = false, v0 = 0.8, v1 = s.bumper) => emit(b, sh.ring, { U: sh.Uring.filter(u => rear ? u > 3.9 : u < 2.1), V: fine(sh.V(v0, v1)), clip: [p => f(p[0], p[1])], style: st, off, flange: Math.min(off, 0.02) });
  // ---- face: black panel, slats, red surround, four round lamps ----
  const [gw, gy, gh] = s.grille!; const rim = rounded([[-gw, gy - gh], [gw, gy - gh], [gw, gy + gh], [-gw, gy + gh]], s.grille![3], 5);
  const pts: V3[] = []; for (let i = 0; i < rim.length; i++) { const a = rim[i], b = rim[(i + 1) % rim.length]; const k = Math.max(1, Math.round(Math.abs(b[0] - a[0]) / 0.08)); for (let j = 0; j < k; j++) { const x = a[0] + (b[0] - a[0]) * j / k, y = a[1] + (b[1] - a[1]) * j / k; pts.push([x, y, sh.frontZ(Math.abs(x), y) - 0.002]); } }
  body.geo(tube(pts, 0.0065, 6, 150, true), null, { c: 0xc8180c, r: 0.35, cc: 1 });
  const back = 0.055; for (let i = 0; i < 12; i++) { const x0 = -gw + i * gw / 6, x1 = x0 + gw / 6, xm = (x0 + x1) / 2, z0 = sh.frontZ(Math.abs(x0) + 1e-3, gy) - back, z1 = sh.frontZ(Math.abs(x1) + 1e-3, gy) - back; body.geo(rbox(gw / 6 + 0.012, gh * 2 + 0.05, 0.01, 0.002), at(xm, gy, (z0 + z1) / 2, 0, -Math.atan2(z1 - z0, x1 - x0), 0), { ...DARK, c: 0x080808 }); }
  for (let k = 0; k < 6; k++) { const y = gy - gh + (k + 0.5) * gh / 3; const p: V3[] = []; const X: number[] = [], holes = [[0.5, 0.086], [0.303, 0.064]].map(([c, r]) => { const h = Math.sqrt(Math.max(0, r * r - (y - gy) ** 2)); return [c - h, c + h]; }); let run: V3[] = []; const end = () => { if (run.length > 1) body.geo(tube(run, 0.011, 4, Math.max(2, run.length)), null, { c: 0x1e1f21, r: 0.5 }); run = []; };
    for (let i = -60; i <= 60; i++) X.push(i / 60 * (gw - 0.012)); void p; for (const [i, x] of X.entries()) { const a = Math.abs(x); if (holes.some(h => a > h[0] && a < h[1])) { end(); continue; } const edge = i === 0 || i === X.length - 1 || holes.some(h => Math.abs(a - h[0]) < 0.011 || Math.abs(a - h[1]) < 0.011); if (edge || i % 8 === 4) run.push([x, y, sh.frontZ(a + 1e-3, y) - 0.026]); } end(); }
  const lamp = (x: number, y: number, r: number, name: string, glow: Glow) => {
    const z = sh.frontZ(Math.abs(x), y) - 0.012; const M = (dz = 0) => faceZ(x, y, z + dz);
    body.geo(latheX([[r + 0.012, -0.04], [r + 0.013, 0.004], [r + 0.008, 0.013], [r, 0.014], [r - 0.004, 0.006], [r - 0.006, -0.01]], 36), M(), CHROME);
    const bowl: V2[] = [[r - 0.004, 0], [r * 0.86, -0.02], [r * 0.6, -0.042], [r * 0.3, -0.055], [0.012, -0.058]]; body.geo(latheX(bowl, 36), M(), { c: 0xffffff, r: 0.14, m: 0.75, glow }, l => ruv(REG.flute, clamp(l[2] / (2 * r) + 0.5), clamp(0.5 - l[1] / (2 * r))));
    body.geo(cyl(0.011, 0.014, 0.026, 12), at(x, y, z - 0.04, PI / 2), { c: 0xf4f1e6, r: 0.2, glow }); body.geo(ball(0.013, 10, 8), at(x, y, z - 0.026), CHROME);
    const g = sh.pane(name, 'body'), n = 28, dome: V2[] = [[r - 0.002, 0.004], [r * 0.85, 0.014], [r * 0.6, 0.022], [r * 0.3, 0.027], [0.001, 0.0285]]; g.geo(latheX(dome, n), M(), (p) => ({ c: 0xe3ebee, r: clamp((r - Math.hypot(p[0] - x, p[1] - y)) / 0.25), cc: 0.1 }), l => [0.5 + l[2] / 0.3, 0.5 + l[1] / 0.3]);
  };
  lamp(0.5, gy, 0.079, 'lampL', Glow.HeadL); lamp(-0.5, gy, 0.079, 'lampR', Glow.HeadR); lamp(0.303, gy, 0.057, 'lampL', Glow.HeadL); lamp(-0.303, gy, 0.057, 'lampR', Glow.HeadR);
  { // slice badge
    const z = sh.frontZ(0, gy) - 0.006, m = at(0, gy, z, 0, 0, 0); body.geo(extrude(rounded([[-0.05, 0.042], [0, -0.058], [0.05, 0.042]], 0.008, 2), 0.016, 0.004), m, { c: 0xf2b33a, r: 0.35, cc: 1 }); body.geo(tube([[-0.052, 0.04, 0.004], [0, 0.056, 0.004], [0.052, 0.04, 0.004]], 0.011, 8, 10), m, { c: 0xb0661f, r: 0.5 }); for (const [x, y] of [[-0.018, 0.018], [0.018, 0.014], [0, -0.016]]) body.geo(cyl(0.0095, 0.0095, 0.008, 12), at(x, gy + y, z + 0.007, PI / 2), RED); }
  // ---- bumpers ----
  const redline = { c: 0xc8180c, r: 0.4, cc: 0.8 }; patch(bf, (_x, y) => Math.abs(y - 0.433) - 0.006, redline, 0.0065); patch(br, (_x, y) => Math.abs(y - 0.465) - 0.006, redline, 0.0065, true);
  patch(bf, sdBox(0, 0.29, 0.3, 0.032, 0.02), { ...DARK, c: 0x050505 }, 0.0015); for (const y of [0.275, 0.29, 0.305]) patch(bf, sdBox(0, y, 0.29, 0.003, 0.002), { c: 0x2b2c2e, r: 0.5 }, 0.006);
  for (const sd of [1, -1]) {
    const fz = sh.frontZ(0.43, 0.3), m = faceZ(sd * 0.43, 0.302, fz + 0.004); bf.geo(latheX([[0.05, -0.03], [0.05, 0.012], [0.043, 0.014], [0.041, 0.002]], 24), m, BLACK); bf.geo(latheX([[0.042, 0.004], [0.03, 0.011], [0.001, 0.015]], 20), m, { c: 0xe8b21c, r: 0.12, cc: 1 }); // rally-yellow fogs
  }
  for (const [b, y, r] of [[bf, 0.395, false], [br, 0.42, true]] as const) emit(b, sh.ring, { U: sh.Uring.filter(u => r ? u > 3.9 : u < 2.1), V: fine(sh.V(0.8, s.bumper)), clip: [p => Math.max(Math.abs(p[1] - y) - 0.019, 0.625 - p[0], r ? p[2] - (s.R + 0.24) : s.F - 0.3 - p[2])], style: { c: r ? 0xa01208 : 0xd9660a, r: 0.2, cc: 1 }, off: 0.007, flange: 0.007 });
  { const p: V3[] = []; for (let i = -9; i <= 9; i++) { const u = Math.abs(i) / 9 * 1.55; const q = sh.ring.P(u, 1); p.push([Math.sign(i) * (q[0] - 0.004), 0.216, q[2] - 0.002]); } const g = tube(p, 0.016, 6, 36); bf.geo(g, null, { c: 0x141415, r: 0.5 }); }
  // ---- exhaust ----
  for (const x of [-0.42, -0.486]) { // burnished twin tips with a sooty bore, tucked under the lip and joined to the silencer
    const y = 0.222, z = s.R + 0.012, m = faceZ(x, y, z, true); body.geo(latheX([[0.026, -0.17], [0.0275, 0], [0.0255, 0.003]], 18), m, { c: 0x8a857e, r: 0.36, m: 0.9, flex: 0.35 }); body.geo(latheX([[0.0255, 0.003], [0.0235, -0.004], [0.0225, -0.05], [0.001, -0.052]], 18), m, { c: 0x0c0a09, r: 0.95, flex: 0.35 });
  }
  body.geo(tube([[-0.453, 0.222, s.R + 0.16], [-0.44, 0.215, s.R + 0.26], [-0.36, 0.205, s.R + 0.36]], 0.03, 8, 8), null, { ...STEEL, flex: 0.35 });
  // ---- mirrors ----
  for (const sd of [1, -1] as const) {
    const m = sh.part(sd > 0 ? 'mirrorL' : 'mirrorR'), c: V3 = [sd * 0.868, 1.005, 0.6]; const g = rbox(0.17, 0.115, 0.1, 0.045); const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const z = P.getZ(i); if (z > 0) { P.setX(i, P.getX(i) * (1 - z * 3)); P.setY(i, P.getY(i) * (1 - z * 3)); } } g.computeVertexNormals();
    m.geo(g, at(c[0], c[1], c[2], 0, sd * 0.12), BLACK); m.geo(rbox(0.1, 0.045, 0.045, 0.015), at(sd * 0.785, 0.972, 0.6, 0, 0, sd * 0.25), BLACK); m.geo(rbox(0.128, 0.078, 0.006, 0.002), at(c[0], c[1], c[2] - 0.0485, 0, sd * 0.12), { c: 0xdfe6ea, r: 0.03, m: 1 });
    const tri = extrude([[0.545, 0.95], [0.72, 0.95], [0.545, 1.06]], 0.02, 0.004); const q = new THREE.Matrix4().makeRotationY(-PI / 2); q.setPosition(sd * 0.742, 0, 0); void tri; void q; tri.dispose();
  }
  // ---- wipers, antenna, handles, badges ----
  const wiper = (b: Buf, a: V3, e: V3, n: V3) => { b.geo(tube([a, [(a[0] + e[0]) / 2 + n[0] * 0.022, (a[1] + e[1]) / 2 + n[1] * 0.022, (a[2] + e[2]) / 2 + n[2] * 0.022], e], 0.005, 5, 8), null, BLACK); b.geo(ball(0.014, 8, 6), at(...a), BLACK); };
  for (const x of [0.42, -0.12]) { const f = (u: number, v: number): V3 => { const p = sh.house.P(u, v); return [p[0], p[1], p[2]]; }; const W = 0.6; const A = f(clamp(Math.abs(x) / W, 0, 1), 0.02), B = f(clamp(Math.abs(x - 0.44) / W, 0, 1), 0.12); const n: V3 = [0, 0.75, 0.66]; const a: V3 = [x, A[1] + 0.012, A[2] + 0.018], e: V3 = [x - 0.44, B[1] + 0.012, B[2] + 0.012]; wiper(body, a, e, n); body.geo(tube([[a[0] - 0.03, a[1] + 0.012, a[2] + 0.005], [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2 + 0.004, (a[2] + e[2]) / 2 + 0.004 ], [e[0] - 0.02, e[1] + 0.004, e[2]]], 0.0045, 4, 6), null, RUBBER); }
  const hat = sh.part('hatch'); const decal = (r: Region, x: number, y: number, w: number, h: number) => emit(hat, sh.ring, { U: sh.Uring.filter(u => u > 4.5), V: sh.V(s.bumper, sh.n), clip: [p => Math.max(Math.abs(p[0] - Math.abs(x)) - w / 2, Math.abs(p[1] - y) - h / 2)], style: { c: 0xffffff, r: 0.42, cc: 1 }, off: 0.0032, sides: [x > 0 ? 1 : -1], uv: p => ruv(r, 0.5 - (p[0] - x) / w, 0.5 - (p[1] - y) / h) }); { const p = sh.house.P(6, 0.1), q = sh.house.P(5.35, 0.17); wiper(hat, [0.0, p[1], p[2] - 0.02], [q[0], q[1], q[2] - 0.015], [0, 0.5, -0.85]); }
  { const z = sh.rearZ(0.05, 0.62); hat.geo(rbox(0.17, 0.034, 0.02, 0.008), at(0, 0.61, z - 0.006, -0.05), BLACK); decal(REG.script, 0.37, 0.795, 0.33, 0.102); decal(REG.sticker, -0.41, 0.605, 0.27, 0.064); }
  body.geo(tube([[0.56, 0.885, 0.98], [0.565, 1.1, 0.93], [0.57, 1.55, 0.8]], 0.0028, 4, 8), null, BLACK); body.geo(cyl(0.01, 0.014, 0.03, 8), at(0.56, 0.885, 0.98), BLACK);
  roofSign(sh); engineBay(sh); cabin(sh);
}

function roofSign(sh: Shell) {
  const body = sh.part('body'), Z = -0.28; const alu: Style = { c: 0xb9bcbf, r: 0.35, m: 0.9 };
  for (const z of [Z + 0.2, Z - 0.2]) { const y = sh.RH(0.56, z) + 0.045; body.geo(rbox(1.16, 0.022, 0.035, 0.008), at(0, 1.462, z), alu); for (const sd of [1, -1]) { body.geo(rbox(0.05, 0.07, 0.05, 0.012), at(sd * 0.555, y - 0.012, z), BLACK); } }
  signBox(sh.part('sign'), 1.47, Z);
}
/** The illuminated pizza slice, standing at height Y. */
export function signBox(b: Buf, Y: number, Z: number) {
  b.geo(rbox(0.8, 0.026, 0.3, 0.01), at(0, Y + 0.02, Z), BLACK);
  // body of the lightbox: rounded triangle, thicker at the foot
  const o = rounded([[-0.435, 0.07], [0.435, 0.07], [0.4, 0.2], [0.045, 0.51], [-0.045, 0.51], [-0.4, 0.2]], [0.05, 0.05, 0.12, 0.05, 0.05, 0.12], 6); const T = (y: number) => 0.105 - y * 0.085; const N = o.length, cy = 0.21; const inset = (p: V2, k: number): V2 => { const dx = -p[0], dy = cy - p[1], l = Math.hypot(dx, dy); return [p[0] + dx / l * k, p[1] + dy / l * k]; };
  const rings: [number, number][] = [[0, 0], [0, 1], [0.012, 1.13], [0.028, 1.13], [0.034, 1.04]]; const rs: Style = { c: 0xb0170b, r: 0.35, cc: 1 };
  for (const sd of [1, -1]) {
    const id = rings.map(([k, t]) => o.map((p, i) => { const q = inset(p, k), a = o[(i + 1) % N], c = o[(i + N - 1) % N]; let nx = a[1] - c[1], ny = -(a[0] - c[0]); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; const w = k === 0 && t < 1.05 ? 0.15 : k < 0.02 ? 0.75 : k < 0.03 ? 0.95 : -0.2; const m = Math.sqrt(1 - Math.min(1, w * w)); return b.v([q[0], Y + q[1], Z + sd * T(q[1]) * t], [nx * m * (w < 0 ? -1 : 1), ny * m * (w < 0 ? -1 : 1), sd * Math.abs(w)], rs); }));
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N; if (sd > 0) b.quad(id[j][i], id[j][k], id[j + 1][k], id[j + 1][i]); else b.quad(id[j][i], id[j + 1][i], id[j + 1][k], id[j][k]); }
    // glowing face, slightly domed
    const L = [0.034, 0.12, 0.2], fs: Style = { c: 0xffffff, r: 0.45, cc: 0.25, glow: Glow.Sign }; const uv = (p: V2): V2 => ruv(REG.sign, clamp(sd * p[0] / 0.88 + 0.5), clamp(1 - (p[1] - 0.06) / 0.46)); const zf = (p: V2, k: number) => Z + sd * (T(p[1]) * 1.06 + k * 0.05);
    const f = L.map(k => o.map(p => { const q = inset(p, k); return b.v([q[0], Y + q[1], zf(q, k)], [0, 0.08, sd], fs, uv(q)); })); const c = b.v([0, Y + cy, zf([0, cy], 0.26)], [0, 0.08, sd], fs, uv([0, cy]));
    for (let j = 0; j < 2; j++) for (let i = 0; i < N; i++) { const k = (i + 1) % N; if (sd > 0) b.quad(f[j][i], f[j][k], f[j + 1][k], f[j + 1][i]); else b.quad(f[j][i], f[j + 1][i], f[j + 1][k], f[j][k]); } for (let i = 0; i < N; i++) { const k = (i + 1) % N; if (sd > 0) b.tri(f[2][i], f[2][k], c); else b.tri(f[2][i], c, f[2][k]); }
  }
  // crust: a lumpy baked roll along the foot
  const n = 26, prof: V2[] = []; for (let i = 0; i <= n; i++) { const t = -Math.cos(i / n * PI); const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 6)), 0.5); prof.push([Math.max(0.0005, 0.074 * e * (1 + 0.05 * Math.sin(t * 17) + 0.035 * Math.sin(t * 31 + 1))), t * 0.475]); }
  const g = latheX(prof, 18); const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, P.getZ(i) * 1.75); g.computeVertexNormals(); b.geo(g, at(0, Y + 0.075, Z), (p, nn) => { const q = 0.5 + 0.5 * Math.sin(p[0] * 40 + p[2] * 23) * Math.sin(p[0] * 17 + 2); const t = clamp(0.55 + nn[1] * 0.35 + q * 0.2); return { c: mixHex(0x8a4a17, 0xd9953f, t), r: 0.55, cc: 0.25 }; });
}
export const mixHex = (a: number, b: number, t: number) => { let o = 0; for (const s of [16, 8, 0]) o |= Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t) << s; return o; };

function engineBay(sh: Shell) {
  const b = sh.part('body'), F = 0; const s = (c: number, r = 0.6, m = 0): Style => ({ c, r, m, flex: F }); const g = (geo: THREE.BufferGeometry, m: THREE.Matrix4, st: Style) => b.geo(geo, m, st);
  g(rbox(1.42, 0.5, 0.03, 0.01), at(0, 0.6, 0.9), s(0x5e0a05, 0.6)); // bulkhead in body colour
  for (const x of [0.62, -0.62]) b.geo(rbox(0.14, 0.05, 0.8, 0.02, 8), at(x, 0.655, 1.36), { ...s(0x5e0a05, 0.6), flex: 1 });
  b.geo(rbox(1.16, 0.05, 0.05, 0.012, 4), at(0, 0.7, 1.79), { ...s(0x5e0a05, 0.6), flex: 1 }); b.geo(rbox(0.7, 0.36, 0.05, 0.01, 4), at(0.08, 0.5, 1.73), { ...s(0x1a1b1c, 0.7), flex: 0.95 }); g(rbox(1.4, 0.03, 0.9, 0.01), at(0, 0.3, 1.38), s(0x0c0c0c, 1));
  g(rbox(0.62, 0.26, 0.3, 0.03), at(0.05, 0.46, 1.36), s(0x55585b, 0.6, 0.6)); g(rbox(0.52, 0.07, 0.17, 0.022), at(0.05, 0.63, 1.38), s(0xa01208, 0.4)); for (let i = 0; i < 4; i++) g(cyl(0.014, 0.014, 0.05, 8), at(-0.13 + i * 0.12, 0.675, 1.38), s(0x111111)); for (let i = 0; i < 4; i++) g(tube([[-0.13 + i * 0.12, 0.69, 1.38], [-0.15 + i * 0.1, 0.71, 1.3], [-0.28, 0.67, 1.2 + i * 0.012]], 0.0055, 5, 8), at(0, 0, 0), s(0xd9660a, 0.5));
  g(rbox(0.24, 0.19, 0.17, 0.015), at(-0.44, 0.57, 1.14), s(0x141516, 0.5)); g(cyl(0.012, 0.012, 0.03, 8), at(-0.5, 0.675, 1.14), s(0xb0b0a8, 0.4, 0.9)); g(cyl(0.012, 0.012, 0.03, 8), at(-0.38, 0.675, 1.14), s(0xc22013, 0.5));
  g(cyl(0.13, 0.13, 0.07, 24), at(0.36, 0.64, 1.16), s(0x1c1d1f, 0.45)); g(cyl(0.05, 0.05, 0.02, 14), at(0.36, 0.685, 1.16), s(0xd8d8d4, 0.3, 0.9)); g(tube([[0.3, 0.63, 1.7], [0.33, 0.66, 1.5], [0.36, 0.63, 1.28]], 0.032, 9, 14), at(0, 0, 0), s(0x151515, 0.7)); g(tube([[-0.2, 0.62, 1.7], [-0.18, 0.64, 1.6], [-0.08, 0.6, 1.5]], 0.024, 8, 10), at(0, 0, 0), s(0x151515, 0.7));
  g(rbox(0.16, 0.14, 0.12, 0.02), at(-0.48, 0.6, 1.6), s(0xdfe4dc, 0.35)); g(cyl(0.03, 0.03, 0.02, 12), at(-0.48, 0.68, 1.6), s(0x1540a0, 0.5));
}

function cabin(sh: Shell) {
  const b = sh.part('body'); const s = (c: number, r = 0.85, x: Partial<Style> = {}): Style => ({ c, r, flex: 0.15, ...x }); const g = (geo: THREE.BufferGeometry, m: THREE.Matrix4, st: Style) => b.geo(geo, m, st); const seat = s(0x2b2c30, 0.9), pipe = s(0xb0170b, 0.7), trim = s(0x26262a, 0.8);
  g(rbox(1.36, 0.02, 1.9, 0.005), at(0, 0.27, -0.12), s(0x1c1a19, 1));
  // dash with binnacle, vents, radio
  g(rbox(1.44, 0.17, 0.34, 0.05), at(0, 0.81, 0.72, 0.12), trim); g(rbox(1.38, 0.2, 0.2, 0.04), at(0, 0.67, 0.74), s(0x1f1f22)); g(rbox(0.36, 0.09, 0.16, 0.035), at(0.36, 0.905, 0.63, 0.1), trim);
  b.geo(new THREE.PlaneGeometry(0.29, 0.085), at(0.36, 0.883, 0.543, 0.25, PI, 0), { c: 0xffffff, r: 0.4, flex: 0 }, (_l, u, v) => ruv(REG.gauges, u, 1 - v)); g(rbox(0.24, 0.17, 0.05, 0.02), at(0, 0.72, 0.6), s(0x151517, 0.5)); for (const x of [-0.06, 0.06]) g(cyl(0.013, 0.015, 0.02, 12), at(x, 0.7, 0.566, PI / 2), s(0xb8b8b4, 0.3, { m: 0.8 })); for (const x of [-0.62, -0.2, 0.12, 0.62]) g(rbox(0.1, 0.05, 0.02, 0.01), at(x, 0.8, 0.548), s(0x0d0d0e, 0.6));
  g(rbox(0.16, 0.12, 0.7, 0.04), at(0, 0.33, 0.2), trim); g(cyl(0.007, 0.009, 0.2, 8), at(0, 0.47, 0.3, -0.12), s(0x999999, 0.3, { m: 1 })); g(ball(0.024, 10, 8), at(0, 0.575, 0.288), s(0xc8180c, 0.3, { cc: 1 }));
  // steering wheel (the driver's hands sit on it)
  const sw = at(0.36, 0.8, 0.37, -0.42 + PI); const T = new THREE.TorusGeometry(0.175, 0.0135, 8, 32); b.geo(T, sw, s(0x121213, 0.6)); g(rbox(0.3, 0.035, 0.014, 0.006), sw, s(0x1a1a1b, 0.5)); g(cyl(0.05, 0.05, 0.03, 16), sw.clone().multiply(at(0, 0, 0, PI / 2)), s(0x19191a, 0.5)); g(cyl(0.02, 0.02, 0.034, 14), sw.clone().multiply(at(0, 0, 0, PI / 2)), pipe); g(cyl(0.022, 0.034, 0.34, 10), at(0.36, 0.727, 0.53, PI / 2 - 0.42), trim);
  // seats
  for (const x of [0.36, -0.36]) { g(rbox(0.5, 0.15, 0.5, 0.055, 2), at(x, 0.4, -0.02, -0.12), seat); for (const e of [0.21, -0.21]) { g(rbox(0.09, 0.17, 0.46, 0.04), at(x + e, 0.42, 0, -0.12), seat); g(rbox(0.09, 0.52, 0.14, 0.04), at(x + e, 0.72, -0.3, -0.22), seat); } g(rbox(0.44, 0.6, 0.12, 0.05, 2), at(x, 0.74, -0.325, -0.22), s(0x3a3134, 0.92)); g(rbox(0.26, 0.17, 0.09, 0.04), at(x, 1.105, -0.405, -0.16), seat); for (const e of [0.06, -0.06]) g(cyl(0.006, 0.006, 0.1, 6), at(x + e, 1.02, -0.395, -0.16), s(0x999999, 0.3, { m: 1 })); for (const e of [-0.1, 0, 0.1]) g(rbox(0.012, 0.5, 0.012, 0.004), at(x + e, 0.745, -0.263, -0.22), pipe); }
  g(rbox(1.2, 0.17, 0.46, 0.06, 2), at(0, 0.42, -0.86, -0.08), seat); g(rbox(1.2, 0.5, 0.13, 0.05, 2), at(0, 0.72, -1.12, -0.25), seat); g(rbox(1.24, 0.022, 0.5, 0.008), at(0, 0.905, -1.43), trim);
  // stack of pizza boxes on the passenger seat, held by the belt
  let y = 0.495; for (let i = 0; i < 5; i++) { pizzaBox(b, at(-0.36 + [0, 0.012, -0.01, 0.014, -0.006][i], y + 0.025, 0.02, -0.0, [0, 0.07, -0.05, 0.04, -0.09][i]), 0.4, 0.05, 0.15); y += 0.0515; } g(tube([[-0.6, 0.86, -0.3], [-0.5, 0.77, -0.05], [-0.36, 0.765, 0.05], [-0.14, 0.76, 0.12], [-0.12, 0.45, 0.0]], 0.012, 5, 18), at(0, 0, 0), s(0x17171a, 0.8));
  // mirror with a slice air freshener
  g(rbox(0.22, 0.06, 0.03, 0.014), at(0, 1.27, 0.33, -0.1), trim); g(cyl(0.005, 0.005, 0.06, 6), at(0, 1.31, 0.345), trim); g(cyl(0.0012, 0.0012, 0.08, 4), at(0.0, 1.2, 0.335), s(0xffffff)); g(extrude([[-0.03, 0.03], [0.03, 0.03], [0, -0.035]], 0.005), at(0, 1.13, 0.335, 0, 0.5), s(0xf0b429, 0.5));
}

/** 0.42 x 0.05 x 0.42 m by default, origin in the middle. */
export function pizzaBox(b: Buf, m: THREE.Matrix4, w = 0.42, h = 0.05, flex = 0) {
  const card: Style = { c: 0xd9c8a4, r: 0.85, flex }; const g = rbox(w, h, w, 0.004); b.geo(g, m, { ...card, c: 0xffffff }, (l) => { const a = Math.abs(l[0]) / w, c = Math.abs(l[2]) / w, t = l[1] / h; if (t > 0.49) return ruv(REG.box, l[0] / w + 0.5, 0.5 + l[2] / w); if (t < -0.49) return ruv(REG.boxSide, 0.02, 0.4); return ruv(REG.boxSide, a > c ? 0.5 - Math.sign(l[0]) * l[2] / w : 0.5 + Math.sign(l[2]) * l[0] / w, 0.5 - t); });
}
void GLOSS; void PAINT; void PLASTIC; void STEEL;
