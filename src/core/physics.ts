import initJolt from 'jolt-physics';
import type { V3 } from './math.ts';

export type JoltT = Awaited<ReturnType<typeof initJolt>>;

export enum Layer { World, Struct, Car, Big, Small, Wheel, /** Rubble the car is currently working through: hits the world and other rubble, not the car. */ Ghost, /** Road wheels of a tank: they stand on the ground and floor slabs. House parts and rubble get pressed into the ground, not climbed. */ Track, /** A car near a tank: like Big, but Cars works out itself how the two press on each other. */ Auto, Count }

export const FIXED_DT = 1 / 60;
export const GRAVITY = 9.81;

/** Thin wrapper around Jolt: one world, no GC in hot paths, and raw heap reads for body state. */
export class Physics {
  J!: JoltT; jolt!: InstanceType<JoltT['JoltInterface']>; sys!: InstanceType<JoltT['PhysicsSystem']>; bi!: InstanceType<JoltT['BodyInterface']>;
  heap!: Float32Array; heapU!: Uint32Array;
  /** Word offset of MotionProperties::mIndexInActiveBodies; 0xffffffff means asleep. -1 = use the API. */
  private activeOff = -1;
  private v1: any; private v2: any; private r1: any; private q1: any;

  static async create(): Promise<Physics> {
    const p = new Physics(); const J = p.J = await initJolt();
    const s = new J.JoltSettings(); s.mMaxBodies = 80000; s.mMaxBodyPairs = 24000; s.mMaxContactConstraints = 12000;
    const f = new J.ObjectLayerPairFilterTable(Layer.Count);
    const on = (a: Layer, b: Layer) => f.EnableCollision(a, b);
    for (const l of [Layer.Car, Layer.Big, Layer.Small, Layer.Wheel]) { on(Layer.World, l); on(Layer.Struct, l); }
    on(Layer.Car, Layer.Car); on(Layer.Car, Layer.Big); on(Layer.Car, Layer.Small); on(Layer.Big, Layer.Big); on(Layer.Big, Layer.Small); on(Layer.Wheel, Layer.Big); on(Layer.World, Layer.Ghost); on(Layer.Struct, Layer.Ghost); on(Layer.Big, Layer.Ghost); on(Layer.World, Layer.Track); for (const l of [Layer.World, Layer.Struct, Layer.Big, Layer.Small, Layer.Ghost, Layer.Auto]) on(Layer.Auto, l);
    // Small rubble ignores other small rubble. That keeps a collapsing house cheap.
    const NBP = 4; const bpl = new J.BroadPhaseLayerInterfaceTable(Layer.Count, NBP);
    const map = [0, 1, 2, 2, 3, 2, 3, 2, 2]; map.forEach((b, l) => bpl.MapObjectToBroadPhaseLayer(l, new J.BroadPhaseLayer(b)));
    s.mObjectLayerPairFilter = f; s.mBroadPhaseLayerInterface = bpl; s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bpl, NBP, f, Layer.Count);
    p.jolt = new J.JoltInterface(s); J.destroy(s); p.sys = p.jolt.GetPhysicsSystem(); p.bi = p.sys.GetBodyInterfaceNoLock();
    p.v1 = new J.Vec3(); p.v2 = new J.Vec3(); p.r1 = new J.RVec3(); p.q1 = new J.Quat();
    p.v1.Set(0, -GRAVITY, 0); p.sys.SetGravity(p.v1);
    const ps = p.sys.GetPhysicsSettings(); ps.mTimeBeforeSleep = 0.35; ps.mPointVelocitySleepThreshold = 0.2; ps.mNumVelocitySteps = 6; ps.mNumPositionSteps = 2; ps.mPenetrationSlop = 0.015; ps.mSpeculativeContactDistance = 0.02; p.sys.SetPhysicsSettings(ps);
    p.refreshHeap(); p.calibrate(); p.listen();
    return p;
  }
  private refreshHeap() { if (this.heap !== this.J.HEAPF32) { this.heap = this.J.HEAPF32; this.heapU = new Uint32Array(this.heap.buffer); } }

  private calibrate() {
    const J = this.J; const sh = new J.SphereShape(0.5); const b = this.body(sh, [0, 500, 0], [0, 0, 0, 1], true, Layer.Big, { active: false });
    const mp = this.motionPtr(b); const cand: number[] = [];
    for (let i = 8; i < 64; i++) if (this.heapU[mp + i] === 0xffffffff) cand.push(i);
    this.bi.ActivateBody(b.GetID());
    const on = cand.filter(i => this.heapU[mp + i] !== 0xffffffff); this.bi.DeactivateBody(b.GetID());
    const ok = on.filter(i => this.heapU[mp + i] === 0xffffffff); if (ok.length === 1) this.activeOff = ok[0];
    this.remove(b);
  }

  /** Word index of a body in the heap. Layout: [0..2] centre of mass, [4..7] rotation, [8..10] AABB min, [12..14] AABB max. */
  bodyPtr(b: any): number { return this.J.getPointer(b) >> 2; }
  /** Word index of its motion properties: [0..2] linear velocity, [4..6] angular velocity. */
  motionPtr(b: any): number { return this.J.getPointer(b.GetMotionProperties()) >> 2; }
  isActive(b: any, mp: number): boolean { return this.activeOff < 0 ? b.IsActive() : this.heapU[mp + this.activeOff] !== 0xffffffff; }

  /** Raw pointer of the player's car. Its contacts with rubble (user data 1) are softened, see below. */
  heavy = 0; rubbleDrag = 0.12;
  /**
   * Rubble wedged between the car and a standing wall would stop the car as if the wall were rigid. For those contacts
   * the car's inverse mass and inertia are scaled down, so it bulldozes rubble; the momentum cost of breaking is paid in ram().
   */
  private listen() {
    const J = this.J; const l = new J.ContactListenerJS(); const ok = J.ValidateResult_AcceptAllContactsForThisBodyPair;
    const soften = (a: number, b: number, _m: number, st: number) => {
      if (a !== this.heavy && b !== this.heavy) return; const first = a === this.heavy; if (J.wrapPointer(first ? b : a, J.Body).GetUserData() !== 1) return;
      const h = J.HEAPF32, p = (st >> 2) + (first ? 2 : 4); h[p] = this.rubbleDrag; h[p + 1] = this.rubbleDrag * 0.5;
    };
    l.OnContactValidate = () => ok; l.OnContactAdded = soften; l.OnContactPersisted = soften; l.OnContactRemoved = () => { }; this.sys.SetContactListener(l); this.listener = l;
  }
  private listener: any = null;

  step(dt: number) { this.jolt.Step(dt, 1); this.refreshHeap(); }

  hull(pts: V3[], density: number): any {
    const J = this.J; const s = new J.ConvexHullShapeSettings(); s.mMaxConvexRadius = 0.004; s.mDensity = density; s.mHullTolerance = 0.002;
    for (const p of pts) { this.v1.Set(p[0], p[1], p[2]); s.mPoints.push_back(this.v1); }
    const r = s.Create(); let sh: any = null; if (r.IsValid()) { sh = r.Get(); sh.AddRef(); } J.destroy(s); return sh;
  }
  box(h: V3, density: number, radius = 0.01): any {
    const J = this.J; this.v1.Set(h[0], h[1], h[2]); const s = new J.BoxShapeSettings(this.v1, Math.min(radius, h[0] * 0.5, h[1] * 0.5, h[2] * 0.5)); s.mDensity = density;
    const sh = s.Create().Get(); sh.AddRef(); J.destroy(s); return sh;
  }
  /** Children share the parent's orientation. The caller owns one reference. */
  compound(children: { shape: any; p: V3; q?: [number, number, number, number] }[]): any {
    const J = this.J; const s = new J.StaticCompoundShapeSettings();
    for (const c of children) { this.v1.Set(c.p[0], c.p[1], c.p[2]); const q = c.q; if (q) this.q1.Set(q[0], q[1], q[2], q[3]); else this.q1.Set(0, 0, 0, 1); s.AddShapeShape(this.v1, this.q1, c.shape, 0); }
    const r = s.Create(); let sh: any = null; if (r.IsValid()) { sh = r.Get(); sh.AddRef(); } J.destroy(s); return sh;
  }

  body(shape: any, p: V3, q: readonly number[], dynamic: boolean, layer: Layer, o: { active?: boolean; friction?: number; restitution?: number; linDamp?: number; angDamp?: number; mass?: number; v?: V3; w?: V3; ccd?: boolean; maxAng?: number; rubble?: boolean } = {}): any {
    const J = this.J; this.r1.Set(p[0], p[1], p[2]); this.q1.Set(q[0], q[1], q[2], q[3]);
    const s = new J.BodyCreationSettings(shape, this.r1, this.q1, dynamic ? J.EMotionType_Dynamic : J.EMotionType_Static, layer);
    if (o.rubble) s.mUserData = 1; if (o.friction !== undefined) s.mFriction = o.friction; if (o.restitution !== undefined) s.mRestitution = o.restitution;
    if (dynamic) {
      s.mLinearDamping = o.linDamp ?? 0.03; s.mAngularDamping = o.angDamp ?? 0.2; s.mMaxAngularVelocity = o.maxAng ?? 25;
      if (o.v) { this.v1.Set(o.v[0], o.v[1], o.v[2]); s.mLinearVelocity = this.v1; } if (o.w) { this.v2.Set(o.w[0], o.w[1], o.w[2]); s.mAngularVelocity = this.v2; }
      if (o.mass) { s.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; s.mMassPropertiesOverride.mMass = o.mass; }
      if (o.ccd) s.mMotionQuality = J.EMotionQuality_LinearCast;
    }
    const b = this.bi.CreateBody(s); J.destroy(s);
    if (!b || J.getPointer(b) === 0) return null;
    this.bi.AddBody(b.GetID(), dynamic && o.active !== false ? J.EActivation_Activate : J.EActivation_DontActivate);
    return b;
  }
  remove(b: any) { const id = b.GetID(); this.bi.RemoveBody(id); this.bi.DestroyBody(id); }
  setVel(b: any, v: V3, w?: V3) { this.v1.Set(v[0], v[1], v[2]); if (w) { this.v2.Set(w[0], w[1], w[2]); this.bi.SetLinearAndAngularVelocity(b.GetID(), this.v1, this.v2); } else this.bi.SetLinearVelocity(b.GetID(), this.v1); }
  addVel(b: any, v: V3) { this.v1.Set(v[0], v[1], v[2]); this.bi.AddLinearVelocity(b.GetID(), this.v1); }
  impulse(b: any, j: V3, at: V3) { this.v1.Set(j[0], j[1], j[2]); this.r1.Set(at[0], at[1], at[2]); this.bi.AddImpulse(b.GetID(), this.v1, this.r1); }
  setPose(b: any, p: V3, q: readonly number[]) { this.r1.Set(p[0], p[1], p[2]); this.q1.Set(q[0], q[1], q[2], q[3]); this.bi.SetPositionAndRotation(b.GetID(), this.r1, this.q1, this.J.EActivation_Activate); }
  /** Settling rubble loses energy quickly: real debris does not jiggle. */
  calm(b: any) { const m = b.GetMotionProperties(); m.SetLinearDamping(0.9); m.SetAngularDamping(2.5); }
  uncalm(b: any, leafy: boolean) { const m = b.GetMotionProperties(); m.SetLinearDamping(leafy ? 0.25 : 0.04); m.SetAngularDamping(leafy ? 0.5 : 0.25); }
  freeze(b: any) { this.bi.SetMotionType(b.GetID(), this.J.EMotionType_Static, this.J.EActivation_DontActivate); }
  thaw(b: any) { this.bi.SetMotionType(b.GetID(), this.J.EMotionType_Dynamic, this.J.EActivation_Activate); }
  setLayer(b: any, l: Layer) { this.bi.SetObjectLayer(b.GetID(), l); }
  wake(b: any) { this.bi.ActivateBody(b.GetID()); }
  sleep(b: any) { this.bi.DeactivateBody(b.GetID()); }
}
