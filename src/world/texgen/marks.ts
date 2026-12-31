/**
 * Tyre marks and stains are painted into two town-sized maps that the ground shader reads, so they cost the same whether
 * there is one mark or ten thousand and can never z-fight. marks: R8, 4 cm per texel (8 cm below top quality). stains: RGBA8 (scorch, dust, water, crater), 25 cm.
 */
import * as THREE from 'three';
import { BOUNDS } from '../layout.ts';

/** Half size of the area covered by the maps, metres. */
export const MAP_X = BOUNDS.x + 2, MAP_Z = BOUNDS.z + 2;
const MAXQ = 1024, cam = new THREE.Camera();
const target = (w: number, h: number, format: THREE.PixelFormat) => { const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, format, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4 }); t.texture.mipmapsAutoUpdate = false; return t; };

export class Marks {
  marks: THREE.WebGLRenderTarget; readonly stains: THREE.WebGLRenderTarget;
  private geo = new THREE.BufferGeometry(); private pos = new Float32Array(MAXQ * 4 * 2); private dat = new Float32Array(MAXQ * 4 * 2); private n = 0; private scene = new THREE.Scene(); private mesh: THREE.Mesh;
  private wheels = new Map<number, { x: number; z: number; px: number; pz: number; s: number; w: number }>();
  private sGeo = new THREE.BufferGeometry(); private sPos = new Float32Array(64 * 6 * 2); private sDat = new Float32Array(64 * 6 * 4); private sn = 0; private sScene = new THREE.Scene(); private sMesh: THREE.Mesh;
  private stale = 0; private first = true;

