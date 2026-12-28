/** Townsfolk. One skinned mesh and one draw call each; geometry is cached per seed. */
import * as THREE from 'three';
import type { V3 } from '../core/math.ts';
import { Buf, NOUV } from './parts/geo.ts';
import { pizzaBox } from './parts/details.ts';
import { carMaterial } from './parts/paint.ts';
import { coarse, geometry, reindex } from './parts/rig.ts';
import { CASTER_LAYER } from '../fx/post/csm.ts';
import { B, buildHuman, type Human, PARENT } from './parts/human.ts';
import { drivePose, period, Pose, pose, type PersonState } from './parts/motion.ts';
import { clamp, sstep } from './parts/surface.ts';
export type { PersonState } from './parts/motion.ts';
void Buf; void NOUV;

function material(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }); m.shadowSide = THREE.DoubleSide;
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aCa; attribute vec4 aCb; attribute vec4 aMt; varying vec3 pA; varying vec3 pB; varying vec4 pM; varying vec2 pU; flat varying int pP;').replace('#include <begin_vertex>', '#include <begin_vertex>\n pA = aCa.rgb; pB = aCb.rgb; pM = aMt; pU = uv; pP = int(aMt.b*255./16. + .5);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      varying vec3 pA; varying vec3 pB; varying vec4 pM; varying vec2 pU; flat varying int pP;
      float ph(vec2 p){ p = fract(p*vec2(.1031,.1030)); p += dot(p, p.yx+33.33); return fract((p.x+p.y)*p.x); }
      float band(float x, float w){ float f = fwidth(x)+1e-4; float t = abs(fract(x)-.5)*2.; return 1.-smoothstep(w-f, w+f, t); }
      float fabric(int id, vec2 u, inout float r){
        if (id == 1) return band(u.x*26., .42) * .9 + band(u.x*26.+.5, .07)*.0;
        if (id == 2) return band(u.y*17., .45);
        if (id == 3) { vec2 q = u*24.; q.x += .5*mod(floor(q.y), 2.); vec2 c = fract(q)-.5; float f = fwidth(q.y)+1e-4; return 1.-smoothstep(.2-f, .2+f, length(c)); }
        if (id == 4) { float a = band(u.x*11., .45), b = band(u.y*11., .45), c = band(u.x*11.+.5, .08), d = band(u.y*11.+.5, .08); return clamp(a*.38 + b*.38 + (c+d)*.35, 0., 1.); }
        if (id == 5) { vec2 q = u*15., i = floor(q); float v = 0.; for (int k=0;k<4;k++){ vec2 o = i + vec2(k&1, k>>1) ; vec2 g = q - o - vec2(ph(o), ph(o+7.))*.6; float a = atan(g.y, g.x) + ph(o+3.)*6.; float l = length(g); float p = .19 + .085*cos(a*5.); float f = fwidth(q.x)+1e-3; v = max(v, (1.-smoothstep(p-f, p+f, l)) * (.65 + .35*step(.07, l))); } return v; }
        if (id == 6) { vec2 q = u*vec2(95., 70.); q.y += abs(fract(q.x)-.5)*1.2; float f = clamp(fwidth(q.y)*1.6, 0., 1.); return mix(smoothstep(.55, .95, abs(fract(q.y)-.5)*2.)*.4, .13, f); }
        if (id == 7) { float n = ph(floor(u*vec2(900., 260.))); return n*.4*(1.-clamp(fwidth(u.x)*300., 0., 1.)) + .15; }
        return 0.; }`)
      .replace('#include <color_fragment>', /* glsl */`
      float pR = pM.r; vec3 pc = mix(pow(pA, vec3(2.2)), pow(pB, vec3(2.2)), fabric(pP, pU, pR)); diffuseColor.rgb = pc * mix(.42, 1., pM.g);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pR;')
      // cheap subsurface: skin glows a little red where it turns away from the viewer
      .replace('#include <emissivemap_fragment>', 'if (pM.a > .5) { float k = 1. - saturate(dot(normal, normalize(vViewPosition))); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*vec3(1.22, .82, .72), smoothstep(.35, 1., k)*.7); }');
  };
  m.customProgramCacheKey = () => 'person-1'; return m;
}

let boxGeo: THREE.BufferGeometry | null = null;
/** 0.42 x 0.05 x 0.42 m, origin at its centre. */
export function buildPizzaBox(): THREE.Object3D { if (!boxGeo) { const b = new Buf(); pizzaBox(b, new THREE.Matrix4()); boxGeo = geometry(b); } const m = new THREE.Mesh(boxGeo, carMaterial(0xffffff, 0)); m.castShadow = m.receiveShadow = true; m.name = 'pizzaBox'; return m; }

