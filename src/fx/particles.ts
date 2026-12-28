/**
 * All transient effects. Fixed-size structure-of-arrays pools, nothing is allocated per frame, the oldest particle is recycled.
 *   puffs   dust, smoke, fire, spray: sorted soft billboards, lit by the sun through the shadow cascades (half resolution)
 *   chips   solid fragments with a bounce; they come to rest flat on the floor, lie there for a while and shrink away
 *   streaks sparks and water drops
 * Add `group` to the scene. Puffs and streaks live in the environment's post pipeline and are hooked up by attach().
 */
import * as THREE from 'three';
import type { FX } from '../core/iface.ts';
import type { ChipKind } from '../core/materials.ts';
import type { Environment } from './env.ts';
import { KINDS, KIND_LIST, chipMeshes } from './post/chips.ts';
import { FOG_DENSITY } from './post/glsl.ts';
import { puffAtlas, puffMesh, streakMesh } from './post/puffs.ts';

const CAP = [{ puff: 260, chip: 1500, streak: 600 }, { puff: 600, chip: 3500, streak: 1400 }, { puff: 950, chip: 6000, streak: 2400 }];
const DUST = 0, SMOKE = 1, FIRE = 2, MIST = 3, SPARK = 0, DROP = 1, SPLASH = 2, JET = 3;
const WIND_X = 0.22, WIND_Z = -0.12, G = 9.81;
const F = (n: number) => new Float32Array(n);
const rnd = Math.random, sym = () => Math.random() * 2 - 1;
const srgb = (h: number) => { const c = new THREE.Color(h); return [c.r, c.g, c.b] as const; };
const COLORS = KIND_LIST.map(k => ({ a: KINDS[k].a.map(srgb), b: KINDS[k].b.map(srgb) }));
const KIND_INDEX = Object.fromEntries(KIND_LIST.map((k, i) => [k, i])) as Record<ChipKind, number>;

export class Particles implements FX {
  readonly group = new THREE.Group();
  /** Solid height at x,z for bouncing. */
  floor: (x: number, z: number) => number = () => 0;
  /** Optional: how much open sky a point sees, 0 (closed room) .. 1. Asked once per puff; keeps dust in dark rooms dark. */
  sky: (x: number, y: number, z: number) => number = () => 1;
  /** 0..1: how much dust and smoke between the camera and env.focus is thinned out. */ seeThrough = 1;
  /** CPU ms of the last update (smoothed). */ cpu = 0;

  private cap: { puff: number; chip: number; streak: number }; private t = 0; private frame = 0; private attached: Environment | null = null;
  // puffs
  private pn = 0; private pHead = 0; private pLive = 0; private px: Float32Array; private py: Float32Array; private pz: Float32Array; private pvx: Float32Array; private pvy: Float32Array; private pvz: Float32Array; private pAge: Float32Array; private pLife: Float32Array;
  private pR: Float32Array; private pGrow: Float32Array; private pA: Float32Array; private pc: Float32Array; private pRot: Float32Array; private pSpin: Float32Array; private pSky: Float32Array; private pFl: Float32Array; private pType: Uint8Array; private pCell: Uint8Array; private order: Int32Array; private key: Float32Array;
  private puff: ReturnType<typeof puffMesh> | null = null; private atlas: THREE.WebGLRenderTarget | null = null;
  // chips
  private cHead = 0; private cHigh = 0; private cx: Float32Array; private cv: Float32Array; private cq: Float32Array; private cw: Float32Array; private cS: Float32Array; private cAge: Float32Array; private cRest: Float32Array; private cFl: Float32Array; private cKind: Uint8Array; private cState: Uint8Array; // 0 dead, 1 flying, 2 resting, 3 shrinking
  private chip: ReturnType<typeof chipMeshes>; private sLo = 1e9; private sHi = -1; private moving = 0;
  // streaks
  private kHead = 0; private kHigh = 0; private kx: Float32Array; private kv: Float32Array; private kAge: Float32Array; private kLife: Float32Array; private kW: Float32Array; private kFl: Float32Array; private kType: Uint8Array; private kLive = 0; private streak: ReturnType<typeof streakMesh> | null = null;

