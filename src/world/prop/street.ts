/** Street furniture, fences and signs. */
import { BlueprintBuilder, type PieceOpts } from '../../core/blueprint.ts';
import { Mat, Tex } from '../../core/materials.ts';
import { type V2, type V3, rectPoly } from '../../core/math.ts';
import { roads } from '../layout.ts';
import { type B, type Built, RX, RY, RZ, ball, chain, decal, f, fitUV, fuse, glow, lathe, pal, prism, rbox, text, textWidth, timber, tube, vertCount } from './util.ts';

const X: V3 = [1, 0, 0], Y: V3 = [0, 1, 0], NX: V3 = [-1, 0, 0];
const ngon = (n: number, r: number, ph = 0, cx = 0, cy = 0): V2[] => Array.from({ length: n }, (_, i) => { const a = (i + ph) / n * Math.PI * 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });

/* ---------------- fences ---------------- */
export function picket(v: number): Built {
  const b = new BlueprintBuilder('picket' + v, 11 + v), W = { mat: Mat.Wood }, paint = f(Tex.WoodFine, 1), L = 2.4; const R = b.rng;
  // post at -X, so that chained segments share one
  fuse(b, { ...W, mat: Mat.Timber, anchor: true }, () => {
    b.addBox({ ...W, c: [-L / 2 + 0.05, 0.54, 0], s: [0.1, 1.08, 0.1], face: paint });
    b.addBox({ ...W, c: [-L / 2 + 0.05, 1.095, 0], s: [0.135, 0.03, 0.135], face: paint });
    if (v === 0) ball(b, [-L / 2 + 0.05, 1.165, 0], 0.06, f(Tex.WoodFine, 1), { ...W, seg: 10, rings: 5 }); else lathe(b, { ...W, c: [-L / 2 + 0.05, 1.11, 0], prof: [[0.082, 0], [0, 0.06]], seg: 4, phase: Math.PI / 4, crease: 1, face: paint });
  });
  for (const y of [0.28, 0.78]) timber(b, { ...W, a: [-L / 2 + 0.1, y, -0.005], b: [L / 2, y, -0.005], w: 0.035, h: 0.085, parts: 2, face: paint, end: Tex.WoodRaw });
  const n = 15, x0 = -L / 2 + 0.185, dx = (L - 0.17) / n;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * dx + (R.next() - 0.5) * 0.004, t = i / (n - 1), top = v === 1 ? 0.98 - 0.13 * Math.sin(Math.PI * t) : 0.96, w = 0.082, y0 = 0.05 + R.range(-0.006, 0.006); const k = w / 2;
    const o: V2[] = v === 1 ? [[-k, y0], [k, y0], [k, top - 0.03], [k * 0.7, top - 0.008], [0, top], [-k * 0.7, top - 0.008], [-k, top - 0.03]] : [[-k, y0], [k, y0], [k, top - 0.055], [0, top], [-k, top - 0.055]];
    prism(b, { ...W, o: [x, 0, 0.0135], u: X, v: Y, t: 0.02, outline: o, front: { ...paint, ao: 0.93 + 0.07 * R.next() } });
  }
  b.anchorBelow(0); b.value = 90;
  return { bp: b.build(), batch: true, palettes: [pal(0xf6f3ea), pal(0xe9e2d2), pal(v ? 0xb9d0cf : 0xf6f3ea)] };
}
export function privacy(v: number): Built {
  const b = new BlueprintBuilder('privacy' + v, 31 + v), R = b.rng, L = 2.4, H = 1.8, W = { mat: Mat.Wood };
  fuse(b, { mat: Mat.Timber, anchor: true }, () => { b.addBox({ ...W, c: [-L / 2 + 0.05, 0.95, -0.02], s: [0.1, 1.9, 0.1], face: f(Tex.WoodFine, 3) }); lathe(b, { ...W, c: [-L / 2 + 0.05, 1.9, -0.02], prof: [[0.09, 0], [0.09, 0.02], [0, 0.07]], seg: 4, phase: Math.PI / 4, crease: 1, face: f(Tex.WoodFine, 3) }); });
  for (const y of [0.3, 0.92, 1.54]) timber(b, { ...W, mat: Mat.Timber, a: [-L / 2 + 0.1, y, -0.03], b: [L / 2, y, -0.03], w: 0.04, h: 0.085, face: f(Tex.WoodFine, 3) });
  if (v === 0) { const n = 16, dx = (L - 0.1) / n; for (let i = 0; i < n; i++) { const w = (dx - 0.006) / 2, x = -L / 2 + 0.1 + (i + 0.5) * dx, y0 = 0.04 + R.range(-0.008, 0.008), top = H + R.range(-0.008, 0.008); prism(b, { ...W, o: [x, 0, -0.01 + R.range(0, 0.003)], u: X, v: Y, t: 0.018, outline: [[-w, y0], [w, y0], [w, top - 0.04], [w - 0.035, top], [-w + 0.035, top], [-w, top - 0.04]], front: f(Tex.WoodFine, 1 + (R.chance(0.35) ? 1 : 0), R.range(0.86, 1)) }); } }
  else { // horizontal modern slats
    const n = 12, dy = (H - 0.06) / n; for (const x of [0, L / 2 - 0.03]) b.addBox({ mat: Mat.Timber, c: [x, 0.9, -0.075], s: [0.06, 1.78, 0.045], face: f(Tex.WoodFine, 3) });
    for (let i = 0; i < n; i++) { const y = 0.06 + (i + 0.5) * dy; b.addBox({ ...W, c: [0.05, y, 0], s: [L - 0.1, dy - 0.014, 0.02], face: f(Tex.WoodFine, 1 + (R.chance(0.4) ? 1 : 0), R.range(0.9, 1)) }); }
  }
  b.anchorBelow(0); b.value = 160; return { bp: b.build(), batch: true, palettes: [pal(0xcfa67c, 0xbd946c, 0xa88460), pal(0xb8aca0, 0xa89c90, 0x958a80), pal(0xa2694a, 0x935c40, 0x7e503a)] };
}

