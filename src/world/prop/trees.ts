/** Trees, bushes, hedges and flower beds. Slots: 1-3 leaf tints, 4 bark, 5 secondary. */
import { BlueprintBuilder } from '../../core/blueprint.ts';
import { Mat, Tex } from '../../core/materials.ts';
import { type V2, type V3, add, len, lerp, mad, mul, norm, sub } from '../../core/math.ts';
import { type B, type Built, chain, decal, f, fuse, lathe, leaves, pal, tube } from './util.ts';

interface Crown { trunk: V3[]; tr: number[]; cc: V3; cr: V3; limbs: number; limbR: number; clusters: number; cluster: V3; cards: number; size: V2; tex: Tex; low: number; bark: number; barkTex: Tex; lift: number; wild?: number; twigR: number; reach?: number }

/** Trunk, limbs growing into the crown, a twig to every clump, clumps spread over the crown ellipsoid. */
function crownTree(b: B, o: Crown) {
  const R = b.rng, wood = { mat: Mat.Bark, strong: 3, face: f(o.barkTex, o.bark), cap: Tex.WoodRings };
  const nT = o.trunk.length; // root flare is the weak foot: the tree snaps there and falls as a whole
  const t0 = o.trunk[0], foot: V3 = [t0[0], 0.205, t0[2]];
  lathe(b, { mat: Mat.Bark, strong: 1.6, c: t0, prof: [[o.tr[0] * 1.75, 0], [o.tr[0] * 1.3, 0.09], [o.tr[0] * 1.02, 0.22]], seg: 9, face: f(o.barkTex, o.bark), cap: Tex.WoodRings, anchor: true });
  const main = chain(b, [foot, ...o.trunk.slice(1)], [o.tr[0] * 1.02, ...o.tr.slice(1)], { ...wood, seg: 9 });
  const nodes: V3[] = []; const top = o.trunk[nT - 1], fork = o.trunk[nT - 2], leadR = o.tr[nT - 1];
  nodes.push(top);
  const az0 = R.range(0, 6.28);
  for (let i = 0; i < o.limbs; i++) {
    const az = az0 + i / o.limbs * Math.PI * 2 + R.range(-0.3, 0.3), el = R.range(-0.1, 0.5), k = (o.reach ?? 0.5) * R.range(0.88, 1.12);
    const end: V3 = [o.cc[0] + Math.cos(az) * o.cr[0] * k, o.cc[1] + el * o.cr[1] * 0.6, o.cc[2] + Math.sin(az) * o.cr[2] * k];
    const h = R.range(0.1, 0.95), s = mad(fork, sub(top, fork), h), start = mad(s, [Math.cos(az), 0.3, Math.sin(az)], leadR * 0.55); const mid = mad(mad(start, sub(end, start), 0.5), [0, 1, 0], -0.12 * len(sub(end, start)) + o.lift);
    const r = o.limbR * R.range(0.85, 1.1); chain(b, [start, mid, end], [r, r * 0.74, r * 0.45], { ...wood, seg: 7 }); nodes.push(mid, end);
  }
  for (let i = 0; i < o.clusters; i++) {
    const y = 1 - (i + 0.35) / o.clusters * (1 - o.low), a = i * 2.39996 + R.range(-0.25, 0.25), s = Math.sqrt(Math.max(0, 1 - y * y)); const d: V3 = [Math.cos(a) * s, y, Math.sin(a) * s], k = R.range(0.56, 0.8) * (y > 0.8 ? 0.88 : 1);
    const c: V3 = [o.cc[0] + d[0] * o.cr[0] * k, o.cc[1] + d[1] * o.cr[1] * k, o.cc[2] + d[2] * o.cr[2] * k]; const q = R.range(0.78, 1.18), r = mul(o.cluster, q);
    let best = nodes[0], bd = 1e9; for (const n of nodes) { const v = sub(c, n), l = len(v) + Math.max(0, n[1] - c[1]) * 1.2; if (l < bd) { bd = l; best = n; } }
    const dir = norm(sub(c, best)), tip = mad(c, dir, -Math.min(r[0] * 0.3, len(sub(c, best)) * 0.4)); tube(b, { ...wood, a: best, b: tip, r: o.twigR * lerp(0.8, 1.2, R.next()), r2: o.twigR * 0.4, seg: 5 });
    leaves(b, { tip, c, r, n: o.cards, size: o.size, tex: o.tex, tint: 1 + (i % 3), cc: o.cc, cr: mul(o.cr, 1.05), mass: 5, strong: 3, wild: o.wild, upright: 0.45, lump: 0.58 });
  }
  return main;
}

