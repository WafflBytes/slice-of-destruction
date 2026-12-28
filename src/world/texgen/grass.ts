/**
 * Real blades around the camera. Instances are tufts on a grid that wraps around the viewer; the vertex shader reads the town
 * plan and the tyre-mark map, so there is no CPU work and grass lies flat where a car has been.
 */
import * as THREE from 'three';
import { TOWN_D, TOWN_W, HOUSE_SETBACK } from '../layout.ts';
import { LAYOUT_GLSL } from './groundGlsl.ts';
import { MAP_X, MAP_Z } from './marks.ts';

export interface ScatterUniforms { uLots: THREE.IUniform; uMacro: THREE.IUniform; uMarks: THREE.IUniform; uCam: { value: THREE.Vector3 }; uFwd: { value: THREE.Vector2 }; uTime: { value: number }; uWind: { value: number } }

const PARS = (n: number, sp: number) => /* glsl */`
uniform sampler2D uMarks; uniform sampler2D uStain; uniform vec3 uCam; uniform vec2 uFwd; uniform float uTime; uniform float uWind; varying vec3 vCol; varying float vT;
const int GN = ${n}; const float GS = ${sp.toFixed(4)};
${LAYOUT_GLSL}
vec3 gPos; vec3 gNrm;
bool cellAt(out vec2 cell, out float fade){ int id = gl_InstanceID; cell = floor(uCam.xz/GS) + vec2(float(id % GN), float(id / GN)) - float(GN/2); vec2 c = (cell + .5)*GS - uCam.xz; float R = float(GN)*GS*.5, d = length(c); fade = 1.0 - S(R*.72, R*.98, d); return fade > .01 && dot(c, uFwd) > -1.6 - uCam.y*.7; }
float marksAt(vec2 p){ return textureLod(uMarks, p/vec2(${(MAP_X * 2).toFixed(2)},${(MAP_Z * 2).toFixed(2)}) + .5, 0.0).r; }
/* blown open: no turf, no leaves */
bool crater(vec2 p){ return textureLod(uStain, p/vec2(${(MAP_X * 2).toFixed(2)},${(MAP_Z * 2).toFixed(2)}) + .5, 0.0).a > .24; }
bool underHouse(Lay L){ return L.id >= 0 && L.use < .5 && sdBox(L.l - vec2(L.t1.y, ${HOUSE_SETBACK.toFixed(2)}), L.t1.zw*.5) < .06; }
/* the low porch and its steps stand on the lawn in front of the door */
bool underPorch(Lay L){ vec2 q = L.l - L.t0.zw; return L.id >= 0 && L.use < .5 && abs(q.x) < 1.1 && q.y > -.1 && q.y < max(1.85, L.t1.w*.5 + 2.70 - L.t0.w); }
`;

const BLADES = (near: boolean) => /* glsl */`
{ vec2 cell; float fade; gPos = vec3(0.0, -20.0, 0.0); gNrm = vec3(0,1,0); vCol = vec3(0); vT = position.z;
  if (cellAt(cell, fade)) {
    vec2 a = h22(cell + 17.3), r = h22(cell*1.31 + position.x*vec2(7.13, 3.71)), r2 = h22(cell*.77 + position.x*vec2(2.91, 9.17) + 40.0);
    vec2 b = (cell + .5 + (a - .5)*.7 + (r - .5)*1.35)*GS; Lay L = plan(b); float H = hard(L);
    if (H > .03 && !underHouse(L) && !underPorch(L) && r2.x < fade*1.4 && !crater(b)) {
      float w, dry; vec3 lc = lawn(b, L, w, dry); float d = distance(b, uCam.xz); float mk = marksAt(b), fl = S(.04,.30,mk);
      float h = mix(${near ? '.040 + .045*r2.y' : '.055 + .04*r2.y'}, .15 + .24*r2.y*r2.y, w); h *= 1.0 + .75*S(.20,.05,H)*r2.x; h *= mix(1.0, .62, dry*(1.0-w)); h *= fade*S(0.0, .22, fade - r2.x*.715); /* every blade grows from nothing: no popping at the rim */ h *= 1.0 - .78*fl; if (mk > .55 && r2.x < .8) h *= .15;
      float ang = r.y*6.283 + cell.x; vec2 lean = vec2(cos(ang), sin(ang))*(.25 + .55*r2.x + .8*fl); float g = sin(uTime*1.4 + b.x*.55 + b.y*.4) + .5*sin(uTime*3.1 + b.x*1.9 - b.y*1.3); lean += vec2(.74,.67)*uWind*(.10 + .11*g)*(1.0 + 1.2*w)*(1.0 - fl);
      vec2 tc = uCam.xz - b; vec2 rt = normalize(vec2(tc.y, -tc.x) + 1e-4); float tw = (r.x - .5)*2.0; rt = normalize(rt + vec2(-rt.y, rt.x)*tw); float wd = ${near ? '(.0030 + .0024*r2.y)' : '(.0050 + .0030*r2.y)'}*(1.0 + d*${near ? '.075' : '.055'})*(1.0 + .5*w);
      float t = position.z; vec2 off = rt*position.y*wd*(1.0 - .25*t) + lean*h*t*t; float ky = L.road > 0.0 && L.road < .8 ? kerbY(L.road, kerbFull(L)) : 0.0;
      gPos = vec3(b.x + off.x, ky + h*t*(1.0 - .22*dot(lean,lean)), b.y + off.y); gNrm = normalize(vec3(lean.x*.45 + tw*rt.y*.2, 1.0, lean.y*.45 - tw*rt.x*.2));
      vec3 c = lc*(.80 + .45*r2.y); c = mix(c, vec3(.21,.165,.075), step(.93, r.x)*.8); c = mix(c, vec3(.10,.072,.045), S(.45,.75,mk)*.8); vCol = c*mix(.42, 1.32 + .25*w, t);
    }
  } }`;