/* ---------------- poles ---------------- */
export function lamppost(v: number): Built {
  const b = new BlueprintBuilder('lamppost' + v, 51 + v), M = { mat: Mat.Metal, strong: 3 }, paint = f(Tex.Metal, 1); let lamp: V3;
  lathe(b, { mat: Mat.Metal, strong: 0.35, anchor: true, c: [0, 0, 0], prof: [[0.2, 0], [0.2, 0.04], [0.15, 0.06], [0.14, 0.1]], seg: 12, face: paint, cap: f(Tex.Steel) });
  lathe(b, { ...M, c: [0, 0, 0], prof: [[0.13, 0.1], [0.12, 0.62], [0.135, 0.65], [0.125, 0.69], [0.085, 0.76]], seg: 12, face: paint });
  if (v === 0) {
    chain(b, [[0, 0.76, 0], [0, 2.2, 0], [0, 3.6, 0], [0, 4.75, 0]], [0.076, 0.068, 0.06, 0.052], { ...M, seg: 10, face: paint });
    lathe(b, { ...M, c: [0, 4.72, 0], prof: [[0.06, 0], [0.075, 0.02], [0.075, 0.08], [0.055, 0.1]], seg: 10, face: paint });
    // swan neck over the road (+Z)
    const arc: V3[] = []; for (let i = 0; i <= 4; i++) { const a = Math.PI / 2 * i / 4; arc.push([0, 4.82 + Math.sin(a) * 0.66, 0.85 - Math.cos(a) * 0.85]); } arc.push([0, 5.5, 1.3]);
    fuse(b, M, () => { chain(b, arc.slice(0, 4), [0.045, 0.043, 0.041, 0.039], { ...M, seg: 8, face: paint }); });
    fuse(b, M, () => { chain(b, arc.slice(3), [0.039, 0.036, 0.034], { ...M, seg: 8, face: paint }); tube(b, { ...M, a: [0, 4.98, 0.03], b: [0, 5.38, 0.6], r: 0.013, seg: 5, face: paint }); });
    fuse(b, M, () => {
      lathe(b, { ...M, c: [0, 5.35, 1.42], prof: [[0.25, 0.0], [0.27, 0.015], [0.22, 0.09], [0.12, 0.15], [0.06, 0.19], [0, 0.2]], seg: 14, face: paint, cap: f(Tex.Steel) });
      lathe(b, { ...M, c: [0, 5.35, 1.42], prof: [[0, -0.1], [0.09, -0.085], [0.16, -0.045], [0.19, 0.002]], seg: 14, crease: -1, face: glow(2) });
    }); lamp = [0, 5.2, 1.42];
  } else {
    chain(b, [[0, 0.76, 0], [0, 1.9, 0], [0, 3.05, 0]], [0.07, 0.062, 0.05], { ...M, seg: 10, face: paint });
    fuse(b, M, () => { tube(b, { ...M, a: [-0.3, 2.85, 0], b: [0.3, 2.85, 0], r: 0.014, seg: 6, face: paint }); for (const s of [-1, 1]) ball(b, [s * 0.31, 2.85, 0], 0.028, paint, { ...M, seg: 7, rings: 4 }); lathe(b, { ...M, c: [0, 3.05, 0], prof: [[0.05, 0], [0.09, 0.05], [0.05, 0.1], [0.14, 0.16], [0.15, 0.19]], seg: 10, face: paint }); });
    fuse(b, M, () => {
      lathe(b, { ...M, c: [0, 3.24, 0], prof: [[0.115, 0.004], [0.19, 0.46]], seg: 6, crease: 1, face: glow(2) });
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; tube(b, { ...M, a: [Math.cos(a) * 0.12, 3.24, Math.sin(a) * 0.12], b: [Math.cos(a) * 0.196, 3.7, Math.sin(a) * 0.196], r: 0.012, seg: 5, face: paint }); }
      lathe(b, { ...M, c: [0, 3.7, 0], prof: [[0.24, 0], [0.24, 0.02], [0.13, 0.14], [0.07, 0.17], [0.07, 0.2], [0, 0.29]], seg: 6, crease: 1, face: paint });
    }); lamp = [0, 3.5, 0];
  }
  b.anchorBelow(0); b.value = 950; return { bp: b.build(), lamp, batch: true, palettes: [pal(0x2f3f38, 0xffd9a0), pal(0x3a3d42, 0xffd9a0)] };
}
/** Local positions of the three insulator tops of a power pole: string cables between them (the line runs along local X). */
export const POWERPOLE_WIRES: V3[] = [[0, 8.78, -1.05], [0, 8.78, 0.42], [0, 8.78, 1.05]];
export function powerpole(v: number): Built {
  const b = new BlueprintBuilder('powerpole' + v, 71 + v), W = { mat: Mat.Timber, strong: 3 }, S = { mat: Mat.Metal, strong: 2 }, wood = f(Tex.WoodFine, 1);
  tube(b, { mat: Mat.Timber, strong: 1.2, anchor: true, a: [0, 0, 0], b: [0, 0.5, 0], r: 0.165, r2: 0.16, seg: 10, face: wood, cap: Tex.WoodRings });
  chain(b, [[0, 0.5, 0], [0.01, 2.6, 0], [0, 4.7, 0.01], [0, 6.8, 0], [0, 9.1, 0]], [0.16, 0.148, 0.136, 0.124, 0.11], { ...W, seg: 10, face: wood, cap: Tex.WoodRings });
  // galvanised climbing guard and tag
  lathe(b, { ...S, c: [0, 1.75, 0], prof: [[0.162, 0], [0.16, 0.5]], seg: 10, face: f(Tex.Steel) });
  timber(b, { ...W, a: [0.15, 8.42, -1.25], b: [0.15, 8.42, 1.25], w: 0.09, h: 0.12, parts: 2, face: f(Tex.WoodFine, 1) });
  for (const s of [-1, 1]) timber(b, { ...S, a: [0.16, 7.75, s * 0.06], b: [0.21, 8.38, s * 0.72], w: 0.012, h: 0.045, face: f(Tex.Steel), end: Tex.Steel });
  for (const z of [-1.05, 0.42, 1.05]) fuse(b, { mat: Mat.Ceramic, strong: 2 }, () => { tube(b, { mat: Mat.Metal, a: [0.13, 8.47, z], b: [0.13, 8.56, z], r: 0.014, seg: 6, face: f(Tex.Steel) }); lathe(b, { mat: Mat.Ceramic, c: [0.13, 8.54, z], prof: [[0.035, 0], [0.075, 0.02], [0.04, 0.07], [0.065, 0.09], [0.035, 0.14], [0.05, 0.16], [0.045, 0.2], [0.025, 0.23]], seg: 10, face: f(Tex.Ceramic, 2) }); });
  if (v === 0) {
    fuse(b, { ...S, mass: 180 }, () => { lathe(b, { ...S, c: [-0.36, 6.75, 0], prof: [[0.2, 0], [0.225, 0.03], [0.225, 0.78], [0.235, 0.8], [0.235, 0.84], [0.18, 0.88], [0, 0.9]], seg: 14, face: f(Tex.Metal, 3) }); for (const [x, z] of [[-0.42, -0.1], [-0.42, 0.1]]) lathe(b, { ...S, c: [x, 7.6, z], prof: [[0.03, 0], [0.05, 0.05], [0.028, 0.09], [0.042, 0.13], [0.02, 0.2]], seg: 8, face: f(Tex.Ceramic, 2) }); b.addBox({ ...S, c: [-0.13, 7.35, 0], s: [0.12, 0.08, 0.2], face: f(Tex.Steel) }); b.addBox({ ...S, c: [-0.13, 6.95, 0], s: [0.12, 0.08, 0.2], face: f(Tex.Steel) }); });
    fuse(b, S, () => { chain(b, [[-0.42, 7.8, 0.1], [-0.3, 8.05, 0.2], [-0.02, 8.25, 0.36], [0.12, 8.6, 0.42]], [0.009, 0.009, 0.009, 0.009], { ...S, seg: 4, face: f(Tex.Plastic, 4) }); chain(b, [[-0.42, 7.8, -0.1], [-0.32, 8.1, -0.35], [-0.08, 8.2, -0.75], [0.12, 8.6, -1.05]], [0.009, 0.009, 0.009, 0.009], { ...S, seg: 4, face: f(Tex.Plastic, 4) }); });
  }
  b.anchorBelow(0); b.value = 2600; return { bp: b.build(), batch: true, palettes: [pal(0x7d5f49, 0x9a5a3c, 0x9aa2a4, 0x222222)] };
}

