/** Illustrated layers drawn with Canvas 2D: a = colour (+ coverage), b = relief / leaf tilt. Canvas bottom is v = 0. */
import { Rng } from '../../core/math.ts';

type Ctx = CanvasRenderingContext2D;
export interface Art { a: HTMLCanvasElement; b: HTMLCanvasElement }
const N = 1024, TAU = Math.PI * 2;
const mk = (fill?: string): Ctx => { const c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d')!; x.lineCap = 'round'; x.lineJoin = 'round'; if (fill) { x.fillStyle = fill; x.fillRect(0, 0, N, N); } return x; };
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
/** Tilt of a surface facet: canvas-space direction it leans towards, plus openness (0 = deep in the shade). */
const tilt = (nx: number, ny: number, d: number) => `rgb(${Math.round(128 + 127 * nx)},${Math.round(128 - 127 * ny)},${Math.round(255 * d)})`;

/* ---------------- foliage ---------------- */
interface LeafLook { h: number; s: number; l: number; depth: number; veins?: boolean; serr?: number }
function leaf(A: Ctx, B: Ctx, x: number, y: number, len: number, wid: number, ang: number, k: LeafLook, rng: Rng) {
  const curl = rng.range(-0.18, 0.18) * len;
  const side = (s: 1 | -1) => { const p = new Path2D(); p.moveTo(0, 0); p.bezierCurveTo(len * 0.18, s * wid * 0.62, len * 0.55, s * wid * 0.60 + curl * 0.4, len, curl); p.quadraticCurveTo(len * 0.5, curl * 0.15, 0, 0); return p; };
  const c = Math.cos(ang), s = Math.sin(ang), bend = rng.range(-0.25, 0.25);
  for (const g of [A, B]) { g.save(); g.translate(x, y); g.rotate(ang); }
  for (const sd of [1, -1] as const) {
    const p = side(sd), lit = sd * -c * 0.5 + 0.1; // upper half of the blade catches the light
    const gr = A.createLinearGradient(0, 0, len, 0); gr.addColorStop(0, hsl(k.h, k.s, k.l * (0.78 + 0.05 * lit))); gr.addColorStop(0.6, hsl(k.h, k.s, k.l * (1.02 + 0.10 * lit))); gr.addColorStop(1, hsl(k.h - 6, k.s, k.l * (1.12 + 0.1 * lit)));
    A.fillStyle = gr; A.fill(p); A.strokeStyle = gr; A.lineWidth = 1.2; A.stroke(p);
    const t = 0.34, nx = -s * sd * t + c * bend, ny = c * sd * t + s * bend; B.fillStyle = tilt(nx, ny, k.depth); B.fill(p); B.strokeStyle = B.fillStyle; B.lineWidth = 1.2; B.stroke(p);
  }
  A.strokeStyle = hsl(k.h - 8, k.s * 0.75, k.l * 1.42, 0.75); A.lineWidth = Math.max(1, wid * 0.05); A.beginPath(); A.moveTo(-len * 0.12, 0); A.quadraticCurveTo(len * 0.5, curl * 0.15, len * 0.97, curl); A.stroke();
  if (k.veins) { A.lineWidth = Math.max(0.7, wid * 0.022); A.strokeStyle = hsl(k.h - 8, k.s * 0.7, k.l * 1.3, 0.5); A.beginPath(); for (let i = 1; i < 7; i++) { const u = i / 7.5, X = len * u, w = wid * 0.42 * Math.sin(Math.PI * Math.min(1, u * 0.95 + 0.12)); for (const sd of [1, -1]) { A.moveTo(X, curl * u * u); A.quadraticCurveTo(X + len * 0.07, sd * w * 0.5, X + len * 0.15, sd * w * 0.88 + curl * u); } } A.stroke(); }
  for (const g of [A, B]) g.restore();
}
function twig(A: Ctx, B: Ctx, pts: [number, number][], w0: number, w1: number, col: string, d = 0.5) {
  for (let i = 0; i + 1 < pts.length; i++) { const w = w0 + (w1 - w0) * (i / (pts.length - 1)); for (const [g, c] of [[A, col], [B, tilt(0, 0, d)]] as const) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(...pts[i]); g.lineTo(...pts[i + 1]); g.stroke(); } }
}
const curve = (x: number, y: number, ang: number, len: number, bend: number, n = 10): [number, number][] => { const r: [number, number][] = [[x, y]]; for (let i = 0; i < n; i++) { ang += bend / n; x += Math.cos(ang) * len / n; y += Math.sin(ang) * len / n; r.push([x, y]); } return r; };

