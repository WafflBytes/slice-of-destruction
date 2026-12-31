/**
 * Shared GLSL: the analytic atmosphere (one function used by the sky dome, the reflections and the fog, so that a fully
 * fogged object is exactly the colour of the sky behind it), cascaded shadow lookup, and the patches to three's shader chunks.
 * The sun does not move, so its direction is baked into the shaders as a constant: no extra uniforms per material.
 */
import * as THREE from 'three';

const EL = 17 * Math.PI / 180, AZX = 0.66, AZZ = 0.7513;
/** Unit vector towards the sun: 17 degrees up, diagonal to both street directions. */
export const SUN_DIR = new THREE.Vector3(Math.cos(EL) * AZX, Math.sin(EL), Math.cos(EL) * AZZ).normalize();
/** Direct sunlight, irradiance (linear rgb). */
export const SUN_COLOR = new THREE.Color(1.0, 0.75, 0.49), SUN_POWER = 8.8;
export const FOG_DENSITY = 0.0017;

const f = (x: number) => { const s = x.toFixed(6); return s; };
export const vec3 = (v: { x: number; y: number; z: number }) => `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`;

export const ATMOS = /* glsl */`
#ifndef ENV_ATMOS
#define ENV_ATMOS
const vec3 ENV_SUN = ${vec3(SUN_DIR)};
const vec3 ENV_SUNCOL = vec3(${f(SUN_COLOR.r)},${f(SUN_COLOR.g)},${f(SUN_COLOR.b)});
/** Clear-sky radiance for a direction with d.y >= 0. No sun disc. */
vec3 envAtmos(vec3 d) {
  float h = max(d.y, 0.0);
  float az = dot(d.xz, ENV_SUN.xz) / max(length(d.xz) * ${f(Math.hypot(SUN_DIR.x, SUN_DIR.z))}, 1e-3) * 0.5 + 0.5;
  float az2 = az * az;
  float mid = exp(-h * 4.2), low = exp(-h * 15.0);
  vec3 c = mix(vec3(0.075, 0.190, 0.470), mix(vec3(0.215, 0.375, 0.640), vec3(0.430, 0.500, 0.580), az2), mid);
  c = mix(c, mix(vec3(0.490, 0.500, 0.580), vec3(1.100, 0.800, 0.520), az2 * az), low * 0.86);
  float m = max(dot(d, ENV_SUN), 0.0); float m2 = m * m, m4 = m2 * m2, m8 = m4 * m4, m32 = m8 * m8; m32 *= m32;
  float m256 = m32 * m32; m256 *= m256; m256 *= m256;
  c += vec3(1.0, 0.60, 0.27) * (0.15 * m8 + 0.42 * m32) + vec3(1.0, 0.72, 0.42) * 1.1 * m256;
  return c;
}
/** v = camera to point in world axes, y = camera height. Returns fog colour and amount. */
vec4 envFogAt(vec3 v, float camY, float density) {
  float dist = length(v); vec3 d = v / max(dist, 1e-4);
  float t = clamp(v.y / 55.0, -4.0, 4.0); float k = abs(t) < 1e-3 ? 1.0 : (1.0 - exp(-t)) / t;
  float od = density * dist * exp(-max(camY, 0.0) / 55.0) * k; od *= 1.0 + dist * 0.0022;
  return vec4(envAtmos(vec3(d.x, max(d.y, 0.0), d.z)), 1.0 - exp(-od));
}
/** The bank of haze that hides the end of the view distance (m, 0 = none): 0 clear .. 1 nothing left to see. */
float envWall(float dist, float view) { return view > 0.0 ? smoothstep(0.50 * view, 0.96 * view, dist) : 0.0; }
#endif
`;

/** 5x5 tent-weighted PCF with 9 hardware bilinear taps (after I. Castano). Noise free, so it needs no temporal filter. */
export const PCF = /* glsl */`
float envPcf(mediump sampler2DShadow m, vec2 size, vec3 p) {
  if (size.x < 1600.0) { vec2 h = 0.75 / size; return 0.25 * (texture(m, vec3(p.xy + h, p.z)) + texture(m, vec3(p.xy - h, p.z)) + texture(m, vec3(p.xy + vec2(h.x, -h.y), p.z)) + texture(m, vec3(p.xy + vec2(-h.x, h.y), p.z))); } // light quality
  vec2 uv = p.xy * size, base = floor(uv + 0.5); float s = uv.x + 0.5 - base.x, t = uv.y + 0.5 - base.y; base = (base - 0.5) / size; vec2 px = 1.0 / size;
  vec3 uw = vec3(4.0 - 3.0 * s, 7.0, 1.0 + 3.0 * s), vw = vec3(4.0 - 3.0 * t, 7.0, 1.0 + 3.0 * t);
  vec3 u = vec3((3.0 - 2.0 * s) / uw.x - 2.0, (3.0 + s) / uw.y, s / uw.z + 2.0) * px.x + base.x, v = vec3((3.0 - 2.0 * t) / vw.x - 2.0, (3.0 + t) / vw.y, t / vw.z + 2.0) * px.y + base.y;
  float r = uw.x * vw.x * texture(m, vec3(u.x, v.x, p.z)) + uw.y * vw.x * texture(m, vec3(u.y, v.x, p.z)) + uw.z * vw.x * texture(m, vec3(u.z, v.x, p.z));
  r += uw.x * vw.y * texture(m, vec3(u.x, v.y, p.z)) + uw.y * vw.y * texture(m, vec3(u.y, v.y, p.z)) + uw.z * vw.y * texture(m, vec3(u.z, v.y, p.z));
  r += uw.x * vw.z * texture(m, vec3(u.x, v.z, p.z)) + uw.y * vw.z * texture(m, vec3(u.y, v.z, p.z)) + uw.z * vw.z * texture(m, vec3(u.z, v.z, p.z));
  return r / 144.0;
}
/** 1 well inside the cascade, 0 at its border. */
float envEdge(vec3 p) { vec3 q = min(p, 1.0 - p); return smoothstep(0.012, 0.09, min(min(q.x, q.y), q.z * 1.5)); }
`;

