/** Shared construction kit for the two commercial buildings: layered walls, shopfront glazing, parallel-chord trusses, shop interiors. */
import type { Face, FaceSpec, PanelOpts } from '../../core/blueprint.ts';
import { Mat, Tex } from '../../core/materials.ts';
import type { V2, V3 } from '../../core/math.ts';
import { type B, RX, decal, f, fuse, glow, lathe, rbox, timber, tube } from './util.ts';

export const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], NX: V3 = [-1, 0, 0], Z: V3 = [0, 0, 1], NZ: V3 = [0, 0, -1];
export const I = { interior: true };
export interface Hole { x: number; w: number; y: number; h: number }
export interface Lining { x0: number; x1: number; /** bands from the floor up */ bands: { h: number; face: FaceSpec; back?: FaceSpec; mat?: Mat; pattern?: PanelOpts['pattern']; cell?: number | V2; t?: number }[] }
export interface WallOpts { L: number; y0: number; /** height of studs */ H: number; /** height of the outer skin */ Hs: number; skin: Omit<PanelOpts, 'o' | 'u' | 'v' | 'w' | 'h' | 'holes'>; holes: Hole[]; lining: Lining[]; /** shorten studs/plates so that corners do not collide */ inset?: number; spacing?: number }
const stud = { mat: Mat.Timber, face: Tex.WoodRaw as FaceSpec, end: Tex.WoodRaw as FaceSpec, interior: true };
/**
 * Wall in its own frame: outside face on z = 0 looking to +Z, x from -L/2 to L/2.
 * Layers: skin, studs with jacks, sills and headers, double top plate, lining panels.
 */