const LEAF_OAK = [[0xe6f0c4, 0xd2e0a6, 0xf2eebc, 0xd8cdbf], [0xd6e8b8, 0xc4d8a0, 0xe4e6b0, 0xcfc4b6], [0xf4eec0, 0xe0dca4, 0xfff0c0, 0xe0d2c0]];
export function oak(v: number): Built {
  const b = new BlueprintBuilder('oak' + v, 410 + v * 17); const S = [1, 0.84, 1.12][v]; const w = (k: number) => b.rng.range(-k, k) * S;
  crownTree(b, { trunk: [[0, 0, 0], [w(0.06), 1.15 * S, w(0.06)], [w(0.13), 2.3 * S, w(0.13)], [w(0.2), 3.3 * S, w(0.2)], [w(0.35), 5.3 * S, w(0.35)]], tr: [0.31 * S, 0.255 * S, 0.225 * S, 0.2 * S, 0.1 * S],
    cc: [0, 5.6 * S, 0], cr: [[3.75, 3.0, 3.55], [3.3, 3.1, 3.3], [4.1, 3.0, 3.8]][v].map(x => x * S) as V3, limbs: [5, 5, 6][v], limbR: 0.115 * S, clusters: [23, 21, 23][v], cluster: mul([1.3, 1.08, 1.3], S), cards: 33, size: [0.68, 1.0], tex: Tex.LeafBroad, low: -0.5, bark: 4, barkTex: Tex.Bark, lift: 0.1, twigR: 0.05 });
  b.anchorBelow(0); b.value = 1800; return { bp: b.build(), batch: false, palettes: LEAF_OAK.map(p => pal(...p)) };
}
const LEAF_MAPLE = [[0xff8a48, 0xff7a40, 0xff9c58, 0xd0c4ba], [0xff5838, 0xff4830, 0xff6c44, 0xc8bcb4], [0xffb050, 0xffa048, 0xffc060, 0xd6cabc], [0xf04038, 0xe03430, 0xff5440, 0xc4b8b0]];
export function maple(v: number): Built {
  const b = new BlueprintBuilder('maple' + v, 520 + v * 13); const S = [1, 0.8, 1.1][v]; const w = (k: number) => b.rng.range(-k, k) * S;
  crownTree(b, { trunk: [[0, 0, 0], [w(0.04), 1.0 * S, w(0.04)], [w(0.08), 1.95 * S, w(0.08)], [w(0.12), 2.9 * S, w(0.12)], [w(0.2), 5.4 * S, w(0.2)]], tr: [0.2 * S, 0.17 * S, 0.15 * S, 0.135 * S, 0.06 * S],
    cc: [0, 4.95 * S, 0], cr: mul([2.55, 2.85, 2.55], S), limbs: 5, limbR: 0.075 * S, clusters: 21, cluster: mul([1.05, 1.0, 1.05], S), cards: 33, size: [0.56, 0.84], tex: Tex.LeafBroad, low: -0.6, bark: 4, barkTex: Tex.Bark, lift: 0.25, twigR: 0.036 });
  b.anchorBelow(0); b.value = 1400; return { bp: b.build(), batch: false, palettes: LEAF_MAPLE.map(p => pal(...p)) };
}
const LEAF_BIRCH = [[0xf4f0a0, 0xe4e88c, 0xfff4a8, 0xe9e4da, 0x2e2a28], [0xffe070, 0xf8d058, 0xfff090, 0xece8e0, 0x2c2826], [0xd8ea9c, 0xc8dc88, 0xe8f0a8, 0xe4dfd4, 0x332e2a]];
export function birch(v: number): Built {
  const b = new BlueprintBuilder('birch' + v, 630 + v * 19); const stems = [1, 2, 1][v], H = [8.6, 7.4, 9.6][v]; const R = b.rng;
  for (let s = 0; s < stems; s++) {
    const lx = stems > 1 ? (s ? 0.62 : -0.62) : 0.25, x0 = stems > 1 ? (s ? 0.16 : -0.16) : 0, h = H * (s ? 0.86 : 1), r0 = stems > 1 ? 0.1 : 0.125; const P = (t: number): V3 => [x0 + lx * t * t * 1.3 + Math.sin(t * 5 + s) * 0.06, h * t, Math.cos(t * 4 + s * 2) * 0.09 - 0.09];
    const from = b.pieces.length; const pts = [0, 0.13, 0.27, 0.42, 0.58, 0.76, 0.93].map(P), rr = [1.02, 0.94, 0.85, 0.72, 0.56, 0.36, 0.14].map(k => k * r0); pts[0] = [x0, 0.16, 0];
    lathe(b, { mat: Mat.Bark, strong: 1.6, c: [x0, 0, 0], prof: [[r0 * 1.6, 0], [r0 * 1.2, 0.07], [r0 * 1.02, 0.16]], seg: 8, face: f(Tex.Stucco, 4), cap: Tex.WoodRings, anchor: true });
    const ids = chain(b, pts, rr, { mat: Mat.Bark, strong: 3, face: f(Tex.Stucco, 4), cap: Tex.WoodRings, seg: 8, phase: 0.3 }); void from;
    // black lenticels and branch scars wrapped around the white bark
    ids.slice(0, 5).forEach((id, i) => { const A = pts[i], C = pts[i + 1]; const n = [13, 14, 12, 9, 6][i]; for (let k = 0; k < n; k++) { const t = (k + R.range(0.15, 0.85)) / n, a = R.range(0, 6.28), wd = R.range(0.4, 1.3), hh = R.range(0.008, 0.024) * (R.chance(0.22) ? 2.2 : 1); const c = mad(A, sub(C, A), t), r = lerp(rr[i], rr[i + 1], t) * 1.02 + 0.002; const q = (aa: number, y: number): V3 => [c[0] + Math.cos(aa) * r, c[1] + y, c[2] + Math.sin(aa) * r]; decal(b, id, [q(a + wd / 2, -hh * 0.4), q(a, -hh), q(a - wd / 2, -hh * 0.4), q(a - wd / 2, hh * 0.4), q(a, hh), q(a + wd / 2, hh * 0.4)], f(Tex.Stucco, 5, 0.9)); } });
    const n = stems > 1 ? 11 : 20; const cc = add(P(0.66), [0, 0, 0]), cr: V3 = stems > 1 ? [1.35, h * 0.34, 1.35] : [1.75, h * 0.37, 1.75];
    for (let i = 0; i < n; i++) {
      const t = lerp(0.34, 0.97, (i + 0.5) / n), a = i * 2.39996 + s, sp = Math.sin(Math.PI * Math.pow((t - 0.24) / 0.76, 0.8)) * cr[0] * 0.66 * R.range(0.8, 1.15) + (i === n - 1 ? 0 : 0.12); const st = P(t - 0.05); const tip: V3 = [st[0] + Math.cos(a) * sp * 0.75, h * t + 0.12, st[2] + Math.sin(a) * sp * 0.75], c: V3 = [st[0] + Math.cos(a) * sp, h * t - 0.05, st[2] + Math.sin(a) * sp];
      if (len(sub(tip, st)) > 0.12) tube(b, { mat: Mat.Bark, strong: 3, face: f(Tex.Stucco, 5), a: st, b: tip, r: 0.022, r2: 0.008, seg: 5 });
      leaves(b, { tip, c, r: [0.72, 0.85, 0.72], n: stems > 1 ? 24 : 26, size: [0.46, 0.74], upright: 0.5, tex: Tex.LeafBroad, tint: 1 + (i % 3), cc, cr, mass: 2.5, strong: 3, aoMin: 0.45, lump: 0.3, hullK: 0.4 });
    }
  }
  b.anchorBelow(0); b.value = 1200; return { bp: b.build(), batch: false, palettes: LEAF_BIRCH.map(p => pal(...p)) };
}
const LEAF_PINE = [[0xd8e8d0, 0xc4d8c0, 0xe8eed0, 0xc8b8ac], [0xc8e0e0, 0xb4d0d4, 0xd4e8dc, 0xc0b4ac], [0xe4ecc0, 0xd0dcb0, 0xf0f0c8, 0xd0beae]];
export function pine(v: number): Built {
  const b = new BlueprintBuilder('pine' + v, 740 + v * 23), R = b.rng, H = [10, 8.4, 11.6][v], base = [1.25, 0.7, 1.9][v], RB = [2.35, 2.15, 2.3][v], r0 = 0.17 * H / 10;
  const n = 6, T = (y: number): V3 => [Math.sin(y * 0.5) * 0.05, y, Math.cos(y * 0.6) * 0.05]; const rad = (y: number) => r0 * (1 - y / H) + 0.015; const ys = Array.from({ length: n + 1 }, (_, i) => i ? H * 0.97 * Math.pow(i / n, 0.95) : 0.2);
  lathe(b, { mat: Mat.Bark, strong: 1.6, c: [0, 0, 0], prof: [[r0 * 1.7, 0], [r0 * 1.25, 0.08], [r0 * 1.02, 0.2]], seg: 8, face: f(Tex.Bark, 4), cap: Tex.WoodRings, anchor: true });
  chain(b, ys.map((y, i) => i ? T(y) : [0, y, 0.05] as V3), ys.map(rad), { mat: Mat.Bark, strong: 3, face: f(Tex.Bark, 4), cap: Tex.WoodRings, seg: 8 });
  const tiers = [13, 12, 14][v]; let id = 0; const cc: V3 = [0, H * 0.42, 0], cr: V3 = [RB * 1.05, H * 0.62, RB * 1.05];
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = lerp(base, H * 0.95, Math.pow(k, 0.92)), rr = Math.max(0.22, RB * Math.pow(1 - k, 0.82) * R.range(0.92, 1.08)) , sectors = k > 0.78 ? 1 : k > 0.42 ? 2 : 3, a0 = R.range(0, 6.28); const step = H / tiers;
    for (let s = 0; s < sectors; s++) {
      const am = a0 + (s + 0.5) / sectors * Math.PI * 2, span = Math.PI * 2 / sectors; const pos: number[] = [], uv: number[] = [], nrm: number[] = [], ao: number[] = []; const c: V3 = sectors === 1 ? T(y) : [Math.cos(am) * rr * 0.45, y - rr * 0.12, Math.sin(am) * rr * 0.45];
      const row = (n: number, r0: number, r1: number, drop0: number, drop1: number, wd: number, up: number) => { for (let i = 0; i < n; i++) {
        const a = am + ((i + R.range(0.2, 0.8)) / n - 0.5) * span, ca = Math.cos(a), sa = Math.sin(a), q = R.range(0.9, 1.12), tw = R.range(-0.22, 0.22); const A: V3 = [ca * r0, y - drop0 + up, sa * r0], C: V3 = [ca * r1 * q, y - drop1 * q + up, sa * r1 * q]; const side: V3 = [-sa * wd / 2, tw * wd, ca * wd / 2];
        const vs: [V3, V2, number][] = [[sub(A, side), [0, 0], 0], [add(A, side), [1, 0], 0], [add(C, side), [1, 1], 1], [sub(C, side), [0, 1], 1]];
        for (const j of [0, 1, 2, 0, 2, 3]) { const [p, t2, o] = vs[j]; pos.push(...sub(p, c)); uv.push(...t2); nrm.push(...norm([ca + (p[0] - ca * r1) * 0.5, 0.55, sa + (p[2] - sa * r1) * 0.5])); ao.push(lerp(0.3, 1, o) * (0.7 + 0.3 * k)); }
      } };
      const cov = Math.max(3, Math.round(rr * span / 0.4)), wd = Math.min(1.2, 0.5 + rr * 0.32), lift = 0.1 + step * 0.35;
      row(cov, 0.03, rr, 0, rr * 0.36 + 0.1, wd, lift); row(cov, rr * 0.1, rr * 0.86, 0.02, rr * 0.36 + step * 0.55 + 0.1, wd, lift * 0.6); row(Math.max(2, Math.round(cov * 0.6)), 0.02, rr * 0.55, -0.1, step * 0.55, wd * 0.8, step * 0.75);
      const inner = 0.02, hw = Math.min(0.6, rr * 0.35), hh = 0.2; const hull: V3[] = sectors === 1 ? [-1, 1].flatMap(x => [-1, 1].flatMap(yy => [-1, 1].map(z => [x * rr * 0.3, yy * hh, z * rr * 0.3] as V3))) : [-1, 1].flatMap(sg => [-1, 1].flatMap(yy => [inner, rr * 0.75].map(r => { const w = r === inner ? 0.05 : hw; return sub([Math.cos(am) * r - Math.sin(am) * w * sg, y - r * 0.3 + yy * hh, Math.sin(am) * r + Math.cos(am) * w * sg], c); })));
      b.addMesh({ mat: Mat.Foliage, bucket: 'foliage', c, pos, uv, nrm, hull, face: { tex: Tex.LeafPine, tint: 1 + (id++ % 3) }, mass: 3 + rr * 2.5, strong: 3 }); const K = b['buckets'].foliage, s0 = K.piece.length - ao.length; ao.forEach((q, i) => { K.info[(s0 + i) * 4 + 2] = Math.round(q * 255); });
      // bough you can see from below
      if (k < 0.42) tube(b, { mat: Mat.Bark, strong: 3, face: f(Tex.Bark, 4, 0.7), a: [Math.cos(am) * 0.03, y + 0.05, Math.sin(am) * 0.03], b: [Math.cos(am) * rr * 0.7, y - rr * 0.22, Math.sin(am) * rr * 0.7], r: 0.035, r2: 0.012, seg: 5 });
    }
  }
  b.anchorBelow(0); b.value = 1500; return { bp: b.build(), batch: false, palettes: LEAF_PINE.map(p => pal(...p)) };
}