  constructor(quality: 0 | 1 | 2) {
    const c = this.cap = CAP[quality], p = c.puff, n = c.chip, k = c.streak;
    this.px = F(p); this.py = F(p); this.pz = F(p); this.pvx = F(p); this.pvy = F(p); this.pvz = F(p); this.pAge = F(p); this.pLife = F(p); this.pR = F(p); this.pGrow = F(p); this.pA = F(p); this.pc = F(p * 3); this.pRot = F(p); this.pSpin = F(p); this.pSky = F(p); this.pFl = F(p); this.pType = new Uint8Array(p); this.pCell = new Uint8Array(p); this.order = new Int32Array(p); this.key = F(p);
    this.cx = F(n * 3); this.cv = F(n * 3); this.cq = F(n * 4); this.cw = F(n * 3); this.cS = F(n); this.cAge = F(n); this.cRest = F(n); this.cFl = F(n); this.cKind = new Uint8Array(n); this.cState = new Uint8Array(n);
    this.kx = F(k * 3); this.kv = F(k * 3); this.kAge = F(k); this.kLife = F(k); this.kW = F(k); this.kFl = F(k); this.kType = new Uint8Array(k);
    this.chip = chipMeshes(n); this.group.add(this.chip.mesh, this.chip.caster); this.group.name = 'particles';
  }
  /** Lit materials, already registered with the environment on the first update. */
  get materials(): THREE.Material[] { return [this.chip.material]; }
  get counts() { let chips = 0; for (let i = 0; i < this.cHigh; i++) if (this.cState[i]) chips++; return { puffs: this.pLive, chips, streaks: this.kLive }; }

  /* ---------------------------------------------------------------- spawn */

  private addPuff(type: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, grow: number, alpha: number, life: number, cr: number, cg: number, cb: number, sky: number) {
    const i = this.pHead; this.pHead = (i + 1) % this.cap.puff; if (i >= this.pn) { this.pn = i + 1; this.order[i] = i; }
    if (this.pLife[i] <= 0) this.pLive++;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z; this.pvx[i] = vx; this.pvy[i] = vy; this.pvz[i] = vz; this.pAge[i] = 0; this.pLife[i] = life; this.pR[i] = r; this.pGrow[i] = grow; this.pA[i] = alpha; this.pType[i] = type;
    this.pc[i * 3] = cr; this.pc[i * 3 + 1] = cg; this.pc[i * 3 + 2] = cb; this.pRot[i] = type === FIRE ? sym() * 0.5 : rnd() * 6.283; this.pSpin[i] = sym() * (type === FIRE ? 0.9 : 0.22); this.pCell[i] = (rnd() * 8) | 0; this.pSky[i] = sky; this.pFl[i] = this.floor(x, z);
  }

  dust(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, amount: number, r: number, g: number, b: number): void {
    if (amount <= 0.01) return; const load = this.pLive / this.cap.puff; if (load > 0.72 && rnd() < (load - 0.72) * 3 * (1.15 - Math.min(1, amount * size))) return;
    const n = Math.max(1, Math.round((0.8 + amount * 3.4) * (load > 0.5 ? 0.6 : 1))), sky = this.sky(x, y, z), sp = Math.hypot(vx, vy, vz);
    for (let i = 0; i < n; i++) {
      const s = size * (0.62 + rnd() * 0.6), k = 0.35 + rnd() * 0.85, j = size * 0.75, spread = 0.35 + sp * 0.16 + size * 0.5, v = 0.88 + rnd() * 0.18;
      this.addPuff(DUST, x + sym() * j, y + sym() * j * 0.7, z + sym() * j, vx * k + sym() * spread, vy * k + sym() * spread * 0.6 + 0.15, vz * k + sym() * spread, s, s * (1.3 + rnd() * 1.3) + 0.25, (0.30 + 0.52 * amount) * (0.75 + rnd() * 0.35), (2.0 + rnd() * 2.6) * (0.65 + 0.75 * amount) * (1 + Math.min(1, size) * 0.5), r * v, g * v, b * v, sky);
    }
  }