export function wall(b: B, o: WallOpts): { inner: number } {
  const t = o.skin.t, zs = -t - 0.048, zi = -t - 0.096, top = o.y0 + o.H, L2 = o.L / 2, ins = o.inset ?? 0;
  b.addPanel({ ...o.skin, o: [-L2, o.y0, -t], u: X, v: Y, w: o.L, h: o.Hs, holes: o.holes.map(h => ({ x: h.x + L2, y: h.y, w: h.w, h: h.h })) });
  const xs = new Set<number>(); const sp = o.spacing ?? 0.62, n = Math.round((o.L - 2 * ins - 0.05) / sp); for (let i = 0; i <= n; i++) xs.add(-L2 + ins + 0.025 + i * (o.L - 2 * ins - 0.05) / n);
  const S = (x: number, a: number, c: number) => { if (c - a > 0.08) timber(b, { ...stud, a: [x, a, zs], b: [x, c, zs], w: 0.045, h: 0.09, up: [0, 0, 1], parts: c - a > 1.6 ? 2 : 1 }); };
  const jambs = o.holes.flatMap(h => [h.x - 0.024, h.x + h.w + 0.024]);
  for (const x of xs) { if (jambs.some(j => Math.abs(j - x) < 0.055)) continue; const h = o.holes.find(q => x > q.x - 0.024 && x < q.x + q.w + 0.024); if (!h) S(x, o.y0, top); else { S(x, o.y0, o.y0 + h.y - 0.046); S(x, o.y0 + h.y + h.h + 0.142, top); } }
  for (const h of o.holes) { for (const j of [h.x - 0.024, h.x + h.w + 0.024]) S(j, o.y0, top); timber(b, { ...stud, a: [h.x, o.y0 + h.y + h.h + 0.071, zs], b: [h.x + h.w, o.y0 + h.y + h.h + 0.071, zs], w: 0.09, h: 0.14, parts: Math.max(1, Math.round(h.w / 1.1)) }); if (h.y > 0.1) timber(b, { ...stud, a: [h.x, o.y0 + h.y - 0.0235, zs], b: [h.x + h.w, o.y0 + h.y - 0.0235, zs], w: 0.09, h: 0.044, parts: Math.max(1, Math.round(h.w / 1.4)) }); }
  for (const k of [0, 1]) timber(b, { ...stud, a: [-L2 + ins, top + 0.0225 + k * 0.045, zs], b: [L2 - ins, top + 0.0225 + k * 0.045, zs], w: 0.09, h: 0.044, parts: Math.max(2, Math.round(o.L / 1.7) + k) });
  for (const g of o.lining) { let y = 0; for (const s of g.bands) { const th = s.t ?? 0.015; b.addPanel({ mat: s.mat ?? Mat.Drywall, pattern: s.pattern ?? 'voronoi', cell: s.cell ?? 0.72, t: th, front: s.face, back: s.back ?? Tex.Gypsum, edge: s.mat === Mat.Wood ? Tex.WoodRaw : Tex.Gypsum, interior: true, o: [g.x1, o.y0 + y, zi], u: NX, v: Y, w: g.x1 - g.x0, h: s.h, uvo: [g.x0, y], holes: o.holes.filter(h => h.x < g.x1 && h.x + h.w > g.x0 && h.y < y + s.h && h.y + h.h > y).map(h => ({ x: g.x1 - h.x - h.w, y: h.y - y, w: h.w, h: h.h })) }); y += s.h; } }
  return { inner: zi - 0.015 };
}
/** Fixed shopfront glazing in a wall opening: frame, mullions, transom and separate panes. z = outside face of the wall. */
export function shopfront(b: B, h: Hole, y0: number, depth: number, frame: Face, o: { bays: number; transom?: number; sillOut?: number; glassTint?: number }) {
  const W = { mat: Mat.Wood }, t = 0.055, d = 0.1, z = -depth / 2, a = y0 + h.y, top = a + h.h, x0 = h.x, x1 = h.x + h.w; const bx = (c: V3, s: V3) => b.addBox({ ...W, c, s, face: frame });
  for (const x of [x0 + t / 2, x1 - t / 2]) bx([x, (a + top) / 2, z], [t, h.h, d]); for (let i = 0; i < o.bays; i++) { const w = (h.w - 2 * t) / o.bays, c = x0 + t + (i + 0.5) * w; bx([c, top - t / 2, z], [w, t, d]); bx([c, a + t / 2, z], [w, t, d]); }
  b.addBox({ ...W, c: [(x0 + x1) / 2, a - 0.012, (o.sillOut ?? 0.05) / 2 + 0.002], s: [h.w + 0.12, 0.05, o.sillOut ?? 0.05], face: frame });
  const bw = (h.w - 2 * t) / o.bays, ty = o.transom ? y0 + o.transom : 0; for (let i = 0; i < o.bays; i++) { const xa = x0 + t + i * bw, xb = xa + bw; if (i) bx([xa, (a + top) / 2, z], [0.045, h.h - 2 * t, d * 0.8]); const l = xa + (i ? 0.0225 : 0), r = xb - (i < o.bays - 1 ? 0.0225 : 0);
    const pane = (ya: number, yb: number) => { const wd = r - l - 0.004, nx = Math.max(1, Math.round(wd / 1.2)); for (let k = 0; k < nx; k++) b.addGlass({ o: [l + 0.002 + k * wd / nx, ya + 0.002, z - 0.006], u: X, v: Y, w: wd / nx - 0.002, h: yb - ya - 0.004, tint: o.glassTint }); };
    if (ty) { bx([(l + r) / 2, ty, z], [r - l, 0.045, d * 0.8]); pane(a + t, ty - 0.0225); pane(ty + 0.0225, top - t); } else pane(a + t, top - t); }
}
/** Glazed timber door leaf, hinged at x (dir +1 opens to the right of x). `open` swings it outwards. */
export function glassDoor(b: B, x: number, dir: 1 | -1, w: number, h: number, y0: number, z: number, frame: Face, open: number, brass: Face, tint?: number) {
  b.push([x, y0, z], -dir * open); const s = dir, W = { mat: Mat.Wood }, st = 0.09, t = 0.042; const bx = (cx: number, cy: number, sx: number, sy: number) => b.addBox({ ...W, c: [s * cx, cy, 0], s: [sx, sy, t], face: frame });
  fuse(b, W, () => { bx(st / 2 + 0.004, h / 2, st, h - 0.02); bx(w - st / 2 - 0.004, h / 2, st, h - 0.02); bx(w / 2, h - 0.065, w - 2 * st, 0.11); bx(w / 2, 0.14, w - 2 * st, 0.26); bx(w / 2, 0.98, w - 2 * st, 0.07); });
  for (const [a, c] of [[0.27, 0.945], [1.015, h - 0.12]]) b.addGlass({ o: [s > 0 ? st + 0.006 : -w + st + 0.006, a + 0.002, -0.006], u: X, v: Y, w: w - 2 * st - 0.012, h: c - a - 0.004, tint });
  fuse(b, { mat: Mat.Metal, strong: 0.4 }, () => { for (const q of [-1, 1]) { tube(b, { mat: Mat.Metal, a: [s * (w - 0.05), 0.85, q * 0.05], b: [s * (w - 0.05), 1.25, q * 0.05], r: 0.011, seg: 7, face: brass }); } for (const y of [0.88, 1.22]) tube(b, { mat: Mat.Metal, a: [s * (w - 0.05), y, -0.05], b: [s * (w - 0.05), y, 0.05], r: 0.008, seg: 5, face: brass }); }); b.pop();
}
/** Parallel-chord truss along Z at x. */
export function truss(b: B, x: number, y: number, z0: number, z1: number, depth: number, panels: number) {
  const q = { ...stud, w: 0.045, h: 0.09 }, L = z1 - z0; timber(b, { ...q, a: [x, y + 0.045, z0], b: [x, y + 0.045, z1], parts: Math.round(L / 2.4) }); timber(b, { ...q, a: [x, y + depth - 0.045, z0], b: [x, y + depth - 0.045, z1], parts: Math.round(L / 2) });
  for (let i = 0; i < panels; i++) { const a = z0 + 0.1 + (L - 0.2) * i / panels, c = z0 + 0.1 + (L - 0.2) * (i + 1) / panels; const up = i % 2 === 0; timber(b, { ...q, h: 0.06, a: [x, y + (up ? 0.1 : depth - 0.1), a], b: [x, y + (up ? depth - 0.1 : 0.1), c] }); }
  for (const z of [z0 + 0.025, z1 - 0.025]) timber(b, { ...q, a: [x, y + 0.09, z], b: [x, y + depth - 0.09, z], h: 0.045 });
}

