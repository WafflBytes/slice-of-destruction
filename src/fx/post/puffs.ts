/** GPU side of the soft particles: a ray-marched puff atlas and the lit, shadowed, depth-faded billboards. */
import * as THREE from 'three';
import { ATMOS, SUN_POWER } from './glsl.ts';
import type { Pipeline } from './pipeline.ts';
import { Quad, pass } from './quad.ts';

/** 4x2 different puffs. r: optical depth, gb: view-space normal, a: fine noise that eats the puff away as it ages. */
const ATLAS = /* glsl */`
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p.yzx * 2.07 + 3.1; a *= 0.5; } return s / 0.97; }
float billow(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * abs(vn(p) * 2.0 - 1.0); p = p.yzx * 2.11 + 5.3; a *= 0.5; } return s / 0.94; }
float D(vec3 p, float id) { vec3 q = p + (vec3(vn(p * 1.7 + id), vn(p * 1.7 + id + 40.0), vn(p * 1.7 + id + 80.0)) - 0.5) * 0.55; float r = length(q); return clamp((0.86 - r - billow(p * 1.9 + id * 13.7) * 0.62 + 0.10) * 3.2, 0.0, 1.0) * smoothstep(1.0, 0.82, length(p.xy)); }
void main() {
  vec2 g = uv * vec2(4.0, 2.0), c = floor(g), q = (g - c) * 2.0 - 1.0; q *= 1.04; float id = c.x + c.y * 4.0 + 1.0; float od = 0.0, w = 0.0; vec3 n = vec3(0.0); const int N = 40;
  // One flat loop with a single D() call: seven inlined copies (density + gradient) took the driver twice as long to compile.
  float T = 0.0, d = 0.0; vec3 gr = vec3(0.0), p = vec3(0.0);
  for (int k = 0; k < N * 7; k++) { int i = k / 7, j = k - i * 7; if (j == 0) p = vec3(q, 1.0 - 2.0 * (float(i) + 0.5) / float(N)); else if (d <= 0.0) continue;
    int ax = (j - 1) / 2; float sg = (j & 1) == 1 ? 1.0 : -1.0; vec3 off = j == 0 ? vec3(0.0) : vec3(ax == 0 ? sg : 0.0, ax == 1 ? sg : 0.0, ax == 2 ? sg : 0.0) * 0.07; float v = D(p + off, id);
    if (j == 0) { d = v; gr = vec3(0.0); if (d > 0.0) { T = exp(-od * 5.0); od += d * 2.0 / float(N); } } else { gr += sign(off) * v; if (j == 6) { n += T * d * (normalize(-gr + p * 0.08 + 1e-4)); w += T * d; } } }
  n = normalize(n + vec3(0.0, 0.0, 0.15 * w + 1e-3)); o = vec4(clamp(od, 0.0, 1.0), n.xy * 0.5 + 0.5, fbm(vec3(q * 3.1, id * 7.0)));
}`;

/** The atlas pass. It takes the driver seconds to compile, so create and warm it early, bake late, and dispose it only after the bake. */
export const atlasPass = () => pass(ATLAS, {});
export function puffAtlas(r: THREE.WebGLRenderer, m: THREE.Material): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(1024, 512, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); t.texture.anisotropy = 4;
  const q = new Quad(r), old = r.getRenderTarget(); q.draw(m, t); r.setRenderTarget(old); q.dispose(); return t;
}

