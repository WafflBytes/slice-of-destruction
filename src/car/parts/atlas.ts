/** One shared canvas atlas for all vehicle artwork: livery, sign faces, plates, lenses, gauges, tyre lettering, pizza boxes. */
import * as THREE from 'three';
import type { V2 } from '../../core/math.ts';
import { Rng } from '../../core/math.ts';

const S = 2048;
export interface Region { x: number; y: number; w: number; h: number }
export const REG = {
  sideL: { x: 0, y: 0, w: 2048, h: 480 }, sideR: { x: 0, y: 480, w: 2048, h: 480 },
  sign: { x: 0, y: 960, w: 1024, h: 560 }, hood: { x: 1024, y: 960, w: 600, h: 560 }, box: { x: 1628, y: 964, w: 392, h: 392 },
  tyre: { x: 0, y: 1524, w: 1024, h: 96 }, tail: { x: 0, y: 1632, w: 384, h: 256 }, gauges: { x: 392, y: 1632, w: 512, h: 200 }, flute: { x: 912, y: 1632, w: 256, h: 256 },
  lamp: { x: 1180, y: 1892, w: 420, h: 140 }, sticker: { x: 1180, y: 1640, w: 420, h: 100 }, script: { x: 1180, y: 1750, w: 420, h: 130 }, boxSide: { x: 1628, y: 1362, w: 392, h: 48 },
  plate0: { x: 1628, y: 1420, w: 196, h: 98 }, plate1: { x: 1828, y: 1420, w: 196, h: 98 }, plate2: { x: 1628, y: 1522, w: 196, h: 98 }, plate3: { x: 1828, y: 1522, w: 196, h: 98 }, plate4: { x: 1628, y: 1624, w: 196, h: 98 }, plate5: { x: 1828, y: 1624, w: 196, h: 98 },
} satisfies Record<string, Region>;
/** The tank borrows the space of the car's side artwork: only one of the two is ever driven in a town. See tankLivery(). */
export const TREG = {
  hullL: { x: 0, y: 0, w: 2048, h: 176 }, hullR: { x: 0, y: 176, w: 2048, h: 176 }, turL: { x: 0, y: 352, w: 1000, h: 300 }, turR: { x: 1000, y: 352, w: 1000, h: 300 },
  pizza: { x: 0, y: 656, w: 300, h: 300 }, front: { x: 304, y: 656, w: 860, h: 130 }, rear: { x: 304, y: 790, w: 860, h: 164 }, check: { x: 1168, y: 656, w: 832, h: 104 }, wood: { x: 1168, y: 764, w: 832, h: 190 },
} satisfies Record<string, Region>;
/** Fraction (0..1, y down) inside a region to uv. */
export const ruv = (r: Region, fx: number, fy: number): V2 => [(r.x + 1 + fx * (r.w - 2)) / S, 1 - (r.y + 1 + fy * (r.h - 2)) / S];

export const RED = '#9e0c05', CREAM = '#f3e4c4', TOMATO = 0x9e0c05;
/** Side artwork covers this rectangle of the car, metres. */
export const SIDE = { z0: -2.0, z1: 2.08, y0: 0.1, y1: 1.0254 };
const DISPLAY = `"Cooper Black","Arial Rounded MT Bold","Arial Black",Impact,sans-serif`;