const SUN_SHADOW = /* glsl */`
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF ) && ( NUM_DIR_LIGHT_SHADOWS > 2 )
#define ENV_CSM
${PCF}
float envSunShadow() {
  vec3 a = vDirectionalShadowCoord[ 0 ].xyz; a.z += directionalLightShadows[ 0 ].shadowBias; float wa = envEdge(a);
  float s = 0.0, rest = 1.0, wc = 0.0;
  if (wa > 0.0) { s = wa * envPcf(directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, a); rest = 1.0 - wa; }
  if (rest > 0.0) {
  vec3 b = vDirectionalShadowCoord[ 1 ].xyz; b.z += directionalLightShadows[ 1 ].shadowBias; float wb = envEdge(b);
  if (wb > 0.0) { s += rest * wb * envPcf(directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, b); rest *= 1.0 - wb; }
  vec3 c = vDirectionalShadowCoord[ 2 ].xyz; c.z += directionalLightShadows[ 2 ].shadowBias; wc = envEdge(c);
  if (wc > 0.0) s += rest * wc * envPcf(directionalShadowMap[ 2 ], directionalLightShadows[ 2 ].shadowMapSize, c);
  }
  return s + rest * (1.0 - wc);
}
#endif
`;

const DIR_BLOCK = /* glsl */`
#if defined( ENV_CSM ) && defined( RE_Direct )
  // One sun, three shadow maps: lights 1 and 2 only carry the maps of the far cascades.
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  if ( receiveShadow && dot( geometryNormal, directLight.direction ) > -0.05 ) directLight.color *= envSunShadow();
  if ( directLight.color.r > 0.0 ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #if NUM_DIR_LIGHTS > 3
  #pragma unroll_loop_start
  for ( int i = 3; i < NUM_DIR_LIGHTS; i ++ ) {
    getDirectionalLightInfo( directionalLights[ i ], directLight );
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  }
  #pragma unroll_loop_end
  #endif
#elif ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
`;

let installed = false;
/** Teach every built-in lit material about the cascades and the sky-matched fog. Runs once, before materials compile. */
export function installChunks() {
  if (installed) return; installed = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.shadowmap_pars_fragment += SUN_SHADOW;
  const key = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  if (!C.lights_fragment_begin.includes(key)) console.error('[env] three.js light chunk changed: cascaded shadows disabled');
  C.lights_fragment_begin = C.lights_fragment_begin.replace(key, DIR_BLOCK);
  // The lamps only reach a few metres: most pixels are out of range of all of them and need not work out what they would reflect.
  { const at = C.lights_fragment_begin.indexOf('getPointLightInfo('), call = C.lights_fragment_begin.indexOf('RE_Direct( directLight', at); if (at < 0 || call < 0) console.error('[env] three.js light chunk changed: lamps cost more than they should'); else C.lights_fragment_begin = C.lights_fragment_begin.slice(0, call) + 'if ( directLight.visible ) ' + C.lights_fragment_begin.slice(call); }
  C.fog_pars_vertex = `#ifdef USE_FOG\n varying float vFogDepth; varying vec4 vEnvFog;\n#endif`;
  C.fog_vertex = `#ifdef USE_FOG\n vFogDepth = - mvPosition.z; vEnvFog = vec4( mvPosition.xyz * mat3( viewMatrix ), - dot( viewMatrix[ 1 ].xyz, viewMatrix[ 3 ].xyz ) );\n#endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec4 vEnvFog;\n #ifdef FOG_EXP2\n uniform float fogDensity;\n #else\n uniform float fogNear; uniform float fogFar;\n #endif\n${ATMOS}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG\n #ifdef FOG_EXP2\n { vec4 ef = envFogAt( vEnvFog.xyz, vEnvFog.w, fogDensity ); ef.a = mix( ef.a, 1.0, envWall( length( vEnvFog.xyz ), fogColor.r ) ); gl_FragColor.rgb = mix( min( gl_FragColor.rgb, vec3( 40.0 ) ), ef.rgb, ef.a ); }\n #else\n gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) );\n #endif\n#endif`;
}
