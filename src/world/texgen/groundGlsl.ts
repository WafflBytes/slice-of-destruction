/** The town plan as distance functions. One GLSL version for the ground shader and the grass, one TypeScript twin for surfaceAt(). */
import { BLOCK_D, BLOCK_W, BOUNDS, COLS, CORRIDOR, DRIVE_W, DRIVE_X, GAS, HOUSE_SETBACK, LOTS, LOT_D, LOT_W, PARK, PIZZERIA, ROAD_W, ROWS, TOWN_D, TOWN_W, VERGE, WALK, colX, rowZ } from '../layout.ts';

const f = (x: number) => { const s = String(Math.round(x * 1e5) / 1e5); return /[.e]/.test(s) ? s : s + '.0'; };
export const HR = ROAD_W / 2, FILLET = 3, OUT_R = 7;
export const X1 = TOWN_W / 2 - CORRIDOR, Z1 = TOWN_D / 2 - CORRIDOR, DX = BLOCK_W + CORRIDOR * 2, DZ = BLOCK_D + CORRIDOR * 2;
/** Streets to lots: everything from the kerb to the lot line. */
export const APRON = VERGE + WALK;
/** Pizzeria lot, relative to PIZZERIA: paved forecourt, planted corner, planted street strip, entrances. */
export const PZ = { entr: [-10.5, 17.5], entrW: 3.6, stripZ: 13.1, isl: [-21.8, 10.6, 4.2, 4.6], bay0: -11.4, bayN: 6, bayW: 2.7, bayX: 20.6 };
/** Painted delivery bay, relative to PIZZERIA (the car starts here). */
export const DELIVERY = { x: 3, z: 9 };
export const GS = { entr: [-7.6, 7.6], entrW: 3.9, stripZ: 13.1 };