function broad(): Art {
  const A = mk(), B = mk(), rng = new Rng(11); const leaves: { x: number; y: number; a: number; d: number; s: number }[] = [];
  const main = curve(512, 1015, -Math.PI / 2 + 0.05, 640, -0.22, 14); twig(A, B, main, 13, 5, '#4a3a28');
  for (let i = 0; i < 11; i++) {
    const m = main[2 + i], sd = i & 1 ? 1 : -1, a0 = -Math.PI / 2 + sd * rng.range(0.55, 1.05), L = (i < 2 ? 300 : 400 - i * 17) * rng.range(0.85, 1.05); const br = curve(m[0], m[1], a0, L, -sd * rng.range(0.1, 0.6), 8); twig(A, B, br, 6, 2.5, '#55432c');
    for (let j = 2; j <= 8; j++) { const p = br[j], t = Math.atan2(p[1] - br[j - 1][1], p[0] - br[j - 1][0]); for (const q of j === 8 ? [0] : [1, -1]) leaves.push({ x: p[0], y: p[1], a: t + q * rng.range(0.5, 1.15), d: rng.next(), s: rng.range(0.8, 1.15) }); }
  }
  for (let j = 6; j < main.length; j++) leaves.push({ x: main[j][0], y: main[j][1], a: -Math.PI / 2 + rng.range(-0.9, 0.9), d: 0.5 + rng.next() * 0.5, s: 1.1 });
  leaves.sort((p, q) => p.d - q.d);
  for (const l of leaves) { const len = Math.min(150 * l.s, 1e9), ex = l.x + Math.cos(l.a) * len, ey = l.y + Math.sin(l.a) * len; if (ex < 14 || ex > 1010 || ey < 14 || ey > 1016) continue; const hue = 88 + rng.range(-13, 12); leaf(A, B, l.x, l.y, len, len * rng.range(0.56, 0.68), l.a, { h: hue, s: 42 + rng.range(-6, 8), l: (19 + 15 * l.d) * rng.range(0.9, 1.1), depth: 0.35 + 0.65 * l.d, veins: true }, rng); }
  return { a: A.canvas, b: B.canvas };
}

function pine(): Art {
  const A = mk(), B = mk(), rng = new Rng(23);
  const spray = (x: number, y: number, ang: number, L: number, d: number) => {
    const br = curve(x, y, ang, L, rng.range(-0.25, 0.25), 12); twig(A, B, br, 5.5, 2, hsl(28, 30, 15 + 9 * d), 0.3 + 0.4 * d); const n = Math.floor(L * 0.30);
    for (let i = 0; i < n; i++) {
      const t = i / n, f = t * 12, k = Math.min(11, Math.floor(f)), p = br[k], q = br[k + 1], X = p[0] + (q[0] - p[0]) * (f - k), Y = p[1] + (q[1] - p[1]) * (f - k), a = Math.atan2(q[1] - p[1], q[0] - p[0]);
      for (const sd of [1, -1, rng.range(-0.5, 0.5)]) { const na = a + sd * rng.range(0.4, 0.8), nl = rng.range(24, 40) * (1 - 0.35 * t), h = 118 + rng.range(-22, 16), li = (15 + 13 * d + 7 * t) * rng.range(0.75, 1.3); A.strokeStyle = hsl(h, 32 + rng.range(-6, 8), li); A.lineWidth = rng.range(2.4, 3.8); A.beginPath(); A.moveTo(X, Y); A.quadraticCurveTo(X + Math.cos(na) * nl * 0.5, Y + Math.sin(na) * nl * 0.5, X + Math.cos(na - sd * 0.25) * nl, Y + Math.sin(na - sd * 0.25) * nl); A.stroke();
        B.strokeStyle = tilt(-Math.sin(na) * 0.35 * Math.sign(sd), Math.cos(na) * 0.35 * Math.sign(sd), 0.3 + 0.7 * d); B.lineWidth = A.lineWidth; B.beginPath(); B.moveTo(X, Y); B.lineTo(X + Math.cos(na) * nl, Y + Math.sin(na) * nl); B.stroke(); }
    }
  };
  const main = curve(512, 1016, -Math.PI / 2, 880, 0.08, 16); twig(A, B, main, 13, 4, '#4b3727');
  // each side branch carries short needle sprays of its own, with sky showing between them
  for (let i = 1; i < 16; i++) for (const sd of [1, -1]) {
    const m = main[i], L = Math.min(430, (1 - i / 17) * 480 + 50) * rng.range(0.8, 1), a = -Math.PI / 2 + sd * (1.2 - i * 0.032 + rng.range(-0.1, 0.1)), d = rng.next(), br = curve(m[0], m[1], a, L, -sd * rng.range(0, 0.25), 8); twig(A, B, br, 5, 2.5, hsl(28, 30, 18), 0.4);
    for (let j = 2; j < 8; j++) for (const q of [1, -1]) if (rng.chance(0.62)) { const l = L * 0.34 * (1 - j / 11) + 24; spray(br[j][0], br[j][1], a + q * rng.range(0.5, 0.9), l, d * 0.6 + rng.next() * 0.4); }
    spray(m[0], m[1], a, L, 0.4 + d * 0.6);
  }
  spray(main[14][0], main[14][1], -Math.PI / 2, 110, 1);
  return { a: A.canvas, b: B.canvas };
}

