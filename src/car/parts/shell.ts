/** Turns a CarSpec into panels: lower body ring, fields (hood, decks, roof), greenhouse, doors, glass, lamps, wells, underbody. */
import * as THREE from 'three';
import type { V2, V3 } from '../../core/math.ts';
import { REG, ruv, SIDE, type Region } from './atlas.ts';
import { at, Buf, cyl, rbox, type Style } from './geo.ts';
import { Glow } from './paint.ts';
import { clamp, type Clip, emit, joinLines, lerp, lines, pchip, plan, type Plan, sdBox, sdCirc, sdPoly, type Sdf, sstep, type Surf } from './surface.ts';

type PK = [number, number, number, number][];
/** y >= 0 is absolute height, y < 0 is below the shoulder line, 0 exactly = the shoulder */
export type Row = [sd: number, sy: number, fd: number, fy: number, rd: number, ry: number];
export interface DoorSpec { name: string; poly: V2[]; win?: V2[]; r?: number; handle: V2 }
export interface CarSpec {
  name: string; cell: number; W: number; F: number; R: number; zf: number; zr: number; wheelR: number; wheelW: number; track: number; arch: number; flare: number;
  outline: PK; top: V2[]; crown: number; roll: number; rows: Row[]; /** row index where the bumpers end */ bumper: number;
  cab: { base: PK; top: PK; roof: V2[]; crown: number; roll: number; bulge: number };
  hood: V2[]; /** rear lid in (x, y), or on the deck in (x, z) */ hatch?: V2[]; trunk?: V2[];
  doors: DoorSpec[]; quarters: V2[][]; /** windscreen: [side margin, bottom, top] */ screen: V3; rear?: V3;
  lamp: { round?: boolean; box: [x: number, y: number, hw: number, hh: number, r: number] }; grille?: [hw: number, y: number, hh: number, r: number];
  tail: [x: number, y: number, hw: number, hh: number, r: number]; plate: number;
  roofStyle?: Style; bumperStyle?: Style; sill?: number; bed?: { x: number; z0: number; z1: number; y: number }; livery?: boolean; strip?: number; /** blacked-out B pillar (z, y) */ pillar?: V2[]; tint?: number; glassAlpha?: number;
}
export interface Pane { name: string; part: string; buf: Buf }
export type Parts = Map<string, Buf>;

/** c only shows where paint blends into plastic between two vertices */
export const PAINT: Style = { c: 0x242527, r: 0.42, cc: 1, paint: true };
export const PLASTIC: Style = { c: 0x242527, r: 0.62 }, BLACK: Style = { c: 0x111112, r: 0.55 }, RUBBER: Style = { c: 0x141414, r: 0.8 }, DARK: Style = { c: 0x0b0b0c, r: 0.95 };
export const GLOSS: Style = { c: 0x0c0c0d, r: 0.3, cc: 1 };
export const CHROME: Style = { c: 0xe6e8ea, r: 0.12, m: 1 }, STEEL: Style = { c: 0x8c8f92, r: 0.42, m: 0.9 };

export class Shell {
  parts: Parts = new Map(); panes: Pane[] = []; /** shown only in cars that are being driven */ driver: Buf | null = null; n: number; ring: Surf; house: Surf; topField: Surf; roofField: Surf; out: Plan;
  H: (x: number, z: number) => number; RH: (x: number, z: number) => number;
  readonly s: CarSpec; private tk: number[]; sdTop: Sdf; sdCab: Sdf; sdRoof: Sdf; Uring: number[]; Uhouse: number[];
  part(n: string) { let b = this.parts.get(n); if (!b) this.parts.set(n, b = new Buf()); return b; }
  pane(name: string, part: string) { const p = { name, part, buf: new Buf() }; this.panes.push(p); return p.buf; }

