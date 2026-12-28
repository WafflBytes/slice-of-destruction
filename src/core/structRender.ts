/**
 * Draws every destructible piece in the world. A piece's vertices are stored relative to its centre;
 * the vertex shader fetches that piece's world transform from one shared float texture.
 * An intact house and a pile of rubble therefore cost the same few draw calls.
 */
import * as THREE from 'three';
import type { Blueprint, Bucket } from './blueprint.ts';
import { Tex } from './materials.ts';

export interface TexSet { /** rgb albedo (sRGB), a = coverage for foliage */ albedo: THREE.Texture; /** rg tangent normal, b roughness, a cavity/ao (linear) */ nrm: THREE.Texture }

const W = 2048, PER_ROW = 1024;
const METAL: number[] = new Array(Tex.Count).fill(0); METAL[Tex.Steel] = 1; METAL[Tex.Rust] = 0.4; METAL[Tex.Metal] = 0.35;

export const structUniforms = {
  uXf: { value: null as THREE.DataTexture | null },
  uPal: { value: null as THREE.DataTexture | null },
  uAlb: { value: null as THREE.Texture | null },
  uNrm: { value: null as THREE.Texture | null },
  /** Car centre in view space, w = strength 0..1; everything between the camera and the car is dithered away. */
  uCut: { value: new THREE.Vector4(0, 0, -10, 0) },
  uTime: { value: 0 },
  uWind: { value: 1 },
  /** brightness of Tex.Glow faces */
  uGlow: { value: 3 },
};

const VERT_PARS = /* glsl */`
uniform highp sampler2D uXf; uniform highp sampler2D uPal; uniform float uTime; uniform float uWind;
attribute vec4 aInfo; attribute float aPiece; attribute vec4 aInst;
varying vec2 vSuv; flat varying float vLayer; varying vec3 vTint; varying float vAo; varying float vInside; varying float vDusty; varying float vGlow;
vec3 qrot(vec4 q, vec3 v){ vec3 t = 2.0*cross(q.xyz, v); return v + q.w*t + cross(q.xyz, t); }
vec4 xf0; vec4 xf1;
void fetchXf(){ int pid = int(aPiece + aInst.x + 0.5); ivec2 tc = ivec2((pid & ${PER_ROW - 1})*2, pid >> 10); xf0 = texelFetch(uXf, tc, 0); xf1 = texelFetch(uXf, tc + ivec2(1,0), 0); }
`;
const VERT_POS = /* glsl */`
vec3 transformed = qrot(xf1, position) * step(0.5, xf0.w) + xf0.xyz;
#ifdef FOLIAGE
{ float ph = dot(xf0.xyz, vec3(0.7,0.3,0.9)); float sw = uWind * 0.035 * length(position); transformed += vec3(sin(uTime*1.7+ph+position.y*2.0), 0.4*sin(uTime*2.3+ph*1.7+position.x*3.0), cos(uTime*1.3+ph+position.z*2.0)) * sw; }
#endif
`;
const VERT_VARY = /* glsl */`
vSuv = uv; vLayer = aInfo.x; vAo = aInfo.z / 255.0; vInside = mod(aInfo.w, 2.0) > 0.5 ? 1.0 - aInst.z : 0.0; vGlow = aInfo.w > 1.5 ? 1.0 : 0.0; vDusty = clamp(xf0.w - 1.0, 0.0, 1.0);
vTint = aInfo.y < 0.5 ? vec3(1.0) : texelFetch(uPal, ivec2(int(aInfo.y + 0.5), int(aInst.y + 0.5)), 0).rgb;
`;
const FRAG_PARS = /* glsl */`
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; uniform vec4 uCut; uniform float uGlow;
uniform float uMetal[${Tex.Count}];
varying vec2 vSuv; flat varying float vLayer; varying vec3 vTint; varying float vAo; varying float vInside; varying float vDusty; varying float vGlow;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec4 sAlb; vec4 sNrm;
/** 0 on pixels in the fading rim of the cutaway: written to alpha, which tells the combine pass to blur the dots there into a smooth fade. */ float cutRim = 1.0;
void cutaway(vec3 P){ if (uCut.w <= 0.0) return; float d2 = dot(uCut.xyz, uCut.xyz); float t = dot(P, uCut.xyz) / d2; float edge = 1.0 - 1.1 / sqrt(d2);
  if (t > edge) return; float r = length(P - uCut.xyz * t); float R = mix(1.1, 2.5, clamp(t, 0.0, 1.0));
  float k = (1.0 - smoothstep(R * 0.74, R, r)) * (1.0 - smoothstep(edge - 0.08, edge, t)) * smoothstep(-0.55, -0.35, dot(P - uCut.xyz, viewMatrix[1].xyz)) * uCut.w; // the last factor keeps floors: they never hide the car
  if (ign(gl_FragCoord.xy) < k) discard; if (k > 0.0) cutRim = 0.0; }
`;

