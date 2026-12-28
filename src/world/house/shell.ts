/**
 * Carpentry: turns a floor plan (walls with openings + rooms) into studs, plates, headers, skins, drywall, floors,
 * ceilings, windows, doors and roofs. All plan coordinates are house-local metres.
 */
import { type Blueprint, BlueprintBuilder, type FaceSpec, type PanelOpts } from '../../core/blueprint.ts';
import { Mat, Tex } from '../../core/materials.ts';
import { type V2, type V3, clipHalf, polyArea } from '../../core/math.ts';
import { type BoxPart, C, bx, combo, f, glow, lathe, pleat, prism, rx, rz } from './kit.ts';

export const Y0 = 0.12, WH = 2.56, ST = 0.1, DW = 0.016, PT = 0.1, CH = 0.1, JH = 0.2, DECK = 0.02, FIN = 0.015;
export const T0 = Y0 + WH, YB1 = T0 + JH + DECK, T1 = YB1 + WH;
const LT = 0.03;

export type SkinKind = 'siding' | 'brick' | 'stucco' | 'boards' | 'shakes' | 'stone';
export interface Skin { kind: SkinKind; tint: number; cell?: number }
const skinT: Record<SkinKind, number> = { siding: 0.022, brick: 0.1, stucco: 0.03, boards: 0.024, shakes: 0.024, stone: 0.1 };
export interface WinStyle { type: 'dh' | 'fix' | 'case'; cols: number; rows: number; tint: number; trim: 'wood' | 'stone' | 'thin' }
export interface Op {
  c: number; w: number; h: number; sill: number; kind: 'win' | 'door' | 'open' | 'slide' | 'gar';
  win?: Partial<WinStyle>; arch?: boolean; shutter?: number; box?: boolean; drape?: 'long' | 'short' | 'blind'; drapeTint?: number;
  leaf?: LeafStyle; tint?: number; /** degrees; positive swings towards +normal (outside / +axis) */ ajar?: number; hinge?: 1 | -1;
}
export type LeafStyle = 'six' | 'two' | 'flat' | 'craft' | 'glass' | 'plank' | 'none';
export interface Wall { dir: 'x' | 'z'; at: number; a: number; b: number; ext: 0 | 1 | -1; fl: number; ops: Op[]; /** corner type at a / b */ ea?: End; eb?: End; skin?: Skin; top?: number; noSkin?: boolean; uninsulated?: boolean }
export type End = 'own' | 'butt' | 'inOwn' | 'inButt' | 'flat';
export interface Rm { name: string; x0: number; z0: number; x1: number; z1: number; fl: number; wall: FaceSpec; floor: FaceSpec | null; cx0: number; cz0: number; cx1: number; cz1: number; y: number; dry: boolean; low?: FaceSpec }
export interface Hole { x: number; z: number; w: number; d: number }

export const paint = (t: number) => f(Tex.Plaster, t), trimF = f(Tex.Plastic, C.trim), woodF = (t: number) => f(Tex.WoodFine, t);
export const win = (c: number, w: number, h = 1.3, sill = 0.85, o: Partial<Op> = {}): Op => ({ c, w, h, sill, kind: 'win', ...o });
export const door = (c: number, o: Partial<Op> = {}): Op => ({ c, w: 0.95, h: 2.05, sill: 0, kind: 'door', leaf: 'six', ...o });
export const open = (c: number, w: number, o: Partial<Op> = {}): Op => ({ c, w, h: 2.12, sill: 0, kind: 'open', ...o });

export class Shell {
  readonly b: BlueprintBuilder; readonly skin: Skin; SK: number; E: number;
  walls: Wall[] = []; rooms: Rm[] = []; holes: Hole[][] = [[], []]; lamps: V3[] = [];
  winStyle: WinStyle = { type: 'dh', cols: 2, rows: 1, tint: C.trim, trim: 'wood' };
  dryCell = 0.84; ceilCell = 1.15; studGap = 0.64; brickCell = 0.5; insul = 0.25; doorTint: number = C.trim; baseTint: number = C.trim;
  constructor(name: string, seed: number, skin: Skin) { this.b = new BlueprintBuilder(name, seed); this.skin = skin; this.SK = skinT[skin.kind]; this.E = this.SK + ST + DW; }

  /* ------------------------------------------------ plan input ------------------------------------------------ */
  ext(side: 'front' | 'back' | 'left' | 'right', at: number, a: number, b: number, ops: Op[], o: Partial<Wall> = {}) {
    const dir = side === 'front' || side === 'back' ? 'x' : 'z', e = side === 'front' || side === 'right' ? 1 : -1; const d: End = dir === 'x' ? 'own' : 'butt';
    const w: Wall = { dir, at, a, b, ext: e as 1 | -1, fl: 0, ops, ea: d, eb: d, ...o }; this.walls.push(w); return w;
  }
  part(dir: 'x' | 'z', at: number, a: number, b: number, ops: Op[] = [], fl = 0) { const w: Wall = { dir, at, a, b, ext: 0, fl, ops }; this.walls.push(w); return w; }
  room(name: string, x0: number, z0: number, x1: number, z1: number, wall: FaceSpec, floor: FaceSpec | null, o: { fl?: number; dry?: boolean; low?: FaceSpec } = {}): Rm {
    const fl = o.fl ?? 0; const off = (dir: 'x' | 'z', at: number, a: number, b: number) => { let r = 0; for (const w of this.on(dir, at, a, b, fl)) r = Math.max(r, w.ext ? this.E : PT / 2); return r; };
    const r: Rm = { name, x0, z0, x1, z1, fl, wall, floor, cx0: x0 + off('z', x0, z0, z1), cx1: x1 - off('z', x1, z0, z1), cz0: z0 + off('x', z0, x0, x1), cz1: z1 - off('x', z1, x0, x1), y: (fl ? YB1 : Y0) + (floor ? FIN : 0), dry: o.dry ?? true, low: o.low };
    this.rooms.push(r); return r;
  }
  private on(dir: 'x' | 'z', at: number, a: number, b: number, fl: number) { return this.walls.filter(w => w.dir === dir && w.fl === fl && Math.abs(w.at - at) < 0.002 && w.b > a + 0.02 && w.a < b - 0.02); }
  yb(fl: number) { return fl ? YB1 : Y0; }
  yt(fl: number) { return fl ? T1 : T0; }

  /* ------------------------------------------------ wall helpers ------------------------------------------------ */
  /** Box in wall space: s along the wall (absolute), d = distance out of the reference face along the wall's normal. */
  private wb(w: Wall) { const e = w.ext || 1; return (s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, fc: FaceSpec, x: Partial<BoxPart> = {}): BoxPart => { const p = w.at + e * d0, q = w.at + e * d1; return w.dir === 'x' ? bx(s0, s1, y0, y1, Math.min(p, q), Math.max(p, q), fc, x) : bx(Math.min(p, q), Math.max(p, q), y0, y1, s0, s1, fc, x); }; }
  private hull(p: BoxPart): [V3, V3] { return [[p.c[0] - p.s[0] / 2, p.c[1] - p.s[1] / 2, p.c[2] - p.s[2] / 2], [p.c[0] + p.s[0] / 2, p.c[1] + p.s[1] / 2, p.c[2] + p.s[2] / 2]]; }
  /** Panel lying in a wall. back = distance of its back plane, thickness grows along the facing direction (n = +1 / -1 on the axis). */
  private wp(dir: 'x' | 'z', n: number, back: number, s0: number, s1: number, y0: number, y1: number, ops: Op[], yb: number, o: Omit<PanelOpts, 'o' | 'u' | 'v' | 'w' | 'h' | 'holes'>, outline?: V2[]) {
    const us = dir === 'x' ? n : -n; const s = us > 0 ? s0 : s1;
    const holes = ops.map(q => ({ x: us > 0 ? q.c - q.w / 2 - s0 : s1 - q.c - q.w / 2, y: yb + q.sill - y0, w: q.w, h: q.h })).map(h => h.y < 0.06 ? { ...h, h: h.h + h.y + 0.1, y: -0.1 } : h);
    return this.b.addPanel({ ...o, o: dir === 'x' ? [s, y0, back] : [back, y0, s], u: dir === 'x' ? [us, 0, 0] : [0, 0, us], v: [0, 1, 0], w: s1 - s0, h: y1 - y0, holes, outline, uvo: [us * s, y0 - Y0] });
  }
  skinSpec(k: Skin): Omit<PanelOpts, 'o' | 'u' | 'v' | 'w' | 'h'> {
    const t = skinT[k.kind], tint = k.tint;
    switch (k.kind) {
      case 'siding': return { mat: Mat.Wood, pattern: 'planks', cell: [2.2, 0.47], t, front: f(Tex.Siding, tint), back: Tex.Plywood, edge: Tex.WoodRaw };
      case 'boards': return { mat: Mat.Wood, pattern: 'planks', cell: [2.1, 0.3], t, front: f(Tex.WoodFine, tint), back: Tex.Plywood, edge: Tex.WoodRaw };
      case 'shakes': return { mat: Mat.Shingle, pattern: 'voronoi', cell: k.cell ?? 0.7, t, front: f(Tex.Shingle, tint), back: Tex.Plywood, edge: Tex.WoodRaw };
      case 'brick': return { mat: Mat.Brick, pattern: 'voronoi', cell: k.cell ?? this.brickCell, t, front: f(Tex.Brick, tint), back: f(Tex.Brick, tint, 0.8), edge: Tex.BrickCore };
      case 'stone': return { mat: Mat.Brick, pattern: 'voronoi', cell: k.cell ?? this.brickCell, t, front: Tex.Stone, back: Tex.Stone, edge: Tex.BrickCore };
      case 'stucco': return { mat: Mat.Drywall, strong: 2, pattern: 'voronoi', cell: k.cell ?? 0.8, t, front: f(Tex.Stucco, tint), back: Tex.Gypsum, edge: Tex.Gypsum };
    }
  }

  /** Build all walls. */
  buildWalls() { for (const w of this.walls) w.ext ? this.extWall(w) : this.partWall(w); }