const LITTER = /* glsl */`
{ vec2 cell; float fade; gPos = vec3(0.0, -20.0, 0.0); gNrm = vec3(0,1,0); vCol = vec3(0); vT = 1.0;
  if (cellAt(cell, fade)) {
    vec2 q = cell + vec2(uv.x*3.7, uv.x*1.9), a = h22(q + 5.1), b = h22(q*1.7 + 23.0), c = h22(q*.61 + 77.0); vec2 p = (cell + a*1.4 - .2)*GS; Lay L = plan(p); float H = hard(L); vec4 m = textureLod(uMacro, p/21.0, 0.0); float mk = marksAt(p);
    float gut = S(.7,.1,abs(L.road + .45))*step(L.road, .0) + .8*S(.35,.05,abs(H - .12)); float den = S(.50,.74,m.y)*.55 + .75*gut*S(.35,.6,m.x) + .03; bool inTown = max(abs(p.x) - ${(TOWN_W / 2).toFixed(2)}, abs(p.y) - ${(TOWN_D / 2).toFixed(2)}) < 0.0; if (L.road < -1.1) den *= .10; if (L.asph < 0.0 && L.road > 0.0) den *= .35;
    float lw, dry; bool flower = false; float sz = 0.0; vec3 col = vec3(0); float y = .006 + .010*c.x;
    if (b.x < den && !underHouse(L)) { sz = mix(.022, .048, b.y)*fade; float k = c.y; col = k < .34 ? vec3(.30,.115,.022) : k < .58 ? vec3(.38,.215,.03) : k < .78 ? vec3(.17,.085,.035) : k < .92 ? vec3(.20,.19,.05) : vec3(.34,.055,.022); col *= .6 + .7*a.x; if (H > .04) y += .028 + .035*c.x; }
    else if (H > .08 && L.mulch > .2 && mk < .2 && !underHouse(L)) { float cl = S(.56,.70,m.z) + .5*S(.60,.75,m.x); if (b.x > 1.0 - .55*cl) { vec3 lc = lawn(p, L, lw, dry); flower = true; sz = (.011 + .006*b.y)*fade; y = mix(.055,.20,lw) + .025*c.x; col = c.y < .55 ? vec3(.78,.76,.68) : c.y < .93 ? vec3(.74,.50,.03) : vec3(.36,.22,.56); if (c.y >= .55 && c.y < .93) sz *= 1.25; } }
    if (sz > 0.0 && !crater(p)) { float an = c.x*6.283, ca = cos(an), sa = sin(an); vec3 v = position; if (flower) v = vec3(v.x*1.25, abs(v.y)*.25, v.z*.95); v = vec3(ca*v.x + sa*v.z, v.y, ca*v.z - sa*v.x); float tl = flower ? .35*(a.y - .5) : .9*(a.y - .5); v.y += v.x*tl; vec3 n = vec3(ca*normal.x + sa*normal.z, normal.y, ca*normal.z - sa*normal.x); n = normalize(n + vec3(-tl*.8, 0, 0));
      float ky = L.road > 0.0 && L.road < .8 ? kerbY(L.road, kerbFull(L)) : 0.0; gPos = vec3(p.x, y + ky + max(0.0, .35*abs(tl)*sz), p.y) + v*sz; gNrm = n; vCol = col*(flower && length(position.xz) < .3 ? .75 : 1.0); }
  } }`;