function patch(mat: THREE.Material, foliage: boolean, depth: boolean) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, structUniforms); s.uniforms.uMetal = { value: METAL };
    s.vertexShader = (foliage ? '#define FOLIAGE\n' : '') + s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS);
    if (depth) {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', 'fetchXf();\n' + VERT_POS + VERT_VARY);
      if (foliage) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform highp sampler2DArray uAlb; varying vec2 vSuv; flat varying float vLayer;').replace('#include <map_fragment>', 'if (texture(uAlb, vec3(vSuv, vLayer + 0.25)).a < 0.45) discard;');
      return;
    }
    s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', 'fetchXf();\nvec3 objectNormal = qrot(xf1, normal);').replace('#include <begin_vertex>', VERT_POS + VERT_VARY);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', /* glsl */`
        cutaway(-vViewPosition);
        sAlb = texture(uAlb, vec3(vSuv, vLayer + 0.25)); sNrm = texture(uNrm, vec3(vSuv, vLayer + 0.25));
        ${foliage ? 'if (sAlb.a < 0.45) discard;' : ''}
        diffuseColor.rgb *= sAlb.rgb * vTint;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.50, 0.46, 0.41), vDusty * 0.45);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * mix(sNrm.b, 0.95, vDusty * 0.6), 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = uMetal[int(vLayer + 0.5)];')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        { vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 st0 = dFdx(vSuv), st1 = dFdy(vSuv);
          vec3 N = normal; vec3 q1p = cross(q1, N), q0p = cross(N, q0); vec3 T = q1p*st0.x + q0p*st1.x; vec3 B = q1p*st0.y + q0p*st1.y;
          float det = max(dot(T,T), dot(B,B)); float sc = det == 0.0 ? 0.0 : inversesqrt(det); vec2 nm = sNrm.rg * 2.0 - 1.0;
          normal = normalize(T*(nm.x*sc) + B*(nm.y*sc) + N * sqrt(max(0.05, 1.0 - dot(nm,nm)))); }`)
      .replace('#include <emissivemap_fragment>', `if (vGlow > 0.5) { totalEmissiveRadiance += diffuseColor.rgb * uGlow; }`)
      .replace('#include <aomap_fragment>', /* glsl */`
        { float cav = sNrm.a; float amb = vAo * cav * mix(1.0, 0.34, vInside);
          reflectedLight.indirectDiffuse *= amb; reflectedLight.indirectSpecular *= amb * mix(1.0, 0.5, vInside); reflectedLight.directDiffuse *= mix(1.0, vAo, 0.4); }`)
      .replace('#include <opaque_fragment>', mat.transparent ? '#include <opaque_fragment>' : '#include <opaque_fragment>\ngl_FragColor.a = cutRim;');
    if (foliage) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += diffuseColor.rgb * 0.10; reflectedLight.indirectDiffuse *= 1.25;');
  };
  mat.customProgramCacheKey = () => `struct_${foliage}_${depth}_${mat.type}_${mat.transparent}`;
}

const GLASS = 1;
const buckets = (bp: Blueprint): (Bucket | null)[] => [bp.opaque, bp.glass, bp.foliage];

export interface RenderHandle { bp: Blueprint; inst: Float32Array; attr: THREE.InstancedBufferAttribute; slot: number; meshes: THREE.Mesh[]; geos: THREE.InstancedBufferGeometry[]; damaged: boolean; far: boolean; center: THREE.Vector3; batched: boolean }

export class StructRenderer {
  readonly group = new THREE.Group();
  readonly data: Float32Array; private tex: THREE.DataTexture; private pal: Uint8Array; private palTex: THREE.DataTexture;
  private used = 0; private palRows = 0; private palKeys = new Map<string, number>(); private rowMin: Int32Array; private rowMax: Int32Array; private dirtyRows: number[] = []; private full = true;
  private mats: THREE.Material[]; private depth: THREE.Material[];
  private attrs = new Map<Blueprint, THREE.BufferGeometry[]>(); private batches = new Map<Blueprint, RenderHandle>();
  readonly handles: RenderHandle[] = [];

  constructor(capacity: number, tex: TexSet, private batchMax = 1400) {
    const rows = Math.ceil(capacity / PER_ROW); this.data = new Float32Array(W * rows * 4);
    this.tex = new THREE.DataTexture(this.data, W, rows, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
    this.rowMin = new Int32Array(rows).fill(1e9); this.rowMax = new Int32Array(rows).fill(-1);
    this.pal = new Uint8Array(16 * 256 * 4).fill(255); this.palTex = new THREE.DataTexture(this.pal, 16, 256, THREE.RGBAFormat); this.palTex.colorSpace = THREE.SRGBColorSpace;
    structUniforms.uXf.value = this.tex; structUniforms.uPal.value = this.palTex; structUniforms.uAlb.value = tex.albedo; structUniforms.uNrm.value = tex.nrm;
    const op = new THREE.MeshStandardMaterial({ roughness: 1 }); patch(op, false, false);
    const gl = new THREE.MeshStandardMaterial({ roughness: 0.25, transparent: true, opacity: 0.22, color: 0xbfd6dc, depthWrite: false, side: THREE.DoubleSide }); patch(gl, false, false); gl.envMapIntensity = 1.6;
    const fo = new THREE.MeshStandardMaterial({ roughness: 1, side: THREE.DoubleSide }); patch(fo, true, false);
    this.mats = [op, gl, fo];
    const d0 = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); patch(d0, false, true); const d1 = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); patch(d1, true, true); this.depth = [d0, d0, d1];
  }
  setTextures(t: TexSet) { structUniforms.uAlb.value = t.albedo; structUniforms.uNrm.value = t.nrm; }

  alloc(n: number): number { const b = this.used; this.used += n; if (this.used > this.data.length / 8) throw new Error('StructRenderer: piece capacity exceeded'); return b; }
  /** Up to 16 sRGB hex colours; slot 0 must stay white. */
  palette(c: number[]): number { const k = c.join(); const had = this.palKeys.get(k); if (had !== undefined) return had; const r = this.palRows++; if (r > 255) throw new Error('palette rows exhausted'); this.palKeys.set(k, r); c.forEach((h, i) => { const o = (r * 16 + i) * 4; this.pal[o] = h >> 16; this.pal[o + 1] = (h >> 8) & 255; this.pal[o + 2] = h & 255; }); this.palTex.needsUpdate = true; return r; }
  get pieces() { return this.used; }
  /** Lit materials, for shadow-cascade registration. */
  get materials() { return this.mats; }

  /** w: 0 hidden, 1 visible, up to 2 = covered in dust. */
  set(i: number, x: number, y: number, z: number, w: number, qx: number, qy: number, qz: number, qw: number) {
    const o = i * 8, d = this.data; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = w; d[o + 4] = qx; d[o + 5] = qy; d[o + 6] = qz; d[o + 7] = qw;
    if (this.full) return; const r = i >> 10, c = i & 1023; if (this.rowMax[r] < 0) this.dirtyRows.push(r); if (c < this.rowMin[r]) this.rowMin[r] = c; if (c > this.rowMax[r]) this.rowMax[r] = c;
  }
  flush() {
    if (this.full) { this.full = false; this.tex.needsUpdate = true; this.dirtyRows.length = 0; return; }
    if (!this.dirtyRows.length) return;
    for (const r of this.dirtyRows) { this.tex.addUpdateRange((r * PER_ROW + this.rowMin[r]) * 8, (this.rowMax[r] - this.rowMin[r] + 1) * 8); this.rowMin[r] = 1e9; this.rowMax[r] = -1; }
    this.dirtyRows.length = 0; this.tex.needsUpdate = true;
  }

  private base(bp: Blueprint): THREE.BufferGeometry[] {
    let g = this.attrs.get(bp); if (g) return g;
    g = buckets(bp).map(m => {
      const b = new THREE.BufferGeometry(); if (!m) return b; const nv = m.pos.length / 3;
      b.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
      b.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 4, true));
      b.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
      b.setAttribute('aInfo', new THREE.BufferAttribute(m.info, 4)); b.setAttribute('aPiece', new THREE.BufferAttribute(m.piece, 1));
      b.setIndex(new THREE.BufferAttribute(nv > 65535 ? m.index : Uint16Array.from(m.index), 1)); return b;
    });
    this.attrs.set(bp, g); return g;
  }

  /** batched: all copies of this blueprint share one draw call (use for small props). */
  add(bp: Blueprint, base: number, palRow: number, center: THREE.Vector3, batched: boolean): RenderHandle {
    const prev = batched ? this.batches.get(bp) : undefined;
    if (prev) { const slot = prev.geos[0].instanceCount; if (slot >= this.batchMax) throw new Error('batch full'); prev.inst.set([base, palRow, 0, 0], slot * 4); for (const g of prev.geos) g.instanceCount = slot + 1; prev.attr.needsUpdate = true; return { ...prev, slot }; }
    const inst = new Float32Array((batched ? this.batchMax : 1) * 4); inst.set([base, palRow, 0, 0]); const attr = new THREE.InstancedBufferAttribute(inst, 4); if (!batched) attr.setUsage(THREE.DynamicDrawUsage);
    const h: RenderHandle = { bp, inst, attr, slot: 0, meshes: [], geos: [], damaged: batched, far: false, center, batched };
    this.base(bp).forEach((b, i) => {
      if (!b.index) return; const g = new THREE.InstancedBufferGeometry(); g.index = b.index; for (const k in b.attributes) g.setAttribute(k, b.attributes[k]);
      g.setAttribute('aInst', attr); g.instanceCount = 1; g.boundingSphere = new THREE.Sphere(center.clone(), bp.radius + 0.5);
      const m = new THREE.Mesh(g, this.mats[i]); m.customDepthMaterial = this.depth[i]; m.castShadow = i !== GLASS; m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = !batched;
      if (i === GLASS) m.renderOrder = 5; h.meshes.push(m); h.geos.push(g); this.group.add(m);
    });
    if (batched) this.batches.set(bp, h);
    this.handles.push(h); return h;
  }
  /** openness 0..1: how much of the house is gone; opens interiors to sky light. */
  openness(h: RenderHandle, v: number) { h.inst[h.slot * 4 + 2] = v; h.attr.needsUpdate = true; h.damaged = true; }
  /** Grow the culling sphere so scattered pieces stay visible. */
  reach(h: RenderHandle, x: number, y: number, z: number) { const d = Math.hypot(x - h.center.x, y - h.center.y, z - h.center.z) + 3; for (const g of h.geos) if (g.boundingSphere!.radius < d) g.boundingSphere!.radius = d; }
  /** Skip interiors of undamaged houses beyond `dist` metres. */
  lod(cam: THREE.Vector3, dist = 55) {
    for (const h of this.handles) { if (h.batched) continue; const far = !h.damaged && h.center.distanceTo(cam) > dist + h.bp.radius; if (far === h.far) continue; h.far = far; let k = 0; buckets(h.bp).forEach(m => { if (m) h.geos[k++].setDrawRange(0, far ? m.exteriorCount : Infinity); }); }
  }
}