  private inset(w: Wall, p: number) { // how far a partition stops short of the wall it runs into
    let r = 0; for (const o of this.walls) if (o.dir !== w.dir && o.fl === w.fl && Math.abs(o.at - p) < 0.002 && o.a < w.at + 0.02 && o.b > w.at - 0.02) r = Math.max(r, o.ext ? this.SK + ST : 0.035); return r;
  }
  private partWall(w: Wall) {
    const a = w.a + this.inset(w, w.a), c = w.b - this.inset(w, w.b), yb = this.yb(w.fl), yt = this.yt(w.fl) - DW;
    this.frame(w, a, c, yb, yt, -0.035, 0.035, 0.66);
    for (const o of w.ops) this.opening(w, o, yb, -PT / 2, PT / 2);
  }
  private extWall(w: Wall) {
    const { b, SK } = this; const k = w.skin ?? this.skin, sk = skinT[k.kind]; const yb = this.yb(w.fl), yt = this.yt(w.fl), e = w.ext;
    const top = w.top ?? (w.fl === 0 && this.walls.some(q => q.fl === 1) ? YB1 : yt + CH);
    const I = (t: End | undefined) => t === 'butt' ? [SK, SK + ST] : t === 'inOwn' ? [0, -SK - ST] : t === 'inButt' || t === 'flat' ? [0, 0] : [0, SK]; const A = I(w.ea), B = I(w.eb);
    if (!w.noSkin) this.wp(w.dir, e, w.at - e * sk, w.a + A[0], w.b - B[0], w.fl || k.kind === 'brick' || k.kind === 'stone' ? yb : yb + 0.007, top, w.ops, yb, this.skinSpec(k));
    this.frame(w, w.a + A[1], w.b - B[1], yb, yt, -SK - ST, -SK, this.studGap, w.uninsulated ? 0 : this.insul);
    for (const o of w.ops) this.opening(w, o, yb, -this.E, 0); void b;
  }
  /** Bottom plate, studs in two parts, headers, sills, cripples, top plate. */
  frame(w: Wall, s0: number, s1: number, yb: number, yt: number, d0: number, d1: number, gap: number, insul = 0) {
    const b = this.b, B = this.wb(w), dm = (d0 + d1) / 2, dep = d1 - d0, P = (s: number, y: number): V3 => { const q = w.at + (w.ext || 1) * dm; return w.dir === 'x' ? [s, y, q] : [q, y, s]; };
    const up: V3 = w.dir === 'x' ? [0, 0, 1] : [1, 0, 0]; const o = { mat: Mat.Timber, interior: true, face: Tex.WoodRaw as FaceSpec }; const tp = 0.09, bp = 0.045, top = yt - tp;
    const stud = (s: number, y0: number, y1: number, parts = 2) => { if (y1 - y0 > 0.04) b.addBeam({ ...o, a: P(s, y0), b: P(s, y1), w: 0.045, h: dep, up, parts }); };
    const long = (a: number, c: number, y: number, h: number, len = 1.9) => { if (c - a > 0.03) b.addBeam({ ...o, a: P(a, y), b: P(c, y), w: dep, h, up: [0, 1, 0], parts: Math.max(1, Math.round((c - a) / len)) }); };
    const ops = w.ops.slice().sort((p, q) => p.c - q.c); let s = s0;
    for (const q of ops) if (q.sill === 0) { long(s, q.c - q.w / 2, yb + bp / 2, bp); s = q.c + q.w / 2; } long(s, s1, yb + bp / 2, bp);
    long(s0, s1, yt - tp / 2, tp);
    const used: [number, number][] = [];
    for (const q of ops) {
      const a = q.c - q.w / 2, c = q.c + q.w / 2, hy = yb + q.sill + q.h; const hh = Math.min(q.w > 2 ? 0.24 : 0.15, top - hy); used.push([a - 0.085, c + 0.085]);
      for (const k of [a - 0.0225, c + 0.0225]) if (k > s0 && k < s1) stud(k, yb + bp, top);
      if (hh > 0.03) long(a, c, hy + hh / 2, hh, 1.6); const gapY = top - hy - hh; if (gapY > 0.12) for (let k = a + 0.3; k < c - 0.15; k += 0.6) stud(k, hy + hh, top, 1);
      if (q.sill > 0.15) { long(a, c, yb + q.sill - 0.0225, 0.045); for (let k = a + Math.min(0.3, q.w / 2); k < c - 0.12; k += 0.6) stud(k, yb + bp, yb + q.sill - 0.045, 1); }
    }
    const n = Math.max(1, Math.round((s1 - s0 - 0.045) / gap)); const free = (k: number) => !used.some(u => k > u[0] - 0.02 && k < u[1] + 0.02); let prev = NaN;
    for (let i = 0; i <= n; i++) { const k = s0 + 0.0225 + (s1 - s0 - 0.045) * i / n; if (!free(k)) { prev = NaN; continue; } stud(k, yb + bp, top);
      if (insul && !Number.isNaN(prev) && k - prev > 0.35 && b.rng.chance(insul) && !used.some(u => u[1] > prev && u[0] < k)) for (const [y0, y1] of [[yb + bp, yb + 1.2], [yb + 1.21, top]]) combo(b, { mat: Mat.Fabric, interior: true }, [B(prev + 0.024, k - 0.024, y0, y1, d0 + 0.012, d1 - 0.004, Tex.Insulation)]);
      prev = k; }
  }

