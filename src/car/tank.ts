import type { V3 } from '../core/math.ts';
import { clamp } from '../core/math.ts';
import type { RamBox } from '../core/destruct.ts';
import { Layer, type Physics } from '../core/physics.ts';
import { Chassis, type DriveInput, type Ground, type Surface, type VehicleSpec } from './chassis.ts';

/** Where the running gear sits, metres in tank space. Shared by the physics and the model. */
export const GEAR = { half: 1.2, wheels: [-1.56, -0.78, 0, 0.78, 1.56], r: 0.35, belt: 0.055, hub: 0.405, sprocket: [-2.3, 0.74, 0.3] as V3, idler: [2.3, 0.74, 0.27] as V3, rollers: [[-1.1, 0.93, 0.1], [0, 0.95, 0.1], [1.1, 0.93, 0.1]] as V3[], width: 0.46 };
const TOP = 13, BOOST = 18, REVERSE = 7, /** rad/s at full lock */ TURN = 1.55, N = GEAR.wheels.length;

/** Side view of what a car gets under: [z, y] from the back to the front. */
const BELT = [[-2.63, 0.74], [-2.36, 0.44], [-1.62, 0], [1.62, 0], [2.36, 0.44], [2.63, 0.74]], BELLY = [[-2.5, 1.12], [-2.3, 0.6], [-1.9, 0.46], [1.5, 0.46], [2.4, 0.86], [2.55, 1.12]];
const along = (P: number[][], z: number) => { for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i]; if (z >= a[0] && z <= b[0]) return a[1] + (b[1] - a[1]) * (z - a[0]) / (b[0] - a[0]); } return Infinity; };

/**
 * Tracked vehicle. Each track runs at its own speed and that is the only thing that steers: the slower one is what the tank
 * turns around. Jolt supplies suspension and track grip through rows of road wheels whose spin is dictated by their track.
 */
export class Tank extends Chassis {
  readonly mass = 30000;
  /** 0 = left (+x), 1 = right. v = belt speed, m/s; run = how far it has travelled, m. */
  tracks = [0, 1].map(() => ({ v: 0, run: 0, prun: 0, contact: 0, slip: 0, surface: 'asphalt' as Surface }));
  /** Left row first, rear to front. */
  wheels = Array.from({ length: N * 2 }, () => ({ susp: 0.22, psusp: 0.22, contact: false, x: 0, y: 0, z: 0 }));
  private readonly rest = 0.22; private demand = 0;

  constructor(ph: Physics, spec: VehicleSpec, at: V3, yaw: number, private surfaceAt: Ground) {
    super(ph, spec); const J = ph.J; const comp = ph.compound(spec.hulls.map(h => ({ shape: ph.hull(h, 300), p: [0, 0, 0] as V3 }))); const c0 = comp.GetCenterOfMass(); this.com = [0, 0.68, 0];
    const sh = new J.OffsetCenterOfMassShape(comp, new J.Vec3(-c0.GetX(), 0.68 - c0.GetY(), -c0.GetZ())); sh.AddRef();
    this.body = ph.body(sh, at, [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], true, Layer.Car, { mass: this.mass, friction: 0.2, restitution: 0, linDamp: 0.02, angDamp: 0.5, maxAng: 4 }); // no continuous collision, see Vehicle
    this.body.SetAllowSleeping(false); ph.heavy = J.getPointer(this.body); this.bp = ph.bodyPtr(this.body); this.mp = ph.motionPtr(this.body);
    const vs = new J.VehicleConstraintSettings(); vs.mMaxPitchRollAngle = Math.PI; vs.mWheels.clear();
    for (const s of [1, -1]) for (const z of GEAR.wheels) {
      const w = new J.WheelSettingsWV(); w.mPosition = new J.Vec3(s * GEAR.half, GEAR.hub + this.rest, z); w.mRadius = GEAR.hub; w.mWidth = GEAR.width; w.mSuspensionMinLength = 0.06; w.mSuspensionMaxLength = 0.22 + 9.81 / (2 * Math.PI * 1.6) ** 2; w.mSuspensionPreloadLength = 0;
      const q = 2 * Math.PI * 1.6, m = this.mass / (2 * N); w.mSuspensionSpring.mMode = J.ESpringMode_StiffnessAndDamping; w.mSuspensionSpring.mStiffness = m * q * q; w.mSuspensionSpring.mDamping = 2 * 0.55 * m * q; w.mMaxSteerAngle = 0; w.mMaxHandBrakeTorque = 0; w.mMaxBrakeTorque = 0; w.mAngularDamping = 0;
      w.mInertia = this.mass / (2 * N) * GEAR.hub * GEAR.hub; // the belt can move its share of the hull to its own speed in one step, grip permitting
      for (const [c, f] of [[w.mLateralFriction, 0.6], [w.mLongitudinalFriction, 1.05]] as const) { c.Clear(); c.AddPoint(0, f); c.AddPoint(1, f); } vs.mWheels.push_back(w);
    }
    const cs = new J.WheeledVehicleControllerSettings(); cs.mTransmission.mMode = J.ETransmissionMode_Manual; cs.mDifferentials.clear(); vs.mController = cs; vs.mAntiRollBars.clear();
    const con = this.con = new J.VehicleConstraint(this.body, vs); const tester = new J.VehicleCollisionTesterCastCylinder(Layer.Track, 0.1); con.SetVehicleCollisionTester(tester);
    ph.sys.AddConstraint(con); const sl = new J.VehicleConstraintStepListener(con); ph.sys.AddStepListener(sl); this.listener = sl; this.keep.push(vs, tester, sl); this.read(); this.mark();
  }