function hedge(): Art {
  const A = mk(), B = mk(), rng = new Rng(37);
  for (let i = 0; i < 46; i++) { const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * 330, x = 512 + Math.cos(a) * r, y = 512 + Math.sin(a) * r; twig(A, B, curve(x, y, a + rng.range(-0.7, 0.7), rng.range(90, 170), rng.range(-0.6, 0.6), 5), 5, 2, hsl(30, 25, 16), 0.25); }
  const n = 760; for (let i = 0; i < n; i++) {
    const d = i / n, a = rng.range(0, TAU), rr = Math.pow(rng.next(), 0.56) * (445 + 40 * Math.sin(a * 5 + 1) + 28 * Math.sin(a * 11)) * (1 - 0.08 * d), x = 512 + Math.cos(a) * rr, y = 512 + Math.sin(a) * rr, len = rng.range(50, 78); const la = a + rng.range(-1.2, 1.2), ex = x + Math.cos(la) * len, ey = y + Math.sin(la) * len; if (ex < 8 || ex > 1016 || ey < 8 || ey > 1016) continue;
    leaf(A, B, x, y, len, len * rng.range(0.6, 0.76), la, { h: 96 + rng.range(-14, 12), s: 38 + rng.range(-6, 8), l: (13 + 19 * d) * rng.range(0.88, 1.14), depth: 0.2 + 0.8 * d }, rng);
  }
  return { a: A.canvas, b: B.canvas };
}

