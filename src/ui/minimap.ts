/** Round street plan. The town is printed once onto an off-screen sheet; each frame that sheet is turned under the car. */
import { BLOCK_D, BLOCK_W, COLS, DRIVE_W, DRIVE_X, LOT_D, LOT_W, PARK, PIZZERIA, ROAD_W, ROWS, TOWN_D, TOWN_W, WALK, VERGE, colX, houses, lotToWorld, lots, roads, rowZ, type Lot } from '../world/layout.ts';
import { Rng } from '../core/math.ts';

const S = 5, M = 60; // sheet pixels per metre, margin in metres
const wx = (x: number) => (x + TOWN_W / 2 + M) * S, wz = (z: number) => (z + TOWN_D / 2 + M) * S;
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;

export interface MapView { x: number; z: number; yaw: number; speed: number; target: { x: number; z: number } | null; people: { x: number; z: number }[]; destroyed: { x: number; z: number; d: number }[]; lost: { x: number; z: number }[] }

export class Minimap {
  readonly canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D; private sheet = document.createElement('canvas'); private sg: CanvasRenderingContext2D;
  private size = 0; private range = 62; private last = ''; private level = new Map<number, number>();
  constructor() { this.g = this.canvas.getContext('2d')!; this.sg = this.sheet.getContext('2d')!; this.printSheet(); }

