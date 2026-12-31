/**
 * Frame graph: scene (MSAA, HDR, depth) -> half-res distance -> AO + sunlit air -> blur -> soft particles (half res) -> combine
 * -> streaks (full res) -> bloom -> exposure -> grade -> anti-alias, sharpen, grain -> screen.
 */
import * as THREE from 'three';
import type { Cascades } from './csm.ts';
import { AO, BLUR, COMBINE, COMPOSITE, DOWN, EXPOSE, FINAL, HALF_Z, SOFT_BLUR, UP } from './shaders.ts';
import { Quad, pass, target } from './quad.ts';
import { GpuTimer } from './timer.ts';

export const QUALITY = [
  { samples: 0, slices: 1, steps: 3, shaft: 0, bloom: 4, grain: 0.018 },
  { samples: 4, slices: 2, steps: 4, shaft: 10, bloom: 5, grain: 0.022 },
  { samples: 4, slices: 3, steps: 5, shaft: 16, bloom: 6, grain: 0.022 },
];
const u = <T>(value: T) => ({ value });
type Mat = THREE.RawShaderMaterial;

export class Pipeline {
  /** Objects drawn at half resolution with premultiplied alpha and no hardware depth test; they must fade against uZ themselves. */
  readonly soft = new THREE.Scene();
  /** Objects drawn at full resolution on top; they must test against tDepth themselves. */
  readonly sharp = new THREE.Scene();
  /** Uniforms shared with particle materials. */
  readonly shared = { tZ: u<THREE.Texture | null>(null), tDepth: u<THREE.Texture | null>(null), uNF: u(new THREE.Vector2()), uView: u(0), uFull: u(new THREE.Vector2()), uHalf: u(new THREE.Vector2()), uTan: u(new THREE.Vector2()), uCam: u(new THREE.Matrix4()),
    uSh0: u<THREE.Texture | null>(null), uSh1: u<THREE.Texture | null>(null), uSh2: u<THREE.Texture | null>(null), uM0: u(new THREE.Matrix4()), uM1: u(new THREE.Matrix4()), uM2: u(new THREE.Matrix4()) };
  readonly timer: GpuTimer;
  /** Car in view space, w = 0..1: how strictly the dust in front of it is limited. */ readonly focus = new THREE.Vector4();
  haze = 0.001; dust = 0; exposure = 1; speed = 0; kick = 0; aoRadius = 1.3; bloomStrength = 0.16;
  private w = 0; private h = 0; private q!: typeof QUALITY[number]; private time = 0; private reset = true; private flip = 0;
  private scene!: THREE.WebGLRenderTarget; private z!: THREE.WebGLRenderTarget; private a!: THREE.WebGLRenderTarget; private b!: THREE.WebGLRenderTarget; private softRt!: THREE.WebGLRenderTarget; private softRt2!: THREE.WebGLRenderTarget; private hdr!: THREE.WebGLRenderTarget; private ldr!: THREE.WebGLRenderTarget;
  private half!: THREE.WebGLRenderTarget; private down: THREE.WebGLRenderTarget[] = []; private up: THREE.WebGLRenderTarget[] = []; private exp: THREE.WebGLRenderTarget[];
  private mZ: Mat; private mAo!: Mat; private mBlur: Mat; private mSoft: Mat; private mCombine: Mat; private mDownK: Mat; private mDown: Mat; private mUp: Mat; private mExp: Mat; private mComp: Mat; private mFinal: Mat;

  constructor(private r: THREE.WebGLRenderer, private quad: Quad, private csm: Cascades, quality: number) {
    const s = this.shared; this.timer = new GpuTimer(r); this.soft.matrixWorldAutoUpdate = this.sharp.matrixWorldAutoUpdate = false;
    this.exp = [0, 1].map(() => target(1, 1, THREE.RGBAFormat, THREE.HalfFloatType, THREE.NearestFilter));
    this.mZ = pass(HALF_Z, { tDepth: s.tDepth, uNF: s.uNF });
    this.mBlur = pass(BLUR, { tSrc: u(null), uDir: u(new THREE.Vector2()) });
    this.mSoft = pass(SOFT_BLUR, { tSrc: u(null), tAo: u(null) });
    this.mCombine = pass(COMBINE, { tScene: u(null), tAo: u(null), tSoft: u(null), tDepth: s.tDepth, uNF: s.uNF, uView: s.uView, uTan: s.uTan, uFull: s.uFull, uCam: s.uCam, uSoft: u(0), uFocus: u(this.focus) }, { FOCUS_MAX: '0.45' });
    this.mDownK = pass(DOWN, { tSrc: u(null), uThr: u(0), uPx: u(new THREE.Vector2()) }, { KARIS: 1 }); this.mDown = pass(DOWN, { tSrc: u(null), uThr: u(0), uPx: u(new THREE.Vector2()) }, { KARIS: 0 });
    this.mUp = pass(UP, { tSrc: u(null), tLow: u(null), uPx: u(new THREE.Vector2()), uMix: u(1) });
    this.mExp = pass(EXPOSE, { tSrc: u(null), tOld: u(null), uDt: u(0), uReset: u(1) });
    this.mComp = pass(COMPOSITE, { tHdr: u(null), tBloom: u(null), tExp: u(null), uExposure: u(1), uBloom: u(0), uSpeed: u(0), uKick: u(0), uAspect: u(1) });
    this.mFinal = pass(FINAL, { tSrc: u(null), uPx: u(new THREE.Vector2()), uTime: u(0), uGrain: u(0) });
    this.setQuality(quality);
  }

