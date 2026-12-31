/**
 * The ground of the whole town and everything around it. Physically flat (y = 0); all variety is painted by one shader that
 * evaluates the town plan (texgen/groundGlsl.ts) per pixel, so roads, markings, kerbs, drives and paths are sharp at any distance.
 * Tyre marks and stains accumulate in two maps (texgen/marks.ts), grass and leaves are instanced (texgen/grass.ts).
 */
import * as THREE from 'three';
import { Rng } from '../core/math.ts';
import { BLOCK_D, BLOCK_W, BOUNDS, COLS, CORRIDOR, HOUSE_SETBACK, ROWS, TOWN_D, TOWN_W, colX, lots, rowZ } from './layout.ts';
import { bakeLayers, bakeNoise } from './texgen/bake.ts';
import { Scatter, type ScatterUniforms } from './texgen/grass.ts';
import { FILLET, HR, LAYOUT_GLSL, OUT_R, PZ, X1, Z1, surface } from './texgen/groundGlsl.ts';
import { PIZZERIA } from './layout.ts';
import { GROUND_LAYERS } from './texgen/groundLayers.ts';
import { GROUND_PARS } from './texgen/groundShader.ts';
import { Horizon } from './texgen/horizon.ts';
import { MAP_X, MAP_Z, Marks } from './texgen/marks.ts';
import { buildTextures } from './textures.ts';

export interface GroundOptions { /** 0..1.5 amount of 3D grass, default 1 */ grass?: number }