const V = /* glsl */`precision highp float;
uniform mat4 projectionMatrix, viewMatrix; uniform vec3 cameraPosition; uniform float uFog, uView; uniform vec4 uFocus;
in vec3 position; in vec4 iA, iB, iC, iD; // pos+radius | rgb+alpha | rotation, atlas cell, erosion, heat | sky visibility, soft size
out vec2 vQ; out vec2 vT; flat out vec4 vCol; flat out vec4 vC; flat out vec4 vD; flat out vec2 vRot; out vec3 vView; flat out float vR; flat out vec4 vFog;
${ATMOS}
void main() {
  vec4 c = viewMatrix * vec4(iA.xyz, 1.0); float R = iA.w, s = sin(iC.x), k = cos(iC.x); vQ = position.xy; vRot = vec2(k, s); vec2 sq = iC.w > 0.0 ? vec2(0.72, 1.35) : vec2(1.0);
  vec2 e = vQ * sq, p = vec2(k * e.x - s * e.y, s * e.x + k * e.y) * R; vT = (vec2(mod(iC.y, 4.0), floor(iC.y * 0.25)) + vQ * 0.48 + 0.5) / vec2(4.0, 2.0);
  // Dissolve puffs that would swallow the camera.
  float near = smoothstep(0.15, 1.0, (-c.z - 0.25) / (R * 0.9 + 0.3)); // Thin out what hangs between the camera and the car so the player can always see where he is going.
  if (uFocus.w > 0.0 && iC.w <= 0.0) { float t = clamp(dot(c.xyz, uFocus.xyz) / dot(uFocus.xyz, uFocus.xyz), 0.0, 1.0), off = length(c.xyz - uFocus.xyz * t) - R * 0.6; near *= mix(1.0, mix(1.0, 0.30, uFocus.w), smoothstep(2.6, 0.6, off) * smoothstep(1.0, 0.82, t)); }
  vCol = vec4(iB.rgb, iB.a * near); vC = iC; vD = iD; vR = R; vView = vec3(c.xy + p, c.z);
  vFog = envFogAt(iA.xyz - cameraPosition, cameraPosition.y, uFog); vFog.a = mix(vFog.a, 1.0, envWall(distance(iA.xyz, cameraPosition), uView)); gl_Position = near <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(vView, 1.0);
}`;
const F = /* glsl */`precision highp float; precision highp sampler2D; precision highp sampler2DShadow;
uniform sampler2D tPuff, tZ; uniform sampler2DShadow uSh0, uSh1, uSh2; uniform mat4 uM0, uM1, uM2, uCam; uniform vec3 uSunV, uUpV; uniform float uTime;
in vec2 vQ; in vec2 vT; flat in vec4 vCol; flat in vec4 vC; flat in vec4 vD; flat in vec2 vRot; in vec3 vView; flat in float vR; flat in vec4 vFog; out vec4 o;
const vec3 SUNC = vec3(1.0, 0.75, 0.49);
// 4x4 ordered dither: averages out exactly in the 4x4 blur that follows.
float bayer(ivec2 p) { p &= 3; int a = p.x ^ p.y; return (float(((a & 1) << 3) | ((p.y & 1) << 2) | (a & 2) | (p.y >> 1)) + 0.5) / 16.0; }
float lit(vec3 v) { vec4 w = uCam * vec4(v, 1.0); vec3 p = (uM0 * w).xyz, q = min(p, 1.0 - p); float r; if (min(q.x, min(q.y, q.z)) > 0.02) r = texture(uSh0, p); else { p = (uM1 * w).xyz; q = min(p, 1.0 - p); if (min(q.x, min(q.y, q.z)) > 0.02) r = texture(uSh1, p); else r = texture(uSh2, (uM2 * w).xyz); } return r; }
void main() {
  float r2 = dot(vQ, vQ); if (r2 > 1.0) discard; float zs = texelFetch(tZ, ivec2(gl_FragCoord.xy), 0).r, zp = -vView.z; float fade = clamp((zs - zp) / (vR * vD.y) + 0.35, 0.0, 1.0); if (fade <= 0.0) discard;
  vec4 t = texture(tPuff, vT); float er = vC.z; float d = clamp(t.r * (1.0 + 0.4 * er) - er * (0.15 + 0.95 * t.a), 0.0, 1.0); d *= smoothstep(1.0, 0.72, r2); if (d < 0.003) discard;
  vec2 n2 = t.gb * 2.0 - 1.0; vec3 N = vec3(vRot.x * n2.x - vRot.y * n2.y, vRot.y * n2.x + vRot.x * n2.y, sqrt(max(0.05, 1.0 - dot(n2, n2))));
  if (vC.w > 0.0) { // fire: hot core, sooty edges
    vec2 cell = floor(vT * vec2(4.0, 2.0)), q = vQ * 0.34; float k = vC.y * 0.37; float n1 = texture(tPuff, (fract(q * 0.9 + vec2(k, k - uTime * 0.55)) * 0.7 + 0.15 + vec2(1.0, 0.0)) / vec2(4.0, 2.0)).a, n2 = texture(tPuff, (fract(q * 2.1 + vec2(-k, k * 2.0 - uTime * 1.05)) * 0.7 + 0.15 + vec2(2.0, 1.0)) / vec2(4.0, 2.0)).a;
    float nz = n1 * 0.62 + n2 * 0.38, body = 1.0 - sqrt(r2) - 0.16 * vQ.y, h = clamp((body * 1.15 + (nz - 0.5) * 2.3 - er * 0.75) * 1.7, 0.0, 1.0) * smoothstep(1.0, 0.7, r2); if (h < 0.01) discard; float hot = h * h * vC.w;
    vec3 e = vec3(1.0, 0.20, 0.022) * h * 1.25 + vec3(1.0, 0.44, 0.08) * hot * 2.6 + vec3(1.0, 0.80, 0.42) * hot * hot * 2.4; float a = smoothstep(0.0, 0.45, h) * vCol.a * fade; o = vec4(e * a, a * 0.55); return; }
  float a = (1.0 - exp(-d * 4.6)) * vCol.a * fade; if (a < 0.002) discard;
  float j = bayer(ivec2(gl_FragCoord.xy)) - 0.5; float hd = vR * sqrt(1.0 - r2) * 0.85, sh = 0.0; for (int i = 0; i < 4; i++) sh += lit(vView + vec3(0.0, 0.0, hd * (0.75 - 0.5 * (float(i) + j)))) * (0.34 - 0.06 * float(i));
  float mu = dot(normalize(vView), uSunV), wrap = clamp(dot(N, uSunV) * 0.62 + 0.38, 0.0, 1.0), thin = exp(-d * 2.6); float ph = 0.36 / pow(1.36 - 1.2 * mu, 1.5);
  vec3 sun = SUNC * ${(SUN_POWER / Math.PI).toFixed(3)} * sh * (wrap * (0.55 + 0.45 * t.r) + thin * ph * 0.85); float up = dot(N, uUpV) * 0.5 + 0.5;
  vec3 amb = mix(vec3(0.24, 0.21, 0.19), vec3(0.42, 0.47, 0.57), up) * vD.x; vec3 c = vCol.rgb * (sun + amb * (0.70 + 0.30 * wrap)); c = mix(c, vFog.rgb, vFog.a); o = vec4(c * a, a);
}`;