  setQuality(q: number) {
    if (this.q === QUALITY[q]) return; this.q = QUALITY[q]; const s = this.shared; this.mAo?.dispose();
    const un: Record<string, THREE.IUniform> = { tZ: s.tZ, tDepth: s.tDepth, uNF: s.uNF, uFull: s.uFull, uHalf: s.uHalf, uTan: s.uTan, uCam: s.uCam, uRadius: u(this.aoRadius), uHaze: u(0), uDust: u(0) }; if (this.q.shaft) Object.assign(un, { uSh0: s.uSh0, uSh1: s.uSh1, uSh2: s.uSh2, uM0: s.uM0, uM1: s.uM1, uM2: s.uM2 });
    this.mAo = pass(AO, un, { SLICES: this.q.slices, STEPS: this.q.steps, SHAFT: this.q.shaft }); this.w = 0;
  }

  private free() { for (const t of [this.scene, this.z, this.a, this.b, this.softRt, this.softRt2, this.hdr, this.ldr, this.half, ...this.down, ...this.up]) t?.dispose(); this.scene?.depthTexture?.dispose(); this.down = []; this.up = []; }
  private build(w: number, h: number) {
    this.free(); this.w = w; this.h = h; const hw = Math.max(1, Math.ceil(w / 2)), hh = Math.max(1, Math.ceil(h / 2));
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.scene = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.q.samples, depthTexture: depth, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.z = target(hw, hh, THREE.RedFormat, THREE.FloatType, THREE.NearestFilter); this.a = target(hw, hh); this.b = target(hw, hh); this.softRt = target(hw, hh); this.softRt2 = target(hw, hh); this.hdr = target(w, h); this.ldr = target(w, h, THREE.RGBAFormat, THREE.UnsignedByteType); this.half = target(hw, hh);
    let x = hw, y = hh; for (let i = 0; i < this.q.bloom; i++) { x = Math.max(2, x >> 1); y = Math.max(2, y >> 1); this.down.push(target(x, y)); if (i < this.q.bloom - 1) this.up.push(target(x, y)); }
    const s = this.shared; s.tZ.value = this.z.texture; s.tDepth.value = depth; s.uFull.value.set(w, h); s.uHalf.value.set(hw, hh); this.reset = true;
  }

