/** Fills the town plan with houses, gardens and street furniture. Deterministic. */
import * as THREE from 'three';
import type { Destruction, Structure } from '../core/destruct.ts';
import { Rng } from '../core/math.ts';
import type { Physics } from '../core/physics.ts';
import { HOUSE_KINDS, type HouseModel, buildHouse, housePalette } from '../world/houses.ts';
import { DRIVE_X, GAS, HOUSE_SETBACK, LOT_D, LOT_W, type Lot, PARK, PIZZERIA, ROAD_W, VERGE, houses, layoutRng, lotToWorld, lots, roads } from '../world/layout.ts';
import { PROP_VARIANTS, type PropKind, type PropModel, buildProp } from '../world/props.ts';
import { Slabs } from './slabs.ts';

export interface Home { lot: Lot; model: HouseModel; st: Structure; x: number; z: number; yaw: number; crossed: boolean; levelled: boolean }
export interface PropTag { kind: PropKind; explosive?: number; water?: boolean; used?: boolean }
export interface ParkedSpot { x: number; z: number; yaw: number }

export class Town {
  homes: Home[] = []; parked: ParkedSpot[] = []; pizzeria!: Structure; readonly slabs: Slabs; readonly group = new THREE.Group();
  private props = new Map<string, PropModel>();
  constructor(ph: Physics, private d: Destruction) {
    this.slabs = new Slabs(ph); this.group.add(this.slabs.group); this.slabs.onRemoved = (x, y, z, r) => d.thaw(x, y, z, r);
    // A shard under a standing wall stays: look for anything of the building just above the slab, on both diagonals.
    this.slabs.holds = (x, y, z, r) => { let on = false; d.near(x, z, r, s => { on ||= d.wallBetween(s, x - r, z - r, x + r, z + r, y + 0.08, y + 0.6) || d.wallBetween(s, x - r, z + r, x + r, z - r, y + 0.08, y + 0.6); }); return on; };
  }

  /** Yields progress 0..1 so that the loading screen can repaint. */
  *build(): Generator<[number, string]> {
    const R = layoutRng(); const models: HouseModel[] = [];
    for (let k = 0; k < HOUSE_KINDS; k++) { yield [k / HOUSE_KINDS * 0.5, 'Framing houses']; models.push(buildHouse(k)); }
    let last = -1, last2 = -1; let n = 0;
    for (const lot of houses) {
      if (n++ % 6 === 0) yield [0.5 + n / houses.length * 0.2, 'Hanging drywall'];
      let k = R.int(0, HOUSE_KINDS - 1); while (k === last || k === last2) k = (k + 1) % HOUSE_KINDS; last2 = last; last = k;
      const m = models[k]; const [x, z] = lotToWorld(lot, -2.4, HOUSE_SETBACK); const st = this.d.add(m.bp, x, z, lot.yaw, housePalette(k, R.fork()), false, { home: true }); this.slabs.add(m.bp.slabs, x, z, lot.yaw);
      this.homes.push({ lot, model: m, st, x, z, yaw: lot.yaw, crossed: false, levelled: false }); this.garden(lot, m, R.fork());
    }
    yield [0.72, 'Firing up the oven']; this.pizzeria = this.prop('pizzeria', PIZZERIA.x, PIZZERIA.z - 5, PIZZERIA.yaw, R); this.prop('gasstation', GAS.x, GAS.z, GAS.yaw, R);
    { const [bx, bz] = lotToWorld(lots.find(l => l.use === 'pizzeria')!, -9.5, 9); this.prop('billboard', bx, bz, 0.35, R); }
    yield [0.8, 'Planting trees']; this.streets(R); this.park(R); yield [0.9, 'Pouring foundations']; this.slabs.finish();
  }
  private model(k: PropKind, v: number) { const key = k + v; let m = this.props.get(key); if (!m) this.props.set(key, m = buildProp(k, v)); return m; }
  prop(kind: PropKind, x: number, z: number, yaw: number, R: Rng, variant?: number): Structure {
    const m = this.model(kind, variant ?? R.int(0, PROP_VARIANTS[kind] - 1)); const st = this.d.add(m.bp, x, z, yaw, R.pick(m.palettes), m.batch, { kind, explosive: m.explosive, water: m.water } satisfies PropTag); this.slabs.add(m.bp.slabs, x, z, yaw); return st;
  }