function flower(): Art {
  const A = mk(), B = mk(), rng = new Rng(51); const kinds = [[338, 68, 62], [48, 88, 58], [0, 0, 92], [276, 45, 60], [12, 82, 58], [205, 55, 66]] as const; const heads: { x: number; y: number; r: number; k: readonly [number, number, number]; d: number }[] = [];
  for (let i = 0; i < 90; i++) { const x = rng.range(180, 844), a = -Math.PI / 2 + (x - 512) / 520 + rng.range(-0.55, 0.55), l = rng.range(150, 330); leaf(A, B, x, 1018 - rng.range(0, 120), l, rng.range(26, 46), a, { h: 98 + rng.range(-14, 14), s: 38, l: rng.range(16, 30), depth: rng.range(0.25, 0.8) }, rng); }
  for (let i = 0; i < 26; i++) { const x0 = rng.range(330, 700), tx = 512 + (i % 13 - 6) * 68 + rng.range(-24, 24), ty = 130 + (i > 12 ? 250 : 0) + Math.abs(tx - 512) * 0.42 + rng.range(-20, 170); const p: [number, number][] = []; for (let j = 0; j <= 8; j++) { const t = j / 8; p.push([x0 + (tx - x0) * t * t, 1018 + (ty - 1018) * t]); } twig(A, B, p, 7, 4.5, hsl(100, 34, rng.range(20, 30)), 0.5); for (const j of [3, 4, 5]) leaf(A, B, p[j][0], p[j][1], rng.range(80, 120), 34, -Math.PI / 2 + rng.range(-1.2, 1.2), { h: 100, s: 38, l: rng.range(20, 31), depth: 0.6 }, rng); heads.push({ x: tx, y: ty, r: rng.range(50, 76), k: kinds[Math.floor(rng.next() * kinds.length)], d: rng.next() }); }
  heads.sort((a, b) => b.y * 0 + a.d - b.d);
  for (const h of heads) {
    const n = rng.int(6, 11), sq = rng.range(0.72, 1), ro = rng.range(0, TAU);
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) { const a = ro + (i + ring * 0.5) / n * TAU, R = h.r * (ring ? 0.68 : 1), w = R * TAU / n * 0.62; for (const g of [A, B]) { g.save(); g.translate(h.x, h.y); g.scale(1, sq); g.rotate(a); g.beginPath(); g.ellipse(R * 0.56, 0, R * 0.46, w * 0.62, 0, 0, TAU); }
      const gr = A.createLinearGradient(0, 0, R, 0); gr.addColorStop(0, hsl(h.k[0], h.k[1], h.k[2] * 0.62)); gr.addColorStop(0.55, hsl(h.k[0], h.k[1], h.k[2] * (ring ? 1.02 : 0.88))); gr.addColorStop(1, hsl(h.k[0], h.k[1], Math.min(95, h.k[2] * (ring ? 1.14 : 1.03)))); A.fillStyle = gr; A.fill(); A.strokeStyle = hsl(h.k[0], h.k[1], h.k[2] * 0.62, 0.45); A.lineWidth = 1.6; A.stroke(); B.fillStyle = tilt(Math.cos(a) * 0.3, Math.sin(a) * 0.3, ring ? 1 : 0.8); B.fill(); for (const g of [A, B]) g.restore(); }
    A.fillStyle = hsl(h.k[0] === 48 ? 28 : 44, 75, 42); A.beginPath(); A.ellipse(h.x, h.y, h.r * 0.24, h.r * 0.24 * sq, 0, 0, TAU); A.fill(); for (let i = 0; i < 26; i++) { const a = rng.range(0, TAU), r = rng.range(0, h.r * 0.22); A.fillStyle = hsl(40, 80, rng.range(30, 66)); A.beginPath(); A.arc(h.x + Math.cos(a) * r, h.y + Math.sin(a) * r * sq, 2.6, 0, TAU); A.fill(); } B.fillStyle = tilt(0, 0, 0.9); B.beginPath(); B.arc(h.x, h.y, h.r * 0.24, 0, TAU); B.fill();
  }
  return { a: A.canvas, b: B.canvas };
}