export function drawSlice(c: CanvasRenderingContext2D, x: number, y: number, s: number, rot: number, outline = true) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s); c.lineJoin = 'round';
  const body = () => { c.beginPath(); c.moveTo(-0.46, -0.36); c.quadraticCurveTo(0, -0.56, 0.46, -0.36); c.lineTo(0.05, 0.56); c.quadraticCurveTo(0, 0.63, -0.05, 0.56); c.closePath(); };
  if (outline) { body(); c.lineWidth = 0.17; c.strokeStyle = '#3a130b'; c.stroke(); c.lineWidth = 0.12; c.strokeStyle = '#fff6df'; c.stroke(); }
  body(); c.fillStyle = '#f7bd3c'; c.fill(); c.save(); body(); c.clip();
  const g = c.createLinearGradient(-0.4, 0, 0.4, 0); g.addColorStop(0, 'rgba(255,225,130,.55)'); g.addColorStop(1, 'rgba(205,110,20,.35)'); c.fillStyle = g; c.fillRect(-1, -1, 2, 2);
  for (const [px, py, r] of [[-0.17, -0.17, 0.115], [0.16, -0.12, 0.12], [-0.02, 0.14, 0.11], [0.33, -0.3, 0.08], [0.06, 0.4, 0.055]]) { c.beginPath(); c.arc(px, py + 0.012, r, 0, 7); c.fillStyle = '#8c2413'; c.fill(); c.beginPath(); c.arc(px, py, r * 0.93, 0, 7); c.fillStyle = '#c63a22'; c.fill(); c.beginPath(); c.arc(px - r * 0.25, py - r * 0.3, r * 0.42, 0, 7); c.fillStyle = 'rgba(255,150,100,.45)'; c.fill(); }
  c.fillStyle = '#3f7d2c'; for (const [px, py, a] of [[0.02, -0.27, 0.6], [-0.12, 0.05, 2], [0.13, 0.12, 1], [-0.3, -0.27, 0.2]]) { c.save(); c.translate(px, py); c.rotate(a); c.beginPath(); c.ellipse(0, 0, 0.055, 0.022, 0, 0, 7); c.fill(); c.restore(); }
  c.restore();
  // crust and drips
  c.beginPath(); c.moveTo(-0.5, -0.3); c.quadraticCurveTo(0, -0.51, 0.5, -0.3); c.quadraticCurveTo(0.58, -0.42, 0.47, -0.47); c.quadraticCurveTo(0, -0.7, -0.47, -0.47); c.quadraticCurveTo(-0.58, -0.42, -0.5, -0.3); c.fillStyle = '#c9782c'; c.fill();
  c.beginPath(); c.moveTo(-0.45, -0.42); c.quadraticCurveTo(0, -0.63, 0.45, -0.42); c.lineWidth = 0.045; c.strokeStyle = '#efb262'; c.lineCap = 'round'; c.stroke();
  c.restore();
}

function side(c: CanvasRenderingContext2D, r: Region, left: boolean) {
  const K = r.w / (SIDE.z1 - SIDE.z0); c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.fillStyle = RED; c.fillRect(r.x, r.y, r.w, r.h);
  // work in metres: X to the right as seen by somebody standing beside the car, Y down from the top of the artwork
  c.translate(r.x, r.y); c.scale(K, K); const X = (z: number) => left ? SIDE.z1 - z : z - SIDE.z0, Y = (y: number) => SIDE.y1 - y, f = left ? 1 : -1;
  // cream coach band that sweeps up towards the tail, thin pinstripe below
  const band = (ya: number, yb: number, ha: number, hb: number, col: string) => { c.beginPath(); c.moveTo(X(2.1), Y(ya)); c.bezierCurveTo(X(0.9), Y(ya + 0.005), X(-0.9), Y(yb - 0.03), X(-2.02), Y(yb)); c.lineTo(X(-2.02), Y(yb - hb)); c.bezierCurveTo(X(-0.9), Y(yb - 0.03 - hb), X(0.9), Y(ya + 0.005 - ha), X(2.1), Y(ya - ha)); c.closePath(); c.fillStyle = col; c.fill(); };
  band(0.735, 0.775, 0.012, 0.15, CREAM); band(0.7, 0.605, 0.01, 0.018, '#f0b429');
  // door roundel
  const dx = X(0.17), dy = Y(0.655); c.beginPath(); c.arc(dx, dy, 0.215, 0, 7); c.fillStyle = '#2b0d08'; c.fill(); c.beginPath(); c.arc(dx, dy, 0.207, 0, 7); c.fillStyle = CREAM; c.fill(); c.beginPath(); c.arc(dx, dy, 0.192, 0, 7); c.lineWidth = 0.006; c.strokeStyle = RED; c.stroke();
  c.save(); c.beginPath(); c.arc(dx, dy, 0.182, 0, 7); c.clip(); c.fillStyle = '#e9d2a0'; for (let i = 0; i < 24; i += 2) { c.beginPath(); c.moveTo(dx, dy); c.arc(dx, dy, 0.3, i * Math.PI / 12, (i + 1) * Math.PI / 12); c.fill(); } c.restore();
  drawSlice(c, dx, dy - 0.028, 0.265, 0.32 * f, true);
  // SLICE wordmark ribbon over the roundel
  const font = (px: number, st = '') => { c.font = `${st} ${px * 100}px ${DISPLAY}`; };
  const text = (t: string, x: number, y: number, h: number, fill: string, stroke = '', sw = 0, st = '') => { c.save(); c.translate(x, y); c.scale(0.01, 0.01); font(h, st); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; if (stroke) { c.lineWidth = sw * 100; c.strokeStyle = stroke; c.strokeText(t, 0, 0); } c.fillStyle = fill; c.fillText(t, 0, 0); c.restore(); };
  c.save(); c.translate(dx, dy + 0.1); c.rotate(-0.07); text('SLICE', 0, 0, 0.125, '#fff3d6', '#2b0d08', 0.05); text('SLICE', 0, 0, 0.125, '#c9210f', '#fff3d6', 0.022); c.restore();
  // rear quarter: phone number and promise
  text('555-0142', X(-1.08), Y(0.716), 0.066, RED, '', 0, 'italic'); text('HOT IN 30 OR IT’S ON US', X(-1.09), Y(0.668), 0.026, '#5b1a10', '', 0, 'bold');
  // fuel flap line on the right-hand side
  if (!left) { c.beginPath(); c.arc(X(-1.02), Y(0.865), 0.055, 0, 7); c.lineWidth = 0.005; c.strokeStyle = 'rgba(30,5,3,.85)'; c.stroke(); }
  c.restore();
}