export const LAYOUT_GLSL = /* glsl */`
uniform highp sampler2D uLots; /* row 0: use, seed, door x, door z   row 1: gate x, footprint cx, w, d (lot-local) */
uniform highp sampler2D uMacro;
#define S(a,b,x) smoothstep(a,b,x)
#define sat(x) clamp(x,0.0,1.0)
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d,0.0)) + min(max(d.x,d.y),0.0); }
float sdRBox(vec2 p, vec2 b, float r){ return sdBox(p, b - r) - r; }
float h11(float p){ p = fract(p*.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz)*q.zy); }
struct Lay { float road; vec2 ab; vec2 rc; vec2 k; int id; vec2 l; vec4 t0; vec4 t1; float asph, conc, pave, grav, mulch, joint; float use; };
Lay plan(vec2 p){
  Lay L; L.k = clamp(round((p + vec2(${f(X1)},${f(Z1)}))/vec2(${f(DX)},${f(DZ)})), vec2(0.0), vec2(${f(COLS)},${f(ROWS)}));
  L.rc = p - (L.k*vec2(${f(DX)},${f(DZ)}) - vec2(${f(X1)},${f(Z1)})); L.ab = abs(L.rc.yx) - ${f(HR)}; /* x: to the x-street, y: to the z-street */
  vec2 u = max(${f(FILLET)} - L.ab, 0.0); float din = max(${f(FILLET)}, min(L.ab.x, L.ab.y)) - length(u);
  float d = max(din, sdRBox(p, vec2(${f(X1 + HR)},${f(Z1 + HR)}), ${f(OUT_R)})); L.road = d;
  float ba = abs(L.ab.x - ${f(VERGE + WALK / 2)}) - ${f(WALK / 2)}, bb = abs(L.ab.y - ${f(VERGE + WALK / 2)}) - ${f(WALK / 2)};
  float walk = min(min(ba, bb), max(L.ab.x, L.ab.y) - ${f(VERGE)}); if (d > din + .01) walk = abs(d - ${f(VERGE + WALK / 2)}) - ${f(WALK / 2)};
  L.conc = max(max(walk, .15 - d), d - ${f(APRON)}); L.conc = min(L.conc, max(-d - .36, d - .15)); L.asph = d; L.pave = L.grav = L.mulch = 1e3; L.id = -1; L.use = -1.0; L.l = vec2(1e3); L.t0 = L.t1 = vec4(0);
  float al = ba < bb ? p.x : p.y; L.joint = d < .16 ? abs(fract(al/3.0 + .5) - .5)*3.0 : abs(fract(al/${f(WALK)} + .5) - .5)*${f(WALK)};
  vec2 cr = clamp(round((p - vec2(${f(colX(0))},${f(rowZ(0))}))/vec2(${f(DX)},${f(DZ)})), vec2(0.0), vec2(${f(COLS - 1)},${f(ROWS - 1)})); vec2 q = p - vec2(${f(colX(0))},${f(rowZ(0))}) - cr*vec2(${f(DX)},${f(DZ)});
  if (abs(q.x) <= ${f(BLOCK_W / 2)} && abs(q.y) <= ${f(BLOCK_D / 2 + APRON)}) {
  float i = clamp(floor((q.x + ${f(BLOCK_W / 2)})/${f(LOT_W)}), 0.0, ${f(LOTS - 1)}), sd = q.y >= 0.0 ? 1.0 : -1.0;
  L.l = vec2(q.x - (i - 1.0)*${f(LOT_W)}, q.y - sd*${f(LOT_D / 2)})*sd; L.id = int(((cr.y*${f(COLS)} + cr.x)*2.0 + (sd > 0.0 ? 0.0 : 1.0))*${f(LOTS)} + i + .5);
  L.t0 = texelFetch(uLots, ivec2(L.id, 0), 0); L.t1 = texelFetch(uLots, ivec2(L.id, 1), 0); L.use = L.t0.x; vec2 l = L.l; float sx = L.t0.y; bool lot = l.y < ${f(LOT_D / 2)};
  if (L.use < .5) {
    float w = ${f(DRIVE_W / 2)} + .75*S(${f(LOT_D / 2 + WALK)}, ${f(LOT_D / 2 + APRON)}, l.y); float dv = max(abs(l.x - ${f(DRIVE_X)}) - w, -4.0 - l.y);
    if (!lot) { float a = max(dv, .15 - d); if (a < L.conc) { L.conc = a; L.joint = abs(l.x - ${f(DRIVE_X)}); } }
    else if (sx < .5) { if (dv < .3) { L.joint = min(abs(fract(l.y/3.0) - .5)*3.0, abs(l.x - ${f(DRIVE_X)})); } L.conc = min(L.conc, dv); } else if (sx < .78) L.asph = min(L.asph, dv); else L.pave = min(L.pave, dv);
    if (lot) {
      float t = S(L.t0.w + .6, ${f(LOT_D / 2 - 1)}, l.y), wx = mix(L.t0.z, L.t1.x, t), sl = (L.t1.x - L.t0.z)/max(1.0, ${f(LOT_D / 2 - 1.6)} - L.t0.w)*6.0*t*(1.0 - t);
      float pw = max((abs(l.x - wx) - .62)/sqrt(1.0 + sl*sl), L.t0.w - l.y); float k2 = fract(sx*17.31); if (k2 < .3) pw = min(pw, max(abs(l.y - max(L.t0.w, ${f(HOUSE_SETBACK)} + L.t1.w*.5) - 2.1) - .55, max(wx - l.x, l.x - ${f(DRIVE_X - DRIVE_W / 2 + 0.01)}))); 
      if (k2 > .55) L.pave = min(L.pave, pw); else { if (pw < .3 && pw < dv) L.joint = abs(fract(l.y/1.25) - .5)*1.25; L.conc = min(L.conc, pw); }
      vec2 fc = l - vec2(L.t1.y, ${f(HOUSE_SETBACK)}); float fp = sdBox(fc, L.t1.zw*.5); float wob = .30*sin(l.x*1.7 + sx*40.0) + .22*sin(l.x*.63 + 2.0); L.mulch = max(max(fp - 1.75 - wob, -fc.y), abs(fc.x) - L.t1.z*.5 - .3); L.mulch = max(L.mulch, .35 - pw);
    }
  } else if (L.use < 1.5) {
    vec2 z = p - vec2(${f(PIZZERIA.x)},${f(PIZZERIA.z)}); float en = min(abs(z.x - ${f(PZ.entr[0])}), abs(z.x - ${f(PZ.entr[1])})) - ${f(PZ.entrW)};
    if (z.y > ${f(LOT_D / 2)}) { L.conc = min(L.conc, max(en - .6*S(${f(LOT_D / 2 + WALK)}, ${f(LOT_D / 2 + APRON)}, z.y), .15 - d)); }
    else { float lotp = sdRBox(z - vec2(0., -.2), vec2(${f(LOT_W - 0.5)}, 13.9), 1.0); float strip = max(${f(PZ.stripZ)} - z.y, -en); float isl = sdRBox(z - vec2(${f(PZ.isl[0])},${f(PZ.isl[1])}), vec2(${f(PZ.isl[2])},${f(PZ.isl[3])}), 1.4);
      L.asph = min(L.asph, max(max(lotp, -strip), -isl)); L.asph = min(L.asph, max(en, 13.0 - z.y)); L.conc = min(L.conc, max(-L.asph, L.asph - .15)); float pad = sdBox(z - vec2(0., -5.), vec2(9.7, 6.6)); if (pad < .3) L.joint = min(abs(fract(z.x/1.5) - .5), abs(fract((z.y - .1)/1.5) - .5))*1.5; L.conc = min(L.conc, pad); }
  } else if (L.use < 2.5) {
    vec2 z = p - vec2(${f(GAS.x)},${f(GAS.z)}); float en = min(abs(z.x - ${f(GS.entr[0])}), abs(z.x - ${f(GS.entr[1])})) - ${f(GS.entrW)};
    if (z.y > ${f(LOT_D / 2)}) L.conc = min(L.conc, max(en - .4*S(${f(LOT_D / 2 + WALK)}, ${f(LOT_D / 2 + APRON)}, z.y), .15 - d));
    else { float a = sdRBox(z - vec2(0., 1.0), vec2(12.2, 12.6), 1.0); a = max(a, -max(${f(GS.stripZ)} - z.y, -en)); a = min(a, max(en, 13.0 - z.y)); if (a < .3) L.joint = min(abs(fract(z.x/4.0) - .5), abs(fract(z.y/4.0) - .5))*4.0; L.conc = min(L.conc, a); }
  } else {
    vec2 z = p - vec2(${f(PARK.x)},${f(PARK.z)}); if (abs(z.y) < ${f(LOT_D / 2)}) {
      L.pave = min(L.pave, abs(length(z) - 5.6) - 3.0); L.pave = min(L.pave, length(z) - 5.0); float cr2 = length(z) - 8.4; L.grav = min(max(abs(z.y - .55*sin(z.x*.21)*S(8.,14.,abs(z.x))) - 1.0, -cr2), max(max(abs(z.x + .5*sin(z.y*.5)) - 1.05, -cr2), z.y));
      L.mulch = min(L.mulch, sdRBox(z - vec2(23.4, .4), vec2(8.4, 9.4), 4.0) + .25*sin(z.x*1.3)*sin(z.y*1.1)); L.grav = max(L.grav, -L.mulch); }
  }
  }
  return L;
}
/** Everything that is not lawn: signed distance, negative inside. */
float hard(Lay L){ return min(min(min(L.asph, L.conc), min(L.pave, L.grav)), L.mulch); }
/** Height of the kerb and the bank of turf behind it. d = distance outside the road edge. */
float kerbY(float d, float full){ float y = d < 0.0 ? .0 : d < .025 ? .088*d/.025 : d < .13 ? .088 + .006*(d-.025)/.105 : .094*(1.0 - S(.17, .75, d)); return y*full; }
/** 1 = full kerb, near 0 at driveways, entrances and crosswalk ramps. */
float kerbFull(Lay L){ float r = 1.0; vec2 o = L.ab; if (L.ab.x < 1.55 && L.ab.y < 3.7) r = min(r, 1.0 - S(3.7, 3.25, L.ab.y)*S(1.0,1.35,L.ab.y)); if (L.ab.y < 1.55 && L.ab.x < 3.7) r = min(r, 1.0 - S(3.7, 3.25, L.ab.x)*S(1.0,1.35,L.ab.x));
  if (L.id >= 0 && L.l.y > ${f(LOT_D / 2)}) { float e = 1e3; if (L.use < .5) e = abs(L.l.x - ${f(DRIVE_X)}) - ${f(DRIVE_W / 2 + 0.75)}; else if (L.use < 1.5) { float x = L.l.x + (L.id % 3 == 0 ? -${f(LOT_W / 2)} : ${f(LOT_W / 2)}); e = min(abs(x - ${f(PZ.entr[0])}), abs(x - ${f(PZ.entr[1])})) - ${f(PZ.entrW + 0.6)}; } else if (L.use < 2.5) e = min(abs(L.l.x - ${f(GS.entr[0])}), abs(L.l.x - ${f(GS.entr[1])})) - ${f(GS.entrW + 0.4)}; r = min(r, S(-.05,.45,e)); }
  return max(r, .12); }
/** Lawn colour (linear albedo multiplier for the grass layer), shared by the ground and the blades. w: wildness 0 lawn .. 1 meadow */
vec3 lawn(vec2 p, Lay L, out float w, out float dry){
  vec4 m = textureLod(uMacro, p/61.0, 0.0), n = textureLod(uMacro, p/13.0 + .37, 0.0); float out_ = max(abs(p.x) - ${f(TOWN_W / 2 - 0.3)}, abs(p.y) - ${f(TOWN_D / 2 - 0.3)}); w = S(-.4, 2.5, out_ + 2.0*(n.x - .5));
  float s = L.id < 0 ? .4 : L.l.y > ${f(LOT_D / 2)} ? .45 : L.t0.y; float hue = fract(s*7.13); vec3 c = mix(vec3(.30,.46,.13), vec3(.46,.50,.17), hue*.8 + .3*(m.x - .5)); c = mix(c, vec3(.24,.42,.12), S(.55,.75,n.y)*.55); dry = S(.60 + .12*fract(s*3.7), .80, m.y*.6 + n.x*.4 + .1*w); c = mix(c, vec3(.74,.60,.27), dry*.75);
  if (L.id >= 0 && L.use < .5 && L.l.y < ${f(LOT_D / 2)} && fract(s*5.3) > .25) { float a = fract(s*11.7); float st = a < .4 ? L.l.y : a < .75 ? L.l.x : (L.l.x + L.l.y)*.7071; float v = sin(st*3.14159/.62); c *= 1.0 + .13*sat(v*2.5 + .5) - .065; } else if (L.use > 2.5) { float v = sin((p.x + p.y)*1.55)*sin((p.x - p.y)*1.55); c *= 1.0 + .07*clamp(v*3.0, -1.0, 1.0); }
  c = mix(c, mix(vec3(.42,.46,.17), vec3(.72,.60,.28), S(.35,.68,m.x*.6 + n.y*.4)), w); return c*(.86 + .30*n.z)*.27;
}
`;

