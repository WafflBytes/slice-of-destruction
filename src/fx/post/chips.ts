/** GPU side of the solid fragments: about thirty little meshes in one texture, drawn with a single instanced call. */
import * as THREE from 'three';
import type { ChipKind } from '../../core/materials.ts';
import { Rng, type V2, type V3, add, cross, dot, norm, sub } from '../../core/math.ts';
import { NEAR_CASTER_LAYER } from './csm.ts';

const VERTS = 48;
type Tri = [V3, V3, V3, number, V3?, V3?, V3?]; // a, b, c, colour slot (0 outside, 1 broken core), smooth normals

const rng = new Rng(77);
/** Convex chunk: hull of n random points in an ellipsoid. */
function chunk(n: number, sx: number, sy: number, sz: number, core: number): Tri[] {
  const p: V3[] = []; for (let i = 0; i < n; i++) { const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996 + rng.range(-0.5, 0.5), r = Math.sqrt(1 - y * y), k = rng.range(0.72, 1.12); p.push([Math.cos(a) * r * sx * k, y * sy * k, Math.sin(a) * r * sz * k]); }
  const t: Tri[] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const N = cross(sub(p[j], p[i]), sub(p[k], p[i])), d = dot(N, p[i]); let pos = 0, neg = 0; for (let m = 0; m < n; m++) if (m !== i && m !== j && m !== k) { if (dot(N, p[m]) - d > 0) pos++; else neg++; }
    if (pos && neg) continue; const c = rng.next() < core ? 1 : 0; t.push(pos ? [p[i], p[k], p[j], c] : [p[i], p[j], p[k], c]);
  }
  return t;
}
/** Flat shard: polygon in XZ with thickness along Y. top/bottom use slot `face`, broken edges `edge`. */
function shard(o: V2[], h: number, face: number, edge: number, under = face, bend = 0): Tri[] {
  const y = (q: V2) => bend * (q[0] * q[0] + 0.3 * q[1] * q[1]); const T = o.map(q => [q[0], y(q) + h, q[1]] as V3), B = o.map(q => [q[0] * 0.94, y(q) - h, q[1] * 0.94] as V3), t: Tri[] = [], n = o.length;
  for (let i = 1; i + 1 < n; i++) { t.push([T[0], T[i + 1], T[i], face]); t.push([B[0], B[i], B[i + 1], under]); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; t.push([T[i], T[j], B[j], edge], [T[i], B[j], B[i], edge]); } return t;
}
const poly = (n: number, sx: number, sz: number, jag = 0.3): V2[] => { const a0 = rng.next() * 6.28; return Array.from({ length: n }, (_, i) => { const a = a0 + (i + rng.range(-0.28, 0.28)) / n * 6.283, k = rng.range(1 - jag, 1 + jag * 0.4); return [Math.cos(a) * sx * k, Math.sin(a) * sz * k]; }); };
/** Long wood splinter with torn, pointed ends. */
function splinter(w: number, h: number): Tri[] {
  const a = rng.range(0.45, 0.75), b = rng.range(0.4, 0.8); const L = (x: number, k: number): V3[] => [[x + rng.range(-0.1, 0.1), -h * k, -w * k], [x + rng.range(-0.12, 0.12), h * k, -w * 0.6 * k], [x + rng.range(-0.1, 0.1), h * 0.5 * k, w * k]];
  const A = L(-a, 1), B = L(b, rng.range(0.7, 1)), p: V3 = [-1, rng.range(-h, h), rng.range(-w, w)], q: V3 = [1, rng.range(-h, h), rng.range(-w, w)], t: Tri[] = [];
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, s = i === 0 ? 0 : 1; t.push([A[i], A[j], B[j], s], [A[i], B[j], B[i], s], [p, A[j], A[i], 1], [q, B[i], B[j], 1]); } return t;
}
/** Thin bent strip along X following profile points (x,y): torn sheet metal, cloth, curled shingle. */
function strip(pr: V2[], w: number, jag: number, slotB = 0): Tri[] {
  const t: Tri[] = []; let l: V3[] = []; pr.forEach((q, i) => { const c: V3[] = [[q[0], q[1], -w * rng.range(1 - jag, 1)], [q[0] + rng.range(-jag, jag) * 0.2, q[1] + rng.range(-jag, jag) * 0.1, w * rng.range(1 - jag, 1)]]; if (i) t.push([l[0], l[1], c[1], i % 2 ? 0 : slotB], [l[0], c[1], c[0], i % 2 ? 0 : slotB]); l = c; }); return t;
}
/** Curved shell piece (plates, mugs, plastic housings) with thickness and smooth faces. */
function shell(arc: number, w: number, th: number): Tri[] {
  const n = 3, t: Tri[] = [], P = (i: number, r: number, z: number): V3 => { const a = (i / n - 0.5) * arc, R = 1 / Math.sin(arc / 2); return [Math.sin(a) * (R + r), Math.cos(a) * (R + r) - R * Math.cos(arc / 4), z]; }, N = (i: number, s: number): V3 => { const a = (i / n - 0.5) * arc; return [Math.sin(a) * s, Math.cos(a) * s, 0]; };
  const z = Array.from({ length: n + 1 }, () => [-w * rng.range(0.6, 1.1), w * rng.range(0.6, 1.1)]);
  for (let i = 0; i < n; i++) { const j = i + 1, a = P(i, th, z[i][0]), b = P(i, th, z[i][1]), c = P(j, th, z[j][1]), d = P(j, th, z[j][0]), e = P(i, -th, z[i][0]), f = P(i, -th, z[i][1]), g = P(j, -th, z[j][1]), h = P(j, -th, z[j][0]);
    t.push([a, b, c, 0, N(i, 1), N(i, 1), N(j, 1)], [a, c, d, 0, N(i, 1), N(j, 1), N(j, 1)], [e, g, f, 0, N(i, -1), N(j, -1), N(i, -1)], [e, h, g, 0, N(i, -1), N(j, -1), N(j, -1)]); if (i === 1) t.push([b, f, g, 1], [b, g, c, 1], [a, d, h, 1], [a, h, e, 1]); }
  return t;
}
function leaf(k: number): Tri[] { const m: V3[] = [[-1, 0.02, 0], [-0.35, 0.10, 0], [0.4, 0.08, 0], [1, -0.10, 0]], s = (z: number): V3[] => [[-0.45, 0.22 * k, z * 0.42], [0.25, 0.26 * k, z * 0.50]], t: Tri[] = []; for (const z of [-1, 1]) { const e = s(z); t.push([m[0], m[1], e[0], 0], [m[1], e[1], e[0], 0], [m[1], m[2], e[1], 0], [m[2], m[3], e[1], 0]); } return t; }

