/**
 * Lofting toolkit: a body panel is a smooth parametric surface P(u, v) that is cut by signed distance functions.
 * Cuts are exact (vertices are placed on the cut), and get a turned-in edge like real pressed steel.
 */
import type { V2, V3 } from '../../core/math.ts';
import { type Buf, NOUV, type Style } from './geo.ts';

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Monotone cubic through (x, y) knots: never overshoots, so tight knots give crisp creases. */
export function pchip(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length, h: number[] = [], d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  for (let i = 0; i < n; i++) {
    if (i === 0) m.push(d[0]); else if (i === n - 1) m.push(d[n - 2]);
    else if (d[i - 1] * d[i] <= 0) m.push(0); else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i])); }
  }
  return x => {
    if (x <= xs[0]) return ys[0] + (x - xs[0]) * m[0]; if (x >= xs[n - 1]) return ys[n - 1] + (x - xs[n - 1]) * m[n - 1];
    let i = 0; while (x > xs[i + 1]) i++; const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

/** Half plan outline of a car from the front centre (x = 0) round the +X side to the rear centre, as 6 Hermite segments. */
export interface Plan { /** u in 0..6 */ at(u: number): { x: number; z: number; nx: number; nz: number }; len: number[] }
export function plan(k: [x: number, z: number, tx: number, tz: number][]): Plan {
  const seg = k.slice(0, -1).map((a, i) => {
    const b = k[i + 1], c = Math.hypot(b[0] - a[0], b[1] - a[1]), la = Math.hypot(a[2], a[3]), lb = Math.hypot(b[2], b[3]);
    const cs = (a[2] * b[2] + a[3] * b[3]) / la / lb, ang = Math.acos(clamp(cs, -1, 1)) / (Math.PI / 2), m = c * (1 + 0.17 * ang * ang);
    return { a, b, ma: [a[2] / la * m, a[3] / la * m], mb: [b[2] / lb * m, b[3] / lb * m], c };
  });
  return {
    len: seg.map(s => s.c),
    at(u) {
      const i = clamp(Math.floor(u), 0, seg.length - 1), t = u - i, s = seg[i], t2 = t * t, t3 = t2 * t;
      const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2, g0 = 6 * t2 - 6 * t, g1 = 3 * t2 - 4 * t + 1, g3 = 3 * t2 - 2 * t;
      const x = h0 * s.a[0] + h1 * s.ma[0] + h2 * s.b[0] + h3 * s.mb[0], z = h0 * s.a[1] + h1 * s.ma[1] + h2 * s.b[1] + h3 * s.mb[1];
      const dx = g0 * s.a[0] + g1 * s.ma[0] - g0 * s.b[0] + g3 * s.mb[0], dz = g0 * s.a[1] + g1 * s.ma[1] - g0 * s.b[1] + g3 * s.mb[1], l = Math.hypot(dx, dz) || 1;
      return { x, z, nx: -dz / l, nz: dx / l };
    },
  };
}

/* ---------- 2D signed distance shapes (negative inside) ---------- */
export type Sdf = (x: number, y: number) => number;
export const sdBox = (cx: number, cy: number, hw: number, hh: number, r = 0): Sdf => (x, y) => { const a = Math.abs(x - cx) - hw + r, b = Math.abs(y - cy) - hh + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
export const sdCirc = (cx: number, cy: number, r: number): Sdf => (x, y) => Math.hypot(x - cx, y - cy) - r;
/** Any simple polygon, shrunk by r and rounded back out. */
export function sdPoly(p: V2[], r = 0): Sdf {
  const n = p.length; let ar = 0; for (let i = 0; i < n; i++) { const b = p[(i + 1) % n]; ar += p[i][0] * b[1] - b[0] * p[i][1]; } const q = ar < 0 ? p.slice().reverse() : p;
  // inset the corners so that the rounded shape touches the requested edges
  const s: V2[] = r === 0 ? q : q.map((c, i) => { const a = q[(i + n - 1) % n], b = q[(i + 1) % n]; const l1 = Math.hypot(c[0] - a[0], c[1] - a[1]), l2 = Math.hypot(b[0] - c[0], b[1] - c[1]); const n1 = [-(c[1] - a[1]) / l1, (c[0] - a[0]) / l1], n2 = [-(b[1] - c[1]) / l2, (b[0] - c[0]) / l2]; const k = r / (1 + n1[0] * n2[0] + n1[1] * n2[1]); return [c[0] + (n1[0] + n2[0]) * k, c[1] + (n1[1] + n2[1]) * k]; });
  return (x, y) => {
    let d = 1e9, sg = 1;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = s[i], b = s[j], ex = b[0] - a[0], ey = b[1] - a[1], wx = x - a[0], wy = y - a[1], t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey)), bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by); const c0 = y >= a[1], c1 = y < b[1], c2 = ex * wy > ey * wx; if ((c0 && c1 && c2) || (!c0 && !c1 && !c2)) sg = -sg;
    }
    return sg * Math.sqrt(d) - r;
  };
}

