/** Public car API: the delivery hatchback and the traffic variants. Geometry lives in ./parts. */
import type * as THREE from 'three';
import type { V3 } from '../core/math.ts';
import { bakeDriver } from './people.ts';
import { at } from './parts/geo.ts';
import { TOMATO } from './parts/atlas.ts';
import { heroDetails } from './parts/details.ts';
import { CarBody, makeTemplate, type Template } from './parts/rig.ts';
import { Shell } from './parts/shell.ts';
import { DELIVERY, TRAFFIC } from './parts/specs.ts';
import { trafficDetails } from './parts/traffic.ts';
import { wheel } from './parts/wheel.ts';

export interface CarModel {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  spec: { wheelBase: number; track: number; wheelRadius: number; wheelWidth: number; hubY: number; length: number; width: number; height: number; hulls: V3[][] };
  dent(p: V3, dir: V3, strength: number): void;
  damage: number;
  /** Heights of an undamaged body over a GX x GZ grid, across then along from the rear right corner. */
  readonly tops: Float32Array;
  /** Squash the body under a grid of ceilings that only ever come down. */
  press(caps: Float32Array): void;
  repair(): void;
  /** Fewer triangles, for a car in the distance. */
  far(on: boolean): void;
  /** Shadows from the full mesh instead of a coarse one. */
  crisp(on: boolean): void;
  setLights(head: boolean, brake: boolean, reverse: boolean): void;
  takeLoose(): { mesh: THREE.Object3D; half: V3; mass: number; name: string }[];
  /** Extra: car-space centres of windows and lamps that shattered since the last call (for glass chips). */
  takeShattered(): V3[];
  materials: THREE.Material[];
}

let hero: Template | null = null;
export function buildDeliveryCar(): CarModel {
  if (!hero) { const s = DELIVERY, sh = new Shell(s).build(); heroDetails(sh); bakeDriver(sh.part('body'), at(0.36, 0, -0.05, 0, 0, 0, 0.94, 0.94, 0.94)); hero = makeTemplate(sh, wheel(s.wheelR, s.wheelW, 0.19, 'rally', true), wheel(s.wheelR, s.wheelW, 0.19, 'rally', true, TOMATO, true).mirrored(), 1.42); }
  return new CarBody(hero, TOMATO, true);
}

export const TRAFFIC_VARIANTS = TRAFFIC.length;
const cache: (Template | undefined)[] = [];
/** 0 sedan, 1 suv, 2 pickup, 3 hatchback, 4 van. */
export function buildTrafficCar(variant: number, color: number): CarModel {
  const i = ((Math.floor(variant) % TRAFFIC.length) + TRAFFIC.length) % TRAFFIC.length; let t = cache[i];
  if (!t) { const { spec: s, rim, kind, height } = TRAFFIC[i], sh = new Shell(s).build(); trafficDetails(sh); const w = wheel(s.wheelR, s.wheelW, rim, kind, false); t = cache[i] = makeTemplate(sh, w, w.mirrored(), height); }
  return new CarBody(t, color);
}
