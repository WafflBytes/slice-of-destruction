import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FIXED_DT, Layer, Physics } from '../core/physics.ts';
import { Environment } from '../fx/env.ts';
import { Slabs } from '../game/slabs.ts';
import { Ground } from '../world/ground.ts';
import { GAS, houses, lotToWorld } from '../world/layout.ts';

/**
 * lab.html?m=slabs  Foundations, porches, pump islands and kerbs without the buildings.  cam= tgt= fov=
 * window.lab: s (Slabs), H (lab house pose), look(cam, tgt), run(seconds), blast(x, z, r), hit(x, z, joules), check() = floor() against the real bodies
 */
export default async (q: URLSearchParams) => {
  const v = (k: string, d: number[]) => new THREE.Vector3(...((q.get(k)?.split(',').map(Number) ?? d) as [number, number, number])); const lot = houses[20], [hx, hz] = lotToWorld(lot, -2.4, 2);
  const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); document.body.appendChild(r.domElement); const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 60), 1, 0.12, 1600); cam.position.copy(v('cam', [hx + 9, 2.4, hz + 10]));
  const env = new Environment(r, scene, cam, 2), g = new Ground(r), ph = await Physics.create(); scene.add(g.group); ph.body(ph.box([400, 5, 400], 1), [0, -5, 0], [0, 0, 0, 1], false, Layer.World, { friction: 0.9 });
  const s = new Slabs(ph); const house = [{ x: 0, z: 0, w: 12, d: 9, h: 0.12 }, { x: -1, z: 5.25, w: 3, d: 1.5, h: 0.1 }, { x: -1, z: 6.14, w: 1.8, d: 0.28, h: 0.05 }]; for (const l of houses) { const [x, z] = lotToWorld(l, -2.4, 2); s.add(house, x, z, l.yaw); } s.add([-1, 1].map(k => ({ x: k * 3.3, z: 2.5, w: 1.15, d: 5.2, h: 0.12 })), GAS.x, GAS.z, GAS.yaw); s.finish(); scene.add(s.group);
  env.register([...g.materials, ...s.materials]); const ctl = new OrbitControls(cam, r.domElement); ctl.target.copy(v('tgt', [hx, 0.2, hz])); env.resize(innerWidth, innerHeight); addEventListener('resize', () => env.resize(innerWidth, innerHeight)); const D = new THREE.Vector3(); let chips = 0; s.onChips = (_x, _y, _z, n) => { chips += n; };
  const run = (t: number) => { let worst = 0; for (let i = 0; i < t * 60; i++) { ph.step(FIXED_DT); const a = performance.now(); s.step(FIXED_DT); worst = Math.max(worst, performance.now() - a); } return { ...s.stats, chips, worstStep: +worst.toFixed(2) }; };
  const lab = { s, g, ph, env, THREE, GAS, lot, H: { x: hx, z: hz, yaw: lot.yaw }, run, blast: (x: number, z: number, R: number) => { const n = s.blast(x, z, R); g.stain(x, z, R * 0.55, 'scorch'); return { n, ...s.stats }; }, hit: (x: number, z: number, e: number) => { s.hit(x, 0, z, e); return { ...s.stats }; }, look(a: number[], b: number[]) { cam.position.set(a[0], a[1], a[2]); ctl.target.set(b[0], b[1], b[2]); ctl.update(); env.cut(); } }; (window as any).lab = lab;
  let n = 0, last = performance.now(); r.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; ctl.update(); g.update(dt, cam.position, cam.getWorldDirection(D)); s.frame(1); env.update(dt, ctl.target); env.render(dt); if (++n === 40) (window as any).__ready = true; });
};