/* ---------- shop contents ---------- */
export interface FoodTints { crust: number; cheese: number; sauce: number; green: number }
/** Pendant lamp: cord, enamel shade and glowing bulb. y = ceiling, drop = cord length. */
export function pendant(b: B, x: number, y: number, z: number, drop: number, shade: Face, warm: number, r = 0.19) {
  return fuse(b, { mat: Mat.Metal, interior: true, strong: 0.6, mass: 1.5, ghost: true }, () => { const M = { mat: Mat.Metal, ...I }; lathe(b, { ...M, c: [x, y - 0.03, z], prof: [[0.05, 0], [0.05, 0.03]], seg: 8, crease: 1, face: f(Tex.Metal, shade.tint) }); tube(b, { ...M, a: [x, y - drop, z], b: [x, y - 0.03, z], r: 0.006, seg: 4, face: Tex.Screen });
    lathe(b, { ...M, c: [x, y - drop - 0.17, z], prof: [[r * 0.86, 0.012], [r, 0], [r * 0.9, 0.06], [r * 0.45, 0.13], [0.035, 0.16], [0.03, 0.2]], bands: [glow(warm)], seg: 14, crease: 0.2, face: shade, cap: glow(warm) }); });
}
/** Stack of pizza boxes (0.42 m), slightly sloppy. Every `group` boxes are one piece. */
export function boxStack(b: B, x: number, y: number, z: number, n: number, group: number, card: number, ink: number) {
  const h = 0.045; for (let i = 0; i < n; i += group) b.loose(() => fuse(b, { mat: Mat.Fabric, interior: true, mass: 0.35 * group, box: true }, () => { for (let k = i; k < Math.min(n, i + group); k++) { const a = b.rng.range(-0.09, 0.09), c: V3 = [x + b.rng.range(-0.012, 0.012), y + (k + 0.5) * h, z + b.rng.range(-0.012, 0.012)]; b.push(c, a); const id = b.addBox({ mat: Mat.Fabric, ...I, c: [0, 0, 0], s: [0.42, h - 0.004, 0.42], face: f(Tex.Paper, card) }); decal(b, id, [[-0.21, -0.002, 0.2105], [0.21, -0.002, 0.2105], [0.21, 0, 0.2105], [-0.21, 0, 0.2105]], f(Tex.Paper, card, 0.3), undefined, true); decal(b, id, [[-0.12, -0.012, 0.2108], [0.12, -0.012, 0.2108], [0.12, 0.012, 0.2108], [-0.12, 0.012, 0.2108]], f(Tex.Paper, ink), undefined, true);
    if (k === n - 1) { const r = 0.13; decal(b, id, Array.from({ length: 16 }, (_, j) => [Math.cos(j / 16 * 6.2832) * r, h / 2 + 0.0005, -Math.sin(j / 16 * 6.2832) * r] as V3), f(Tex.Paper, ink), undefined, true); decal(b, id, [[0, h / 2 + 0.002, 0.095], [0.075, h / 2 + 0.002, -0.06], [0, h / 2 + 0.002, -0.08], [-0.075, h / 2 + 0.002, -0.06]], f(Tex.Paper, card), undefined, true); } b.pop(); } }));
}
/** Small round-shouldered bottle or can. */
export const bottle = (b: B, x: number, y: number, z: number, h: number, r: number, body: Face, cap: Face, can = false) => lathe(b, { mat: Mat.Ceramic, ...I, c: [x, y, z], prof: can ? [[r * 0.9, 0], [r, 0.008], [r, h - 0.01], [r * 0.85, h]] : [[r * 0.95, 0], [r, h * 0.05], [r, h * 0.55], [r * 0.35, h * 0.78], [r * 0.35, h]], seg: 7, crease: 0.3, face: body, cap });
/** Upright fridge with glass door, lit inside, rows of bottles. Front towards local +Z. */
export function drinksFridge(b: B, y: number, body: Face, light: number, cols: number[], w = 0.78, ds = 0.68) {
  const M = { mat: Mat.Metal, ...I, strong: 0.8 }, h = 1.95, t = 0.045; b.addBox({ ...M, c: [0, y + 0.09, 0], s: [w, 0.18, ds], face: body }); b.addBox({ ...M, c: [0, y + h - 0.11, 0], s: [w, 0.22, ds], face: body, pz: body }); for (const s of [-1, 1]) b.addBox({ ...M, c: [s * (w / 2 - t / 2), y + h / 2 - 0.02, 0], s: [t, h - 0.4, ds], face: body }); b.addBox({ ...M, c: [0, y + h / 2 - 0.02, -ds / 2 + t / 2], s: [w - 2 * t, h - 0.4, t], face: body, pz: glow(light) });
  const head = b.pieces.length - 1; void head; for (let k = 0; k < 4; k++) { const ys = y + 0.19 + k * 0.385; if (k) b.addBox({ ...M, c: [0, ys - 0.008, 0], s: [w - 2 * t, 0.014, ds - 0.12], face: Tex.Steel }); b.loose(() => fuse(b, { mat: Mat.Ceramic, interior: true, box: true, mass: 4 }, () => { for (let i = 0; i < 7; i++) for (let j = 0; j < 2; j++) { const c = cols[(k * 2 + (i >> 1)) % cols.length]; bottle(b, (i - 3) * 0.092, ys, 0.2 - j * 0.16, k % 2 ? 0.14 : 0.26, 0.034, f(Tex.Ceramic, c), f(Tex.Metal, 0), k % 2 === 1); } })); }
  b.addGlass({ o: [-w / 2 + 0.055, y + 0.23, ds / 2 + 0.012], u: X, v: Y, w: w - 0.11, h: h - 0.5, interior: true }); fuse(b, M, () => { for (const s of [-1, 1]) b.addBox({ ...M, c: [s * (w / 2 - 0.026), y + h / 2 - 0.02, ds / 2 + 0.016], s: [0.052, h - 0.42, 0.03], face: Tex.Steel }); for (const yy of [0.205, h - 0.245]) b.addBox({ ...M, c: [0, y + yy, ds / 2 + 0.016], s: [w - 0.104, 0.05, 0.03], face: Tex.Steel }); b.addBox({ ...M, c: [w / 2 - 0.06, y + 1.05, ds / 2 + 0.045], s: [0.02, 0.4, 0.02], face: Tex.Steel }); });
}
/** Steel work table with an under-shelf. */
export function steelTable(b: B, x: number, y: number, z: number, w: number, d: number) {
  const M = { mat: Mat.Metal, ...I, strong: 0.7 }; b.loose(() => { b.addBox({ ...M, c: [x, y + 0.885, z], s: [w, 0.04, d], face: Tex.Steel }); b.addBox({ ...M, c: [x, y + 0.24, z], s: [w - 0.1, 0.02, d - 0.1], face: Tex.Steel }); for (const s of [-1, 1]) fuse(b, M, () => { for (const q of [-1, 1]) tube(b, { ...M, a: [x + s * (w / 2 - 0.04), y, z + q * (d / 2 - 0.04)], b: [x + s * (w / 2 - 0.04), y + 0.865, z + q * (d / 2 - 0.04)], r: 0.018, seg: 6, face: Tex.Steel }); }); });
}
/** Steel wire rack with 4 shelves; `fill` puts goods on a shelf (x, y, z of the shelf centre). */
export function rack(b: B, x: number, y: number, z: number, w: number, d: number, h: number, n: number, fill: (k: number, y: number) => void, post: Face = f(Tex.Steel)) {
  const M = { mat: Mat.Metal, ...I, strong: 0.7 }; b.loose(() => { for (const s of [-1, 1]) fuse(b, M, () => { for (const q of [-1, 1]) b.addBox({ ...M, c: [x + s * (w / 2 - 0.015), y + h / 2, z + q * (d / 2 - 0.015)], s: [0.03, h, 0.03], face: post }); }); for (let k = 0; k < n; k++) b.addBox({ ...M, c: [x, y + 0.12 + k * (h - 0.16) / (n - 1), z], s: [w - 0.062, 0.022, d], face: post }); }); for (let k = 0; k < n; k++) fill(k, y + 0.132 + k * (h - 0.16) / (n - 1));
}
/** Cardboard carton or crate. */
export const carton = (b: B, c: V3, s: V3, face: Face, tape: Face) => b.loose(() => { const id = b.addBox({ mat: Mat.Fabric, ...I, c: [c[0], c[1] + s[1] / 2, c[2]], s, face }); const y = c[1] + s[1] + 0.001; decal(b, id, [[c[0] - s[0] / 2, y, c[2] + 0.025], [c[0] + s[0] / 2, y, c[2] + 0.025], [c[0] + s[0] / 2, y, c[2] - 0.025], [c[0] - s[0] / 2, y, c[2] - 0.025]], tape, undefined, true); });
/** Bistro chair with a round seat. */
export function chair(b: B, x: number, y: number, z: number, yaw: number, wood: Face, seat: Face) {
  b.loose(() => { b.push([x, y, z], yaw); const W = { mat: Mat.Wood, ...I }; fuse(b, { ...W, mass: 4 }, () => { for (const s of [-1, 1]) { tube(b, { ...W, a: [s * 0.18, 0, 0.18], b: [s * 0.15, 0.44, 0.14], r: 0.014, seg: 6, face: wood }); tube(b, { ...W, a: [s * 0.18, 0, -0.2], b: [s * 0.165, 0.44, -0.165], r: 0.015, seg: 6, face: wood }); tube(b, { ...W, a: [s * 0.165, 0.44, -0.165], b: [s * 0.17, 0.87, -0.23], r: 0.015, seg: 6, face: wood }); } lathe(b, { ...W, c: [0, 0.435, 0], prof: [[0.2, 0], [0.205, 0.02], [0.2, 0.03]], seg: 14, face: wood }); lathe(b, { mat: Mat.Fabric, ...I, c: [0, 0.465, 0], prof: [[0.185, 0], [0.19, 0.02], [0.16, 0.035]], seg: 14, crease: -1, face: seat }); for (const yy of [0.6, 0.82]) b.addBox({ ...W, c: [0, yy, -0.19 - (yy - 0.6) * 0.15], s: [0.34, 0.07, 0.018], rot: RX(-0.15), face: wood }); }); b.pop(); });
}
export { rbox };
