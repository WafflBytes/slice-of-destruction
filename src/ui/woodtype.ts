/**
 * "Forno Wood": an original condensed slab wood-type face, drawn here as rounded polygons and assembled into a
 * TrueType font in memory. No download, no system-font lottery for the headlines and the till digits.
 * Units: 1000 per em, y up, cap height 720. Lower case maps to capitals.
 */
type P = [number, number, number?]; // x, y, corner radius
interface Contour { p: P[]; hole?: boolean }
interface Glyph { w: number; c: Contour[] }

const H = 720, S = 158, T = 104, F = 84, O = 34;
const box = (x0: number, y0: number, x1: number, y1: number): Contour => ({ p: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
const poly = (...p: P[]): Contour => ({ p });
const hole = (...p: P[]): Contour => ({ p, hole: true });
/** Slab foot with small brackets. y = 0 for the baseline, y = H for the head. */
const slab = (x0: number, x1: number, y: number, bl = 22, br = 22): Contour => {
  const s = y === 0 ? 1 : -1, a = x0 + O, b = x1 - O;
  return poly([x0, y], [x1, y], [x1, y + s * (F - 18)], [b, y + s * (F + br), 14], [a, y + s * (F + bl), 14], [x0, y + s * (F - 18)]);
};
/** Vertical stem from x with slabs. */
const stem = (x: number, w = S, foot = true, head = true, y0 = 0, y1 = H): Contour[] => {
  const r = [box(x, y0, x + w, y1)];
  if (foot) r.push(slab(x - O, x + w + O, 0)); if (head) r.push(slab(x - O, x + w + O, H)); return r;
};

const G: Record<string, Glyph> = {};
const def = (ch: string, w: number, ...c: (Contour | Contour[])[]) => { G[ch] = { w, c: c.flat() }; };

// ---- capitals ----
def('A', 610, poly([52, 0], [166, 0], [338, H], [196, H]), poly([386, 0], [562, 0], [398, H], [214, H]), box(150, 152, 460, 246), slab(4, 226, 0, 8, 8), slab(352, 606, 0, 8, 8));
def('B', 540, box(4, 0, 80, F), box(4, H - F, 80, H), poly([O + 4, 0], [520, 0, 150], [520, 404, 120], [O + 4, 404]), poly([O + 4, 344], [498, 344, 120], [498, H, 150], [O + 4, H]),
  hole([196, T], [350, T, 50], [350, 306, 50], [196, 306]), hole([196, 412], [330, 412, 50], [330, H - T, 50], [196, H - T]));
def('C', 520, poly([14, 0, 200], [500, 0, 200], [500, 270], [340, 270], [340, T, 56], [176, T, 56], [176, H - T, 56], [340, H - T, 56], [340, 460], [500, 460], [500, H], [440, H], [404, H - 34, 20], [330, H, 60], [14, H, 200]));
def('D', 550, box(4, 0, 80, F), box(4, H - F, 80, H), poly([O + 4, 0], [532, 0, 200], [532, H, 200], [O + 4, H]), hole([196, T], [370, T, 70], [370, H - T, 70], [196, H - T]));
def('E', 506, box(4, 0, 80, F), box(4, H - F, 80, H), box(O + 4, 0, 196, H), poly([150, 0], [486, 0], [486, 232], [420, 232], [380, T, 30], [150, T]), poly([150, H - T], [372, H - T, 30], [410, 506], [474, 506], [474, H], [150, H]),
  poly([150, 316], [300, 316, 20], [320, 252], [376, 252], [376, 476], [320, 476], [300, 412, 20], [150, 412]));
def('F', 486, slab(4, 232, 0), box(4, H - F, 80, H), box(O + 4, 0, 196, H), poly([150, H - T], [364, H - T, 30], [402, 496], [470, 496], [470, H], [150, H]),
  poly([150, 306], [296, 306, 20], [316, 242], [372, 242], [372, 466], [316, 466], [296, 402, 20], [150, 402]));
def('G', 552, poly([14, 0, 200], [330, 0, 60], [366, 34, 20], [420, 0], [506, 0], [506, 330], [346, 330], [346, T, 50], [176, T, 56], [176, H - T, 56], [340, H - T, 56], [340, 470], [500, 470], [500, H], [440, H], [404, H - 34, 20], [330, H, 60], [14, H, 200]), box(290, 270, 546, 356));
def('H', 626, stem(38), stem(430), box(150, 310, 460, 412));
def('I', 236, stem(38));
def('J', 470, box(268, 150, 426, H), slab(196, 460, H), poly([10, 0, 170], [426, 0, 180], [426, 300], [268, 300], [268, T, 40], [164, T, 40], [164, 250], [10, 250]));
def('K', 610, stem(38), poly([180, 250], [330, 380], [486, H - 40], [330, H - 40], [180, 420]), poly([240, 400], [400, 0], [576, 0], [366, 480]), slab(290, 560, H, 6, 6), slab(352, 606, 0, 6, 6));
def('L', 486, box(4, 0, 80, F), stem(38, S, false, true), poly([150, 0], [468, 0], [468, 268], [400, 268], [358, T, 30], [150, T]));
def('M', 760, stem(38, 132), stem(566, 156), poly([60, H], [230, H], [420, 190], [350, 60]), poly([540, H], [700, H], [440, 60], [340, 60]), slab(4, 190, H, 6, 6), slab(570, 756, H, 6, 6));
def('N', 640, stem(38, 112), box(486, 0, 602, H), slab(448, 636, H), poly([60, H], [236, H], [602, 0], [430, 0]), slab(4, 190, H, 6, 6));
def('O', 540, poly([14, 0, 210], [526, 0, 210], [526, H, 210], [14, H, 210]), hole([176, T, 74], [364, T, 74], [364, H - T, 74], [176, H - T, 74]));
def('P', 520, slab(4, 232, 0), box(4, H - F, 80, H), box(O + 4, 0, 196, H), poly([O + 4, 268], [504, 268, 160], [504, H, 170], [O + 4, H]), hole([196, 366], [340, 366, 60], [340, H - T, 60], [196, H - T]));
def('Q', 550, poly([14, 0, 210], [526, 0, 210], [526, H, 210], [14, H, 210]), hole([176, T, 74], [364, T, 74], [364, H - T, 74], [176, H - T, 74]), poly([250, 190], [370, 190], [546, -110], [386, -110]));
def('R', 586, slab(4, 232, 0), box(4, H - F, 80, H), box(O + 4, 0, 196, H), poly([O + 4, 288], [508, 288, 150], [508, H, 170], [O + 4, H]), hole([196, 382], [346, 382, 56], [346, H - T, 56], [196, H - T]),
  poly([236, 320], [400, 320], [566, 0], [392, 0]), slab(356, 584, 0, 6, 6));
def('S', 506, poly([14, 0], [74, 0], [106, 34, 20], [180, 0, 60], [490, 0, 185], [490, 396, 165], [172, 462, 50], [172, H - T, 46], [322, H - T, 46], [322, 496], [474, 496], [474, H], [414, H], [382, H - 34, 20], [310, H, 60], [14, H, 185], [14, 330, 165], [332, 264, 50], [332, T, 46], [174, T, 46], [174, 232], [14, 232]));
def('T', 520, slab(146, 374, 0), box(181, 0, 339, H), poly([10, H], [510, H], [510, 470], [444, 470], [406, H - T, 30], [114, H - T, 30], [76, 470], [10, 470]));
def('U', 584, slab(2, 228, H), slab(376, 582, H), poly([36, 0, 200], [548, 0, 200], [548, H], [410, H], [410, T, 66], [194, T, 66], [194, H], [36, H]));
def('V', 604, poly([40, H], [220, H], [350, 0], [236, 0]), poly([420, H], [552, H], [366, 0], [240, 0]), slab(2, 262, H, 6, 6), slab(380, 602, H, 6, 6));
def('W', 830, poly([40, H], [210, H], [318, 0], [196, 0]), poly([356, H], [470, H], [316, 0], [206, 0]), poly([356, H], [500, H], [622, 0], [500, 0]), poly([660, H], [788, H], [630, 0], [516, 0]), slab(2, 250, H, 6, 6), slab(620, 828, H, 6, 6), box(320, H - F, 540, H));
def('X', 606, poly([40, H], [226, H], [570, 0], [384, 0]), poly([410, H], [548, H], [200, 0], [54, 0]), slab(6, 264, H, 6, 6), slab(366, 592, H, 6, 6), slab(4, 246, 0, 6, 6), slab(346, 604, 0, 6, 6));
def('Y', 596, slab(184, 412, 0), box(219, 0, 377, 340), poly([36, H], [214, H], [377, 300], [219, 260]), poly([420, H], [550, H], [377, 260], [260, 280]), slab(2, 256, H, 6, 6), slab(380, 594, H, 6, 6));
def('Z', 500, poly([14, 0], [484, 0], [484, 250], [418, 250], [380, T, 30], [216, T], [484, H - T], [484, H], [26, H], [26, 480], [92, 480], [130, H - T, 30], [284, H - T], [14, T]));

// ---- figures: tabular, 540 wide ----
const D = 540;
def('0', D, poly([24, 0, 205], [516, 0, 205], [516, H, 205], [24, H, 205]), hole([184, T, 66], [356, T, 66], [356, H - T, 66], [184, H - T, 66]));
def('1', D, slab(116, 460, 0), box(206, 0, 370, H), poly([206, H], [206, H - 40, 30], [96, H - 150], [96, H - 236], [230, H - 190]));
def('2', D, poly([36, 0], [500, 0], [500, 220], [434, 220], [398, 122, 20], [262, 122], [506, 330, 70], [506, H, 195], [34, H, 195], [34, 470], [190, 470], [190, H - T, 46], [346, H - T, 46], [346, 372, 30], [36, 116]));
def('3', D, poly([28, 0, 180], [512, 0, 185], [512, 390, 100], [440, 390], [498, 352], [498, H, 180], [36, H, 180], [36, 500], [190, 500], [190, H - T, 44], [342, H - T, 44], [342, 420, 34], [216, 420], [216, 322], [352, 322, 40], [352, T, 46], [186, T, 46], [186, 226], [28, 226]));
def('4', D, slab(238, 510, 0), poly([296, 0], [454, 0], [454, H], [300, H], [18, 250], [18, 150], [296, 150]), box(296, 150, 524, 250), hole([164, 250], [296, 250], [296, 482]));
def('5', D, poly([28, 0, 180], [512, 0, 190], [512, 462, 170], [190, 462], [190, H - 124], [420, H - 124], [446, H - 160], [492, H - 160], [492, H], [48, H], [48, 330], [170, 330], [196, 362, 30], [352, 362, 50], [352, T, 50], [184, T, 50], [184, 230], [28, 230]));
def('6', D, poly([26, 0, 195], [514, 0, 195], [514, 452, 165], [186, 452], [186, H - T, 50], [344, H - T, 50], [344, 530], [498, 530], [498, H, 180], [26, H, 200]), hole([186, T, 50], [354, T, 50], [354, 352, 50], [186, 352, 50]));
def('7', D, poly([130, 0], [306, 0], [506, 540], [506, H], [34, H], [34, 480], [100, 480], [138, H - 124, 26], [348, H - 124]));
def('8', D, poly([22, 0, 180], [518, 0, 180], [518, 404, 130], [22, 404, 130]), poly([40, 336, 130], [500, 336, 130], [500, H, 170], [40, H, 170]), hole([184, T, 46], [356, T, 46], [356, 312, 46], [184, 312, 46]), hole([196, 416, 44], [344, 416, 44], [344, H - T, 44], [196, H - T, 44]));
def('9', D, poly([514, H, 195], [26, H, 195], [26, 268, 165], [354, 268], [354, T, 50], [196, T, 50], [196, 190], [42, 190], [42, 0, 180], [514, 0, 200]), hole([186, 368, 50], [354, 368, 50], [354, H - T, 50], [186, H - T, 50]));

// ---- points ----
def(' ', 240);
def('.', 220, poly([34, 0, 40], [186, 0, 40], [186, 152, 40], [34, 152, 40]));
def(',', 220, poly([34, 0], [70, 0], [30, -130], [104, -130], [186, 30], [186, 152, 40], [34, 152, 40]));
def(':', 236, poly([42, 70, 40], [194, 70, 40], [194, 222, 40], [42, 222, 40]), poly([42, 440, 40], [194, 440, 40], [194, 592, 40], [42, 592, 40]));
def('!', 240, poly([40, 0, 44], [200, 0, 44], [200, 150, 44], [40, 150, 44]), poly([76, 206], [164, 206], [210, H, 40], [30, H, 40]));
def('?', 500, poly([150, 0, 44], [310, 0, 44], [310, 150, 44], [150, 150, 44]), poly([170, 206], [296, 206], [296, 300, 20], [480, 390, 90], [480, H, 190], [26, H, 190], [26, 490], [182, 490], [182, H - T, 44], [326, H - T, 44], [326, 420, 30], [170, 330, 60]));
def("'", 200, poly([46, 420], [128, 420], [168, H, 30], [26, H, 30]));
def('-', 340, box(36, 288, 304, 398));
def('–', 460, box(20, 288, 440, 398));
def('+', 480, box(28, 296, 452, 404), box(184, 140, 296, 560));
def('×', 460, poly([20, 178], [98, 100], [230, 232], [362, 100], [440, 178], [308, 310], [440, 442], [362, 520], [230, 388], [98, 520], [20, 442], [152, 310]));
def('/', 380, poly([0, -40], [120, -40], [380, H + 40], [260, H + 40]));
def('·', 240, poly([44, 284, 40], [196, 284, 40], [196, 436, 40], [44, 436, 40]));
def('$', 530, poly([24, 40], [84, 40], [116, 70, 20], [186, 40, 60], [500, 40, 170], [500, 388, 150], [182, 448, 46], [182, H - 136, 44], [332, H - 136, 44], [332, 510], [484, 510], [484, H - 40], [424, H - 40], [392, H - 70, 20], [318, H - 40, 60], [24, H - 40, 170], [24, 330, 150], [342, 270, 46], [342, 136, 44], [184, 136, 44], [184, 226], [24, 226]), box(222, -36, 302, 90), box(222, H - 90, 302, H + 36));
def('%', 760, poly([10, 350, 130], [320, 350, 130], [320, H, 130], [10, H, 130]), hole([120, 430, 34], [210, 430, 34], [210, H - 80, 34], [120, H - 80, 34]), poly([440, 0, 130], [750, 0, 130], [750, 370, 130], [440, 370, 130]), hole([550, 80, 34], [640, 80, 34], [640, 290, 34], [550, 290, 34]), poly([190, 0], [290, 0], [570, H], [470, H]));
def('&', 640, poly([20, 0, 170], [430, 0, 120], [620, 300, 0], [470, 340, 0], [350, 130, 60], [178, T, 50], [178, 310, 40], [330, 420, 60], [430, 520, 60], [430, H, 150], [90, H, 150], [90, 460, 60], [440, 0], [628, 0], [250, 500, 30], [240, H - 96, 24], [300, H - 96, 24], [300, 540, 24], [20, 330, 90]));
def('(', 280, poly([260, -40], [160, -40, 60], [30, 120, 120], [30, H - 120, 120], [160, H + 40, 60], [260, H + 40], [172, H - 110, 90], [172, 110, 90]));
def(')', 280, poly([20, -40], [120, -40, 60], [250, 120, 120], [250, H - 120, 120], [120, H + 40, 60], [20, H + 40], [108, H - 110, 90], [108, 110, 90]));
def('#', 560, poly([90, 0], [200, 0], [290, H], [180, H]), poly([290, 0], [400, 0], [490, H], [380, H]), box(20, 180, 520, 280), box(50, 440, 550, 540));

const SB = 9; // side bearing added to both sides
/** Contour as lines and quadratic corners. Each point: x, y, on-curve. */
function trace(c: Contour): [number, number, boolean][] {
  let pts = c.p; let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if ((area > 0) !== !!c.hole) pts = pts.slice().reverse(); // solids clockwise, holes counter-clockwise
  const out: [number, number, boolean][] = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]; const r = p[2] ?? 0;
    if (!r) { out.push([p[0], p[1], true]); continue; }
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ra = Math.min(r, la * (a[2] ? 0.5 : 0.98)), rb = Math.min(r, lb * (b[2] ? 0.5 : 0.98));
    const A = [p[0] + (a[0] - p[0]) / la * ra, p[1] + (a[1] - p[1]) / la * ra], B = [p[0] + (b[0] - p[0]) / lb * rb, p[1] + (b[1] - p[1]) / lb * rb];
    // two quads per corner, slightly squarer than a circle, as cut by a router
    const k = 0.6, A2 = [A[0] + (p[0] - A[0]) * k, A[1] + (p[1] - A[1]) * k], B2 = [B[0] + (p[0] - B[0]) * k, B[1] + (p[1] - B[1]) * k];
    out.push([A[0], A[1], true], [A2[0], A2[1], false], [(A2[0] + B2[0]) / 2, (A2[1] + B2[1]) / 2, true], [B2[0], B2[1], false], [B[0], B[1], true]);
  }
  return out;
}

