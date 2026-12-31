import { ATMOS, SUN_POWER } from './glsl.ts';

const COMMON = /* glsl */`
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

/** Every second pixel's distance in front of the camera, metres. */
export const HALF_Z = /* glsl */`
uniform sampler2D tDepth; uniform vec2 uNF;
void main() { float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy) * 2, 0).r; o = vec4(d >= 1.0 ? 1e4 : uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)), 0.0, 0.0, 1.0); }`;

/**
 * r: ground-truth ambient occlusion (horizon search in SLICES screen directions, cosine weighted, normal rebuilt from depth).
 * g: optical depth of sunlit air along the view ray, marched through the shadow cascades: light shafts between houses and through windows.
 */
export const AO = /* glsl */`${COMMON}
uniform sampler2D tZ, tDepth; uniform vec2 uNF, uFull, uHalf, uTan; uniform float uRadius, uHaze, uDust; uniform mat4 uCam;
#if SHAFT > 0
uniform sampler2DShadow uSh0, uSh1, uSh2; uniform mat4 uM0, uM1, uM2;
#endif
const float PI = 3.14159265;
float lin(ivec2 c) { c = clamp(c, ivec2(0), ivec2(uFull) - 1); float d = texelFetch(tDepth, c, 0).r; return uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x)); }
vec3 vpos(vec2 fc, float z) { return vec3(((fc + 0.5) / uFull * 2.0 - 1.0) * uTan * z, -z); }
vec3 normalAt(ivec2 c, float z, vec3 P) {
  float l = lin(c - ivec2(1, 0)), r = lin(c + ivec2(1, 0)), d = lin(c - ivec2(0, 1)), u = lin(c + ivec2(0, 1));
  float l2 = lin(c - ivec2(2, 0)), r2 = lin(c + ivec2(2, 0)), d2 = lin(c - ivec2(0, 2)), u2 = lin(c + ivec2(0, 2));
  vec2 f = vec2(c);
  vec3 dx = abs(2.0 * l - l2 - z) < abs(2.0 * r - r2 - z) ? P - vpos(f - vec2(1, 0), l) : vpos(f + vec2(1, 0), r) - P;
  vec3 dy = abs(2.0 * d - d2 - z) < abs(2.0 * u - u2 - z) ? P - vpos(f - vec2(0, 1), d) : vpos(f + vec2(0, 1), u) - P;
  return normalize(cross(dx, dy));
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); float z = texelFetch(tZ, c, 0).r; float n0 = ign(gl_FragCoord.xy), n1 = fract(n0 * 7.31 + ign(gl_FragCoord.yx + 17.0));
  vec3 P = vpos(vec2(c * 2), z); float ao = 1.0;
  float rpx = uRadius * uHalf.y * 0.5 / (uTan.y * z);
  if (z < 160.0 && rpx > 1.5) {
    vec3 N = normalAt(c * 2, z, P), V = normalize(-P); float world = uRadius; float cap = uHalf.y * 0.16; if (rpx > cap) { world *= cap / rpx; rpx = cap; }
    P += N * z * 0.0012; float vis = 0.0, ir2 = 1.0 / (world * world);
    for (int s = 0; s < SLICES; s++) {
      float phi = (float(s) + n0) * PI / float(SLICES); vec2 dir = vec2(cos(phi), sin(phi));
      vec3 dv = vec3(dir, 0.0), ov = dv - dot(dv, V) * V, ax = normalize(cross(ov, V)), pn = N - ax * dot(N, ax); float pl = length(pn);
      float cn = clamp(dot(pn, V) / max(pl, 1e-5), 0.0, 1.0), n = sign(dot(ov, pn)) * acos(cn); float lo0 = cos(n + PI * 0.5), lo1 = cos(n - PI * 0.5), h0 = lo0, h1 = lo1;
      for (int k = 0; k < STEPS; k++) {
        float t = (float(k) + n1) / float(STEPS); t = t * t; vec2 off = dir * (t * rpx + 1.0);
        ivec2 a = c + ivec2(round(off)), b = c - ivec2(round(off)); ivec2 hi = ivec2(uHalf) - 1; a = clamp(a, ivec2(0), hi); b = clamp(b, ivec2(0), hi);
        vec3 A = vpos(vec2(a * 2), texelFetch(tZ, a, 0).r) - P, B = vpos(vec2(b * 2), texelFetch(tZ, b, 0).r) - P; float da = dot(A, A), db = dot(B, B);
        float wa = clamp(1.4 - 1.4 * da * ir2, 0.0, 1.0), wb = clamp(1.4 - 1.4 * db * ir2, 0.0, 1.0);
        h0 = max(h0, mix(lo0, dot(A, V) * inversesqrt(da + 1e-8), wa)); h1 = max(h1, mix(lo1, dot(B, V) * inversesqrt(db + 1e-8), wb));
      }
      float a0 = -acos(clamp(h1, -1.0, 1.0)), a1 = acos(clamp(h0, -1.0, 1.0)), sn = sin(n);
      vis += pl * ((cn + 2.0 * a0 * sn - cos(2.0 * a0 - n)) + (cn + 2.0 * a1 * sn - cos(2.0 * a1 - n))) * 0.25;
    }
    ao = clamp(vis / float(SLICES), 0.0, 1.0); ao = mix(ao, 1.0, smoothstep(110.0, 160.0, z));
  }
  float air = 0.0;
  #if SHAFT > 0
  { vec3 ray = mat3(uCam) * vec3(P.xy / z, -1.0); float len = length(ray); ray /= len; float T = min(z * len, 64.0); vec3 ro = uCam[3].xyz; float prev = 0.0;
    for (int i = 0; i < SHAFT; i++) {
      float e = float(i + 1) / float(SHAFT); e = T * e * sqrt(e); float t = mix(prev, e, n0), dt = e - prev; prev = e; vec4 w = vec4(ro + ray * t, 1.0);
      vec3 p = (uM0 * w).xyz; float v; vec3 q = min(p, 1.0 - p);
      if (min(q.x, min(q.y, q.z)) > 0.02) v = texture(uSh0, p); else { p = (uM1 * w).xyz; q = min(p, 1.0 - p); if (min(q.x, min(q.y, q.z)) > 0.02) v = texture(uSh1, p); else v = texture(uSh2, (uM2 * w).xyz); }
      air += v * dt * exp(-max(w.y, 0.0) * 0.06) * (uHaze + uDust * exp(-t * 0.16));
    } }
  #endif
  o = vec4(ao, air, z, 1.0);
}`;

export const BLUR = /* glsl */`
uniform sampler2D tSrc; uniform ivec2 uDir;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy), hi = textureSize(tSrc, 0) - 1; vec4 m = texelFetch(tSrc, c, 0); vec2 s = m.rg * 0.20; float w = 0.20, inv = 1.0 / (0.012 + m.b * 0.035);
  float zl = texelFetch(tSrc, clamp(c - uDir, ivec2(0), hi), 0).b, zr = texelFetch(tSrc, clamp(c + uDir, ivec2(0), hi), 0).b; float gl = m.b - zl, gr = zr - m.b, g = abs(gl) < abs(gr) ? gl : gr;
  for (int i = 1; i <= 4; i++) { float k = 0.20 * exp(-float(i * i) * 0.09);
    vec3 a = texelFetch(tSrc, clamp(c + uDir * i, ivec2(0), hi), 0).rgb, b = texelFetch(tSrc, clamp(c - uDir * i, ivec2(0), hi), 0).rgb;
    float wa = k * max(0.0, 1.0 - abs(a.b - m.b - g * float(i)) * inv), wb = k * max(0.0, 1.0 - abs(b.b - m.b + g * float(i)) * inv); s += a.rg * wa + b.rg * wb; w += wa + wb; }
  o = vec4(s / w, m.b, 1.0);
}`;

/** Scene x ambient occlusion + sunlit air + soft particles, each upsampled from half resolution without bleeding over edges. */
export const COMBINE = /* glsl */`${COMMON}${ATMOS}
uniform sampler2D tScene, tDepth, tAo, tSoft; uniform vec2 uNF, uTan, uFull; uniform float uSoft, uView; uniform mat4 uCam; uniform vec4 uFocus; // car in view space, w = strength
/** Scene pixel; w = 1. Broken ones (NaN, infinity) count for nothing. */
vec4 px(ivec2 p, out float al) { vec4 t = texelFetch(tScene, clamp(p, ivec2(0), ivec2(uFull) - 1), 0); bool ok = t.r + t.g + t.b < 1e5; al = ok ? min(t.a, 1.0) : 1.0; return ok ? vec4(clamp(t.rgb, 0.0, 60.0), 1.0) : vec4(0.0); }
void main() {
  // The rim of the wall cutaway is a dot pattern marked with alpha 0; there everything is averaged into a smooth fade.
  ivec2 c = ivec2(gl_FragCoord.xy); float rim, al; vec4 near = px(c, rim); vec3 col = near.rgb; bool bad = near.a < 0.5; for (int i = 0; i < 4; i++) { near += px(c + ivec2(i == 0 ? 1 : i == 1 ? -1 : 0, i == 2 ? 1 : i == 3 ? -1 : 0), al); rim = min(rim, al); }
  if (rim < 0.99) { for (int i = 0; i < 4; i++) near += px(c + ivec2((i & 1) * 2 - 1, (i & 2) - 1), al); col = mix(near.rgb / max(near.a, 1.0), col, rim); } else if (bad) col = near.rgb / max(near.a, 1.0);
  float d = texelFetch(tDepth, c, 0).r, z = d >= 1.0 ? 1e4 : uNF.x * uNF.y / (uNF.y - d * (uNF.y - uNF.x));
  ivec2 b = c / 2, hi = textureSize(tAo, 0) - 1; vec2 f = vec2(c & 1) * 0.5; vec2 a = vec2(0.0); vec4 s = vec4(0.0); float w = 0.0;
  for (int i = 0; i < 4; i++) { ivec2 k = ivec2(i & 1, i >> 1); ivec2 p = min(b + k, hi); vec3 t = texelFetch(tAo, p, 0).rgb; vec2 q = mix(1.0 - f, f, vec2(k)); float g = q.x * q.y / (0.004 + abs(t.b - z) / z) + 1e-5; a += t.rg * g; w += g; if (uSoft > 0.5) s += texelFetch(tSoft, p, 0) * g; }
  a /= w; s /= w;
  if (rim < 0.99) { vec2 a4 = vec2(0.0); vec4 s4 = vec4(0.0);
    for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { ivec2 p = clamp(b + ivec2(x, y), ivec2(0), hi); a4 += texelFetch(tAo, p, 0).rg; if (uSoft > 0.5) s4 += texelFetch(tSoft, p, 0); }
    a = mix(a4 / 16.0, a, rim); s = mix(s4 / 16.0, s, rim); }
  // Direct sunlight is not ambient: bright surfaces are occluded less.
  float ao = a.r, L = luma(col); ao = mix(ao, 1.0, 0.55 * smoothstep(0.35, 1.5, L)); vec3 alb = clamp(col / max(L, 1e-3) * 0.30, 0.0, 0.6);
  vec3 m = max(vec3(ao), ((ao * (2.0404 * alb - 0.3324) + (-4.7951 * alb + 0.6417)) * ao + (2.7552 * alb + 0.6903)) * ao); vec3 vr = vec3((vec2(c) + 0.5) / uFull * 2.0 * uTan - uTan, -1.0); float seen = exp(-z * 0.006) * (1.0 - envWall(z * length(vr), uView)); col *= mix(vec3(1.0), m, seen);
  vec3 ray = normalize(mat3(uCam) * vr); float mu = dot(ray, ENV_SUN);
  float ph = 0.51 * 0.079577 / pow(1.49 - 1.4 * mu, 1.5) + 0.02; col += ENV_SUNCOL * (${SUN_POWER.toFixed(2)} * ph) * a.g;
  // The player must never lose the car: around it the puffs together may only cover so much, however many are stacked. What lies behind the car keeps all its dust.
  if (uFocus.w > 0.0 && s.a > 0.0) { float off = length(uFocus.xyz - vr * dot(uFocus.xyz, vr) / dot(vr, vr)); float k = (1.0 - smoothstep(1.3, 3.6, off)) * (1.0 - smoothstep(2.0, 5.0, z + uFocus.z)) * uFocus.w; s *= min(1.0, mix(1.0, FOCUS_MAX, k) / max(s.a, 1e-3)); }
  col = col * (1.0 - s.a) + s.rgb; o = vec4(col, 1.0);
}`;

/** Small depth-aware blur that hides the dither of the shadow taps inside the dust. */
export const SOFT_BLUR = /* glsl */`
uniform sampler2D tSrc, tAo;
void main() { ivec2 c = ivec2(gl_FragCoord.xy), hi = textureSize(tSrc, 0) - 1; float z = texelFetch(tAo, c, 0).b; vec4 s = vec4(0.0); float w = 0.0;
  for (int y = -1; y <= 2; y++) for (int x = -1; x <= 2; x++) { ivec2 p = clamp(c + ivec2(x, y), ivec2(0), hi); float k = max(1e-4, 1.0 - abs(texelFetch(tAo, p, 0).b - z) / (z * 0.06)); s += texelFetch(tSrc, p, 0) * k; w += k; }
  o = s / w; }`;

export const DOWN = /* glsl */`${COMMON}
uniform sampler2D tSrc; uniform float uThr; uniform vec2 uPx;
vec3 S(float x, float y) { return textureLod(tSrc, uv + uPx * vec2(x, y), 0.0).rgb; }
vec3 kar(vec3 a) { return a / (1.0 + luma(a) * float(KARIS)); }
void main() {
  vec3 e = S(-1., -1.), f = S(1., -1.), g = S(-1., 1.), h = S(1., 1.), m = S(0., 0.);
  vec3 a = S(-2., -2.), b = S(0., -2.), c = S(2., -2.), d = S(-2., 0.), i = S(2., 0.), j = S(-2., 2.), k = S(0., 2.), l = S(2., 2.);
  vec3 r = kar((e + f + g + h) * 0.25) * 0.5 + (kar((a + b + d + m) * 0.25) + kar((b + c + m + i) * 0.25) + kar((d + m + j + k) * 0.25) + kar((m + i + k + l) * 0.25)) * 0.125;
  #if KARIS
  r /= max(1.0 - luma(r), 1e-3);
  #endif
  if (uThr > 0.0) { float x = luma(r), n = uThr * 0.6, q = clamp(x - uThr + n, 0.0, 2.0 * n); r *= max(q * q / (4.0 * n + 1e-4), x - uThr) / max(x, 1e-4); }
  o = vec4(min(r, 40.0), 1.0);
}`;
export const UP = /* glsl */`
uniform sampler2D tSrc, tLow; uniform vec2 uPx; uniform float uMix;
void main() { vec3 s = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { float w = float((2 - abs(x)) * (2 - abs(y))) / 16.0; s += w * textureLod(tLow, uv + uPx * vec2(x, y), 0.0).rgb; } o = vec4(textureLod(tSrc, uv, 0.0).rgb + s * uMix, 1.0); }`;

/** One pixel: the exposure, easing towards what the centre-weighted log-average brightness asks for. */
export const EXPOSE = /* glsl */`${COMMON}
uniform sampler2D tSrc, tOld; uniform float uDt, uReset;
void main() {
  float s = 0.0, w = 0.0; for (int y = 0; y < 14; y++) for (int x = 0; x < 20; x++) { vec2 p = (vec2(x, y) + 0.5) / vec2(20.0, 14.0); vec2 q = p - vec2(0.5, 0.45); float k = exp(-dot(q, q) * 5.0); s += k * log(clamp(luma(textureLod(tSrc, p, 0.0).rgb), 0.004, 6.0)); w += k; }
  // Only partly compensated, so that a dark room still feels darker than the street.
  float want = clamp(pow(0.34 / exp(s / w), 0.72), 0.72, 4.2), old = texelFetch(tOld, ivec2(0), 0).r; float rate = want < old ? 3.2 : 1.7;
  o = vec4(uReset > 0.5 || !(old > 0.0) ? want : exp(mix(log(old), log(want), 1.0 - exp(-uDt * rate))), 0.0, 0.0, 1.0);
}`;

export const COMPOSITE = /* glsl */`${COMMON}
uniform sampler2D tHdr, tBloom, tExp; uniform float uExposure, uBloom, uSpeed, uKick, uAspect;
vec3 agx(vec3 v) {
  const mat3 A = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 B = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  v = A * v; v = clamp((log2(max(v, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0); vec3 x2 = v * v, x4 = x2 * x2;
  v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
  // look: a little more slope and colour than the neutral base, warm highlights over cool shadows
  float l = luma(v); v = pow(max(v, 0.0) * vec3(1.035, 1.005, 0.965), vec3(1.20, 1.215, 1.225)); l = luma(v); v = l + (v - l) * 1.22;
  v += vec3(-0.006, 0.002, 0.012) * (1.0 - smoothstep(0.0, 0.35, l)); v = B * v; return pow(clamp(v, 0.0, 1.0), vec3(2.2));
}
void main() {
  vec2 d = uv - 0.5; float r = length(d * vec2(uAspect, 1.0)); vec3 c; float bl = (uSpeed * uSpeed * 0.022 + uKick * 0.050) * smoothstep(0.14, 0.75, r), ca = uKick * 0.018 * r;
  if (bl > 0.0008 || ca > 0.0004) { c = vec3(0.0); float j = ign(gl_FragCoord.xy); for (int i = 0; i < 7; i++) { float s = 1.0 - bl * (float(i) + j) / 7.0; vec2 p = d * s;
      if (ca > 0.0004) c += vec3(textureLod(tHdr, 0.5 + p * (1.0 - ca), 0.0).r, textureLod(tHdr, 0.5 + p, 0.0).g, textureLod(tHdr, 0.5 + p * (1.0 + ca), 0.0).b); else c += textureLod(tHdr, 0.5 + p, 0.0).rgb; } c /= 7.0; }
  else c = textureLod(tHdr, uv, 0.0).rgb;
  c += textureLod(tBloom, uv, 0.0).rgb * uBloom;
  c *= texelFetch(tExp, ivec2(0), 0).r * uExposure; c *= mix(1.0, 0.62 - 0.2 * uKick, smoothstep(0.35, 1.15, r));
  c = agx(c); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); c += (ign(gl_FragCoord.xy + 5.0) - 0.5) / 255.0; o = vec4(c, luma(c));
}`;

/** FXAA 3.11-style edge search on the graded image, light sharpening, film grain. */
export const FINAL = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uPx; uniform float uTime, uGrain;
float L(vec2 p) { return textureLod(tSrc, p, 0.0).a; }
vec4 fxaa() {
  vec4 M = textureLod(tSrc, uv, 0.0); float m = M.a, n = L(uv + vec2(0, uPx.y)), s = L(uv - vec2(0, uPx.y)), e = L(uv + vec2(uPx.x, 0)), w = L(uv - vec2(uPx.x, 0));
  float mx = max(m, max(max(n, s), max(e, w))), mn = min(m, min(min(n, s), min(e, w))), rg = mx - mn;
  if (rg < max(0.045, mx * 0.12)) { vec3 b = (textureLod(tSrc, uv + uPx * 0.5, 0.0).rgb + textureLod(tSrc, uv - uPx * 0.5, 0.0).rgb) * 0.5; M.rgb += (M.rgb - b) * 0.35; } else {
  float ne = L(uv + uPx), sw = L(uv - uPx), nw = L(uv + uPx * vec2(-1, 1)), se = L(uv + uPx * vec2(1, -1));
  float eh = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s), ev = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e); bool hz = eh >= ev;
  float a = hz ? n : e, b = hz ? s : w, ga = abs(a - m), gb = abs(b - m); vec2 st = hz ? vec2(0, uPx.y) : vec2(uPx.x, 0); float ed = a; if (gb > ga) { st = -st; ed = b; } float g = max(ga, gb) * 0.25, av = (m + ed) * 0.5;
  vec2 p = uv + st * 0.5, dr = hz ? vec2(uPx.x, 0) : vec2(0, uPx.y), p1 = p, p2 = p; float l1 = 0.0, l2 = 0.0; bool d1 = false, d2 = false; float k = 1.0;
  for (int i = 0; i < 8; i++) { if (!d1) { p1 -= dr * k; l1 = L(p1) - av; d1 = abs(l1) >= g; } if (!d2) { p2 += dr * k; l2 = L(p2) - av; d2 = abs(l2) >= g; } if (d1 && d2) break; if (i > 2) k = 2.0; }
  float q1 = hz ? uv.x - p1.x : uv.y - p1.y, q2 = hz ? p2.x - uv.x : p2.y - uv.y; float off = (q1 < q2 ? (l1 < 0.0) != (m - av < 0.0) : (l2 < 0.0) != (m - av < 0.0)) ? 0.5 - min(q1, q2) / (q1 + q2) : 0.0;
  float sub = clamp(abs((2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0 - m) / rg, 0.0, 1.0); sub = sub * sub * (3.0 - 2.0 * sub); off = max(off, sub * sub * 0.55); M = textureLod(tSrc, uv + st * off, 0.0); }
  return M;
}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() { vec3 c = fxaa().rgb; float l = dot(c, vec3(0.3, 0.6, 0.1)), n = hash(gl_FragCoord.xy + uTime * 61.7) + hash(gl_FragCoord.xy * 1.3 + uTime * 37.1 + 9.0) - 1.0; c += n * uGrain * (1.0 - 0.65 * l); o = vec4(c, 1.0); }`;
