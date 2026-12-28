/** Town plan: pure data, no rendering. Everything else (ground, houses, props, minimap, orders) reads from here. */
import { Rng } from '../core/math.ts';

export const ROAD_W = 8, CURB = 0.12, VERGE = 1.6, WALK = 1.6;
/** Half width of a street corridor: half road + verge + sidewalk. */
export const CORRIDOR = ROAD_W / 2 + VERGE + WALK; // 7.2
export const LOT_W = 26, LOT_D = 30, LOTS = 3, COLS = 3, ROWS = 3;
export const BLOCK_W = LOT_W * LOTS, BLOCK_D = LOT_D * 2;
export const TOWN_W = COLS * BLOCK_W + (COLS + 1) * CORRIDOR * 2, TOWN_D = ROWS * BLOCK_D + (ROWS + 1) * CORRIDOR * 2;

export interface Road { name: string; axis: 'x' | 'z'; /** centre line: constant z for axis x, constant x for axis z */ at: number; from: number; to: number }
export interface Lot {
  id: number; col: number; row: number; side: 1 | -1; index: number;
  /** centre of the lot */ x: number; z: number;
  /** yaw that turns local +Z (front) towards the street */ yaw: number;
  use: 'house' | 'pizzeria' | 'gas' | 'park';
  number: number; street: string;
}
export const HOUSE_SETBACK = 2; // house origin sits this far behind the lot centre-line towards the street: local z = +2
export const DRIVE_X = 9.6, DRIVE_W = 3.6; // driveway strip in lot-local x, from the street to local z = -4

const X_STREETS = ['Mozzarella Ave', 'Basil Street', 'Oregano Road', 'Calzone Lane'];
const Z_STREETS = ['Pepperoni Blvd', 'Anchovy Way', 'Funghi Drive', 'Marinara Court'];

export const colX = (c: number) => -TOWN_W / 2 + CORRIDOR * 2 * (c + 1) + BLOCK_W * c + BLOCK_W / 2;
export const rowZ = (r: number) => -TOWN_D / 2 + CORRIDOR * 2 * (r + 1) + BLOCK_D * r + BLOCK_D / 2;

export const roads: Road[] = [];
for (let r = 0; r <= ROWS; r++) roads.push({ name: X_STREETS[r], axis: 'x', at: -TOWN_D / 2 + CORRIDOR + r * (BLOCK_D + CORRIDOR * 2), from: -TOWN_W / 2 + CORRIDOR, to: TOWN_W / 2 - CORRIDOR });
for (let c = 0; c <= COLS; c++) roads.push({ name: Z_STREETS[c], axis: 'z', at: -TOWN_W / 2 + CORRIDOR + c * (BLOCK_W + CORRIDOR * 2), from: -TOWN_D / 2 + CORRIDOR, to: TOWN_D / 2 - CORRIDOR });

export const lots: Lot[] = [];
{
  let id = 0;
  for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) for (const side of [1, -1] as const) for (let i = 0; i < LOTS; i++) {
    const x = colX(col) + (i - (LOTS - 1) / 2) * LOT_W, z = rowZ(row) + side * LOT_D / 2;
    // Centre block, south row: pizzeria (left two lots) and gas station (right lot). North-east block, north row: the park.
    let use: Lot['use'] = 'house';
    if (row === 1 && col === 1 && side === 1) use = i < 2 ? 'pizzeria' : 'gas';
    if (row === 0 && col === 2 && side === -1) use = 'park';
    const street = X_STREETS[side === 1 ? row + 1 : row];
    lots.push({ id: id++, col, row, side, index: i, x, z, yaw: side === 1 ? 0 : Math.PI, use, number: (col * LOTS + i) * 4 + (side === 1 ? 102 : 101), street });
  }
}
/** Lot-local (front = +Z) to world. */
export const lotToWorld = (l: { x: number; z: number; yaw: number }, lx: number, lz: number): [number, number] => { const c = Math.cos(l.yaw), s = Math.sin(l.yaw); return [l.x + c * lx + s * lz, l.z - s * lx + c * lz]; };

const pz = lots.filter(l => l.use === 'pizzeria');
/** The pizzeria covers two lots; its building origin and the car start pose. */
export const PIZZERIA = { x: (pz[0].x + pz[1].x) / 2, z: pz[0].z, yaw: 0, spawn: { x: (pz[0].x + pz[1].x) / 2 + 3, z: pz[0].z + LOT_D / 2 - 6, yaw: Math.PI / 2 } };
export const GAS = lots.find(l => l.use === 'gas')!;
export const PARK = (() => { const p = lots.filter(l => l.use === 'park'); return { x: p[1].x, z: p[1].z, w: LOT_W * 3, d: LOT_D }; })();
export const houses = lots.filter(l => l.use === 'house');
/** The drivable world ends here; the ground module dresses the edge. */
export const BOUNDS = { x: TOWN_W / 2 + 14, z: TOWN_D / 2 + 14 };
export const layoutRng = () => new Rng(20261228);