/* ---------------- small street furniture ---------------- */
export function hydrant(v: number): Built {
  const b = new BlueprintBuilder('hydrant' + v, 91), M = { mat: Mat.Metal, strong: 0.5 }, red = f(Tex.Metal, 1), cap = f(Tex.Metal, 2), n = 14;
  fuse(b, { ...M, anchor: true }, () => { lathe(b, { ...M, c: [0, 0, 0], prof: [[0.17, 0], [0.17, 0.035], [0.125, 0.045], [0.12, 0.09]], seg: n, face: red }); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; lathe(b, { ...M, c: [Math.cos(a) * 0.148, 0.035, Math.sin(a) * 0.148], prof: [[0.013, 0], [0.013, 0.018]], seg: 6, crease: 1, face: f(Tex.Steel) }); } });
  fuse(b, { ...M, mass: 45 }, () => { lathe(b, { ...M, c: [0, 0, 0], prof: [[0.1, 0.09], [0.095, 0.42], [0.125, 0.45], [0.125, 0.49], [0.105, 0.51]], seg: n, face: red }); lathe(b, { ...M, c: [0, 0, 0], prof: [[0.115, 0.12], [0.115, 0.15]], seg: n, face: red }); });
  const nozzle = (dir: V3, r: number, y: number) => fuse(b, M, () => { const p = (d: number): V3 => [dir[0] * d, y, dir[2] * d]; tube(b, { ...M, a: p(0.08), b: p(0.14), r: r * 0.85, seg: 12, face: red }); tube(b, { ...M, a: p(0.14), b: p(0.175), r, seg: 12, face: cap }); tube(b, { ...M, a: p(0.175), b: p(0.2), r: 0.017, seg: 5, face: cap }); });
  nozzle([0, 0, 1], 0.062, 0.33); nozzle([1, 0, 0], 0.045, 0.36); nozzle([-1, 0, 0], 0.045, 0.36);
  fuse(b, M, () => { lathe(b, { ...M, c: [0, 0.51, 0], prof: [[0.125, 0], [0.125, 0.025], [0.1, 0.05], [0.082, 0.11], [0.05, 0.155], [0.025, 0.17]], seg: n, face: cap, crease: 0.4 }); lathe(b, { ...M, c: [0, 0.675, 0], prof: [[0.022, 0], [0.02, 0.045]], seg: 5, crease: 1, face: cap }); for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * 6.283; lathe(b, { ...M, c: [Math.cos(a) * 0.112, 0.535, Math.sin(a) * 0.112], prof: [[0.01, 0], [0.01, 0.014]], seg: 6, crease: 1, face: f(Tex.Steel) }); } });
  b.anchorBelow(0); b.value = 1200; return { bp: b.build(), water: true, batch: true, palettes: [pal(0xc8281e, 0xc8281e), pal(0xc8281e, 0xe8e4d8), pal(0xe0a81c, 0x2f63a8)] };
}
const bar = (b: B, o: PieceOpts, a: V3, c: V3, w: number, h: number, face: ReturnType<typeof f>, end = face) => timber(b, { ...o, a, b: c, w, h, face, end });
export function mailbox(v: number): Built {
  const b = new BlueprintBuilder('mailbox' + v, 101 + v), M = { mat: Mat.Metal, strong: 0.6 }, W = { mat: Mat.Wood }; const y0 = 1.02, box = f(Tex.Metal, 1);
  if (v === 0) {
    b.addBox({ ...W, mat: Mat.Timber, c: [0, 0.5, 0], s: [0.09, 1.0, 0.09], face: f(Tex.WoodFine, 3), anchor: true });
    b.addBox({ ...W, c: [0, 1.01, 0.03], s: [0.16, 0.022, 0.42], face: f(Tex.WoodFine, 3) }); bar(b, W, [0, 0.72, 0.05], [0, 0.98, 0.21], 0.05, 0.05, f(Tex.WoodFine, 3));
  } else if (v === 1) { // brick pier
    let y = 0; for (let i = 0; i < 4; i++) { b.addBox({ mat: Mat.Brick, c: [0, y + 0.115, 0], s: [0.42, 0.23, 0.42], face: f(Tex.Brick, 4), py: Tex.BrickCore, ny: Tex.BrickCore }); y += 0.23; }
    b.addBox({ mat: Mat.Concrete, c: [0, y + 0.03, 0], s: [0.5, 0.06, 0.5], face: f(Tex.Concrete) }); b.addBox({ ...W, c: [0, 1.0, 0.03], s: [0.16, 0.04, 0.42], face: f(Tex.WoodFine, 3) });
  } else { tube(b, { ...M, a: [0, 0, 0], b: [0, 0.98, 0], r: 0.03, seg: 8, face: f(Tex.Metal, 3), anchor: true }); fuse(b, M, () => { b.addBox({ ...M, c: [0, 1.0, 0.03], s: [0.15, 0.03, 0.4], face: f(Tex.Metal, 3) }); chain(b, [[0, 0.62, 0.02], [0, 0.72, 0.1], [0, 0.86, 0.1], [0, 0.96, 0.18]], [0.01, 0.01, 0.01, 0.01], { ...M, seg: 5, face: f(Tex.Metal, 3) }); }); }
  const D = (w: number, h: number): V2[] => { const r = w / 2, o: V2[] = [[-r, 0], [r, 0]]; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; o.push([Math.cos(a) * r, h - r + Math.sin(a) * r]); } return o; };
  const z0 = -0.22, len = 0.5;
  fuse(b, M, () => { prism(b, { ...M, o: [0, y0, z0], u: X, v: Y, t: len, outline: D(0.17, 0.225), front: box }); prism(b, { ...M, o: [0, y0 - 0.002, z0 - 0.006], u: X, v: Y, t: 0.02, outline: D(0.182, 0.235), front: box }); });
  fuse(b, { ...M, strong: 0.3 }, () => { prism(b, { ...M, o: [0, y0 - 0.002, z0 + len], u: X, v: Y, t: 0.014, outline: D(0.186, 0.238), front: box }); b.addBox({ ...M, c: [0, y0 + 0.205, z0 + len + 0.024], s: [0.03, 0.03, 0.02], face: f(Tex.Steel) }); });
  fuse(b, { ...M, strong: 0.3 }, () => { b.addBox({ ...M, c: [0.093, y0 + 0.14, 0.08], s: [0.008, 0.02, 0.17], face: f(Tex.Metal, 2) }); b.addBox({ ...M, c: [0.093, y0 + 0.18, 0.16], s: [0.008, 0.075, 0.06], face: f(Tex.Metal, 2) }); });
  b.anchorBelow(0); b.value = 80; return { bp: b.build(), batch: true, palettes: [pal(0x26282b, 0xd03020, 0x9a7a5a, 0xc98a72), pal(0xeeece6, 0xd03020, 0xf0ece2, 0xb87860), pal(0x9aa3a6, 0xd03020, 0x6c5a48, 0xc8a088), pal(0x2f5a7c, 0xe04a28, 0x8a6a4c, 0xb87058)] };
}
export function bin(v: number): Built {
  const b = new BlueprintBuilder('bin' + v, 121 + v), P = { mat: Mat.Plastic }, k = f(Tex.Plastic, 1); const H = 0.98, a = 0.23, c = 0.28, d0 = 0.27, d1 = 0.34;
  const wall = (y: number, x: number, z: number): V3[] => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]];
  const body = fuse(b, { ...P, mass: 14 }, () => {
    const vs = [...wall(0.06, a, d0), ...wall(H, c, d1)]; b.addSolid(vs, [{ i: [0, 1, 2, 3], f: k }, { i: [7, 6, 5, 4], f: f(Tex.Plastic, 3, 0.4) }, { i: [3, 2, 6, 7], f: k }, { i: [1, 0, 4, 5], f: k }, { i: [2, 1, 5, 6], f: k }, { i: [0, 3, 7, 4], f: k }], P);
    rbox(b, { ...P, c: [0, H - 0.02, 0], s: [c * 2 + 0.05, 0.045, d1 * 2 + 0.05], r: 0.012, face: k }); for (const x of [-0.12, 0.12]) b.addBox({ ...P, c: [x, 0.5, d0 + 0.045], s: [0.02, 0.8, 0.02], rot: RX(0.075), face: k });
    tube(b, { ...P, a: [-0.22, H + 0.02, -d1 - 0.07], b: [0.22, H + 0.02, -d1 - 0.07], r: 0.016, seg: 7, face: k }); for (const x of [-0.2, 0.2]) b.addBox({ ...P, c: [x, H, -d1 - 0.035], s: [0.03, 0.03, 0.08], face: k }); b.addBox({ ...P, c: [0, 0.03, d0 - 0.04], s: [0.36, 0.06, 0.06], face: k });
  });
  if (v === 1) { decal(b, body, [[-0.1, 0.55, 0.321], [0.1, 0.55, 0.321], [0.1, 0.78, 0.338], [-0.1, 0.78, 0.338]], f(Tex.Plastic, 4)); }
  fuse(b, { ...P, strong: 0.4 }, () => { rbox(b, { ...P, c: [0, H + 0.03, 0.01], s: [c * 2 + 0.07, 0.05, d1 * 2 + 0.09], r: 0.02, face: f(Tex.Plastic, 2) }); rbox(b, { ...P, c: [0, H + 0.062, 0], s: [c * 2 - 0.08, 0.03, d1 * 2 - 0.12], r: 0.012, face: f(Tex.Plastic, 2) }); });
  for (const s of [-1, 1]) fuse(b, { ...P, strong: 0.6 }, () => { tube(b, { ...P, a: [s * 0.2, 0.1, -d0 - 0.03], b: [s * 0.27, 0.1, -d0 - 0.03], r: 0.1, seg: 14, face: f(Tex.Plastic, 3) }); tube(b, { ...P, a: [s * 0.265, 0.1, -d0 - 0.03], b: [s * 0.278, 0.1, -d0 - 0.03], r: 0.055, seg: 10, face: f(Tex.Plastic, 5) }); });
  b.anchorBelow(0); b.value = 60; return { bp: b.build(), batch: true, palettes: [pal(0x3a4a3c, 0x3a4a3c, 0x1c1d1e, 0xe8e6dc, 0x8a8c8c), pal(0x3c4044, 0x2f6fb0, 0x1c1d1e, 0xe8e6dc, 0x8a8c8c), pal(0x35503a, 0xd8b22c, 0x1c1d1e, 0xe8e6dc, 0x8a8c8c)] };
}
export function bench(v: number): Built {
  const b = new BlueprintBuilder('bench' + v, 141 + v), W = { mat: Mat.Wood }, I = { mat: Mat.Metal, strong: 0.7 }; const L = 1.7, iron = f(Tex.Metal, 2), wood = f(Tex.WoodFine, 1);
  for (const x of v ? [-0.66, 0.66] : [-0.7, 0.7]) fuse(b, { ...I, anchor: true }, () => {
    if (v) { b.addBox({ ...I, c: [x, 0.2, 0.02], s: [0.12, 0.4, 0.42], face: f(Tex.Concrete) }); b.addBox({ ...I, c: [x, 0.58, -0.235], s: [0.06, 0.52, 0.03], rot: RX(-0.18), face: iron }); return; }
    const r = 0.018; chain(b, [[x, 0, 0.24], [x, 0.2, 0.2], [x, 0.4, 0.23]], [0.024, r, r], { ...I, seg: 6, face: iron }); chain(b, [[x, 0, -0.27], [x, 0.22, -0.2], [x, 0.42, -0.18], [x, 0.86, -0.29]], [0.024, r, r, r], { ...I, seg: 6, face: iron });
    tube(b, { ...I, a: [x, 0.4, 0.24], b: [x, 0.41, -0.2], r, seg: 6, face: iron }); tube(b, { ...I, a: [x, 0.21, 0.2], b: [x, 0.23, -0.2], r: 0.012, seg: 5, face: iron }); chain(b, [[x, 0.4, 0.235], [x, 0.6, 0.27], [x, 0.655, 0.2], [x, 0.65, -0.22]], [r, r, r, r], { ...I, seg: 6, face: iron });
  });
  for (let i = 0; i < 4; i++) b.addBox({ ...W, c: [0, 0.432, 0.205 - i * 0.115], s: [L, 0.03, 0.095], face: wood });
  for (let i = 0; i < 3; i++) { const y = 0.54 + i * 0.125, z = -0.185 - i * 0.031; b.addBox({ ...W, c: [0, y, z], s: [L, 0.1, 0.028], rot: RX(-0.24), face: wood }); }
  b.anchorBelow(0); b.value = 350; return { bp: b.build(), batch: true, palettes: [pal(0xb0713f, 0x24282a), pal(0x5f7a4e, 0x24282a), pal(0xc89a68, 0x3a3230)] };
}