interface Kind { shapes: number[]; /** shape is flat: comes to rest on its thin axis; half thickness relative to size */ thin: number; min: number; max: number; bounce: number; drag: number; flutter: number; rough: number; metal: number; a: number[]; b: number[] }
const shapes: Tri[][] = [], S = (...t: Tri[][]) => t.map(q => shapes.push(q) - 1);
const jagged = () => shard(poly(5, 1, 0.72), 0.13, 0, 1, 1), hexes = (a: number[]) => a;
export const KINDS: Record<ChipKind, Kind> = {
  plaster: { shapes: S(chunk(9, 1, 0.62, 0.8, 1), jagged(), shard(poly(5, 1, 0.8, 0.45), 0.10, 0, 1, 1), chunk(8, 0.9, 0.7, 0.9, 1)), thin: 0.14, min: 0.012, max: 0.055, bounce: 0.18, drag: 0.35, flutter: 0, rough: 0.95, metal: 0, a: hexes([0xf1ebdf, 0xe9e2d2, 0xf4f1ea, 0xdfe3e0, 0xe6d9c2]), b: [0xf2f0ea, 0xdedad0, 0xcbb799] },
  splinter: { shapes: S(splinter(0.09, 0.05), splinter(0.13, 0.04), splinter(0.06, 0.05), splinter(0.18, 0.05), shard([[-1, -0.2], [0.7, -0.26], [1, 0.05], [0.3, 0.24], [-0.8, 0.18]], 0.04, 0, 1, 1)), thin: 0.05, min: 0.035, max: 0.17, bounce: 0.3, drag: 0.25, flutter: 0, rough: 0.8, metal: 0, a: [0xc99c62, 0xb98850, 0xe8e2d4, 0xa8743f, 0x8f6b47], b: [0xdcb67c, 0xd2a567, 0xe3c391] },
  brick: { shapes: S(chunk(9, 1, 0.7, 0.8, 0.5), chunk(8, 0.9, 0.8, 0.9, 0.6), chunk(10, 1, 0.55, 0.7, 0.4)), thin: 0.55, min: 0.014, max: 0.062, bounce: 0.22, drag: 0.1, flutter: 0, rough: 0.92, metal: 0, a: [0x8f4d3b, 0x9c5a46, 0x7c4436, 0xa3674f, 0xaaa196], b: [0xa7644f, 0xb0755f, 0x96584a] },
  concrete: { shapes: S(chunk(9, 1, 0.75, 0.85, 0.5), chunk(10, 1, 0.65, 0.9, 0.5)), thin: 0.6, min: 0.012, max: 0.06, bounce: 0.2, drag: 0.1, flutter: 0, rough: 0.95, metal: 0, a: [0xa8a49b, 0x9a968e, 0xb5b0a5], b: [0x8d8980, 0xbab5aa] },
  glass: { shapes: S(shard(poly(3, 1, 0.8), 0.045, 0, 1), shard(poly(4, 1, 0.55, 0.5), 0.045, 0, 1), shard([[-1, -0.12], [0.9, -0.2], [0.5, 0.22]], 0.04, 0, 1), shard(poly(4, 0.8, 0.9, 0.5), 0.05, 0, 1)), thin: 0.05, min: 0.008, max: 0.048, bounce: 0.3, drag: 0.12, flutter: 0, rough: 0.07, metal: 0.62, a: [0xb9d3d6, 0xa9c9c8, 0xc6dadd], b: [0x6fa99f, 0x86bdb2] },
  metal: { shapes: S(strip([[-1, 0.1], [-0.4, -0.05], [0.1, 0.12], [0.5, 0.42], [0.72, 0.85]], 0.34, 0.4), strip([[-0.9, 0.5], [-0.6, 0], [0.5, 0.02], [1, 0.25]], 0.4, 0.5), shard(poly(4, 1, 0.5), 0.05, 0, 1, 0, 0.35)), thin: 0.12, min: 0.018, max: 0.075, bounce: 0.38, drag: 0.15, flutter: 0, rough: 0.36, metal: 0.85, a: [0xaeb2b5, 0x8c9094, 0xd6d6d2, 0x5d6266], b: [0xc9ccce] },
  ceramic: { shapes: S(shell(0.9, 0.7, 0.07), shell(1.3, 0.5, 0.08), shard(poly(4, 1, 0.8), 0.09, 0, 1)), thin: 0.12, min: 0.014, max: 0.05, bounce: 0.28, drag: 0.12, flutter: 0, rough: 0.16, metal: 0, a: [0xf3f1ec, 0xeeeade, 0xcfdde2, 0x7b98a8], b: [0xe6dccb, 0xc9a98a] },
  shingle: { shapes: S(shard(poly(4, 1, 0.75, 0.25), 0.05, 0, 1, 1, 0.12), shard(poly(5, 1, 0.6, 0.35), 0.05, 0, 1, 1, -0.08), strip([[-1, 0], [-0.3, 0.06], [0.4, 0], [1, -0.16]], 0.6, 0.4, 0)), thin: 0.06, min: 0.03, max: 0.095, bounce: 0.12, drag: 0.7, flutter: 0.25, rough: 0.97, metal: 0, a: [0x4b4744, 0x5a524b, 0x3e3f42, 0x6a5b4e], b: [0x2a2826] },
  fabric: { shapes: S(chunk(10, 1, 0.8, 0.9, 1), chunk(9, 0.9, 0.7, 1, 1), strip([[-1, 0], [-0.5, 0.22], [0, 0.02], [0.45, 0.2], [1, -0.05]], 0.7, 0.45), strip([[-0.8, 0.1], [0, -0.06], [0.8, 0.2]], 0.55, 0.6)), thin: 0.4, min: 0.018, max: 0.07, bounce: 0.08, drag: 2.2, flutter: 0.5, rough: 1, metal: 0, a: [0x7d6a5a, 0x5e7385, 0x8a4f44, 0xb7a78e, 0x6b7a5c], b: [0xe9d58d, 0xe2cf98, 0xf0ead8] },
  leaf: { shapes: S(leaf(1), leaf(0.4), leaf(-0.6)), thin: 0.05, min: 0.03, max: 0.062, bounce: 0, drag: 3.2, flutter: 1, rough: 0.75, metal: 0, a: [0x5f7a2c, 0x4c6a26, 0x7d8f35, 0x9a9436, 0x3f5a24], b: [0x6f8a38] },
  plastic: { shapes: S(shell(0.8, 0.6, 0.05), shard(poly(4, 1, 0.6, 0.5), 0.06, 0, 0), strip([[-1, 0.5], [-0.85, 0], [0.2, 0], [1, 0.05]], 0.4, 0.4)), thin: 0.1, min: 0.015, max: 0.065, bounce: 0.42, drag: 0.4, flutter: 0, rough: 0.42, metal: 0, a: [0xe4e2dc, 0x33373b, 0xb23a2e, 0x2f5d86, 0xd9a93a], b: [0xe4e2dc] },
};
export const KIND_LIST = Object.keys(KINDS) as ChipKind[];