  private printSheet() {
    const c = this.sheet, g = this.sg; c.width = (TOWN_W + M * 2) * S; c.height = (TOWN_D + M * 2) * S;
    const rect = (x0: number, z0: number, x1: number, z1: number, f: string) => { g.fillStyle = f; g.fillRect(wx(x0), wz(z0), (x1 - x0) * S, (z1 - z0) * S); };
    g.fillStyle = '#b9b88a'; g.fillRect(0, 0, c.width, c.height);
    const r = new Rng(5); g.fillStyle = 'rgba(28,74,51,.35)'; // trees beyond the edge
    for (let i = 0; i < 700; i++) { const x = r.range(-TOWN_W / 2 - M, TOWN_W / 2 + M), z = r.range(-TOWN_D / 2 - M, TOWN_D / 2 + M); if (Math.abs(x) < TOWN_W / 2 + 5 && Math.abs(z) < TOWN_D / 2 + 5) continue; g.beginPath(); g.arc(wx(x), wz(z), r.range(1.4, 3.2) * S, 0, 7); g.fill(); }
    rect(-TOWN_W / 2, -TOWN_D / 2, TOWN_W / 2, TOWN_D / 2, '#cfc79a');
    // sidewalks, then blocks, then streets
    const hw = ROAD_W / 2 + VERGE + WALK;
    for (const o of roads) { if (o.axis === 'x') rect(o.from - hw, o.at - hw, o.to + hw, o.at + hw, '#dfd6b4'); else rect(o.at - hw, o.from - hw, o.at + hw, o.to + hw, '#dfd6b4'); }
    for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) rect(colX(j) - BLOCK_W / 2, rowZ(i) - BLOCK_D / 2, colX(j) + BLOCK_W / 2, rowZ(i) + BLOCK_D / 2, '#c3c08f');
    const cas = 0.7; for (const p of [cas, 0]) for (const o of roads) { const w = ROAD_W / 2 + p; if (o.axis === 'x') rect(o.from - w, o.at - w, o.to + w, o.at + w, p ? '#6d5a40' : '#fbf5e2'); else rect(o.at - w, o.from - w, o.at + w, o.to + w, p ? '#6d5a40' : '#fbf5e2'); }
    g.strokeStyle = 'rgba(90,96,60,.5)'; g.lineWidth = 1.2; for (const l of lots) if (l.use === 'house') g.strokeRect(wx(l.x - LOT_W / 2), wz(l.z - LOT_D / 2), LOT_W * S, LOT_D * S);
    rect(PARK.x - PARK.w / 2, PARK.z - PARK.d / 2, PARK.x + PARK.w / 2, PARK.z + PARK.d / 2, '#9fae74'); g.fillStyle = 'rgba(28,74,51,.6)';
    for (let i = 0; i < 26; i++) { g.beginPath(); g.arc(wx(PARK.x + r.range(-36, 36)), wz(PARK.z + r.range(-12, 12)), r.range(1.2, 2.4) * S, 0, 7); g.fill(); }
    for (const l of lots) if (l.use === 'house') this.house(l, 0); else if (l.use === 'gas') { g.fillStyle = '#5a4a3a'; g.fillRect(wx(l.x - 8), wz(l.z - 6), 16 * S, 10 * S); }
    // pizzeria
    g.fillStyle = '#a92617'; g.fillRect(wx(PIZZERIA.x - 13), wz(PIZZERIA.z - 9), 26 * S, 14 * S); g.fillStyle = '#efc255'; g.beginPath(); g.arc(wx(PIZZERIA.x), wz(PIZZERIA.z - 2), 5.4 * S, 0, 7); g.fill(); g.strokeStyle = '#a92617'; g.lineWidth = 3; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4; g.beginPath(); g.moveTo(wx(PIZZERIA.x) - Math.cos(a) * 27, wz(PIZZERIA.z - 2) - Math.sin(a) * 27); g.lineTo(wx(PIZZERIA.x) + Math.cos(a) * 27, wz(PIZZERIA.z - 2) + Math.sin(a) * 27); g.stroke(); }
    // centre dashes
    g.strokeStyle = 'rgba(109,90,64,.5)'; g.lineWidth = 1.6; g.setLineDash([14, 14]); for (const o of roads) { g.beginPath(); if (o.axis === 'x') { g.moveTo(wx(o.from), wz(o.at)); g.lineTo(wx(o.to), wz(o.at)); } else { g.moveTo(wx(o.at), wz(o.from)); g.lineTo(wx(o.at), wz(o.to)); } g.stroke(); } g.setLineDash([]);
  }
  private house(l: Lot, d: number) {
    const g = this.sg; g.save(); const [hx, hz] = lotToWorld(l, 0, 2); g.translate(wx(hx), wz(hz)); g.rotate(-l.yaw); g.scale(S, S);
    g.fillStyle = '#c3c08f'; g.fillRect(-8.4, -7, 16.8, 14); g.fillStyle = '#e6dcb8'; g.fillRect(DRIVE_X - DRIVE_W / 2, -6, DRIVE_W, LOT_D / 2 + 4);
    const col = d < 0.5 ? mix([44, 92, 66], [214, 150, 40], d * 2) : mix([214, 150, 40], [178, 40, 24], d * 2 - 1);
    if (d < 0.72) { g.fillStyle = col; g.fillRect(-7, -5.2, 14, 10.4); g.fillStyle = 'rgba(255,244,214,.24)'; g.fillRect(-7, -5.2, 14, 5.2); g.fillStyle = 'rgba(34,26,21,.55)'; g.fillRect(-7, -0.25, 14, 0.5); }
    if (d > 0.02) { // knocked-out bits, more as it gets worse
      const r = new Rng(l.id * 77 + 5), n = Math.round(4 + d * 26); for (let i = 0; i < n; i++) { const a = r.range(0, 3), s = r.range(0.7, 2.2); g.save(); g.translate(r.range(-7, 7), r.range(-5.4, 5.4)); g.rotate(a); g.fillStyle = d < 0.72 ? (i % 3 ? '#c3c08f' : '#7d1a0f') : (i % 3 ? col : '#5a2016'); g.fillRect(-s / 2, -s / 3, s, s * 0.66); g.restore(); }
    }
    g.restore();
  }
  resize(css: number) { const px = Math.round(css * Math.min(2, devicePixelRatio || 1)); if (px !== this.size && px > 0) { this.size = px; this.canvas.width = this.canvas.height = px; this.last = ''; } }

  draw(v: MapView, dt: number) {
    if (!this.size) return;
    let dirty = false;
    for (const h of v.destroyed) { let best: Lot | null = null, bd = 400; for (const l of houses) { const dd = (l.x - h.x) ** 2 + (l.z - h.z) ** 2; if (dd < bd) { bd = dd; best = l; } } if (!best) continue; const q = Math.round(Math.max(0, Math.min(1, h.d)) * 10); if (this.level.get(best.id) !== q && (q || this.level.has(best.id))) { this.level.set(best.id, q); this.house(best, q / 10); dirty = true; } }
    if (!v.destroyed.length && this.level.size) { for (const l of houses) if (this.level.has(l.id)) this.house(l, 0); this.level.clear(); dirty = true; } // new shift, new town
    const want = 56 + Math.min(1, v.speed / 110) * 46; this.range += (want - this.range) * Math.min(1, dt * 1.6);
    let key = `${v.x.toFixed(1)} ${v.z.toFixed(1)} ${v.yaw.toFixed(2)} ${this.range.toFixed(1)} ${v.target?.x.toFixed(0)} ${v.target?.z.toFixed(0)}`; for (const p of v.people) key += `|${p.x.toFixed(0)},${p.z.toFixed(0)}`; for (const p of v.lost) key += `#${p.x.toFixed(1)},${p.z.toFixed(1)}`;
    if (key === this.last && !dirty) return; this.last = key;
    const g = this.g, R = this.size / 2, k = R / this.range, a = v.yaw + Math.PI, cs = Math.cos(a), sn = Math.sin(a); const cy = R * 1.22; // car sits a little low: more road ahead
    const P = (x: number, z: number): [number, number] => { const dx = (x - v.x) * k, dz = (z - v.z) * k; return [R + cs * dx - sn * dz, cy + sn * dx + cs * dz]; };
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#b9b88a'; g.fillRect(0, 0, this.size, this.size);
    g.save(); g.translate(R, cy); g.rotate(a); g.scale(k / S, k / S); g.drawImage(this.sheet, -wx(v.x), -wz(v.z)); g.restore();
    const u = this.size / 208; const dot = (x: number, y: number, r: number, f: string) => { g.fillStyle = '#fbf5e2'; g.beginPath(); g.arc(x, y, r + 1.4 * u, 0, 7); g.fill(); g.fillStyle = f; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    for (const p of v.people) { const [x, y] = P(p.x, p.z); if (Math.hypot(x - R, y - R) < R) dot(x, y, 2.6 * u, '#24418a'); }
    for (const p of v.lost) { // dropped pizza: a mustard box, held at the rim while it is off the map
      let [x, y] = P(p.x, p.z); const e = Math.atan2(y - R, x - R), lim = R - 13 * u; if (Math.hypot(x - R, y - R) > lim) { x = R + Math.cos(e) * lim; y = R + Math.sin(e) * lim; } const sq = (r: number, f: string) => { g.fillStyle = f; g.fillRect(-r * u, -r * u, r * 2 * u, r * 2 * u); };
      g.save(); g.translate(x, y); g.rotate(Math.PI / 4); sq(8, '#221a15'); sq(6.4, '#efc255'); g.restore(); g.fillStyle = '#a92617'; g.beginPath(); g.arc(x, y, 3.3 * u, 0, 7); g.fill();
    }
    if (v.target) {
      let [x, y] = P(v.target.x, v.target.z); const dx = x - R, dy = y - R, d = Math.hypot(dx, dy), lim = R - 15 * u;
      if (d > lim) { const e = Math.atan2(dy, dx); x = R + Math.cos(e) * lim; y = R + Math.sin(e) * lim; g.save(); g.translate(x, y); g.rotate(e); g.fillStyle = '#221a15'; g.beginPath(); g.moveTo(13 * u, 0); g.lineTo(2 * u, -8 * u); g.lineTo(2 * u, 8 * u); g.fill(); g.restore(); dot(x, y, 6 * u, '#a92617'); }
      else { g.strokeStyle = 'rgba(169,38,23,.85)'; g.lineWidth = 2 * u; g.setLineDash([4 * u, 4 * u]); const c = P(v.x, v.z); g.beginPath(); g.moveTo(...c); g.lineTo(x, y); g.stroke(); g.setLineDash([]); g.fillStyle = '#221a15'; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 5 * u, y - 11 * u); g.lineTo(x + 5 * u, y - 11 * u); g.fill(); dot(x, y - 14 * u, 6.4 * u, '#a92617'); }
    }
    g.save(); g.translate(R, cy); g.lineJoin = 'round'; g.beginPath(); g.moveTo(0, -11 * u); g.lineTo(8 * u, 9 * u); g.lineTo(0, 4.5 * u); g.lineTo(-8 * u, 9 * u); g.closePath(); g.lineWidth = 5 * u; g.strokeStyle = '#fbf5e2'; g.stroke(); g.fillStyle = '#221a15'; g.fill(); g.restore();
    // paper falls into the shadow of the rim
    const q = g.createRadialGradient(R, R, R * 0.8, R, R, R); q.addColorStop(0, 'rgba(34,20,8,0)'); q.addColorStop(1, 'rgba(34,20,8,.38)'); g.fillStyle = q; g.fillRect(0, 0, this.size, this.size);
  }
}
/** Name of the street under (or nearest to) a point; '' when well off-road. */
export function streetAt(x: number, z: number): string { let b = '', bd = 26; for (const r of roads) { const d = r.axis === 'x' ? Math.abs(z - r.at) + (x < r.from - 8 || x > r.to + 8 ? 99 : 0) : Math.abs(x - r.at) + (z < r.from - 8 || z > r.to + 8 ? 99 : 0); if (d < bd) { bd = d; b = r.name; } } return b; }