/* ---------------- signs ---------------- */
export function stopsign(_v: number): Built {
  const b = new BlueprintBuilder('stopsign', 161), M = { mat: Mat.Metal, strong: 0.5 };
  b.addBox({ ...M, c: [0, 0.35, 0], s: [0.06, 0.7, 0.04], face: f(Tex.Steel), anchor: true }); b.addBox({ ...M, strong: 2, c: [0, 1.8, 0], s: [0.055, 2.2, 0.035], face: f(Tex.Steel) });
  const R = 0.4, y = 2.42; const id = prism(b, { ...M, o: [0, y, 0.02], u: X, v: Y, t: 0.006, outline: ngon(8, R, 0.5), front: f(Tex.Metal), back: f(Tex.Steel), edge: f(Tex.Steel) });
  decal(b, id, ngon(8, R * 0.945, 0.5).map(p => [p[0], y + p[1], 0.029] as V3), f(Tex.Metal, 1)); text(b, id, 'STOP', { o: [0, y - 0.125, 0.032], u: X, v: Y, h: 0.25, weight: 0.95, face: f(Tex.Metal), squash: 0.64 });
  for (const dy of [-0.2, 0.24]) fuse(b, M, () => { lathe(b, { ...M, c: [0, y + dy, 0.026], rot: RX(Math.PI / 2), prof: [[0.012, 0], [0.012, 0.008], [0, 0.011]], seg: 6, face: f(Tex.Steel) }); });
  b.anchorBelow(0); b.value = 250; return { bp: b.build(), batch: true, palettes: [pal(0xc01c1c)] };
}
const XR = roads.filter(r => r.axis === 'x'), ZR = roads.filter(r => r.axis === 'z');
export const STREET_SIGNS = XR.length * ZR.length;
/** Variant of 'streetsign' that names the crossing of XR[row] and ZR[col]. Place with yaw 0. */
export const streetSignVariant = (row: number, col: number) => row * ZR.length + col;
export function streetsign(v: number): Built {
  const b = new BlueprintBuilder('streetsign' + v, 171), M = { mat: Mat.Metal, strong: 0.5 }; const xr = XR[Math.floor(v / ZR.length) % XR.length], zr = ZR[v % ZR.length];
  tube(b, { ...M, a: [0, 0, 0], b: [0, 0.6, 0], r: 0.032, seg: 8, face: f(Tex.Steel), anchor: true }); tube(b, { ...M, strong: 2, a: [0, 0.6, 0], b: [0, 2.72, 0], r: 0.032, seg: 8, face: f(Tex.Steel) });
  const blade = (name: string, y: number, yaw: number) => {
    const h = 0.115, w = textWidth(name, h, 0.78) + 0.16; b.push([0, y, 0], yaw);
    const id = fuse(b, M, () => { b.addBox({ ...M, c: [0, 0.1, 0], s: [w, 0.2, 0.008], face: f(Tex.Metal, 1) }); b.addBox({ ...M, c: [0, 0, 0], s: [0.05, 0.03, 0.03], face: f(Tex.Steel) }); });
    for (const s of [1, -1]) { const u: V3 = [s, 0, 0], z = s * 0.0065; const q = (x: number, yy: number): V3 => [s * x, yy, z]; const e = 0.011, hw = w / 2 - 0.008, t = 0.192, o = 0.008; for (const r of [[-hw, o, hw, o + e], [-hw, t - e, hw, t], [-hw, o + e, -hw + e, t - e], [hw - e, o + e, hw, t - e]]) decal(b, id, [q(r[0], r[1]), q(r[2], r[1]), q(r[2], r[3]), q(r[0], r[3])], f(Tex.Metal)); text(b, id, name, { o: [0, 0.1 - h / 2, z], u, v: Y, h, weight: 0.85, squash: 0.78, face: f(Tex.Metal) }); }
    b.pop();
  };
  blade(xr.name, 2.73, 0); blade(zr.name, 2.95, Math.PI / 2);
  b.anchorBelow(0); b.value = 220; return { bp: b.build(), batch: true, palettes: [pal(0x14663e)] };
}
export function billboard(v: number): Built {
  const b = new BlueprintBuilder('billboard' + v, 191 + v), S = { mat: Mat.Metal, strong: 1.5 }, steel = f(Tex.Metal, 1); const W = 6, H = 3, y0 = 2.6;
  for (const x of [-1.9, 1.9]) {
    fuse(b, { ...S, strong: 0.8, anchor: true }, () => { b.addBox({ ...S, c: [x, 0.06, -0.12], s: [0.5, 0.12, 0.5], face: f(Tex.Concrete) }); b.addBox({ ...S, c: [x, 0.5, -0.12], s: [0.2, 0.8, 0.2], face: steel }); });
    timber(b, { ...S, a: [x, 0.9, -0.12], b: [x, y0 + H - 0.2, -0.12], w: 0.18, h: 0.18, parts: 3, face: steel, end: Tex.Steel });
    timber(b, { ...S, a: [x, 0.12, -1.5], b: [x, 3.0, -0.2], w: 0.09, h: 0.09, face: steel, end: Tex.Steel, parts: 2 }); b.addBox({ ...S, c: [x, 0.05, -1.5], s: [0.35, 0.1, 0.35], face: f(Tex.Concrete) });
  }
  for (const y of [y0 + 0.35, y0 + H - 0.4]) timber(b, { ...S, a: [-W / 2 + 0.05, y, 0.02], b: [W / 2 - 0.05, y, 0.02], w: 0.08, h: 0.12, parts: 3, face: steel, end: Tex.Steel });
  const from = vertCount(b); b.addPanel({ mat: Mat.Wood, pattern: 'voronoi', cell: 1.05, t: 0.03, front: f(Tex.PizzaSign), back: Tex.Plywood, edge: Tex.Plywood, o: [-W / 2, y0, 0.065], u: X, v: Y, w: W, h: H }); fitUV(b, from, Tex.PizzaSign, W, H);
  for (const [a, c] of [[[-W / 2 - 0.06, y0 - 0.05], [W / 2 + 0.06, y0 - 0.05]], [[-W / 2 - 0.06, y0 + H + 0.05], [W / 2 + 0.06, y0 + H + 0.05]], [[-W / 2 - 0.05, y0], [-W / 2 - 0.05, y0 + H]], [[W / 2 + 0.05, y0], [W / 2 + 0.05, y0 + H]]] as [V2, V2][]) timber(b, { mat: Mat.Wood, a: [a[0], a[1], 0.08], b: [c[0], c[1], 0.08], w: 0.09, h: 0.1, up: a[0] === c[0] ? [0, 0, 1] : [0, 1, 0], parts: 2, face: f(Tex.WoodFine, 2) });
  // slogan board under the picture
  const sl = ['WE DELIVER THROUGH ANYTHING', 'YOUR DOOR IS OPTIONAL'][v]; for (const s of [-1, 1]) void s; const bd = b.addBox({ mat: Mat.Wood, c: [0, y0 - 0.36, 0.08], s: [5.2, 0.5, 0.04], face: f(Tex.Metal, 3) }); text(b, bd, sl, { o: [0, y0 - 0.475, 0.1035], u: X, v: Y, h: 0.25, weight: 1.55, face: f(Tex.Metal, 4), squash: 0.8 });
  for (const x of [-1.9, 1.9]) fuse(b, { ...S, strong: 0.6 }, () => { chain(b, [[x, y0 + H + 0.08, 0.02], [x, y0 + H + 0.35, 0.3], [x, y0 + H + 0.35, 0.85]], [0.02, 0.02, 0.02], { ...S, seg: 6, face: steel }); lathe(b, { ...S, c: [x, y0 + H + 0.24, 0.92], rot: RX(-0.5), prof: [[0.17, 0], [0.13, 0.08], [0.04, 0.14]], seg: 12, face: steel, cap: glow(5) }); });
  b.anchorBelow(0); b.value = 6500; return { bp: b.build(), batch: false, lamp: [0, y0 + H, 1.6], palettes: [pal(0x5a6064, 0xe8e2d4, 0x1f4a36, 0xf6e8c4, 0xffe2b0), pal(0x5a6064, 0xd8d2c4, 0xa8221c, 0xfdf0d2, 0xffe2b0)] };
}
export function busstop(_v: number): Built {
  const b = new BlueprintBuilder('busstop', 211), S = { mat: Mat.Metal, strong: 0.8 }, steel = f(Tex.Metal, 1), W = 3.4, D = 1.35, H = 2.35;
  for (const x of [-W / 2, 0, W / 2]) b.addBox({ ...S, c: [x, H / 2, -D / 2], s: [0.07, H, 0.07], face: steel, anchor: true });
  for (const x of [-W / 2]) b.addBox({ ...S, c: [x, H / 2, D / 2 - 0.12], s: [0.07, H, 0.07], face: steel, anchor: true });
  b.addBox({ ...S, c: [W / 2, H / 2, D / 2 - 0.12], s: [0.07, H, 0.07], face: steel, anchor: true });
  for (const x of [-W / 2, 0, W / 2]) timber(b, { ...S, a: [x, H + 0.035, -D / 2 - 0.06], b: [x, H + 0.1, D / 2 + 0.2], w: 0.06, h: 0.07, face: steel, end: steel });
  const Rl = D + 0.4, cy = Math.cos(0.041), sy = Math.sin(0.041); for (const s of [0, 1]) b.addBox({ ...S, c: [(s - 0.5) * (W / 2 + 0.12), H + 0.125, 0.08], s: [W / 2 + 0.11, 0.035, Rl], rot: RX(-0.041), face: f(Tex.Metal, 2), ny: f(Tex.Metal) }); void cy; void sy;
  b.addBox({ ...S, c: [0, H + 0.1, D / 2 + 0.3], s: [W + 0.26, 0.17, 0.05], face: f(Tex.Metal, 2) });
  const fascia = b.pieces.length - 1; text(b, fascia, 'BASIL STREET - DOWNTOWN', { o: [0, H + 0.055, D / 2 + 0.329], u: X, v: Y, h: 0.09, weight: 0.9, face: f(Tex.Metal) });
  for (const y of [0.22, H - 0.12]) for (const s of [-1, 1]) b.addBox({ ...S, c: [s * W / 4, y, -D / 2], s: [W / 2 - 0.07, 0.05, 0.045], face: steel });
  // glass back in four panes, glass side on the left, light box with the ad on the right
  for (const s of [-1, 1]) for (const k of [0, 1]) b.addGlass({ o: [s * W / 4 + (k - 1) * (W / 4 - 0.04) + 0.002, 0.245, -D / 2 - 0.006], u: X, v: Y, w: W / 4 - 0.044, h: H - 0.39, tint: 3 });
  for (const y of [0.22, H - 0.12]) b.addBox({ ...S, c: [-W / 2, y, -0.06], s: [0.045, 0.05, D - 0.19], face: steel }); b.addGlass({ o: [-W / 2 - 0.006, 0.245, D / 2 - 0.16], u: [0, 0, -1], v: Y, w: D - 0.2, h: H - 0.39, tint: 3 });
  const ad = fuse(b, { ...S, mass: 60 }, () => { b.addBox({ ...S, c: [W / 2, 1.2, -0.06], s: [0.13, 1.85, D - 0.2], face: steel }); }); void ad;
  for (const s of [-1, 1]) { const u: V3 = [0, 0, -s], x = W / 2 + s * 0.068, h0 = 0.36, h1 = 2.04, z = 0.48; decal(b, ad, [[x, h0, -0.06 + s * z], [x, h0, -0.06 - s * z], [x, h1, -0.06 - s * z], [x, h1, -0.06 + s * z]], { tex: Tex.PizzaSign }, [[0.14, 0], [0.86, 0], [0.86, 1], [0.14, 1]]); void u; }
  for (const x of [-1.15, 0.55]) fuse(b, { ...S, anchor: true }, () => { b.addBox({ ...S, c: [x, 0.21, -0.32], s: [0.05, 0.42, 0.05], face: steel }); b.addBox({ ...S, c: [x, 0.42, -0.32], s: [0.05, 0.03, 0.36], face: steel }); });
  for (let i = 0; i < 3; i++) b.addBox({ mat: Mat.Wood, c: [-0.3, 0.45, -0.2 - i * 0.12], s: [2.1, 0.03, 0.1], face: f(Tex.WoodFine, 4) });
  // flag pole
  tube(b, { ...S, a: [W / 2 + 0.62, 0, 1.05], b: [W / 2 + 0.62, 2.7, 1.05], r: 0.03, seg: 8, face: f(Tex.Steel), anchor: true }); const fl = b.addBox({ ...S, c: [W / 2 + 0.62, 2.5, 1.105], s: [0.42, 0.42, 0.02], face: f(Tex.Metal, 2) }); text(b, fl, 'BUS', { o: [W / 2 + 0.62, 2.43, 1.1185], u: X, v: Y, h: 0.15, face: f(Tex.Metal), weight: 1 }); void RY; void RZ; void NX;
  b.anchorBelow(0); b.value = 5200; return { bp: b.build(), batch: false, palettes: [pal(0x3c444a, 0x1f5a86, 0xd8f0ee, 0xb88450)] };
}
export function fountain(_v: number): Built {
  const b = new BlueprintBuilder('fountain', 231), C = { mat: Mat.Concrete }, st = f(Tex.Concrete, 1), n = 12, R0 = 1.75, R1 = 2.05, H = 0.52;
  // low step, wall and coping in twelve blocks
  const wedge = (r0: number, r1: number, y0: number, y1: number, i: number, gap: number, face: ReturnType<typeof f>, inner = face) => { const a0 = (i + gap) / n * Math.PI * 2, a1 = (i + 1 - gap) / n * Math.PI * 2; const p = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r]; const v = [p(r0, a0, y0), p(r1, a0, y0), p(r1, a1, y0), p(r0, a1, y0), p(r0, a0, y1), p(r1, a0, y1), p(r1, a1, y1), p(r0, a1, y1)]; return b.addSolid(v, [{ i: [0, 1, 2, 3], f: face }, { i: [7, 6, 5, 4], f: face }, { i: [2, 1, 5, 6], f: face }, { i: [0, 3, 7, 4], f: inner }, { i: [1, 0, 4, 5], f: face }, { i: [3, 2, 6, 7], f: face }], C); };
  for (let i = 0; i < n; i++) { fuse(b, { ...C, anchor: true }, () => { wedge(R0, R1, 0.06, H, i, 0.0, f(Tex.Stone, 1), f(Tex.Tile, 2)); wedge(R0, R1 + 0.08, 0, 0.09, i, 0, st); }); wedge(R0 - 0.06, R1 + 0.07, H + 0.001, H + 0.08, i, 0.004, st); }
  // water: glossy tinted disc in four quarters
  for (let q = 0; q < 4; q++) { const o: V2[] = [[0, 0]]; for (let i = 0; i <= 3; i++) { const a = (q * 3 + i) / 12 * Math.PI * 2; o.push([Math.cos(a) * (R0 - 0.02), Math.sin(a) * (R0 - 0.02)]); } prism(b, { mat: Mat.Tile, o: [0, 0, 0], u: X, v: [0, 0, -1], t: 0.4, outline: o, front: f(Tex.Ceramic, 3), back: st, edge: st, anchor: true }); }
  const S = { ...C, seg: 14, face: st }; lathe(b, { ...S, c: [0, 0.4, 0], prof: [[0.42, 0], [0.42, 0.06], [0.3, 0.12], [0.2, 0.2], [0.16, 0.42], [0.2, 0.62], [0.24, 0.66]] });
  lathe(b, { ...S, c: [0, 1.06, 0], prof: [[0.22, 0], [0.55, 0.1], [0.86, 0.26], [0.9, 0.3], [0.86, 0.33], [0.8, 0.29], [0, 0.285]], bands: [, , , , , f(Tex.Ceramic, 3)], seg: 18, crease: 0.5 });
  lathe(b, { ...S, c: [0, 1.345, 0], prof: [[0.2, 0], [0.13, 0.1], [0.1, 0.32], [0.15, 0.5]] }); lathe(b, { ...S, c: [0, 1.845, 0], prof: [[0.14, 0], [0.34, 0.09], [0.48, 0.19], [0.5, 0.22], [0.46, 0.24], [0.42, 0.21], [0, 0.205]], bands: [, , , , , f(Tex.Ceramic, 3)], seg: 16, crease: 0.5 });
  lathe(b, { ...S, c: [0, 2.05, 0], prof: [[0.09, 0], [0.06, 0.1], [0.1, 0.2], [0.13, 0.3], [0.08, 0.4], [0.03, 0.47], [0, 0.5]], crease: 0.3 });
  b.anchorBelow(0); b.value = 9000; void rectPoly; return { bp: b.build(), water: true, batch: false, palettes: [pal(0xe6dfd0, 0xa8d0cc, 0x3f7f86)] };
}