/* ---------------- books ---------------- */
function books(): Art {
  const A = mk('#17120e'), B = mk('rgb(0,255,60)'), rng = new Rng(77); // b: r = relief, g = roughness, b = ao
  const cols = ['#7b2a26', '#2f4a63', '#3d5a41', '#c9b48a', '#8a5a2b', '#1f2c3d', '#a34a2a', '#6d6a5f', '#d8cdb4', '#54324a', '#b58a2c', '#28514f', '#8f8d86', '#41302a', '#b4473d', '#39608a', '#e0d6c2', '#65713d'];
  const titles = ['DOUGH', 'THE LONG WAY HOME', 'Crust & Consequences', 'OREGANO', 'Moby Slice', 'ATLAS', 'War and Pizza', 'GARDENS', 'The Great Gatsbeef', 'INSURANCE LAW', 'Home Repair', 'DRIVEWAYS', 'Load-Bearing Walls', 'ROME', 'Fast Food', 'A History of Brakes', 'Cooking', 'POEMS', 'Suburbia', 'CHEESE'];
  let x = 0; const font = ['Georgia, serif', 'Arial, sans-serif', '"Times New Roman", serif', 'Verdana, sans-serif'];
  while (x < N) {
    let w = rng.range(26, 62); if (N - (x + w) < 26) w = N - x; const h = Math.min(N - 40, rng.range(0.66, 0.955) * N), c = rng.pick(cols), y = N - h, light = parseInt(c.slice(1, 3), 16) > 0xa8;
    A.fillStyle = c; A.fillRect(x + 1, y, w - 2, h); const g = A.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.22, 'rgba(255,255,255,.10)'); g.addColorStop(0.5, 'rgba(255,255,255,.04)'); g.addColorStop(1, 'rgba(0,0,0,.6)'); A.fillStyle = g; A.fillRect(x + 1, y, w - 2, h);
    const r = B.createLinearGradient(x, 0, x + w, 0), dep = rng.range(0.55, 0.9); for (const [t, k] of [[0, 0.45], [0.12, 0.8], [0.5, 1], [0.88, 0.8], [1, 0.45]]) r.addColorStop(t, `rgb(${Math.round(255 * dep * k)},${Math.round(rng.range(60, 200))},${Math.round(255 * (0.4 + 0.6 * k * k))})`); B.fillStyle = r; B.fillRect(x + 1, y, w - 2, h);
    const ink = light ? '#3a2c1e' : rng.chance(0.6) ? '#d9b45c' : '#ece4d2'; A.fillStyle = ink; const bands = rng.int(0, 3); for (let i = 0; i < bands; i++) { const by = y + h * (0.07 + i * 0.035); A.fillRect(x + 2, by, w - 4, 5); A.fillRect(x + 2, N - (by - y) - 10, w - 4, 5); }
    if (rng.chance(0.3)) { A.fillStyle = rng.pick(cols); A.fillRect(x + 1, y + h * 0.18, w - 2, h * 0.16); }
    A.fillStyle = ink; const fs = Math.min(w * 0.55, 30); A.font = `${rng.chance(0.5) ? 'bold ' : ''}${fs}px ${rng.pick(font)}`; A.textAlign = 'center'; A.textBaseline = 'middle'; A.save(); A.translate(x + w / 2, y + h * 0.52); A.rotate(Math.PI / 2); A.scale(1.25, 1); A.fillText(rng.pick(titles), 0, 0, h * 0.5); A.restore();
    A.fillStyle = 'rgba(0,0,0,.18)'; A.fillRect(x, N - 24, w, 24); x += w;
  }
  return { a: A.canvas, b: B.canvas };
}

