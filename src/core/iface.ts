import type { ChipKind } from './materials.ts';
import type { Structure } from './destruct.ts';

/** Visual effects, implemented by src/fx/particles.ts. All positions are world space, metres; colours are linear-ish 0..1 rgb. */
export interface FX {
  /** Billowing dust puff. size = start radius (m), amount 0..1 = opacity/count. */
  dust(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, amount: number, r: number, g: number, b: number): void;
  /** Small solid fragments flying off a break, simple CPU ballistics with a ground bounce. */
  chips(kind: ChipKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number, spread: number): void;
  sparks(x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number): void;
  /** Dark engine/fire smoke. */
  smoke(x: number, y: number, z: number, size: number, dark: number): void;
  fire(x: number, y: number, z: number, size: number): void;
  /** Hydrant jet droplets, call every frame while the hydrant runs. */
  water(x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number): void;
}

/** What the destruction system tells the rest of the game. */
export interface DestructEvents {
  /** A piece broke off. energy in J. byCar: rammed by the player rather than by falling debris. */
  onBreak(mat: number, x: number, y: number, z: number, energy: number, byCar: boolean, value: number, structure: Structure, piece: number): void;
  /** A loose body hit something hard. dv in m/s, mass in kg. */
  onImpact(mat: number, x: number, y: number, z: number, dv: number, mass: number): void;
  /** A big part of a structure lost support and starts to fall. mass in kg. */
  onCollapse(x: number, y: number, z: number, mass: number): void;
  /** Bonds are overloaded and creaking. */
  onCreak(x: number, y: number, z: number, amount: number): void;
}