function shapeTexture(): THREE.DataTexture {
  const d = new Float32Array(VERTS * 2 * shapes.length * 4);
  shapes.forEach((t, s) => { if (t.length * 3 > VERTS) throw new Error('chip shape has too many triangles');
    t.forEach((q, i) => { const n = norm(cross(sub(q[1], q[0]), sub(q[2], q[0]))); for (let k = 0; k < 3; k++) { const o = ((i * 3 + k) * 2 + s * VERTS * 2) * 4, p = q[k] as V3, m = (q[4 + k] as V3 | undefined) ?? n; d.set([p[0], p[1], p[2], q[3], m[0], m[1], m[2], 0], o); } }); });
  const t = new THREE.DataTexture(d, VERTS * 2, shapes.length, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}
const PARS = /* glsl */`
attribute vec4 iP; attribute vec4 iQ; attribute vec4 iA; attribute vec4 iB; uniform highp sampler2D uShape; varying vec3 vCol; varying vec2 vRM; varying vec3 vObj;
vec3 cqr(vec4 q, vec3 v) { vec3 t = 2.0 * cross(q.xyz, v); return v + q.w * t + cross(q.xyz, t); }
`;
const FETCH = 'ivec2 ctc = ivec2(gl_VertexID * 2, int(iA.w + 0.5)); vec4 csp = texelFetch(uShape, ctc, 0);';
const POS = 'vec3 transformed = cqr(iQ, csp.xyz * iP.w) + iP.xyz;';

export function chipMeshes(cap: number) {
  const tex = shapeTexture(), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VERTS * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(VERTS * 3), 3));
  const dyn = new Float32Array(cap * 8), sta = new Float32Array(cap * 8), db = new THREE.InstancedInterleavedBuffer(dyn, 8), sb = new THREE.InstancedInterleavedBuffer(sta, 8); db.setUsage(THREE.DynamicDrawUsage); sb.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iP', new THREE.InterleavedBufferAttribute(db, 4, 0)); g.setAttribute('iQ', new THREE.InterleavedBufferAttribute(db, 4, 4)); g.setAttribute('iA', new THREE.InterleavedBufferAttribute(sb, 4, 0)); g.setAttribute('iB', new THREE.InterleavedBufferAttribute(sb, 4, 4)); g.instanceCount = 0;
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }); m.onBeforeCompile = s => {
    s.uniforms.uShape = { value: tex }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <beginnormal_vertex>', FETCH + ' vec3 objectNormal = cqr(iQ, texelFetch(uShape, ctc + ivec2(1, 0), 0).xyz); vCol = mix(iA.rgb, iB.rgb, csp.w); vRM = vec2(fract(iB.w), floor(iB.w) * 0.01); vObj = csp.xyz * 3.0 + iA.rgb * 40.0;').replace('#include <begin_vertex>', POS);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol; varying vec2 vRM; varying vec3 vObj;\nfloat cn3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(0.0, 57.0, 113.0, 170.0) + dot(i, vec3(1.0, 57.0, 113.0))) * 43758.5); vec4 k = fract(sin(vec4(1.0, 58.0, 114.0, 171.0) + dot(i, vec3(1.0, 57.0, 113.0))) * 43758.5); vec4 m = mix(h, k, f.x); return mix(mix(m.x, m.y, f.y), mix(m.z, m.w, f.y), f.z); }')
      .replace('#include <map_fragment>', 'diffuseColor.rgb = vCol * (0.74 + 0.30 * cn3(vObj) + 0.22 * cn3(vObj * 4.3));').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;'); };
  m.customProgramCacheKey = () => 'chips';
  const dm = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }); dm.onBeforeCompile = s => { s.uniforms.uShape = { value: tex }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PARS).replace('#include <begin_vertex>', FETCH + POS); }; dm.customProgramCacheKey = () => 'chipsDepth';
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
  // A twin on its own layer casts shadows into the nearest cascade only.
  const caster = new THREE.Mesh(g, m); caster.castShadow = true; caster.customDepthMaterial = dm; caster.frustumCulled = false; caster.layers.set(NEAR_CASTER_LAYER); caster.visible = false;
  return { mesh, caster, dyn, sta, db, sb, geo: g, material: m };
}
