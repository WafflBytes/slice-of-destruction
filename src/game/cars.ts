/** Parked cars and light traffic: rigid bodies with dentable models. */
import * as THREE from 'three';
import type { Destruction, RamHit } from '../core/destruct.ts';
import { type V3, clamp } from '../core/math.ts';
import { Layer, type Physics } from '../core/physics.ts';
import type { carMaterial } from '../car/parts/paint.ts';
import { GX, GZ, PRESSED } from '../car/parts/rig.ts';
import type { Tank } from '../car/tank.ts';
import { type CarModel, TRAFFIC_VARIANTS, buildTrafficCar } from '../car/carModel.ts';
import { MATS, Mat } from '../core/materials.ts';
import { ROAD_W, roads } from '../world/layout.ts';

const COLORS = [0xb9bcc0, 0x23262b, 0xe6e4de, 0x3c5a78, 0x7b2a26, 0x4a5a48, 0x8c8577, 0x24405c, 0xc7a24a, 0x5b3a35];
interface Path { pts: V3[]; len: number[]; s: number; total: number }
interface Blocker { x: number; z: number; r: number }
export interface NpcCar { model: CarModel; body: any; bp: number; mp: number; com: V3; v: V3; p0: Float32Array; p1: Float32Array; awake: boolean; r: number; driver: { road: number; dir: 1 | -1; path: Path; speed: number; honk: number } | null; dentT: number; spin: number;
  /** belongs to the moving traffic, so it is replaced after a crash */ traffic: boolean; /** s during which what happens to it is the player's doing */ blame: number; /** s without moving */ still: number; onRoad: boolean; /** burnt out */ wreck: boolean; paint: number; /** the body sits this much lower without wheels */ drop: number; index: number; /** 0..1 crushed by a tank */ flat: number; /** height of each spot of the body, see under() */ caps: Float32Array; torn: Uint8Array; /** 0..1 how far the tracks have got hold of it */ bite: number; sunk: number; solid: number; counted: boolean; /** pressed on by under() instead of the physics engine */ own: boolean; shape: any }

export class Cars {
  readonly list: NpcCar[] = []; readonly group = new THREE.Group();
  /** A panel or wheel came off. The mesh is already in world space. */
  onLoose: (mesh: THREE.Object3D, half: V3, mass: number, vel: V3) => void = () => { };
  /** A car has burnt out. */
  onWreck: (x: number, y: number, z: number) => void = () => { };
  /** A tank has driven over a car. */
  onFlat: (x: number, y: number, z: number) => void = () => { };
  /** Metal giving way under a tank, k = 0..1. */
  onCrunch: (x: number, y: number, z: number, k: number) => void = () => { };
  private tick = 0; private player: V3 = [0, 0, 0]; private pv: V3 = [0, 0, 0]; private heading: V3 = [0, 0, 1]; private cam = new THREE.Vector3(); private tokens = BURST; private heavy: Blocker[] = [];
  constructor(private ph: Physics, private d: Destruction, private onCrash: (c: NpcCar, x: number, y: number, z: number, dv: number) => void) { }

