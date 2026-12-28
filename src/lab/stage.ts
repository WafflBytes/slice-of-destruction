import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { StructRenderer, type TexSet } from '../core/structRender.ts';
import type { Blueprint } from '../core/blueprint.ts';
import { placeholderTextures } from '../core/placeholderTextures.ts';

/**
 * A neutral lit stage for looking at things. URL params understood here:
 *   cam=x,y,z  tgt=x,y,z  fov=50  explode=0.3 (push pieces apart)  hide=<minY> (hide pieces whose centre is above this height)
 * Set window.__ready when the first frames are up (stage does it itself after start()).
 */
export function stage(q: URLSearchParams, tex: TexSet = placeholderTextures()) {
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(innerWidth, innerHeight); r.setPixelRatio(1);
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.15; document.body.appendChild(r.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fb4c4);
  scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.55;
  const sun = new THREE.DirectionalLight(0xffe2b8, 3.4); sun.position.set(18, 26, 22); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); const sc = sun.shadow.camera; sc.left = sc.bottom = -20; sc.right = sc.top = 20; sc.far = 90; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(80, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5d6b4a, roughness: 1 })); ground.receiveShadow = true; ground.position.y = -0.01; scene.add(ground);
  const v = (k: string, d: number[]) => new THREE.Vector3(...((q.get(k)?.split(',').map(Number) ?? d) as [number, number, number]));
  const cam = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 50), innerWidth / innerHeight, 0.05, 500); cam.position.copy(v('cam', [10, 7, 14])); const ctl = new OrbitControls(cam, r.domElement); ctl.target.copy(v('tgt', [0, 2, 0])); ctl.update();
  const sr = new StructRenderer(200000, tex); scene.add(sr.group);
  const explode = Number(q.get('explode') ?? 0), hide = Number(q.get('hide') ?? 1e9);
  /** Place a blueprint. palette: up to 16 hex colours, slot 0 = white. */
  const place = (bp: Blueprint, palette: number[], x = 0, z = 0, yaw = 0) => {
    const base = sr.alloc(bp.pieces.length), c = Math.cos(yaw), s = Math.sin(yaw);
    bp.pieces.forEach((p, i) => { const e = 1 + explode; const lx = p.c[0] * e, ly = p.c[1] * e, lz = p.c[2] * e; sr.set(base + i, x + c * lx + s * lz, ly, z - s * lx + c * lz, p.c[1] > hide ? 0 : 1, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)); });
    const h = sr.add(bp, base, sr.palette(palette), new THREE.Vector3(x, 0, z), false); h.damaged = true;
    for (const sl of bp.slabs) { const m = new THREE.Mesh(new THREE.BoxGeometry(sl.w, sl.h, sl.d), new THREE.MeshStandardMaterial({ color: 0xa9a59c, roughness: 0.95 })); m.position.set(x + c * sl.x + s * sl.z, sl.h / 2, z - s * sl.x + c * sl.z); m.rotation.y = yaw; m.receiveShadow = m.castShadow = true; scene.add(m); }
    const mass = bp.pieces.reduce((a, p) => a + p.mass, 0); console.log(`[lab] ${bp.name}: ${bp.pieces.length} pieces, ${bp.graph.bondA.length} bonds, ${mass.toFixed(0)} kg, ${((bp.opaque?.index.length ?? 0) / 3) | 0} opaque tris, ${((bp.foliage?.index.length ?? 0) / 3) | 0} foliage tris, size ${bp.max.map((m, i) => (m - bp.min[i]).toFixed(1)).join('x')}`);
    return h;
  };
  const start = (tick?: (dt: number, t: number) => void) => { let n = 0, last = performance.now(); r.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; tick?.(dt, now / 1000); ctl.update(); sr.flush(); r.render(scene, cam); if (++n === 4) (window as any).__ready = true; }); };
  addEventListener('resize', () => { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); r.setSize(innerWidth, innerHeight); });
  return { r, scene, cam, ctl, sun, sr, place, start, ground };
}
