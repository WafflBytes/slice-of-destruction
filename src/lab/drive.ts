import * as THREE from 'three';
import { stage } from './stage.ts';
import { sampleShed } from './sample.ts';
import { Physics, FIXED_DT, Layer } from '../core/physics.ts';
import { Destruction, type RamHit } from '../core/destruct.ts';
import { Vehicle } from '../car/vehicle.ts';
import type { FX } from '../core/iface.ts';
const W = import.meta.glob('../world/{houses,props}.ts');
/** Physics sandbox: the car drives by itself into a row of buildings. ?v=speed&bp=shed|house&k=kind  window.__step(n) advances n fixed steps. */
export default async (q: URLSearchParams) => {
  const s = stage(q); const ph = await Physics.create(); const nop = () => { }; const fx: FX = { dust: nop, chips: nop, sparks: nop, smoke: nop, fire: nop, water: nop };
  const log = { breaks: 0, impacts: 0, collapses: 0, value: 0 };
  const d = new Destruction(ph, s.sr, fx, { onBreak: (_m, _x, _y, _z, _e, _c, v) => { log.breaks++; log.value += v; }, onImpact: () => { log.impacts++; }, onCollapse: () => { log.collapses++; }, onCreak: nop }, 200000);
  ph.body(ph.box([200, 5, 200], 1), [0, -5, 0], [0, 0, 0, 1], false, Layer.World, { friction: 0.9 });
  const slab = (bp: any, x: number, z: number) => { for (const l of bp.slabs) { ph.body(ph.box([l.w / 2, l.h / 2 + 0.5, l.d / 2], 1), [x + l.x, l.h / 2 - 0.5, z + l.z], [0, 0, 0, 1], false, Layer.World, { friction: 0.9 }); const m = new THREE.Mesh(new THREE.BoxGeometry(l.w, l.h, l.d), new THREE.MeshStandardMaterial({ color: 0xaaa69c })); m.position.set(x + l.x, l.h / 2, z + l.z); m.receiveShadow = true; s.scene.add(m); } };
  if (q.get('bp') === 'house') { const H: any = await W['../world/houses.ts'](); const { Rng } = await import('../core/math.ts'); const k = Number(q.get('k') ?? 0); const h = H.buildHouse(k); d.add(h.bp, 0, 0, 0, H.housePalette(k, new Rng(4)), false); slab(h.bp, 0, 0); console.log('[drive] pieces ' + h.bp.pieces.length); }
  else if (q.get('bp') === 'prop') { const P: any = await W['../world/props.ts'](); const h = P.buildProp(q.get('k'), 0); d.add(h.bp, 0, 0, 0, h.palettes[0], false); slab(h.bp, 0, 0); }
  else { const bp = sampleShed(); for (const z of [0, -6]) { d.add(bp, 0, z, 0, [0xffffff, 0x7f9aa8, 0xeadfc8, 0x6a5a52, 0xb07a4a], false); slab(bp, 0, z); } }
  const ay: [number, number, number][] = []; for (const x of [-0.8, 0.8]) for (const y of [0.27, 0.85]) for (const z of [-1.9, 1.9]) ay.push([x, y, z]); const cab: [number, number, number][] = []; for (const x of [-0.62, 0.62]) for (const [y, z] of [[0.85, -1.4], [0.85, 0.8], [1.4, -1.1], [1.4, 0.2]]) cab.push([x, y, z]);
  const spec = { wheelBase: 2.45, track: 1.46, wheelRadius: 0.31, wheelWidth: 0.2, hubY: 0.31, length: 3.9, width: 1.68, height: 1.42, hulls: [ay, cab] };
  const X = Number(q.get('x') ?? 0), Z = Number(q.get('z') ?? 14); const car = new Vehicle(ph, spec, [X, 0.15, Z], Math.PI, () => 'asphalt'); const v = Number(q.get('v') ?? 18); ph.setVel(car.body, [0, 0, -v]); car.read();
  const g = new THREE.Group(); const red = new THREE.MeshStandardMaterial({ color: 0xb02a1c }); const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.6, 3.9), red); b1.position.y = 0.56; const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.55, 2), red); b2.position.set(0, 1.12, -0.3); g.add(b1, b2); s.scene.add(g); const wm = Array.from({ length: 4 }, () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 16).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222222 })); m.rotation.order = 'YXZ'; g.add(m); return m; }); g.traverse(o => { o.castShadow = true; });
  const cb = b1; cb.visible = true; const inp = { throttle: Number(q.get('thr') ?? 1), brake: 0, steer: Number(q.get('st') ?? 0), handbrake: false, boost: false }; let tms = 0, nst = 0, worst = 0; const trace: number[] = [];
  const step = (n: number) => { for (let i = 0; i < n; i++) { const t0 = performance.now(); d.stream(car.pos[0], car.pos[2], car.absSpeed); car.update(inp, FIXED_DT); const hits: RamHit[] = []; for (const b of car.ramBoxes(inp.throttle)) d.ram(b, FIXED_DT, hits); car.applyHits(hits); d.preStep(); ph.step(FIXED_DT); car.post(FIXED_DT); d.postStep(); const t = performance.now() - t0; tms += t; nst++; if (t > worst) worst = t; if (nst % 10 === 0) trace.push(+car.absSpeed.toFixed(1)); } d.frame(1); car.pose(1, g.position, g.quaternion); for (let i = 0; i < 4; i++) { const w = car.wheelPose(i, 1); wm[i].position.set((i % 2 ? -1 : 1) * 0.73, w.y, i < 2 ? 1.225 : -1.225); wm[i].rotation.set(w.spin, w.steer, 0); } return { ...log, ...d.stats, avg: +(tms / nst).toFixed(2), worst: +worst.toFixed(1), pos: car.pos.map(p => +p.toFixed(2)), up: +car.up[1].toFixed(2), rpm: +car.rpm.toFixed(2), gear: car.gear, slip: car.wheels.map(w => +w.slip.toFixed(1)), trace }; };
  (window as any).__step = step; (window as any).__car = car; (window as any).__d = d; if (q.get('run')) s.start(() => { step(1); }); else s.start();
};