export class Ground {
  readonly group = new THREE.Group(); readonly materials: THREE.Material[] = [];
  /** The ground in use: src/game/slabs.ts borrows its concrete and paints craters into it. */ static live: Ground | null = null;
  /** 0 = calm, 1 = light breeze (default), 2 = windy. */ wind = 1;
  private marks: Marks; private scatter: Scatter; private lotData: Float32Array; private lotTex: THREE.DataTexture; private u: ScatterUniforms & Record<string, THREE.IUniform>; private horizon: Horizon; private kerbs: { mesh: THREE.Mesh; geo: THREE.BufferGeometry[] }[] = []; private fwd = new THREE.Vector3(); private last = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer, opt: GroundOptions = {}) {
    const n = lots.length, R = new Rng(90210); this.lotData = new Float32Array(n * 2 * 4); const USE = { house: 0, pizzeria: 1, gas: 2, park: 3 };
    lots.forEach((l, i) => { if (l.id !== i) throw new Error('ground: lot ids must be consecutive'); this.lotData.set([USE[l.use], R.next(), -2.4, HOUSE_SETBACK + 2.5], i * 4); this.lotData.set([-4.6, -2.4, 12, 9], (n + i) * 4); });
    this.lotTex = new THREE.DataTexture(this.lotData, n, 2, THREE.RGBAFormat, THREE.FloatType); this.lotTex.needsUpdate = true;
    const tex = buildTextures(renderer), det = bakeLayers(renderer, GROUND_LAYERS), noise = bakeNoise(renderer); this.marks = new Marks(renderer); this.marks.flush();
    this.u = { uLots: { value: this.lotTex }, uMacro: { value: noise.texture }, uMarks: { value: this.marks.marks.texture }, uStain: { value: this.marks.stains.texture }, uGA: { value: det.albedo }, uGN: { value: det.nrm }, uDecal: { value: decal() }, uCam: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector2(0, 1) }, uTime: { value: 0 }, uWind: { value: 1 } }; Ground.live = this;

    const g = new THREE.PlaneGeometry(BOUNDS.x * 2, BOUNDS.z * 2, 8, 8).rotateX(-Math.PI / 2), flat = this.lit('flat'), plane = new THREE.Mesh(g, flat); plane.name = 'ground'; plane.receiveShadow = true; plane.matrixAutoUpdate = false; this.group.add(plane);
    const km = this.lit('kerb'); for (const k of kerbGeometry()) { const kerb = new THREE.Mesh(k[0], km); this.kerbs.push({ mesh: kerb, geo: k }); kerb.name = 'kerbs'; kerb.receiveShadow = true; kerb.matrixAutoUpdate = false; this.group.add(kerb); }
    // The most expensive surface of all goes last, so that nothing is worked out for ground behind houses, cars and grass.
    plane.renderOrder = 900; for (const k of this.kerbs) k.mesh.renderOrder = 890;
    this.scatter = new Scatter(this.u, opt.grass ?? 1); if ((opt.grass ?? 1) > 0) this.group.add(this.scatter.group); this.materials.push(...this.scatter.materials);
    const h = this.horizon = new Horizon(renderer, tex, this.lit('hill'), this.u.uTime, this.u.uWind); this.group.add(h.group); this.materials.push(...h.materials);
  }

  /** The ground shader on a standard material. kerb: lifts the strip in the vertex shader. hill: farmland beyond the town. */
  private lit(kind: 'flat' | 'kerb' | 'hill'): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ roughness: 1 }); m.name = 'ground-' + kind;
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vGw;${kind === 'kerb' ? '\nattribute float aK; uniform sampler2D uStain;' + LAYOUT_GLSL : ''}`)
        .replace('#include <begin_vertex>', kind === 'kerb' ? 'vec3 transformed = position; if (aK > .5) transformed.y = kerbY(position.y, 1.0); else { Lay L = plan(position.xz); transformed.y = kerbY(L.road, kerbFull(L)); } { float cr = textureLod(uStain, position.xz/vec2(' + `${(MAP_X * 2).toFixed(2)},${(MAP_Z * 2).toFixed(2)}` + ') + .5, 0.0).a + .3*(fract(sin(dot(floor(position.xz/.3), vec2(12.9898,78.233)))*43758.5453) - .5); transformed.y *= 1.0 - S(.34, .44, cr); } transformed.y += .0015; vGw = transformed;' : 'vec3 transformed = position; vGw = transformed;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + (kind === 'hill' ? '#define HILL\n' : '') + GROUND_PARS + (kind === 'hill' ? HILL : ''))
        .replace('#include <map_fragment>', (kind === 'hill' ? 'hillSurface();' : 'groundSurface();') + ' diffuseColor.rgb = gCol;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gR, .05, 1.0);')
        .replace('#include <normal_fragment_maps>', kind === 'flat' ? 'normal = normalize((viewMatrix*vec4(gNm.x, sqrt(max(.05, 1.0 - dot(gNm,gNm))), gNm.y, 0.0)).xyz);'
          : `{ vec3 gn = ${kind === 'kerb' ? 'normalize(cross(dFdy(vGw), dFdx(vGw))); if (gn.y < 0.0) gn = -gn;' : 'normalize((vec4(normalize(vNormal), 0.0)*viewMatrix).xyz);'} normal = normalize((viewMatrix*vec4(normalize(gn + vec3(gNm.x, 0.0, gNm.y)), 0.0)).xyz); }`)
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAo; reflectedLight.indirectSpecular *= gAo*gAo; reflectedLight.directDiffuse *= mix(1.0, gAo, .35);');
    };
    m.customProgramCacheKey = () => 'ground_' + kind; this.materials.push(m); return m;
  }

  /**
   * Fit the front walk and planting bed to the house that was built. All in lot-local metres (front = +Z): door position, the x where
   * the walk meets the sidewalk (default: the gap the garden fences leave), and the footprint (centred at footX, HOUSE_SETBACK).
   */
  setHouse(lotId: number, doorX: number, doorZ: number, w: number, d: number, gateX = -4.6, footX = -2.4) {
    const i = lotId * 4, j = (lots.length + lotId) * 4; this.lotData[i + 2] = doorX; this.lotData[i + 3] = doorZ; this.lotData.set([gateX, footX, w, d], j); this.lotTex.needsUpdate = true;
  }

  /** Tyre marks: rubber on hard ground, flattened then torn turf on grass. strength 0..1; below ~0.45 grass is only pressed flat. */
  skid(id: number, x: number, z: number, dirX: number, dirZ: number, width: number, strength: number): void { this.marks.skid(id, x, z, dirX, dirZ, width, strength); }
  skidEnd(id: number): void { this.marks.skidEnd(id); }
  /** 'crater' breaks the surface open: soil inside about 0.7 r, loose slabs of paving around it, kerbs gone, no grass. */
  stain(x: number, z: number, r: number, kind: 'scorch' | 'dust' | 'water' | 'crater'): void { this.marks.stain(x, z, r, kind === 'scorch' ? 0 : kind === 'dust' ? 1 : kind === 'water' ? 2 : 3); }
  /** Textures of the paving, for things that must match it. */
  get detail(): Record<string, THREE.IUniform> { const { uGA, uGN, uMacro, uStain } = this.u; return { uGA, uGN, uMacro, uStain }; }
  /** Picture quality: grass, kerb profile and the trees around the town. */
  setQuality(q: 0 | 1 | 2): void { if (this.marks.setFine(q === 2)) this.u.uMarks.value = this.marks.marks.texture; this.scatter.setAmount([0.35, 0.65, 1][q], q > 0); this.horizon.setThin(q === 0); for (const k of this.kerbs) k.mesh.geometry = k.geo[q ? 0 : 1]; }
  /** Forget all marks (new game). */
  clearMarks(): void { this.marks.clear(); }
  surfaceAt(x: number, z: number): 'asphalt' | 'concrete' | 'grass' { return surface(x, z, this.lotData); }

  /** Call once per frame before rendering. The viewing direction is taken from the last camera movement unless `dir` is given. */
  update(dt: number, cam: THREE.Vector3, dir?: THREE.Vector3): void {
    this.u.uTime.value += dt; this.u.uWind.value = this.wind; this.u.uCam.value.copy(cam); if (dir) { const l = Math.hypot(dir.x, dir.z); if (l > 0.15) this.u.uFwd.value.set(dir.x / l, dir.z / l); else this.u.uFwd.value.set(0, 0); } else this.u.uFwd.value.set(0, 0);
    this.last.copy(cam); this.marks.flush(dt);
  }
  get blades() { return this.scatter.blades; }
}

/** Farmland beyond the bounds: a patchwork of fields with hedge-dark borders, meadow close by, haze is left to the environment. */
const HILL = /* glsl */`
void hillSurface(){
  vec2 p = vGw.xz; gDx = dFdx(p); gDy = dFdy(p); float e = length(max(abs(p) - vec2(${BOUNDS.x.toFixed(2)},${BOUNDS.z.toFixed(2)}), 0.0)); Lay L; L.id = -1; L.use = -1.0; L.l = vec2(1e3); L.t0 = vec4(0); float w, dry; vec3 c = lawn(p, L, w, dry); vec4 M = texture(uMacro, p/47.0), M2 = texture(uMacro, p/9.3 + .31), F0 = texture(uMacro, p/900.0);
  tx(2.0, p/.83, 1.0/.83); vec4 a1 = tA, n1 = tN; tx(2.0, vec2(p.x*.8 + p.y*.6, p.y*.8 - p.x*.6)/1.27 + .4, 1.0/1.27); float mx = S(.4,.6,M2.x); tA = mix(a1,tA,mx); tN = mix(n1,tN,mx); vec3 g = tA.rgb/vec3(.195,.270,.078); gCol = vec3(.1); gNm = vec2(0); gR = .88; gAo = 1.0; lay(c*g, 1.0, .62); gR = .90;
  float soil = S(.45,.75, M2.y + .25*S(.2,1.2,e)*S(4.5,2.5,e) - .1); tx(3.0, p/2.0, .5); lay(tA.rgb, soil*S(6.,3.,e), 1.0);
  float k = S(16.0, 44.0, e); if (k > 0.0) {
    vec2 q = (p + 38.0*(texture(uMacro, p/620.0).rb - .5))/vec2(118.0, 92.0), i = floor(q), f = q - i; float a = 9.0, b = 9.0; vec2 id = vec2(0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x,y); vec2 r = o + .5 + (h22(i + o) - .5)*.75 - f; float d = max(abs(r.x), abs(r.y))*.65 + length(r)*.35; if (d < a) { b = a; a = d; id = i + o; } else if (d < b) b = d; }
    float h = h21(id + 3.1), h2 = h21(id + 8.7); vec3 fc = h < .30 ? vec3(.44,.36,.15) : h < .52 ? vec3(.115,.165,.045) : h < .70 ? vec3(.20,.21,.065) : h < .84 ? vec3(.20,.145,.085) : vec3(.36,.33,.10); fc *= .8 + .4*h2; float an = floor(h2*4.0)*.785 + .3; float st = p.x*cos(an) + p.y*sin(an); float px = length(gDx) + length(gDy);
    fc *= 1.0 + (h < .30 || h > .70 ? .16 : .05)*sin(st*2.4)*S(1.3,.3,px); fc *= 1.0 + .07*sin(st*.42) ; fc *= .84 + .32*M.x; float bd = b - a; fc = mix(vec3(.055,.075,.022), fc, S(.012,.05,bd)); vec3 gl = mix(vec3(1.0), g, .8); gCol = mix(gCol, fc*gl, k); }
}
`;

/** A thin strip along every road edge; the vertex shader gives it the kerb profile. aK = 1: free-standing kerb, y = distance across. */
/** Cut into stretches that share their vertices, so that the camera frustum can skip most of them. */
function kerbGeometry(): THREE.BufferGeometry[][] {
  const CUT = 60, FEW = [0, 2, 4, 6, 10], parts: number[][] = [], rough: number[][] = []; const D = [0, 0.012, 0.026, 0.08, 0.13, 0.17, 0.25, 0.36, 0.5, 0.62, 0.76], P: number[] = [], K: number[] = [];
  /** Closed rounded rectangle, walked so that `out` points away from the road. */
  const loop = (cx: number, cz: number, hw: number, hd: number, r: number, out: 1 | -1, free: boolean) => {
    const pts: [number, number, number, number][] = []; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, Math.PI / 2], [-1, -1, Math.PI], [1, -1, Math.PI * 1.5]]) for (let i = 0; i <= 14; i++) { const a = a0 + i / 14 * Math.PI / 2; pts.push([cx + sx * (hw - r) + Math.cos(a) * r, cz + sz * (hd - r) + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
    const full: typeof pts = []; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = l > 1 ? Math.ceil(l / 0.45) : 1; for (let k = 0; k < n; k++) { const t = k / n; full.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2], p[3]]); } });
    const b0 = P.length / 3, m = D.length, n = full.length; for (const [x, z, nx, nz] of full) for (const d of D) { P.push(x + nx * d * out, free ? d : 0, z + nz * d * out); K.push(free ? 1 : 0); }
    for (let i = 0; i < n; i++) { if (i % CUT === 0) { parts.push([]); rough.push([]); } for (const [I, J] of [[parts, D.map((_, j) => j)], [rough, FEW]]) for (let e = 0; e + 1 < J.length; e++) { const a = b0 + i * m, b = b0 + ((i + 1) % n) * m, p = J[e] as number, q = J[e + 1] as number, L = I[I.length - 1] as number[]; if (out > 0) L.push(a + p, b + p, a + q, b + p, b + q, a + q); else L.push(a + p, a + q, b + p, b + p, a + q, b + q); } }
  };
  const hw = BLOCK_W / 2 + CORRIDOR - HR, hd = BLOCK_D / 2 + CORRIDOR - HR; for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) loop(colX(c), rowZ(r), hw, hd, FILLET, -1, false); loop(0, 0, X1 + HR, Z1 + HR, OUT_R, 1, false);
  loop(PIZZERIA.x + PZ.isl[0], PIZZERIA.z + PZ.isl[1], PZ.isl[2], PZ.isl[3], 1.4, -1, true);
  const at = new THREE.Float32BufferAttribute(P, 3), up = new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3), k = new THREE.Float32BufferAttribute(K, 1); void TOWN_D; void TOWN_W;
  const make = (I: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', at); g.setAttribute('normal', up); g.setAttribute('aK', k); g.setIndex(I); const box = new THREE.Box3(), v = new THREE.Vector3(); for (const i of I) box.expandByPoint(v.fromBufferAttribute(at, i)); g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 1; return g; };
  return parts.map((I, i) => [make(I), make(rough[i])]);
}

/** Road lettering in front of the delivery bay; read from behind the car (up = direction of travel). */
function decal(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d')!; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#f2efe6'; x.strokeStyle = '#f2efe6';
  const t = (s: string, y: number, h: number, w: number) => { x.save(); x.translate(256, y); x.font = '900 100px "Arial Narrow", Arial, sans-serif'; const m = x.measureText(s).width; x.scale(w / m, h / 72); x.fillText(s, 0, 4); x.restore(); };
  t('DELIVERY', 420, 120, 470); // a slice, tip down
  x.lineWidth = 17; x.lineJoin = 'round'; x.beginPath(); x.moveTo(256, 322); x.lineTo(122, 92); x.quadraticCurveTo(256, 28, 390, 92); x.closePath(); x.stroke(); x.lineWidth = 13; x.beginPath(); x.moveTo(146, 134); x.quadraticCurveTo(256, 80, 366, 134); x.stroke(); for (const [a, b, r] of [[218, 160, 25], [300, 176, 24], [254, 240, 21]]) { x.beginPath(); x.arc(a, b, r, 0, 6.3); x.fill(); }
  const tx = new THREE.CanvasTexture(c); tx.premultiplyAlpha = true; tx.colorSpace = THREE.NoColorSpace; tx.anisotropy = 8; return tx;
}