  /* ------------------------------------------------ openings ------------------------------------------------ */
  private opening(w: Wall, o: Op, yb: number, d0: number, d1: number) {
    const b = this.b, B = this.wb(w); const x = !!w.ext, a = o.c - o.w / 2, c = o.c + o.w / 2, y0 = yb + o.sill, y1 = y0 + o.h; const st: WinStyle = { ...this.winStyle, ...o.win }; const k = (w.skin ?? this.skin).kind;
    const tr = x && st.trim === 'stone' ? 'stone' : x ? st.trim : 'wood'; const F = f(Tex.Plastic, x ? st.tint : this.baseTint), FI = f(Tex.Plastic, this.baseTint); const ow = tr === 'wood' ? 0.09 : 0, ot = 0.024, iw = 0.07, it = 0.014; const isWin = o.kind === 'win'; const J = { mat: Mat.Wood, interior: !x };
    const yl = o.sill === 0 ? yb + (w.fl || !x ? 0.002 : 0.0) : y0;
    // side linings with casing on both faces
    for (const [s, q] of [[a, 1], [c, -1]] as const) {
      const ln = B(Math.min(s, s + q * LT), Math.max(s, s + q * LT), yl, y1, d0, d1, F); const parts = [ln]; const m = (p: number, r: number) => [Math.min(p, r), Math.max(p, r)] as const;
      { const [p, r] = m(s - q * iw, s + q * 0.012); parts.push(B(p, r, yl + (isWin ? 0 : 0.014), y1 + iw, d0 - it, d0 + 0.002, FI)); }
      if (x && ow) { const [p, r] = m(s - q * ow, s + q * 0.012); parts.push(B(p, r, yl, y1, d1 - 0.004, d1 + ot, F)); }
      if (!x) { const [p, r] = m(s - q * iw, s + q * 0.012); parts.push(B(p, r, yl + 0.014, y1 + iw, d1 - 0.002, d1 + it, FI)); }
      combo(b, { ...J, hull: this.hull(B(ln.c[w.dir === 'x' ? 0 : 2] - LT / 2, ln.c[w.dir === 'x' ? 0 : 2] + LT / 2, yl, y1 - LT, d0 - it, d1 + (x && !ow ? 0 : it), F)) }, parts);
    }
    { const parts = [B(a + LT, c - LT, y1 - LT, y1, d0, d1, F), B(a + 0.012, c - 0.012, y1 - 0.012, y1 + iw, d0 - it, d0 + 0.002, FI)];
      if (x && ow) { parts.push(B(a - ow - 0.015, c + ow + 0.015, y1 - 0.012, y1 + 0.105, d1 - 0.004, d1 + ot + 0.004, F), B(a - ow - 0.035, c + ow + 0.035, y1 + 0.105, y1 + 0.13, d1 - 0.004, d1 + ot + 0.03, F)); }
      if (!x) parts.push(B(a + 0.012, c - 0.012, y1 - 0.012, y1 + iw, d1 - 0.002, d1 + it, FI));
      combo(b, { ...J, hull: this.hull(B(a, c, y1 - LT, y1, d0 - it, d1 + (x && !ow ? 0 : it), F)) }, parts); }
    if (tr === 'stone') { const L = f(Tex.Concrete, C.trim); const n = Math.max(1, Math.round((o.w + 0.3) / 0.9)); for (let i = 0; i < n; i++) { const l = (o.w + 0.3) / n; if (!o.arch) combo(b, { mat: Mat.Concrete, strong: 0.4 }, [B(a - 0.15 + i * l, a - 0.15 + (i + 1) * l, y1 + 0.001, y1 + 0.17, d1 + 0.001, d1 + 0.024, L)]); if (isWin) combo(b, { mat: Mat.Concrete, strong: 0.4 }, [B(a - 0.15 + i * l, a - 0.15 + (i + 1) * l, y0 - 0.09, y0 - 0.001, d1 + 0.001, d1 + 0.055, L)]); } }
    if (isWin) { // sill board, inside stool
      combo(b, { ...J, hull: this.hull(B(a, c, y0, y0 + LT, d0 - 0.03, d1 + 0.03, F)) }, [B(a + LT, c - LT, y0, y0 + LT, d0, d1 + 0.012, F), B(a - iw - 0.02, c + iw + 0.02, y0 + 0.004, y0 + 0.03, d0 - 0.055, d0 - 0.001, FI), B(a - iw, c + iw, y0 - 0.06, y0 + 0.004, d0 - it, d0 - 0.001, FI), ...(x && ow ? [B(a - ow - 0.03, c + ow + 0.03, y0 - 0.035, y0 + 0.002, d1 + 0.001, d1 + 0.06, F)] : [])]);
      this.window(B, st, a + LT, c - LT, y0 + LT, y1 - LT, d1 - (k === 'brick' || k === 'stone' ? 0.075 : k === 'stucco' ? 0.06 : 0.03));
      if (o.arch) this.archFill(w, o, yb, d1 - 0.05, d1 + 0.004, f(Tex.Stucco, C.ext));
      if (o.shutter) for (const q of [-1, 1]) { const sw = Math.min(0.42, o.w * 0.42), s0 = q < 0 ? a - ow - 0.02 - sw : c + ow + 0.02; const S = f(Tex.Plastic, o.shutter), s1 = s0 + sw; const p = [B(s0, s1, y0 - 0.02, y1 + 0.02, d1 + 0.001, d1 + 0.02, f(Tex.Plastic, o.shutter, 0.5))]; const r = 0.05, ym = y0 + o.h * 0.48;
        p.push(B(s0, s0 + r, y0 - 0.02, y1 + 0.02, d1 + 0.02, d1 + 0.036, S), B(s1 - r, s1, y0 - 0.02, y1 + 0.02, d1 + 0.02, d1 + 0.036, S)); for (const y of [y0 - 0.02, ym, y1 - 0.045]) p.push(B(s0 + r, s1 - r, y, y + 0.065, d1 + 0.02, d1 + 0.036, S));
        for (const [u0, u1] of [[y0 + 0.045, ym], [ym + 0.065, y1 - 0.045]]) { const n = Math.round((u1 - u0) / 0.105); for (let i = 0; i < n; i++) p.push(B(s0 + r, s1 - r, u0 + (i + 0.25) * (u1 - u0) / n, u0 + (i + 0.85) * (u1 - u0) / n, d1 + 0.02, d1 + 0.03, S, { skip: 'px nx' })); }
        combo(b, { mat: Mat.Wood }, p); }
      if (o.box) { const W = f(Tex.WoodFine, C.trim), n = Math.max(1, Math.round(o.w / 0.8)); for (let i = 0; i < n; i++) { const s0 = a + i * o.w / n, s1 = s0 + o.w / n; combo(b, { mat: Mat.Wood }, [B(s0, s1, y0 - 0.27, y0 - 0.065, d1 + 0.002, d1 + 0.2, W, { py: f(Tex.Bark, C.dark) })]); const m = B(s0, s1, y0 - 0.05, y0 + 0.05, d1 + 0.05, d1 + 0.2, W); flowerRow(b, m.c, m.s); } }
      if (o.drape && x) this.drape(w, o, yb, d0);
      return;
    }
    // floor level openings
    combo(b, { mat: Mat.Wood, interior: !x }, [B(a + LT, c - LT, yb + 0.0005, yb + (x ? 0.02 : FIN + 0.001), d0 + (x ? -0.0 : 0.002), d1 + (x ? 0.02 : -0.002), x ? f(Tex.Metal, C.dark) : f(Tex.WoodFine, C.woodD))]);
    if (o.kind === 'slide') { const m = (a + c) / 2, y = yb + 0.022; const fr = { ...st, type: 'fix' as const, rows: 1, cols: 1 }; this.sash(B, fr, a + LT, m + 0.03, y, y1 - LT, d1 - 0.045, 0.07); this.sash(B, fr, m - 0.03, c - LT, y, y1 - LT, d1 - 0.1, 0.07); if (o.drape) this.drape(w, o, yb, d0); return; }
    if (o.kind === 'gar') { this.garageDoor(w, a + LT, c - LT, yb + 0.01, y1 - LT, d1 - 0.09); return; }
    if (o.kind === 'door' && o.leaf !== 'none') { const h = o.hinge ?? 1; const q = w.ext || 1; const dl = x ? d1 - 0.07 : 0; const s = h > 0 ? a + LT + 0.004 : c - LT - 0.004; const at = w.at + q * dl;
      // local leaf runs along +x from the hinge; rotate it onto the wall axis
      const base = w.dir === 'x' ? (h > 0 ? 0 : Math.PI) : (h > 0 ? -Math.PI / 2 : Math.PI / 2); const swing = (o.ajar ?? 0) * Math.PI / 180 * (w.dir === 'x' ? -h : h);
      b.push(w.dir === 'x' ? [s, yb + 0.022, at] : [at, yb + 0.022, s], base + swing); leaf(b, o.w - 2 * LT - 0.008, o.h - LT - 0.03, o.leaf ?? 'six', o.tint ?? (x ? C.acc : this.doorTint), !x); b.pop(); }
    if (o.arch) this.archFill(w, o, yb, d1 - 0.12, d1 + 0.004, x ? f(Tex.Stucco, C.ext) : paint(C.wallA));
  }
  /** Two spandrel pieces that turn a rectangular opening into an arch. */
  archFill(w: Wall, o: Op, yb: number, d0: number, d1: number, fc: FaceSpec) {
    const e = w.ext || 1; const r = o.w / 2 - LT, y1 = yb + o.sill + o.h - LT, ry = Math.min(r, o.h * 0.4); const z0 = w.at + e * d0, z1 = w.at + e * d1;
    for (const q of [-1, 1]) archCorner(this.b, w.dir === 'x' ? 'z' : 'x', o.c, q, r, ry, y1, Math.min(z0, z1), Math.max(z0, z1), fc, false, LT);
  }
  private window(B: ReturnType<Shell['wb']>, st: WinStyle, a: number, c: number, y0: number, y1: number, d: number) {
    if (st.type === 'dh') { const m = (y0 + y1) / 2; this.sash(B, st, a, c, m - 0.02, y1, d, 0.042); this.sash(B, st, a, c, y0, m + 0.02, d - 0.05, 0.042); }
    else if (st.type === 'case') { const n = Math.max(1, Math.round((c - a) / 0.75)); for (let i = 0; i < n; i++) this.sash(B, st, a + (c - a) * i / n, a + (c - a) * (i + 1) / n, y0, y1, d, 0.05); }
    else { const n = Math.max(1, Math.round((c - a) / 1.35)); for (let i = 0; i < n; i++) this.sash(B, st, a + (c - a) * i / n, a + (c - a) * (i + 1) / n, y0, y1, d, 0.05); }
  }
  private sash(B: ReturnType<Shell['wb']>, st: WinStyle, a: number, c: number, y0: number, y1: number, d: number, r: number) {
    const F = f(Tex.Plastic, st.tint), p = [B(a, a + r, y0, y1, d - 0.036, d, F), B(c - r, c, y0, y1, d - 0.036, d, F), B(a + r, c - r, y0, y0 + r, d - 0.036, d, F, { skip: 'px nx' }), B(a + r, c - r, y1 - r, y1, d - 0.036, d, F, { skip: 'px nx' })];
    if (st.type !== 'dh') { p[0] = B(a, a + r, y0, y1, d - 0.036, d, F); }
    const mw = 0.018; for (let i = 1; i < st.cols; i++) { const s = a + r + (c - a - 2 * r) * i / st.cols; p.push(B(s - mw / 2, s + mw / 2, y0 + r, y1 - r, d - 0.034, d - 0.008, F, { skip: 'py ny' })); }
    for (let i = 1; i < st.rows; i++) { const y = y0 + r + (y1 - y0 - 2 * r) * i / st.rows; p.push(B(a + r, c - r, y - mw / 2, y + mw / 2, d - 0.033, d - 0.009, F, { skip: 'px nx' })); }
    combo(this.b, { mat: Mat.Wood }, p);
    const g = B(a + r * 0.5, c - r * 0.5, y0 + r * 0.5, y1 - r * 0.5, d - 0.05, d - 0.038, F); const w = this.cur(g); const parts = Math.max(1, Math.round((w.len) / 1.1));
    for (let i = 0; i < parts; i++) this.b.addGlass({ o: w.x ? [g.c[0] - w.len / 2 + w.len * i / parts, g.c[1] - g.s[1] / 2, g.c[2] - 0.006] : [g.c[0] - 0.006, g.c[1] - g.s[1] / 2, g.c[2] + w.len / 2 - w.len * i / parts], u: w.x ? [1, 0, 0] : [0, 0, -1], v: [0, 1, 0], w: w.len / parts, h: g.s[1] });
  }
  private cur(g: BoxPart) { const x = g.s[0] > g.s[2]; return { x, len: x ? g.s[0] : g.s[2] }; }
  private garageDoor(w: Wall, a: number, c: number, y0: number, y1: number, d: number) {
    const b = this.b, B = this.wb(w), n = 4, h = (y1 - y0) / n, F = f(Tex.Metal, C.trim), G = f(Tex.Metal, C.trim, 0.72); const cols = Math.max(2, Math.round((c - a) / 0.62)); const half = Math.max(2, Math.round((c - a) / 1.3));
    for (let i = 0; i < n; i++) for (let j = 0; j < half; j++) {
      const s0 = a + (c - a) * j / half, s1 = a + (c - a) * (j + 1) / half, y = y0 + i * h, u = y + h - 0.006; const top = i === n - 1; const m = Math.max(1, Math.round(cols / half)); const parts: BoxPart[] = []; const pw = (s1 - s0) / m;
      if (!top) { parts.push(B(s0, s1, y, u, d - 0.04, d, F, { pz: undefined })); for (let k = 0; k < m; k++) { const p0 = s0 + k * pw + 0.06, p1 = s0 + (k + 1) * pw - 0.06; parts.push(B(p0, p1, y + 0.07, u - 0.07, d, d + 0.004, G), B(p0 + 0.03, p1 - 0.03, y + 0.1, u - 0.1, d + 0.004, d + 0.012, F)); } }
      else { parts.push(B(s0, s1, y, y + 0.09, d - 0.04, d, F), B(s0, s1, u - 0.09, u, d - 0.04, d, F)); for (let k = 0; k <= m; k++) { const s = s0 + k * pw; parts.push(B(Math.max(s0, s - 0.05), Math.min(s1, s + 0.05), y + 0.09, u - 0.09, d - 0.04, d, F)); } }
      if (i === 0 && j === half >> 1) parts.push(B(s0 - 0.09, s0 + 0.09, u - 0.05, u - 0.025, d + 0.01, d + 0.035, Tex.Steel));
      combo(b, { mat: Mat.Metal, strong: 0.35 }, parts);
      if (top) { const g = B(s0 + 0.03, s1 - 0.03, y + 0.07, u - 0.07, d - 0.055, d - 0.043, F), q = this.cur(g); b.addGlass({ o: q.x ? [g.c[0] - q.len / 2, g.c[1] - g.s[1] / 2, g.c[2] - 0.006] : [g.c[0] - 0.006, g.c[1] - g.s[1] / 2, g.c[2] + q.len / 2], u: q.x ? [1, 0, 0] : [0, 0, -1], v: [0, 1, 0], w: q.len, h: g.s[1] }); }
    }
    for (const s of [a + 0.02, c - 0.02]) { combo(b, { mat: Mat.Metal, interior: true, strong: 0.3 }, [B(s - 0.02, s + 0.02, y0, y1 + 0.02, d - 0.1, d - 0.045, Tex.Steel)]); }
  }
  private drape(w: Wall, o: Op, yb: number, d0: number) {
    const b = this.b, B = this.wb(w), y1 = yb + o.sill + o.h + 0.1, a = o.c - o.w / 2, c = o.c + o.w / 2; const t = f(Tex.Fabric, o.drapeTint ?? C.fabB); const I = { interior: true, ghost: true };
    if (o.drape === 'blind') { const n = Math.round(o.h * 0.62 / 0.07); const p = [B(a + 0.04, c - 0.04, y1 - 0.18, y1 - 0.13, d0 - 0.06, d0 - 0.016, trimF)]; for (let i = 0; i < n; i++) { const y = y1 - 0.2 - i * 0.07; p.push(B(a + 0.05, c - 0.05, y - 0.05, y, d0 - 0.036, d0 - 0.03, trimF, { skip: 'px nx py' })); } combo(b, { mat: Mat.Plastic, ...I }, p); return; }
    combo(b, { mat: Mat.Metal, ...I, strong: 0.2 }, [B(a - 0.22, c + 0.22, y1 - 0.012, y1 + 0.012, d0 - 0.095, d0 - 0.071, f(Tex.Metal, C.dark)), B(a - 0.13, a - 0.11, y1 - 0.02, y1 + 0.02, d0 - 0.085, d0 - 0.001, f(Tex.Metal, C.dark)), B(c + 0.11, c + 0.13, y1 - 0.02, y1 + 0.02, d0 - 0.085, d0 - 0.001, f(Tex.Metal, C.dark))]);
    const lo = o.drape === 'long' ? yb + 0.04 : yb + o.sill - 0.14, cw = Math.min(0.5, o.w * 0.3);
    for (const q of [-1, 1]) { const s = q < 0 ? a - 0.18 + cw / 2 : c + 0.18 - cw / 2, m = B(s, s, lo, lo, d0 - 0.083, d0 - 0.083, t).c; b.push(m, w.dir === 'x' ? 0 : Math.PI / 2); pleat(b, { mat: Mat.Fabric, ...I, c: [0, 0, 0], w: cw, h: y1 - 0.02 - lo, folds: Math.max(3, Math.round(cw / 0.1)), depth: 0.026, face: t }); b.pop(); }
  }