  private garden(lot: Lot, m: HouseModel, R: Rng) {
    const at = (lx: number, lz: number, yaw: number, k: PropKind, v?: number) => { const [x, z] = lotToWorld(lot, lx, lz); return this.prop(k, x, z, lot.yaw + yaw, R, v); };
    const F = LOT_D / 2, W = LOT_W / 2; const back = -F + 0.15; const hb = HOUSE_SETBACK - m.footprint.d / 2;
    // Fences: rear line is shared, so only one side builds it. Side fence on the right of every lot, back garden only.
    const kind: PropKind = R.chance(0.6) ? 'privacy' : 'picket'; const fence = (x0: number, z0: number, dx: number, dz: number, n: number, yaw: number, k: PropKind) => { for (let i = 0; i < n; i++) at(x0 + dx * (i + 0.5) * 2.4, z0 + dz * (i + 0.5) * 2.4, yaw, k); };
    if (lot.side === 1) fence(-W + 0.1, back, 1, 0, 10, 0, kind);
    fence(W - 0.1, back + 0.2, 0, 1, 5, Math.PI / 2, kind);
    const style = R.next(); if (style < 0.35) { fence(-W + 0.4, F - 0.5, 1, 0, 3, 0, 'picket'); fence(-W + 9.2, F - 0.5, 1, 0, 3, 0, 'picket'); } else if (style < 0.6) for (let i = 0; i < 4; i++) { at(-W + 1.4 + i * 2, F - 0.9, 0, 'hedge'); if (i < 3) at(1.6 + i * 2, F - 0.9, 0, 'hedge'); }
    at(DRIVE_X - 2.6, F + 0.4, 0, 'mailbox'); if (R.chance(0.6)) at(DRIVE_X + 2.6, F - 1.4, R.range(-0.4, 0.4), 'bin'); if (R.chance(0.4)) at(DRIVE_X + 2.7, F - 2.4, R.range(-0.4, 0.4), 'bin');
    if (R.chance(0.72)) { const [x, z] = lotToWorld(lot, DRIVE_X, R.range(2.5, 9)); this.parked.push({ x, z, yaw: lot.yaw + (R.chance(0.6) ? Math.PI : 0) + R.range(-0.04, 0.04) }); }
    // front garden
    const tree = (): PropKind => R.pick(['oak', 'maple', 'maple', 'birch', 'pine']); if (R.chance(0.75)) at(R.range(-W + 3, -W + 6), R.range(10.6, 12.6), R.range(0, 6), tree()); const front = HOUSE_SETBACK + m.footprint.d / 2;
    for (let i = 0; i < 4; i++) if (R.chance(0.6)) at(-2.4 + (R.chance(0.5) ? -1 : 1) * R.range(2.6, m.footprint.w / 2), front + 0.9 + 1.0 * R.next(), R.range(0, 6), R.chance(0.5) ? 'bush' : 'flowers');
    if (R.chance(0.45)) at(R.range(-8, 3), R.range(10.4, 12.5), R.range(-0.6, 0.6), 'gnome'); if (R.chance(0.35)) { const x = R.range(-7, 4); at(x, 11.4, R.range(-1, 1), 'flamingo'); at(x + 0.8, 11.9, R.range(-1, 1), 'flamingo'); }
    // back garden
    const spots = [[-8.5, -9.5], [-2, -10], [5, -9.5], [9.6, -10.2]].filter(s => s[1] < hb - 2.4); const toys: PropKind[] = ['swings', 'trampoline', 'shed', 'patio', 'gazebo', 'slide', 'birdbath', 'woodpile', 'doghouse', 'patio']; for (const s of spots) { if (!R.chance(0.72)) continue; const i = R.int(0, toys.length - 1); at(s[0] + R.range(-0.5, 0.5), s[1] + R.range(-0.4, 0.4), R.range(-0.3, 0.3), toys.splice(i, 1)[0]); }
    if (R.chance(0.55)) at(R.range(-6, 4), hb - 1.6, R.range(-0.5, 0.5), 'bbq'); if (R.chance(0.6)) at(-W + 2.2, -F + 2.4, R.range(0, 6), tree()); if (R.chance(0.35)) at(W - 2.6, -F + 2.4, R.range(0, 6), tree());
  }

