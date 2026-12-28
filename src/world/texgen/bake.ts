/** Renders layer definitions into a pair of texture arrays on the GPU. */
import * as THREE from 'three';
import { Rng } from '../../core/math.ts';
import { ART } from './canvas.ts';
import { FS_VERT, NOISE_GLSL, surfFrag } from './glsl.ts';
import type { LayerDef } from './layers.ts';

let rndTex: THREE.DataTexture | null = null;
/** 256 x 256 uniform random RGBA8, unfiltered. Shared by every noise function. */
export function randomTexture(): THREE.DataTexture {
  if (rndTex) return rndTex; const r = new Rng(4242), d = new Uint8Array(256 * 256 * 4); for (let i = 0; i < d.length; i++) d[i] = r.next() * 256;
  rndTex = new THREE.DataTexture(d, 256, 256, THREE.RGBAFormat, THREE.UnsignedByteType); rndTex.wrapS = rndTex.wrapT = THREE.RepeatWrapping; rndTex.minFilter = rndTex.magFilter = THREE.NearestFilter; rndTex.needsUpdate = true; return rndTex;
}
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const cam = new THREE.Camera();
export const rawMat = (frag: string, uniforms: Record<string, THREE.IUniform>) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;\n' + FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
/** Draws full-screen passes and leaves the renderer as it found it. */
export class Quad {
  readonly mesh = new THREE.Mesh(tri); readonly scene = new THREE.Scene();
  constructor(readonly r: THREE.WebGLRenderer) { this.mesh.frustumCulled = false; this.scene.add(this.mesh); }
  draw(mat: THREE.Material, rt: THREE.WebGLRenderTarget | null, layer = 0, mip = 0) { this.mesh.material = mat; this.r.setRenderTarget(rt, layer, mip); this.r.render(this.scene, cam); }
  scoped(fn: () => void) { const r = this.r, rt = r.getRenderTarget(), l = r.getActiveCubeFace(), m = r.getActiveMipmapLevel(), ac = r.autoClear, xr = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false; fn(); r.autoClear = ac; r.shadowMap.autoUpdate = xr; r.setRenderTarget(rt, l, m); }
}

const LIN = 'vec3 lin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }';
const RESOLVE = /* glsl */`
precision highp float; precision highp int; out vec4 o; uniform highp sampler2D uA; uniform vec4 uP; /* mm per texel, gain, cavity */ uniform int uOut;
${LIN}
float H(ivec2 p){ return texelFetch(uA, p & (textureSize(uA,0) - 1), 0).x; }
void main(){ ivec2 p = ivec2(gl_FragCoord.xy); vec4 b = texelFetch(uA, p, 0);
  if (uOut == 0) { uint c = uint(b.z); o = vec4(lin(vec3(c >> 16, (c >> 8) & 255u, c & 255u)/255.), b.w); return; }
  float l = H(p+ivec2(-1,0)), r = H(p+ivec2(1,0)), d = H(p+ivec2(0,-1)), u = H(p+ivec2(0,1)), l1 = H(p+ivec2(-1,1)), r1 = H(p+ivec2(1,1)), l0 = H(p+ivec2(-1,-1)), r0 = H(p+ivec2(1,-1));
  vec2 g = vec2((r0+2.*r+r1)-(l0+2.*l+l1), (l1+2.*u+r1)-(l0+2.*d+r0))/(8.*uP.x)*uP.y; vec3 n = normalize(vec3(-g, 1.));
  /* cavity: how far the texel sits below its surroundings, at three radii */
  float cav = 0.; for (int i = 1; i <= 3; i++) { int s = i*i*2; float m = (H(p+ivec2(s,0))+H(p+ivec2(-s,0))+H(p+ivec2(0,s))+H(p+ivec2(0,-s))+H(p+ivec2(s,s))+H(p+ivec2(-s,-s))+H(p+ivec2(s,-s))+H(p+ivec2(-s,s)))*.125; cav += (m - b.x)/(float(s)*uP.x); }
  o = vec4(n.xy*.5+.5, floor(b.y)/4095., fract(b.y)/.999 * clamp(1. - .55*uP.z*max(0.,cav), .35, 1.));
}`;
/** Foliage cards come straight from their canvases (premultiplied, mipmapped); every mip level is written explicitly. */
const LEAF = /* glsl */`
precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D uCa; uniform sampler2D uCb; uniform int uOut; uniform float uLod; uniform float uCut;
${LIN}
void main(){ vec4 k = textureLod(uCa, vUv, uLod); float a = k.a;
  if (uOut == 0) { for (float l = 1.; l < 8. && k.a < .6; l++) k += textureLod(uCa, vUv, uLod + l)*(1.-k.a); o = vec4(lin(k.rgb/max(k.a,1e-3)), clamp((a-uCut)*1.8 + .45, 0., 1.)*step(.004,a)); return; }
  vec4 t = textureLod(uCb, vUv, uLod); vec2 n = a > .02 ? (t.xy/max(t.a,.02) - .5)*2. : vec2(0.); o = a > .02 ? vec4(clamp(n,-.8,.8)*.5+.5, .60, .42 + .58*t.z/max(t.a,.02)) : vec4(.5,.5,.6,.8); }`;

export interface Baked { albedo: THREE.DataArrayTexture; nrm: THREE.DataArrayTexture; targets: THREE.WebGLRenderTarget[] }