  /* ------------------------------------------------ rooms ------------------------------------------------ */
  buildRooms() {
    for (const r of this.rooms) {
      const b = this.b, yb = this.yb(r.fl), T = this.yt(r.fl); const y0 = yb + 0.018, y1 = T - DW;
      for (const side of ['x0', 'x1', 'z0', 'z1'] as const) {
        const dir = side[0] === 'x' ? 'z' : 'x', at = r[side], n = side[1] === '0' ? 1 : -1, face = side === 'x0' ? r.cx0 : side === 'x1' ? r.cx1 : side === 'z0' ? r.cz0 : r.cz1;
        const [na, nb] = dir === 'x' ? [r.x0, r.x1] : [r.z0, r.z1], [ca, cb] = dir === 'x' ? [r.cx0 - (r.cx0 > r.x0 ? DW : 0), r.cx1 + (r.cx1 < r.x1 ? DW : 0)] : [r.cz0, r.cz1];
        for (const w of this.on(dir, at, na, nb, r.fl)) {
          const s0 = Math.max(ca, w.a), s1 = Math.min(cb, w.b); if (s1 - s0 < 0.05) continue; const ops = w.ops.filter(o => o.c > s0 - 0.3 && o.c < s1 + 0.3);
          const mk = (fc: FaceSpec, ya: number, yc: number) => { const tile = (typeof fc === 'number' ? fc : fc.tex) === Tex.Tile; this.wp(dir, n, face - n * DW, s0, s1, ya, yc, ops, yb, { mat: tile ? Mat.Tile : Mat.Drywall, pattern: tile ? 'grid' : 'voronoi', cell: tile ? 0.6 : this.dryCell, t: DW, front: fc, back: Tex.Gypsum, edge: Tex.Gypsum, interior: true }); };
          if (r.dry) { if (r.low) { mk(r.low, y0, yb + 1.0); mk(r.wall, yb + 1.0, y1); this.strip(dir, face, n, s0, s1, ops, yb + 0.985, yb + 1.025, 0.018, 1.0); } else mk(r.wall, y0, y1); }
          if (r.floor && r.dry && r.name !== 'garage') this.strip(dir, face, n, s0, s1, ops.filter(o => o.sill === 0), yb + 0.017, yb + 0.105, 0.013, 0);
        }
      }
      const cr = (v: number, c: number) => v === c ? v : Math.abs(c - v) < 0.06 ? v : c + (c > v ? -DW : DW);
      const X0 = cr(r.x0, r.cx0), X1 = cr(r.x1, r.cx1), Z0 = cr(r.z0, r.cz0), Z1 = cr(r.z1, r.cz1);
      const hc = this.holes[r.fl].map(h => ({ x: h.x - X0, y: h.z - Z0, w: h.w, h: h.d }));
      b.addPanel({ mat: Mat.Drywall, pattern: 'voronoi', cell: this.ceilCell, t: DW, front: Tex.Plaster, back: Tex.Gypsum, edge: Tex.Gypsum, interior: true, o: [X0, T, Z0], u: [1, 0, 0], v: [0, 0, 1], w: X1 - X0, h: Z1 - Z0, holes: hc });
      if (r.floor) { const F = f0(r.floor), hf = r.fl ? this.holes[0].map(h => ({ x: h.x - r.cx0, y: r.cz1 - h.z - h.d, w: h.w, h: h.d })) : []; const base = { o: [r.cx0, yb, r.cz1] as V3, u: [1, 0, 0] as V3, v: [0, 0, -1] as V3, w: r.cx1 - r.cx0, h: r.cz1 - r.cz0, holes: hf, t: FIN, front: r.floor, interior: true, uvo: [r.cx0, -r.cz1] as V2 };
        if (F === Tex.Carpet) b.addPanel({ ...base, mat: Mat.Fabric, pattern: 'voronoi', cell: 1.25, back: Tex.Fabric, edge: Tex.Fabric });
        else if (F === Tex.WoodFloor) b.addPanel({ ...base, mat: Mat.Wood, pattern: 'planks', cell: [2.0, 0.64], back: Tex.WoodRaw, edge: Tex.WoodRaw });
        else b.addPanel({ ...base, mat: Mat.Tile, pattern: 'grid', cell: 0.8, back: Tex.Concrete, edge: Tex.Ceramic }); }
    }
  }
  /** Baseboard / chair rail pieces along a wall face, leaving openings free. */
  private strip(dir: 'x' | 'z', face: number, n: number, s0: number, s1: number, ops: Op[], y0: number, y1: number, t: number, lvl: number) {
    let s = s0 + (dir === 'x' ? DW : t); const end = s1 - (dir === 'x' ? DW : t); const cut = ops.filter(o => o.sill <= lvl && o.sill + o.h > lvl).map(o => [o.c - o.w / 2 - 0.071, o.c + o.w / 2 + 0.071]).sort((a, c) => a[0] - c[0]); cut.push([end, end]);
    for (const [a, c] of cut) { const L = Math.min(a, end) - s; if (L > 0.03) { const k = Math.max(1, Math.round(L / 1.8)); for (let i = 0; i < k; i++) { const p = s + L * i / k, q = s + L * (i + 1) / k, d0 = Math.min(face, face + n * t), d1 = Math.max(face, face + n * t); combo(this.b, { mat: Mat.Wood, interior: true }, [dir === 'x' ? bx(p, q, y0, y1, d0, d1, f(Tex.Plastic, this.baseTint)) : bx(d0, d1, y0, y1, p, q, f(Tex.Plastic, this.baseTint))]); } } s = Math.max(s, c); }
  }

  /** Joists, rim boards and plywood deck between the storeys. */
  midFloor(x0: number, z0: number, x1: number, z1: number) {
    const b = this.b, i = this.SK; const o = { mat: Mat.Timber, interior: true, face: Tex.WoodRaw as FaceSpec }; const y = T0 + JH / 2; const a = x0 + i, c = x1 - i, p = z0 + i, q = z1 - i, H = this.holes[0];
    for (const z of [p + 0.02, q - 0.02]) b.addBeam({ ...o, a: [a, y, z], b: [c, y, z], w: 0.04, h: JH, parts: 6 });
    const n = Math.round((c - a) / 0.62); for (let k = 0; k <= n; k++) { const x = a + 0.0225 + (c - a - 0.045) * k / n; let zs: [number, number][] = [[p + 0.042, q - 0.042]]; for (const h of H) if (x > h.x - 0.03 && x < h.x + h.w + 0.03) zs = zs.flatMap(([u, v]) => [[u, Math.min(v, h.z - 0.045)], [Math.max(u, h.z + h.d + 0.045), v]] as [number, number][]).filter(([u, v]) => v - u > 0.1); for (const [u, v] of zs) b.addBeam({ ...o, a: [x, y, u], b: [x, y, v], w: 0.045, h: JH, parts: Math.max(1, Math.round((v - u) / 2.2)) }); }
    for (const h of H) { for (const z of [h.z - 0.0225, h.z + h.d + 0.0225]) b.addBeam({ ...o, a: [h.x - 0.4, y, z], b: [h.x + h.w + 0.4, y, z], w: 0.045, h: JH, parts: 1, strong: 2 }); }
    b.addPanel({ mat: Mat.Wood, pattern: 'grid', cell: [1.25, 0.8], t: DECK, front: Tex.Plywood, back: Tex.Plywood, edge: Tex.WoodRaw, interior: true, o: [a, T0 + JH, q], u: [1, 0, 0], v: [0, 0, -1], w: c - a, h: q - p, holes: H.map(h => ({ x: h.x - a, y: q - h.z - h.d, w: h.w, h: h.d })) });
  }

  /* ------------------------------------------------ outside trim ------------------------------------------------ */
  /** Vertical corner dressing. sx, sz = outward signs. */
  corner(x: number, z: number, sx: number, sz: number, y0 = Y0 + 0.03, y1 = T0 - 0.08, kind: SkinKind = this.skin.kind) {
    const b = this.b; const q = kind === 'brick' || kind === 'stone', st = kind === 'stucco'; const t = st ? 0.03 : q ? 0.02 : 0.024; const F = q ? f(Tex.Concrete, C.trim) : st ? f(Tex.Stucco, C.trim) : f(Tex.Plastic, C.trim); const h = q ? 0.3 : st ? 0.85 : 1.35; const n = Math.max(1, Math.round((y1 - y0) / h));
    for (let i = 0; i < n; i++) { const a = y0 + (y1 - y0) * i / n, c = y0 + (y1 - y0) * (i + 1) / n - (q ? 0.012 : 0); const w0 = q ? (i & 1 ? 0.36 : 0.22) : st ? 0.3 : 0.1, w1 = q ? (i & 1 ? 0.22 : 0.36) : w0; const X = (u: number, v: number) => [Math.min(x + sx * u, x + sx * v), Math.max(x + sx * u, x + sx * v)] as const, Z = (u: number, v: number) => [Math.min(z + sz * u, z + sz * v), Math.max(z + sz * u, z + sz * v)] as const;
      const m = q ? Mat.Brick : st ? Mat.Drywall : Mat.Wood; combo(b, { mat: m }, [bx(...X(-w0, t), a, c, ...Z(0.0005, t), F)]); combo(b, { mat: m }, [bx(...X(0.0005, t), a, c, ...Z(-w1, 0.0005), F)]); }
  }
  /** Down pipe on a wall face; (nx, nz) is the outward normal. */
  downpipe(x: number, z: number, nx: number, nz: number, top: number, d = 0.03) {
    const F = f(Tex.Metal, C.trim); const p = [x + nx * (d + 0.04), z + nz * (d + 0.04)]; const n = 2, y0 = 0.14; for (let i = 0; i < n; i++) { const a = y0 + (top - y0) * i / n, c = y0 + (top - y0) * (i + 1) / n; combo(this.b, { mat: Mat.Metal, strong: 0.2 }, [bx(p[0] - 0.035, p[0] + 0.035, a, c, p[1] - 0.035, p[1] + 0.035, F), bx(p[0] - 0.05 - (nx ? 0.0 : 0), p[0] + 0.05, c - 0.25, c - 0.22, p[1] - 0.05, p[1] + 0.05, F), ...(i === 0 ? [bx(p[0] - 0.036 + Math.min(0, nx * 0.12), p[0] + 0.036 + Math.max(0, nx * 0.12), a - 0.02, a + 0.05, p[1] - 0.036 + Math.min(0, nz * 0.12), p[1] + 0.036 + Math.max(0, nz * 0.12), F)] : [])]); }
  }
  finish(value: number, name: string): Blueprint { void name; this.b.anchorBelow(Y0 - 0.015); this.b.value = value; return this.b.build(); }
}
const f0 = (x: FaceSpec) => typeof x === 'number' ? x : x.tex;