  /** The hull clears its own path: whatever stands in front of thirty tonnes gives way even at walking pace. */
  ramBoxes(_push: number, _dir = 1): RamBox[] {
    const s = this.spec, d = Math.abs(this.demand), lean = d > 0.5 ? 0.12 : 0, dir = Math.sign(this.demand) || 1; const base = { ax: this.right, ay: this.up, az: this.fwd, v: this.vel, w: this.ang, com: this.comW(), mass: this.mass, push: Math.min(3, d * 0.6) };
    return [{ ...base, p: this.world([0, 0.98, dir * lean]), half: [s.width / 2 + 0.03, 0.6, s.length / 2 + 0.05 + lean] }, { ...base, p: this.world([0, 1.95, -0.1]), half: [1.05, 0.45, 1.6] }, /* the slice on the roof, wherever the turret points */ { ...base, p: this.world([0, 2.55, 0]), half: [0.7, 0.3, 0.75] }];
  }

  /** Height of the lowest metal above a point under the tank, tank space: a track inside its band, the belly between them, nothing outside. */
  underside(x: number, z: number): number { const a = Math.abs(x); return a > 1.47 ? Infinity : along(a > 0.9 ? BELT : BELLY, z); }
  /** Velocity of a world point fixed to the hull. */
  velAt(p: V3): V3 { const c = this.comW(), w = this.ang, x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2]; return [this.vel[0] + w[1] * z - w[2] * y, this.vel[1] + w[2] * x - w[0] * z, this.vel[2] + w[0] * y - w[1] * x]; }

  update(inp: DriveInput, dt: number) {
    this.mark(); const sp = this.speed, w = this.ang, up = this.up, hw = GEAR.half; const yaw = w[0] * up[0] + w[1] * up[1] + w[2] * up[2];
    this.boosting = inp.boost && this.boostFuel > 0.02 && inp.throttle > 0 && this.onGround > 1; this.boostFuel = clamp(this.boostFuel + (this.boosting ? -0.2 : 0.06) * dt, 0, 1);
    // what the driver asks of each track
    const stop = inp.handbrake, go = stop ? 0 : inp.throttle > 0 ? inp.throttle * (this.boosting ? BOOST : TOP) : -inp.brake * REVERSE; const st = clamp(inp.steer, -1, 1), a = Math.abs(st); let outer = go, inner = go;
    if (a > 0.05 && !stop) {
      // The inner track runs slower by what the turn needs: at low speed that means it stands still, and with the throttle off the outer one walks the tank around it.
      if (Math.abs(go) > 0.5) { outer = go * (1 - 0.35 * a); inner = Math.sign(go) * Math.max(0, Math.abs(this.tracks[st > 0 ? 0 : 1].v) - a * TURN * 2 * hw); } else outer = a * TURN * 2 * hw;
    }
    // steering right slows the right track; in reverse the inner side stays the same, so the tail swings the way a car's would
    const want = st > 0 ? [outer, inner] : [inner, outer]; this.demand = Math.abs(go) > 0.5 ? go : a > 0.05 && !stop ? 2 : 0;
    this.tracks.forEach((t, i) => {
      const s = i ? -1 : 1, here = sp - yaw * s * hw; const slow = Math.abs(want[i]) < Math.abs(t.v) || want[i] * t.v < 0; const rate = (stop ? 16 : slow ? 13 : this.boosting ? 9 : 6.5) * dt; t.v += clamp(want[i] - t.v, -rate, rate);
      // A belt never gets far ahead of the ground, so nothing is stored up against a wall that could throw the tank forward afterwards.
      t.v = clamp(t.v, here - 2.2, here + 2.2); if (this.onGround === 0) t.v += (want[i] - t.v) * Math.min(1, dt * 3); if (Math.abs(t.v) < 0.03 && want[i] === 0) t.v = 0; if (Math.abs(t.v - want[i]) < 0.02) t.v = want[i];
    });
    // Stick centred: the steering clutches lock the tracks together again, or the tank would go on turning until both reach full speed.
    if (a <= 0.05) { const [l, r] = this.tracks, q = clamp((l.v - r.v) / 2, -9 * dt, 9 * dt); l.v -= q; r.v += q; }
    for (let i = 0; i < N * 2; i++) this.con.GetWheel(i).SetAngularVelocity(this.tracks[i < N ? 0 : 1].v / GEAR.hub);
    // Skid steering: the belts drag the hull around at the rate their speeds differ. Side grip alone would fight that.
    const both = Math.min(1, (this.tracks[0].contact + this.tracks[1].contact) / 4); if (both > 0) { const tgt = (this.tracks[1].v - this.tracks[0].v) / (2 * hw), k = clamp(tgt - yaw, -5 * dt, 5 * dt) * both; this.ph.setVel(this.body, this.vel, [w[0] + up[0] * k, w[1] + up[1] * k, w[2] + up[2] * k]); }
    // wedged with the belly on rubble
    if (this.jam > 0.2 && Math.abs(sp) < 1.5 && this.demand) { const f = this.mass * 5 * this.jam * Math.sign(go) * dt; this.ph.impulse(this.body, [this.fwd[0] * f, this.fwd[1] * f, this.fwd[2] * f], this.comW()); }
    // Low and heavy: it leans back onto its tracks instead of lying down on a side or standing up against a wall.
    if (up[1] < 0.93) { this.read(); const k = 9 * dt, v = this.ang; this.ph.setVel(this.body, this.vel, [v[0] - up[2] * k - v[0] * dt, v[1], v[2] + up[0] * k - v[2] * dt]); }
    if (up[1] < 0.4 && this.absSpeed < 3) { this.flip += dt; if (this.flip > 0.8) { this.recover(); this.flip = 0; } } else this.flip = 0;
  }

  post(dt: number) {
    this.read(); const up = this.up, yaw = this.ang[0] * up[0] + this.ang[1] * up[1] + this.ang[2] * up[2]; let g = 0;
    this.tracks.forEach((t, i) => {
      t.prun = t.run; t.run += t.v * dt; t.contact = 0; let y = 0, x = 0, z = 0;
      for (let k = 0; k < N; k++) { const w = this.con.GetWheel(i * N + k), o = this.wheels[i * N + k]; o.psusp = o.susp; o.contact = w.HasContact(); o.susp = w.GetSuspensionLength(); if (o.contact) { t.contact++; const p = w.GetContactPosition(); o.x = p.GetX(); o.y = p.GetY(); o.z = p.GetZ(); y = Math.max(y, o.y); x = o.x; z = o.z; } }
      t.slip = t.contact ? Math.hypot(t.v - (this.speed - yaw * (i ? -1 : 1) * GEAR.half), Math.abs(yaw) * 0.9) : 0; if (t.contact) t.surface = y > 0.25 ? 'rubble' : this.surfaceAt(x, z); g += t.contact;
    });
    this.onGround = g; this.airTime = g ? 0 : this.airTime + dt; const v = Math.max(Math.abs(this.tracks[0].v), Math.abs(this.tracks[1].v)); this.rpm += (clamp(0.12 + v / TOP * 0.6 + (this.demand ? 0.14 : 0) + (this.boosting ? 0.14 : 0), 0, 1) - this.rpm) * Math.min(1, dt * 4); this.gear = this.demand < 0 ? -1 : v < 0.1 ? 0 : 1 + Math.min(3, Math.floor(v / 4));
  }
  /** Height of the hub of a road wheel above its place in the model. */
  lift(i: number, a: number) { const w = this.wheels[i]; return this.rest - (w.psusp + (w.susp - w.psusp) * a); }
  run(i: number, a: number) { const t = this.tracks[i]; return t.prun + (t.run - t.prun) * a; }
  override place(x: number, y: number, z: number, yaw: number) { super.place(x, y, z, yaw); for (const t of this.tracks) t.v = 0; }
}
