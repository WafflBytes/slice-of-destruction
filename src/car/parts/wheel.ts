/** Wheels. Origin at the hub, spinning about X, outer face towards +X (use mirrored() for the other side). */
import * as THREE from 'three';
import type { V2, V3 } from '../../core/math.ts';
import { REG, ruv } from './atlas.ts';
import { at, ball, Buf, cyl, extrude, latheX, rbox, rounded, type Style } from './geo.ts';

export type RimKind = 'rally' | 'steel' | 'alloy5' | 'multi' | 'truck' | 'cap';
const TYRE: Style = { c: 0x1a1a1b, r: 0.86 }, TREAD: Style = { c: 0x161616, r: 0.95 };

export function wheel(R: number, W: number, rim: number, kind: RimKind, hero: boolean, cap = 0x9e0c05, flipText = false): Buf {
  const b = new Buf(), h = W / 2, n = hero ? 56 : 24;
  // sidewalls: bulged, with a bead ring. The outer one carries the lettering strip.
  const side = (s: 1 | -1): V2[] => { const p: V2[] = hero ? [[rim - 0.004, h * 0.72], [rim + 0.012, h * 0.84], [rim + 0.02, h * 0.93], [lerp(rim, R, 0.45), h * 1.02], [lerp(rim, R, 0.72), h * 0.99], [R - 0.016, h * 0.86], [R - 0.004, h * 0.74]] : [[rim - 0.004, h * 0.72], [rim + 0.014, h * 0.93], [lerp(rim, R, 0.55), h * 1.02], [R - 0.004, h * 0.76]]; return s > 0 ? p.reverse() : p.map(q => [q[0], -q[1]] as V2); };
  const letter = (l: V3): V2 => { const r = Math.hypot(l[1], l[2]); return ruv(REG.tyre, 0, 1 - (r - rim) / (R - rim)); };
  if (hero) for (const [a, z] of [[0, Math.PI], [Math.PI, Math.PI * 2]]) { let k = 0; const p = side(1), m = p.length; const g = latheX(p, n / 2, a, z); b.geo(g, null, TYRE, l => { const i = Math.floor(k++ / m); const v = letter(l); return ruv(REG.tyre, flipText ? i / (n / 2) : 1 - i / (n / 2), 1 - (Math.hypot(l[1], l[2]) - rim) / (R - rim)) ?? v; }); }
  else b.geo(latheX(side(1), n), null, TYRE); b.geo(latheX(side(-1), hero ? 28 : 10), null, TYRE);
  // tread with circumferential grooves and shoulder blocks
  const tr: V2[] = [[R - 0.004, -h * 0.76]]; if (hero) { for (const c of [-0.42, 0, 0.42]) { const g = 0.05; tr.push([R, (c - 0.2 + (c === -0.42 ? 0.02 : 0)) * W * 0.8], [R, (c * W * 0.8) - g * W * 0.5], [R - 0.008, c * W * 0.8 - g * W * 0.42], [R - 0.008, c * W * 0.8 + g * W * 0.42], [R, c * W * 0.8 + g * W * 0.5]); } } else tr.push([R, -h * 0.6], [R, h * 0.6]); tr.push([R - 0.004, h * 0.76]);
  tr.sort((x, y) => x[1] - y[1]); b.geo(latheX(tr, n), null, TREAD);
  if (hero) for (let i = 0; i < 56; i++) for (const s of [-1, 1]) { const a = (i + (s > 0 ? 0.5 : 0)) / 56 * Math.PI * 2; const g = block(W * 0.2, 0.012, 2 * Math.PI * R / 56 * 0.7); b.geo(g, at(s * W * 0.375, Math.cos(a) * (R - 0.0065), Math.sin(a) * (R - 0.0065), a, 0, s * -0.16), TREAD); }
  // barrel, lip
  const al: Style = { c: 0xc4c6c8, r: 0.28, m: 0.95 }, white: Style = { c: 0xe9e2d2, r: 0.35, cc: 1 }, dk: Style = { c: 0x1d1d1f, r: 0.7, m: 0.3 }, st: Style = { c: 0x2a2b2d, r: 0.5, m: 0.4 };
  const face: Style = kind === 'rally' ? white : kind === 'steel' ? st : kind === 'cap' ? { c: 0xa9adb0, r: 0.35, m: 0.7 } : al, lip: Style = kind === 'steel' ? st : kind === 'rally' ? white : al; const L = hero ? 40 : 18;
  const inner: V2[] = [[rim - 0.02, h * 0.66], [rim - 0.034, h * 0.2], [rim - 0.03, -h * 0.85]]; b.geo(latheX(inner, L), null, dk);
  b.geo(latheX([[rim + 0.004, h * 0.7], [rim + 0.002, h * 0.8], [rim - 0.006, h * 0.81], [rim - 0.014, h * 0.76], [rim - 0.02, h * 0.62]], L), null, lip);
  // brake disc, bell and back plate
  b.geo(cyl(rim * 0.74, rim * 0.74, 0.02, hero ? 32 : 10), at(-h * 0.1, 0, 0, 0, 0, Math.PI / 2), { c: 0x8a8886, r: 0.38, m: 0.9 }); b.geo(cyl(rim * 0.4, rim * 0.42, 0.05, hero ? 16 : 7, !hero), at(h * 0.02, 0, 0, 0, 0, Math.PI / 2), dk); b.geo(cyl(rim * 0.93, rim * 0.93, 0.004, hero ? 20 : 10), at(-h * 0.55, 0, 0, 0, 0, Math.PI / 2), { c: 0x0d0d0d, r: 1 });
  let bev0 = 1; const xF = h * 0.6, ry = Math.PI / 2; const ring = (r0: number, r1: number, x0: number, x1: number, s: Style) => b.geo(latheX([[r1, x1], [r1 - 0.004, x1 + 0.004], [r0, x0]], L), null, s);
  const bolts = (k: number, r: number, x: number) => { for (let i = 0; i < k; i++) { const a = i / k * Math.PI * 2 + 0.4; b.geo(cyl(0.009, 0.009, 0.016, 6), at(x, Math.cos(a) * r, Math.sin(a) * r, 0, 0, Math.PI / 2), { c: 0x9a9c9e, r: 0.3, m: 1 }); } };
  const spokes = (k: number, w0: number, w1: number, depth: number, dish: number, bev: number, twin = false) => { const len = rim - 0.012; for (let i = 0; i < k; i++) for (const o of twin ? [-0.13, 0.13] : [0]) { const sh = rounded([[w0, 0.03], [w1, len], [-w1, len], [-w0, 0.03]], 0.006, hero ? 1 : 0); const g = extrude(sh, depth, bev * bev0, hero ? 2 : 1); const P = g.attributes.position; for (let q = 0; q < P.count; q++) P.setZ(q, P.getZ(q) + dish * (P.getY(q) / len) ** 2); g.computeVertexNormals(); b.geo(g, at(xF - 0.012, 0, 0, 0, ry, 0).multiply(at(0, 0, 0, 0, 0, i / k * Math.PI * 2 + o)), face); } };
  if (!hero && kind !== 'steel' && kind !== 'cap') bev0 = 0; if (kind === 'rally') { spokes(8, 0.02, 0.026, 0.026, 0.012, 0.005); ring(rim - 0.034, rim - 0.016, xF - 0.006, xF + 0.004, face); }
  else if (kind === 'alloy5') spokes(5, 0.032, 0.026, 0.03, 0.01, 0.006); else if (kind === 'multi') spokes(5, 0.014, 0.012, 0.024, 0.01, 0.004, true); else if (kind === 'truck') spokes(6, 0.03, 0.034, 0.03, 0.004, 0.006);
  else { // pressed steel wheel or plastic wheel trim: a dish with holes suggested by dark pads
    b.geo(latheX([[rim - 0.016, h * 0.55], [rim * 0.78, h * 0.62], [rim * 0.55, h * 0.66], [rim * 0.4, h * 0.58], [0.001, h * 0.6]], L), null, face); const k = kind === 'cap' ? 7 : 8; for (let i = 0; i < k; i++) { const a = i / k * Math.PI * 2; b.geo(ball(1, 8, 4), at(h * 0.625, Math.cos(a) * rim * 0.72, Math.sin(a) * rim * 0.72, a, 0, 0, 0.004, rim * 0.09, rim * (kind === 'cap' ? 0.17 : 0.13)), { c: 0x080808, r: 1 }); }
  }
  const hx = kind === 'steel' || kind === 'cap' ? h * 0.6 : xF; if (kind !== 'steel' && kind !== 'cap') b.geo(cyl(rim * 0.3, rim * 0.34, 0.03, hero ? 28 : 12), at(hx - 0.012, 0, 0, 0, 0, -Math.PI / 2), face);
  if (hero) bolts(kind === 'truck' ? 6 : 4, rim * 0.21, hx + 0.006); const cs: Style = { c: hero ? cap : 0x3a3b3d, r: 0.3, cc: 1 }; b.geo(cyl(rim * 0.12, rim * 0.135, 0.018, hero ? 20 : 8), at(hx + 0.01, 0, 0, 0, 0, -Math.PI / 2), cs); if (hero) b.geo(cyl(rim * 0.05, rim * 0.06, 0.006, 3), at(hx + 0.021, 0, 0, 0, 0, -Math.PI / 2), { c: 0xf0b429, r: 0.4 });
  return b;
}
/** tread block: a box without its hidden bottom, slightly tapered */
function block(w: number, h: number, d: number) { const g = new THREE.BoxGeometry(w, h, d); const P = g.attributes.position; for (let i = 0; i < P.count; i++) if (P.getY(i) > 0) { P.setX(i, P.getX(i) * 0.9); P.setZ(i, P.getZ(i) * 0.86); } const I = Array.from(g.index!.array).filter((_, i) => i < 18 || i >= 24); g.setIndex(I); return g; }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