/** Filled corner between an arch and its square opening. axis 'z': arch lies in the xy plane, thickness along z. */
export function archCorner(b: BlueprintBuilder, axis: 'x' | 'z', s: number, side: number, r: number, ry: number, top: number, d0: number, d1: number, fc: FaceSpec, interior = false, grow = 0) {
  const N = 5; const v: V3[] = []; const at = (p: V2, d: number): V3 => axis === 'z' ? [p[0], p[1], d] : [d, p[1], p[0]]; const cnr: V2 = [s + side * (r + grow), top + grow]; const arc: V2[] = []; for (let i = 0; i <= N; i++) { const t = i / N * Math.PI / 2; arc.push([s + side * Math.sin(t) * r, top - ry + Math.cos(t) * ry]); } if (grow) { arc[0] = [s, top + grow]; arc.splice(1, 0, [s, top]); arc.push([s + side * (r + grow), top - ry]); }
  const NN = arc.length - 1; const poly = [cnr, ...arc]; const m = poly.length; for (const d of [d0, d1]) for (const p of poly) v.push(at(p, d)); const faces: { i: number[]; f: FaceSpec }[] = []; const flip = (side > 0) === (axis === 'z');
  const push = (i: number[], fl: boolean) => faces.push({ i: fl ? i.slice().reverse() : i, f: fc });
  for (let i = 1; i <= NN; i++) { push([0, i, i + 1], flip); push([m, m + i, m + i + 1], !flip); push([i, i + 1, m + i + 1, m + i], !flip); }
  b.addSolid(v, faces, { mat: Mat.Drywall, strong: 2, interior });
}

/** Door leaf from the hinge along +x, centred on z = 0, bottom at y = 0. */
export function leaf(b: BlueprintBuilder, w: number, h: number, st: LeafStyle, tint: number, interior: boolean) {
  const t = 0.02, WT = tint === C.woodD || tint === C.woodL ? Tex.WoodFine : Tex.Plastic, F = f(WT, tint), G = f(WT, tint, 0.7), m = h * 0.46, O = { mat: Mat.Wood, interior }; const knob = (parts: BoxPart[]) => { for (const s of [-1, 1]) parts.push(bx(w - 0.085, w - 0.045, 0.9, 1.04, s > 0 ? t : -t - 0.006, s > 0 ? t + 0.006 : -t, Tex.Steel), bx(w - 0.09, w - 0.04, 0.955, 1.0, s > 0 ? t + 0.006 : -t - 0.055, s > 0 ? t + 0.055 : -t - 0.006, Tex.Steel)); return parts; };
  const pan = (p: BoxPart[], x0: number, x1: number, y0: number, y1: number) => { for (const s of [-1, 1]) { const z = (a: number, c: number) => s > 0 ? [t + a, t + c] as const : [-t - c, -t - a] as const; p.push(bx(x0, x1, y0, y1, ...z(0, 0.003), G), bx(x0 + 0.028, x1 - 0.028, y0 + 0.028, y1 - 0.028, ...z(0.003, 0.011), F)); } };
  if (st === 'glass' || st === 'craft') { // solid lower part, glazed top
    const g = st === 'glass' ? 0.35 : 1.32, r = 0.11; const lo = [bx(0, w, 0, g, -t, t, F)]; if (st === 'craft') { pan(lo, 0.1, w / 2 - 0.03, 0.18, g - 0.14); pan(lo, w / 2 + 0.03, w - 0.1, 0.18, g - 0.14); lo.push(bx(0.03, w - 0.03, g - 0.09, g - 0.04, t, t + 0.035, F)); } knob(lo); combo(b, { ...O, hull: [[0, 0, -t], [w, g, t]] }, lo);
    const up = [bx(0, r, g, h, -t, t, F), bx(w - r, w, g, h, -t, t, F), bx(r, w - r, h - r, h, -t, t, F), bx(r, w - r, g, g + 0.05, -t, t, F)]; const n = st === 'craft' ? 3 : 2; for (let i = 1; i < n; i++) { const x = r + (w - 2 * r) * i / n; up.push(bx(x - 0.012, x + 0.012, g + 0.05, h - r, -t, t, F)); } if (st === 'glass') for (let i = 1; i < 4; i++) { const y = g + (h - r - g) * i / 4; up.push(bx(r, w - r, y - 0.01, y + 0.01, -t * 0.9, t * 0.9, F)); }
    combo(b, O, up); b.addGlass({ o: [r - 0.01, g + 0.04, -t - 0.016], u: [1, 0, 0], v: [0, 1, 0], w: w - 2 * r + 0.02, h: h - r - g - 0.03, interior }); return;
  }
  const lo = [bx(0, w, 0, m, -t, t, F)], hi = [bx(0, w, m, h, -t, t, F)];
  if (st === 'six') { const c = w / 2; for (const [x0, x1] of [[0.11, c - 0.045], [c + 0.045, w - 0.11]]) { pan(lo, x0, x1, 0.2, m - 0.08); pan(hi, x0, x1, m + 0.1, h - 0.42); pan(hi, x0, x1, h - 0.34, h - 0.11); } }
  if (st === 'two') { pan(lo, 0.11, w - 0.11, 0.2, m - 0.08); pan(hi, 0.11, w - 0.11, m + 0.1, h - 0.11); }
  if (st === 'plank') { for (const p of [lo, hi]) { const [y0, y1] = p === lo ? [0, m] : [m, h]; for (let i = 0; i < 5; i++) p.push(bx(w * i / 5 + 0.008, w * (i + 1) / 5 - 0.008, y0, y1, t, t + 0.008, F), bx(w * i / 5 + 0.008, w * (i + 1) / 5 - 0.008, y0, y1, -t - 0.008, -t, F)); } lo.push(bx(0.02, w * 0.8, 0.25, 0.32, t + 0.008, t + 0.014, f(Tex.Metal, C.dark))); hi.push(bx(0.02, w * 0.8, h - 0.36, h - 0.29, t + 0.008, t + 0.014, f(Tex.Metal, C.dark))); }
  const H = (y0: number, y1: number): [V3, V3] => [[0, y0, -t], [w, y1, t]]; const kn = knob([]); (kn[0].c[1] < m ? lo : hi).push(...kn); combo(b, { ...O, hull: H(0, m) }, lo); combo(b, { ...O, hull: H(m, h) }, hi);
}

/** Strip of flowers for window boxes. */
export function flowerRow(b: BlueprintBuilder, c: V3, s: V3) {
  const R = b.rng, pos: number[] = [], uv: number[] = [], nrm: number[] = []; const long = s[0] > s[2] ? 0 : 2, L = s[long], n = Math.max(3, Math.round(L / 0.16));
  for (let i = 0; i < n * 2; i++) { const t = ((i + 0.5) / (n * 2) - 0.5) * L, a = R.range(0, Math.PI), k = R.range(0.11, 0.17), y = R.range(0.03, 0.12), dx = Math.cos(a) * k, dz = Math.sin(a) * k, off = R.range(-0.05, 0.05); const px = long === 0 ? t : off, pz = long === 0 ? off : t;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { pos.push(px + dx * (u - 0.5) * 2, y + (v - 0.5) * k * 2, pz + dz * (u - 0.5) * 2); nrm.push(0, 1, 0); uv.push(u, v); } }
  b.addMesh({ mat: Mat.Foliage, ghost: true, c, pos, nrm, uv, face: R.chance(0.7) ? Tex.Flower : Tex.LeafBroad, bucket: 'foliage', hull: [0, 1, 2, 3, 4, 5, 6, 7].map(i => [(i & 1 ? 0.5 : -0.5) * s[0], (i & 2 ? 0.1 : -0.06), (i & 4 ? 0.5 : -0.5) * s[2]] as V3) });
}

/* ==================================================== roofs ==================================================== */
export interface RoofCover { kind: 'shingle' | 'tile'; tint: number; t: number; cell: number }
export const SHINGLE: RoofCover = { kind: 'shingle', tint: C.roof, t: 0.035, cell: 0.95 }, CLAY: RoofCover = { kind: 'tile', tint: C.roof, t: 0.05, cell: 0.92 };
type EndKind = 'gable' | 'abut' | 'valley';
interface Plane { poly: V2[]; e: V2; d: V2; y: number }
export interface GableOpts {
  x0: number; x1: number; /** half span to the outer wall faces */ hw: number; /** top plate height */ T: number; tan: number; ov: number; rk: number; end0?: EndKind; end1?: EndKind;
  cover?: RoofCover; RH?: number; step?: number; soffit?: boolean; gutter?: boolean; gableSkin?: Skin; chords?: boolean;
  /** stretches where the +z (front) eave is cut back to the wall because another roof takes over */ cuts?: V2[];
  /** rectangular holes in plan (chimneys) */ holes?: Hole[]; vent?: boolean; barge?: number; skins?: [boolean, boolean]; tails?: boolean; frieze?: [boolean, boolean]; frameInset?: number;
  /** where the eaves of a valley end start (z > 0 side, z < 0 side) */ eaveFrom?: [number, number];
  /** cover board over the tie beam at open porch gables */ band?: boolean; tailTint?: number;
  /** porch gables: how far the beams below sit back from the side and front faces; the gap gets boarded over */ close?: V2;
}

