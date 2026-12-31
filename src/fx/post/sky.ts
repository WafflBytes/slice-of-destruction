/** Sky dome, baked volumetric clouds, and the prefiltered environment for reflections and ambient light. */
import * as THREE from 'three';
import { Rng } from '../../core/math.ts';
import { ATMOS } from './glsl.ts';
import { Quad, pass, target } from './quad.ts';

const PANO = /* glsl */`
const float PI = 3.14159265;
// Panorama rows are denser towards the horizon, where clouds are small.
vec3 panoDir(vec2 t) { float e = 0.5 * PI * mix(t.y, t.y * t.y, 0.72), a = (t.x - 0.5) * 2.0 * PI; return vec3(cos(e) * sin(a), sin(e), cos(e) * cos(a)); }
vec2 panoUv(vec3 d) { float e = asin(clamp(d.y, 0.0, 1.0)) / (0.5 * PI); float y = (-0.28 + sqrt(0.0784 + 2.88 * e)) / 1.44; return vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, y); }
`;
const NOISE = /* glsl */`
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;

const CLOUD = /* glsl */`${ATMOS}${PANO}
uniform sampler3D tN; uniform vec2 uRange;
// Value noise from a small random volume: one fetch per octave keeps the shader short (long ones take minutes to compile on D3D).
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(tN, (i + f + 0.5) / 32.0, 0.0).r; }
float fb2(vec3 p) { return (vn(p) * 2.0 + vn(p.yzx * 2.03 + 3.7)) / 3.0; }
float fb3(vec3 p) { return (vn(p) * 4.0 + vn(p.yzx * 2.03 + 3.7) * 2.0 + vn(p.zxy * 4.1 + 7.9)) / 7.0; }
float fb5(vec3 p) { return (vn(p) * 16.0 + vn(p.yzx * 2.03 + 3.7) * 8.0 + vn(p.zxy * 4.1 + 7.9) * 4.0 + vn(p * 8.3 + 1.7) * 2.0 + vn(p.yzx * 16.9 + 5.1)) / 31.0; }
const float LO = 1.25, HI = 2.55, RE = 6371.0;
float shell(float sy, float h) { float b = RE * sy; return sqrt(b * b + 2.0 * RE * h + h * h) - b; }
float cover(vec2 p) { float a = fb3(vec3(p * 0.40, 4.2)), b = vn(vec3(p * 0.115, 9.0)); return smoothstep(0.53, 0.74, a * 0.70 + b * 0.36); }
float dens(vec3 p, float h, float cov, float fine) {
  float k = (h - LO) / (HI - LO); if (k < 0.0 || k > 1.0) return 0.0;
  float top = mix(0.25, 1.0, cov); float prof = smoothstep(0.0, 0.10, k) * (1.0 - smoothstep(top * 0.35, top, k));
  float n = fb3(p * 2.1 + vec3(0.0, 11.0, 0.0)); float d = cov * prof * 1.55 - (1.0 - n) * 1.12; if (d <= 0.0) return 0.0;
  if (fine > 0.0) { float w = abs(vn(p * 7.0) * 2.0 - 1.0) * 0.62 + mix(0.45, abs(vn(p.zxy * 16.0 + 3.1) * 2.0 - 1.0), fine) * 0.38; d -= w * 0.46 * (1.0 - d * 0.6); } return max(d, 0.0);
}
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }
void main() {
  if (uv.x < uRange.x || uv.x >= uRange.y) discard;
  vec3 d = panoDir(uv); float sy = d.y, mu = dot(d, ENV_SUN); vec3 L = vec3(0.0); float T = 1.0, dist = 0.0, wsum = 0.0;
  float t0 = shell(sy, LO), t1 = min(shell(sy, HI), t0 + 14.0); const int N = 150; float dt = (t1 - t0) / float(N), jit = h31(vec3(gl_FragCoord.xy, 3.0));
  float fine = smoothstep(0.075, 0.03, dt) + 0.001; float phase = mix(hg(mu, 0.72), hg(mu, -0.15), 0.55) * 0.55 + 0.32; float clear = 1.0 - smoothstep(0.90, 0.985, mu);
  vec3 sun = vec3(1.0, 0.76, 0.52) * 3.3, ambT = vec3(0.33, 0.45, 0.70), ambB = vec3(0.33, 0.36, 0.46);
  for (int i = 0; i < N; i++) {
    if (T < 0.02) break; float t = t0 + (float(i) + 0.25 + 0.5 * jit) * dt; vec3 p = d * t; float h = length(p + vec3(0.0, RE, 0.0)) - RE;
    float cov = cover(p.xz) * clear; if (cov < 0.02) continue; float s = dens(p, h, cov, fine); if (s <= 0.0) continue;
    float od = 0.0, st = 0.07; vec3 q = p; for (int j = 0; j < 6; j++) { q += ENV_SUN * st; od += dens(q, length(q + vec3(0.0, RE, 0.0)) - RE, cover(q.xz) * clear, j < 2 ? fine : 0.0) * st; st *= 1.55; }
    float k = clamp((h - LO) / (HI - LO), 0.0, 1.0);
    float beer = exp(-od * 9.0) * 0.8 + exp(-od * 2.2) * 0.25; float powder = 1.0 - 0.55 * exp(-s * 9.0);
    vec3 S = sun * beer * phase * powder + mix(ambB, ambT, k) * (0.55 + 0.45 * k);
    float a = 1.0 - exp(-s * dt * 22.0); L += T * a * S; dist += T * a * t; wsum += T * a; T *= 1.0 - a;
  }
  float A = 1.0 - T; vec3 bg = envAtmos(d);
  if (A > 0.0) { float hz = 1.0 - exp(-max(dist / wsum - 4.0, 0.0) * 0.045); L = mix(L, bg * A, hz); }
  // high cirrus, behind the cumulus
  float tc = shell(sy, 8.5); vec2 c = d.xz * tc; vec2 w = vec2(fb3(vec3(c * 0.05, 1.0)), fb3(vec3(c * 0.05, 5.0))) - 0.5; vec2 r = mat2(0.86, 0.5, -0.5, 0.86) * c + w * 16.0;
  float ci = fb5(vec3(r * vec2(0.045, 0.21), 2.0)) * 0.68 + fb3(vec3(r * vec2(0.17, 0.75), 6.0)) * 0.32; ci = smoothstep(0.50, 0.80, ci) * smoothstep(0.30, 0.62, fb3(vec3(c * 0.028, 8.0)));
  ci *= 0.62 * exp(-tc * 0.011); vec3 cc = vec3(1.0, 0.80, 0.62) * (0.72 + 0.62 * pow(max(mu, 0.0), 6.0)) + vec3(0.05, 0.08, 0.14);
  L += T * ci * cc; T *= 1.0 - ci;
  float fade = smoothstep(0.0, 0.035, sy); o = vec4(L * fade, (1.0 - T) * fade);
}`;

const DOME_V = /* glsl */`varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`;
const DOME_F = /* glsl */`${ATMOS}${PANO}${NOISE}
uniform sampler2D tCloud; uniform float uView; varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir), c = envAtmos(vec3(d.x, max(d.y, 0.0), d.z)); vec4 k = vec4(0.0);
  if (d.y > 0.0) { k = textureLod(tCloud, panoUv(d), 0.0); if (uView > 0.0) k *= smoothstep(0.05, 0.17, d.y); /* what sinks into the haze has clear sky behind it */ c = c * (1.0 - k.a) + k.rgb; }
  float mu = dot(d, ENV_SUN);
  #ifdef ENVMAP
    c = mix(vec3(dot(c, vec3(0.25, 0.55, 0.20))), c, 0.74) * 1.18;
    // What a shiny thing in a suburban street sees below the sky: roofs, trees, sunlit lawns and asphalt.
    float az = atan(d.x, d.z), top = 0.075 + 0.085 * vn(vec3(az * 5.0, 1.0, 0.0)) + 0.045 * vn(vec3(az * 19.0, 2.0, 0.0)) + 0.012 * vn(vec3(az * 70.0, 3.0, 0.0));
    float face = clamp(-dot(normalize(d.xz + 1e-5), ENV_SUN.xz), 0.0, 1.0), id = vn(vec3(az * 9.0, 7.0, 0.0));
    vec3 trees = mix(vec3(0.045, 0.060, 0.030), vec3(0.17, 0.14, 0.11), smoothstep(0.45, 0.6, id)) * (0.8 + 2.4 * face * vec3(1.0, 0.75, 0.48));
    trees = mix(trees, envAtmos(vec3(d.x, 0.0, d.z)), 0.16);
    c = mix(c, trees, smoothstep(top + 0.012, top - 0.012, d.y));
    vec3 ground = mix(vec3(0.125, 0.125, 0.105), vec3(0.17, 0.165, 0.15), smoothstep(-0.12, -0.5, d.y)); c = mix(c, ground * (0.8 + 0.5 * vn(d * 6.0)), smoothstep(0.004, -0.03, d.y));
  #else
    float disc = smoothstep(0.99990, 0.99996, mu); c += (1.0 - k.a) * vec3(1.0, 0.80, 0.52) * 46.0 * disc;
  #endif
  gl_FragColor = vec4(c, 1.0);
}`;

export class Sky {
  readonly dome: THREE.Mesh; readonly env: THREE.Texture; /** View distance, m, 0 = none. */ readonly view = { value: 0 }; private cloud: THREE.WebGLRenderTarget; private envRt: THREE.WebGLRenderTarget;
  constructor(r: THREE.WebGLRenderer, quad: Quad, quality: number) {
    const W = quality ? 4096 : 2048, H = W / 4; const c = this.cloud = target(W, H); c.texture.wrapS = THREE.RepeatWrapping;
    // Drawn in vertical strips so that no single draw call can stall a slow GPU.
    const N = 32, rng = new Rng(5), nd = Uint8Array.from({ length: N * N * N }, () => rng.next() * 256), nt = new THREE.Data3DTexture(nd, N, N, N); nt.format = THREE.RedFormat; nt.minFilter = nt.magFilter = THREE.LinearFilter; nt.wrapS = nt.wrapT = nt.wrapR = THREE.RepeatWrapping; nt.unpackAlignment = 1; nt.needsUpdate = true;
    const m = pass(CLOUD, { tN: { value: nt }, uRange: { value: new THREE.Vector2() } }), strips = 16, old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false;
    c.scissorTest = true;
    for (let i = 0; i < strips; i++) { c.scissor.set(Math.floor(i * W / strips), 0, Math.ceil(W / strips), H); m.uniforms.uRange.value.set(i / strips, (i + 1) / strips); quad.draw(m, c); r.getContext().flush(); }
    c.scissorTest = false; m.dispose(); nt.dispose(); r.autoClear = ac;
    const mat = (envmap: boolean) => new THREE.ShaderMaterial({ vertexShader: DOME_V, fragmentShader: DOME_F, uniforms: { tCloud: { value: c.texture }, uView: this.view }, defines: envmap ? { ENVMAP: 1 } : {}, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false });
    const geo = new THREE.IcosahedronGeometry(1, 3); const make = (e: boolean) => { const d = new THREE.Mesh(geo, mat(e)); d.frustumCulled = false; d.matrixAutoUpdate = false; return d; };
    const es = new THREE.Scene(), ed = make(true); es.add(ed); const g = new THREE.PMREMGenerator(r); this.envRt = g.fromScene(es, 0, 0.1, 10); this.env = this.envRt.texture; g.dispose(); (ed.material as THREE.Material).dispose();
    this.dome = make(false); this.dome.name = 'sky'; this.dome.renderOrder = 1000; r.setRenderTarget(old);
  }
  dispose() { this.cloud.dispose(); this.envRt.dispose(); this.dome.geometry.dispose(); (this.dome.material as THREE.Material).dispose(); this.dome.parent?.remove(this.dome); }
}