  smoke(x: number, y: number, z: number, size: number, dark: number): void {
    const c = 0.30 * (1 - dark) + 0.022, s = size * (0.7 + rnd() * 0.5);
    this.addPuff(SMOKE, x + sym() * size * 0.4, y + rnd() * size * 0.3, z + sym() * size * 0.4, sym() * 0.35, 1.3 + rnd() * 0.9, sym() * 0.35, s, s * 2.6 + 0.7, 0.42 + 0.36 * dark, 2.8 + rnd() * 2.4, c * 1.05, c, c * 0.96, this.sky(x, y, z));
  }

  fire(x: number, y: number, z: number, size: number): void {
    for (let i = 0; i < 2; i++) { const s = size * (0.42 + rnd() * 0.42), a = rnd() * 6.283, d = Math.sqrt(rnd()) * size * 0.5; this.addPuff(FIRE, x + Math.cos(a) * d, y + s * 0.45, z + Math.sin(a) * d, -Math.cos(a) * d * 0.7 + sym() * 0.25, 1.5 + rnd() * 1.7 + size * 0.7, -Math.sin(a) * d * 0.7 + sym() * 0.25, s, s * 0.35, 0.95, 0.45 + rnd() * 0.45 + size * 0.12, 1, 1, 1, 1); }
    if (rnd() < 0.10) this.addStreak(SPARK, x + sym() * size * 0.4, y + size * 0.4, z + sym() * size * 0.4, sym() * 1.2, 2.5 + rnd() * 2.5, sym() * 1.2, 0.006, 0.8 + rnd() * 0.8);
  }

  chips(kind: ChipKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number, spread: number): void {
    const ki = KIND_INDEX[kind], K = KINDS[kind], C = COLORS[ki], cap = this.cap.chip, S = this.chip.sta, fl = this.floor(x, z); const n = Math.min(count, 160);
    for (let j = 0; j < n; j++) {
      const i = this.cHead; this.cHead = (i + 1) % cap; if (i >= this.cHigh) this.cHigh = i + 1; const o = i * 3, k = 0.25 + rnd() * 1.0, u = rnd(), sz = K.min + (K.max - K.min) * u * u * (0.6 + 0.4 * u) + K.min * rnd() * 0.5;
      this.cx[o] = x + sym() * 0.16; this.cx[o + 1] = y + sym() * 0.16; this.cx[o + 2] = z + sym() * 0.16; const a = rnd() * 6.283, c = sym(), q = Math.sqrt(1 - c * c) * spread * Math.cbrt(rnd());
      this.cv[o] = vx * k + Math.cos(a) * q; this.cv[o + 1] = vy * k + c * spread * 0.8 + spread * 0.25; this.cv[o + 2] = vz * k + Math.sin(a) * q; const w = K.flutter > 0.9 ? 5 : 16; this.cw[o] = sym() * w; this.cw[o + 1] = sym() * w; this.cw[o + 2] = sym() * w;
      let qx = sym(), qy = sym(), qz = sym(), qw = sym(); const l = 1 / (Math.hypot(qx, qy, qz, qw) || 1); const qo = i * 4; this.cq[qo] = qx * l; this.cq[qo + 1] = qy * l; this.cq[qo + 2] = qz * l; this.cq[qo + 3] = qw * l;
      this.cS[i] = sz; this.cAge[i] = 0; this.cRest[i] = 7 + rnd() * 11; this.cFl[i] = fl; this.cKind[i] = ki; this.cState[i] = 1;
      const A = C.a[(rnd() * C.a.length) | 0], B = C.b[(rnd() * C.b.length) | 0], v = 0.85 + rnd() * 0.25, so = i * 8; S[so] = A[0] * v; S[so + 1] = A[1] * v; S[so + 2] = A[2] * v; S[so + 3] = K.shapes[(rnd() * K.shapes.length) | 0]; S[so + 4] = B[0] * v; S[so + 5] = B[1] * v; S[so + 6] = B[2] * v; S[so + 7] = Math.floor(K.metal * 100) + Math.min(0.99, K.rough * (0.85 + rnd() * 0.3));
      if (i < this.sLo) this.sLo = i; if (i > this.sHi) this.sHi = i;
    }
  }