export function bakeLayers(renderer: THREE.WebGLRenderer, defs: LayerDef[], size = 1024): Baked {
  const T = [performance.now()], tick = () => T.push(performance.now()); const n = defs.length, q = new Quad(renderer), rnd = randomTexture();
  const arr = (srgb: boolean) => { const t = new THREE.WebGLArrayRenderTarget(size, size, n, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, anisotropy: 8 }); t.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.texture.mipmapsAutoUpdate = false; return t; };
  const alb = arr(true), nrm = arr(false);
  const scratch = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  const canvasTex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.premultiplyAlpha = true; t.generateMipmaps = true; return t; };
  const art = defs.map(d => d.canvas ? ART[d.canvas]() : null).map(a => a && { a: canvasTex(a.a), b: canvasTex(a.b) });
  // Compile every program before the first draw so the driver can build them in parallel.
  tick();
  const mats = defs.map((d, i) => d.foliage ? null : rawMat(surfFrag(d.body, !!d.canvas), { uRnd: { value: rnd }, uCa: { value: art[i]?.a ?? null }, uCb: { value: art[i]?.b ?? null } }));
  const res = rawMat(RESOLVE, { uA: { value: scratch.texture }, uP: { value: new THREE.Vector4() }, uOut: { value: 0 } }), lf = rawMat(LEAF, { uCa: { value: null }, uCb: { value: null }, uOut: { value: 0 }, uLod: { value: 0 }, uCut: { value: 0.45 } });
  const probe = new THREE.WebGLRenderTarget(size >> 2, size >> 2, { depthBuffer: false }); const pre = new THREE.Scene(); for (const m of [...mats, res, lf]) if (m) pre.add(new THREE.Mesh(tri, m));
  const u = res.uniforms, f = lf.uniforms;
  q.scoped(() => {
    renderer.setRenderTarget(scratch); renderer.compile(pre, cam); tick();
    let last = -1; defs.forEach((d, i) => { if (!d.foliage) last = i; });
    defs.forEach((d, i) => {
      if (d.foliage) return; q.draw(mats[i]!, scratch); alb.texture.mipmapsAutoUpdate = nrm.texture.mipmapsAutoUpdate = i === last; // one mip pass for the whole array
      u.uP.value.set(d.size * 1000 / size, d.gain ?? 1, d.cav ?? 1, 0); u.uOut.value = 0; q.draw(res, alb, i); u.uOut.value = 1; q.draw(res, nrm, i);
    });
    alb.texture.mipmapsAutoUpdate = nrm.texture.mipmapsAutoUpdate = false; tick();
    const w = size >> 2, px = new Uint8Array(w * w * 4);
    defs.forEach((d, i) => {
      if (!d.foliage) return; f.uCa.value = art[i]!.a; f.uCb.value = art[i]!.b;
      // coverage of the full-size card, measured on a quarter-size copy
      f.uOut.value = 0; f.uCut.value = 0.45; f.uLod.value = 2; q.draw(lf, probe); renderer.readRenderTargetPixels(probe, 0, 0, w, w, px); const cuts = coverageCuts(px, w);
      for (let m = 0; size >> m > 0; m++) for (const t of [alb, nrm]) { t.viewport.set(0, 0, size >> m, size >> m); f.uLod.value = m; f.uCut.value = cuts[Math.min(m, cuts.length - 1)]; f.uOut.value = t === alb ? 0 : 1; q.draw(lf, t, i, m); t.viewport.set(0, 0, size, size); }
    });
  });
  tick(); console.log('[bake] ms canvas/compile/layers/foliage ' + T.slice(1).map((t, i) => (t - T[i]).toFixed(0)).join(' '));
  mats.forEach(m => m?.dispose()); res.dispose(); lf.dispose(); scratch.dispose(); probe.dispose(); art.forEach(a => { a?.a.dispose(); a?.b.dispose(); });
  return { albedo: alb.texture as unknown as THREE.DataArrayTexture, nrm: nrm.texture as unknown as THREE.DataArrayTexture, targets: [alb, nrm] };
}

/** Alpha-test level per mip that keeps the share of visible texels constant, so trees do not thin out with distance. */
function coverageCuts(px: Uint8Array, w: number): number[] {
  let a = new Float32Array(w * w); for (let i = 0; i < a.length; i++) a[i] = Math.min(1, Math.max(0, (px[i * 4 + 3] / 255 - 0.45) / 1.8 + 0.45)); // undo the contrast of LEAF (close enough)
  let cov = 0; for (const v of a) if (v > 0.45) cov++; cov = Math.min(0.9, cov / a.length * 1.05);
  const out = [0.45, 0.44, 0.43];
  for (let n = w >> 1; n >= 1; n >>= 1) {
    const b = new Float32Array(n * n); let mean = 0; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = 4 * y * n + 2 * x; mean += b[y * n + x] = (a[o] + a[o + 1] + a[o + 2 * n] + a[o + 2 * n + 1]) / 4; } a = b; mean /= n * n;
    const s = Float32Array.from(b).sort(); out.push(n <= 4 ? mean * 0.9 : Math.max(0.08, s[Math.min(s.length - 1, Math.floor(s.length * (1 - cov)))]));
  }
  return out;
}

/** 512 x 512 tiling RGBA noise with mips: r, b = soft blotches (4 and 8 cells), g = finer blotches (12 cells), a = fine grain. All about 0..1, mean 0.5. */
export function bakeNoise(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }), q = new Quad(renderer);
  const m = rawMat(`precision highp float; in vec2 vUv; out vec4 o; ${NOISE_GLSL} void main(){ vec2 uv = vUv; o = vec4(fbm(uv, v2(4.), 6, 1.), fbm(uv, v2(12.), 5, 21.), fbm(uv, v2(8.), 5, 41.), fbm(uv, v2(90.), 3, 61.))*.62 + .5; }`, { uRnd: { value: randomTexture() } }); q.scoped(() => q.draw(m, rt)); m.dispose(); return rt;
}
