import type { V3 } from '../core/math.ts';
import { clamp, lerp } from '../core/math.ts';
import type { RamBox, RamHit } from '../core/destruct.ts';
import { Layer, type Physics } from '../core/physics.ts';
import { Chassis, type DriveInput, type Ground, type Surface, type VehicleSpec } from './chassis.ts';

export type { DriveInput, Surface, VehicleSpec };

const FINAL_DRIVE = 3.7;

/** Physical delivery car: Jolt wheeled vehicle (engine, gearbox, differentials, tyre curves) plus light driving assists. */
export class Vehicle extends Chassis {
  private ctl: any; readonly mass = 1280;
  wheels = Array.from({ length: 4 }, () => ({ susp: 0.2, psusp: 0.2, spin: 0, pspin: 0, steer: 0, contact: false, slip: 0, x: 0, y: 0, z: 0, surface: 'asphalt' as Surface }));
  grip = 1; private steer = 0; /** s left during which wheelspin built up against an obstacle is bled off. */ private snag = 0;
  readonly restLen: number;

  constructor(ph: Physics, spec: VehicleSpec, at: V3, yaw: number, private surfaceAt: Ground) {
    super(ph, spec); const J = ph.J; const kids = spec.hulls.map(h => ({ shape: ph.hull(h, 300), p: [0, 0, 0] as V3 })); const comp = ph.compound(kids);
    const c0 = comp.GetCenterOfMass(); const com: V3 = [0, spec.wheelRadius + 0.16, 0.08]; // low and slightly forward: hard to roll, easy to slide
    const off = new J.Vec3(com[0] - c0.GetX(), com[1] - c0.GetY(), com[2] - c0.GetZ()); const sh = new J.OffsetCenterOfMassShape(comp, off); sh.AddRef(); this.com = com;
    this.body = ph.body(sh, at, [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], true, Layer.Car, { mass: this.mass, friction: 0.25, restitution: 0.08, linDamp: 0.02, angDamp: 0.35, maxAng: 9 });
    // No continuous collision for the car: Jolt would stop it for a step at every splinter it touches while its speed stays, so it stuck and then shot ahead.
    this.body.SetAllowSleeping(false); ph.heavy = J.getPointer(this.body); this.bp = ph.bodyPtr(this.body); this.mp = ph.motionPtr(this.body);
    const vs = new J.VehicleConstraintSettings(); vs.mMaxPitchRollAngle = Math.PI; vs.mWheels.clear();
    const smin = 0.08, smax = 0.34; this.restLen = 0.2; const wb = spec.wheelBase / 2, tr = spec.track / 2;
    [[tr, wb], [-tr, wb], [tr, -wb], [-tr, -wb]].forEach(([x, z], i) => {
      const w = new J.WheelSettingsWV(); const front = i < 2;
      w.mPosition = new J.Vec3(x, spec.hubY + this.restLen, z); w.mRadius = spec.wheelRadius; w.mWidth = spec.wheelWidth; w.mSuspensionMinLength = smin; w.mSuspensionMaxLength = smax; w.mSuspensionPreloadLength = 0;
      w.mSuspensionSpring.mFrequency = front ? 1.95 : 2.05; w.mSuspensionSpring.mDamping = 0.55; w.mMaxSteerAngle = front ? 0.62 : 0; w.mMaxHandBrakeTorque = front ? 0 : 6000; w.mMaxBrakeTorque = front ? 3200 : 2100; w.mInertia = 0.9;
      const lat = w.mLateralFriction; lat.Clear(); lat.AddPoint(0, 0); lat.AddPoint(4, 1.35); lat.AddPoint(9, 1.45); lat.AddPoint(25, 1.12); lat.AddPoint(90, 0.95);
      const lon = w.mLongitudinalFriction; lon.Clear(); lon.AddPoint(0, 0); lon.AddPoint(0.07, 1.5); lon.AddPoint(0.25, 1.35); lon.AddPoint(1, 1.05);
      vs.mWheels.push_back(w);
    });
    const cs = new J.WheeledVehicleControllerSettings(); const e = cs.mEngine; e.mMaxTorque = 520; e.mMinRPM = 900; e.mMaxRPM = 7200; e.mInertia = 0.28; const nt = e.mNormalizedTorque; nt.Clear(); nt.AddPoint(0, 0.75); nt.AddPoint(0.35, 0.98); nt.AddPoint(0.7, 1); nt.AddPoint(1, 0.78);
    const t = cs.mTransmission; t.mMode = J.ETransmissionMode_Auto; t.mGearRatios.clear(); for (const g of [3.1, 2.0, 1.42, 1.08, 0.85]) t.mGearRatios.push_back(g); t.mReverseGearRatios.clear(); t.mReverseGearRatios.push_back(-3.0); t.mSwitchTime = 0.12; t.mClutchReleaseTime = 0.12; t.mSwitchLatency = 0.25; t.mShiftUpRPM = 6300; t.mShiftDownRPM = 2900; t.mClutchStrength = 12;
    cs.mDifferentials.clear(); for (const [l, r, q] of [[0, 1, 0.42], [2, 3, 0.58]]) { const d = new J.VehicleDifferentialSettings(); d.mLeftWheel = l; d.mRightWheel = r; d.mEngineTorqueRatio = q; d.mDifferentialRatio = FINAL_DRIVE; d.mLimitedSlipRatio = 1.25; cs.mDifferentials.push_back(d); }
    vs.mController = cs; vs.mAntiRollBars.clear(); for (const [l, r, k] of [[0, 1, 1600], [2, 3, 1200]]) { const a = new J.VehicleAntiRollBar(); a.mLeftWheel = l; a.mRightWheel = r; a.mStiffness = k; vs.mAntiRollBars.push_back(a); }
    const con = this.con = new J.VehicleConstraint(this.body, vs); const tester = new J.VehicleCollisionTesterCastCylinder(Layer.Wheel, 0.08); con.SetVehicleCollisionTester(tester);
    const cb = new J.VehicleConstraintCallbacksJS(); cb.GetCombinedFriction = (i: number, _d: number, tf: number, _b: number, _s: number) => { const w = this.wheels[i]; const s = w.surface; return tf * this.grip * (s === 'grass' ? 0.74 : s === 'rubble' ? 0.85 : 1); };
    cb.OnPreStepCallback = () => { }; cb.OnPostCollideCallback = () => { }; cb.OnPostStepCallback = () => { }; cb.SetVehicleConstraint(con);
    ph.sys.AddConstraint(con); const sl = new J.VehicleConstraintStepListener(con); ph.sys.AddStepListener(sl); this.listener = sl; this.ctl = J.castObject(con.GetController(), J.WheeledVehicleController);
    this.keep.push(vs, cb, tester, sl); this.read(); this.mark();
  }

