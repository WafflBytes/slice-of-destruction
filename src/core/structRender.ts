/**
 * Draws every destructible piece in the world. A piece's vertices are stored relative to its centre;
 * the vertex shader fetches that piece's world transform from one shared float texture.
 * An intact house and a pile of rubble therefore cost the same few draw calls.
 */
import * as THREE from 'three';
import type { Blueprint, Bucket } from './blueprint.ts';
import { covered, distant } from './lod.ts';
import { Tex } from './materials.ts';
import { CASTER_LAYER, type Cascades, FAR_CASTER_LAYER } from '../fx/post/csm.ts';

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
  /** Width of the hole cut for the view, 1 = a car. */ uCutR: { value: 1 },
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
uniform highp sampler2DArray uAlb; uniform highp sampler2DArray uNrm; uniform vec4 uCut; uniform float uCutR; uniform float uGlow;
uniform float uMetal[${Tex.Count}];
varying vec2 vSuv; flat varying float vLayer; varying vec3 vTint; varying float vAo; varying float vInside; varying float vDusty; varying float vGlow;
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec4 sAlb; vec4 sNrm;
/** 0 on pixels in the fading rim of the cutaway: written to alpha, which tells the combine pass to blur the dots there into a smooth fade. */ float cutRim = 1.0;
void cutaway(vec3 P){ if (uCut.w <= 0.0) return; float d2 = dot(uCut.xyz, uCut.xyz); float t = dot(P, uCut.xyz) / d2; float edge = 1.0 - 1.1 / sqrt(d2);
  if (t > edge) return; float r = length(P - uCut.xyz * t); float R = mix(1.1, 2.5, clamp(t, 0.0, 1.0)) * uCutR;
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

/** What is left out at each picture quality. */
const DETAIL = [
  { /** interiors of intact houses, m */ inside: 26, /** smallest prop drawn: radius / distance */ size: 0.011, /** smallest prop that casts into each cascade, radius in m */ cast: [0, 0.6, 2.2], /** intact houses cast their shell only, from this cascade on */ shell: 0, /** intact houses are drawn with ever fewer triangles from here on, m */ far: [45, 95], /** the same for small props */ prop: 36 },
  { inside: 42, size: 0.005, cast: [0, 0.35, 1.2], shell: 1, far: [70, 140], prop: 45 },
  { inside: 55, size: 0, cast: [0, 0, 0], shell: 1, far: [Infinity, Infinity], prop: Infinity },
];
/** Index order of a bucket: first `shell` = seen from outside, then up to `open` = seen from inside, then faces pressed against other pieces, up to `all`; behind them simplified lists for the distance. */
interface Cut { shell: number; open: number; all: number; far: [start: number, count: number][] }
/** Edge of the cells in which vertices are merged for the distance, m. */
const CELLS = [0.1, 0.25], PROP_CELLS = [0.06];
/** 0 everything, 1 without covered faces, 2 outside only, 3 and 4 simplified outside. */
const range = (g: THREE.BufferGeometry, c: Cut, level: number) => { if (level > 2) g.setDrawRange(...c.far[Math.min(level - 3, c.far.length - 1)]); else g.setDrawRange(0, level === 2 ? c.shell : level ? c.open : c.all); };
/** One instance list with its own meshes. */
interface List { buf: Float32Array; attr: THREE.InstancedBufferAttribute; geos: THREE.InstancedBufferGeometry[]; meshes: THREE.Mesh[] }
/** All copies of one small prop. Every frame the visible ones go into `main`, the ones that throw a shadow into `cast`, sorted by cascade. */
interface Batch { inst: Float32Array; /** x, z, radius */ at: Float32Array; n: number; main: List; /** simplified, for the distance */ far: List; cast: List; /** instances to draw in each cascade */ upTo: number[] }

export interface RenderHandle { bp: Blueprint; inst: Float32Array; attr: THREE.InstancedBufferAttribute; slot: number; meshes: THREE.Mesh[]; geos: THREE.InstancedBufferGeometry[]; damaged: boolean; /** 0 everything, 1 without covered faces, 2 shell only */ level: number; center: THREE.Vector3; batched: boolean; batch: Batch | null }

export class StructRenderer {
  readonly group = new THREE.Group();
  readonly data: Float32Array; private tex: THREE.DataTexture; private pal: Uint8Array; private palTex: THREE.DataTexture;
  private used = 0; private palRows = 0; private palKeys = new Map<string, number>(); private rowMin: Int32Array; private rowMax: Int32Array; private dirtyRows: number[] = []; private full = true;
  private mats: THREE.Material[]; private depth: THREE.Material[];
  private attrs = new Map<Blueprint, THREE.BufferGeometry[]>(); private cuts = new Map<Blueprint, Cut[]>(); private batches = new Map<Blueprint, Batch>(); private frustum = new THREE.Frustum(); private pv = new THREE.Matrix4(); private ball = new THREE.Sphere(); private ids: number[][] = [[], [], []]; private detail = DETAIL[2];
  readonly handles: RenderHandle[] = [];

  constructor(capacity: number, tex: TexSet, private batchMax = 1400) {
    const rows = Math.ceil(capacity / PER_ROW); this.data = new Float32Array(W * rows * 4);
    this.tex = new THREE.DataTexture(this.data, W, rows, THREE.RGBAFormat, THREE.FloatType); this.tex.needsUpdate = true;
    this.rowMin = new Int32Array(rows).fill(1e9); this.rowMax = new Int32Array(rows).fill(-1);
    this.pal = new Uint8Array(16 * 256 * 4).fill(255); this.palTex = new THREE.DataTexture(this.pal, 16, 256, THREE.RGBAFormat); this.palTex.colorSpace = THREE.SRGBColorSpace;
    structUniforms.uXf.value = this.tex; structUniforms.uPal.value = this.palTex; structUniforms.uAlb.value = tex.albedo; structUniforms.uNrm.value = tex.nrm;
    const op = new THREE.MeshStandardMaterial({ roughness: 1 }); patch(op, false, false);
    const gl = new THREE.MeshStandardMaterial({ roughness: 0.25, transparent: true, opacity: 0.22, color: 0xbfd6dc, depthWrite: false, side: THREE.DoubleSide, /* two passes would set the material up twice for every window */ forceSinglePass: true }); patch(gl, false, false); gl.envMapIntensity = 1.6;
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

  private base(bp: Blueprint, batched: boolean): THREE.BufferGeometry[] {
    let g = this.attrs.get(bp); if (g) return g;
    const cuts: Cut[] = []; this.cuts.set(bp, cuts); const hid = bp.opaque && bp.pieces.length > 100 ? covered(bp) : null;
    g = buckets(bp).map(m => {
      const b = new THREE.BufferGeometry(); if (!m) { cuts.push({ shell: 0, open: 0, all: 0, far: [] }); return b; } const nv = m.pos.length / 3; let index = m.index;
      if (m === bp.opaque && hid) { const s: number[][] = [[], [], []]; for (let t = 0; t < hid.length; t++) s[hid[t] ? 2 : t * 3 < m.exteriorCount ? 0 : 1].push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]); index = Uint32Array.from(s.flat()); cuts.push({ shell: s[0].length, open: s[0].length + s[1].length, all: index.length, far: [] }); }
      else cuts.push({ shell: m.exteriorCount, open: index.length, all: index.length, far: [] });
      const c = cuts[cuts.length - 1]; if (m === bp.opaque) { let at = c.all; const L = distant(bp, index.slice(0, batched ? c.all : c.shell), batched ? PROP_CELLS : CELLS, batched), all = new Uint32Array(at + L.reduce((n, l) => n + l.length, 0)); all.set(index); for (const l of L) { all.set(l, at); c.far.push([at, l.length]); at += l.length; } index = all; } else c.far.push([0, batched ? c.all : c.shell]);
      b.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
      b.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 4, true));
      b.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
      b.setAttribute('aInfo', new THREE.BufferAttribute(m.info, 4)); b.setAttribute('aPiece', new THREE.BufferAttribute(m.piece, 1));
      b.setIndex(new THREE.BufferAttribute(nv > 65535 ? index : Uint16Array.from(index), 1)); return b;
    });
    this.attrs.set(bp, g); return g;
  }

  /** Index ranges of the buckets that have a mesh. */
  private cutsOf(bp: Blueprint): Cut[] { const all = this.cuts.get(bp)!; return all.filter((_, i) => buckets(bp)[i]); }
  /** The meshes of one blueprint around one instance attribute. */
  private list(bp: Blueprint, buf: Float32Array, center: THREE.Vector3, use: 'both' | 'main' | 'far' | 'cast'): List {
    const attr = new THREE.InstancedBufferAttribute(buf, 4); attr.setUsage(THREE.DynamicDrawUsage); const l: List = { buf, attr, geos: [], meshes: [] };
    const cuts = (this.base(bp, use !== 'both'), this.cuts.get(bp)!);
    this.base(bp, use !== 'both').forEach((b, i) => {
      if (!b.index || (use === 'cast' && i === GLASS)) return; const g = new THREE.InstancedBufferGeometry(); g.index = b.index; for (const k in b.attributes) g.setAttribute(k, b.attributes[k]);
      g.setAttribute('aInst', attr); g.instanceCount = 1; range(g, cuts[i], use === 'far' ? 3 : 0); g.boundingSphere = new THREE.Sphere(center.clone(), bp.radius + 0.5);
      const m = new THREE.Mesh(g, this.mats[i]); m.customDepthMaterial = this.depth[i]; m.castShadow = i !== GLASS && (use === 'both' || use === 'cast'); m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = use === 'both';
      if (use === 'cast') m.layers.set(CASTER_LAYER); else if (use === 'both') m.layers.enable(FAR_CASTER_LAYER);
      if (i === GLASS) m.renderOrder = 5; l.meshes.push(m); l.geos.push(g); this.group.add(m);
    });
    return l;
  }

  /** batched: all copies of this blueprint share one draw call (use for small props). */
  add(bp: Blueprint, base: number, palRow: number, center: THREE.Vector3, batched: boolean): RenderHandle {
    if (!batched) {
      const inst = Float32Array.of(base, palRow, 0, 0), l = this.list(bp, inst, center, 'both'); const h: RenderHandle = { bp, inst, attr: l.attr, slot: 0, meshes: l.meshes, geos: l.geos, damaged: false, level: 0, center, batched, batch: null };
      // Nobody sees the shadow of a sofa inside a closed house further down the street.
      const cut = this.cutsOf(bp); l.meshes.forEach((m, i) => { if (!m.castShadow) return; const g = l.geos[i], c = cut[i];
        m.onBeforeShadow = (_r, _o, _c, sc) => { const k = sc.userData.cascade ?? 0; if (!h.damaged && k >= this.detail.shell) range(g, c, k === 2 && this.detail.far[0] < 100 ? 3 : 2); }; m.onAfterShadow = () => range(g, c, h.level); });
      this.handles.push(h); return h;
    }
    let b = this.batches.get(bp);
    if (!b) {
      const N = this.batchMax * 4; const n: Batch = b = { inst: new Float32Array(N), at: new Float32Array(this.batchMax * 3), n: 0, main: this.list(bp, new Float32Array(N), center, 'main'), far: this.list(bp, new Float32Array(N), center, 'far'), cast: this.list(bp, new Float32Array(N), center, 'cast'), upTo: [0, 0, 0] };
      n.cast.meshes.forEach((m, i) => { const g = n.cast.geos[i]; m.onBeforeShadow = (_r, _o, _c, sc) => { g.instanceCount = n.upTo[sc.userData.cascade ?? 2]; }; }); this.batches.set(bp, b);
    }
    const slot = b.n++; if (slot >= this.batchMax) throw new Error('batch full'); b.inst.set([base, palRow, 0, 0], slot * 4); b.at.set([center.x, center.z, bp.radius + 0.5], slot * 3);
    // Until cull() runs for the first time everything is drawn.
    for (const l of [b.main, b.far, b.cast]) { l.buf.set(b.inst.subarray(slot * 4, slot * 4 + 4), slot * 4); l.attr.needsUpdate = true; for (const g of l.geos) g.instanceCount = b.n; } for (const m of b.far.meshes) m.visible = false; b.upTo.fill(b.n);
    const h: RenderHandle = { bp, inst: b.inst, attr: b.main.attr, slot, meshes: b.main.meshes, geos: b.main.geos, damaged: true, level: 0, center, batched, batch: b }; this.handles.push(h); return h;
  }
  /** Copies the chosen instances into a list; nothing is uploaded when they are the same as last time. */
  private fill(b: Batch, l: List, ids: number[], from: number): void {
    const d = l.buf, s = b.inst; let same = true; for (let k = 0; k < ids.length; k++) { const o = (from + k) * 4, i = ids[k] * 4; if (d[o] !== s[i]) { same = false; d[o] = s[i]; d[o + 1] = s[i + 1]; d[o + 2] = s[i + 2]; d[o + 3] = s[i + 3]; } }
    if (!same) { l.attr.addUpdateRange(from * 4, ids.length * 4); l.attr.needsUpdate = true; }
  }
  /** Picks the small props to draw, for the camera and for each shadow cascade. Call when both are final for this frame. */
  cull(cam: THREE.PerspectiveCamera, csm: Cascades): void {
    const D = DETAIL[csm.quality], fresh = D !== this.detail, F = this.frustum.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)), S = this.ball, e = cam.matrixWorld.elements, V = csm.view || Infinity, see: number[] = [], away: number[] = []; this.detail = D;
    for (const [bp, b] of this.batches) {
      if (fresh) { const cut = this.cutsOf(bp); b.cast.geos.forEach((g, i) => range(g, cut[i < GLASS ? i : cut.length - 1], D.prop < 100 ? 3 : 0)); }
      const at = b.at, C = this.ids; see.length = away.length = C[0].length = C[1].length = C[2].length = 0;
      for (let i = 0; i < b.n; i++) {
        const x = at[i * 3], z = at[i * 3 + 1], r = at[i * 3 + 2]; S.center.set(x, 0, z); S.radius = r; const d = Math.hypot(x - e[12], z - e[14]); if (r > D.size * d && d - r < V && F.intersectsSphere(S)) (d - r > D.prop ? away : see).push(i);
        for (let k = 0; k < 3; k++) if (r >= D.cast[k] && csm.covers(k, x, 0, z, r)) { C[k].push(i); break; }
      }
      for (const [l, ids] of [[b.main, see], [b.far, away]] as const) { this.fill(b, l, ids, 0); for (const g of l.geos) g.instanceCount = ids.length; for (const m of l.meshes) m.visible = ids.length > 0; }
      let n = 0; for (let k = 0; k < 3; k++) { this.fill(b, b.cast, C[k], n); b.upTo[k] = n += C[k].length; } for (const m of b.cast.meshes) m.visible = n > 0;
    }
  }
  /** openness 0..1: how much of the house is gone; opens interiors to sky light. */
  openness(h: RenderHandle, v: number) { h.inst[h.slot * 4 + 2] = v; h.attr.needsUpdate = true; h.damaged = true; }
  /** Grow the culling sphere so scattered pieces stay visible. */
  reach(h: RenderHandle, x: number, y: number, z: number) { const d = Math.hypot(x - h.center.x, y - h.center.y, z - h.center.z) + 3; if (h.batch) { const o = h.slot * 3 + 2; if (h.batch.at[o] < d) h.batch.at[o] = d; return; } for (const g of h.geos) if (g.boundingSphere!.radius < d) g.boundingSphere!.radius = d; }
  /** Undamaged houses: covered faces are skipped unless the camera is so close that the cutaway may open a wall, interiors are skipped beyond `dist` metres. */
  lod(cam: THREE.Vector3, dist = this.detail.inside) {
    for (const h of this.handles) {
      if (h.batched) continue; const d = h.center.distanceTo(cam) - h.bp.radius, F = this.detail.far, level = h.damaged || d < 3 ? 0 : d > F[1] ? 4 : d > F[0] ? 3 : d > dist ? 2 : 1; if (level === h.level) continue; h.level = level;
      this.cutsOf(h.bp).forEach((c, k) => range(h.geos[k], c, level));
    }
  }
}