function build(): HTMLCanvasElement {
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d')!; const rng = new Rng(77);
  side(c, REG.sideL, true); side(c, REG.sideR, false);
  { // illuminated sign face: triangle with crust along the base
    const r = REG.sign; c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.translate(r.x, r.y);
    const g = c.createRadialGradient(512, 330, 40, 512, 330, 560); g.addColorStop(0, '#ffe9a6'); g.addColorStop(0.6, '#ffc64a'); g.addColorStop(1, '#f29a22'); c.fillStyle = g; c.fillRect(0, 0, r.w, r.h);
    for (let i = 0; i < 70; i++) { c.beginPath(); c.ellipse(rng.range(60, 960), rng.range(20, 440), rng.range(6, 34), rng.range(5, 20), rng.range(0, 3), 0, 7); c.fillStyle = rng.chance(0.5) ? 'rgba(255,240,190,.35)' : 'rgba(222,120,20,.22)'; c.fill(); }
    const pep = (x: number, y: number, q: number) => { c.beginPath(); c.arc(x, y + 5, q, 0, 7); c.fillStyle = '#7f1c0d'; c.fill(); c.beginPath(); c.arc(x, y, q * 0.95, 0, 7); c.fillStyle = '#c92f18'; c.fill(); c.beginPath(); c.arc(x - q * 0.2, y - q * 0.25, q * 0.5, 0, 7); c.fillStyle = 'rgba(255,140,90,.4)'; c.fill(); };
    pep(505, 118, 46); pep(425, 215, 34); pep(610, 208, 40); pep(196, 262, 36); pep(842, 266, 34); pep(120, 440, 40); pep(905, 445, 40); 
    c.fillStyle = '#3f8a2e'; for (const [x, y, a] of [[545, 190, 0.5], [350, 300, 2], [690, 300, 1.1], [470, 60, 1.4]]) { c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.ellipse(0, 0, 26, 11, 0, 0, 7); c.fill(); c.restore(); }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.translate(512, 352); c.font = `190px ${DISPLAY}`; const m = c.measureText('SLICE').width; c.scale(620 / m, 1);
    c.lineWidth = 44; c.strokeStyle = '#4a0f06'; c.strokeText('SLICE', 0, 6); c.lineWidth = 26; c.strokeStyle = '#fff8e2'; c.strokeText('SLICE', 0, 0); c.fillStyle = '#cf1d0c'; c.fillText('SLICE', 0, 0); c.restore();
  }
  { const r = REG.hood; c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.fillStyle = RED; c.fillRect(r.x, r.y, r.w, r.h); c.fillStyle = CREAM; c.fillRect(r.x + 60, r.y, 130, r.h); c.fillRect(r.x + 410, r.y, 130, r.h); c.fillStyle = '#f0b429'; for (const x of [42, 198, 392, 548]) c.fillRect(r.x + x, r.y, 10, r.h); c.restore(); }
  { // pizza box lid
    const r = REG.box; c.save(); c.translate(r.x, r.y); c.fillStyle = '#e9dcc0'; c.fillRect(0, 0, r.w, r.h); c.strokeStyle = '#b3200f'; c.lineWidth = 10; c.strokeRect(16, 16, r.w - 32, r.h - 32); c.lineWidth = 3; c.strokeRect(28, 28, r.w - 56, r.h - 56);
    c.beginPath(); c.arc(196, 178, 118, 0, 7); c.fillStyle = '#b3200f'; c.fill(); drawSlice(c, 196, 172, 170, 0.3); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `64px ${DISPLAY}`; c.fillStyle = '#b3200f'; c.fillText('SLICE', 196, 328); c.font = 'bold 15px Arial'; c.fillText('CAUTION: DRIVER MAY ENTER THROUGH WALL', 196, 364, 330); c.restore();
    const b = REG.boxSide; c.fillStyle = '#d9c8a4'; c.fillRect(b.x, b.y, b.w, b.h); c.fillStyle = '#b3200f'; c.fillRect(b.x, b.y + 32, b.w, 5); c.font = `24px ${DISPLAY}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SLICE   ·   PIZZA   ·   SLICE', b.x + b.w / 2, b.y + 17); c.fillStyle = 'rgba(80,50,20,.5)'; c.fillRect(b.x, b.y, b.w, 2);
  }
  { const r = REG.tyre; c.fillStyle = '#1b1b1c'; c.fillRect(r.x, r.y, r.w, r.h); c.fillStyle = '#232324'; for (let i = 0; i < 128; i++) c.fillRect(r.x + i * 8, r.y + 78, 4, 12); c.fillStyle = '#77756e'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.save(); c.translate(r.x + 270, r.y + 42); c.scale(1.5, 1); c.font = 'bold 40px Arial'; c.fillText('FORNO 60', 0, 0); c.restore(); c.save(); c.translate(r.x + 770, r.y + 42); c.scale(1.5, 1); c.font = 'bold 24px Arial'; c.fillStyle = '#4c4b47'; c.fillText('185/55 R15  RADIAL', 0, 0); c.restore(); }
  { // tail lamp: ribbed lens; amber on top, red in the middle, clear reverse lamp at the bottom
    const r = REG.tail; const bands: [string, number, number][] = [['#c4570a', 0, 0.3], ['#a80d0a', 0.3, 0.72], ['#d9d6cf', 0.72, 1]]; for (const [col, a, b] of bands) { c.fillStyle = col; c.fillRect(r.x, r.y + a * r.h, r.w, (b - a) * r.h); }
    for (let i = 0; i < r.w; i += 12) { const g = c.createLinearGradient(r.x + i, 0, r.x + i + 12, 0); g.addColorStop(0, 'rgba(0,0,0,.38)'); g.addColorStop(0.45, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(0,0,0,.3)'); c.fillStyle = g; c.fillRect(r.x + i, r.y, 12, r.h); }
    c.fillStyle = 'rgba(15,2,2,.85)'; for (const y of [0.3, 0.72]) c.fillRect(r.x, r.y + y * r.h - 3, r.w, 6); }
  { const r = REG.gauges; c.fillStyle = '#0c0c0d'; c.fillRect(r.x, r.y, r.w, r.h); const dial = (x: number, y: number, q: number, n: number, a: number) => { c.save(); c.translate(r.x + x, r.y + y); c.beginPath(); c.arc(0, 0, q, 0, 7); c.fillStyle = '#17181a'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#8d8d88'; c.stroke(); for (let i = 0; i <= n; i++) { const t = 2.3 + i / n * 4.8; c.beginPath(); c.moveTo(Math.cos(t) * q * 0.9, Math.sin(t) * q * 0.9); c.lineTo(Math.cos(t) * q * (i % 2 ? 0.8 : 0.72), Math.sin(t) * q * (i % 2 ? 0.8 : 0.72)); c.lineWidth = 3; c.strokeStyle = i > n * 0.8 ? '#ff4a2a' : '#f2e9d2'; c.stroke(); } c.rotate(a); c.fillStyle = '#ff6a2a'; c.fillRect(-6, -3, q * 0.8, 6); c.beginPath(); c.arc(0, 0, 9, 0, 7); c.fillStyle = '#333'; c.fill(); c.restore(); }; dial(150, 104, 84, 16, 3.6); dial(350, 104, 84, 14, 4.4); dial(250, 50, 32, 6, 5); dial(470, 70, 34, 6, 4); }
  { const r = REG.flute; c.fillStyle = '#c9cdd1'; c.fillRect(r.x, r.y, r.w, r.h); for (let i = 0; i < 16; i++) { const g = c.createLinearGradient(r.x + i * 16, 0, r.x + i * 16 + 16, 0); g.addColorStop(0, '#5d6267'); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, '#73787d'); c.fillStyle = g; c.fillRect(r.x + i * 16, r.y, 16, r.h); } c.fillStyle = 'rgba(40,44,50,.35)'; for (let j = 1; j < 5; j++) c.fillRect(r.x, r.y + j * 51, r.w, 4); }
  { // modern lamp unit: dark housing, two projector bowls, amber corner
    const r = REG.lamp; c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.fillStyle = '#34383b'; c.fillRect(r.x, r.y, r.w, r.h); const bowl = (x: number, y: number, q: number) => { c.beginPath(); c.arc(r.x + x, r.y + y, q, 0, 7); c.fillStyle = '#26292b'; c.fill(); const g = c.createRadialGradient(r.x + x - q * 0.2, r.y + y - q * 0.25, 2, r.x + x, r.y + y, q * 0.92); g.addColorStop(0, '#d8dcdf'); g.addColorStop(0.25, '#5b6165'); g.addColorStop(0.55, '#a9afb3'); g.addColorStop(0.85, '#4a5054'); g.addColorStop(1, '#8b9195'); c.beginPath(); c.arc(r.x + x, r.y + y, q * 0.9, 0, 7); c.fillStyle = g; c.fill(); }; c.fillStyle = '#24272a'; c.fillRect(r.x, r.y + 104, r.w, 40); bowl(100, 68, 60); bowl(236, 70, 62); c.fillStyle = '#c56a14'; c.beginPath(); c.moveTo(r.x + 318, r.y); c.lineTo(r.x + 420, r.y); c.lineTo(r.x + 420, r.y + 140); c.lineTo(r.x + 340, r.y + 140); c.fill(); c.fillStyle = 'rgba(255,220,150,.35)'; for (let i = 324; i < 420; i += 12) c.fillRect(r.x + i, r.y, 5, 140); c.restore(); }
  { const r = REG.sticker; c.fillStyle = '#f7f2e2'; c.fillRect(r.x, r.y, r.w, r.h); c.strokeStyle = '#1c1c1c'; c.lineWidth = 5; c.strokeRect(r.x + 5, r.y + 5, r.w - 10, r.h - 10); c.fillStyle = '#1c1c1c'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 36px Arial'; c.fillText('HOW’S MY DRIVING?', r.x + r.w / 2, r.y + 36, 390); c.fillStyle = '#b3200f'; c.font = 'bold 30px Arial'; c.fillText('PLEASE DON’T CALL', r.x + r.w / 2, r.y + 72, 390); }
  { const r = REG.script; c.fillStyle = RED; c.fillRect(r.x - 8, r.y - 6, r.w + 16, r.h + 14); c.fillStyle = CREAM; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `104px ${DISPLAY}`; c.fillText('SLICE', r.x + r.w / 2, r.y + 68, 400); }
  const plates: [string, string, string, string][] = [['PIZZA 1', '#f6f1e0', '#7c170c', 'THE CRUSTY STATE'], ['4KR 829', '#eef2f3', '#1d3b6b', 'SUNNY VALLEY'], ['BXN 517', '#f4efd9', '#23563a', 'SUNNY VALLEY'], ['7TQ 046', '#eef2f3', '#1d3b6b', 'SUNNY VALLEY'], ['LUV 2BQ', '#f3e3c8', '#7a3c10', 'SUNNY VALLEY'], ['HNK 390', '#eef2f3', '#1d3b6b', 'SUNNY VALLEY']];
  plates.forEach(([t, bg, fg, st], i) => { const r = (REG as Record<string, Region>)['plate' + i]; c.fillStyle = bg; c.fillRect(r.x, r.y, r.w, r.h); c.strokeStyle = fg; c.lineWidth = 3; c.strokeRect(r.x + 5, r.y + 5, r.w - 10, r.h - 10); c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = 'bold 48px "Arial Narrow",Arial'; c.fillText(t, r.x + r.w / 2, r.y + 56, 176); c.font = 'bold 13px Arial'; c.fillText(st, r.x + r.w / 2, r.y + 20, 170); });
  c.clearRect(S - 16, S - 16, 16, 16); return cv;
}
let tex: THREE.Texture | null = null;
export function carAtlas(): THREE.Texture {
  if (tex) return tex; const t = new THREE.CanvasTexture(build()); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.premultiplyAlpha = false; return tex = t;
}

/** Repaint the shared atlas for the armoured delivery vehicle. */
export function tankLivery() {
  const t = carAtlas(), cv = t.image as HTMLCanvasElement, c = cv.getContext('2d')!; const GOLD = '#f0b429', INK = '#2b0d08';
  const into = (r: Region, f: (w: number, h: number) => void) => { c.save(); c.beginPath(); c.rect(r.x, r.y, r.w, r.h); c.clip(); c.translate(r.x, r.y); f(r.w, r.h); c.restore(); };
  const text = (s: string, x: number, y: number, px: number, fill: string, stroke = '', sw = 0, w?: number, al: CanvasTextAlign = 'center') => { c.font = `${px}px ${DISPLAY}`; c.textAlign = al; c.textBaseline = 'middle'; c.lineJoin = 'round'; if (stroke) { c.lineWidth = sw; c.strokeStyle = stroke; c.strokeText(s, x, y, w); } c.fillStyle = fill; c.fillText(s, x, y, w); };
  const checks = (x: number, y: number, w: number, h: number, q: number) => { c.fillStyle = CREAM; c.fillRect(x, y, w, h); c.fillStyle = RED; for (let j = 0; j * q < h; j++) for (let i = j % 2; i * q < w; i += 2) c.fillRect(x + i * q, y + j * q, Math.min(q, w - i * q), Math.min(q, h - j * q)); };
  for (const r of [TREG.hullL, TREG.hullR]) into(r, (w, h) => {
    c.fillStyle = RED; c.fillRect(0, 0, w, h); c.fillStyle = CREAM; c.fillRect(0, 26, w, h - 62); c.fillStyle = GOLD; c.fillRect(0, 18, w, 5); c.fillRect(0, h - 33, w, 5); checks(0, 26, 176, h - 62, 38); checks(w - 176, 26, 176, h - 62, 38);
    text('WE DELIVER. THROUGH THINGS.', w / 2 - 210, 85, 76, '#b3170a', '', 0, 1060); drawSlice(c, 1480, 88, 92, 0.35); text('555-0142', 1690, 85, 72, INK, '', 0, 300); });
  for (const r of [TREG.turL, TREG.turR]) into(r, (w, h) => {
    c.fillStyle = RED; c.fillRect(0, 0, w, h); c.fillStyle = CREAM; c.fillRect(0, h - 64, w, 44); c.fillStyle = GOLD; c.fillRect(0, h - 74, w, 6);
    c.beginPath(); c.arc(w / 2, h / 2, 142, 0, 7); c.fillStyle = INK; c.fill(); c.beginPath(); c.arc(w / 2, h / 2, 135, 0, 7); c.fillStyle = CREAM; c.fill(); drawSlice(c, w / 2, h / 2 - 34, 150, 0.3); text('SLICE', w / 2, h / 2 + 52, 124, '#c9210f', INK, 26, 470); text('SLICE', w / 2, h / 2 + 52, 124, '#c9210f', '#fff3d6', 13, 470); });
  into(TREG.pizza, w => { // road wheels
    const m = w / 2, disc = (r: number, f: string) => { c.beginPath(); c.arc(m, m, r, 0, 7); c.fillStyle = f; c.fill(); }; c.fillStyle = '#c9782c'; c.fillRect(0, 0, w, w); disc(141, '#a62a14'); disc(133, '#f3b63a'); const g = c.createRadialGradient(m, m, 10, m, m, 135); g.addColorStop(0, 'rgba(255,232,150,.7)'); g.addColorStop(1, 'rgba(200,95,15,.45)'); disc(133, '#f3b63a'); c.fillStyle = g; c.beginPath(); c.arc(m, m, 133, 0, 7); c.fill();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.26, x = m + Math.cos(a) * 92, y = m + Math.sin(a) * 92; c.beginPath(); c.arc(x, y + 3, 25, 0, 7); c.fillStyle = '#7f1c0d'; c.fill(); c.beginPath(); c.arc(x, y, 24, 0, 7); c.fillStyle = '#c92f18'; c.fill(); c.save(); c.translate(m + Math.cos(a + 0.5) * 80, m + Math.sin(a + 0.5) * 80); c.rotate(a * 3); c.beginPath(); c.ellipse(0, 0, 15, 6, 0, 0, 7); c.fillStyle = '#3f7d2c'; c.fill(); c.restore(); }
    c.strokeStyle = 'rgba(110,35,8,.8)'; c.lineWidth = 5; for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 - 0.26; c.beginPath(); c.moveTo(m - Math.cos(a) * 138, m - Math.sin(a) * 138); c.lineTo(m + Math.cos(a) * 138, m + Math.sin(a) * 138); c.stroke(); } });
  into(TREG.front, (w, h) => { c.fillStyle = CREAM; c.fillRect(0, 0, w, h); c.fillStyle = GOLD; c.fillRect(0, 6, w, 6); c.fillRect(0, h - 12, w, 6); text('HOT, FRESH & ARMOURED', w / 2, h / 2 + 4, 66, '#b3170a', '', 0, w - 50); });
  into(TREG.rear, (w, h) => { c.fillStyle = '#f7f2e2'; c.fillRect(0, 0, w, h); c.strokeStyle = '#1c1c1c'; c.lineWidth = 8; c.strokeRect(8, 8, w - 16, h - 16); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#1c1c1c'; c.font = 'bold 66px Arial'; c.fillText('HOW’S MY AIM?', w / 2, 56, w - 60); c.fillStyle = '#b3200f'; c.font = 'bold 46px Arial'; c.fillText('TIPS WELCOME. STAY BACK 30 HOUSES.', w / 2, 116, w - 50); });
  into(TREG.check, (w, h) => checks(0, 0, w, h, 52)); into(TREG.wood, (w, h) => { c.fillStyle = RED; c.fillRect(0, 0, w, h); c.fillStyle = CREAM; for (const x of [0.2, 0.68]) c.fillRect(w * x, 0, w * 0.12, h); c.fillStyle = GOLD; for (const x of [0.18, 0.335, 0.66, 0.815]) c.fillRect(w * x, 0, 7, h); });
  t.needsUpdate = true;
}

/** Laminated/tempered crack pattern: r = crack lines, g = crazed frost. Tiles are 1 pane wide. */
let ck: THREE.Texture | null = null;
export function crackTexture(): THREE.Texture {
  if (ck) return ck; const N = 1024, cv = document.createElement('canvas'); cv.width = cv.height = N; const c = cv.getContext('2d')!; const r = new Rng(5); c.fillStyle = '#000'; c.fillRect(0, 0, N, N); c.globalCompositeOperation = 'lighter';
  const hub = (cx: number, cy: number, R: number, n: number) => {
    const rays: V2[][] = []; for (let i = 0; i < n; i++) { let a = i / n * Math.PI * 2 + r.range(-0.12, 0.12), d = 0; const p: V2[] = [[cx, cy]]; while (d < R) { d += r.range(0.05, 0.13) * R; a += r.range(-0.09, 0.09); p.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d]); } rays.push(p); }
    for (const p of rays) { for (let i = 1; i < p.length; i++) { c.beginPath(); c.moveTo(...p[i - 1]); c.lineTo(...p[i]); c.lineWidth = Math.max(1, 3.6 - i * 0.22); c.strokeStyle = `rgba(255,0,0,${Math.max(0.25, 1 - i * 0.055)})`; c.stroke(); } }
    for (let i = 0; i < n; i++) { const a = rays[i], b = rays[(i + 1) % n]; for (let k = 1; k < 11; k++) if (r.chance(0.95 - k * 0.07)) { const A = a[Math.min(k, a.length - 1)], B = b[Math.min(k, b.length - 1)]; c.beginPath(); c.moveTo(...A); c.lineTo((A[0] + B[0]) / 2 + r.range(-5, 5), (A[1] + B[1]) / 2 + r.range(-5, 5)); c.lineTo(...B); c.lineWidth = 1.7; c.strokeStyle = 'rgba(255,0,0,.75)'; c.stroke(); if (k < 4 && r.chance(0.6)) { c.beginPath(); c.moveTo(...a[k - 1]); c.lineTo(...A); c.lineTo(...B); c.fillStyle = `rgba(0,${r.int(60, 200)},0,1)`; c.fill(); } } }
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.12); g.addColorStop(0, 'rgba(255,255,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  };
  hub(500, 520, 760, 26); hub(300, 260, 330, 15); const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 4; return ck = t;
}