/* ---------------- painting ---------------- */
function painting(): Art {
  const A = mk('#e9dcc0'), B = mk('#404040'), rng = new Rng(91);
  const stroke = (x: number, y: number, a: number, l: number, w: number, c: string, al = 0.8) => { for (const g of [A, B]) { g.save(); g.translate(x, y); g.rotate(a); } for (let i = 0; i < 7; i++) { const o = (i / 6 - 0.5) * w; A.globalAlpha = al * rng.range(0.6, 1); A.strokeStyle = c; A.lineWidth = w / 5; A.beginPath(); A.moveTo(-l / 2 + rng.range(0, l * 0.12), o); A.quadraticCurveTo(0, o + rng.range(-w, w) * 0.15, l / 2 - rng.range(0, l * 0.2), o); A.stroke(); const v = rng.int(60, 210); B.globalAlpha = 0.7; B.strokeStyle = `rgb(${v},${v},${v})`; B.lineWidth = w / 9; B.beginPath(); B.moveTo(-l / 2, o); B.lineTo(l / 2 - rng.range(0, l * 0.2), o); B.stroke(); } for (const g of [A, B]) g.restore(); };
  // sky to sea in broad fields, a low sun, dark headland, a single warm window
  const fields: [number, number, string[]][] = [[0, 0.2, ['#3f6277', '#4f7788', '#36566c']], [0.2, 0.4, ['#8aa19b', '#a7b09c', '#c8ba94']], [0.4, 0.57, ['#e6b062', '#e8954e', '#efc987', '#d9743f']], [0.57, 0.63, ['#b0492f', '#c55b36']], [0.63, 0.82, ['#24414f', '#2f5663', '#1d3542', '#4b6b6d']], [0.82, 1, ['#2b2f2d', '#3d3a2c', '#54492f', '#1f2a2c']]];
  for (const [a, b, cs] of fields) { A.globalAlpha = 1; A.fillStyle = cs[0]; A.fillRect(0, a * N, N, (b - a) * N + 2); for (let i = 0; i < 90; i++) stroke(rng.range(0, N), rng.range(a, b) * N, rng.range(-0.09, 0.09), rng.range(140, 420), rng.range(16, 42), rng.pick(cs)); }
  A.globalAlpha = 1; for (let i = 5; i >= 0; i--) { A.fillStyle = `rgba(255,${206 + 8 * i * 0},130,${i ? 0.10 : 1})`; A.beginPath(); A.arc(690, 505, 46 + i * 22, 0, TAU); A.fill(); } for (let i = 0; i < 26; i++) stroke(690 + rng.range(-20, 20) * (1 + i * 0.12), 660 + i * 9, 0, rng.range(40, 170), 9, rng.pick(['#f0b768', '#e88b4a', '#f7d79a']));
  A.fillStyle = '#1b2325'; A.beginPath(); A.moveTo(0, 520); A.quadraticCurveTo(120, 480, 220, 545); A.quadraticCurveTo(330, 590, 455, 640); A.lineTo(0, 660); A.fill(); for (let i = 0; i < 40; i++) stroke(rng.range(0, 320), rng.range(585, 645), 0.12, 120, 20, rng.pick(['#1b2325', '#2c3834', '#3a4137']));
  A.fillStyle = '#c9c0a8'; A.fillRect(118, 470, 64, 46); A.fillStyle = '#5a2c22'; A.beginPath(); A.moveTo(106, 474); A.lineTo(150, 438); A.lineTo(194, 474); A.fill(); A.fillStyle = '#ffcf6a'; A.fillRect(140, 486, 16, 18);
  A.globalAlpha = 0.9; A.fillStyle = '#b0402c'; A.font = 'italic 34px Georgia, serif'; A.fillText('R. Forno', 850, 990); A.globalAlpha = 1; return { a: A.canvas, b: B.canvas };
}