/* ------------------------------------------------ TypeScript twin ------------------------------------------------ */
export type LotData = Float32Array; // 54 x 2 RGBA
const box = (x: number, z: number, w: number, d: number) => { const a = Math.abs(x) - w, b = Math.abs(z) - d; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0); };
const rbox = (x: number, z: number, w: number, d: number, r: number) => box(x, z, w - r, d - r) - r;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), fr = (x: number) => x - Math.floor(x);
/** Signed distance to the carriageway edge, negative on the road. */
export function roadDist(x: number, z: number): number {
  const kx = cl(Math.round((x + X1) / DX), 0, COLS), kz = cl(Math.round((z + Z1) / DZ), 0, ROWS), a = Math.abs(z - (kz * DZ - Z1)) - HR, b = Math.abs(x - (kx * DX - X1)) - HR;
  return Math.max(Math.max(FILLET, Math.min(a, b)) - Math.hypot(Math.max(FILLET - a, 0), Math.max(FILLET - b, 0)), rbox(x, z, X1 + HR, Z1 + HR, OUT_R));
}
export function surface(x: number, z: number, lots: LotData): 'asphalt' | 'concrete' | 'grass' {
  const kx = cl(Math.round((x + X1) / DX), 0, COLS), kz = cl(Math.round((z + Z1) / DZ), 0, ROWS), a = Math.abs(z - (kz * DZ - Z1)) - HR, b = Math.abs(x - (kx * DX - X1)) - HR;
  const din = Math.max(FILLET, Math.min(a, b)) - Math.hypot(Math.max(FILLET - a, 0), Math.max(FILLET - b, 0)), d = Math.max(din, rbox(x, z, X1 + HR, Z1 + HR, OUT_R));
  if (d < -0.36) return 'asphalt'; if (d < 0.15) return 'concrete';
  const mid = VERGE + WALK / 2; let walk = Math.min(Math.abs(a - mid) - WALK / 2, Math.abs(b - mid) - WALK / 2, Math.max(a, b) - VERGE); if (d > din + 0.01) walk = Math.abs(d - mid) - WALK / 2; if (walk < 0 && d < APRON) return 'concrete';
  const cx = cl(Math.round((x - colX(0)) / DX), 0, COLS - 1), cz = cl(Math.round((z - rowZ(0)) / DZ), 0, ROWS - 1), qx = x - colX(0) - cx * DX, qz = z - rowZ(0) - cz * DZ; if (Math.abs(qx) > BLOCK_W / 2 || Math.abs(qz) > BLOCK_D / 2 + APRON) return 'grass';
  const i = cl(Math.floor((qx + BLOCK_W / 2) / LOT_W), 0, LOTS - 1), sd = qz >= 0 ? 1 : -1, lx = (qx - (i - 1) * LOT_W) * sd, lz = (qz - sd * LOT_D / 2) * sd, id = ((cz * COLS + cx) * 2 + (sd > 0 ? 0 : 1)) * LOTS + i, o = id * 4, o1 = (COLS * ROWS * LOTS * 2 + id) * 4, use = lots[o], sx = lots[o + 1], F = LOT_D / 2;
  if (use < 0.5) {
    if (Math.abs(lx - DRIVE_X) < DRIVE_W / 2 + 0.75 * ss(F + WALK, F + APRON, lz) && lz > -4) return lz > F || sx < 0.5 || sx >= 0.78 ? 'concrete' : 'asphalt'; if (lz > F) return 'grass';
    const dx = lots[o + 2], dz = lots[o + 3], gx = lots[o1], t = ss(dz + 0.6, F - 1, lz); if (lz > dz && Math.abs(lx - (dx + (gx - dx) * t)) < 0.62) return 'concrete'; if (fr(sx * 17.31) < 0.3 && Math.abs(lz - Math.max(dz, HOUSE_SETBACK + lots[o1 + 3] / 2) - 2.1) < 0.55 && lx > dx + (gx - dx) * t && lx < DRIVE_X) return 'concrete'; return 'grass';
  }
  if (use < 1.5) {
    const px = x - PIZZERIA.x, pz = z - PIZZERIA.z, en = Math.min(Math.abs(px - PZ.entr[0]), Math.abs(px - PZ.entr[1])) - PZ.entrW; if (pz > F) return en < 0.6 * ss(F + WALK, F + APRON, pz) ? 'concrete' : 'grass';
    if (box(px, pz + 5, 9.7, 6.6) < 0) return 'concrete'; if (en < 0 && pz > 13) return 'asphalt'; return rbox(px, pz + 0.2, LOT_W - 0.5, 13.9, 1) < 0 && !(pz > PZ.stripZ && en > 0) && rbox(px - PZ.isl[0], pz - PZ.isl[1], PZ.isl[2], PZ.isl[3], 1.4) > 0 ? 'asphalt' : 'grass';
  }
  if (use < 2.5) {
    const px = x - GAS.x, pz = z - GAS.z, en = Math.min(Math.abs(px - GS.entr[0]), Math.abs(px - GS.entr[1])) - GS.entrW; if (pz > F) return en < 0.4 * ss(F + WALK, F + APRON, pz) ? 'concrete' : 'grass'; if (en < 0 && pz > 13) return 'concrete'; return rbox(px, pz - 1, 12.2, 12.6, 1) < 0 && !(pz > GS.stripZ && en > 0) ? 'concrete' : 'grass';
  }
  return Math.hypot(x - PARK.x, z - PARK.z) < 8.6 && Math.abs(z - PARK.z) < F ? 'concrete' : 'grass'; // gravel and wood chips handle like soft ground
}
export const EDGE = BOUNDS;