/** Few triangles, for the shadow only. */
const outlines = new WeakMap<THREE.BufferGeometry, THREE.BufferAttribute>(), outline = (g: THREE.BufferGeometry) => { let i = outlines.get(g); if (!i) outlines.set(g, i = coarse(g, 0.05)); return i; };
const BLEND: Record<PersonState, number> = { idle: 0.32, walk: 0.24, run: 0.18, panic: 0.16, dive: 0.09, down: 0.28, getup: 0.14, wave: 0.26, angry: 0.24, celebrate: 0.2, sit: 0.4 };
const _p = new THREE.Vector3(), _q = new THREE.Vector3();
export class Person {
  readonly group = new THREE.Group(); state: PersonState = 'idle'; readonly materials: THREE.Material[]; /** +1/-1: local X side this person dives to. Set before setState('dive') to dive away from the car. */ diveSide: 1 | -1;
  readonly height: number; private _holding = false; private box: THREE.Object3D; private bones: THREE.Bone[] = []; private h: Human; private cur = new Pose(); private from = new Pose(); private out = new Pose(); private t = 0; private time: number; private phase: number; private bt = 1; private bd = 0.3; private rnd: number; private mesh: THREE.SkinnedMesh; private sp = 0; private air = 0; private ly = 0; private yaw = 0; private yo = 0; /** box carried on one hand / over the head, 0..1 */ private one = 0; private over = 0;
  constructor(seed: number, outfit?: string) {
    const h = this.h = buildHuman(seed, outfit); this.height = h.H; this.rnd = (Math.imul(seed + 11, 2654435761) >>> 0) / 4294967296; this.time = this.rnd * 40; this.phase = this.rnd; this.diveSide = this.rnd > 0.5 ? 1 : -1;
    for (let i = 0; i < B.Count; i++) { const b = new THREE.Bone(), p = PARENT[i]; const r = h.rest[i], q: V3 = p < 0 ? [0, 0, 0] : h.rest[p]; b.position.set(r[0] - q[0], r[1] - q[1], r[2] - q[2]); this.bones.push(b); if (p >= 0) this.bones[p].add(b); }
    const m = material(); this.materials = [m]; this.mesh = new THREE.SkinnedMesh(h.geo, m); this.mesh.receiveShadow = true; this.mesh.add(this.bones[0]); this.mesh.updateMatrixWorld(true); this.mesh.bind(new THREE.Skeleton(this.bones)); this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 2.2); this.group.add(this.mesh);
    const c = new THREE.SkinnedMesh(reindex(h.geo, outline(h.geo)), m); c.castShadow = true; c.layers.set(CASTER_LAYER); c.boundingSphere = this.mesh.boundingSphere; this.mesh.add(c); c.bind(this.mesh.skeleton, this.mesh.bindMatrix); this.shade = c;
    this.box = buildPizzaBox(); this.box.visible = false; this.group.add(this.box); this.materials.push((this.box as THREE.Mesh).material as THREE.Material); this.update(0, 0); 
  }
  private shade: THREE.Mesh;
  /** Shadow from the full mesh instead of a coarse one. */
  crisp(on: boolean) { this.mesh.castShadow = on; this.shade.visible = !on; }
  get holding() { return this._holding; } set holding(v: boolean) { if (v === this._holding) return; this.snap(0.3); this._holding = v; this.box.visible = v; }
  private snap(d: number) { this.from.copy(this.cur); this.bt = 0; this.bd = d; }
  setState(s: PersonState) { if (s === this.state) return; this.snap(BLEND[s]); this.state = s; this.t = 0; }
  /** speed = how fast the game moves this person along its local +Z, m/s. Feet are timed to match it. */
  update(dt: number, speed: number) {
    this.t += dt; this.time += dt; const y = this.group.position.y, yaw = this.group.rotation.y;
    if (dt > 0) { const up = Math.abs(y - this.ly) / dt > 0.7 ? 1 : 0; this.air += (up - this.air) * Math.min(1, dt * (up ? 25 : 9)); }
    // when the game turns somebody round on the spot (a dive), swing the body there instead of snapping
    const dy = wrap(yaw - this.yaw); if (Math.abs(dy) > 0.6) this.yo = wrap(this.yo - dy); this.yo *= Math.exp(-dt * 13); this.mesh.rotation.y = this.yo; this.ly = y; this.yaw = yaw;
     this.sp += (Math.max(0, speed) - this.sp) * Math.min(1, dt * 18 + (dt === 0 ? 1 : 0)); const s = this.state; if (s === 'walk' || s === 'run' || s === 'panic') this.phase = (this.phase + dt / period(s, this.sp, this.h.L1 + this.h.L2)) % 1;
    pose(s, { h: this.h, t: this.t, time: this.time, phase: this.phase, speed: this.sp, side: this.diveSide, hold: this._holding, rnd: this.rnd, air: this.air }, this.out); this.bt = Math.min(1, this.bt + dt / this.bd); if (this.bt < 1) this.cur.blend(this.from, this.out, sstep(0, 1, this.bt)); else this.cur.copy(this.out);
    { const k = dt === 0 ? 1 : 1 - Math.exp(-dt * 12); this.one += ((s === 'wave' || s === 'angry' ? 1 : 0) - this.one) * k; this.over += ((s === 'celebrate' || s === 'panic' ? 1 : 0) - this.over) * k; }
    this.apply(this.cur);
  }
  private apply(p: Pose) {
    const b = this.bones, h = this.h; for (let i = 0; i < 17; i++) b[i].quaternion.copy(p.q[i]); b[B.Hips].position.copy(p.hip); const [o, wd, lift, ang, lid, smile] = p.face;
    const my = 0.2 + 0.95 * o; b[B.Mouth].scale.set(wd * (1 - 0.18 * clamp(o)), my, 1); b[B.CornL].position.y = b[B.CornR].position.y = smile * 0.0085 / my; b[B.CornL].position.z = b[B.CornR].position.z = -0.002 * Math.abs(smile); for (const [k, s] of [[B.BrowL, 1], [B.BrowR, -1]] as const) { const r = h.rest[k], q = h.rest[B.Head]; b[k].position.set(r[0] - q[0] - s * 0.003 * Math.max(0, ang), r[1] - q[1] + 0.0065 * lift - 0.005 * Math.max(0, ang), r[2] - q[2] + 0.001); b[k].rotation.z = s * 0.42 * ang; } b[B.Lids].rotation.x = -0.75 + 1.5 * clamp(lid); b[B.FingL].rotation.z = -p.curl[0]; b[B.FingR].rotation.z = p.curl[1];
    if (this._holding) { this.mesh.updateMatrixWorld(true); const inv = this.group.matrixWorld; b[B.HandL].localToWorld(_p.set(0, -0.06, 0.0)); b[B.HandR].localToWorld(_q.set(0, -0.06, 0.0)); _q.lerp(_p, this.one); const m = _p.add(_q).multiplyScalar(0.5); m.applyMatrix4(_m.copy(inv).invert()); this.box.position.set(m.x - 0.12 * this.one, m.y + 0.045, m.z + 0.1 * (1 - this.over)); }
  }
}
const _m = new THREE.Matrix4(); const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The red-capped driver, posed and frozen, for the delivery car's cabin. Local frame: seat reference on the car floor. */
export function bakeDriver(b: Buf, m: THREE.Matrix4) {
  const h = buildHuman(4242, 'driver'), p = new Pose(); drivePose(h, p); const M: THREE.Matrix4[] = []; const one = new THREE.Vector3(1, 1, 1); const loc = (i: number) => { const r = h.rest[i], q = PARENT[i] < 0 ? [0, 0, 0] : h.rest[PARENT[i]]; return new THREE.Vector3(r[0] - q[0], r[1] - q[1], r[2] - q[2]); };
  for (let i = 0; i < B.Count; i++) { const l = new THREE.Matrix4().compose(i === 0 ? p.hip : loc(i), i < 17 ? p.q[i] : new THREE.Quaternion().setFromEuler(new THREE.Euler(i === B.Lids ? -0.5 : 0, 0, i === B.FingL ? -p.curl[0] : i === B.FingR ? p.curl[1] : 0)), i === B.Mouth ? new THREE.Vector3(1.15, 0.6, 1) : one); M.push(i === 0 ? l : M[PARENT[i]].clone().multiply(l)); }
  const S = M.map((x, i) => x.clone().multiply(new THREE.Matrix4().makeTranslation(-h.rest[i][0], -h.rest[i][1], -h.rest[i][2])).premultiply(m)); const g = h.geo, P = g.attributes.position, N = g.attributes.normal, I = g.attributes.skinIndex, W = g.attributes.skinWeight, C = g.attributes.aCa.array, T = g.attributes.aMt.array, o = b.count, a = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { a.set(0, 0, 0); n.set(0, 0, 0); for (let k = 0; k < 4; k++) { const w = W.getComponent(i, k); if (!w) continue; const x = S[I.getComponent(i, k)]; a.addScaledVector(t.fromBufferAttribute(P, i).applyMatrix4(x), w); n.addScaledVector(t.fromBufferAttribute(N, i).transformDirection(x), w); } n.normalize(); const ao = 0.5 + 0.5 * T[i * 4 + 1] / 255; b.v([a.x, a.y, a.z], [n.x, n.y, n.z], { c: (Math.round(C[i * 4] * ao) << 16) | (Math.round(C[i * 4 + 1] * ao) << 8) | Math.round(C[i * 4 + 2] * ao), r: T[i * 4] / 255, flex: 0 }); }
  for (const i of g.index!.array) b.idx.push(o + i);
}