  private addStreak(type: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, w: number, life: number) {
    const i = this.kHead; this.kHead = (i + 1) % this.cap.streak; if (i >= this.kHigh) this.kHigh = i + 1; if (this.kLife[i] <= 0) this.kLive++; const o = i * 3;
    this.kx[o] = x; this.kx[o + 1] = y; this.kx[o + 2] = z; this.kv[o] = vx; this.kv[o + 1] = vy; this.kv[o + 2] = vz; this.kAge[i] = 0; this.kLife[i] = life; this.kW[i] = w; this.kType[i] = type; this.kFl[i] = this.floor(x, z);
  }
  sparks(x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number): void {
    const sp = Math.hypot(vx, vy, vz) * 0.45 + 2.2;
    for (let i = 0; i < count; i++) { const k = 0.35 + rnd() * 0.9, a = rnd() * 6.283, c = sym(), q = Math.sqrt(1 - c * c) * sp * rnd(); this.addStreak(SPARK, x, y, z, vx * k + Math.cos(a) * q, vy * k + c * sp * 0.7 + 1.2, vz * k + Math.sin(a) * q, 0.0035 + rnd() * 0.004, 0.25 + rnd() * rnd() * 1.1); }
  }
  water(x: number, y: number, z: number, vx: number, vy: number, vz: number, count: number): void {
    const sp = Math.hypot(vx, vy, vz);
    for (let i = 0; i < count; i++) { const k = 0.86 + rnd() * 0.24, j = rnd() / 60; this.addStreak(DROP, x + sym() * 0.05 + vx * j, y + sym() * 0.03 + vy * j, z + sym() * 0.05 + vz * j, vx * k + sym() * sp * 0.07, vy * k + sym() * sp * 0.05, vz * k + sym() * sp * 0.07, 0.004 + rnd() * rnd() * 0.013, 3); }
    // the unbroken core of the jet: broad soft ropes that fall apart after a moment
    for (let i = 0; i < 1 + count * 0.12; i++) this.addStreak(JET, x + vx * 0.02, y + vy * 0.02, z + vz * 0.02, vx * (0.95 + rnd() * 0.1) + sym() * sp * 0.018, vy * (0.92 + rnd() * 0.12), vz * (0.95 + rnd() * 0.1) + sym() * sp * 0.018, 0.02 + rnd() * 0.05, 0.42 + rnd() * 0.25);
    if (rnd() < 0.16 + count * 0.016) { const s = 0.16 + rnd() * 0.14; this.addPuff(MIST, x, y, z, vx * 0.75 + sym() * 0.4, vy * 0.8, vz * 0.75 + sym() * 0.4, s, 1.0 + rnd() * 0.8, 0.26, 1.2 + rnd() * 0.9, 0.80, 0.86, 0.92, 1); }
  }

  clear(): void { this.pLife.fill(0); this.pLive = 0; this.cState.fill(0); this.cS.fill(0); this.kLife.fill(0); this.kLive = 0; this.chip.dyn.fill(0); this.chip.db.needsUpdate = true; this.moving = 1; }

  /* ---------------------------------------------------------------- frame */

