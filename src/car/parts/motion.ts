/** Procedural animation. Every state writes a full pose (bone quaternions, hip position, face); Person cross-fades between them. */
import * as THREE from 'three';
import { B, type Human } from './human.ts';
import { clamp, lerp, sstep } from './surface.ts';

export type PersonState = 'idle' | 'walk' | 'run' | 'panic' | 'dive' | 'down' | 'getup' | 'wave' | 'angry' | 'celebrate' | 'sit';
const N = 17, PI = Math.PI;
export class Pose {
  q = Array.from({ length: N }, () => new THREE.Quaternion()); hip = new THREE.Vector3();
  /** mouth open 0..1.6, mouth width, brow lift (-1..1), brow anger (-1 worried .. 1 angry), lids 0 open .. 1 shut, smile -1..1 */
  face = [0.1, 1, 0, 0, 0.18, 0]; /** finger curl left, right (radians) */ curl = [0.35, 0.35];
  copy(o: Pose) { for (let i = 0; i < N; i++) this.q[i].copy(o.q[i]); this.hip.copy(o.hip); for (let i = 0; i < 6; i++) this.face[i] = o.face[i]; this.curl[0] = o.curl[0]; this.curl[1] = o.curl[1]; return this; }
  blend(a: Pose, b: Pose, t: number) { for (let i = 0; i < N; i++) this.q[i].slerpQuaternions(a.q[i], b.q[i], t); this.hip.lerpVectors(a.hip, b.hip, t); for (let i = 0; i < 6; i++) this.face[i] = lerp(a.face[i], b.face[i], t); for (let i = 0; i < 2; i++) this.curl[i] = lerp(a.curl[i], b.curl[i], t); return this; }
}
const _e = new THREE.Euler(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();

export interface Ctx { h: Human; /** seconds in this state */ t: number; /** running clock */ time: number; phase: number; speed: number; side: 1 | -1; hold: boolean; rnd: number; /** 0..1: the game is moving this person up or down */ air: number }

class Writer {
  p!: Pose; h!: Human;
  set(b: B, x: number, y = 0, z = 0) { this.p.q[b].setFromEuler(_e.set(x, y, z)); }
  /** fwd: swing forward, out: away from the body, tw: twist (+ turns the forearm inwards); elbow flexes forward */
  arm(s: number, fwd: number, out: number, tw: number, elbow: number, wrist = 0, wtw = 0) { const b = s > 0 ? B.ArmL : B.ArmR; this.p.q[b].setFromEuler(_e.set(-fwd, 0, s * out, 'ZXY')).multiply(_q.setFromAxisAngle(_a.set(0, 1, 0), -s * tw)); this.set(b + 1, -elbow); this.p.q[b + 2].setFromEuler(_e.set(-wrist, s * wtw, 0)); }
  leg(s: number, fwd: number, out: number, knee: number, ankle = 0, tw = 0) { const b = s > 0 ? B.ThighL : B.ThighR; this.p.q[b].setFromEuler(_e.set(-fwd, s * tw, s * out)); this.set(b + 1, knee); this.set(b + 2, ankle); }
  /** Two-bone IK: put the ankle at (x, y, z) in character space with the foot pitched and yawed. */
  foot(s: number, x: number, y: number, z: number, pitch: number, yaw: number, kneeOut = 0) {
    const { h, p } = this, b = s > 0 ? B.ThighL : B.ThighR, hq = p.q[B.Hips]; _a.set(s * h.hipX, h.hipY - h.rest[0][1], 0).applyQuaternion(hq).add(p.hip); _q.copy(hq).invert(); _b.set(x, y, z).sub(_a).applyQuaternion(_q); // target from hip, hips space
    const D = clamp(_b.length(), 0.12, (h.L1 + h.L2) * 0.9985), u = _b.normalize(); _c.set(Math.sin(yaw) + s * kneeOut, 0, Math.cos(yaw)).applyQuaternion(_q); _c.addScaledVector(u, -_c.dot(u)); if (_c.lengthSq() < 1e-4) _c.set(0, 1, 0).addScaledVector(u, -u.y); _c.normalize();
    const a = Math.acos(clamp((h.L1 * h.L1 + D * D - h.L2 * h.L2) / (2 * h.L1 * D), -1, 1)); const basis = (d: THREE.Vector3, out: THREE.Quaternion) => { _d.copy(d).negate(); _f.copy(_c).addScaledVector(_d, -_c.dot(_d)).normalize(); const X = _e1.crossVectors(_d, _f); _m.makeBasis(X, _d, _f); return out.setFromRotationMatrix(_m); };
    const dir = _e2.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(_c, Math.sin(a)); const knee = _e3.copy(dir).multiplyScalar(h.L1), sh = _e4.copy(u).multiplyScalar(D).sub(knee).normalize(); basis(dir, _q2); p.q[b].copy(_q2); basis(sh, _q3); p.q[b + 1].copy(_q2).invert().multiply(_q3); p.q[b + 2].copy(hq).multiply(_q3).invert().multiply(_q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ')));
  }
}
const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _e3 = new THREE.Vector3(), _e4 = new THREE.Vector3();
const w = new Writer(); const sin = Math.sin, cos = Math.cos;
const noise = (t: number, k: number) => sin(t * 1.3 + k * 7.1) * 0.5 + sin(t * 2.17 + k * 3.3) * 0.3 + sin(t * 0.61 + k * 1.7) * 0.4;

/** Gait timing. Stance foot travels backwards at exactly the walking speed, so it never slides. */
export const period = (s: PersonState, v: number, leg: number) => { const k = Math.sqrt(leg / 0.88); return (s === 'panic' ? clamp(0.62 - v * 0.03, 0.44, 0.62) : s === 'run' ? clamp(0.86 - v * 0.05, 0.6, 0.86) : clamp(1.22 - v * 0.22, 0.8, 1.22)) * k; };
function gait(c: Ctx, T: number, duty: number, lift: number, bob: number, width: number) {
  const { h, p } = w, S = c.speed * T, a = Math.min(S * duty / 2, (h.L1 + h.L2) * 0.62); const leg = h.ankle; const y0 = h.rest[0][1];
  const drop = Math.max(0, (h.L1 + h.L2) - Math.sqrt(Math.max(0, (h.L1 + h.L2) ** 2 - a * a))) * (duty > 0.5 ? 0.1 + 0.36 * (0.5 + 0.5 * cos(c.phase * 4 * PI)) : 0.7); p.hip.set(0.014 * sin(c.phase * 2 * PI), y0 - 0.012 - drop - bob * 0.5 - bob * cos((c.phase - (duty < 0.5 ? duty * 0.5 : 0)) * 4 * PI) * 0.5, 0);
  for (const s of [1, -1]) {
    const f = (c.phase + (s > 0 ? 0 : 0.5)) % 1; let z: number, y = leg, pitch = 0; if (f < duty) { const u = f / duty; z = a - 2 * a * u; const heel = sstep(0.62, 1, u); pitch = -0.32 * (1 - sstep(0, 0.16, u)) * clamp(a * 3) + 0.75 * heel * clamp(a * 3 + 0.2); y = leg + 0.055 * heel * clamp(a * 3) + 0.012 * (1 - sstep(0, 0.16, u)) * clamp(a * 3); }
    else { const u = (f - duty) / (1 - duty), e = u - sin(u * 2 * PI) / (2 * PI) * 0.35; z = -a + 2 * a * e; y = leg + lift * sin(PI * u ** 0.8) + 0.055 * (1 - u) ** 2 * clamp(a * 3); pitch = lerp(0.75, -0.32, sstep(0, 0.85, u)) * clamp(a * 3 + 0.15); } 
    w.foot(s, s * (h.hipX * 0.82 + width), y, z, pitch, s * 0.07);
  }
  return a;
}
const breathe = (c: Ctx, k = 1) => sin(c.time * 1.55 + c.rnd * 6) * k;
function stand(c: Ctx, sway = 1) { const { h, p } = w; const s = noise(c.time * 0.42, c.rnd) * 0.03 * sway; p.hip.set(s, h.rest[0][1] - 0.012 - Math.abs(s) * 0.25, 0); w.set(B.Hips, 0, noise(c.time * 0.3, c.rnd + 2) * 0.06 * sway, s * 1.1); w.set(B.Spine, 0.015 + 0.008 * breathe(c), 0, -s * 1.7); w.set(B.Chest, -0.012 - 0.018 * breathe(c), 0, -s * 0.6); w.set(B.Neck, 0.03); for (const q of [1, -1]) w.foot(q, q * (h.hipX + 0.022), h.ankle, q > 0 ? 0.03 * (c.rnd - 0.2) : -0.02, 0, q * (0.14 + 0.12 * c.rnd), 0.12); }
function look(c: Ctx, k = 1, x = 0) { w.set(B.Head, x + noise(c.time * 0.35, c.rnd + 5) * 0.07 * k, noise(c.time * 0.31, c.rnd + 9) * 0.38 * k, noise(c.time * 0.27, c.rnd + 4) * 0.05 * k); }
const carry = (c: Ctx, bob = 0) => { for (const s of [1, -1]) w.arm(s, 0.42 + bob, 0.1, -0.12, 1.12 - 0.012 * breathe(c), 0.05, 0); };
const blink = (c: Ctx) => { const t = (c.time + c.rnd * 5) % 3.7; return t < 0.14 ? sin(t / 0.14 * PI) : 0; };
const face = (o: number, wd: number, lift: number, ang: number, lid: number, smile = 0) => { const f = w.p.face; f[0] = o; f[1] = wd; f[2] = lift; f[3] = ang; f[4] = lid; f[5] = smile; };

/** Lying orientation: belly down with the head towards +Z, the way the person was heading. side only mirrors the roll. */
const lie = (side: number, q: THREE.Quaternion, roll = 0) => q.setFromEuler(_e.set(PI / 2, 0, 0)).multiply(_q.setFromAxisAngle(_a.set(0, 1, 0), side * roll));

export function pose(state: PersonState, c: Ctx, out: Pose) {
  w.p = out; w.h = c.h; out.curl[0] = out.curl[1] = c.hold ? 0.15 : state === 'run' ? 1.5 : state === 'panic' || state === 'dive' || state === 'celebrate' ? 0.02 : state === 'sit' ? 0.15 : 0.35; const { h, t, time, speed: v } = c, Y = h.rest[0][1], bl = blink(c), S = h.H / 1.76;
  switch (state) {
    case 'idle': { stand(c); look(c); if (c.hold) carry(c); else if (c.rnd > 0.72) { w.arm(1, -0.42, h.armOut + 0.42, 1.0, 1.72, -0.5); w.arm(-1, 0.05 + 0.02 * breathe(c), h.armOut, 0.1, 0.22); } else for (const s of [1, -1]) w.arm(s, 0.03 + 0.03 * noise(time * 0.4, s + c.rnd), h.armOut, 0.15, 0.2 + 0.04 * breathe(c), 0.05); face(0.08, 1, 0.1, 0, 0.16 + bl, c.hold ? 0.6 : 0.5 * c.rnd - 0.05); break; }
    case 'walk': {
      const T = period('walk', v, h.L1 + h.L2), k = clamp(v / 0.5); const a = gait(c, T, 0.62, 0.055 + 0.03 * k, 0.022 * k, 0.008), f = c.phase * 2 * PI, g = clamp(a * 2.6); w.set(B.Hips, 0.03, -0.12 * g * cos(f), 0.035 * g * sin(f)); w.set(B.Spine, 0.025, 0.1 * g * cos(f), -0.03 * g * sin(f)); w.set(B.Chest, 0, 0.13 * g * cos(f), 0); w.set(B.Neck, 0.01, -0.06 * g * cos(f)); look(c, 0.5);
      if (c.hold) carry(c, 0.02 * sin(f * 2)); else for (const s of [1, -1]) w.arm(s, -s * 0.52 * g * cos(f - 0.15) + 0.04, h.armOut, 0.15, 0.28 + 0.22 * g * (0.5 - 0.5 * s * cos(f - 0.5)), 0.05); face(0.08, 1, 0.05, 0, 0.15 + bl, 0.25); break; }
    case 'run': {
      const T = period('run', v, h.L1 + h.L2), a = gait(c, T, 0.36, 0.2, 0.06, -0.012), f = c.phase * 2 * PI, g = clamp(0.35 + a * 1.6); w.set(B.Hips, 0.12, -0.16 * g * cos(f), 0.04 * sin(f)); w.set(B.Spine, 0.09, 0.14 * g * cos(f)); w.set(B.Chest, 0.03, 0.2 * g * cos(f)); w.set(B.Neck, -0.08, -0.1 * g * cos(f)); w.set(B.Head, -0.1, -0.08 * g * cos(f));
      if (c.hold) carry(c, 0.05 * sin(f * 2)); else for (const s of [1, -1]) w.arm(s, -s * 0.85 * g * cos(f - 0.1) + 0.02, 0.16, 0.3, 1.5 - 0.25 * s * cos(f), 0); face(0.35, 0.95, 0.35, -0.2, 0.06 + bl); break; }
    case 'panic': {
      const T = period('panic', v, h.L1 + h.L2), a = gait(c, T, 0.36, 0.2, 0.05, 0.03), f = c.phase * 2 * PI; void a; w.set(B.Hips, 0.02 + 0.04 * sin(f * 2), -0.14 * cos(f), 0.07 * sin(f)); w.set(B.Spine, -0.05, 0.12 * cos(f), -0.06 * sin(f)); w.set(B.Chest, -0.08, 0.12 * cos(f), 0.05 * sin(time * 9)); w.set(B.Neck, -0.04); w.set(B.Head, -0.12 + 0.06 * sin(time * 11), 0.4 * sin(time * 3.7 + c.rnd * 6), 0.12 * sin(time * 8.3));
      for (const s of [1, -1]) { const u = time * 10.5 + s * 1.3 + c.rnd * 4; if (c.hold) w.arm(s, 2.6 + 0.1 * sin(time * 10.5 + c.rnd * 4), 0.1, 0, 0.5 + 0.12 * sin(time * 8.1), -0.9); else w.arm(s, 0.35 + 0.4 * sin(u * 0.83), 2.45 + 0.34 * sin(u), 0.3 * sin(u * 0.7), 0.55 + 0.5 * sin(u * 1.1 + 1), 0.4 * sin(u * 1.9), 0.3 * sin(u * 1.3)); } face(1.15 + 0.25 * sin(time * 13), 0.9, 1, -0.9, 0, -0.55); break; }
    case 'dive': {
      const s = c.side, j = sstep(0.1, 0.42, t), land = sstep(0.5, 0.68, t) * (1 - c.air), fly = clamp((t - 0.12) / 0.46), pre = sstep(0, 0.12, t) * (1 - sstep(0.12, 0.24, t)); lie(s, _q2, 0.22 * (1 - land) * sin(PI * fly)); out.q[B.Hips].identity().slerp(_q2, j); const ground = 0.125 * S + 0.02 * sin(clamp((t - 0.62) / 0.22) * PI); const arc = lerp(Y, ground, fly) + lerp(0.5, 0.1, c.air) * sin(fly * PI) * (1 - land); out.hip.set(0, lerp(arc, ground, land) - 0.2 * pre, 0);
      w.set(B.Spine, -0.16 * j + 0.1 * land, 0, 0); w.set(B.Chest, -0.18 * j + 0.06 * land); w.set(B.Neck, -0.25 * j); w.set(B.Head, -0.4 * j + 0.12 * land, 0, 0); for (const q of [1, -1]) { w.arm(q, 2.75 * j + 0.1 * sin(time * 16 + q), 0.18 + 0.12 * land, 0.2, 0.25 + 0.35 * land, -0.4 * j); w.leg(q, -0.22 * j + 0.5 * pre + (1 - land) * 0.4 * j * sin(time * 15 + q * 1.6), 0.12 + 0.1 * j, 0.35 * j * (1 - land) + 0.9 * pre + 0.1, 0.7 * j, 0); } face(1.35 * (1 - land) + 0.25, 0.92, 1, -0.9, 0.9 * land, -0.5); break; }
    case 'down': {
      const s = c.side; lie(s, out.q[B.Hips], 0.05 * sin(time * 2.1)); out.hip.set(0, (0.128 + 0.006 * sin(time * 5)) * S, 0); w.set(B.Spine, -0.03 + 0.015 * sin(time * 5)); w.set(B.Chest, -0.06); const peek = sstep(0.55, 0.9, sin(time * 0.9 + c.rnd * 6)); w.set(B.Neck, 0.05 - 0.3 * peek); w.set(B.Head, 0.05 - 0.45 * peek, 0.5 * peek * sin(time * 1.7), 0.1); const tr = 0.03 * sin(time * 23);
      for (const q of [1, -1]) { w.arm(q, 2.62 + tr, 0.5 - 0.12 * peek, -0.5, 1.85 - 0.25 * peek + tr, 0.3); const kick = Math.max(0, sin(time * 3.1 + q * 1.4 + c.rnd * 4)); w.leg(q, 0.02, 0.17, 0.12 + 0.75 * kick * kick, 0.75, 0.2); } face(0.35 + 0.3 * peek, 0.95, 0.9, -0.9, 0.85 - 0.8 * peek, -0.7); break; }
    case 'getup': {
      const s = c.side, a = sstep(0.02, 0.4, t), u = sstep(0.38, 0.88, t); lie(s, _q2); _q3.setFromEuler(_e.set(lerp(0.95, 0, u), 0, 0)); out.q[B.Hips].copy(_q2).slerp(_q3, a); const sq = 0.36 * h.H * 0.62; out.hip.set(0, lerp(lerp(0.128 * S, sq + 0.12, a), Y - 0.012, u) , lerp(0, -0.1 * a, u)); w.set(B.Spine, 0.25 * a * (1 - u)); w.set(B.Chest, 0.15 * a * (1 - u)); w.set(B.Neck, -0.2 * (1 - u)); w.set(B.Head, -0.35 * a * (1 - u) + 0.0, 0.5 * sin(t * 5) * u * (1 - sstep(1.1, 1.6, t)));
      for (const q of [1, -1]) { w.arm(q, lerp(lerp(2.6, 1.15, a), c.hold ? 0.42 : 0.05, u), lerp(lerp(0.5, 0.2, a), c.hold ? 0.1 : h.armOut, u), c.hold ? -0.12 * u : 0.1, lerp(lerp(1.8, 0.15, a), c.hold ? 1.12 : 0.2, u), -0.9 * a * (1 - u)); const b = q > 0 ? B.ThighL : B.ThighR; w.foot(q, q * (h.hipX + 0.03), h.ankle + 0.05 * (1 - u), lerp(0.08, 0, u) * q, 0.35 * (1 - u), q * 0.15, 0.25 * (1 - u)); if (a < 1) { const k = [out.q[b].clone(), out.q[b + 1].clone(), out.q[b + 2].clone()]; w.leg(q, 0.02, 0.17, 0.2, 0.75, 0.2); for (let i = 0; i < 3; i++) out.q[b + i].slerp(k[i], sstep(0, 0.32, t)); } } face(0.3, 1, 0.5, -0.4, 0.3 + bl); break; }
    case 'wave': { stand(c, 0.6); out.hip.y += 0.006 * sin(time * 7); w.set(B.Chest, -0.02, 0.1, 0.05); w.set(B.Neck, 0); w.set(B.Head, -0.06, 0.05 * sin(time * 1.1), 0.09 + 0.03 * sin(time * 3.4)); out.curl[1] = 0.05; w.arm(-1, 0.22, 1.5 + 0.06 * sin(time * 6.6), -1.35, 1.55 + 0.36 * sin(time * 6.6), 0, 0.5); if (c.hold) w.arm(1, 0.42, 0.1, -0.12, 1.12); else w.arm(1, 0.02, h.armOut + 0.03, 0.1, 0.3); face(0.42, 1.32, 0.6, 0, 0.2 + bl, 1); break; }
    case 'angry': {
      stand(c, 0.4); const sh = time * 8.5, hop = Math.max(0, sin(time * 2.1 + c.rnd)) ** 4; w.set(B.Spine, 0.14 + 0.03 * sin(sh)); w.set(B.Chest, 0.05, -0.18 + 0.05 * sin(sh)); w.set(B.Neck, 0.08); w.set(B.Head, -0.06 + 0.06 * sin(sh), 0.12 + 0.12 * sin(time * 2.3), 0.05 * sin(sh * 0.5)); out.curl[1] = 2.2; w.arm(-1, 1.12 + 0.24 * sin(sh), 0.5, -0.45, 1.75 + 0.34 * sin(sh + 0.7), 0.1); if (c.hold) w.arm(1, 0.42 + 0.03 * sin(sh), 0.1, -0.12, 1.12); else w.arm(1, -0.42, h.armOut + 0.42, 1.0, 1.72, -0.5);
      if (hop > 0.02) w.foot(1, h.hipX + 0.03, h.ankle + 0.13 * hop, 0.05, 0.1 * hop, 0.2, 0.2); face(0.55 + 0.55 * sin(time * 9.3) * sin(time * 2.7), 1.05, -0.5, 1, 0.26 + bl * 0.7, -0.9); break; }
    case 'celebrate': {
      const u = time * 6.2 + c.rnd * 3, j = Math.max(0, sin(u)), cr = Math.max(0, -sin(u)); out.hip.set(0, Y - 0.012 + 0.17 * j - 0.09 * cr, 0); w.set(B.Hips, 0.04 * cr, 0.2 * sin(u * 0.5)); w.set(B.Spine, 0.06 * cr - 0.05); w.set(B.Chest, -0.07); w.set(B.Neck, -0.05); w.set(B.Head, -0.16, 0, 0.12 * sin(u * 0.5)); for (const s of [1, -1]) w.foot(s, s * (h.hipX + 0.03 + 0.03 * j), h.ankle + 0.17 * j + 0.03 * j, -0.05 * j, 0.55 * j, s * 0.2, 0.2);
      for (const s of [1, -1]) if (c.hold) w.arm(s, 2.62 + 0.08 * sin(u), 0.1, 0, 0.42 + 0.22 * cr, -0.9); else w.arm(s, 0.35, 2.45 + 0.15 * sin(u), 0.3, 0.35 + 0.7 * cr); face(0.72, 1.35, 0.9, 0, 0.3 + bl, 1.2); break; }
    case 'sit': { const seat = 0.46 + 0.1 * S; out.hip.set(0, seat, 0); w.set(B.Hips, -0.12); w.set(B.Spine, 0.1 + 0.008 * breathe(c)); w.set(B.Chest, 0.03 - 0.016 * breathe(c)); w.set(B.Neck, 0.02); look(c, 1); const kz = h.L1 * 0.96, tap = Math.max(0, sin(time * 5)) * (c.rnd > 0.5 ? 1 : 0) * 0.1; for (const s of [1, -1]) { w.foot(s, s * (h.hipX + (h.skirt ? -0.02 : 0.035)), h.ankle, kz - 0.02 + (s > 0 ? 0.04 : 0), s > 0 ? -tap : 0, s * (h.skirt ? 0.02 : 0.12), h.skirt ? -0.06 : 0.08); if (c.hold) w.arm(s, 0.5, 0.1, -0.12, 0.95); else w.arm(s, 0.1, 0.16, 0.08, 1.2 + 0.02 * breathe(c), 0.2); } face(0.08, 1.02, 0.05, 0, 0.24 + bl, 0.35); break; }
  }
}
/** Hands on the wheel, for the static driver in the delivery car. */
export function drivePose(h: Human, out: Pose) { w.p = out; w.h = h; out.hip.set(0, 0.56, 0); w.set(B.Hips, -0.3); w.set(B.Spine, 0.06); w.set(B.Chest, 0.02); w.set(B.Neck, 0.12); w.set(B.Head, 0.08, -0.1); for (const s of [1, -1]) w.arm(s, 1.018, 0.006, -0.037, 0.3, -0.085); out.curl[0] = out.curl[1] = 1.35; for (const s of [1, -1]) w.foot(s, s * 0.13, 0.18, 0.74, -0.45, s * 0.1, 0.1); face(0.4, 1.3, 0.5, 0, 0.16, 1); }