  /** Two boxes (body, cabin) for pre-emptive wall breaking. */
  ramBoxes(push: number, dir = 1): RamBox[] {
    // Leaning on a jam of furniture: the force carries through it into the wall behind.
    const ext = push > 0.5 ? 0.5 * clamp((4 - this.absSpeed) / 3, 0, 1) : 0;
    const s = this.spec, base = { ax: this.right, ay: this.up, az: this.fwd, v: this.vel, w: this.ang, com: this.comW(), mass: this.mass, push }; const beltY = s.height * 0.62;
    return [{ ...base, p: this.world([0, (0.26 + beltY) / 2, dir * ext]), half: [s.width / 2 + 0.02, (beltY - 0.26) / 2, s.length / 2 + 0.03 + ext] }, { ...base, p: this.world([0, (beltY + s.height + 0.12) / 2, -0.15 + dir * ext]), half: [s.width / 2 - 0.12, (s.height + 0.12 - beltY) / 2, s.length * 0.31 + ext] }];
  }
  override applyHits(hits: RamHit[]) { if (hits.length) this.snag = 1; super.applyHits(hits); }
  /**
   * Held by a wall, the wheels and the engine spin up to full revs. Once the car breaks free, that stored momentum would
   * shoot it forward, so the wheels may only run a little ahead of the car, as in a normal launch. Pushing on the spot keeps its wheelspin.
   */
  private bleedSpin(dt: number, handbrake: boolean) {
    const v = this.absSpeed, held = v < 1 && !handbrake && [0, 1, 2, 3].some(i => Math.abs(this.con.GetWheel(i).GetAngularVelocity()) * this.spec.wheelRadius > 6);
    if (this.jam > 0.6 || held) this.snag = 1; if (this.snag <= 0) return; this.snag -= dt; if (v < 1) return;
    const max = (v + 3 + Math.min(7, 2 * v)) / this.spec.wheelRadius; let cut = false;
    for (let i = 0; i < 4; i++) { const w = this.con.GetWheel(i), a = w.GetAngularVelocity(); if (Math.abs(a) > max) { w.SetAngularVelocity(Math.sign(a) * max); cut = true; } }
    if (!cut) return; const e = this.ctl.GetEngine(), rpm = max * Math.abs(this.ctl.GetTransmission().GetCurrentRatio()) * FINAL_DRIVE * 30 / Math.PI; if (e.GetCurrentRPM() > rpm) e.SetCurrentRPM(Math.max(900, rpm));
  }