function patch(m: THREE.MeshStandardMaterial, u: ScatterUniforms, n: number, sp: number, body: string, key: string, blade: boolean) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PARS(n, sp)).replace('#include <beginnormal_vertex>', body + '\nvec3 objectNormal = gNrm;').replace('#include <begin_vertex>', 'vec3 transformed = gPos;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCol; varying float vT;').replace('#include <map_fragment>', 'diffuseColor.rgb *= vCol;')
      // blades are lit like the lawn they stand in, whichever side is seen
      .replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\nreflectedLight.directDiffuse *= ${blade ? '1.0 + .35*vT' : '1.0'};${blade ? ' reflectedLight.indirectDiffuse *= mix(.55, 1.0, vT); reflectedLight.directSpecular *= .35; reflectedLight.indirectSpecular *= .4;' : ''}`);
  };
  m.customProgramCacheKey = () => 'ground_scatter_' + key;
}

export class Scatter {
  readonly group = new THREE.Group(); readonly materials: THREE.MeshStandardMaterial[] = []; blades = 0;
  /** density 1 = full. Fewer tufts on weaker machines. */
  constructor(readonly u: ScatterUniforms, density = 1) {
    const field = (name: string, n: number, sp: number, per: number, near: boolean) => {
      const pos = new Float32Array(per * 9); for (let i = 0; i < per; i++) pos.set([i, -1, 0, i, 1, 0, i, 0, 1], i * 9); this.add(name, pos, null, null, n, sp, BLADES(near), true); this.blades += n * n * per;
    };
    const k = Math.sqrt(density); field('near', Math.round(100 * k), 0.14 / k, 9, true); field('mid', Math.round(120 * k), 0.36 / k, 8, false); field('far', Math.round(96 * k), 0.9 / k, 10, false);
    // one leaf: a pointed, slightly cupped outline; three per instance
    const ring: [number, number][] = [[-1.15, 0], [-0.55, 0.42], [0.15, 0.55], [0.75, 0.32], [1.25, 0], [0.75, -0.32], [0.15, -0.55], [-0.55, -0.42]], lp: number[] = [], ln: number[] = [], lu: number[] = [];
    for (let c = 0; c < 3; c++) for (let i = 0; i < 8; i++) { const a = ring[i], b = ring[(i + 1) % 8]; for (const [x, z] of [[0, 0], b, a]) { lp.push(x, 0.55 * z * z + 0.12 * x * x, z); const nl = Math.hypot(-0.24 * x, 1, -1.1 * z); ln.push(-0.24 * x / nl, 1 / nl, -1.1 * z / nl); lu.push(c, 0); } }
    this.add('leaf', new Float32Array(lp), new Float32Array(ln), new Float32Array(lu), 64, 0.62, LITTER, false);
  }
  /** Share of the blades and leaves that is drawn, 0..1. Takes effect at once. */
  setAmount(k: number, far = true): void { this.group.children.forEach(o => { if (o.name === 'ground-far') o.visible = far; const g = (o as THREE.Mesh).geometry, n = g.getAttribute('position').count, per = o.name === 'ground-leaf' ? 24 : 3; g.setDrawRange(0, Math.max(1, Math.round(n / per * k)) * per); }); }
  private add(name: string, pos: Float32Array, nrm: Float32Array | null, uv: Float32Array | null, n: number, sp: number, body: string, blade: boolean) {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm ?? new Float32Array(pos.length), 3)); if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.instanceCount = n * n;
    const m = new THREE.MeshStandardMaterial({ roughness: blade ? 0.72 : 0.8, side: THREE.DoubleSide }); patch(m, this.u, n, sp, body, name + n, blade);
    const me = new THREE.Mesh(g, m); me.name = 'ground-' + name; me.frustumCulled = false; me.receiveShadow = true; me.matrixAutoUpdate = false; this.materials.push(m); this.group.add(me);
  }
}