  add(x: number, z: number, yaw: number, i: number, traffic = false): NpcCar {
    const model = buildTrafficCar(i % TRAFFIC_VARIANTS, COLORS[(i * 7 + 3) % COLORS.length]); const sp = model.spec; const J = this.ph.J;
    // Skids of low friction stand in for free-rolling tyres.
    const w = sp.width / 2 - 0.12, zz = sp.wheelBase / 2, r = sp.wheelRadius; const feet = [-1, 1].map(s => this.ph.hull([[-w, 0.02, s * zz - r * 0.5], [w, 0.02, s * zz - r * 0.5], [-w, 0.02, s * zz + r * 0.5], [w, 0.02, s * zz + r * 0.5], [-w, 0.34, s * zz - r], [w, 0.34, s * zz - r], [-w, 0.34, s * zz + r], [w, 0.34, s * zz + r]] as V3[], 300));
    const comp = this.ph.compound([...sp.hulls.map(h => ({ shape: this.ph.hull(h, 260), p: [0, 0, 0] as V3 })), ...feet.map(f => ({ shape: f, p: [0, 0, 0] as V3 }))]); const c = comp.GetCenterOfMass(); const off = new J.Vec3(-c.GetX(), 0.42 - c.GetY(), -c.GetZ()); const sh = new J.OffsetCenterOfMassShape(comp, off); sh.AddRef();
    const body = this.ph.body(sh, [x, 0.02, z], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], true, Layer.Big, { mass: 1250, friction: traffic ? 0.05 : 0.55, restitution: 0.1, linDamp: 0.05, angDamp: 0.4, active: traffic, maxAng: 8 });
    const o: NpcCar = { model, body, bp: this.ph.bodyPtr(body), mp: this.ph.motionPtr(body), com: [0, 0.42, 0], v: [0, 0, 0], p0: new Float32Array(7), p1: new Float32Array(7), awake: true, r: Math.hypot(sp.length, sp.width) / 2, driver: null, dentT: 0, spin: 0, traffic, blame: 0, still: 0, onRoad: false, wreck: false, paint: 0, drop: 0, index: this.list.length, flat: 0, caps: model.tops.slice(), torn: new Uint8Array(GX * GZ), bite: 0, sunk: 0, solid: 0, counted: false, own: false, shape: sh }; this.read(o); o.onRoad = onRoad(x, z); o.p0.set(o.p1); this.group.add(model.group); this.list.push(o); this.draw(o, 1); o.awake = traffic; return o;
  }
  private read(o: NpcCar) { const h = this.ph.heap; const p = o.p1; for (let k = 0; k < 3; k++) p[k] = h[o.bp + k]; for (let k = 0; k < 4; k++) p[3 + k] = h[o.bp + 4 + k]; }

  /* ---- traffic ---- */
  addTraffic(i: number) {
    const ri = i % roads.length, r = roads[ri]; const dir = i % 2 ? 1 : -1 as 1 | -1; const crossings = roads.filter(q => q.axis !== r.axis).map(q => q.at).sort((a, b) => a - b); const k = 1 + (i % 2); const t = (crossings[k - 1] + crossings[k]) / 2;
    const p = this.lane(ri, dir, t); const yaw = r.axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI); const c = this.add(p[0], p[2], yaw, i + 2, true); c.driver = { road: ri, dir, path: this.route(ri, dir, t), speed: 0, honk: 0 };
  }
  /** Right-hand traffic: the lane centre is a quarter road to the right of travel. */
  private lane(ri: number, dir: 1 | -1, t: number): V3 { const r = roads[ri], o = ROAD_W / 4; return r.axis === 'x' ? [t, 0, r.at + dir * o] : [r.at - dir * o, 0, t]; }
  private route(ri: number, dir: 1 | -1, t: number): Path & { next: [number, 1 | -1, number] } {
    const r = roads[ri]; const ahead = roads.map((q, i) => ({ i, at: q.at })).filter(q => roads[q.i].axis !== r.axis && (q.at - t) * dir > 12).sort((a, b) => (a.at - b.at) * dir)[0]; const pts: V3[] = [this.lane(ri, dir, t)];
    const n = roads[ahead.i]; const opts: { ri: number; dir: 1 | -1 }[] = []; if (dir > 0 ? r.to - ahead.at > 20 : ahead.at - r.from > 20) opts.push({ ri, dir }, { ri, dir }); for (const nd of [1, -1] as const) if (nd > 0 ? n.to - r.at > 20 : r.at - n.from > 20) opts.push({ ri: ahead.i, dir: nd });
    const o = opts[Math.floor(Math.random() * opts.length)]; pts.push(this.lane(ri, dir, ahead.at - dir * 7)); let end: number;
    if (o.ri === ri) { end = ahead.at + dir * 7; pts.push(this.lane(ri, dir, end)); } else { end = r.at + o.dir * 7; const a = pts[1], c = this.lane(o.ri, o.dir, end); const m: V3 = r.axis === 'x' ? [c[0], 0, a[2]] : [a[0], 0, c[2]]; for (let k = 1; k <= 8; k++) { const u = k / 8, v = 1 - u; pts.push([v * v * a[0] + 2 * u * v * m[0] + u * u * c[0], 0, v * v * a[2] + 2 * u * v * m[2] + u * u * c[2]]); } }
    const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2])); return { pts, len, s: 0, total: len[len.length - 1], next: [o.ri, o.dir, end] };
  }
  /** Turn round and find another way, if there is a crossing that way. */
  private uturn(o: NpcCar) {
    const D = o.driver!, r = roads[D.road], t = r.axis === 'x' ? o.p1[0] : o.p1[2], off = Math.abs((r.axis === 'x' ? o.p1[2] : o.p1[0]) - r.at), dir = -D.dir as 1 | -1; if (off > ROAD_W / 2 || !roads.some(q => q.axis !== r.axis && (q.at - t) * dir > 12)) return; D.dir = dir; D.path = this.route(D.road, dir, t); D.speed = 0;
  }
  private drive(o: NpcCar, dt: number, blockers: Blocker[]) {
    const D = o.driver!; let P = D.path as ReturnType<Cars['route']>; const x = o.p1[0], z = o.p1[2]; const at = (s: number): V3 => { let i = 1; while (i < P.len.length - 1 && P.len[i] < s) i++; const u = clamp((s - P.len[i - 1]) / (P.len[i] - P.len[i - 1] || 1), 0, 1); const a = P.pts[i - 1], b = P.pts[i]; return [a[0] + (b[0] - a[0]) * u, 0, a[2] + (b[2] - a[2]) * u]; };
    const tgt = at(P.s + 4.5); let dx = tgt[0] - x, dz = tgt[2] - z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; let want = P.total - P.s < 26 ? 5.5 : 10.5; let blocked = false; const q = o.p1, yaw = Math.atan2(2 * (q[3] * q[5] + q[6] * q[4]), 1 - 2 * (q[3] * q[3] + q[4] * q[4])), hx = Math.sin(yaw), hz = Math.cos(yaw), turning = hx * dx + hz * dz < 0.7;
    for (const b of blockers) { const bx = b.x - x, bz = b.z - z; const f = bx * dx + bz * dz, s = Math.abs(bx * dz - bz * dx); if (f > 0.5 && f < 13 && s < 1.7 + b.r) { want = Math.min(want, Math.max(0, (f - 6.5) * 1.2)); blocked = true; } if (turning) { const f = bx * hx + bz * hz; if (f > 0.5 && f < 4.6 && Math.abs(bx * hz - bz * hx) < 1.2 + b.r) { want = 0; blocked = true; } } } D.honk = blocked && D.speed < 0.5 ? D.honk + dt : Math.max(0, D.honk - dt); if (D.honk > 5 + o.index % 3) { D.honk = 0; this.uturn(o); return; }
    D.speed += clamp(want - D.speed, -9 * dt, 3 * dt); P.s += D.speed * dt; if (P.s >= P.total) { const [a, b, c] = P.next; D.road = a; D.dir = b; D.path = P = this.route(a, b, c); }
    let e = Math.atan2(dx, dz) - yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); if (Math.abs(e) > 0.8) D.speed = Math.min(D.speed, 3); const cr = at(P.s); const h = this.ph.heap;
    const v: V3 = [Math.sin(yaw) * D.speed + (cr[0] - x) * 0.8, h[o.mp + 1], Math.cos(yaw) * D.speed + (cr[2] - z) * 0.8]; this.ph.setVel(o.body, v, [0, clamp(e * 3, -1.8, 1.8) * Math.min(1, D.speed / 2), 0]); o.v = v; o.spin += D.speed / o.model.spec.wheelRadius * dt; o.model.setLights(true, want < D.speed - 0.5, false);
  }

  pre(dt: number, player: V3, playerR: number, lean?: { jam: number; dir: V3 }) {
    this.tick++; this.tokens = Math.min(BURST, this.tokens + PER_SECOND * dt); for (let k = 0; k < 3; k++) { this.pv[k] = (player[k] - this.player[k]) / dt; this.player[k] = player[k]; } const ps = Math.hypot(this.pv[0], this.pv[2]); if (ps > 1 && ps < 80) this.heading = [this.pv[0] / ps, 0, this.pv[2] / ps];
    const block: Blocker[] = [{ x: player[0], z: player[2], r: playerR * 0.4 }]; if (this.tick % 15 === 0) this.findHeavy(); block.push(...this.heavy); for (const c of this.list) if (c.driver || c.onRoad) block.push({ x: c.p1[0], z: c.p1[2], r: c.driver ? 0.6 : 0.9 });
    if (this.tick % 30 === 0) this.recycle(); if (this.tick % 4 === 0) this.loosen();
    for (const c of this.list) {
      // A car wedged between the player and a wall passes the push on, so it goes through the wall instead of being one.
      let push = 0; if (lean && lean.jam > 0.4 && !c.driver) { const dx = c.p1[0] - player[0], dz = c.p1[2] - player[2]; if (dx * dx + dz * dz < 30 && dx * lean.dir[0] + dz * lean.dir[2] > 1) { push = lean.jam; const k = 1250 * 5 * push * dt; this.ph.wake(c.body); this.ph.impulse(c.body, [lean.dir[0] * k, k * 0.2, lean.dir[2] * k], [c.p1[0], c.p1[1] + 0.3, c.p1[2]]);
        // These cars slide on their floor pan: lift it over the edge of a kerb or foundation slab.
        const D = this.d, H = this.ph.heap, low = H[c.bp + 9]; let step = -1; for (const r of [0.6, 1.2, 1.9, 2.6]) step = Math.max(step, D.ground(c.p1[0] + lean.dir[0] * r, c.p1[2] + lean.dir[2] * r)); if (low < step + 0.04 && low > step - 0.35 && c.v[1] < 0.9) this.ph.addVel(c.body, [lean.dir[0] * 0.15, 0.9 - c.v[1], lean.dir[2] * 0.15]); } }
      if (c.driver) { this.drive(c, dt, block); continue; } if (!c.awake && !push) continue;
      const s = Math.hypot(c.v[0], c.v[2]); if (s < 2.5 && !push) continue; const q = c.p1; this.d.thaw(q[0], q[1], q[2], 2.6); const [x, y, z, w] = [q[3], q[4], q[5], q[6]]; const sp = c.model.spec; const ax: V3 = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], ay: V3 = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], az: V3 = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]; const hits: RamHit[] = []; const h = this.ph.heap;
      const L = push && s < 4 ? lean!.dir : null, far = L ? 0.45 : 0; this.d.ram({ p: [q[0] + ay[0] * 0.25 + (L ? L[0] * far : 0), q[1] + ay[1] * 0.25 + (L ? 0.15 : 0), q[2] + ay[2] * 0.25 + (L ? L[2] * far : 0)], ax, ay, az, half: [sp.width / 2, 0.42, sp.length / 2], v: L ? [L[0] * 6, 0, L[2] * 6] : c.v, w: [h[c.mp + 4], h[c.mp + 5], h[c.mp + 6]], com: [q[0], q[1], q[2]], mass: MASS, push }, dt, hits); if (!push) for (const i of hits) this.ph.impulse(c.body, i.j, i.at);
    }
  }
  /** Rubble at rest is pinned and would stop a car like a kerbstone: free it before the bumpers of the traffic get there. (Destruction.thaw leaves the rubble of far-away houses alone; on the open road nothing can fall through a floor.) */
  private loosen() {
    const at: V3[] = []; for (const c of this.list) if (c.driver && c.driver.speed > 0.5) { const q = c.p1, f = Math.atan2(2 * (q[3] * q[5] + q[6] * q[4]), 1 - 2 * (q[3] * q[3] + q[4] * q[4])); at.push([q[0] + Math.sin(f) * 2.5, 0, q[2] + Math.cos(f) * 2.5]); } if (!at.length) return; const h = this.ph.heap;
    for (const a of this.d['actors']) { if (a.dead || !a.body || !(a.frozen || a.asleep) || h[a.bp + 9] > 0.6) continue; const R = 2.6 + a.r; if (!at.some(p => Math.abs(a.cur[0] - p[0]) < R && Math.abs(a.cur[2] - p[2]) < R)) continue; a.still = 0; a.asleep = false; if (a.frozen) { a.frozen = false; this.ph.thaw(a.body); } else this.ph.wake(a.body); }
  }
  /** Rubble on the road that no driver would try to push. */
  private findHeavy() { this.heavy.length = 0; for (const a of this.d['actors']) if (!a.dead && a.body && a.mass > 90 && a.v[0] ** 2 + a.v[2] ** 2 < 1 && onRoad(a.cur[0], a.cur[2])) { this.heavy.push({ x: a.cur[0], z: a.cur[2], r: Math.min(1, a.r * 0.4) }); if (this.heavy.length >= 40) break; } }
  post(dt: number) {
    const h = this.ph.heap; for (const c of this.list) {
      const act = this.ph.isActive(c.body, c.mp); c.dentT -= dt; const slow = !act || Math.hypot(h[c.mp], h[c.mp + 1], h[c.mp + 2]) < 0.3; c.still = slow ? c.still + dt : 0; if (slow) c.blame -= dt; if (!act) { if (c.awake) { c.awake = false; this.read(c); c.p0.set(c.p1); c.v = [0, 0, 0]; c.onRoad = !c.driver && onRoad(c.p1[0], c.p1[2]); this.draw(c, 1); } continue; } c.awake = true; const t = c.p0; c.p0 = c.p1; c.p1 = t; this.read(c); if (!c.driver && this.tick % 10 === 0) c.onRoad = onRoad(c.p1[0], c.p1[2]);
      const vx = h[c.mp], vy = h[c.mp + 1], vz = h[c.mp + 2]; const dx = vx - c.v[0], dy = vy - c.v[1], dz = vz - c.v[2], dv = Math.hypot(dx, dz) + Math.abs(dy) * 0.3; c.v = [vx, vy, vz]; const lim = c.driver ? 1.1 : 1.0;
      if (dv > lim) {
        this.assign(c); if (c.driver) { c.driver = null; this.ph.bi.SetFriction(c.body.GetID(), 0.5); c.model.setLights(true, false, false); }
        if (c.dentT <= 0) { c.dentT = 0.05; this.dent(c, [dx, dy, dz], dv); }
      }
    }
  }
  /** Was this hit the player's doing: his own bumper, or a car he has just sent flying? */
  private assign(c: NpcCar) {
    const x = c.p1[0], z = c.p1[2]; if (Math.hypot(this.player[0] - x, this.player[2] - z) < c.r + 2.6 && Math.hypot(this.pv[0], this.pv[2]) > 1.5) { c.blame = BLAME; return; }
    for (const o of this.list) if (o !== c && o.blame > 0 && Math.hypot(o.p1[0] - x, o.p1[2] - z) < c.r + o.r + 0.5) { c.blame = BLAME; return; }
  }
  private dent(c: NpcCar, d: V3, dv: number) {
    const q = new THREE.Quaternion(c.p1[3], c.p1[4], c.p1[5], c.p1[6]).invert(); const n = new THREE.Vector3(d[0], d[1] * 0.3, d[2]).normalize().applyQuaternion(q); const sp = c.model.spec; const k = 1 / Math.max(Math.abs(n.x) / (sp.width / 2), Math.abs(n.z) / (sp.length / 2), 1e-3); const p: V3 = [clamp(-n.x * k + (Math.random() - 0.5) * 0.8, -sp.width / 2, sp.width / 2), 0.6 + Math.random() * 0.2, clamp(-n.z * k + (Math.random() - 0.5) * 0.8, -sp.length / 2, sp.length / 2)];
    c.model.dent(p, [n.x, n.y, n.z], Math.min(0.42, dv * 0.045)); if (dv > 5) c.model.damage = Math.min(1, c.model.damage + (dv - 5) * 0.012); this.shed(c); if (c.blame > 0) { this.onCrash(c, c.p1[0], c.p1[1], c.p1[2], dv); if (c.model.damage >= BURNT) this.burn(c); }
  }
  /** Throw what the last dent broke off, as far as the budget allows; the rest hangs on until the next one. */
  private shed(c: NpcCar) {
    this.draw(c, 1); const g = c.model.group; for (const s of c.model.takeShattered()) { Cars.v.set(...s).applyQuaternion(g.quaternion).add(g.position); this.d['fx'].chips(MATS[Mat.Glass].chip, Cars.v.x, Cars.v.y, Cars.v.z, c.v[0] * 0.5, 1 + c.v[1] * 0.5, c.v[2] * 0.5, 16, 1.8); }
    if (this.tokens < 1) return; for (const l of c.model.takeLoose()) { this.tokens--; const o = l.mesh.position; this.throwOut(c, l.mesh, l.half, l.mass, o.x - g.position.x, o.z - g.position.z); }
  }
  private throwOut(c: NpcCar, m: THREE.Object3D, half: V3, mass: number, ox: number, oz: number) { const l = Math.hypot(ox, oz) || 1; this.onLoose(m, half, mass, [c.v[0] + ox / l * 2.5, c.v[1] + 1.5, c.v[2] + oz / l * 2.5]); }
  /** Fire: black paint, no lights, no glass, no driver, wheels off. */
  private burn(c: NpcCar) {
    if (c.wreck) return; c.wreck = true; c.driver = null; this.ph.bi.SetFriction(c.body.GetID(), 0.6); const m = c.model, sp = m.spec; m.damage = 1;
    for (const [x, y, z] of [[0, 1, 1], [0, 1, -1], [1, 0.9, 0], [-1, 0.9, 0], [0.7, 0.5, 1], [-0.7, 0.5, 1], [0.7, 0.5, -1], [-0.7, 0.5, -1]]) m.dent([x * sp.width / 2, y, z * sp.length / 2], [-x, -0.2, -z], 0.4);
    const u = Cars.coat(m).uPaint.value; c.paint = u.getHex(); u.setHex(0x0d0b0a); m.setLights(false, false, false); this.shed(c);
    // The body drops onto its belly when the wheels go.
    const g = m.group; m.wheels.forEach(w => { w.visible = false; if (this.tokens < 1) return; this.tokens--; g.updateWorldMatrix(true, true); const k = (w as THREE.Mesh).clone(); w.matrixWorld.decompose(k.position, k.quaternion, k.scale); k.visible = true; this.throwOut(c, k, [sp.wheelWidth / 2, sp.wheelRadius * 0.9, sp.wheelRadius * 0.9], 18, k.position.x - g.position.x, k.position.z - g.position.z); }); c.drop = sp.wheelRadius * 0.62;
    Cars.others(m).forEach(o => { o.visible = false; }); this.draw(c, 1); this.onWreck(c.p1[0], c.p1[1], c.p1[2]);
  }
  private static coat(m: CarModel) { return (m.materials[0] as ReturnType<typeof carMaterial>).car; }
  /** Whatever sits in the car besides bodywork, glass and wheels: the driver. */
  private static others(m: CarModel) { return m.group.children.slice(2).filter(o => !m.wheels.includes(o)); }
  /**
   * A tank against the cars around it. Every spot of a car's body has a height. Where the underside of the tank is lower, the spot
   * is pushed down at a limited speed and pushes back, weakly while there is only a roof or a hood to fold and hard once it is a
   * block of metal, so the tank climbs what it crushes. A touch only shoves the car: it takes a moment of leaning on it, or
   * speed, for the tracks to bite and pull the tank up.
   */
  under(dt: number, tank: Tank) {
    const T: V3 = [tank.pos[0], tank.pos[1], tank.pos[2]], /** m/s: metal folds faster under a fast tank */ fall = 2 + tank.absSpeed * 0.4;
    for (const c of this.list) {
      if (Math.hypot(c.p1[0] - T[0], c.p1[2] - T[2]) > c.r + 6) { c.bite = 0; continue; }
      const q = c.p1, [x, y, z, w] = [q[3], q[4], q[5], q[6]], sp = c.model.spec, X: V3 = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], Y: V3 = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], Z: V3 = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
      const at = (a: number, b: number, d: number): V3 => [0, 1, 2].map(k => q[k] + X[k] * a + Y[k] * (b - c.com[1]) + Z[k] * d) as V3; const mid = tank.toLocal(at(0, 0, 0));
      // Lying on its side or thrown on top it is an ordinary obstacle.
      const own = Y[1] > 0.75 && mid[1] < 0.9; if (own !== c.own) { c.own = own; this.ph.setLayer(c.body, own ? Layer.Auto : Layer.Big); } if (!own) continue;
      const bow: V3 = [0, 0, 0]; let nb = 0, load = 0, sunk = 0; const g = 0.25 + 0.75 * c.bite;
      for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) {
        const k = i + GX * j, cap = c.caps[k], lx = ((i + 0.5) / GX - 0.5) * sp.width, lz = ((j + 0.5) / GZ - 0.5) * sp.length, W = at(lx, cap, lz), l = tank.toLocal(W), u = tank.underside(l[0], l[2]); if (!(l[1] > u)) continue; const pen = l[1] - u, hard = 1 - clamp((cap - PRESSED) / (c.model.tops[k] - PRESSED), 0, 1);
        if (Math.abs(l[2]) > 1.9 || Math.abs(mid[0]) > 1.6) { nb++; for (let e = 0; e < 3; e++) bow[e] += W[e]; }
        const v = tank.velAt(W)[1], F = (4000 + 38000 * hard ** 3) * Math.min(1, pen / 0.1) * clamp(1 - v * 0.9, 0, 2) * g; load += F; this.ph.impulse(tank.body, [0, F * dt, 0], W);
        const n = Math.max(PRESSED, cap - Math.min(pen, fall * Math.min(1, pen / 0.12) * g * dt)); if (n < cap) { c.caps[k] = n; sunk += cap - n; }
      }
      if (!nb && !load) { c.bite = Math.max(0, c.bite - dt); continue; }
      this.ph.wake(c.body); c.awake = true; c.still = 0; c.blame = BLAME; if (c.driver) { c.driver = null; c.model.setLights(true, false, false); } this.ph.bi.SetFriction(c.body.GetID(), 0.6);
      const push = (J: V3, p: V3) => { this.ph.impulse(c.body, J, p); for (let e = 0; e < 3; e++) c.v[e] += J[e] / MASS; }; // c.v too, or it would count as a crash
      if (nb) {
        const p: V3 = [bow[0] / nb, bow[1] / nb, bow[2] / nb], tv = tank.velAt(p), side = Math.abs(mid[2]) < 2 && Math.abs(mid[0]) > 1.6, n = side ? tank.right : tank.fwd, s = Math.sign(side ? mid[0] : mid[2]) || 1, rel = ((tv[0] - c.v[0]) * n[0] + (tv[2] - c.v[2]) * n[2]) * s;
        if (rel > 0) {
          const J = Math.min(rel * MASS * 0.5, 30000 * (1 - 0.85 * c.bite) * dt); push([n[0] * s * J, 0, n[2] * s * J], [p[0], q[1], p[2]]); this.ph.impulse(tank.body, [-n[0] * s * J, 0, -n[2] * s * J], tank.comW());
          if (rel > 0.7 && c.dentT <= 0) { c.dentT = 0.22; const d: V3 = [p[0] - q[0], 0, p[2] - q[2]], lx = d[0] * X[0] + d[2] * X[2], lz = d[0] * Z[0] + d[2] * Z[2], e = 1 / Math.max(Math.abs(lx) / (sp.width / 2), Math.abs(lz) / (sp.length / 2), 0.2); c.model.dent([lx * e, 0.65, lz * e], [(n[0] * X[0] + n[2] * X[2]) * s, -0.1, (n[0] * Z[0] + n[2] * Z[2]) * s], Math.min(0.32, 0.05 + rel * 0.045)); this.shed(c); this.onCrash(c, p[0], 0.7, p[2], Math.min(8, 1 + rel)); }
        }
        c.bite = Math.min(1, c.bite + dt * (0.55 + Math.max(0, rel - 2.5) * 1.1));
      }
      // Under the tracks it stays where it is: they stand still where they touch it.
      if (load) { const s = Math.hypot(c.v[0], c.v[2]), J = Math.min(s * MASS * 0.6, load * dt) * c.bite ** 2; if (s > 0.01) push([-c.v[0] / s * J, Math.min(0, -c.v[1]) * MASS * 0.5, -c.v[2] / s * J], [q[0], q[1], q[2]]); }
      if (sunk) this.fold(c, sunk, at);
    }
  }
  /** Show, sound and settle what the tank has pushed down. */
  private fold(c: NpcCar, sunk: number, at: (a: number, b: number, d: number) => V3) {
    c.sunk += sunk; if ((this.tick + c.index) % 3) return; const m = c.model, sp = m.spec; let full = 0, now = 0, hit = -1; for (let k = 0; k < c.caps.length; k++) { full += m.tops[k] - PRESSED; now += c.caps[k] - PRESSED; if (hit < 0 && !c.torn[k] && c.caps[k] < m.tops[k] * 0.8) hit = k; } c.flat = 1 - now / full; m.press(c.caps); c.drop *= 0.95;
    if (hit >= 0) { c.torn[hit] = 1; m.dent([((hit % GX + 0.5) / GX - 0.5) * sp.width, c.caps[hit], ((Math.floor(hit / GX) + 0.5) / GZ - 0.5) * sp.length], [0, -1, 0], 0.24); this.shed(c); }
    if (c.flat > 0.1 && m.damage < 0.6) m.damage = 0.6; if (c.flat > 0.15) { m.setLights(false, false, false); Cars.others(m).forEach(o => { o.visible = false; }); }
    if (c.sunk > 1.6) { const i = hit >= 0 ? hit : 0, p = at(((i % GX + 0.5) / GX - 0.5) * sp.width, c.caps[i], ((Math.floor(i / GX) + 0.5) / GZ - 0.5) * sp.length); this.onCrunch(p[0], p[1], p[2], Math.min(1, c.sunk / 4)); c.sunk = 0; }
    if (c.flat > 0.5 && !c.counted) { c.counted = true; this.onFlat(c.p1[0], 0.5, c.p1[2]); }
    if (c.flat > c.solid + 0.06) { c.solid = c.flat; this.reshape(c); }
  }
  /** Collision shape for everything but the tank: a row of blocks as high as what is left. */
  private reshape(c: NpcCar) {
    const sp = c.model.spec, J = this.ph.J, dz = sp.length / GZ; const kids: { shape: any; p: V3 }[] = []; for (let j = 0; j < GZ; j++) { let h = 0; for (let i = 0; i < GX; i++) h += c.caps[i + GX * j] / GX; h = Math.max(0.12, h / 2 - 0.02); kids.push({ shape: this.ph.box([sp.width / 2 - 0.08, h, dz / 2], 300, 0.02), p: [0, h + 0.02, (j + 0.5) * dz - sp.length / 2] }); }
    const comp = this.ph.compound(kids), g = comp.GetCenterOfMass(), sh = new J.OffsetCenterOfMassShape(comp, new J.Vec3(-g.GetX(), c.com[1] - g.GetY(), -g.GetZ())); this.ph.bi.SetShape(c.body.GetID(), sh, false, J.EActivation_Activate); comp.Release(); for (const k of kids) k.shape.Release();
  }
  /** As good as new. */
  private round(c: NpcCar) { c.bite = c.sunk = c.solid = 0; c.counted = false; if (!c.flat) return; c.flat = 0; c.caps.set(c.model.tops); c.torn.fill(0); Cars.others(c.model).forEach(o => { o.visible = true; }); this.ph.bi.SetShape(c.body.GetID(), c.shape, false, this.ph.J.EActivation_Activate); }
  /** Distance along a line to the first car, Infinity = none. */
  trace(p: V3, d: V3, len: number) { let best = Infinity; for (const c of this.list) { const r = c.model.spec.width / 2 + 0.1, y = c.flat > 0.5 ? 0.3 : 0.75, ox = p[0] - c.p1[0], oy = p[1] - y, oz = p[2] - c.p1[2], q = c.p1, f = Math.atan2(2 * (q[3] * q[5] + q[6] * q[4]), 1 - 2 * (q[3] * q[3] + q[4] * q[4])); for (const e of [-1.2, 0, 1.2]) { const x = ox - Math.sin(f) * e, z = oz - Math.cos(f) * e, b = x * d[0] + oy * d[1] + z * d[2], g = b * b - (x * x + oy * oy + z * z) + r * r; if (g > 0) { const t = -b - Math.sqrt(g); if (t > 0 && t < len && t < best) best = t; } } } return best; }

  /** An explosion: dents, a shove, and the closest cars burn out. */
  blast(x: number, z: number, r: number) {
    for (const c of this.list) {
      const nx = c.p1[0] - x, nz = c.p1[2] - z, q = Math.hypot(nx, nz), R = r * 1.3; if (q > R) continue; const k = 1 - q / R, ux = nx / (q || 1), uz = nz / (q || 1); c.blame = BLAME * 2; if (c.driver) { c.driver = null; this.ph.bi.SetFriction(c.body.GetID(), 0.5); }
      this.ph.wake(c.body); this.ph.impulse(c.body, [ux * k * 8000, k * 7000, uz * k * 8000], [c.p1[0] + 0.5, c.p1[1], c.p1[2]]); c.awake = true; const Q = new THREE.Quaternion(c.p1[3], c.p1[4], c.p1[5], c.p1[6]).invert(), n = new THREE.Vector3(ux, 0, uz).applyQuaternion(Q), sp = c.model.spec, e = 1 / Math.max(Math.abs(n.x) / (sp.width / 2), Math.abs(n.z) / (sp.length / 2), 1e-3);
      for (let i = 0; i < 1 + Math.round(k * 5); i++) c.model.dent([clamp(-n.x * e + (Math.random() - 0.5) * 1.4, -sp.width / 2, sp.width / 2), 0.4 + Math.random() * 0.9, clamp(-n.z * e + (Math.random() - 0.5) * 2, -sp.length / 2, sp.length / 2)], [n.x, -0.1, n.z], 0.12 + 0.3 * k);
      c.model.damage = Math.min(1, c.model.damage + k * 0.6); this.shed(c); if (k > 0.5 || c.model.damage >= BURNT) this.burn(c);
    }
  }

  /** Far from the player, and behind the camera or lost in the distance. */
  private hidden(x: number, z: number) {
    const dx = x - this.cam.x, dz = z - this.cam.z, q = Math.hypot(dx, dz); if (Math.hypot(x - this.player[0], z - this.player[2]) < 90 || q < 90) return false; let fx = this.player[0] - this.cam.x, fz = this.player[2] - this.cam.z; if (Math.hypot(fx, fz) < 2.5) [fx, , fz] = this.heading; return q > 190 || (dx * fx + dz * fz) / (q * Math.hypot(fx, fz)) < 0.2;
  }
  /** Crashed or jammed traffic is replaced where nobody looks: the same car, repaired, on a free stretch elsewhere. */
  private recycle() {
    for (const c of this.list) {
      if (!c.traffic || c.still < (c.driver ? 20 : c.wreck ? 60 : 20) || !this.hidden(c.p1[0], c.p1[2])) continue;
      for (let k = 0; k < 12; k++) {
        const ri = Math.floor(Math.random() * roads.length), r = roads[ri], dir = Math.random() < 0.5 ? 1 : -1; const at = roads.filter(q => q.axis !== r.axis).map(q => q.at).sort((a, b) => a - b), i = Math.floor(Math.random() * (at.length - 1)); const t = at[i] + (at[i + 1] - at[i]) * (0.3 + Math.random() * 0.4), p = this.lane(ri, dir, t);
        if (!this.hidden(p[0], p[2]) || this.list.some(o => Math.hypot(o.p1[0] - p[0], o.p1[2] - p[2]) < 14) || this.heavy.some(o => Math.hypot(o.x - p[0], o.z - p[2]) < 12)) continue;
        const yaw = r.axis === 'x' ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI); this.ph.setPose(c.body, [p[0], 0.02, p[2]], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)]); this.ph.setVel(c.body, [0, 0, 0], [0, 0, 0]); this.ph.bi.SetFriction(c.body.GetID(), 0.05);
        this.round(c); const m = c.model; if (c.wreck) { Cars.coat(m).uPaint.value.setHex(c.paint); m.wheels.forEach(w => { w.visible = true; }); Cars.others(m).forEach(o => { o.visible = true; }); } m.repair(); m.setLights(true, false, false);
        c.wreck = false; c.drop = 0; c.blame = 0; c.still = 0; c.onRoad = false; c.awake = true; c.v = [0, 0, 0]; this.read(c); c.p0.set(c.p1); this.draw(c, 1); c.driver = { road: ri, dir, path: this.route(ri, dir, t), speed: 0, honk: 0 }; return;
      }
    }
  }
  private static q0 = new THREE.Quaternion(); private static q1 = new THREE.Quaternion(); private static v = new THREE.Vector3();
  private draw(c: NpcCar, a: number) {
    const g = c.model.group, p = c.p0, q = c.p1; Cars.q0.set(p[3], p[4], p[5], p[6]); Cars.q1.set(q[3], q[4], q[5], q[6]); g.quaternion.copy(Cars.q0.slerp(Cars.q1, a)); Cars.v.set(0, -c.com[1] - (c.drop && c.drop * Math.max(0, 1 - 2 * (q[3] * q[3] + q[5] * q[5]))), 0).applyQuaternion(g.quaternion); g.position.set(p[0] + (q[0] - p[0]) * a + Cars.v.x, p[1] + (q[1] - p[1]) * a + Cars.v.y, p[2] + (q[2] - p[2]) * a + Cars.v.z); if (c.driver) for (const w of c.model.wheels) w.rotation.x = c.spin;
  }
  /** Cars further away than this are not drawn, m. */ range = 260;
  /** Full detail up to this distance, m. */ sharp = 60;
  frame(a: number, cam: THREE.Vector3) { this.cam.copy(cam); for (const c of this.list) { const g = c.model.group; g.visible = Math.abs(g.position.x - cam.x) + Math.abs(g.position.z - cam.z) < this.range; c.model.far(Math.hypot(g.position.x - cam.x, g.position.z - cam.z) > this.sharp); if (c.awake) this.draw(c, a); } }
}
/** Panels and wheels thrown at once at most, and per second after that. */
const BURST = 10, PER_SECOND = 5, MASS = 1250, /** s a car stays the player's fault after it came to rest */ BLAME = 6;
/** Damage at which a car catches fire. */
const BURNT = 0.92;
/** Close enough to a lane to be in the way. Driveways are further out. */
const onRoad = (x: number, z: number) => roads.some(r => { const [a, b] = r.axis === 'x' ? [x, z] : [z, x]; return Math.abs(b - r.at) < ROAD_W / 2 + 0.6 && a > r.from - 4 && a < r.to + 4; });