  constructor(private r: THREE.WebGLRenderer) {
    const max = r.capabilities.maxTextureSize, W = Math.min(8192, max); this.marks = target(W, Math.round(W * MAP_Z / MAP_X), THREE.RedFormat); this.stains = target(1296, Math.round(1296 * MAP_Z / MAP_X), THREE.RGBAFormat);
    const ix = new Uint16Array(MAXQ * 6); for (let i = 0; i < MAXQ; i++) ix.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    const dyn = (g: THREE.BufferGeometry, k: string, a: Float32Array, n: number) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); };
    dyn(this.geo, 'position', this.pos, 2); dyn(this.geo, 'aD', this.dat, 2); this.geo.setIndex(new THREE.BufferAttribute(ix, 1)); dyn(this.sGeo, 'position', this.sPos, 2); dyn(this.sGeo, 'aD', this.sDat, 4);
    const base = { glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const, ext = `vec2(${MAP_X.toFixed(3)}, ${MAP_Z.toFixed(3)})`;
    this.mesh = new THREE.Mesh(this.geo, new THREE.RawShaderMaterial({ ...base, vertexShader: `precision highp float; in vec2 position; in vec2 aD; out vec2 vD; void main(){ vD = aD; gl_Position = vec4(position/${ext}, 0., 1.); }`,
      // edges carry a little more rubber than the middle, as real skids do
      fragmentShader: `precision highp float; in vec2 vD; out vec4 o; void main(){ float u = abs(vD.x); o = vec4(vD.y*smoothstep(1., .72, u)*mix(.80, 1., smoothstep(.15, .6, u))); }` }));
    this.sMesh = new THREE.Mesh(this.sGeo, new THREE.RawShaderMaterial({ ...base, blendEquation: THREE.AddEquation, vertexShader: `precision highp float; in vec2 position; in vec4 aD; out vec4 vD; void main(){ vD = aD; gl_Position = vec4(position/${ext}, 0., 1.); }`,
      fragmentShader: `precision highp float; in vec4 vD; out vec4 o; void main(){ float r = length(vD.xy), a = atan(vD.y, vD.x), k = vD.w; float e = 1. + .10*sin(a*3. + k*5.) + .07*sin(a*7. + k*11.) + .05*sin(a*13. + k*3.); float v = smoothstep(1., .25, r/e*1.05); o = vec4(vD.z < .5 ? v : 0., vD.z > .5 && vD.z < 1.5 ? v : 0., vD.z > 1.5 && vD.z < 2.5 ? v*1.4 : 0., vD.z > 2.5 ? v : 0.); }` }));
    this.mesh.frustumCulled = this.sMesh.frustumCulled = false; this.geo.boundingSphere = this.sGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3); this.scene.add(this.mesh); this.sScene.add(this.sMesh);
  }

  skid(id: number, x: number, z: number, dx: number, dz: number, width: number, s: number) {
    let w = this.wheels.get(id); const hw = width * 0.55; let px = -dz * hw, pz = dx * hw; s = Math.min(1, Math.max(0, s));
    if (!w || Math.hypot(x - w.x, z - w.z) > 3) { this.wheels.set(id, { x, z, px, pz, s: 0, w: hw }); return; }
    const mx = x - w.x, mz = z - w.z, L = Math.hypot(mx, mz); if (L < 0.06) { w.s = Math.max(w.s, s * 0.8); return; }
    // The mark lies across the real path of travel, so spins leave clean arcs.
    px = -mz / L * hw; pz = mx / L * hw; if (px * w.px + pz * w.pz < 0) { w.px = -w.px; w.pz = -w.pz; }
    if (this.n < MAXQ) { const o = this.n++ * 8, P = this.pos, D = this.dat; P[o] = w.x - w.px; P[o + 1] = w.z - w.pz; P[o + 2] = w.x + w.px; P[o + 3] = w.z + w.pz; P[o + 4] = x - px; P[o + 5] = z - pz; P[o + 6] = x + px; P[o + 7] = z + pz; D[o] = -1; D[o + 1] = w.s; D[o + 2] = 1; D[o + 3] = w.s; D[o + 4] = -1; D[o + 5] = s; D[o + 6] = 1; D[o + 7] = s; }
    w.x = x; w.z = z; w.px = px; w.pz = pz; w.s = s;
  }
  skidEnd(id: number) { this.wheels.delete(id); }
  stain(x: number, z: number, r: number, kind: number) {
    if (this.sn >= 64) this.flush(); const o = this.sn++ * 6, seed = (x * 12.9 + z * 78.2) % 6.28; const R = r * 1.25; [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => { this.sPos.set([x + a * R, z + b * R], (o + i) * 2); this.sDat.set([a * 1.25, b * 1.25, kind, seed], (o + i) * 4); });
  }
  /** The full map takes a weak card long to repaint, so it is only used at top quality. Marks made so far are lost when it changes. True if it did. */
  setFine(on: boolean): boolean {
    const W = Math.min(on ? 8192 : 4096, this.r.capabilities.maxTextureSize); if (W === this.marks.width) return false;
    this.marks.dispose(); this.marks = target(W, Math.round(W * MAP_Z / MAP_X), THREE.RedFormat); this.fresh(this.marks); return true;
  }
  private fresh(...maps: THREE.WebGLRenderTarget[]) {
    const r = this.r, rt = r.getRenderTarget(), cc = new THREE.Color(), ca = r.getClearAlpha(); r.getClearColor(cc); r.setClearColor(0, 0); for (const t of maps) { r.setRenderTarget(t); r.clear(true, false, false); } r.setClearColor(cc, ca); r.setRenderTarget(rt);
  }
  /** Draws what was queued. Call once per frame before the main render. */
  flush(dt = 0) {
    this.stale += dt; const r = this.r; if (!this.n && !this.sn && !this.first) return; const rt = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false;
    if (this.first) { this.first = false; this.fresh(this.marks, this.stains); }
    if (this.n) {
      this.geo.setDrawRange(0, this.n * 6); for (const [k, m] of [['position', 2], ['aD', 2]] as const) { const a = this.geo.getAttribute(k) as THREE.BufferAttribute; a.clearUpdateRanges(); a.addUpdateRange(0, this.n * 4 * m); a.needsUpdate = true; }
      // Mips only matter for marks seen from afar: refresh them a few times per second.
      this.marks.texture.mipmapsAutoUpdate = this.stale > 0.4; if (this.stale > 0.4) this.stale = 0; r.setRenderTarget(this.marks); r.render(this.scene, cam); this.n = 0;
    }
    if (this.sn) { this.sGeo.setDrawRange(0, this.sn * 6); for (const k of ['position', 'aD']) this.sGeo.getAttribute(k).needsUpdate = true; this.stains.texture.mipmapsAutoUpdate = true; r.setRenderTarget(this.stains); r.render(this.sScene, cam); this.sn = 0; }
    r.autoClear = ac; r.setRenderTarget(rt);
  }
  clear() { this.first = true; this.n = this.sn = 0; this.wheels.clear(); this.flush(); }
}