  /** Bakes the puffs and hooks the meshes into the environment. Call it while loading, before env.compile(); update() does it otherwise. */
  attach(env: Environment): void {
    if (this.attached === env) return; this.attached = env; if (!this.atlas) { this.atlas = puffAtlas(env.renderer, env.puffPass); env.dropPuffPass(); } this.puff = puffMesh(this.cap.puff, this.atlas.texture, env.pipeline, FOG_DENSITY); this.streak = streakMesh(this.cap.streak, env.pipeline);
    env.pipeline.soft.add(this.puff.mesh); env.pipeline.sharp.add(this.streak.mesh); env.register(this.materials);
  }

  update(dt: number, camera: THREE.Camera, env: Environment): void {
    this.attach(env); const t0 = performance.now(); dt = Math.min(dt, 0.05); this.t += dt; this.frame++;
    if (dt > 0) { this.stepPuffs(dt); this.stepChips(dt); this.stepStreaks(dt); }
    this.writePuffs(camera, env); this.writeStreaks(); this.uploadChips(); this.cpu += (performance.now() - t0 - this.cpu) * 0.1;
  }

  private stepPuffs(dt: number) {
    const { px, py, pz, pvx, pvy, pvz, pType, pAge, pLife, pR, pGrow, pRot, pSpin, pFl, t } = this, drag = Math.exp(-dt * 2.6), dragS = Math.exp(-dt * 0.9);
    for (let i = 0; i < this.pn; i++) {
      if (pLife[i] <= 0) continue; const a = pAge[i] += dt; if (a >= pLife[i]) { pLife[i] = 0; this.pLive--; continue; }
      const ty = pType[i], d = ty === DUST ? drag : dragS, x = px[i], y = py[i], z = pz[i], s = i * 1.7; let k = Math.min(1, a * 0.8) * (ty === FIRE ? 3.2 : 0.85);
      // slow rolling turbulence: a cheap divergence-free-looking flow of crossed sines
      const ax = Math.sin(y * 1.3 + t * 0.7 + s) + 0.6 * Math.sin(z * 2.1 - t * 0.9), ay = Math.sin(z * 1.1 + t * 0.5 + s * 1.3) + 0.5 * Math.sin(x * 1.9 + t), az = Math.sin(x * 1.2 - t * 0.6 + s * 0.7) + 0.6 * Math.sin(y * 2.3 + t * 0.8);
      if (ty === MIST) k *= 0.5; let vx = pvx[i] * d, vy = pvy[i] * d, vz = pvz[i] * d; vx += (ax * 0.55 + (WIND_X * 1.6)) * k * dt; vz += (az * 0.55 + (WIND_Z * 1.6)) * k * dt; vy += ay * 0.22 * k * dt;
      if (ty === DUST) vy += (0.16 * Math.exp(-a * 1.2) - 0.11) * dt; else if (ty === SMOKE) vy += 0.75 * dt; else if (ty === FIRE) vy += 3.4 * dt; else vy -= 2.2 * dt;
      px[i] = x + vx * dt; let ny = y + vy * dt; pz[i] = z + vz * dt; const r = (pR[i] + pGrow[i] * (1 - Math.exp(-a * 0.9))) * 0.42, lo = pFl[i] + r; if (ny < lo) { ny += (lo - ny) * Math.min(1, dt * 5); if (vy < 0) { const h = Math.hypot(vx, vz) + 1e-3, q = -vy * 0.55 / h; vx += vx * q; vz += vz * q; vy *= 0.2; } }
      py[i] = ny; pvx[i] = vx; pvy[i] = vy; pvz[i] = vz; pRot[i] += pSpin[i] * dt / (0.5 + a);
    }
  }