  private streets(R: Rng) {
    const off = ROAD_W / 2 + 0.75; const free = (x: number, z: number) => !lots.some(l => { if (l.use === 'park') return false; const [dx, dz] = lotToWorld(l, DRIVE_X, LOT_D / 2 + 3); return Math.hypot(dx - x, dz - z) < 3.2; }) && !(Math.abs(x - PIZZERIA.x) < 26 && Math.abs(z - (PIZZERIA.z + LOT_D / 2 + 3)) < 4) && !(Math.abs(x - GAS.x) < 13 && Math.abs(z - (GAS.z + LOT_D / 2 + 3)) < 4);
    for (const r of roads) {
      let i = 0; for (let t = r.from + 15; t < r.to - 12; t += 13) { const side = i++ % 2 ? 1 : -1; const cross = roads.some(o => o.axis !== r.axis && Math.abs(o.at - t) < 9); if (cross) continue; const x = r.axis === 'x' ? t : r.at + side * off, z = r.axis === 'x' ? r.at + side * off : t; if (!free(x, z)) continue;
        const yaw = r.axis === 'x' ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2); const q = i % 4; if (q < 2) this.prop('lamppost', x, z, yaw, R); else if (q === 2) this.prop(R.pick(['maple', 'oak', 'birch', 'maple']), x, z, R.range(0, 6), R); else if (R.chance(0.5)) this.prop('hydrant', x, z, yaw, R); }
    }
    for (const a of roads) if (a.axis === 'x') for (const b of roads) if (b.axis === 'z') { const o = ROAD_W / 2 + VERGE * 0.6; const inner = a !== roads[0] && a !== roads[3]; if (inner || R.chance(0.7)) this.prop('stopsign', b.at + o, a.at + o, 0, R); this.prop('streetsign', b.at - o, a.at - o, 0, R); }
    const m = roads[2]; this.prop('busstop', PIZZERIA.x + 45, m.at - ROAD_W / 2 - 1.8, 0, R); this.prop('busstop', PIZZERIA.x - 62, m.at + ROAD_W / 2 + 1.8, Math.PI, R);
  }
  private park(R: Rng) {
    const { x, z, w, d } = PARK; this.prop('fountain', x, z, 0, R); this.prop('gazebo', x - 22, z - 2, 0, R); this.prop('swings', x + 20, z + 5, 0.2, R); this.prop('slide', x + 27, z - 4, -0.4, R); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; this.prop('bench', x + Math.sin(a) * 6.5, z + Math.cos(a) * 6.5, a + Math.PI, R); }
    for (let i = 0; i < 26; i++) { const px = x + R.range(-w / 2 + 2, w / 2 - 2), pz = z + R.range(-d / 2 + 2, d / 2 - 2); if (Math.hypot(px - x, pz - z) < 9.5 || Math.abs(px - x + 22) < 5 || Math.abs(px - x - 23) < 7.5 || Math.abs(pz - z) < 1.8) continue; this.prop(R.pick(['oak', 'maple', 'birch', 'pine', 'bush', 'flowers']), px, pz, R.range(0, 6), R); }
  }
}
/** House-local to world. */
export const homeToWorld = (h: Home, lx: number, lz: number): [number, number] => [h.st.wx(lx, lz), h.st.wz(lx, lz)];