const HEDGE_PAL = [[0xe6f2cc, 0xd4e4b6, 0xf2f4cc, 0x6b5a48, 0x5f7a3c], [0xd2e6c4, 0xc0d8b0, 0xe0ecc4, 0x6b5a48, 0x52703a]];
export function bush(v: number): Built {
  const b = new BlueprintBuilder('bush' + v, 850 + v), R = b.rng; const r: V3 = [[0.72, 0.6, 0.68], [0.95, 0.5, 0.75], [0.5, 0.75, 0.5]][v] as V3, cc: V3 = [0, r[1] * 0.92, 0];
  const stem = fuse(b, { mat: Mat.Wood, anchor: true }, () => { for (let i = 0; i < 4; i++) { const a = i * 1.7 + 0.4; tube(b, { mat: Mat.Wood, a: [Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05], b: [Math.cos(a) * r[0] * 0.4, cc[1] * 0.95, Math.sin(a) * r[2] * 0.4], r: 0.025, r2: 0.012, seg: 5, face: f(Tex.Bark, 4) }); } }); void stem;
  const n = 5; for (let i = 0; i < n; i++) { const a = i / (n - 1) * 6.283 + R.range(-0.2, 0.2), top = i === n - 1; const c: V3 = top ? [0, cc[1] + r[1] * 0.38, 0] : [Math.cos(a) * r[0] * 0.46, cc[1] - r[1] * 0.16, Math.sin(a) * r[2] * 0.46]; leaves(b, { tip: top ? [0, cc[1] * 0.88, 0] : [c[0] * 0.55, c[1] * 0.92, c[2] * 0.55], c, r: [r[0] * 0.56, r[1] * 0.66, r[2] * 0.56], n: 28, size: [0.32, 0.48], tex: Tex.LeafHedge, tint: 1 + i % 3, cc, cr: r, mass: 1.5, wild: 0.45, aoMin: 0.35, hullK: 0.85, fold: 0.45 }); }
  b.anchorBelow(0); b.value = 60; return { bp: b.build(), batch: true, palettes: [HEDGE_PAL[0], HEDGE_PAL[1], [0xffc890, 0xf0b078, 0xffd8a0, 0x6b5a48, 0x4a2c18]].map(p => pal(...p)) };
}
export function hedge(v: number): Built {
  const b = new BlueprintBuilder('hedge' + v, 900 + v), R = b.rng, L = 2, H = 1.1, D = 0.62, n = 4; const cc: V3 = [0, 0.5, 0];
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n * L - L / 2, w = L / n; const bump = v ? R.range(-0.06, 0.09) : R.range(-0.015, 0.015);
    fuse(b, { mat: Mat.Wood, anchor: true }, () => { for (const z of [-0.1, 0.12]) tube(b, { mat: Mat.Wood, a: [x + R.range(-0.08, 0.08), 0, z], b: [x + R.range(-0.1, 0.1), 0.34, z * 1.4], r: 0.024, r2: 0.016, seg: 5, face: f(Tex.Bark, 4) }); });
    // dense dark heart plus leaf cards on the clipped faces
    const pos: number[] = [], uv: number[] = [], nrm: number[] = [], ao: number[] = []; const hc: V3 = [x, 0.6, 0], hy = H + bump;
    const card = (p: V3, g: V3, sz: number, sh: V3) => { g = norm(g); let e1 = norm(Math.abs(g[1]) > 0.8 ? [g[1], -g[0], 0] : [g[2], 0, -g[0]]); const r = R.range(-3.14, 3.14); const e2: V3 = [g[1] * e1[2] - g[2] * e1[1], g[2] * e1[0] - g[0] * e1[2], g[0] * e1[1] - g[1] * e1[0]]; const u = add(mul(e1, Math.cos(r)), mul(e2, Math.sin(r))), w2 = add(mul(e2, Math.cos(r)), mul(e1, -Math.sin(r))); const q: [V3, V2][] = [[mad(mad(p, u, -sz), w2, -sz), [0, 0]], [mad(mad(p, u, sz), w2, -sz), [1, 0]], [mad(mad(p, u, sz), w2, sz), [1, 1]], [mad(mad(p, u, -sz), w2, sz), [0, 1]]]; for (const j of [0, 1, 2, 0, 2, 3]) { const pt = q[j][0]; pos.push(...sub(pt, hc)); uv.push(...q[j][1]); nrm.push(...norm(sh)); ao.push(lerp(0.4, 1, Math.min(1, Math.max(0, pt[1] / 0.75)))); } };
    for (const s of [-1, 1]) for (let a = 0; a < 3; a++) for (let k = 0; k < 4; k++) card([x + (a - 1) * w * 0.36 + (k % 2 - 0.5) * 0.06 + R.range(-0.03, 0.03), 0.24 + k * 0.23 + R.range(-0.04, 0.04) + bump * k * 0.25, s * (D / 2 - 0.05 + R.range(-0.03, 0.03) - k * 0.01)], [R.range(-0.4, 0.4), R.range(-0.2, 0.5), s], R.range(0.18, 0.225), [R.range(-0.3, 0.3), 0.25, s]);
    for (let a = 0; a < 2; a++) for (let k = 0; k < 3; k++) card([x + (a - 0.5) * w * 0.5, hy - 0.07 + R.range(-0.02, 0.02), (k - 1) * 0.19], [R.range(-0.25, 0.25), 1, R.range(-0.25, 0.25)], R.range(0.18, 0.22), [R.range(-0.2, 0.2), 1, (k - 1) * 0.5]);
    if (i === 0 || i === n - 1) for (let k = 0; k < 4; k++) for (let a = 0; a < 2; a++) card([(i ? 1 : -1) * (L / 2 - 0.05), 0.24 + k * 0.23, (a - 0.5) * 0.3], [i ? 1 : -1, R.range(-0.2, 0.4), R.range(-0.4, 0.4)], R.range(0.18, 0.21), [i ? 1 : -1, 0.25, 0]);
    fuse(b, { mat: Mat.Foliage, mass: 6 }, () => {
      b.addBox({ mat: Mat.Foliage, c: [x, 0.6 + bump / 2, 0], s: [w, 0.78 + bump, D - 0.2], face: f(Tex.Carpet, 5, 0.6), py: f(Tex.Carpet, 5, 0.8) });
      const id = b.addMesh({ mat: Mat.Foliage, bucket: 'foliage', c: hc, pos, uv, nrm, hull: [-1, 1].flatMap(a => [-1, 1].flatMap(d => [-1, 1].map(e => [a * w / 2, d * 0.42, e * (D / 2 - 0.08)] as V3))), face: { tex: Tex.LeafHedge, tint: 1 + i % 3 }, mass: 3 }); void id; const K = b['buckets'].foliage, s0 = K.piece.length - ao.length; ao.forEach((q, j) => { K.info[(s0 + j) * 4 + 2] = Math.round(q * 255); });
    });
  }
  b.anchorBelow(0); b.value = 120; return { bp: b.build(), batch: true, palettes: HEDGE_PAL.map(p => pal(...p)) };
}
export function flowers(v: number): Built {
  const b = new BlueprintBuilder('flowers' + v, 960 + v), R = b.rng; const L = [1.5, 1.0, 0.62][v], D = [0.62, 1.0, 0.62][v], round = v === 2;
  // edging and soil
  if (round) { lathe(b, { mat: Mat.Ceramic, c: [0, 0, 0], prof: [[0.17, 0], [0.24, 0.3], [0.28, 0.31], [0.28, 0.37], [0.23, 0.37], [0.21, 0.33]], seg: 12, face: f(Tex.Ceramic, 5), cap: f(Tex.Carpet, 4) }); }
  else { b.addBox({ mat: Mat.Wood, c: [0, 0.035, 0], s: [L - 0.1, 0.07, D - 0.1], face: f(Tex.Carpet, 4) }); const br = (x: number, z: number, s: V3) => b.addBox({ mat: Mat.Brick, c: [x, 0.05, z], s, face: f(Tex.Concrete, 5) }); const nx = Math.round(L / 0.36); for (let i = 0; i < nx; i++) for (const q of [-1, 1]) br(-L / 2 + (i + 0.5) * L / nx, q * D / 2, [L / nx - 0.012, 0.1, 0.09]); for (const q of [-1, 1]) for (const e of [-1, 1]) br(q * (L / 2 - 0.045), e * (D - 0.1) / 4, [0.09, 0.1, (D - 0.1) / 2 - 0.012]); }
  const y0 = round ? 0.33 : 0.07, n = round ? 1 : 4; for (let i = 0; i < n; i++) {
    const c: V3 = round ? [0, y0 + 0.2, 0] : L > D ? [(i + 0.5) / n * (L - 0.15) - (L - 0.15) / 2, y0 + 0.2, 0] : [(i % 2 - 0.5) * 0.45, y0 + 0.2, ((i >> 1) - 0.5) * 0.45]; const r: V3 = round ? [0.26, 0.2, 0.26] : [L > D ? 0.24 : 0.28, 0.18, L > D ? 0.24 : 0.28];
    fuse(b, { mat: Mat.Foliage, mass: 0.6, anchor: !round }, () => {
      b.addBox({ mat: Mat.Foliage, c: [c[0], y0 + 0.04, c[2]], s: [0.1, 0.08, 0.1], face: f(Tex.Carpet, 4) });
      leaves(b, { tip: [c[0], y0, c[2]], c: [c[0], c[1] - 0.1, c[2]], r: [r[0] * 0.9, 0.1, r[2] * 0.9], n: 8, size: [0.2, 0.28], tex: Tex.LeafHedge, tint: 1, cc: [c[0], y0, c[2]], cr: [0.35, 0.35, 0.35], aoMin: 0.45, wild: 0.6, mass: 0.3 });
      leaves(b, { tip: [c[0], y0, c[2]], c: [c[0], y0 + 0.17, c[2]], r: mul(r, 0.95), n: 9, stand: true, fold: 0.3, size: [0.32, 0.4], tex: Tex.Flower, tint: 2 + i % 2, cc: [c[0], y0, c[2]], cr: [0.35, 0.4, 0.35], aoMin: 0.8, wild: 0.35, mass: 0.3, upright: 1 });
    });
  }
  b.anchorBelow(0); b.value = 45; return { bp: b.build(), batch: true, palettes: [[0xe0ecc8, 0xffffff, 0xfff0c0, 0x4a3628, 0xd8c8b8], [0xe0ecc8, 0xffd0e0, 0xffffff, 0x4a3628, 0xc8b8a8], [0xe0ecc8, 0xffe08a, 0xffb070, 0x4a3628, 0xd0785a]].map(p => pal(...p)) };
}