/** SVG path of one line of text, y down, baseline at y = 0. scale 1 = 1000 units per em. Returns per-letter paths. */
export function glyphPaths(text: string, tracking = 0): { ch: string; d: string; x: number; w: number }[] {
  let x = 0; const out: { ch: string; d: string; x: number; w: number }[] = [];
  for (const ch of text.toUpperCase()) {
    const g = G[ch] ?? G[' ']; let d = '';
    for (const c of g.c) {
      const t = trace(c), q = (v: readonly [number, number, boolean]) => `${Math.round(v[0] + x + SB)} ${Math.round(-v[1])}`; d += 'M' + q(t[0]);
      for (let i = 1; i <= t.length; i++) { const a = t[i % t.length]; if (a[2]) { if (i < t.length) d += 'L' + q(a); } else { d += 'Q' + q(a) + ' ' + q(t[(i + 1) % t.length]); i++; } }
      d += 'Z';
    }
    out.push({ ch, d, x, w: g.w + SB * 2 }); x += g.w + SB * 2 + tracking;
  }
  return out;
}

class Bytes {
  b: number[] = [];
  u8(v: number) { this.b.push(v & 255); return this; }
  u16(...v: number[]) { for (const x of v) this.b.push((x >> 8) & 255, x & 255); return this; }
  u32(...v: number[]) { for (const x of v) this.b.push((x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255); return this; }
  str(s: string) { for (const c of s) this.b.push(c.charCodeAt(0) & 255); return this; }
  pad() { while (this.b.length & 3) this.b.push(0); return this; }
}

export function buildFont(family: string): ArrayBuffer {
  const chars = Object.keys(G);
  // glyph 0 = .notdef, then our glyphs
  const list: Glyph[] = [{ w: 400, c: [box(40, 0, 340, H), hole([90, 50], [290, 50], [290, H - 50], [90, H - 50])] }, ...chars.map(c => G[c])];
  const glyf = new Bytes(), loca: number[] = [], lsb: number[] = []; let maxPts = 0, maxCon = 0, gx0 = 0, gy0 = 0, gx1 = 0, gy1 = 0;
  for (const g of list) {
    loca.push(glyf.b.length); if (!g.c.length) { lsb.push(0); continue; }
    const cs = g.c.map(trace).map(c => c.map(p => [Math.round(p[0] + SB), Math.round(p[1]), p[2]] as [number, number, boolean]));
    const all = cs.flat(); const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); lsb.push(x0);
    gx0 = Math.min(gx0, x0); gx1 = Math.max(gx1, x1); gy0 = Math.min(gy0, y0); gy1 = Math.max(gy1, y1); maxPts = Math.max(maxPts, all.length); maxCon = Math.max(maxCon, cs.length);
    glyf.u16(cs.length, x0, y0, x1, y1); let e = -1; for (const c of cs) { e += c.length; glyf.u16(e); }
    glyf.u16(0); all.forEach((p, i) => glyf.u8((p[2] ? 1 : 0) | (i === 0 ? 0x40 : 0)));
    let l = 0; for (const p of all) { glyf.u16(p[0] - l); l = p[0]; } l = 0; for (const p of all) { glyf.u16(p[1] - l); l = p[1]; }
    glyf.pad();
  }
  loca.push(glyf.b.length);
  // character map: capitals serve lower case too
  const map = new Map<number, number>(); chars.forEach((c, i) => { map.set(c.charCodeAt(0), i + 1); const l = c.toLowerCase(); if (l !== c) map.set(l.charCodeAt(0), i + 1); });
  map.set(0x2019, chars.indexOf("'") + 1); map.set(0xa0, chars.indexOf(' ') + 1); map.set(0x2014, chars.indexOf('–') + 1); map.set(0x2212, chars.indexOf('–') + 1);
  const codes = [...map.keys()].sort((a, b) => a - b), segs: [number, number][] = [...codes.map(c => [c, map.get(c)!] as [number, number]), [0xffff, 0]];
  const n = segs.length, pw = 2 ** Math.floor(Math.log2(n));
  const cmap = new Bytes().u16(0, 1, 3, 1).u32(12).u16(4, 16 + n * 8, 0, n * 2, pw * 2, Math.log2(pw), (n - pw) * 2);
  for (const s of segs) cmap.u16(s[0]); cmap.u16(0); for (const s of segs) cmap.u16(s[0]); for (const s of segs) cmap.u16((s[0] === 0xffff ? 1 : s[1] - s[0]) & 0xffff); for (let i = 0; i < n; i++) cmap.u16(0);
  const adv = list.map(g => g.w + SB * 2), asc = 800, desc = 170;
  const names: [number, string][] = [[1, family], [2, 'Regular'], [3, family + ' 1'], [4, family], [5, 'Version 1.0'], [6, family.replace(/ /g, '')]];
  const name = new Bytes().u16(0, names.length, 6 + names.length * 12); let off = 0; const str = new Bytes();
  for (const [id, s] of names) { name.u16(3, 1, 0x409, id, s.length * 2, off); off += s.length * 2; for (const c of s) str.u16(c.charCodeAt(0)); } name.b.push(...str.b);
  const tables: [string, Bytes][] = [
    ['OS/2', new Bytes().u16(4, 520, 900, 3, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0).u8(2).u8(4).u8(9).u8(0).u8(0).u8(0).u8(0).u8(0).u8(0).u8(0).u32(1, 0, 0, 0).str('SOD ').u16(0x40, 32, 0x2212, asc, -desc, 0, asc, desc).u32(1, 0).u16(H, H, 0, 32, 1)],
    ['cmap', cmap], ['glyf', glyf],
    ['head', new Bytes().u32(0x10000, 0x10000, 0, 0x5f0f3cf5).u16(3, 1000).u32(0, 0, 0, 0).u16(gx0, gy0, gx1, gy1, 0, 8, 2, 1, 0)],
    ['hhea', new Bytes().u32(0x10000).u16(asc, -desc, 0, Math.max(...adv), 0, 0, gx1, 1, 0, 0, 0, 0, 0, 0, 0, list.length)],
    ['hmtx', (() => { const b = new Bytes(); list.forEach((_, i) => b.u16(adv[i], lsb[i])); return b; })()],
    ['loca', new Bytes().u32(...loca)],
    ['maxp', new Bytes().u32(0x10000).u16(list.length, maxPts, maxCon, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)],
    ['name', name], ['post', new Bytes().u32(0x30000, 0).u16(-100, 50).u32(0, 0, 0, 0, 0)],
  ];
  const nt = tables.length, p2 = 2 ** Math.floor(Math.log2(nt)); const out = new Bytes().u32(0x10000).u16(nt, p2 * 16, Math.log2(p2), (nt - p2) * 16);
  let o = 12 + nt * 16; const body = new Bytes();
  for (const [tag, t] of tables) {
    const len = t.b.length; t.pad(); let sum = 0; for (let i = 0; i < t.b.length; i += 4) sum = (sum + ((t.b[i] << 24) | (t.b[i + 1] << 16) | (t.b[i + 2] << 8) | t.b[i + 3])) >>> 0;
    out.str(tag).u32(sum, o, len); o += t.b.length; for (const v of t.b) body.b.push(v);
  }
  const all = new Uint8Array(out.b.length + body.b.length); all.set(out.b); all.set(body.b, out.b.length); return all.buffer;
}

let loaded = false;
/** Registers the face as "Forno Wood". The CSS falls back to Rockwell/Impact if a browser refuses it. */
export function installFont(): void {
  if (loaded) return; loaded = true;
  try { const f = new FontFace('Forno Wood', buildFont('Forno Wood')); document.fonts.add(f); f.load().catch(e => console.warn('[hud] wood type not loaded', e)); } catch (e) { console.warn('[hud] wood type not built', e); }
}
