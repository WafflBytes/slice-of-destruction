/**
 * Car viewer. ?v=delivery|0..4|all  &dent=n (n scripted hits)  &view=front|rear|side|34|top  &light=1  &color=hex  &bench=1  &sun=x,y,z
 * window.lab = { car, hit(i), repair() } for tools/shot.mjs --then
 */
import * as THREE from 'three';
import { stage } from './stage.ts';
import { buildDeliveryCar, buildTrafficCar, type CarModel, TRAFFIC_VARIANTS } from '../car/carModel.ts';
import type { V3 } from '../core/math.ts';

const VIEW: Record<string, string> = { front: '0.7,0.9,5', rear: '-1.2,1.6,-5', side: '5.4,0.9,0.1', '34': '3.4,1.6,4.2', top: '0.5,6,1.5' };
const COL = [0x3b566e, 0x4a4d50, 0x8a2f24, 0xd3b24a, 0xe6e4dd];
/** a plausible bad day: front corner, wall, side swipe, reverse into a tree, roof hit... */
export const HITS: [V3, V3, number][] = [[[0.5, 0.5, 1.98], [-0.2, 0, -1], 0.16], [[-0.5, 0.65, 1.95], [0.1, 0, -1], 0.2], [[0, 0.7, 1.95], [0, 0, -1], 0.28], [[0.84, 0.7, 0.4], [-1, 0, 0], 0.2], [[-0.84, 0.6, -0.4], [1, 0, -0.2], 0.24], [[-0.4, 0.6, -1.9], [0, 0, 1], 0.25], [[0.5, 0.75, -1.88], [0, 0.1, 1], 0.22], [[0.2, 1.75, -0.1], [0, -0.4, -1], 0.25], [[-0.2, 1.38, 0.1], [0, -1, 0], 0.24], [[0.6, 0.8, 1.7], [-0.4, -0.3, -1], 0.3], [[0.3, 0.45, 1.8], [0, 0, -1], 0.35], [[0.84, 0.8, 0.2], [-1, 0, 0], 0.4]];

export default (q: URLSearchParams) => {
  if (!q.get('cam')) q.set('cam', VIEW[q.get('view') ?? '34'] ?? VIEW['34']); if (!q.get('tgt')) q.set('tgt', '0,0.75,0'); if (!q.get('fov')) q.set('fov', '34');
  const s = stage(q), v = q.get('v') ?? 'delivery'; let car: CarModel; const t0 = performance.now(); if (q.get('sun')) s.sun.position.set(...(q.get('sun')!.split(',').map(Number) as V3));
  const make = (i: number, x: number, z: number, yaw = 0) => { const c = buildTrafficCar(i, q.get('color') ? parseInt(q.get('color')!, 16) : COL[i]); c.group.position.set(x, 0, z); c.group.rotation.y = yaw; s.scene.add(c.group); return c; };
  if (v === 'all') { car = buildDeliveryCar(); s.scene.add(car.group); for (let i = 0; i < TRAFFIC_VARIANTS; i++) make(i, (i + 1) * 2.6 * (i % 2 ? 1 : -1) / 1.35, 0); }
  else if (v === 'delivery') { car = buildDeliveryCar(); s.scene.add(car.group); } else car = make(Number(v), 0, 0);
  const tris = (o: THREE.Object3D) => { let n = 0; o.traverse(m => { const g = (m as THREE.Mesh).geometry; if (g) n += g.index!.count / 3; }); return n; }; console.log(`[lab] built in ${(performance.now() - t0).toFixed(0)} ms, ${tris(car.group)} tris, L ${car.spec.length.toFixed(2)} W ${car.spec.width.toFixed(2)} H ${car.spec.height}, hull pts ${car.spec.hulls.map(h => h.length)}`);
  const bits: { m: THREE.Object3D }[] = []; const hit = (i: number) => { const [p, d, k] = HITS[i % HITS.length]; const t = performance.now(); car.dent(p, d, k); const ms = performance.now() - t; for (const l of car.takeLoose()) { console.log(`[lab] loose ${l.name} half ${l.half.map(x => x.toFixed(2))} mass ${l.mass}`); l.mesh.position.add(new THREE.Vector3(Math.sign(l.mesh.position.x) * 1.4, 0, l.mesh.position.z > 0 ? 1.1 : -1.1)); l.mesh.position.y = Math.min(l.half[1] + 0.02, l.mesh.position.y); s.scene.add(l.mesh); bits.push({ m: l.mesh }); } const g = car.takeShattered(); if (g.length) console.log('[lab] shattered ' + g.length); return ms; };
  for (let i = 0; i < Number(q.get('dent') ?? 0); i++) hit(i);
  const light = q.get('light') === '1'; car.setLights(light, light, false);
  if (q.get('bench')) { car.repair(); const T: number[] = []; for (let i = 0; i < 400; i++) { if (i % 12 === 0) car.repair(); const [p, d, k] = HITS[i % 12], t = performance.now(); car.dent(p, d, k); T.push(performance.now() - t); car.takeLoose(); } T.sort((a, b) => a - b); console.log(`[lab] dent ms median ${T[200].toFixed(3)} p95 ${T[380].toFixed(3)} max ${T[399].toFixed(3)}`); car.repair(); for (const b of bits) s.scene.remove(b.m); }
  if (q.get('hulls')) for (const h of car.spec.hulls) for (const p of h) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.03), new THREE.MeshBasicMaterial({ color: 0x00ffff, depthTest: false })); m.position.set(...p); m.renderOrder = 99; s.scene.add(m); }
  if (q.get('spin')) s.start((_d, t) => { car.wheels.forEach(w => { w.rotation.x = t * 5; }); }); else s.start();
  (window as any).lab = { car, hit, repair: () => { car.repair(); for (const b of bits) s.scene.remove(b.m); }, s };
};