export class Roof {
  constructor(readonly h: Shell) {}
  private plane(p: Plane, tan: number, c: RoofCover, holes: Hole[] = []) {
    const co = 1 / Math.hypot(1, tan), si = tan * co; const u: V3 = [-p.d[1], 0, p.d[0]], v: V3 = [p.d[0] * co, si, p.d[1] * co];
    const ab = (q: V2): V2 => { const x = q[0] - p.e[0], z = q[1] - p.e[1]; return [x * u[0] + z * u[2], (x * p.d[0] + z * p.d[1]) / co]; }; let out = p.poly.map(ab); if (polyArea(out) < 0) out = out.reverse();
    const hs = holes.map(h => { const a = ab([h.x, h.z]), q = ab([h.x + h.w, h.z + h.d]); return { x: Math.min(a[0], q[0]), y: Math.min(a[1], q[1]), w: Math.abs(a[0] - q[0]), h: Math.abs(a[1] - q[1]) }; });
    this.h.b.addPanel({ mat: c.kind === 'tile' ? Mat.Tile : Mat.Shingle, strong: c.kind === 'tile' ? 2 : 1, pattern: 'voronoi', cell: c.cell, t: c.t, front: f(c.kind === 'tile' ? Tex.RoofTile : Tex.Shingle, c.tint), back: Tex.Plywood, edge: c.kind === 'tile' ? f(Tex.RoofTile, c.tint, 0.7) : f(Tex.Shingle, c.tint, 0.7), o: [p.e[0], p.y, p.e[1]], u, v, w: 1, h: 1, outline: out, holes: hs, uvo: [p.e[0] * u[0] + p.e[1] * u[2], 0] });
  }
  /** Rafters under a plane at the given positions along its eave. endGap = horizontal shortening at the upper end. */
  private rafters(p: Plane, tan: number, RH: number, at: number[], endGap: number, vis: boolean, holes: Hole[] = [], parts = 2, vt: number = C.trim) {
    const co = 1 / Math.hypot(1, tan), si = tan * co, ax = p.d[0] ? 1 : 0; // ax: coordinate that runs along the eave
    for (const s of at) {
      let lo = 1e9, hi = -1e9; const n = p.poly.length; for (let i = 0; i < n; i++) { const a = p.poly[i], c = p.poly[(i + 1) % n]; if ((a[ax] - s) * (c[ax] - s) > 0 || Math.abs(a[ax] - c[ax]) < 1e-9) continue; const t = (s - a[ax]) / (c[ax] - a[ax]), q = a[1 - ax] + (c[1 - ax] - a[1 - ax]) * t, k = (q - p.e[1 - ax]) * p.d[1 - ax]; lo = Math.min(lo, k); hi = Math.max(hi, k); }
      if (hi - lo < 0.25) continue; if (holes.some(h => s > (ax ? h.z : h.x) - 0.05 && s < (ax ? h.z + h.d : h.x + h.w) + 0.05)) continue; lo += 0.055; hi -= endGap; if (hi - lo < 0.15) continue;
      const P = (k: number): V3 => { const y = p.y + k * tan - (RH / 2 + 0.002) / co; const q = p.e[1 - ax] + p.d[1 - ax] * k; return ax ? [q, y, s] : [s, y, q]; };
      this.h.b.addBeam({ mat: Mat.Timber, interior: !vis, face: vis ? f(Tex.WoodFine, vt) : Tex.WoodRaw, end: vis ? f(Tex.WoodFine, vt) : Tex.WoodRaw, a: P(lo + (RH * si) / 2), b: P(hi - (RH * si) / 2), w: 0.045, h: RH, parts: hi - lo > 1.4 ? parts : 1 });
    }
  }
  /** Overhang closing on one eave: soffit, fascia, gutter, frieze. Runs along x at z = s * hw. */
  private eave(a: number, c: number, zw: number, s: number, o: { T: number; tan: number; ov: number; RH: number; soffit: boolean; gutter: boolean; frieze: boolean; cover: RoofCover; axis?: 'z'; /** fascia / gutter run past both ends to meet around a hip corner */ fx?: number; gx?: number | V2 }) {
    const b = this.h.b, F = f(Tex.Plastic, C.trim), co = 1 / Math.hypot(1, o.tan); const L = c - a; if (L < 0.05) return; const ys = o.T + CH - o.ov * o.tan - 0.006, yu = o.T + CH + o.RH / co - o.ov * o.tan;
    const Q = (x0: number, x1: number, y0: number, y1: number, d0: number, d1: number, fc: FaceSpec, e: Partial<BoxPart> = {}) => { const p = zw + s * d0, q = zw + s * d1; return o.axis ? bx(Math.min(p, q), Math.max(p, q), y0, y1, x0, x1, fc, e) : bx(x0, x1, y0, y1, Math.min(p, q), Math.max(p, q), fc, e); };
    const n = Math.max(1, Math.round(L / 1.9)); for (let i = 0; i < n; i++) { const x0 = a + L * i / n, x1 = a + L * (i + 1) / n, e0 = i ? 0 : 1, e1 = i < n - 1 ? 0 : 1, fx = o.fx ?? 0, [g_, h_] = Array.isArray(o.gx) ? o.gx : [o.gx ?? 0, o.gx ?? 0];
      if (o.soffit) combo(b, { mat: Mat.Wood }, [Q(x0, x1, ys - 0.016, ys, 0.001, o.ov, F), ...(o.frieze ? [] : [])]);
      combo(b, { mat: Mat.Wood }, [Q(x0 - e0 * fx, x1 + e1 * fx, (o.soffit ? ys : yu - 0.13) - 0.03, yu - 0.004, o.ov + 0.0, o.ov + 0.022, F)]);
      if (o.frieze) combo(b, { mat: Mat.Wood }, [Q(x0, x1, ys - 0.15, ys - 0.017, 0.001, 0.02, F)]);
      if (o.gutter) { const y1 = yu - 0.022 - 0.03 * o.tan, g0 = o.ov + 0.023, G = f(Tex.Metal, C.trim), D = f(Tex.Metal, C.dark, 0.5); combo(b, { mat: Mat.Metal, strong: 0.25 }, [Q(x0 - e0 * g_, x1 + e1 * h_, y1 - 0.075, y1 - 0.02, g0, g0 + 0.09, G, { py: D }), Q(x0 - e0 * g_, x1 + e1 * h_, y1 - 0.02, y1, g0 + 0.082, g0 + 0.1, G), Q(x0 - e0 * g_, x1 + e1 * h_, y1 - 0.092, y1 - 0.075, g0, g0 + 0.055, G)]); } }
    void o.cover;
  }
  /** Gable roof with the ridge along local x at z = 0. Use builder.push() for other orientations. */
  gable(g: GableOpts) {
    const h = this.h, b = h.b; const cv = g.cover ?? SHINGLE, RH = g.RH ?? 0.1, tan = g.tan, co = 1 / Math.hypot(1, tan), e0 = g.end0 ?? 'gable', e1 = g.end1 ?? 'gable', ins = g.frameInset ?? h.SK; const T = g.T, soffit = g.soffit ?? true;
    const zE = g.hw + g.ov + 0.05, y0 = T + CH + RH / co + g.hw * tan; /* sheathing underside height at z = 0 */ const yAt = (z: number) => y0 - Math.abs(z) * tan; const X0 = e0 === 'gable' ? g.x0 - g.rk : g.x0, X1 = e1 === 'gable' ? g.x1 + g.rk : g.x1;
    const back = e0 === 'valley' ? g.hw : 0; const xs: number[] = []; const st = g.step ?? 1.0, n = Math.max(1, Math.round((g.x1 - g.x0 - 2 * ins - 0.05) / st)); for (let i = 0; i <= n; i++) xs.push(g.x0 + ins + 0.025 + (g.x1 - g.x0 - 2 * ins - 0.05) * i / n);
    const jacks: number[] = []; if (back) for (let x = g.x0 - 0.45; x > g.x0 - back + 0.5; x -= 0.8) jacks.push(x);
    for (const s of [1, -1]) {
      let base: V2[] = back ? [[g.x0 - back, 0], [X1, 0], [X1, s * zE], [g.x0 + zE - g.hw, s * zE]] : [[X0, 0], [X1, 0], [X1, s * zE], [X0, s * zE]]; const mk = (poly: V2[]): Plane => ({ poly, e: [0, s * zE], d: [0, -s], y: yAt(zE) });
      const pieces: V2[][] = []; let x = -1e3; for (const [a, c] of s > 0 ? g.cuts ?? [] : []) { pieces.push(clipHalf(clipHalf(base, -1, 0, -x), 1, 0, a)); pieces.push(clipHalf(clipHalf(clipHalf(base, -1, 0, -a), 1, 0, c), 0, 1, g.hw)); x = c; } pieces.push(clipHalf(base, -1, 0, -x)); base = [];
      for (const p of pieces) if (p.length && polyArea(p) !== 0) { this.plane(mk(p), tan, cv, g.holes); this.rafters(mk(p), tan, RH, [...xs, ...jacks].filter(q => p.some(v => v[0] < q) && p.some(v => v[0] > q)), 0.03, !!g.tails, g.holes, 2, g.tailTint); }
      const seg: V2[] = []; let q = back ? g.eaveFrom?.[s > 0 ? 0 : 1] ?? g.x0 + g.ov + 0.15 : X0; for (const [a, c] of s > 0 ? g.cuts ?? [] : []) { seg.push([q, a]); q = c; } if (q < g.x1 - 0.01) seg.push([q, X1]); /* a cut up to the gable leaves the corner to the other roof */
      const w0 = e0 === 'gable' ? g.x0 + 0.1 : g.x0; void w0;
      for (const [a, c] of seg) this.eave(a, c, s * g.hw, s, { T, tan, ov: g.ov, RH, soffit, gutter: g.gutter ?? true, frieze: false, cover: cv });
      if (g.frieze?.[s > 0 ? 0 : 1] ?? soffit) for (const [a, c] of seg) { const p = Math.max(a, g.x0 + 0.1), r = Math.min(c, g.x1 - (g.close ? 0.001 : 0.1)), L = r - p; if (L > 0.2) { const m = Math.max(1, Math.round(L / 2)); const ys = T + CH - g.ov * tan - 0.024; for (let i = 0; i < m; i++) combo(b, { mat: Mat.Wood }, [bx(p + L * i / m, p + L * (i + 1) / m, ys - 0.13, ys, Math.min(s * (g.hw + 0.001), s * (g.hw + 0.02)), Math.max(s * (g.hw + 0.001), s * (g.hw + 0.02)), trimF), ...(g.close ? [bx(p + L * i / m, p + L * (i + 1) / m, ys - 0.13, T - 0.001, Math.min(s * (g.hw - g.close[0]), s * (g.hw + 0.001)), Math.max(s * (g.hw - g.close[0]), s * (g.hw + 0.001)), trimF)] : [])]); } }
      if (!soffit) { // blocking between the rafters closes the attic
        const pts = [g.x0 + ins, ...xs.flatMap(x => [x - 0.024, x + 0.024]), g.x1 - ins]; for (let i = 0; i < pts.length; i += 2) if (pts[i + 1] - pts[i] > 0.1 && !(s > 0 && (g.cuts ?? []).some(([a, c]) => pts[i] > a && pts[i + 1] < c))) combo(b, { mat: Mat.Wood }, [bx(pts[i], pts[i + 1], T + CH - 0.02, yAt(g.hw) - 0.008, Math.min(s * (g.hw - 0.03), s * g.hw), Math.max(s * (g.hw - 0.03), s * g.hw), f(Tex.WoodFine, g.tailTint ?? C.trim))]); }
    }
    // frame: chords, king posts, webs, ridge board
    const O = { mat: Mat.Timber, interior: true, face: Tex.WoodRaw as FaceSpec }; const rb = 0.18, yr = y0 - 0.02 * tan - 0.004;
    if (g.chords ?? true) for (const x of xs) { b.addBeam({ ...O, a: [x, T + CH / 2, -g.hw + ins], b: [x, T + CH / 2, g.hw - ins], w: 0.045, h: CH, parts: g.hw > 2.5 ? 3 : g.hw > 1.4 ? 2 : 1 });
      if (yr - rb - T - CH > 0.08) b.addBeam({ ...O, a: [x, T + CH, 0], b: [x, yr - rb, 0], w: 0.045, h: 0.09 });
      if (g.hw > 2) for (const z of [-g.hw / 2, g.hw / 2]) { const y1 = yAt(z) - RH / co - 0.045 * tan - 0.004; if (y1 - T - CH > 0.12) b.addBeam({ ...O, a: [x, T + CH, z], b: [x, y1, z], w: 0.045, h: 0.07 }); } }
    b.addBeam({ ...O, a: [back ? g.x0 - back + 0.35 : e0 === 'gable' ? g.x0 + h.SK + 0.004 : g.x0 + 0.005, yr - rb / 2, 0], b: [e1 === 'gable' ? g.x1 - h.SK - 0.004 : g.x1 - 0.005, yr - rb / 2, 0], w: 0.038, h: rb, parts: Math.max(1, Math.round((g.x1 - g.x0) / 2.2)) });
    // ridge cap
    this.cap([back ? g.x0 - back - 0.02 : X0 - 0.01, y0 + cv.t / co, 0], [X1 + 0.01, y0 + cv.t / co, 0], tan, cv);
    // gable ends
    for (const [k, x, s, ek] of [[0, g.x0, -1, e0], [1, g.x1, 1, e1]] as const) {
      if (ek !== 'gable') continue; const sk = g.gableSkin ?? h.skin, t = h.SK; const h0 = RH / co - 0.012, H = h0 + g.hw * tan;
      if (g.skins?.[k] ?? true) { const u: V3 = [0, 0, -s]; b.addPanel({ ...h.skinSpec(sk), t, o: [x - s * t, T + CH, s * g.hw], u, v: [0, 1, 0], w: 2 * g.hw, h: H, outline: [[0, 0], [2 * g.hw, 0], [2 * g.hw, h0], [g.hw, H], [0, h0]], uvo: [-g.hw, T + CH - Y0] });
        const xi = x - s * (ins + 0.025); for (const z of g.hw > 2.6 ? [-0.75, -0.25, 0.25, 0.75].map(q => q * g.hw) : g.hw > 1.5 ? [-g.hw * 0.4, g.hw * 0.4] : []) { const y1 = yAt(z) - RH / co - 0.03 * tan - 0.004; if (y1 - T - CH > 0.15) b.addBeam({ ...O, a: [xi, T + CH, z], b: [xi, y1, z], w: 0.045, h: 0.05, up: [1, 0, 0] }); }
        if ((g.vent ?? true) && g.hw > 1.8) { const vy = T + CH + Math.min(g.hw * tan * 0.52, 1.25), vw = 0.24, vh = 0.32; const p = [bx(Math.min(x, x + s * 0.02), Math.max(x, x + s * 0.02), vy - vh, vy + vh, -vw, vw, f(Tex.WoodFine, C.trim, 0.6))]; const z = (a: number, c: number) => [Math.min(x + s * a, x + s * c), Math.max(x + s * a, x + s * c)] as const; for (const q of [-1, 1]) { p.push(bx(...z(0.001, 0.036), vy - vh - 0.05, vy + vh + 0.05, q > 0 ? vw : -vw - 0.055, q > 0 ? vw + 0.055 : -vw, trimF)); p.push(bx(...z(0.001, 0.036), q > 0 ? vy + vh : vy - vh - 0.05, q > 0 ? vy + vh + 0.05 : vy - vh, -vw, vw, trimF)); } for (let i = 0; i < 7; i++) { const y = vy - vh + (i + 0.5) * vh * 2 / 7; p.push({ c: [x + s * 0.022, y, 0], s: [0.05, 0.012, vw * 2], f: trimF, rot: rz(-s * 0.7) }); } combo(b, { mat: Mat.Wood }, p); }
      }
      if (g.band) for (const z of [-1, 1]) combo(b, { mat: Mat.Wood }, [bx(Math.min(x + s * 0.001, x + s * 0.024), Math.max(x + s * 0.001, x + s * 0.024), T - 0.02, T + CH + 0.03, z > 0 ? 0 : -g.hw, z > 0 ? g.hw : 0, trimF), ...(g.close ? [bx(Math.min(x - s * g.close[1], x + s * 0.001), Math.max(x - s * g.close[1], x + s * 0.001), T - 0.019, T - 0.001, z > 0 ? 0 : -g.hw + g.close[0], z > 0 ? g.hw - g.close[0] : 0, trimF)] : [])]);
      // barge boards with a plumb cut at the ridge, rake soffit, closed eave return
      const xe = x + s * g.rk, bh = g.barge ?? 0.17; for (const z of [1, -1]) { const cut = z > 0 && (g.cuts ?? []).some(([a, c]) => s > 0 ? c > g.x1 - 0.2 && a < g.x1 : a < g.x0 + 0.2 && c > g.x0), ov = cut ? 0.02 : g.ov; if (cut) { this.barge(xe, s, g.hw + 0.02, yAt, bh, cv.t / co, z, g.holes); } else this.barge(xe, s, g.hw + g.ov + 0.022, yAt, bh, cv.t / co, z, g.holes);
        if (soffit || g.rk > 0.12) for (const [za, zb] of split(z, 0, g.hw + (cut ? g.ov - 0.06 : g.ov), xe - s * 0.05, g.holes)) { prism(b, { mat: Mat.Wood, axis: 'x', a: x + s * 0.002, b: xe - s * 0.001, poly: [[za, yAt(za) - 0.024], [zb, yAt(zb) - 0.024], [zb, yAt(zb) - 0.004], [za, yAt(za) - 0.004]], face: trimF }); }
        if (soffit && g.rk > 0.05) { const zw = z * g.hw, zo = z * (g.hw + ov), ys = T + CH - g.ov * tan - 0.024; const r = yAt(zo) - bh; prism(b, { mat: Mat.Wood, axis: 'x', a: x + s * 0.0, b: xe, poly: [[zw, ys], [zo, ys], [zo, Math.max(ys + 0.01, r + 0.03)], [zw, yAt(zw) - 0.028]], face: trimF }); } }
    }
  }
  private barge(xe: number, s: number, zo: number, yAt: (z: number) => number, bh: number, t: number, z: number, holes?: Hole[]) {
    const b = this.h.b; const up = t + 0.006; for (const [za, zb] of split(z, 0, zo, xe, holes)) { prism(b, { mat: Mat.Wood, axis: 'x', a: xe + s * 0.001, b: xe + s * 0.024, poly: [[za, yAt(za) - bh], [zb, yAt(zb) - bh], [zb, yAt(zb) + up], [za, yAt(za) + up]], face: trimF }); }
  }
  /** Ridge or hip cap from p to q. */
  cap(p: V3, q: V3, tan: number, cv: RoofCover) {
    const b = this.h.b, L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), n = Math.max(1, Math.round(L / 0.95)); const at = (t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]; const dh = Math.hypot(q[0] - p[0], q[2] - p[2]) || 1, dx = (q[0] - p[0]) / dh, dz = (q[2] - p[2]) / dh, sl = (q[1] - p[1]) / dh;
    const tile = cv.kind === 'tile'; const F = f(tile ? Tex.RoofTile : Tex.Shingle, cv.tint, tile ? 1 : 0.9);
    for (let i = 0; i < n; i++) { const A = at(i / n), B = at((i + 1) / n); const v: V3[] = []; const tn = sl ? tan * 0.72 : tan, w = tile ? 0.13 : Math.min(0.14, (cv.t * Math.hypot(1, tan) + 0.02) / tn); /* its flat underside must stay above the rake soffits */
      const prof: V2[] = tile ? Array.from({ length: 6 }, (_, k) => { const a = k / 5 * Math.PI; return [Math.cos(a) * w, Math.sin(a) * w * 0.8 - w * tn * 0.7] as V2; }) : [[w, -w * tn + 0.02], [0, 0.028], [-w, -w * tn + 0.02], [-w, -w * tn + 0.002], [w, -w * tn + 0.002]];
      const k0 = tile ? 1.0 : 1; for (const [P, k] of [[A, k0], [B, tile ? 0.86 : 1]] as const) for (const r of prof) v.push([P[0] - dz * r[0] * k, P[1] + r[1] * k, P[2] + dx * r[0] * k]);
      const m = prof.length; const I = Array.from({ length: m }, (_, k) => k); const faces = [{ i: I, f: F }, { i: I.map(k => k + m), f: F }]; for (let k = 0; k < m; k++) { const j = (k + 1) % m; faces.push({ i: [k, j, m + j, m + k], f: F }); } convexC(b, v, faces, tile ? Mat.Tile : Mat.Shingle); }
  }
  /** Hip roof over the rectangle x0..x1, z = -hw..hw (ridge along x). */
  hip(g: { x0: number; x1: number; hw: number; T: number; tan: number; ov: number; cover?: RoofCover; RH?: number; step?: number; cuts?: V2[]; holes?: Hole[]; gutter?: boolean; soffit?: boolean; cz?: number }) {
    const h = this.h, b = h.b, cv = g.cover ?? SHINGLE, RH = g.RH ?? 0.1, tan = g.tan, co = 1 / Math.hypot(1, tan), T = g.T, ins = h.SK, E = g.ov + 0.05; const yw = T + CH + RH / co, zE = g.hw + E, X0 = g.x0 - E, X1 = g.x1 + E, r0 = g.x0 + g.hw, r1 = g.x1 - g.hw, yE = yw - E * tan, yR = yw + g.hw * tan;
    const st = g.step ?? 1.0; const xs: number[] = [], n = Math.round((g.x1 - g.x0 - 2 * ins - 0.05) / st); for (let i = 0; i <= n; i++) xs.push(g.x0 + ins + 0.025 + (g.x1 - g.x0 - 2 * ins - 0.05) * i / n); const zs: number[] = [], m = Math.round((2 * g.hw - 0.6) / st); for (let i = 0; i <= m; i++) zs.push(-g.hw + 0.3 + (2 * g.hw - 0.6) * i / m);
    const O = { mat: Mat.Timber, interior: true, face: Tex.WoodRaw as FaceSpec }; const s0 = g.soffit ?? true;
    for (const s of [1, -1]) {
      const base: V2[] = [[X0, s * zE], [X1, s * zE], [r1, 0], [r0, 0]]; const mk = (poly: V2[]): Plane => ({ poly, e: [0, s * zE], d: [0, -s], y: yE }); const pieces: V2[][] = []; let x = -1e3; for (const [a, c] of s > 0 ? g.cuts ?? [] : []) { pieces.push(clipHalf(clipHalf(base, -1, 0, -x), 1, 0, a), clipHalf(clipHalf(clipHalf(base, -1, 0, -a), 1, 0, c), 0, 1, g.hw)); x = c; } pieces.push(clipHalf(base, -1, 0, -x));
      for (const p of pieces) if (p.length) { this.plane(mk(p), tan, cv, g.holes); this.rafters(mk(p), tan, RH, xs.filter(q => p.some(v => v[0] < q) && p.some(v => v[0] > q)), 0.075, false, g.holes); }
      const seg: V2[] = []; let q = X0 + 0.05; for (const [a, c] of s > 0 ? g.cuts ?? [] : []) { seg.push([q, a]); q = c; } seg.push([q, X1 - 0.05]); for (const [a, c] of seg) this.eave(a, c, s * g.hw, s, { T, tan, ov: g.ov, RH, soffit: s0, gutter: g.gutter ?? true, frieze: false, cover: cv, gx: [a === seg[0][0] ? 0.021 : 0, c === seg[seg.length - 1][1] ? 0.021 : 0] });
    }
    for (const s of [-1, 1]) { const xe = s > 0 ? X1 : X0, xr = s > 0 ? r1 : r0; const p: Plane = { poly: [[xe, -zE], [xe, zE], [xr, 0]], e: [xe, 0], d: [-s, 0], y: yE }; this.plane(p, tan, cv, g.holes); this.rafters(p, tan, RH, zs, 0.075, false, g.holes);
      this.eave(-g.hw, g.hw, s > 0 ? g.x1 : g.x0, s, { T, tan, ov: g.ov, RH, soffit: s0, gutter: g.gutter ?? true, frieze: false, cover: cv, axis: 'z', fx: g.ov + 0.022, gx: g.ov + 0.123 });
      const xw = (s > 0 ? g.x1 : g.x0) - s * (ins + 0.05); b.addBeam({ ...O, a: [xw + s * 0.001, T + CH / 2, -g.hw + ins], b: [xw + s * 0.001, T + CH / 2, g.hw - ins], w: 0.09, h: CH, parts: 5 });
      for (const z of [-1, 1]) { const dl = 0.03 + 0.03 * tan, A: V3 = [xe - s * 0.1, yE + 0.1 * tan - RH / 2 / co - dl, z * (zE - 0.1)], B: V3 = [xr + s * 0.09, yR - 0.09 * tan - RH / 2 / co - dl, z * 0.09]; b.addBeam({ ...O, a: A, b: B, w: 0.045, h: RH, parts: 3 }); const up = cv.t / co; this.cap([xe - s * 0.02, yE + up + 0.02 * tan, z * (zE - 0.02)], [xr, yR + up, 0], tan, cv); } }
    const rb = 0.18, yr = yR - 0.02 * tan - 0.004; if (r1 - r0 > 0.3) { b.addBeam({ ...O, a: [r0 - 0.02, yr - rb / 2, 0], b: [r1 + 0.02, yr - rb / 2, 0], w: 0.038, h: rb, parts: Math.max(1, Math.round((r1 - r0) / 2)) }); this.cap([r0, yR + cv.t / co, 0], [r1, yR + cv.t / co, 0], tan, cv); } else b.addBox({ ...O, c: [(r0 + r1) / 2, yr - rb / 2 - 0.02, 0], s: [0.1, rb, 0.1] });
    for (const x of xs.slice(1, -1)) { b.addBeam({ ...O, a: [x, T + CH / 2, -g.hw + ins], b: [x, T + CH / 2, g.hw - ins], w: 0.045, h: CH, parts: 3 }); const dx = Math.max(r0 - x, x - r1, 0); if (dx < 0.02) b.addBeam({ ...O, a: [x, T + CH, 0], b: [x, yr - rb, 0], w: 0.045, h: 0.09 }); if (dx < g.hw * 0.4) for (const z of [-g.hw / 2, g.hw / 2]) b.addBeam({ ...O, a: [x, T + CH, z], b: [x, yw + g.hw / 2 * tan - RH / co - 0.045 * tan - 0.004, z], w: 0.045, h: 0.07 }); }
    for (const x of [r0, r1]) b.addBeam({ ...O, a: [x, T + (xs.some(q => Math.abs(q - x) < 0.05) ? CH : 0.0) + 0.001, 0.05], b: [x, yr - rb - 0.12, 0.05], w: 0.045, h: 0.05 });
  }
}
/** Stretch 0..end on side z = +-1, halved, minus the parts taken by chimneys that cross x. */
function split(z: number, from: number, end: number, x: number, holes: Hole[] = []): V2[] {
  let r: V2[] = [[from, end]]; for (const h of holes) if (x > h.x - 0.02 && x < h.x + h.w + 0.02) { const a = z > 0 ? h.z : -h.z - h.d, c = a + h.d; r = r.flatMap(([p, q]) => ([[p, Math.min(q, a)], [Math.max(p, c), q]] as V2[])).filter(([p, q]) => q - p > 0.05); }
  return r.flatMap(([p, q]) => q - p > 1.6 ? [[p, (p + q) / 2], [(p + q) / 2, q]] as V2[] : [[p, q]] as V2[]).map(([p, q]) => [z * p, z * q] as V2);
}
function convexC(b: BlueprintBuilder, v: V3[], faces: { i: number[]; f: FaceSpec }[], mat: Mat) {
  const c: V3 = [0, 0, 0]; for (const p of v) for (let k = 0; k < 3; k++) c[k] += p[k] / v.length;
  b.addSolid(v, faces.map(g => { const [p, q, r] = g.i.map(i => v[i]); const a: V3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], d: V3 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]]; const nx = a[1] * d[2] - a[2] * d[1], ny = a[2] * d[0] - a[0] * d[2], nz = a[0] * d[1] - a[1] * d[0]; return nx * (p[0] - c[0]) + ny * (p[1] - c[1]) + nz * (p[2] - c[2]) < 0 ? { ...g, i: g.i.slice().reverse() } : g; }), { mat });
}