/* ---------------- pizza sign ---------------- */
/** Drawn for a sign about 2.4 times as wide as it is high; the layer itself is square and gets stretched by the uv. */
function sign(): Art {
  const A = mk(), B = mk('#808080'), rng = new Rng(5), W = 2458; A.scale(N / W, 1); B.scale(N / W, 1); const H = N;
  const bg = A.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#a32218'); bg.addColorStop(1, '#79140f'); A.fillStyle = bg; A.fillRect(0, 0, W, H);
  A.save(); A.translate(520, 540); for (let i = 0; i < 40; i++) { A.fillStyle = i & 1 ? 'rgba(255,190,90,.10)' : 'rgba(0,0,0,.05)'; A.beginPath(); A.moveTo(0, 0); A.arc(0, 0, 2600, i / 40 * TAU, (i + 1) / 40 * TAU); A.fill(); } A.restore();
  const border = (o: number, w: number, c: string) => { A.strokeStyle = c; A.lineWidth = w; A.strokeRect(o, o, W - 2 * o, H - 2 * o); }; border(18, 36, '#f1e3c4'); border(50, 12, '#2e5a34'); border(64, 8, '#f1e3c4'); B.strokeStyle = '#c0c0c0'; B.lineWidth = 60; B.strokeRect(26, 26, W - 52, H - 52);
  const cx = 560, cy = 530, R = 392; const gap0 = -0.36, gap1 = 0.36;
  const pie = (x: number, y: number, a0: number, a1: number) => {
    A.save(); A.shadowColor = 'rgba(0,0,0,.55)'; A.shadowBlur = 26; A.shadowOffsetX = 10; A.shadowOffsetY = 16; A.fillStyle = '#8f4f1d'; A.beginPath(); A.moveTo(x, y); A.arc(x, y, R, a0, a1); A.closePath(); A.fill(); A.restore();
    A.save(); A.beginPath(); A.moveTo(x, y); A.arc(x, y, R, a0, a1); A.closePath(); A.clip();
    const cr = A.createRadialGradient(x, y, R * 0.8, x, y, R); cr.addColorStop(0, '#a85a1e'); cr.addColorStop(0.35, '#e0a04c'); cr.addColorStop(0.7, '#d68a36'); cr.addColorStop(1, '#8c4817'); A.fillStyle = cr; A.fillRect(x - R, y - R, 2 * R, 2 * R);
    for (let i = 0; i < 90; i++) { const a = rng.range(0, TAU), r = R * rng.range(0.87, 0.99); A.fillStyle = rng.chance(0.5) ? 'rgba(90,40,12,.30)' : 'rgba(255,222,150,.32)'; A.beginPath(); A.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, rng.range(8, 26), rng.range(5, 12), a + 1.57, 0, TAU); A.fill(); }
    A.fillStyle = '#b32a14'; blob(x, y, R * 0.865, 0.012, 26, 1); A.fill();
    const ch = A.createRadialGradient(x - 90, y - 120, 20, x, y, R * 0.86); ch.addColorStop(0, '#ffe28c'); ch.addColorStop(0.55, '#f8c456'); ch.addColorStop(1, '#e89a35'); A.fillStyle = ch; blob(x, y, R * 0.825, 0.026, 17, 2); A.fill();
    for (let i = 0; i < 130; i++) { const a = rng.range(0, TAU), r = Math.sqrt(rng.next()) * R * 0.78; A.fillStyle = rng.chance(0.6) ? `rgba(255,243,196,${rng.range(0.15, 0.5)})` : `rgba(196,98,24,${rng.range(0.12, 0.34)})`; A.beginPath(); A.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, rng.range(8, 34), rng.range(6, 20), rng.range(0, 3), 0, TAU); A.fill(); }
    for (const [pr, pa] of PEP) { const px = x + Math.cos(pa) * pr * R, py = y + Math.sin(pa) * pr * R, rr = R * 0.128; A.fillStyle = 'rgba(120,40,10,.45)'; A.beginPath(); A.arc(px + 4, py + 7, rr * 1.06, 0, TAU); A.fill(); const g = A.createRadialGradient(px - rr * 0.3, py - rr * 0.35, rr * 0.1, px, py, rr); g.addColorStop(0, '#d8452c'); g.addColorStop(0.75, '#b02718'); g.addColorStop(1, '#6f120c'); A.fillStyle = g; A.beginPath(); A.arc(px, py, rr, 0, TAU); A.fill(); for (let i = 0; i < 12; i++) { const a = rng.range(0, TAU), q = rng.range(0, rr * 0.8); A.fillStyle = rng.chance(0.6) ? 'rgba(255,170,120,.45)' : 'rgba(80,8,6,.4)'; A.beginPath(); A.arc(px + Math.cos(a) * q, py + Math.sin(a) * q, rng.range(2, 6), 0, TAU); A.fill(); } A.strokeStyle = 'rgba(255,215,170,.55)'; A.lineWidth = 5; A.beginPath(); A.arc(px, py, rr * 0.72, 3.6, 4.9); A.stroke(); }
    for (const [pr, pa] of BAS) { const px = x + Math.cos(pa) * pr * R, py = y + Math.sin(pa) * pr * R; A.save(); A.translate(px, py); A.rotate(pa * 2.3); const l = 62; const g = A.createLinearGradient(0, -20, 0, 20); g.addColorStop(0, '#5f9a3c'); g.addColorStop(1, '#2b5a24'); A.fillStyle = g; A.beginPath(); A.moveTo(-l, 0); A.bezierCurveTo(-l * 0.4, -38, l * 0.5, -34, l, 0); A.bezierCurveTo(l * 0.5, 30, -l * 0.4, 34, -l, 0); A.fill(); A.strokeStyle = '#a9cf7a'; A.lineWidth = 3; A.beginPath(); A.moveTo(-l, 0); A.lineTo(l * 0.9, 0); A.stroke(); A.restore(); }
    for (let i = 0; i < 9; i++) { const a = rng.range(0, TAU), r = rng.range(0.2, 0.74) * R; A.fillStyle = '#2b2622'; A.beginPath(); A.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 19, 0, TAU); A.arc(x + Math.cos(a) * r, y + Math.sin(a) * r, 8, 0, TAU, true); A.fill(); }
    A.restore();
  };
  const blob = (x: number, y: number, r: number, am: number, k: number, ph: number) => { A.beginPath(); for (let i = 0; i <= 160; i++) { const a = i / 160 * TAU, q = r * (1 + am * Math.sin(a * k + ph) + am * 0.7 * Math.sin(a * (k * 0.6 | 0) + ph * 3)); A.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } A.closePath(); };
  const PEP: [number, number][] = [[0.52, 0.02], [0.60, 0.95], [0.34, 1.7], [0.63, 2.15], [0.58, 3.0], [0.24, 3.5], [0.62, 3.85], [0.60, 4.75], [0.32, 5.1], [0.62, 5.55], [0.13, 0.6]], BAS: [number, number][] = [[0.42, 1.25], [0.45, 2.6], [0.42, 4.25], [0.70, 1.6], [0.7, 5.1]];
  pie(cx, cy, gap1, TAU + gap0);
  // the slice on its way out, with strings of cheese
  const sx = cx + 118, sy = cy - 6; A.lineCap = 'round'; for (let i = 0; i < 9; i++) { const t = 0.12 + i * 0.075, up = i & 1 ? 1 : -1, a = up > 0 ? gap1 : gap0; const x0 = cx + Math.cos(a) * R * t, y0 = cy + Math.sin(a) * R * t, x1 = sx + Math.cos(a * 0.94) * R * (t + 0.02), y1 = sy + Math.sin(a * 0.94) * R * (t + 0.02); A.strokeStyle = i % 3 ? '#fbd673' : '#f0b04a'; A.lineWidth = 15 - i; A.beginPath(); A.moveTo(x0, y0); A.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 26, x1, y1); A.stroke(); }
  pie(sx, sy, gap0 * 0.94, gap1 * 0.94);
  // motion lines + flying crumbs
  A.strokeStyle = '#f1e3c4'; A.lineWidth = 9; for (const [x, y, l] of [[112, 300, 60], [96, 420, 74], [96, 640, 74], [112, 760, 60]]) { A.beginPath(); A.moveTo(x, y); A.lineTo(x + l, y); A.stroke(); }
  const text = (t: string, x: number, y: number, font: string, fill: string | CanvasGradient, out: number, mw: number) => { A.font = font; A.textAlign = 'center'; A.textBaseline = 'alphabetic'; A.lineJoin = 'round'; A.save(); A.strokeStyle = 'rgba(40,4,2,.9)'; A.lineWidth = out; A.strokeText(t, x + 7, y + 10, mw); A.restore(); A.strokeStyle = '#3a0906'; A.lineWidth = out * 0.7; A.strokeText(t, x, y, mw); A.fillStyle = fill; A.fillText(t, x, y, mw); B.font = A.font; B.textAlign = 'center'; B.fillStyle = '#f0f0f0'; B.fillText(t, x, y, mw); };
  const cream = A.createLinearGradient(0, 120, 0, 520); cream.addColorStop(0, '#fff6dc'); cream.addColorStop(1, '#f3d69a'); const X = 1730, disp = 'Impact, "Arial Black", "Haettenschweiler", sans-serif';
  text('Slice of', 1440, 268, 'italic bold 178px Georgia, "Times New Roman", serif', cream, 26, 640);
  const T = (t: string, y: number, size: number, f: string | CanvasGradient, mw: number) => text(t, X, y, `${size}px ${disp}`, f, 34, mw);
  T('DESTRUCTION', 560, 300, cream, 1250); const gold = A.createLinearGradient(0, 600, 0, 880); gold.addColorStop(0, '#ffd861'); gold.addColorStop(1, '#f09a26'); T('PIZZA', 856, 286, gold, 820);
  A.fillStyle = '#f1e3c4'; for (const s of [-1, 1]) { star(A, X + s * 520, 760, 52); star(A, X + s * 610, 760, 30); }
  A.fillStyle = '#f6e7c5'; A.font = 'bold 54px Georgia, serif'; A.textAlign = 'center'; A.fillText('WOOD FIRED  ·  THROUGH YOUR WALL IN 30 MINUTES', X, 936, 1240);
  return { a: A.canvas, b: B.canvas };
}
const star = (g: Ctx, x: number, y: number, r: number) => { g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i & 1 ? r * 0.42 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); };

export const ART: Record<string, () => Art> = { broad, pine, hedge, flower, books, painting, sign };
