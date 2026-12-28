/** Printed matter made in code: kraft board, thermal paper, letterpress ink wear, and the logotype. */
import { Rng, clipHalf, polyCentroid, rectPoly, type V2 } from '../core/math.ts';
import { glyphPaths } from './woodtype.ts';

const cv = (w: number, h: number, fn: (g: CanvasRenderingContext2D, r: Rng) => void, seed: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d')!, new Rng(seed)); return c; };
const publish = (c: HTMLCanvasElement, name: string) => c.toBlob(b => { if (b) document.documentElement.style.setProperty(name, `url(${URL.createObjectURL(b)})`); });
/** Draw something several times so the tile wraps. */
const wrap = (s: number, x: number, y: number, r: number, fn: (x: number, y: number) => void) => { for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) if (x + ox > -r && x + ox < s + r && y + oy > -r && y + oy < s + r) fn(x + ox, y + oy); };

export function installTextures(): void {
  // Kraft liner: flutes showing through, long fibres, dark and pale flecks
  publish(cv(384, 384, (g, r) => {
    g.fillStyle = '#c8995f'; g.fillRect(0, 0, 384, 384);
    for (let y = 0; y < 384; y += 6) { g.fillStyle = 'rgba(92,56,20,.055)'; g.fillRect(0, y, 384, 2); g.fillStyle = 'rgba(255,226,176,.06)'; g.fillRect(0, y + 3, 384, 2); }
    for (let i = 0; i < 60; i++) { const x = r.range(0, 384), y = r.range(0, 384), R = r.range(20, 70), c = r.chance(0.5) ? '120,78,34' : '236,196,140'; wrap(384, x, y, R, (a, b) => { const q = g.createRadialGradient(a, b, 0, a, b, R); q.addColorStop(0, `rgba(${c},.05)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(a - R, b - R, R * 2, R * 2); }); }
    for (let i = 0; i < 1700; i++) { const x = r.range(0, 384), y = r.range(0, 384), l = r.range(1.5, 7), a = r.range(0, 6.283), b = a + r.range(-0.9, 0.9); g.strokeStyle = r.chance(0.55) ? `rgba(88,52,18,${r.range(0.04, 0.13)})` : `rgba(255,232,190,${r.range(0.05, 0.16)})`; g.lineWidth = r.range(0.4, 0.9); wrap(384, x, y, 16, (p, q) => { g.beginPath(); g.moveTo(p, q); g.quadraticCurveTo(p + Math.cos(a) * l, q + Math.sin(a) * l * 0.6, p + Math.cos(b) * l * 2, q + Math.sin(b) * l * 1.2); g.stroke(); }); }
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(66,36,12,${r.range(0.12, 0.4)})`; g.fillRect(r.range(0, 384), r.range(0, 384), r.range(0.6, 1.8), r.range(0.6, 1.4)); }
  }, 11), '--kraft-img');
  // Thermal paper: almost flat, a little tooth and faint feed-roller banding
  publish(cv(256, 256, (g, r) => {
    g.fillStyle = '#f5f1e6'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) { g.fillStyle = r.chance(0.5) ? `rgba(120,104,80,${r.range(0.02, 0.07)})` : `rgba(255,255,255,${r.range(0.1, 0.4)})`; g.fillRect(r.range(0, 256), r.range(0, 256), r.range(0.6, 2), r.range(0.6, 1.4)); }
    for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(120,104,80,${r.range(0.006, 0.014)})`; g.fillRect(r.range(0, 256), 0, r.range(3, 16), 256); }
  }, 12), '--paper-img');
  // Ink wear, used as a mask: opaque with pinholes, grain streaks and a few starved patches
  publish(cv(512, 512, (g, r) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 26; i++) { const x = r.range(0, 512), y = r.range(0, 512), R = r.range(18, 60); for (let k = 0; k < 90; k++) { const a = r.range(0, 6.283), d = R * Math.sqrt(r.next()), s = r.range(0.5, 2) * (1 - d / R * 0.6); g.fillStyle = `rgba(0,0,0,${r.range(0.3, 0.9)})`; const px = (x + Math.cos(a) * d + 512) % 512, py = (y + Math.sin(a) * d + 512) % 512; g.beginPath(); g.ellipse(px, py, s * r.range(1, 2.2), s, 0, 0, 7); g.fill(); } }
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${r.range(0.25, 0.85)})`; g.beginPath(); g.arc(r.range(0, 512), r.range(0, 512), r.range(0.3, 1.1), 0, 7); g.fill(); }
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(0,0,0,${r.range(0.06, 0.24)})`; g.fillRect(r.range(-40, 512), r.range(0, 512), r.range(30, 170), r.range(0.5, 1.3)); }
  }, 13), '--wear-img');
}

const svg = (vb: string, body: string, cls = '') => `<svg class="${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

let copies = 0;
/** SLICE is cut clean through by a pizza wheel; DESTRUCTION starts sound and ends as rubble. */
export function logotype(): string {
  const r = new Rng(4); let defs = '', red = '', green = '', chips = ''; let uid = 0; const tag = `lg${copies++}-`; // ids must differ: clip paths inside a hidden copy clip to nothing
  const pts = (p: V2[]) => p.map(q => `${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
  const put = (d: string, tf: string, clip?: V2[]) => {
    let c = ''; if (clip) { const id = `${tag}${uid++}`; defs += `<clipPath id="${id}"><polygon points="${pts(clip)}"/></clipPath>`; c = ` clip-path="url(#${id})"`; }
    red += `<g transform="${tf}"><path d="${d}"${c}/></g>`; green += `<g transform="translate(7 8) ${tf}"><path d="${d}"${c}/></g>`;
  };
  // --- SLICE ---
  const k1 = 0.336, base1 = 252; const s1 = glyphPaths('SLICE', 6), w1 = s1[4].x + s1[4].w; const all = s1.map(g => g.d).join('');
  // the cut runs from lower left to upper right, in glyph units
  const n: V2 = [-0.16, -0.987], d0 = n[0] * w1 * 0.5 + n[1] * -345; const R = rectPoly(-80, -900, w1 + 160, 1100);
  const lo = clipHalf(R, -n[0], -n[1], -d0 - 13), hi = clipHalf(R, n[0], n[1], d0 - 13);
  put(all, `translate(0 ${base1}) scale(${k1})`, lo); put(all, `translate(-13 ${base1 - 1}) scale(${k1})`, hi);
  // --- the slice carrying OF ---
  const ox = 908, of = glyphPaths('OF', 4); const crust = 'M-94 -4C-98 -34 -70 -46 -48 -40C-30 -54 -8 -52 4 -44C20 -56 44 -52 52 -42C76 -50 98 -32 92 -4C96 14 82 22 66 18L-66 18C-84 22 -96 12 -94 -4Z';
  const tri = 'M-72 26L72 26C60 74 30 150 8 214C4 226 -6 226 -9 214C-30 150 -60 80 -72 26Z', drip = 'M30 128C44 128 40 160 41 176C42 190 28 190 28 176C28 160 22 130 30 128Z';
  green += `<g transform="translate(${ox + 7} 54) rotate(7)"><path d="${crust}"/><path d="${tri}"/><path d="${drip}"/></g>`;
  const slice = `<g transform="translate(${ox} 46) rotate(7)"><path d="${crust}" fill="#f3e7c9"/><path d="${crust}" fill="none" stroke="#a92617" stroke-width="7"/><path d="${tri}" fill="#a92617"/><path d="${drip}" fill="#a92617"/><path d="M-56 -22Q-40 -30 -24 -24M10 -26Q30 -34 46 -24M-10 -8Q6 -14 22 -8" stroke="#a92617" stroke-width="5" fill="none" stroke-linecap="round"/>
    <g transform="translate(${-(of[1].x + of[1].w) * 0.0575 + 4} 104) scale(.115)" fill="#f3e7c9">${of.map(g => `<path d="${g.d}"/>`).join('')}</g><circle cx="-13" cy="136" r="12" fill="#f3e7c9"/><circle cx="12" cy="166" r="9" fill="#f3e7c9"/><circle cx="-3" cy="191" r="5" fill="#f3e7c9"/></g>`;
  // --- DESTRUCTION ---
  const k2 = 0.1665, base2 = 424, s2 = glyphPaths('DESTRUCTION', 8);
  s2.forEach((g, i) => {
    const f = Math.max(0, (i - 4) / 6); let parts: V2[][] = [rectPoly(g.x - 30, -780, g.w + 60, 840)];
    const cuts = i < 4 ? 0 : i < 8 ? 1 : 2;
    for (let c = 0; c < cuts; c++) { const next: V2[][] = []; for (const p of parts) { const o = polyCentroid(p), a = r.range(-0.9, 0.9) + (c % 2 ? 1.5 : 0.1), nx = Math.cos(a), ny = Math.sin(a), dd = nx * (o[0] + r.range(-60, 60)) + ny * (o[1] + r.range(-90, 90)); const A = clipHalf(p, nx, ny, dd), B = clipHalf(p, -nx, -ny, -dd); if (A.length) next.push(A); if (B.length) next.push(B); } parts = next; }
    for (const p of parts) {
      const o = polyCentroid(p), away = f * f; const dx = (o[0] - g.x - g.w / 2) * 0.026 * f, dy = (o[1] + 360) * 0.035 * f + away * 34 + r.range(-5, 9) * away, rot = (i % 2 ? 1 : -0.7) * 7 * away + r.range(-4.5, 4.5) * f;
      put(g.d, `translate(${dx.toFixed(1)} ${(base2 + dy).toFixed(1)}) scale(${k2}) rotate(${rot.toFixed(1)} ${o[0].toFixed(0)} ${o[1].toFixed(0)})`, cuts ? p : undefined);
    }
  });
  for (let i = 0; i < 46; i++) { const t = Math.sqrt(r.next()), x = 600 + t * 400 + r.range(-10, 10), y = 446 + 26 * (x - 600) / 400 + r.range(-4, 26), s = r.range(2.5, 9) * (0.5 + t * 0.6), a = r.range(0, 6.28); const q: V2[] = []; const m = r.int(3, 5); for (let j = 0; j < m; j++) { const b = a + j / m * 6.283 + r.range(-0.3, 0.3); q.push([x + Math.cos(b) * s * r.range(0.7, 1.3), y + Math.sin(b) * s * r.range(0.6, 1)]); } chips += `<polygon points="${pts(q)}" fill="${i % 3 ? '#a92617' : '#1c4a33'}"/>`; }
  return svg('-22 -18 1052 526', `<defs>${defs}</defs><g fill="#1c4a33">${green}</g><g fill="#a92617">${red}</g>${slice}${chips}`, 'logo');
}

/** Eight-slice pizza seen from above; slices are separate groups so that they can disappear one by one. */
export function pizza(slices = 8): string {
  let s = '<circle r="50" fill="#d9b98a"/><circle r="50" fill="none" stroke="#8a5a26" stroke-width="1.5"/>'; const r = new Rng(9);
  for (let i = 0; i < slices; i++) {
    const a = i / slices * 6.2832 - 1.5708, b = a + 6.2832 / slices, p = (R: number, t: number) => `${(Math.cos(t) * R).toFixed(1)} ${(Math.sin(t) * R).toFixed(1)}`; let top = '';
    for (let k = 0; k < 2; k++) { const R = k ? 17 + r.range(0, 4) : 31 + r.range(-2, 2), t = a + (b - a) * r.range(0.35, 0.65); top += `<circle cx="${(Math.cos(t) * R).toFixed(1)}" cy="${(Math.sin(t) * R).toFixed(1)}" r="${k ? 4 : 5.4}" fill="#a92617" stroke="#7d1a0f" stroke-width="1"/>`; }
    const t = a + (b - a) * 0.8; top += `<ellipse cx="${(Math.cos(t) * 24).toFixed(1)}" cy="${(Math.sin(t) * 24).toFixed(1)}" rx="3.6" ry="1.8" fill="#1c4a33" transform="rotate(${r.int(0, 180)} ${(Math.cos(t) * 24).toFixed(1)} ${(Math.sin(t) * 24).toFixed(1)})"/>`;
    s += `<g class="sl"><path d="M0 0L${p(46, a)}A46 46 0 0 1 ${p(46, b)}Z" fill="#b8762e"/><path d="M0 0L${p(39, a)}A39 39 0 0 1 ${p(39, b)}Z" fill="#efc255"/>${top}<path d="M0 0L${p(46, a)}M0 0L${p(46, b)}" stroke="#7a4a1c" stroke-width="1.6"/></g>`;
  }
  return svg('-52 -52 104 104', s, 'pizza');
}

/** The delivery car from the side, facing right, with a roof sign. */
export const CAR_PATH = 'M6 41C4 30 8 25 17 23L27 21C33 9 40 5 52 5L74 5C86 5 93 11 101 21L116 24C124 26 127 31 126 41C126 44 124 45 121 45L112 45A11 11 0 0 0 90 45L42 45A11 11 0 0 0 20 45L10 45C7 45 6 44 6 41Z';
/** The armoured delivery vehicle, facing right. */
const TANK_PATH = 'M4 34L8 25L38 24L42 9L48 7L51 -3L69 -3L72 7L80 8L85 13L129 12L129 17L86 18L89 24L117 25L128 34L121 48L110 53L22 53L10 48Z';
export const tank = () => svg('0 -8 132 66', `<defs><clipPath id="carfill"><rect class="lvl" x="0" y="-8" width="132" height="70"/></clipPath></defs><g class="ghost"><path d="${TANK_PATH}"/></g><g class="ink" clip-path="url(#carfill)"><path d="${TANK_PATH}"/></g>${[24, 41, 58, 75, 92, 109].map(x => `<circle class="glass" cx="${x}" cy="43" r="6.2"/>`).join('')}<path class="glass" d="M53 0L67 0L61 6L59 6Z"/>`, 'car');
export const car = () => svg('0 -8 132 66', `<defs><clipPath id="carfill"><rect class="lvl" x="0" y="-8" width="132" height="70"/></clipPath></defs><g class="ghost"><path d="${CAR_PATH}"/><path d="M50 4L54 -6L78 -6L74 4Z"/><circle cx="31" cy="46" r="8.5"/><circle cx="101" cy="46" r="8.5"/></g>
  <g class="ink" clip-path="url(#carfill)"><path d="${CAR_PATH}"/><path d="M50 4L54 -6L78 -6L74 4Z"/><circle cx="31" cy="46" r="8.5"/><circle cx="101" cy="46" r="8.5"/></g><path class="glass" d="M34 20C38 12 43 10 50 10L58 10L58 20ZM63 10L73 10C81 10 86 14 91 20L63 20Z"/><g class="cracks"><path d="M12 30L22 34L18 39L30 37"/><path d="M70 6L66 14L74 18L69 26L78 33"/><path d="M118 26L108 31L113 37L100 35L95 41"/><path d="M44 22L50 29L43 34L52 41"/></g>`, 'car');

/** A run of bars that looks like a barcode. */
export const barcode = (seed: number) => { const r = new Rng(seed); let s = '', x = 0; while (x < 200) { const w = r.pick([1, 1, 2, 3]); s += `<rect x="${x}" width="${w}" height="30"/>`; x += w + r.pick([1, 1, 2, 3]); } return svg('0 0 202 30', s, 'barcode').replace('<svg', '<svg preserveAspectRatio="none"'); };
