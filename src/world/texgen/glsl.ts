/** Shared GLSL for the texture bakers. Every noise is periodic, so all layers tile seamlessly. */
export const NOISE_GLSL = /* glsl */`
uniform highp sampler2D uRnd;
#define PI 3.14159265
#define S(a,b,x) smoothstep(a,b,x)
#define sat(x) clamp(x,0.0,1.0)
#define v2(x) vec2(x)
vec4 rnd(vec2 c, vec2 per, float s){ c = mod(c, per); return texelFetch(uRnd, (ivec2(c) + ivec2(int(s)*37, int(s)*91)) & 255, 0); }
float vn(vec2 p, vec2 per, float s){ vec2 i = floor(p), f = p - i; f = f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(rnd(i,per,s).x, rnd(i+vec2(1,0),per,s).x, f.x), mix(rnd(i+vec2(0,1),per,s).x, rnd(i+vec2(1,1),per,s).x, f.x), f.y); }
float gn(vec2 p, vec2 per, float s){ vec2 i = floor(p), f = p - i, u = f*f*f*(f*(f*6.0-15.0)+10.0);
  float a = dot(rnd(i,per,s).xy*2.0-1.0, f), b = dot(rnd(i+vec2(1,0),per,s).xy*2.0-1.0, f-vec2(1,0));
  float c = dot(rnd(i+vec2(0,1),per,s).xy*2.0-1.0, f-vec2(0,1)), d = dot(rnd(i+vec2(1,1),per,s).xy*2.0-1.0, f-vec2(1,1));
  return 1.9*mix(mix(a,b,u.x), mix(c,d,u.x), u.y); }
/** periodic gradient noise at integer frequency per; about -1..1 */
float g1(vec2 uv, vec2 per, float s){ return gn(uv*per, per, s); }
float fbm(vec2 uv, vec2 per, int oct, float s){ float a = 0.55, r = 0.0; for (int i = 0; i < oct; i++){ r += a*gn(uv*per, per, s + float(i)); per *= 2.0; a *= 0.5; } return r; }
float ridge(vec2 uv, vec2 per, int oct, float s){ float a = 0.55, r = 0.0; for (int i = 0; i < oct; i++){ r += a*(1.0 - 2.0*abs(gn(uv*per, per, s + float(i)))); per *= 2.0; a *= 0.5; } return r; }
/** x = F1, y = F2, zw = cell of the nearest point */
vec4 voro(vec2 uv, vec2 per, float s, float jit){ vec2 p = uv*per, i = floor(p), f = p - i; float a = 9.0, b = 9.0; vec2 id = vec2(0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 o = vec2(x,y); vec2 q = o + 0.5 + (rnd(i+o,per,s).xy - 0.5)*jit - f; float d = dot(q,q); if (d < a){ b = a; a = d; id = mod(i+o,per); } else if (d < b) b = d; }
  return vec4(sqrt(a), sqrt(b), id); }
/** x = exact distance to the cell border (cell units), y = F1, zw = cell */
vec4 voroB(vec2 uv, vec2 per, float s, float jit){ vec2 p = uv*per, i = floor(p), f = p - i; float a = 9.0; vec2 mo = vec2(0), mr = vec2(0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 o = vec2(x,y); vec2 q = o + 0.5 + (rnd(i+o,per,s).xy - 0.5)*jit - f; float d = dot(q,q); if (d < a){ a = d; mr = q; mo = o; } }
  float b = 9.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++){ vec2 o = mo + vec2(x,y); vec2 q = o + 0.5 + (rnd(i+o,per,s).xy - 0.5)*jit - f; vec2 e = q - mr; if (dot(e,e) > 1e-5) b = min(b, dot(0.5*(mr+q), normalize(e))); }
  return vec4(b, sqrt(a), mod(i+mo,per)); }
float box(vec2 p, vec2 b, float r){ vec2 d = abs(p) - b + r; return length(max(d,0.0)) + min(max(d.x,d.y),0.0) - r; }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c,s,-s,c); }
`;

/** Full-screen triangle. */
export const FS_VERT = /* glsl */`in vec3 position; out vec2 vUv; void main(){ vUv = position.xy*0.5+0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Wraps a layer body. One packed RGBA32F output: x = height in mm, y = roughness + ao, z = sRGB colour, w = alpha.
 * A single output matters: ANGLE precompiles shaders for one colour attachment only and would rebuild MRT shaders serially on first draw.
 */
export const surfFrag = (body: string, canvas: boolean) => /* glsl */`
precision highp float; precision highp int;
in vec2 vUv; layout(location=0) out vec4 oA;
${NOISE_GLSL}
${canvas ? 'uniform sampler2D uCa; uniform sampler2D uCb;' : ''}
void main(){ vec2 uv = vUv; vec3 col = vec3(0.8); float h = 0.0, r = 0.8, ao = 1.0, al = 1.0;
${body}
  uvec3 cq_ = uvec3(clamp(col, 0.0, 1.0)*255.0 + rnd(gl_FragCoord.xy, v2(256.), 77.).x); cq_ = min(cq_, 255u); oA = vec4(h, floor(clamp(r, 0.03, 1.0)*4095.0) + sat(ao)*0.999, float(cq_.x << 16 | cq_.y << 8 | cq_.z), sat(al)); }
`;