  constructor(s: CarSpec) {
    this.s = s; const n = this.n = s.rows.length - 1; const out = this.out = plan(s.outline); const W = s.W;
    const T = pchip(s.top.map(p => p[0]), s.top.map(p => p[1])); this.H = (x, z) => T(z) + s.crown * (1 - (x / W) ** 2);
    const RT = pchip(s.cab.roof.map(p => p[0]), s.cab.roof.map(p => p[1])), rw = Math.max(...s.cab.top.map(p => p[0])); this.RH = (x, z) => RT(z) + s.cab.crown * (1 - (x / rw) ** 2);
    const tk = this.tk = [0]; const refTop = 0.88; const ay = (y: number) => y > 0 ? y : refTop + y;
    for (let i = 1; i <= n; i++) { const a = s.rows[i - 1], b = s.rows[i]; tk.push(tk[i - 1] + Math.max(0.004, Math.hypot(b[0] - a[0], ay(b[1]) - ay(a[1])), 0.6 * Math.hypot(b[2] - a[2], ay(b[3]) - ay(a[3])))); }
    const col = (k: number) => pchip(tk, s.rows.map(r => r[k])); const sd = col(0), fd = col(2), rd = col(4);
    // heights: absolute part and shoulder-relative part are interpolated separately
    const yk = (k: number) => { const A = pchip(tk, s.rows.map(r => r[k] > 0 ? r[k] : 0)), B = pchip(tk, s.rows.map(r => r[k] > 0 ? 0 : 1)), C = pchip(tk, s.rows.map(r => r[k] > 0 ? 0 : r[k])); const i0 = s.rows.findIndex(r => r[k] <= 0); void A; void B; void C; const abs = pchip(tk.slice(0, i0), s.rows.slice(0, i0).map(r => r[k])); return (t: number, top: number) => { if (t <= tk[i0 - 1]) return abs(t); return pchip(tk, s.rows.map(r => r[k] > 0 ? r[k] : top + r[k]))(t); }; };
    const sy = yk(1), fy = yk(3), ry = yk(5); const { H } = this; const hub = s.wheelR;
    this.ring = {
      eu: 0.012, ev: 0.02, P: (u, v) => {
        const o = out.at(clamp(u, 0, 6)); const wf = u <= 1 ? 1 : u >= 2 ? 0 : 1 - sstep(1.05, 1.95, u), wr = u >= 5 ? 1 : u <= 4 ? 0 : sstep(4.05, 4.95, u), ws = 1 - wf - wr;
        const vv = Math.min(v, n), i = Math.min(Math.floor(vv), n - 1), t = lerp(tk[Math.max(i, 0)], tk[Math.max(i, 0) + 1], vv - Math.max(i, 0));
        let d = ws * sd(t) + (wf ? wf * fd(t) : 0) + (wr ? wr * rd(t) : 0); const q = clamp(v - n, 0, 1), ext = Math.max(0, v - n - 1);
        if (q > 0) d += s.roll * (2 * q * (1 - q) * 0.12 + q * q); d += ext * 0.1;
        let x = o.x - o.nx * d, z = o.z - o.nz * d; const h = H(x, z) - s.roll; let y = (ws ? ws * sy(t, h) : 0) + (wf ? wf * fy(t, h) : 0) + (wr ? wr * ry(t, h) : 0);
        if (q > 0) y += s.roll * (2 * q * (1 - q) + q * q); y -= ext * 0.02;
        if (ws > 0 && s.flare) for (const zw of [s.zf, s.zr]) { const r = Math.hypot(z - zw, y - hub); if (r < s.arch + 0.1) x += ws * s.flare * (1 - sstep(s.arch + 0.016, s.arch + 0.085, r)) * (1 - sstep(h - 0.13, h - 0.05, y)); }
        return [Math.abs(x) < 1e-6 ? 0 : x, y, z];
      },
    };
    const B = plan(s.cab.base), A = plan(s.cab.top), { RH } = this, C = s.cab;
    this.house = {
      eu: 0.012, ev: 0.01, P: (u, v) => {
        const b = B.at(clamp(u, 0, 6)), a = A.at(clamp(u, 0, 6)); const y0 = H(b.x, b.z) - 0.012, y1 = RH(a.x, a.z) - C.roll; const q = Math.min(v, 1), g = C.bulge * 4 * q * (1 - q);
        let x = lerp(b.x, a.x, q) + lerp(b.nx, a.nx, q) * g, z = lerp(b.z, a.z, q) + lerp(b.nz, a.nz, q) * g, y = lerp(y0, y1, q);
        if (v > 1) { const w = Math.min(v - 1, 1), k = C.roll / Math.max(0.05, y1 - y0), px = (a.x - b.x) * k, pz = (a.z - b.z) * k, m = 2 * w * (1 - w) + w * w, i = w * w * C.roll * 1.15 + Math.max(0, v - 2) * 0.1; x += px * m - a.nx * i; z += pz * m - a.nz * i; y = lerp(y1, RH(x, z), m) - Math.max(0, v - 2) * 0.02; }
        return [Math.abs(x) < 1e-6 ? 0 : x, y, z];
      },
    };
    this.topField = { eu: 0.004, ev: 0.004, flip: true, P: (x, z) => [x, H(x, z), z] }; this.roofField = { eu: 0.004, ev: 0.004, flip: true, P: (x, z) => [x, RH(x, z), z] };
    const loop = (f: (u: number) => V3, k: number) => { const p: V2[] = []; for (let i = 0; i <= k; i++) { const q = f(i / k * 6); p.push([q[0], q[2]]); } p.push([-1.5, p[k][1]], [-1.5, p[0][1]]); return sdPoly(p); };
    this.sdTop = loop(u => this.ring.P(u, n + 1), 72); this.sdRoof = loop(u => this.house.P(u, 2), 60); this.sdCab = loop(u => this.house.P(u, 0), 60);
    const U = (p: Plan, c: number) => joinLines(...p.len.map((l, i) => lines(i, i + 1, Math.min(c / l, i === 1 || i === 4 ? (s.cell < 0.05 ? 0.2 : 0.251) : 1)))); this.Uring = U(out, s.cell); if (s.cell < 0.05) { const o: number[] = []; this.Uring.forEach((u, i) => { o.push(u); const w = this.Uring[i + 1]; if (w === undefined) return; const z = out.at((u + w) / 2).z; if (u > 1.5 && u < 4.6 && [s.zf, s.zr].some(a => Math.abs(z - a) > 0.2 && Math.abs(z - a) < s.arch + 0.11)) o.push((u + w) / 2); }); this.Uring = o; } this.Uhouse = U(B, s.cell * 1.15);
  }
  /** Extra grid lines through the edges of lamps and grille, so that coarse bodies keep crisp openings. */
  private feature() {
    const { s } = this; if (s.cell < 0.05) return; const add: number[] = [], find = (x: number, y: number, a: number, b: number) => { const v = this.vAt(a, y); for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (this.ring.P(m, v)[0] < x) a = m; else b = m; } return (a + b) / 2; };
    const box = (x: number, y: number, hw: number, hh: number, r: number, rear: boolean) => { const e = r * 0.35, [a, b] = rear ? [6, 4] : [0, 2]; for (const q of [x - hw + e, x + hw - e]) if (q > 0.02) add.push(find(q, y, a, b)); const u = find(Math.max(0.01, x), y, a, b); this.Vx.push(this.vAt(u, y - hh + e), this.vAt(u, y + hh - e)); };
    if (!s.lamp.round) box(...s.lamp.box, false); if (s.grille) box(0, s.grille[1], s.grille[0], s.grille[2], s.grille[3], false); box(...s.tail, true); for (const d of s.doors) { const low = d.poly.filter(p => p[1] < s.wheelR + 0.1); const mz = low.reduce((a, p) => a + p[0], 0) / low.length; for (const p of low) add.push(this.uAt(p[0] + Math.sign(mz - p[0]) * 0.022)); this.Vx.push(this.vAt(3, Math.min(...low.map(p => p[1])) + 0.022)); }
    const merge = (A: number[], x: number[], tol: number) => { const o = [...A]; for (const v of x) { const i = o.findIndex((w, k) => k > 0 && k < o.length - 1 && Math.abs(w - v) < tol && Math.abs(w - Math.round(w)) > 1e-6); if (i > 0) o[i] = v; else if (!o.some(w => Math.abs(w - v) < 0.02)) o.push(v); } return o.sort((p, q) => p - q); }; this.Uring = merge(this.Uring, add, 0.06);
  }
  private Vx: number[] = [];
  /** Row lines between v0 and v1, never coarser than the cell size. */
  V(v0: number, v1: number) {
    const o: number[] = [v0]; const { tk, n, s } = this; const len = (v: number) => v >= n ? tk[n] + (v - n) * s.roll * 2.4 : lerp(tk[Math.floor(v)], tk[Math.floor(v) + 1], v - Math.floor(v));
    let v = v0; while (v < v1 - 1e-6) { const e = Math.min(Math.floor(v + 1e-6) + 1, v1), l = len(e) - len(v); const k = Math.max(1, v >= n - 1e-6 && v < n + 1 ? (s.cell > 0.05 ? 2 : 4) : Math.round(l / (s.cell * (s.cell < 0.05 && e <= n && e > s.bumper ? 0.62 : 0.9)))); for (let i = 1; i <= k; i++) o.push(v + (e - v) * i / k); v = e; } for (const x of this.Vx) if (x > v0 + 0.05 && x < v1 - 0.05 && !o.some(w => Math.abs(w - x) < 0.04)) o.push(x); return o.sort((a, b) => a - b);
  }
  arch(grow = 0): Clip { const { s } = this; return p => Math.max(s.arch + grow - Math.hypot(p[2] - s.zf, p[1] - s.wheelR), s.arch + grow - Math.hypot(p[2] - s.zr, p[1] - s.wheelR)); }

  build() {
    this.feature(); const { s, n, ring, house } = this; const body = this.part('body'); const gap = s.cell > 0.05 ? 0.0045 : 0.003; const fl = 0.022;
    const sideUv = s.livery ? (p: V3): V2 => { const L = p[0] > 0; const fx = L ? (SIDE.z1 - p[2]) / (SIDE.z1 - SIDE.z0) : (p[2] - SIDE.z0) / (SIDE.z1 - SIDE.z0); return ruv(L ? REG.sideL : REG.sideR, clamp(fx), clamp((SIDE.y1 - p[1]) / (SIDE.y1 - SIDE.y0))); } : undefined;
    const sill = s.sill ?? 0.27; const lower = (p: V3): Style => p[1] < sill ? PLASTIC : PAINT; const bump = s.bumperStyle ?? PLASTIC;
    const doorSd = s.doors.map(d => { const f = sdPoly(d.poly, d.r ?? (s.cell > 0.05 ? 0.02 : 0.045)); return (p: V3) => f(p[2], p[1]); }); const notDoor: Clip = p => { let m = 1e9; for (const f of doorSd) m = Math.min(m, f(p)); return gap - m; };
    const hatchF: Clip | null = s.hatch ? (() => { const f = sdPoly(s.hatch!, 0.05); return (p, u) => u > 4.2 ? f(p[0], p[1]) : 1; })() : null;
    const tailF = sdBox(...s.tail), tail: Clip = (p, u) => u > 4.12 ? tailF(p[0], p[1]) : 1;
    const lampF = s.lamp.round ? null : sdBox(...s.lamp.box), lamp: Clip = (p, u) => lampF && u < 2.2 ? lampF(p[0], p[1]) : 1;
    const grF = s.grille ? sdBox(0, s.grille[1], s.grille[0], s.grille[2], s.grille[3]) : null, gr: Clip = (p, u) => grF && u < 1.8 ? grF(p[0], p[1]) : 1;
    const nb = s.bumper; const front: Clip = p => s.zf - p[2], rear: Clip = p => p[2] - s.zr;
    const flF = 0.05;
    // ---- lower band: bumpers and rockers ----
    const VB = this.V(0, nb), U = this.Uring;
    emit(this.part('bumperF'), ring, { U: U.filter(u => u < 3), V: VB, clip: [front, this.arch(0.002)], style: bump, flange: [0, 0.035] });
    emit(this.part('bumperR'), ring, { U: U.filter(u => u > 3), V: VB, clip: [rear, this.arch(0.002)], style: bump, flange: [0, 0.035] });
    // whatever is behind the bumpers: dark inner structure with a crash beam
    const inn: Style = { ...DARK, c: 0x1a1a1b }; emit(body, ring, { U: U.filter((u, i) => u < 3 && (i % 2 === 0)), V: [0.5, nb * 0.5, nb], clip: [front, this.arch(0.01)], style: inn, off: -0.07 }); emit(body, ring, { U: U.filter((u, i) => u > 3 && (i % 2 === 0)), V: [0.5, nb * 0.5, nb], clip: [rear, this.arch(0.01)], style: inn, off: -0.07 });
    const mid: Clip = p => Math.max(p[2] - s.zf, s.zr - p[2]); emit(body, ring, { U: U.filter(u => u > 1.9 && u < 4.1), V: VB, clip: [mid, this.arch(), notDoor], style: p => p[1] < sill ? PLASTIC : PAINT, flange: [0, flF, fl], uv: sideUv });
    // ---- upper band ----
    const VU = this.V(nb, n + 1), VX = [n + 1, n + 1.3]; emit(body, ring, { U, V: VX, clip: [notDoor], style: DARK }); const upper: Clip[] = [this.arch(), notDoor, (p, u) => hatchF ? gap - hatchF(p, u, 0) : -1, (p, u) => -tail(p, u, 0), (p, u) => -lamp(p, u, 0), (p, u) => -gr(p, u, 0)];
    emit(body, ring, { U, V: VU, clip: upper, style: lower, flange: [flF, fl, fl, 0.03, 0.045, 0.045, 0.03], uv: sideUv });
    // ---- doors ----
    s.doors.forEach((d, i) => { for (const sd of [1, -1] as const) {
      const b = this.part(d.name + (sd > 0 ? 'L' : 'R')), inD: Clip = p => doorSd[i](p) + gap; const only = [inD, this.arch(0.0)];
      emit(b, ring, { U: U.filter(u => u > 1.8 && u < 4.4), V: this.V(0.99, nb).concat(this.V(nb, n + 1).slice(1)), clip: only, style: lower, flange: [fl, flF], uv: sideUv, sides: [sd] });
      emit(b, ring, { U: U.filter(u => u > 1.8 && u < 4.4), V: VX, clip: [inD], style: DARK, sides: [sd] });
      const [hz, hy] = d.handle, hx = this.sideX(hz, hy); b.geo(rbox(0.016, 0.03, 0.15, 0.007), at(sd * (hx + 0.012), hy, hz), s.livery ? BLACK : CHROME); b.geo(rbox(0.012, 0.038, 0.09, 0.004), at(sd * (hx - 0.004), hy, hz + 0.0), DARK);
    } });
    if (s.strip) { const y = s.strip, hw = 0.017; const SV = this.V(0, n); const f: Clip = p => Math.abs(p[1] - y) - hw, em = (b: Buf, extra: Clip[], sides?: (1 | -1)[]) => emit(b, ring, { U: U.filter(u => u > 1.9 && u < 4.1), V: SV, clip: [f, this.arch(0.075), p => Math.max(p[2] - s.zf, s.zr - p[2]), ...extra], style: BLACK, off: 0.007, flange: 0.01, sides }); em(body, [p => gap - Math.min(...doorSd.map(q => q(p))) + 0.004]); s.doors.forEach((d, i) => { for (const sd of [1, -1] as const) em(this.part(d.name + (sd > 0 ? 'L' : 'R')), [p => doorSd[i](p) + gap + 0.004], [sd]); }); }
    // ---- fields: hood, cowl, decks ----
    const hoodF = sdPoly([...s.hood, ...s.hood.slice().reverse().map(p => [-p[0], p[1]] as V2)], 0.05); const inTop: Clip = p => this.sdTop(p[0], p[2]) - 0.012;
    const zc = s.cab.base[0][1], zb = s.cab.base[6][1]; const X = lines(0, s.W, s.cell);
    const zh = Math.max(...s.hood.map(p => p[1])); const hoodUv = s.livery ? (p: V3): V2 => ruv(REG.hood, clamp(p[0] / 1.3 + 0.5), clamp((s.F - p[2]) / 1.3)) : undefined; void zh;
    const hoodC: Clip = p => Math.max(hoodF(p[0], p[2]) + gap, this.sdTop(p[0], p[2]) + 0.022);
    emit(this.part('hood'), this.topField, { U: X, V: lines(zc - 0.12, s.F, s.cell), clip: [hoodC], style: PAINT, flange: 0.02, uv: hoodUv });
    const cz = s.hood[0][1], cx = s.hood[0][0] + 0.03, cowl: Clip = p => Math.max(p[0] - cx, p[2] - cz - 0.03); for (const k of [0, 1]) emit(body, this.topField, { U: X, V: lines(zc - 0.3, s.F, s.cell), clip: [inTop, p => -this.sdCab(p[0], p[2]) - 0.05, p => -Math.max(hoodF(p[0], p[2]), this.sdTop(p[0], p[2]) + 0.022 - gap), p => (k ? 1 : -1) * cowl(p, 0, 0)], style: k ? PLASTIC : PAINT, flange: [0, 0, 0.02, 0] });
    const trF = s.trunk ? sdPoly([...s.trunk, ...s.trunk.slice().reverse().map(p => [-p[0], p[1]] as V2)], 0.05) : null; const trC: Clip = p => trF ? Math.max(trF(p[0], p[2]) + gap, this.sdTop(p[0], p[2]) + 0.012) : 1; const bed = s.bed ? sdPoly([[-s.bed.x, s.bed.z0], [s.bed.x, s.bed.z0], [s.bed.x, s.bed.z1], [-s.bed.x, s.bed.z1]], 0.03) : null;
    emit(body, this.topField, { U: X, V: lines(s.R, zb + 0.3, s.cell), clip: [inTop, p => -this.sdCab(p[0], p[2]) - 0.05, p => trF ? gap * 1.8 - trC(p, 0, 0) : bed ? -bed(p[0], p[2]) : -1], style: PAINT, flange: [0, 0, 0.02] });
    if (trF) emit(this.part('hatch'), this.topField, { U: X, V: lines(s.R, zb + 0.3, s.cell), clip: [trC], style: PAINT, flange: 0.02 });
    // ---- hatch lower skin ----
    if (hatchF) emit(this.part('hatch'), ring, { U: U.filter(u => u > 4), V: VU, clip: [(p, u) => hatchF(p, u, 0) + gap], style: lower, flange: fl });
    // ---- roof ----
    const rs = s.roofStyle ?? PAINT; const zr0 = s.cab.top[6][1], zr1 = s.cab.top[0][1];
    emit(body, this.roofField, { U: lines(0, Math.max(...s.cab.top.map(p => p[0])), s.cell * 1.2), V: lines(zr0, zr1, s.cell * 1.4), clip: [p => this.sdRoof(p[0], p[2]) - 0.012], style: rs });
    // ---- greenhouse ----
    const UH = this.Uhouse; const c = s.cell; const VH = joinLines([0, 0.035], lines(0.035, 1, c / 0.44), lines(1, 2, c > 0.05 ? 0.5 : 0.25), [2.25]);
    const len = (i: number) => (s.cab.base[i + 1][0] - s.cab.base[i][0] + s.cab.top[i + 1][0] - s.cab.top[i][0]) / 2; const seg = (i: number) => { const f = (k: PK) => Math.hypot(k[i + 1][0] - k[i][0], k[i + 1][1] - k[i][1]); return (f(s.cab.base) + f(s.cab.top)) / 2; }; void len; const per = (a: number, b: number) => (u: number) => (u <= 1 ? u * a : a + (u - 1) * b); const wF = seg(0) + seg(1) * 0.62, wR = seg(5) + seg(4) * 0.5, hH = this.RH(0, 0) - this.H(0, 0);
    const scr = (m: V3, w: number, u0: (u: number) => number, ylen: number) => { const y0 = m[1], y1 = 1 - m[2]; const f = sdBox(0, (y0 + y1) / 2 * ylen, w - m[0], (y1 - y0) / 2 * ylen, 0.055); return ((_p: V3, u: number, v: number) => f(u0(u) * w, v * ylen)) as Clip; };
    const rake = (a: number) => Math.hypot(hH, s.cab.base[a][1] - s.cab.top[a][1]) * 0.93;
    const fw = scr(s.screen, wF, per(seg(0), seg(1)), rake(0)), rw = s.rear ? scr(s.rear, wR, (u => { const q = per(seg(5), seg(4)); return (x: number) => q(6 - x); })(), rake(6)) : null;
    const wins: { name: string; part: string; f: Clip; u0: number; u1: number; side?: 1 | -1 }[] = [{ name: 'windscreen', part: 'body', f: (p, u, v) => u < 1.6 ? fw(p, u, v) : 1, u0: 0, u1: 1.7 }];
    if (rw) wins.push({ name: 'rearGlass', part: s.hatch && !s.bed ? 'hatch' : 'body', f: (p, u, v) => u > 4.4 ? rw(p, u, v) : 1, u0: 4.3, u1: 6 });
    s.doors.forEach(d => { if (d.win) for (const side of [1, -1] as const) { const f = sdPoly(d.win, 0.04); wins.push({ name: d.name + 'Glass' + (side > 0 ? 'L' : 'R'), part: d.name + (side > 0 ? 'L' : 'R'), f: (p, u) => u > 1.3 && u < 4.8 ? f(p[2], p[1]) : 1, u0: 1.3, u1: 4.8, side }); } });
    s.quarters.forEach((q, i) => { for (const side of [1, -1] as const) { const f = sdPoly(q, 0.045); wins.push({ name: 'quarter' + i + (side > 0 ? 'L' : 'R'), part: 'body', f: (p, u) => u > 1.3 && u < 4.8 ? f(p[2], p[1]) : 1, u0: 1.3, u1: 4.95, side }); } });
    const allWin: Clip = (p, u, v) => { let m = 1e9; for (const w of wins) if (w.side !== -1) m = Math.min(m, w.f(p, u, v)); return -m; };
    const dUp: Clip = (p, u) => u > 1.25 && u < 4.8 ? notDoor(p, u, 0) : -1; const hUp: Clip = (p, u) => hatchF && u > 4.2 ? gap - hatchF(p, u, 0) : -1;
    const bands: [number[], Style][] = [[[0, 0.035], BLACK], [VH.filter(v => v > 0.03 && v < 1.001), PAINT], [VH.filter(v => v > 0.999), rs]];
    const skin = (b: Buf, us: number[], clip: Clip[], flange: number[], sides?: (1 | -1)[]) => { for (const [V, st] of bands) emit(b, house, { U: us, V, clip, style: st, flange, sides }); };
    const wf = s.cell > 0.05 ? 0 : 0.02; skin(body, UH, [allWin, dUp, hUp], [wf, fl, fl]);
    s.doors.forEach((d, i) => { if (!d.win) return; for (const sd of [1, -1] as const) { const b = this.part(d.name + (sd > 0 ? 'L' : 'R')); skin(b, UH.filter(u => u > 1.2 && u < 4.9), [allWin, p => doorSd[i](p) + gap], [wf, fl], [sd]); if (s.pillar) { const pf = sdPoly(s.pillar, 0.01); emit(b, house, { U: UH.filter(u => u > 1.8 && u < 4.4), V: VH.filter(v => v <= 1.001), clip: [allWin, p => doorSd[i](p) + gap + 0.001, p => pf(p[2], p[1])], style: GLOSS, off: 0.0015, sides: [sd] }); } } });
    if (hatchF) skin(this.part('hatch'), UH.filter(u => u > 4), [allWin, (p, u) => hatchF(p, u, 0) + gap], [wf, fl]);
    if (s.pillar) { const pf = sdPoly(s.pillar, 0.01); emit(body, house, { U: UH.filter(u => u > 1.8 && u < 4.4), V: VH.filter(v => v <= 1.001), clip: [allWin, dUp, p => pf(p[2], p[1])], style: GLOSS, off: 0.0015 }); }
    const tint: Style = { c: s.tint ?? 0x1c2a26, x: 0 };
    for (const w of wins) {
      const o = { U: UH.filter(u => u >= w.u0 && u <= w.u1), V: VH.filter(v => v <= 1.01), sides: w.side ? [w.side] : undefined };
      emit(this.part(w.part), house, { ...o, clip: [w.f, (p, u, v) => -0.017 - w.f(p, u, v)], style: { ...RUBBER, r: 0.5 }, off: -0.003 });
      const g = this.pane(w.name, w.part); const from = g.count;
      emit(g, house, { ...o, clip: [(p, u, v) => w.f(p, u, v) + 0.014], off: -0.008, style: (_p, _u, _v, f) => ({ ...tint, r: clamp(-f / 0.25), m: 0, cc: s.glassAlpha ?? 0.3 }) }); this.paneUv(g, from);
    }
    // ---- tail lamps ----
    for (const sd of [1, -1] as const) { const tb = s.tail; const y1 = tb[1] + tb[3], h2 = 2 * tb[3]; for (const [a, b, gl] of [[-1, 0.3, Glow.Amber], [0.3, 0.72, sd > 0 ? Glow.TailL : Glow.TailR], [0.72, 2, sd > 0 ? Glow.RevL : Glow.RevR]]) emit(body, ring, { U: U.filter(u => u > 3.9), V: VU, clip: [tail, p => a - (y1 - p[1]) / h2, p => (y1 - p[1]) / h2 - b], off: -0.004, sides: [sd], uv: p => ruv(REG.tail, clamp((Math.abs(p[0]) - tb[0] + tb[2]) / (2 * tb[2])), clamp((y1 - p[1]) / h2)), style: { c: 0xffffff, r: 0.25, cc: 1, glow: gl } }); }
    if (lampF) for (const sd of [1, -1] as const) {
      const lb = s.lamp.box, Uf = U.filter(u => u < 2.5); emit(body, ring, { U: Uf, V: VU, clip: [lamp], off: -0.045, sides: [sd], uv: p => ruv(REG.lamp, clamp((Math.abs(p[0]) - lb[0] + lb[2]) / (2 * lb[2])), clamp((lb[1] + lb[3] - p[1]) / (2 * lb[3]))), style: { c: 0xffffff, r: 0.3, m: 0.35, glow: sd > 0 ? Glow.HeadL : Glow.HeadR } });
      const g = this.pane(sd > 0 ? 'lampL' : 'lampR', 'body'); const from = g.count; emit(g, ring, { U: Uf, V: VU, clip: [lamp], off: -0.003, sides: [sd], style: (_p, _u, _v, f) => ({ c: 0xdfe8ec, r: clamp(-f / 0.25), cc: 0.1 }) }); this.paneUv(g, from, 0.35);
    }
    if (s.lamp && grF && !s.livery) { const [hw, gy, hh] = s.grille!; const Ug = U.filter(u => u < 2); emit(body, ring, { U: Ug, V: VU, clip: [gr], style: DARK, off: -0.035 }); void hw; const k = Math.max(2, Math.round(hh * 2 / 0.042)); for (let i = 0; i < k; i++) { const y = gy - hh + (i + 0.5) * 2 * hh / k; emit(body, ring, { U: Ug, V: [this.vAt(0, y - 0.008), this.vAt(0, y + 0.008)], clip: [gr], style: k > 2 ? CHROME : BLACK, off: -0.012, flange: 0.014, flangeStyle: BLACK }); } }
    this.wells(body); this.floor(body);
    // plates
    const pr = (REG as Record<string, Region>)['plate' + s.plate]; const uvp = (l: V3) => ruv(pr, clamp(l[0] / 0.3 + 0.5), clamp(0.5 - l[1] / 0.15));
    const ry = s.bed || s.trunk ? 0.4 : 0.41, rz = this.ring.P(6, this.vAt(6, ry))[2]; const fz = this.frontZ(0, 0.36); const pm = (z: number, ya: number, back: boolean) => at(0, ya, z + (back ? -1 : 1) * (s.cell > 0.05 ? 0.014 : 0), 0, back ? Math.PI : 0); const bf = new THREE.PlaneGeometry(0.3, 0.15, 8, 4);
    this.part('bumperF').geo(bf.clone(), pm(fz + 0.0085, 0.36, false), { c: 0xffffff, r: 0.4 }, uvp); this.part('bumperR').geo(bf, pm(rz - 0.0085, ry, true), { c: 0xffffff, r: 0.4 }, uvp);
    return this;
  }
  /** metric uv, centred on the pane, so cracks radiate from the middle */
  private paneUv(g: Buf, from: number, size = 1.15) {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = from; i < g.count; i++) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], g.pos[i * 3 + k]); mx[k] = Math.max(mx[k], g.pos[i * 3 + k]); }
    const a = mx[0] - mn[0] > mx[2] - mn[2] ? 0 : 2; for (let i = from; i < g.count; i++) { g.uv[i * 2] = 0.5 + (g.pos[i * 3 + a] - (mn[a] + mx[a]) / 2) / size; g.uv[i * 2 + 1] = 0.5 + (g.pos[i * 3 + 1] - (mn[1] + mx[1]) / 2) / size; }
  }
  /** row parameter at height y for outline position u */
  vAt(u: number, y: number) { let a = 1, b = this.n + 1; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (this.ring.P(u, m)[1] < y) a = m; else b = m; } return (a + b) / 2; }
  frontZ(x: number, y: number) { let a = 0, b = 2; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (this.ring.P(m, this.vAt(m, y))[0] < x) a = m; else b = m; } return this.ring.P(a, this.vAt(a, y))[2]; }
  rearZ(x: number, y: number) { let a = 6, b = 4; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (this.ring.P(m, this.vAt(m, y))[0] < x) a = m; else b = m; } return this.ring.P(a, this.vAt(a, y))[2]; }
  uAt(z: number) { let a = 2, b = 4; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (this.out.at(m).z > z) a = m; else b = m; } return (a + b) / 2; }
  sideX(z: number, y: number) { const u = this.uAt(z); return this.ring.P(u, this.vAt(u, y))[0]; }

  private wells(b: Buf) {
    const { s } = this, xi = s.track / 2 - s.wheelW * 0.5 - 0.1, n = s.cell > 0.05 ? 12 : 18, r = s.arch + (s.cell > 0.05 ? 0.022 : 0.006); const st: Style = { ...DARK, c: 0x101010 };
    for (const zw of [s.zf, s.zr]) for (const sd of [1, -1]) {
      const a0 = -0.25, a1 = Math.PI + 0.25; const xo = this.s.W - (s.cell > 0.05 ? 0.055 : 0.03), rows: number[][] = []; for (const [x, rr] of [[xo, r], [xi, r], [xi, 0.05]]) { const row: number[] = []; for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n), c = Math.cos(a), q = Math.sin(a); const wall = rr < 0.1; row.push(b.v([sd * x, Math.max(0.2, s.wheelR + q * rr), zw + c * rr], wall ? [sd, 0, 0] : [0, -q, -c], st)); } rows.push(row); }
      for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) { const [p, q, t, u] = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]]; if (sd > 0) b.quad(p, u, t, q); else b.quad(p, q, t, u); }
    }
  }
  private floor(b: Buf) {
    const { s } = this; const xi = s.track / 2 - s.wheelW * 0.5 - 0.1; const y = 0.215; const f: Surf = { eu: 0.01, ev: 0.01, P: (x, z) => [x, y, z] }; const loop: V2[] = []; for (let i = 0; i <= 48; i++) { const p = this.ring.P(i / 8, 0); loop.push([p[0] + 0.03, p[2]]); } loop.push([-1, loop[48][1]], [-1, loop[0][1]]); const sd = sdPoly(loop); const c = Math.max(0.12, s.cell * 2);
    const w = (z: number): Clip => p => Math.min(p[0] - xi, s.arch - Math.abs(p[2] - z)); emit(b, f, { U: joinLines(lines(0, xi, c), lines(xi, s.W, c)), V: lines(s.R, s.F, c), clip: [p => sd(p[0], p[2]), w(s.zf), w(s.zr)], style: { ...DARK, c: 0x141313 } });
    // axles, exhaust, tank
    const rough: Style = { c: 0x3a3836, r: 0.7, m: 0.5, flex: 0 }; for (const z of [s.zf, s.zr]) b.geo(cyl(0.025, 0.025, s.track - 0.1, 8), at(0, s.wheelR, z, 0, 0, Math.PI / 2), rough);
    if (s.cell < 0.05) { b.geo(cyl(0.022, 0.022, 2.6, 8), at(0.18, 0.195, -0.3, Math.PI / 2), rough); b.geo(rbox(0.22, 0.1, 0.5, 0.04), at(-0.3, 0.2, s.R + 0.45), rough); }
  }
}
void sdCirc;
