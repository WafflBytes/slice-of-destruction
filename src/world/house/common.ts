import type { Blueprint, BlueprintBuilder as B, FaceSpec } from '../../core/blueprint.ts';
import { Mat, Tex } from '../../core/materials.ts';
import type { V3 } from '../../core/math.ts';
import { type CeilLamp, at, ceilingLamp } from '../furniture.ts';
import { C, bx, combo, f } from './kit.ts';
import { DW, FIN, type Rm, type Shell, T0, Y0 } from './shell.ts';

/** x, z, w, d = the largest furniture-free rectangle of the room (a person can stand and pace there); full = wall to wall. */
export interface Room { name: string; x: number; z: number; w: number; d: number; y: number; full: { x: number; z: number; w: number; d: number } }
export interface HouseModel {
  bp: Blueprint; rooms: Room[]; /** ceiling light positions, local */ lamps: V3[]; frontDoor: V3; footprint: { w: number; d: number };
  /** centre of the blank house number plate, facing +Z, 0.34 x 0.16 m */ numberPlate: V3;
}
export type Side = 'N' | 'S' | 'E' | 'W';
/** Stand something against a wall of a room. N = -z wall, S = +z wall, W = -x wall, E = +x wall. pos runs along the wall. */
export function put(h: Shell, r: Rm, side: Side, pos: number, fn: (b: B) => unknown, gap = 0.018) {
  const [x, z, yaw] = side === 'N' ? [pos, r.cz0 + gap, 0] : side === 'S' ? [pos, r.cz1 - gap, Math.PI] : side === 'W' ? [r.cx0 + gap, pos, Math.PI / 2] : [r.cx1 - gap, pos, -Math.PI / 2]; at(h.b, x, r.y, z, yaw, fn);
}
/** Fixed to the wall itself (no gap for the baseboard). */
export const hang = (h: Shell, r: Rm, side: Side, pos: number, fn: (b: B) => unknown) => put(h, r, side, pos, fn, 0);
export const free = (h: Shell, r: Rm, x: number, z: number, yaw: number, fn: (b: B) => unknown, y = 0) => at(h.b, x, r.y + y, z, yaw, fn);
export function lamp(h: Shell, r: Rm, k: CeilLamp, x = (r.cx0 + r.cx1) / 2, z = (r.cz0 + r.cz1) / 2, yaw = 0) { const y = h.yt(r.fl) - DW; at(h.b, x, y, z, yaw, b => ceilingLamp(b, k)); h.lamps.push([x, y - (k === 'pendant' ? 0.85 : 0.35), z]); }
export function result(h: Shell, value: number, order: Rm[], frontDoor: V3, w: number, d: number, plate: V3): HouseModel {
  const bp = h.finish(value, h.b.name); const rest = h.rooms.filter(r => !order.includes(r)).sort((a, c) => a.fl - c.fl);
  return { bp, rooms: [...order, ...rest].map(r => ({ name: r.name, x: (r.cx0 + r.cx1) / 2, z: (r.cz0 + r.cz1) / 2, w: r.cx1 - r.cx0, d: r.cz1 - r.cz0, y: r.y })).map(q => ({ ...freeRect(bp, q), full: { x: q.x, z: q.z, w: q.w, d: q.d } })), lamps: h.lamps, frontDoor, footprint: { w, d }, numberPlate: plate };
}
/** Largest clear rectangle; sides beyond 2.8 m count little so that square-ish spots win over long corridors. */
function freeRect(bp: Blueprint, q: Omit<Room, 'full'>): Omit<Room, 'full'> {
  const g = 0.1, nx = Math.floor((q.w - 0.1) / g), nz = Math.floor((q.d - 0.1) / g), x0 = q.x - nx * g / 2, z0 = q.z - nz * g / 2; const full = new Uint8Array(nx * nz);
  for (const p of bp.pieces) { if (p.ghost || p.min[1] > q.y + 1.85 || p.max[1] < q.y + 0.06 || p.mat === Mat.Drywall) continue; const a = Math.max(0, Math.floor((p.min[0] - x0) / g)), b = Math.min(nx - 1, Math.ceil((p.max[0] - x0) / g) - 1), c = Math.max(0, Math.floor((p.min[2] - z0) / g)), d = Math.min(nz - 1, Math.ceil((p.max[2] - z0) / g) - 1); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) full[j * nx + i] = 1; }
  const hgt = new Int32Array(nx); let best = 0, r = [0, 0, 1, 1]; const m = (n: number) => Math.min(n * g, 2.8) + n * g * 0.05;
  for (let j = 0; j < nz; j++) { for (let i = 0; i < nx; i++) hgt[i] = full[j * nx + i] ? 0 : hgt[i] + 1; for (let i = 0; i < nx; i++) { let h = 1e9; for (let k = i; k < nx && (h = Math.min(h, hgt[k])) > 0; k++) { const s = m(k - i + 1) * m(h); if (s > best) { best = s; r = [i, j - h + 1, k - i + 1, h]; } } } }
  return { ...q, x: x0 + (r[0] + r[2] / 2) * g, z: z0 + (r[1] + r[3] / 2) * g, w: r[2] * g, d: r[3] * g };
}
/** Enamel plate next to the door; the game can overlay the digits. */
export function numberPlate(h: Shell, x: number, y: number, z: number): V3 { combo(h.b, { mat: Mat.Metal, strong: 0.2 }, [bx(x - 0.17, x + 0.17, y - 0.08, y + 0.08, z + 0.001, z + 0.012, f(Tex.Metal, C.dark)), bx(x - 0.155, x + 0.155, y - 0.065, y + 0.065, z + 0.012, z + 0.015, f(Tex.Ceramic, C.white))]); return [x, y, z + 0.0155]; }
export function doorMat(b: B, x: number, z: number, y = Y0) { b.loose(() => combo(b, { mat: Mat.Fabric, ghost: true }, [bx(x - 0.4, x + 0.4, y, y + 0.014, z - 0.25, z + 0.25, f(Tex.Carpet, C.woodD)), bx(x - 0.35, x + 0.35, y + 0.014, y + 0.0155, z - 0.2, z + 0.2, f(Tex.Carpet, C.dark))])); }
/** Turned or square porch post with base and capital. */
export function post(b: B, x: number, z: number, y0: number, y1: number, r: number, face: FaceSpec, round = false) {
  const n = y1 - y0 > 1.8 ? 2 : 1, H = y1 - y0; for (let i = 0; i < n; i++) { const a = y0 + H * i / n, c = y0 + H * (i + 1) / n; const p = round ? [{ c: [x, (a + c) / 2, z] as V3, r: r * (i ? 0.92 : 1), r2: r * (i === n - 1 ? 0.84 : 0.92), h: c - a, seg: 14, f: face }] : [bx(x - r, x + r, a, c, z - r, z + r, face)]; const q = [...p]; if (i === 0) q.push(bx(x - r * 1.35, x + r * 1.35, y0, y0 + 0.12, z - r * 1.35, z + r * 1.35, face) as never); if (i === n - 1) q.push(bx(x - r * 1.35, x + r * 1.35, y1 - 0.1, y1, z - r * 1.35, z + r * 1.35, face) as never, bx(x - r * 1.18, x + r * 1.18, y1 - 0.15, y1 - 0.1, z - r * 1.18, z + r * 1.18, face) as never); combo(b, { mat: Mat.Timber, hull: [[x - r, a, z - r], [x + r, c, z + r]] }, q); }
}
/** Masonry pier in courses. */
export function pier(b: B, x: number, z: number, y0: number, y1: number, w: number, face: FaceSpec) { const n = Math.max(1, Math.round((y1 - y0) / 0.36)); for (let i = 0; i < n; i++) { const a = y0 + (y1 - y0) * i / n, c = y0 + (y1 - y0) * (i + 1) / n; b.addBox({ mat: Mat.Brick, c: [x, (a + c) / 2, z], s: [w, c - a, w], face, py: Tex.BrickCore, ny: Tex.BrickCore }); } }
/** Header beam in two or more lengths, painted. */
export function beam(b: B, a: V3, c: V3, w: number, hh: number, face: FaceSpec, parts = 2) { const ax = Math.abs(a[0] - c[0]) > 0.01, L = ax ? c[0] - a[0] : c[2] - a[2]; for (let i = 0; i < parts; i++) { const s = (ax ? a[0] : a[2]) + L * (i + 0.5) / parts; b.addBox({ mat: Mat.Timber, c: ax ? [s, a[1], a[2]] : [a[0], a[1], s], s: ax ? [Math.abs(L) / parts, hh, w] : [w, hh, Math.abs(L) / parts], face }); } }
/** Boarded porch ceiling just under the plate height. */
export function porchCeiling(b: B, x0: number, x1: number, z0: number, z1: number, tint: number, T = T0) { b.addPanel({ mat: Mat.Wood, pattern: 'planks', cell: [1.6, 0.4], t: DW, front: f(Tex.Siding, tint), back: Tex.Plywood, edge: Tex.WoodRaw, o: [x0, T, z0], u: [1, 0, 0], v: [0, 0, 1], w: x1 - x0, h: z1 - z0 }); }
export const slab = (h: Shell, x0: number, x1: number, z0: number, z1: number, y = Y0) => h.b.addSlab({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: y, tex: Tex.Concrete });
export { FIN };