/* ---------- surface emission ---------- */
export interface Surf { P: (u: number, v: number) => V3; /** finite difference steps */ eu: number; ev: number; /** flip the normal */ flip?: boolean }
export type Clip = (p: V3, u: number, v: number) => number;
export interface EmitOpts {
  U: number[]; V: number[];
  /** Keep where every function is <= 0. Evaluated on the +X side. */
  clip?: Clip[];
  /** f = largest clip value there (negative inside), i.e. minus the distance to the edge */
  style: Style | ((p: V3, u: number, v: number, f: number) => Style);
  /** push the surface out along its normal */ off?: number;
  /** depth of the turned-in edge, per clip function or for all */ flange?: number | number[];
  flangeStyle?: Style;
  uv?: (p: V3, u: number, v: number) => V2;
  /** which halves to emit. Default both */ sides?: (1 | -1)[];
}
interface PV { u: number; v: number; e: number }
export function emit(buf: Buf, s: Surf, o: EmitOpts) {
  const clips = o.clip ?? [], nu = o.U.length, nv = o.V.length, off = o.off ?? 0;
  const norm = (u: number, v: number): V3 => {
    const a = s.P(u - s.eu, v), b = s.P(u + s.eu, v), c = s.P(u, v - s.ev), d = s.P(u, v + s.ev); const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = d[0] - c[0], by = d[1] - c[1], bz = d[2] - c[2];
    let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const l = (Math.hypot(x, y, z) || 1) * (s.flip ? -1 : 1); x /= l; y /= l; z /= l; return [x, y, z];
  };
  // evaluate the clip functions on the grid once
  const F = clips.map(() => new Float32Array(nu * nv));
  if (clips.length) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = s.P(o.U[i], o.V[j]); clips.forEach((c, k) => { F[k][j * nu + i] = c(p, o.U[i], o.V[j]); }); }
  const polys: PV[][] = [];
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    const c = [j * nu + i, j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i]; let poly: PV[] = [{ u: o.U[i], v: o.V[j], e: -1 }, { u: o.U[i + 1], v: o.V[j], e: -1 }, { u: o.U[i + 1], v: o.V[j + 1], e: -1 }, { u: o.U[i], v: o.V[j + 1], e: -1 }];
    let dead = false; for (let k = 0; k < clips.length && !dead; k++) {
      const f = F[k], inn = c.filter(q => f[q] <= 0).length; if (inn === 4) continue; if (inn === 0) { dead = true; break; }
      const val = poly.map(q => clips[k](s.P(q.u, q.v), q.u, q.v)), out: PV[] = [];
      for (let q = 0; q < poly.length; q++) {
        const a = poly[q], b = poly[(q + 1) % poly.length], fa = val[q], fb = val[(q + 1) % poly.length];
        const X = (e: number): PV => { let lo = 0, hi = 1, fl = fa, fh = fb, t = 0.5; for (let it = 0; it < 4; it++) { t = clamp(lo + (hi - lo) * fl / (fl - fh), lo, hi); const w = clips[k](s.P(lerp(a.u, b.u, t), lerp(a.v, b.v, t)), lerp(a.u, b.u, t), lerp(a.v, b.v, t)); if (Math.abs(w) < 1e-5) break; if ((w <= 0) === (fl <= 0)) { lo = t; fl = w; } else { hi = t; fh = w; } } return { u: lerp(a.u, b.u, t), v: lerp(a.v, b.v, t), e }; };
        if (fa <= 0) { out.push(a); if (fb > 0) out.push(X(k)); } else if (fb <= 0) out.push(X(a.e));
      }
      poly = out; if (poly.length < 3) dead = true;
    }
    if (!dead) polys.push(poly);
  }
  for (const side of o.sides ?? [1, -1]) {
    const map = new Map<string, number>(); const fl = (s.flip ? -1 : 1) * side;
    const vert = (q: PV) => {
      const key = Math.round(q.u * 2e4) + '|' + Math.round(q.v * 2e4); let i = map.get(key); if (i !== undefined) return i;
      const p = s.P(q.u, q.v), n = norm(q.u, q.v); let f = -1; if (clips.length && typeof o.style === 'function') { f = -1e9; for (const c of clips) f = Math.max(f, c(p, q.u, q.v)); }
      const pp: V3 = [(p[0] + n[0] * off) * side, p[1] + n[1] * off, p[2] + n[2] * off]; if (Math.abs(pp[0]) < 1e-5) pp[0] = side * 1e-6;
      i = buf.v(pp, [n[0] * side, n[1], n[2]], typeof o.style === 'function' ? o.style(pp, q.u, q.v, f) : o.style, o.uv ? o.uv(pp, q.u, q.v) : NOUV); map.set(key, i); return i;
    };
    for (const poly of polys) {
      const id = poly.map(vert);
      for (let k = 1; k < id.length - 1; k++) { if (id[0] === id[k] || id[k] === id[k + 1] || id[0] === id[k + 1]) continue; if (fl > 0) buf.tri(id[0], id[k], id[k + 1]); else buf.tri(id[0], id[k + 1], id[k]); }
      if (o.flange === undefined) continue;
      const P = (i: number): V3 => [buf.pos[i * 3], buf.pos[i * 3 + 1], buf.pos[i * 3 + 2]], N = (i: number): V3 => [buf.nrm[i * 3], buf.nrm[i * 3 + 1], buf.nrm[i * 3 + 2]];
      let cx = 0, cy = 0, cz = 0; for (const i of id) { const p = P(i); cx += p[0] / id.length; cy += p[1] / id.length; cz += p[2] / id.length; }
      poly.forEach((q, k) => {
        if (q.e < 0) return; const d = typeof o.flange === 'number' ? o.flange : o.flange![q.e]; if (!d) return;
        const a = P(id[k]), b = P(id[(k + 1) % id.length]), na = N(id[k]), nb = N(id[(k + 1) % id.length]); const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2]; if (ex * ex + ey * ey + ez * ez < 1e-10) return;
        let x = ey * na[2] - ez * na[1], y = ez * na[0] - ex * na[2], z = ex * na[1] - ey * na[0]; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l; if ((cx - a[0]) * x + (cy - a[1]) * y + (cz - a[2]) * z > 0) { x = -x; y = -y; z = -z; }
        const st = o.flangeStyle ?? (typeof o.style === 'function' ? o.style(a, q.u, q.v, 0) : o.style), uv = o.uv ? o.uv(a, q.u, q.v) : NOUV;
        const thin = d < 0.03, deep: Style = thin ? { c: 0x070707, r: 0.95 } : st, top: Style = thin && !o.flangeStyle ? { ...st, r: 0.75, cc: 0, m: 0, x: 0, paint: false, c: 0x120b0a } : st; const r2 = Math.SQRT1_2, m = (n: V3): V3 => [(n[0] + x) * r2, (n[1] + y) * r2, (n[2] + z) * r2], dn = (p: V3, n: V3): V3 => [p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d];
        const uw = thin ? NOUV : uv, i0 = buf.v(a, m(na), top, uw), i1 = buf.v(b, m(nb), top, uw), i2 = buf.v(dn(b, nb), [x, y, z], deep, uw), i3 = buf.v(dn(a, na), [x, y, z], deep, uw);
        // wind so that the strip faces away from the panel
        const c0 = [(b[1] - a[1]) * -na[2] - (b[2] - a[2]) * -na[1], (b[2] - a[2]) * -na[0] - (b[0] - a[0]) * -na[2], (b[0] - a[0]) * -na[1] - (b[1] - a[1]) * -na[0]];
        if (c0[0] * x + c0[1] * y + c0[2] * z > 0) buf.quad(i0, i1, i2, i3); else buf.quad(i0, i3, i2, i1);
      });
    }
  }
}
/** Evenly spaced lines from a to b with cells no larger than c. */
export const lines = (a: number, b: number, c: number) => { const n = Math.max(1, Math.ceil(Math.abs(b - a) / c - 1e-6)); return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n); };
export const joinLines = (...l: number[][]) => { const o: number[] = []; for (const a of l) for (const x of a) if (!o.length || Math.abs(x - o[o.length - 1]) > 1e-6) o.push(x); return o; };