  private writePuffs(camera: THREE.Camera, env: Environment) {
    const P = this.puff!, e = camera.matrixWorldInverse.elements, n = this.pn, { order, key, px, py, pz } = this, D = P.data; camera.updateMatrixWorld(); let near = 0; const m = camera.matrixWorld.elements;
    for (let i = 0; i < n; i++) key[i] = this.pLife[i] > 0 ? e[2] * px[i] + e[6] * py[i] + e[10] * pz[i] + e[14] : 1e9;
    // Insertion sort, back to front; the order hardly changes from frame to frame.
    for (let i = 1; i < n; i++) { const v = order[i], k = key[v]; let j = i - 1; while (j >= 0 && key[order[j]] > k) { order[j + 1] = order[j]; j--; } order[j + 1] = v; }
    let w = 0;
    for (let q = 0; q < n; q++) {
      const i = order[q]; if (key[i] > 1e8) break; if (key[i] > 6) continue; const a = this.pAge[i], L = this.pLife[i], u = a / L, ty = this.pType[i], o = w++ * 16; const grow = 1 - Math.exp(-a * (ty === DUST ? 1.5 : 0.8)), r = this.pR[i] + this.pGrow[i] * grow;
      let al = this.pA[i] * Math.min(1, a * (ty === FIRE ? 14 : 11) + 0.12), er = 0, heat = 0;
      if (ty === FIRE) { heat = Math.max(0.05, 1 - u * 0.85); er = 0.05 + u * 1.05; } else { const f = 1 - u; al *= f * f * (3 - 2 * f) * (0.45 + 0.55 / (1 + this.pGrow[i] * grow * 0.7)) * (ty === MIST ? 1 : 1.12); er = 0.05 + 0.55 * u; }
      D[o] = px[i]; D[o + 1] = py[i]; D[o + 2] = pz[i]; D[o + 3] = r; D[o + 4] = this.pc[i * 3]; D[o + 5] = this.pc[i * 3 + 1]; D[o + 6] = this.pc[i * 3 + 2]; D[o + 7] = al; D[o + 8] = this.pRot[i]; D[o + 9] = this.pCell[i]; D[o + 10] = er; D[o + 11] = heat; D[o + 12] = this.pSky[i]; D[o + 13] = ty === FIRE ? 0.35 : 0.85;
      if (ty === DUST) { const d = Math.hypot(px[i] - m[12], py[i] - m[13], pz[i] - m[14]); if (d < 12) near += al * r * r * (1 - d / 12); }
    }
    env.dustiness = Math.min(1, near * 0.05); P.mesh.visible = w > 0; P.geo.instanceCount = w; if (!w) return; P.ib.clearUpdateRanges(); P.ib.addUpdateRange(0, w * 16); P.ib.needsUpdate = true;
    P.uniforms.uSunV.value.copy(env.sunDir).transformDirection(camera.matrixWorldInverse); P.uniforms.uUpV.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse); P.uniforms.uTime.value = this.t;
    env.focusView(P.uniforms.uFocus.value).w *= this.seeThrough;
  }

  private stepChips(dt: number) {
    const { cx, cv, cq, cw, cS, cState, cKind, cFl, cAge, cRest } = this, D = this.chip.dyn; let moving = 0;
    for (let i = 0; i < this.cHigh; i++) {
      const st = cState[i]; if (!st) continue; cAge[i] += dt; const o = i * 3, p = i * 4, g = i * 8;
      if (st === 2) { if (cAge[i] > cRest[i]) { cState[i] = 3; cAge[i] = 0; } continue; }
      moving++; const K = KINDS[KIND_LIST[cKind[i]]];
      if (st === 3) { const s = 1 - cAge[i] / 0.7; if (s <= 0) { cState[i] = 0; D[g + 3] = 0; } else D[g + 3] = cS[i] * s * (2 - s); continue; }
      if (((i + this.frame) & 3) === 0) cFl[i] = this.floor(cx[o], cx[o + 2]);
      const dr = Math.exp(-dt * K.drag); let vx = cv[o] * dr, vy = cv[o + 1] * dr - G * dt * (K.flutter > 0.9 ? 0.42 : 1), vz = cv[o + 2] * dr, x = cq[p], y = cq[p + 1], z = cq[p + 2], w = cq[p + 3];
      if (K.flutter) { const f = K.flutter * Math.min(1, cAge[i] * 1.5), a = cAge[i] * 4.2 + i; vx += (Math.sin(a) * 3.0 + WIND_X * 3) * f * dt; vz += (Math.cos(a * 0.83) * 3.0 + WIND_Z * 3) * f * dt; vy += Math.sin(a * 1.9) * 1.6 * f * dt; }
      cx[o] += vx * dt; cx[o + 2] += vz * dt; let ny = cx[o + 1] + vy * dt; const half = K.thin * cS[i], fl = cFl[i], up = 1 - 2 * (x * x + z * z); // world y of the local thin axis
      const ext = half + (cS[i] * 0.55 - half) * Math.sqrt(Math.max(0, 1 - up * up)); let wx = cw[o], wy = cw[o + 1], wz = cw[o + 2];
      if (ny < fl + ext) {
        // A chip that tunnelled far below a raised floor (doorstep, slab edge) is left alone.
        ny = fl + ext; const imp = -vy; if (imp > 0) { vy = imp > 0.7 ? imp * K.bounce * (0.6 + rnd() * 0.7) : 0; const f = imp > 0.7 ? 0.68 : Math.exp(-dt * 11); vx *= f; vz *= f; if (imp > 0.7) { wx = wx * 0.5 + vz * 7 + sym() * imp * 2; wz = wz * 0.5 - vx * 7 + sym() * imp * 2; wy *= 0.6; } }
        if (vy < 0.25) { // tip over onto the flat side
          const s = up >= 0 ? 1 : -1, ux = 2 * (x * y - w * z) * s, uz = 2 * (y * z + w * x) * s, k = Math.exp(-dt * 14); wx = wx * k - uz * 9 * (1 - k); wz = wz * k + ux * 9 * (1 - k); wy *= Math.exp(-dt * 7);
          if (vx * vx + vz * vz < 0.0025 && 1 - Math.abs(up) < 0.012 && Math.abs(wy) < 0.6) { cState[i] = 2; cAge[i] = 0; }
        }
      }
      cx[o + 1] = ny; cv[o] = vx; cv[o + 1] = vy; cv[o + 2] = vz; cw[o] = wx; cw[o + 1] = wy; cw[o + 2] = wz; const h = dt * 0.5; const qx = x + h * (wx * w + wy * z - wz * y), qy = y + h * (wy * w + wz * x - wx * z), qz = z + h * (wz * w + wx * y - wy * x), qw = w - h * (wx * x + wy * y + wz * z), l = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
      cq[p] = qx * l; cq[p + 1] = qy * l; cq[p + 2] = qz * l; cq[p + 3] = qw * l; if (cAge[i] > 14 && cState[i] === 1) { cState[i] = 2; cAge[i] = 0; }
      D[g] = cx[o]; D[g + 1] = ny; D[g + 2] = cx[o + 2]; D[g + 3] = cS[i]; D[g + 4] = cq[p]; D[g + 5] = cq[p + 1]; D[g + 6] = cq[p + 2]; D[g + 7] = cq[p + 3];
    }
    this.moving = moving;
  }
  private uploadChips() {
    const C = this.chip, n = this.cHigh; C.mesh.visible = C.caster.visible = n > 0; C.geo.instanceCount = n; if (!n) return;
    if (this.moving) { C.db.clearUpdateRanges(); C.db.addUpdateRange(0, n * 8); C.db.needsUpdate = true; }
    if (this.sHi >= 0) { C.sb.clearUpdateRanges(); C.sb.addUpdateRange(this.sLo * 8, (this.sHi - this.sLo + 1) * 8); C.sb.needsUpdate = true; this.sLo = 1e9; this.sHi = -1; }
  }

  private stepStreaks(dt: number) {
    const { kx, kv, kAge, kLife, kType, kFl, kW } = this;
    for (let i = 0; i < this.kHigh; i++) {
      if (kLife[i] <= 0) continue; const a = kAge[i] += dt, o = i * 3, ty = kType[i]; if (a >= kLife[i]) { kLife[i] = 0; this.kLive--; continue; }
      const d = Math.exp(-dt * (ty === SPARK ? 1.5 : 0.25)); kv[o] *= d; kv[o + 1] = kv[o + 1] * d - G * dt * (ty === SPARK ? 0.75 : 1); kv[o + 2] *= d; kx[o] += kv[o] * dt; kx[o + 1] += kv[o + 1] * dt; kx[o + 2] += kv[o + 2] * dt; if (((i + this.frame) & 3) === 0) kFl[i] = this.floor(kx[o], kx[o + 2]);
      if (kx[o + 1] < kFl[i] + 0.01 && kv[o + 1] < 0) {
        kx[o + 1] = kFl[i] + 0.012;
        if (ty === SPARK) { kv[o + 1] *= -0.42; kv[o] *= 0.7; kv[o + 2] *= 0.7; if (kv[o + 1] > 1 && rnd() < 0.25) kAge[i] = Math.max(kAge[i], kLife[i] * 0.4); }
        else { // splash: the drop breaks up into a little crown
          const imp = -kv[o + 1], x = kx[o], y = kx[o + 1], z = kx[o + 2], vx = kv[o] * 0.22, vz = kv[o + 2] * 0.22; kLife[i] = 0; this.kLive--;
          if (ty === DROP && imp > 2) { const n = rnd() < 0.55 ? 2 : 1; for (let j = 0; j < n; j++) { const an = rnd() * 6.283, s = 0.5 + rnd() * imp * 0.16; this.addStreak(SPLASH, x, y, z, vx + Math.cos(an) * s, 0.6 + rnd() * imp * 0.24, vz + Math.sin(an) * s, kW[i] * (0.35 + rnd() * 0.3), 0.7); } if (rnd() < 0.035) this.addPuff(MIST, x, y + 0.06, z, vx, 0.35, vz, 0.12, 0.7, 0.16, 0.9 + rnd() * 0.6, 0.80, 0.86, 0.92, 1); }
        }
      }
    }
  }
  private writeStreaks() {
    const S = this.streak!, D = S.data, { kx, kv, kLife, kAge, kW, kType } = this; let w = 0;
    for (let i = 0; i < this.kHigh; i++) { if (kLife[i] <= 0) continue; const o = i * 3, q = w++ * 8, ty = kType[i], u = kAge[i] / kLife[i], s = ty === SPARK ? 0.028 : ty === JET ? 0.05 : 0.021; D[q] = kx[o]; D[q + 1] = kx[o + 1]; D[q + 2] = kx[o + 2]; D[q + 3] = kW[i]; D[q + 4] = kv[o] * s; D[q + 5] = kv[o + 1] * s; D[q + 6] = kv[o + 2] * s; D[q + 7] = ty === SPARK ? 1 - u : ty === JET ? 2 + 0.24 * (1 - u) * (1 - u) : 2.62; if (ty === JET) D[q + 3] *= 1 + u * 2.4; }
    S.mesh.visible = w > 0; S.geo.instanceCount = w; if (!w) return; S.ib.clearUpdateRanges(); S.ib.addUpdateRange(0, w * 8); S.ib.needsUpdate = true;
  }
  dispose(): void { this.attached?.pipeline.soft.remove(this.puff!.mesh); this.attached?.pipeline.sharp.remove(this.streak!.mesh); this.puff?.geo.dispose(); this.streak?.geo.dispose(); this.chip.geo.dispose(); this.atlas?.dispose(); this.group.removeFromParent(); }
}
