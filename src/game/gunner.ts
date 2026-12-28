/** Aiming, loading and firing the tank's gun, and the shells on their way. */
import * as THREE from 'three';
import type { Tank } from '../car/tank.ts';
import { MOUNT } from '../car/tankModel.ts';
import type { Destruction } from '../core/destruct.ts';
import { type V3, clamp } from '../core/math.ts';
import type { FX } from '../core/iface.ts';
import type { Cars } from './cars.ts';

const SPEED = 95, G = 9.81, /** s */ LOAD = 1.6, RANGE = 160, wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ray = (yaw: number, pitch: number): V3 => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
interface Shell { p: V3; v: V3; t: number; mesh: THREE.Object3D }

export class Gunner {
  readonly reload = LOAD; /** where the player looks, world */ yaw = 0; pitch = -0.06; /** turret in the hull, gun in the turret */ turret = 0; gun = 0; /** 1 = loaded */ load = 1;
  /** The player has taken over the aiming; until then the turret looks where the tank goes. */ used = false; /** what the sight is on, and where the gun would hit */ point: V3 = [0, 0, 30]; hitting: V3 = [0, 0, 30];
  readonly group = new THREE.Group(); private pool: THREE.Object3D[] = []; private shells: Shell[] = []; private slew = 0;
  constructor(private d: Destruction, private cars: Cars, private fx: FX, private onHit: (p: V3, dir: V3) => void) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.2, 1.3) }), g = new THREE.SphereGeometry(0.09, 8, 6).scale(1, 1, 9); for (let i = 0; i < 4; i++) { const o = new THREE.Mesh(g, m); o.visible = false; this.pool.push(o); this.group.add(o); }
  }
  reset(yaw: number) { this.yaw = yaw; this.pitch = -0.06; this.turret = this.gun = 0; }
  look(dx: number, dy: number) { if (!dx && !dy) return; this.used = true; this.yaw = wrap(this.yaw + dx); this.pitch = clamp(this.pitch + dy, -0.5, 0.55); }

  private first(p: V3, d: V3, len: number) { let t = Math.min(this.d.trace(p, d, len), this.cars.trace(p, d, len)); if (d[1] < 0) t = Math.min(t, -p[1] / d[1]); return Math.min(len, Math.max(0, t)); }
  /** eye = where the sight line starts, already in front of the tank. */
  aim(dt: number, t: Tank, eye: V3) {
    const hull = Math.atan2(t.fwd[0], t.fwd[2]); if (!this.used) { this.yaw = wrap(this.yaw + wrap(hull - this.yaw) * (1 - Math.exp(-dt * 3))); }
    const d = ray(this.yaw, this.pitch), l = this.first(eye, d, RANGE); this.point = [0, 1, 2].map(k => eye[k] + d[k] * l) as V3;
    // Elevation that drops the shell on the point, then the same in the frame of the tilted hull.
    const o = this.trunnion(t), dx = this.point[0] - o[0], dz = this.point[2] - o[2], h = this.point[1] - o[1], D = Math.max(3, Math.hypot(dx, dz)), q = SPEED ** 4 - G * (G * D * D + 2 * h * SPEED * SPEED); const want = t.local(ray(Math.atan2(dx, dz), q > 0 ? Math.atan((SPEED * SPEED - Math.sqrt(q)) / (G * D)) : 0.4));
    // the turret runs up to speed and brakes, so it settles instead of snapping
    const e = wrap(Math.atan2(want[0], want[2]) - this.turret), top = 1.5 + Math.abs(t.ang[1]); const v = clamp(e * 9, -top, top); this.slew += clamp(v - this.slew, -9 * dt, 9 * dt); if (Math.abs(e) < 0.002) this.slew = v; this.turret = wrap(this.turret + this.slew * dt); this.gun += clamp(clamp(Math.asin(clamp(want[1], -1, 1)), -0.17, 0.5) - this.gun, -0.9 * dt, 0.9 * dt);
    const b = this.bore(t), m = this.muzzle(t), r = this.first(m, b, Math.max(8, Math.hypot(dx, dz) + 4)); this.hitting = [0, 1, 2].map(k => m[k] + b[k] * r - (k === 1 ? 0.5 * G * (r / SPEED) ** 2 : 0)) as V3;
  }
  private trunnion(t: Tank): V3 { const s = Math.sin(this.turret), c = Math.cos(this.turret), R = MOUNT.ring, g = MOUNT.gun; return t.world([R[0] + s * g[2], R[1] + g[1], R[2] + c * g[2]]); }
  /** Direction of the barrel, world. */
  bore(t: Tank): V3 { return t.dir(ray(this.turret, this.gun)); }
  muzzle(t: Tank): V3 { const o = this.trunnion(t), b = this.bore(t); return [0, 1, 2].map(k => o[k] + b[k] * MOUNT.muzzle) as V3; }

  /** Returns false while the next round is not in yet. */
  fire(t: Tank): boolean {
    if (this.load < 1) return false; this.load = 0; const o = this.trunnion(t), b = this.bore(t), near = this.first(o, b, MOUNT.muzzle + 0.2); if (near < MOUNT.muzzle + 0.2) { this.onHit([0, 1, 2].map(k => o[k] + b[k] * near) as V3, b); return true; } // the muzzle is already through the wall
    const mesh = this.pool.pop(); if (!mesh) return true; this.shells.push({ p: this.muzzle(t), v: [0, 1, 2].map(k => b[k] * SPEED) as V3, t: 0, mesh }); return true;
  }
  step(dt: number) {
    this.load = Math.min(1, this.load + dt / LOAD);
    for (const s of this.shells) {
      s.t += dt; const v = Math.hypot(...s.v), d = s.v.map(x => x / v) as V3, len = v * dt; const at = this.d.trace(s.p, d, len, 25, (q, i) => this.d.shatter(q, i, [d[0] * 6, 1, d[2] * 6])); let hit = Math.min(at, this.cars.trace(s.p, d, len)); if (d[1] < 0 && s.p[1] + d[1] * len < 0) hit = Math.min(hit, Math.max(0, s.p[1] / -d[1]));
      if (hit <= len) { this.end(s); this.onHit([0, 1, 2].map(k => s.p[k] + d[k] * (hit + 0.35)) as V3, d); continue; }
      for (let k = 0; k < 3; k++) s.p[k] += s.v[k] * dt; s.v[1] -= G * dt; if (s.t > 3) this.end(s); else if (s.t > 0.03) this.fx.smoke(s.p[0], s.p[1], s.p[2], 0.16, 0.25);
    }
    this.shells = this.shells.filter(s => s.t < 9);
  }
  private end(s: Shell) { s.t = 99; s.mesh.visible = false; this.pool.push(s.mesh); }
  frame(acc: number) { for (const s of this.shells) { const m = s.mesh; m.visible = true; m.position.set(s.p[0] + s.v[0] * acc, s.p[1] + s.v[1] * acc, s.p[2] + s.v[2] * acc); m.lookAt(m.position.x + s.v[0], m.position.y + s.v[1], m.position.z + s.v[2]); } }
}
