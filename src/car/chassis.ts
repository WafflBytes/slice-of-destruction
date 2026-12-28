import type { V3 } from '../core/math.ts';
import { lerp } from '../core/math.ts';
import type { RamBox, RamHit } from '../core/destruct.ts';
import type { Physics } from '../core/physics.ts';

export interface VehicleSpec { wheelBase: number; track: number; wheelRadius: number; wheelWidth: number; hubY: number; length: number; width: number; height: number; hulls: V3[][] }
export interface DriveInput { throttle: number; brake: number; /** + = right */ steer: number; handbrake: boolean; boost: boolean }
export type Surface = 'asphalt' | 'concrete' | 'grass' | 'rubble';
export type Ground = (x: number, z: number) => 'asphalt' | 'concrete' | 'grass';
type Q = [number, number, number, number];

/** What the player drives, as the game sees it: pose, velocity and frames of reference of one rigid body. Local +X is the driver's left. */
export abstract class Chassis {
  body: any; protected bp = 0; protected mp = 0; protected keep: any[] = []; protected com: V3 = [0, 0, 0];
  pos: V3 = [0, 0, 0]; quat: Q = [0, 0, 0, 1]; vel: V3 = [0, 0, 0]; ang: V3 = [0, 0, 0];
  protected pp: V3 = [0, 0, 0]; protected pq: Q = [0, 0, 0, 1];
  fwd: V3 = [0, 0, 1]; up: V3 = [0, 1, 0]; right: V3 = [1, 0, 0];
  rpm = 0; gear = 1; onGround = 0; airTime = 0; power = 1; boostFuel = 1; boosting = false; /** 0..1 from Destruction.crush: how firmly rubble holds the vehicle. */ jam = 0;
  protected con: any; protected listener: any; protected flip = 0;
  abstract readonly mass: number;
  constructor(protected ph: Physics, readonly spec: VehicleSpec) { }

  abstract update(inp: DriveInput, dt: number): void;
  /** After the physics step. */
  abstract post(dt: number): void;
  /** Boxes for pre-emptive wall breaking. */
  abstract ramBoxes(push: number, dir?: number): RamBox[];
  applyHits(hits: RamHit[]) { for (const h of hits) this.ph.impulse(this.body, h.j, h.at); }

  get speed() { return this.vel[0] * this.fwd[0] + this.vel[1] * this.fwd[1] + this.vel[2] * this.fwd[2]; }
  get absSpeed() { return Math.hypot(this.vel[0], this.vel[1], this.vel[2]); }
  /** World centre of mass. */
  comW(): V3 { const h = this.ph.heap; return [h[this.bp], h[this.bp + 1], h[this.bp + 2]]; }
  local(v: V3): V3 { return [v[0] * this.right[0] + v[1] * this.right[1] + v[2] * this.right[2], v[0] * this.up[0] + v[1] * this.up[1] + v[2] * this.up[2], v[0] * this.fwd[0] + v[1] * this.fwd[1] + v[2] * this.fwd[2]]; }
  toLocal(p: V3): V3 { return this.local([p[0] - this.pos[0], p[1] - this.pos[1], p[2] - this.pos[2]]); }
  /** Turn a local direction into a world one. */
  dir(l: V3): V3 { return [0, 1, 2].map(k => this.right[k] * l[0] + this.up[k] * l[1] + this.fwd[k] * l[2]) as V3; }
  world(l: V3): V3 { return [0, 1, 2].map(k => this.pos[k] + this.right[k] * l[0] + this.up[k] * l[1] + this.fwd[k] * l[2]) as V3; }

  read() {
    const h = this.ph.heap, b = this.bp, m = this.mp; const [x, y, z, w] = [h[b + 4], h[b + 5], h[b + 6], h[b + 7]]; this.quat = [x, y, z, w];
    this.right = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)]; this.up = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]; this.fwd = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
    for (let k = 0; k < 3; k++) { this.pos[k] = h[b + k] - this.right[k] * this.com[0] - this.up[k] * this.com[1] - this.fwd[k] * this.com[2]; this.vel[k] = h[m + k]; this.ang[k] = h[m + 4 + k]; }
  }
  /** Remember the pose of the last step, for interpolation. */
  protected mark() { this.pp = [...this.pos]; this.pq = [...this.quat]; }
  pose(a: number, p: { set(x: number, y: number, z: number): unknown }, q: { set(x: number, y: number, z: number, w: number): any }) {
    p.set(lerp(this.pp[0], this.pos[0], a), lerp(this.pp[1], this.pos[1], a), lerp(this.pp[2], this.pos[2], a)); const A = this.pq, B = this.quat; const s = A[0] * B[0] + A[1] * B[1] + A[2] * B[2] + A[3] * B[3] < 0 ? -1 : 1;
    q.set(lerp(A[0], B[0] * s, a), lerp(A[1], B[1] * s, a), lerp(A[2], B[2] * s, a), lerp(A[3], B[3] * s, a)).normalize();
  }
  place(x: number, y: number, z: number, yaw: number) { this.ph.setPose(this.body, [x, y, z], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]); this.ph.setVel(this.body, [0, 0, 0], [0, 0, 0]); this.read(); this.mark(); }
  /** Put the vehicle back on its wheels where it is. */
  recover() { const yaw = Math.atan2(this.fwd[0], this.fwd[2]); this.place(this.pos[0], Math.max(0, this.pos[1]) + 0.9, this.pos[2], yaw); }
  /** Take it out of the world for good. */
  remove() { this.ph.sys.RemoveStepListener(this.listener); this.ph.sys.RemoveConstraint(this.con); this.ph.remove(this.body); this.body = null; }
}