  update(inp: DriveInput, dt: number) {
    const sp = this.speed, abs = Math.abs(sp); this.mark();
    // speed-sensitive steering with fast self-centring
    const lim = lerp(1, 0.24, clamp((abs - 5) / 30, 0, 1)); const tgt = inp.steer * lim; const rate = (Math.abs(tgt) < Math.abs(this.steer) || Math.sign(tgt) !== Math.sign(this.steer) ? 6.5 : 3.6) * dt; this.steer += clamp(tgt - this.steer, -rate, rate);
    // Same key brakes and then reverses, as people expect.
    let fwd = inp.throttle, brake = 0; if (inp.brake > 0) { if (sp > 1.2) brake = inp.brake; else fwd = -inp.brake; } if (inp.throttle > 0 && sp < -1.2) { brake = inp.throttle; fwd = 0; }
    this.boosting = inp.boost && this.boostFuel > 0.02 && inp.throttle > 0 && this.onGround > 1; this.boostFuel = clamp(this.boostFuel + (this.boosting ? -0.28 : 0.055) * dt, 0, 1);
    this.bleedSpin(dt, inp.handbrake); this.ctl.SetDriverInput(fwd * this.power, this.steer, brake, inp.handbrake ? 1 : 0);
    const M = this.mass; const F: V3 = [0, 0, 0]; const add = (d: V3, f: number) => { F[0] += d[0] * f; F[1] += d[1] * f; F[2] += d[2] * f; };
    if (this.boosting) add(this.fwd, M * 9.5); if (this.onGround > 1) { add(this.up, -M * 0.012 * abs * abs * 0.35); if (fwd > 0 && abs < 9 && !inp.handbrake) add(this.fwd, M * 2.2 * fwd * this.power); }
    // Wedged in rubble the wheels often hang free, so leaning on the throttle shoves the car directly.
    // It fades out as the car gets moving, or it would add to the launch once the car is free.
    if (this.jam > 0.2 && abs < 4 && !inp.handbrake) add(this.fwd, M * 6 * this.jam * fwd * (this.snag > 0 ? clamp((2.5 - abs) / 1.5, 0, 1) : 1));
    // aerodynamic + soft top speed
    const vv = this.absSpeed; if (vv > 1) { const d = 0.55 * vv + (vv > 42 ? (vv - 42) * 400 : 0); add(this.vel, -d); }
    // yaw damping keeps slides catchable; in the air the car levels itself a little
    const w = this.ang, up = this.up, yawRate = w[0] * up[0] + w[1] * up[1] + w[2] * up[2]; let T: V3;
    if (this.onGround > 1) { const k = inp.handbrake ? 0.4 : Math.abs(inp.steer) < 0.1 ? 2.4 : 1.0; T = [-up[0] * yawRate * k, -up[1] * yawRate * k, -up[2] * yawRate * k]; }
    else T = [-up[2] * 3.2 - w[0] * 0.9, -inp.steer * 1.2 - w[1] * 0.3, up[0] * 3.2 - w[2] * 0.9];
    // Righting moment: a low, heavy car rocks back instead of falling on its side.
    if (up[1] < 0.9) { const f = this.fwd, roll = w[0] * f[0] + w[1] * f[1] + w[2] * f[2]; T = [T[0] - up[2] * 14 - f[0] * roll * 2.5, T[1] - f[1] * roll * 2.5, T[2] + up[0] * 14 - f[2] * roll * 2.5]; }
    this.ph.setVel(this.body, this.vel, [w[0] + T[0] * dt, w[1] + T[1] * dt, w[2] + T[2] * dt]);
    this.ph.impulse(this.body, [F[0] * dt, F[1] * dt, F[2] * dt], this.comW());
    if (up[1] < 0.5 && (vv < 3 || this.onGround < 2)) { this.flip += dt; if (this.flip > (vv < 3 ? 0.5 : 1)) { this.recover(); this.flip = 0; } } else this.flip = 0;
  }

  /** After the physics step. */
  post(dt: number) {
    this.read(); const J = this.ph.J; let g = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.con.GetWheel(i), o = this.wheels[i]; o.psusp = o.susp; o.pspin = o.spin; o.susp = w.GetSuspensionLength(); const av = w.GetAngularVelocity(); o.spin += av * dt; o.steer = w.GetSteerAngle(); o.contact = w.HasContact();
      if (o.contact) {
        g++; const p = w.GetContactPosition(); o.x = p.GetX(); o.y = p.GetY(); o.z = p.GetZ(); const v = w.GetContactPointVelocity(); const vx = v.GetX(), vz = v.GetZ(); const hub: V3 = this.toLocal([o.x, o.y, o.z]); void hub;
        const rx = o.x - this.pos[0], rz = o.z - this.pos[2]; const cvx = this.vel[0] + this.ang[1] * rz - vx, cvz = this.vel[2] - this.ang[1] * rx - vz;
        const c = Math.cos(o.steer), s = Math.sin(o.steer); const fx = this.fwd[0] * c + this.right[0] * s, fz = this.fwd[2] * c + this.right[2] * s; const lon = cvx * fx + cvz * fz, lat = cvx * fz - cvz * fx; const sl = Math.hypot(lat, lon - av * this.spec.wheelRadius); o.slip = sl;
        o.surface = o.y > 0.2 ? 'rubble' : this.surfaceAt(o.x, o.z);
      } else o.slip = 0;
    }
    this.onGround = g; this.airTime = g === 0 ? this.airTime + dt : 0; const e = this.ctl.GetEngine(); this.rpm = clamp((e.GetCurrentRPM() - 900) / 6300, 0, 1); this.gear = this.ctl.GetTransmission().GetCurrentGear(); void J;
  }

  /** Hub height and spin of a wheel for rendering, in body space. */
  wheelPose(i: number, a: number) { const w = this.wheels[i]; return { y: this.spec.hubY + this.restLen - lerp(w.psusp, w.susp, a), spin: lerp(w.pspin, w.spin, a), steer: w.steer }; }

  override place(x: number, y: number, z: number, yaw: number) { super.place(x, y, z, yaw); this.steer = 0; }
}