/** One instanced draw for all puffs. Instance arrays: 16 floats each, see V. */
export function puffMesh(cap: number, atlas: THREE.Texture, pipe: Pipeline, fog: number) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(cap * 16), ib = new THREE.InstancedInterleavedBuffer(data, 16); ib.setUsage(THREE.DynamicDrawUsage); ['iA', 'iB', 'iC', 'iD'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4))); g.instanceCount = 0;
  const s = pipe.shared, uniforms = { tPuff: { value: atlas }, tZ: s.tZ, uSh0: s.uSh0, uSh1: s.uSh1, uSh2: s.uSh2, uM0: s.uM0, uM1: s.uM1, uM2: s.uM2, uCam: s.uCam, uSunV: { value: new THREE.Vector3() }, uUpV: { value: new THREE.Vector3() }, uFog: { value: fog }, uView: s.uView, uFocus: { value: new THREE.Vector4() }, uTime: { value: 0 } };
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: V, fragmentShader: F, uniforms, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, premultipliedAlpha: true });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false; return { mesh, data, ib, uniforms, geo: g };
}

const SV = /* glsl */`precision highp float; uniform mat4 projectionMatrix, viewMatrix; uniform vec2 uFull; in vec3 position; in vec4 iA, iB; // pos+width | velocity*stretch, code: 0..1 spark heat, 2..3 water alpha
out vec2 vQ; flat out float vK; flat out float vCov; out float vZ;
void main() {
  vec3 c = (viewMatrix * vec4(iA.xyz, 1.0)).xyz, h = mat3(viewMatrix) * iB.xyz * 0.5; vec3 a = c - h, b = c + h; a.z = min(a.z, -0.06); b.z = min(b.z, -0.06); vec2 d = b.xy / -b.z - a.xy / -a.z; float l = length(d); d = l > 1e-5 ? d / l : vec2(1.0, 0.0);
  float px = -c.z * 2.0 / (projectionMatrix[1][1] * uFull.y), w = max(iA.w, px * 0.75); vCov = min(1.0, iA.w / w); vK = iB.w; vQ = position.xy; vec3 p = position.x < 0.0 ? a : b; p.xy += (vec2(-d.y, d.x) * position.y + d * position.x) * w; vZ = -p.z; gl_Position = iA.w <= 0.0 || c.z > -0.1 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(p, 1.0); }`;
const SF = /* glsl */`precision highp float; precision highp sampler2D; uniform sampler2D tDepth; uniform vec2 uNF; uniform vec3 uSunV; in vec2 vQ; flat in float vK; flat in float vCov; in float vZ; out vec4 o;
void main() {
  float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r, z = uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); if (vZ > z + 0.01) discard; float e = 1.0 - vQ.y * vQ.y;
  if (vK < 1.5) { float t = smoothstep(-1.0, 0.7, vQ.x) * e * vCov;  vec3 c = mix(vec3(1.0, 0.18, 0.03), vec3(1.0, 0.72, 0.36), vK) * (2.0 + 34.0 * vK * vK); o = vec4(c * t, 0.0); }
  else { float a = (vK - 2.0) * e * smoothstep(1.0, 0.4, abs(vQ.x)) * vCov, s = pow(clamp(1.0 - abs(vQ.y - 0.25) * 1.6, 0.0, 1.0), 4.0); vec3 c = vec3(0.44, 0.52, 0.62) + vec3(1.0, 0.78, 0.54) * (0.25 + 2.4 * s * vCov); o = vec4(c * a, a * 0.75); }
}`;
/** Sparks and water drops: camera-facing quads stretched along the velocity. */
export function streakMesh(cap: number, pipe: Pipeline) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(cap * 8), ib = new THREE.InstancedInterleavedBuffer(data, 8); ib.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iA', new THREE.InterleavedBufferAttribute(ib, 4, 0)); g.setAttribute('iB', new THREE.InterleavedBufferAttribute(ib, 4, 4)); g.instanceCount = 0;
  const s = pipe.shared, m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SV, fragmentShader: SF, uniforms: { tDepth: s.tDepth, uNF: s.uNF, uFull: s.uFull, uSunV: { value: new THREE.Vector3() } }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, premultipliedAlpha: true });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false; return { mesh, data, ib, geo: g };
}
