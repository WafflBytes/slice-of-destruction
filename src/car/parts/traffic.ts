/** Low-poly fittings for traffic cars: mirrors, seats, dash, pickup bed, roof rails. */
import * as THREE from 'three';
import type { V3 } from '../../core/math.ts';
import { at, ball, Buf, cyl, rbox, type Style, tube } from './geo.ts';
import { BLACK, DARK, PAINT, PLASTIC, type Shell } from './shell.ts';
import { TRAFFIC } from './specs.ts';

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export function trafficDetails(sh: Shell) {
  const s = sh.s, b = sh.part('body'), extra = TRAFFIC.find(t => t.spec === s)!.extra; const belt = sh.H(0.8, 0.3), roof = sh.RH(0, 0), h = roof - belt; const van = extra === 'van';
  const d0 = s.doors[0], fz = Math.max(...d0.win!.map(p => p[0])) - 0.02, wx = sh.sideX(fz, belt - 0.12);
  for (const sd of [1, -1]) { const m = sh.part(sd > 0 ? 'mirrorL' : 'mirrorR'), big = van || extra === 'bed'; const g = big ? rbox(0.16, 0.24, 0.1, 0.03) : rbox(0.19, 0.13, 0.11, 0.045); const c: V3 = [sd * (wx + 0.07), belt + (big ? 0.18 : 0.1), fz + 0.02]; m.geo(g, at(...c, 0, sd * 0.15), big ? BLACK : PAINT); m.geo(box(big ? 0.13 : 0.15, big ? 0.2 : 0.095, 0.004), at(c[0], c[1], c[2] - 0.053, 0, sd * 0.15), { c: 0xdfe6ea, r: 0.04, m: 1 }); m.geo(box(0.1, 0.04, 0.05), at(sd * (wx - 0.015), belt + 0.04, fz + 0.02, 0, 0, sd * 0.4), BLACK); }
  // cabin: dash, wheel, seats. Seen through dark glass only.
  const st = (c: number): Style => ({ c, r: 0.9, flex: 0.2 }); const floor = s.wheelR + 0.02, seatY = belt - 0.5, zs = van ? 0.62 : d0.poly.reduce((a, p) => Math.min(a, p[0]), 9) + 0.32; const col = st([0x3a3a3e, 0x4a4038, 0x35373a, 0x2f3338, 0x3c3b38][Number(s.plate) - 1] ?? 0x3a3a3e);
  b.geo(box(1.5, 0.02, van ? 4 : 2.4), at(0, floor - 0.02, van ? -0.4 : zs - 0.55), st(0x161616)); const zd = s.cab.base[0][1] - 0.32; b.geo(box(s.W * 1.72, 0.26, 0.36), at(0, belt - 0.16, zd), st(0x1d1d1f)); b.geo(new THREE.TorusGeometry(0.18, 0.015, 4, 12), at(0.38, belt - 0.03, zd - 0.27, -0.45), st(0x111111));
  const seat = (x: number, z: number, w: number, hd = true) => { b.geo(box(w, 0.16, 0.5), at(x, seatY, z), col); b.geo(box(w, 0.62, 0.14), at(x, seatY + 0.36, z - 0.27, -0.2), col); if (hd) for (const e of w > 0.7 ? [-w / 3, w / 3] : [0]) b.geo(box(0.25, 0.17, 0.09), at(x + e, seatY + 0.76, z - 0.35, -0.15), col); };
  seat(0.38, zs, 0.5); seat(-0.38, zs, 0.5); if (s.doors.length > 1) seat(0, zs - 0.88, 1.26, !s.trunk);
  { // whoever is driving: a few hundred triangles behind tinted glass. Parked cars do not show it.
    const d = sh.driver = new Buf(), k = Number(s.plate) % 5; const shirt = st([0x7a3b35, 0x4b6a86, 0x5d6b48, 0x8a6b3c, 0x59636f][k]), skin: Style = { c: [0xdda07a, 0x8c5838, 0xe6af8c, 0xb5764f, 0xcf8d66][k], r: 0.6 }, hair = st([0x2a1c14, 0x1b1512, 0x8f8a84, 0x4a2f1d, 0x6e4727][k]); const X = 0.38, y = seatY + 0.07, z = zs - 0.08;
    d.geo(rbox(0.36, 0.5, 0.23, 0.09), at(X, y + 0.24, z, -0.14), shirt); d.geo(rbox(0.44, 0.15, 0.17, 0.07), at(X, y + 0.43, z - 0.035, -0.14), shirt); d.geo(cyl(0.05, 0.056, 0.1, 8), at(X, y + 0.535, z - 0.045), skin); d.geo(ball(0.1, 12, 9), at(X, y + 0.665, z - 0.02, 0, 0, 0, 0.82, 1.18, 1), skin); d.geo(ball(0.013, 6, 4), at(X, y + 0.65, z + 0.083), skin);
    d.geo(ball(0.107, 12, 7), at(X, y + 0.7, z - 0.042, -0.2, 0, 0, 0.86, 1.02, 0.98), hair); for (const e of [1, -1]) { d.geo(ball(0.011, 6, 4), at(X + e * 0.034, y + 0.678, z + 0.066), st(0x15120f)); const a: V3 = [X + e * 0.195, y + 0.43, z - 0.03], w: V3 = [X + e * 0.165, belt + 0.01, zd - 0.28], q: V3 = [X + e * 0.25, Math.min(a[1], w[1]) - 0.09, a[2] + (w[2] - a[2]) * 0.45]; d.geo(tube([a, q], 0.052, 7, 2), null, shirt); d.geo(tube([q, w], 0.036, 7, 2), null, skin); d.geo(ball(0.037, 8, 6), at(...w), skin); d.geo(ball(0.054, 7, 5), at(...q), shirt); }
  }
  b.geo(box(0.22, 0.055, 0.02), at(0, belt + h * 0.8, s.cab.top[0][1] + 0.02), st(0x111111)); b.geo(cyl(0.026, 0.026, 0.12, 8), at(-0.5, s.rows[1][1] + 0.03, s.R + 0.05, Math.PI / 2), { c: 0x9a9a9a, r: 0.3, m: 1 });
  if (van) b.geo(box(s.W * 1.7, 1.3, 0.03), at(0, 1.2, 0.2), st(0x2a2a2c));
  if (extra === 'rails') for (const sd of [1, -1]) { const x = sd * 0.62; b.geo(rbox(0.03, 0.025, 1.9, 0.01), at(x, sh.RH(0.62, -0.6) + 0.055, -0.62, 0.012), BLACK); for (const z of [0.2, -0.6, -1.45]) b.geo(box(0.03, 0.06, 0.06), at(x, sh.RH(0.62, z) + 0.025, z), BLACK); }
  if (extra === 'bed') {
    const B = s.bed!, L = B.z1 - B.z0, zc = (B.z0 + B.z1) / 2, top = sh.H(0.8, zc) - 0.012, H = top - B.y; const liner: Style = { c: 0x1c1c1e, r: 0.85 };
    b.geo(box(B.x * 2, 0.02, L), at(0, B.y, zc), liner); for (const sd of [1, -1]) b.geo(box(0.02, H, L), at(sd * B.x, B.y + H / 2, zc), liner); for (const z of [B.z0, B.z1]) b.geo(box(B.x * 2, H, 0.02), at(0, B.y + H / 2, z), liner); for (let i = -4; i <= 4; i++) b.geo(box(0.06, 0.012, L), at(i * 0.16, B.y + 0.015, zc), liner);
    for (const [z, sd] of [[s.zr, 1], [s.zr, -1]]) b.geo(box(0.2, 0.22, 0.9), at(sd * (B.x - 0.1), B.y + 0.11, z), liner);
    const tg = sh.part('hatch'), zt = sh.rearZ(0.05, top - 0.09); tg.geo(rbox(0.2, 0.05, 0.02, 0.008), at(0, top - 0.09, zt - 0.004), DARK);
  }
  void PLASTIC;
}