/* ==================================================== outside bits ==================================================== */
/** Brick stack from the ground through or beside the roof. */
export function chimney(b: BlueprintBuilder, x: number, z: number, w: number, d: number, y0: number, y1: number, fc: FaceSpec, o: { pots?: number; mat?: Mat; capTint?: number; core?: FaceSpec } = {}) {
  const n = Math.round((y1 - y0) / 0.36), h = (y1 - y0) / n; const E = o.core ?? Tex.BrickCore; const mat = o.mat ?? Mat.Brick; const alongX = w >= d;
  for (let i = 0; i < n; i++) { const y = y0 + (i + 0.5) * h, cut = (i & 1 ? 0.42 : 0.58); const parts: [number, number][] = [[0, cut], [cut, 1]]; for (const [a, c] of parts) { const L = alongX ? w : d, p = -L / 2 + a * L, q = -L / 2 + c * L; const inner = { [a === 0 ? (alongX ? 'px' : 'pz') : (alongX ? 'nx' : 'nz')]: E }; combo(b, { mat }, [alongX ? bx(x + p, x + q, y - h / 2, y + h / 2, z - d / 2, z + d / 2, fc, { py: E, ny: E, ...inner }) : bx(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z + p, z + q, fc, { py: E, ny: E, ...inner })]); } }
  const T = f(Tex.Concrete, o.capTint ?? C.white, 0.9); combo(b, { mat: Mat.Concrete, strong: 0.4 }, [bx(x - w / 2 - 0.05, x + w / 2 + 0.05, y1, y1 + 0.09, z - d / 2 - 0.05, z + d / 2 + 0.05, T), bx(x - w / 2 + 0.03, x + w / 2 - 0.03, y1 + 0.09, y1 + 0.13, z - d / 2 + 0.03, z + d / 2 - 0.03, T)]);
  const k = o.pots ?? 1; for (let i = 0; i < k; i++) { const t = k > 1 ? (i / (k - 1) - 0.5) * 0.44 : 0; lathe(b, { mat: Mat.Ceramic, c: [x + (alongX ? t : 0), y1 + 0.13, z + (alongX ? 0 : t)], prof: [[0.11, 0], [0.1, 0.25], [0.125, 0.27], [0.125, 0.32], [0.085, 0.32], [0.08, 0.05]], seg: 10, face: f(Tex.RoofTile, C.white, 0.85) }); }
}
/** Wall lantern. n = outward direction as yaw. */
export function lantern(b: BlueprintBuilder, x: number, y: number, z: number, yaw: number, s = 1) {
  b.push([x, y, z], yaw); const D = f(Tex.Metal, C.dark); combo(b, { mat: Mat.Metal, strong: 0.2 }, [bx(-0.045 * s, 0.045 * s, -0.09 * s, 0.09 * s, 0, 0.02, D), bx(-0.012, 0.012, 0.05 * s, 0.075 * s, 0.02, 0.12 * s, D), bx(-0.085 * s, 0.085 * s, 0.085 * s, 0.1 * s, 0.04 * s, 0.21 * s, D), bx(-0.05 * s, 0.05 * s, 0.1 * s, 0.125 * s, 0.075 * s, 0.175 * s, D), bx(-0.07 * s, 0.07 * s, -0.135 * s, -0.12 * s, 0.055 * s, 0.195 * s, D), ...[-1, 1].flatMap(i => [-1, 1].map(j => bx(i * 0.062 * s - 0.006, i * 0.062 * s + 0.006, -0.12 * s, 0.085 * s, 0.125 * s + j * 0.062 * s - 0.006, 0.125 * s + j * 0.062 * s + 0.006, D))), { ...bx(-0.05 * s, 0.05 * s, -0.12 * s, 0.05 * s, 0.075 * s, 0.175 * s, glow()) }]); b.pop();
}
export function acUnit(b: BlueprintBuilder, x: number, z: number, yaw: number) {
  b.push([x, 0, z], yaw); b.addBox({ mat: Mat.Concrete, c: [0, 0.03, 0], s: [1, 0.06, 0.95], face: Tex.Concrete }); b.loose(() => { const F = f(Tex.Metal, C.white, 0.95), D = f(Tex.Metal, C.dark, 0.5); const p = [bx(-0.37, 0.37, 0.06, 0.16, -0.35, 0.35, F), bx(-0.35, 0.35, 0.16, 0.74, -0.33, 0.33, D), bx(-0.38, 0.38, 0.74, 0.84, -0.36, 0.36, F)]; for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const y = 0.2 + i * 0.09; p.push(bx(-0.36, 0.36, y, y + 0.045, s > 0 ? 0.33 : -0.345, s > 0 ? 0.345 : -0.33, F, { skip: 'px nx' }), bx(s > 0 ? 0.35 : -0.365, s > 0 ? 0.365 : -0.35, y, y + 0.045, -0.33, 0.33, F, { skip: 'pz nz' })); } for (const i of [-1, 1]) for (const j of [-1, 1]) p.push(bx(i * 0.35 - 0.025, i * 0.35 + 0.025, 0.16, 0.74, j * 0.33 - 0.025, j * 0.33 + 0.025, F));
    combo(b, { mat: Mat.Metal, strong: 0.3 }, p); combo(b, { mat: Mat.Metal, strong: 0.3 }, [{ c: [0, 0.85, 0], r: 0.3, h: 0.02, seg: 14, f: D }, { c: [0, 0.865, 0], r: 0.07, h: 0.03, seg: 8, f: F }, ...[0, 1, 2, 3].map(i => ({ c: [0, 0.866, 0] as V3, s: [0.58, 0.012, 0.012] as V3, f: F, rot: ryq(i * Math.PI / 4) }))]); }); b.pop();
}
const ryq = (a: number): [number, number, number, number] => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
void rx;