  /** Makes sure the render targets exist at this size. */
  prepare(w: number, h: number) { if (w !== this.w || h !== this.h) this.build(w, h); }
  /** Compiles the scene for the target it is really drawn into, the particles and every pass; the driver works in parallel. Call prepare() first. */
  async compile(scene: THREE.Scene, cam: THREE.Camera) {
    const r = this.r, old = r.getRenderTarget(), jobs: Promise<unknown>[] = []; const go = (s: THREE.Scene, t: THREE.WebGLRenderTarget) => { r.setRenderTarget(t); jobs.push(r.compileAsync(s, cam)); };
    go(scene, this.scene); go(this.soft, this.softRt); go(this.sharp, this.hdr); go(this.quad.passes(this.passes), this.hdr); r.setRenderTarget(old);
    await Promise.race([Promise.all(jobs), new Promise(f => setTimeout(f, 20000))]);
  }
  private get passes(): Mat[] { return [this.mZ, this.mAo, this.mBlur, this.mSoft, this.mCombine, this.mDownK, this.mDown, this.mUp, this.mExp, this.mComp, this.mFinal]; }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number, size: THREE.Vector2) {
    const { r, quad, shared: s, timer: T } = this; this.prepare(size.x, size.y); this.time = (this.time + dt) % 97; T.poll();
    const e = cam.projectionMatrix.elements; s.uNF.value.set(cam.near, cam.far); s.uTan.value.set(1 / e[0], 1 / e[5]); s.uCam.value.copy(cam.matrixWorld);
    const ac = r.autoClear; r.autoClear = true; T.begin('scene'); r.setRenderTarget(this.scene); r.render(scene, cam); r.setRenderTarget(null); T.end();
    this.csm.lights.forEach((l, i) => { const k = i as 0 | 1 | 2; s[`uSh${k}`].value = l.shadow.map?.depthTexture ?? null; s[`uM${k}`].value.copy(l.shadow.matrix); });
    r.autoClear = false; T.begin('ao'); quad.draw(this.mZ, this.z); const au = this.mAo.uniforms; au.uRadius.value = this.aoRadius; au.uHaze.value = this.haze; au.uDust.value = this.dust; quad.draw(this.mAo, this.a);
    const bl = this.mBlur.uniforms; bl.tSrc.value = this.a.texture; bl.uDir.value.set(1, 0); quad.draw(this.mBlur, this.b); bl.tSrc.value = this.b.texture; bl.uDir.value.set(0, 1); quad.draw(this.mBlur, this.a); T.end();
    const live = (g: THREE.Scene) => g.children.some(c => c.visible), hasSoft = live(this.soft); T.begin('particles'); if (hasSoft) { r.setRenderTarget(this.softRt); r.clear(true, false, false); r.render(this.soft, cam); this.mSoft.uniforms.tSrc.value = this.softRt.texture; this.mSoft.uniforms.tAo.value = this.a.texture; quad.draw(this.mSoft, this.softRt2); } T.end();
    T.begin('combine'); const cu = this.mCombine.uniforms; cu.tScene.value = this.scene.texture; cu.tAo.value = this.a.texture; cu.tSoft.value = this.softRt2.texture; cu.uSoft.value = hasSoft ? 1 : 0; quad.draw(this.mCombine, this.hdr);
    if (live(this.sharp)) { r.setRenderTarget(this.hdr); r.render(this.sharp, cam); } T.end();
    T.begin('bloom'); const down = (m: Mat, src: THREE.WebGLRenderTarget, dst: THREE.WebGLRenderTarget, thr: number) => { m.uniforms.tSrc.value = src.texture; m.uniforms.uPx.value.set(1 / src.width, 1 / src.height); m.uniforms.uThr.value = thr; quad.draw(m, dst); };
    down(this.mDownK, this.hdr, this.half, 0); down(this.mDown, this.half, this.down[0], 1.35); const n = this.down.length; for (let i = 1; i < n; i++) down(this.mDown, this.down[i - 1], this.down[i], 0);
    for (let i = n - 2; i >= 0; i--) { const low = i === n - 2 ? this.down[n - 1] : this.up[i + 1], U = this.mUp.uniforms; U.tSrc.value = this.down[i].texture; U.tLow.value = low.texture; U.uPx.value.set(1 / low.width, 1 / low.height); U.uMix.value = 0.92; quad.draw(this.mUp, this.up[i]); }
    const old = this.exp[this.flip], cur = this.exp[this.flip ^= 1], E = this.mExp.uniforms; E.tSrc.value = this.half.texture; E.tOld.value = old.texture; E.uDt.value = dt; E.uReset.value = this.reset ? 1 : 0; this.reset = false; quad.draw(this.mExp, cur); T.end();
    T.begin('grade'); const c = this.mComp.uniforms; c.tHdr.value = this.hdr.texture; c.tBloom.value = this.up[0].texture; c.tExp.value = cur.texture; c.uExposure.value = this.exposure; c.uBloom.value = this.bloomStrength; c.uSpeed.value = this.speed; c.uKick.value = this.kick; c.uAspect.value = this.w / this.h; quad.draw(this.mComp, this.ldr);
    const f = this.mFinal.uniforms; f.tSrc.value = this.ldr.texture; f.uPx.value.set(1 / this.w, 1 / this.h); f.uTime.value = this.time; f.uGrain.value = this.q.grain; quad.draw(this.mFinal, null); T.end(); r.autoClear = ac;
  }
  /** Skip the exposure adaptation once, e.g. after a camera cut. */
  cut() { this.reset = true; }
  dispose() { this.free(); this.exp.forEach(t => t.dispose()); for (const m of this.passes) m.dispose(); }
}
