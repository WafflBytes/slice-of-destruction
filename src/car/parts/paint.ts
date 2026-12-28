/** Vehicle materials. One "everything" material whose look comes from vertex attributes, plus glass that can crack and fall out. */
import * as THREE from 'three';
import { carAtlas, crackTexture } from './atlas.ts';

/** Emissive channels (Style.glow). */
export enum Glow { None, HeadL, HeadR, TailL, TailR, RevL, RevR, Sign, Amber, Count }

export interface CarUniforms { uPaint: { value: THREE.Color }; uGlow: { value: number[] }; uGrime: { value: number }; /** plaster dust settling on the bodywork, 0..1 */ uDust: { value: number } }

const NOISE = /* glsl */`
float cH(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float cN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(cH(i),cH(i+vec3(1,0,0)),f.x),mix(cH(i+vec3(0,1,0)),cH(i+vec3(1,1,0)),f.x),f.y),mix(mix(cH(i+vec3(0,0,1)),cH(i+vec3(1,0,1)),f.x),mix(cH(i+vec3(0,1,1)),cH(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

export function carMaterial(paint: number, grime = 0.35): THREE.MeshPhysicalMaterial & { car: CarUniforms } {
  const m = new THREE.MeshPhysicalMaterial({ map: carAtlas(), roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide }) as THREE.MeshPhysicalMaterial & { car: CarUniforms };
  m.shadowSide = THREE.DoubleSide;
  const u: CarUniforms = m.car = { uPaint: { value: new THREE.Color(paint) }, uGlow: { value: new Array(Glow.Count).fill(0) }, uGrime: { value: grime }, uDust: { value: 0 } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aCol; attribute vec4 aMat; attribute vec4 aDmg; varying vec3 vCol; varying vec4 vCm; varying vec2 vDg; varying vec3 vOb; varying float vUp; flat varying int vGl;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vCol = aCol.rgb; vCm = aMat; vDg = aDmg.xy; vOb = position; vUp = normal.y; vGl = int(aCol.a*255./16. + .5);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 uPaint; uniform float uGlow[${Glow.Count}]; uniform float uGrime; uniform float uDust; varying vec3 vCol; varying vec4 vCm; varying vec2 vDg; varying vec3 vOb; varying float vUp; flat varying int vGl;${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */`
      vec4 cTx = texture2D(map, vMapUv); vec3 cB = vCm.w > .9 ? uPaint : pow(vCol, vec3(2.2)); cB = mix(cB, cTx.rgb, cTx.a);
      float cR = vCm.x, cM = vCm.y, cC = vCm.z;
      if (vDg.x > .01) {
        float n = cN(vOb*vec3(9.,38.,9.))*.55 + cN(vOb*vec3(70.,90.,22.))*.3 + cN(vOb*vec3(5.))*.25; float s = vDg.x*1.25 + n - .95;
        float pr = smoothstep(.0,.05,s), ba = smoothstep(.12,.2,s); float hard = step(.1, vCm.z);
        cB = mix(cB, mix(vec3(.33,.31,.29), cB*.55, 1.-hard), pr*.85); cB = mix(cB, vec3(.3,.29,.285), ba*hard); cM = mix(cM, .85, ba*hard); cR = mix(cR, .42, max(pr*.7,ba)); cC *= 1.-pr;
      }
      { float d = clamp(vDg.y + uGrime*smoothstep(.62,.12,vOb.y)*.75, 0., 1.); if (d > .01) { float n = cN(vOb*13.)*.6 + cN(vOb*47.)*.4; d *= smoothstep(.75-d, 1.25-d*.6, n+.35); d = min(d,.9); cB = mix(cB, vec3(.17,.135,.1), d*.8); cR = mix(cR, .92, d); cC *= 1.-d*.9; } }
      if (uDust > .01) { float n = cN(vOb*vec3(7.,5.,3.))*.55 + cN(vOb*vec3(31.,19.,11.))*.3 + cN(vOb*90.)*.15; float d = uDust*(.45 + .55*clamp(vUp, 0., 1.)); d = smoothstep(.95 - d*.8, 1.35 - d*.55, n + d*.35)*.8; cB = mix(cB, vec3(.47,.42,.35), d); cR = mix(cR, .9, d); cC *= 1.-d*.9; cM *= 1.-d; }
      if (!gl_FrontFacing) { cB = vec3(.02,.019,.018); cR = .85; cM = 0.; cC = 0.; }
      diffuseColor.rgb = cB;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cM;')
      .replace('#include <emissivemap_fragment>', 'if (gl_FrontFacing) totalEmissiveRadiance += cB * uGlow[vGl];')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat = cC;');
  };
  m.customProgramCacheKey = () => 'car-paint-2'; return m;
}

/** Glass attributes: aCol = tint rgb; aMat.x = distance to the frame / 0.25 m, .y = damage (0 fine, up to .95 cracked, 1 gone), .z = opacity, .w = lens (ribbed, clearer). */
export function glassMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ map: crackTexture(), roughness: 0.03, metalness: 0, ior: 1.52, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, premultipliedAlpha: true, envMapIntensity: 1.25 });
  m.forceSinglePass = true;
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aCol; attribute vec4 aMat; varying vec3 vCol; varying vec4 vCm; varying vec3 vOb;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vCol = aCol.rgb; vCm = aMat; vOb = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n varying vec3 vCol; varying vec4 vCm; varying vec3 vOb;${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */`
      float gD = vCm.x*.25, gK = vCm.y; vec4 gT = texture2D(map, vMapUv);
      if (gK > .97) { float j = .006 + .075*pow(cN(vec3(vMapUv*17., 3.)), 1.6) + .03*step(.62, cN(vec3(vMapUv*7., 9.))); if (gD > j) discard; }
      float gC = 0., gF = 0.; if (gK > .02) { gC = gT.r * smoothstep(.0,.35,gK); gF = gT.g * smoothstep(.25,.8,gK) + .28*smoothstep(.5,.95,gK)*cN(vec3(vMapUv*60.,1.)); }
      diffuseColor.rgb = mix(pow(vCol, vec3(2.2)), vec3(.78,.84,.83), clamp(gC + gF*.7, 0., 1.)); diffuseColor.a = clamp(vCm.z + gC*.85 + gF*.5, 0., .97);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(.03, .5, clamp(gC*.6 + gF, 0., 1.));')
      .replace('#include <opaque_fragment>', 'vec3 gS = outgoingLight - totalDiffuse; float gA = diffuseColor.a; gl_FragColor = vec4(totalDiffuse*gA + gS, clamp(gA + max(gS.r, max(gS.g, gS.b))*.45, 0., 1.));')
      .replace('#include <premultiplied_alpha_fragment>', '');
  };
  m.customProgramCacheKey = () => 'car-glass-1'; return m;
}
