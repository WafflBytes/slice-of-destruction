import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Environment } from '../fx/env.ts';
import { Ground } from '../world/ground.ts';
import { PIZZERIA } from '../world/layout.ts';

/**
 * lab.html?m=ground  cam=x,y,z  tgt=x,y,z  fov=60  grass=0..1.5  marks=1 (demo skids and stains)  boxes=1 (stand-in houses)  surf=1 (surfaceAt overlay)  time=1 (GPU time)
 * window.lab.look([x,y,z],[x,y,z]) moves the camera.
 */
export default (q: URLSearchParams) => {
  const num = (k: string, d: number) => Number(q.get(k) ?? d), v = (k: string, d: number[]) => new THREE.Vector3(...((q.get(k)?.split(',').map(Number) ?? d) as [number, number, number]));
  const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); document.body.appendChild(r.domElement); const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(num('fov', 60), 1, 0.12, 1600); cam.position.copy(v('cam', [PIZZERIA.x - 6, 3, PIZZERIA.z + 9]));
  const env = new Environment(r, scene, cam, 2); const t0 = performance.now(); const g = new Ground(r, { grass: num('grass', 1) }); console.log(`[ground] built in ${(performance.now() - t0).toFixed(0)} ms, ${g.blades} blades, ${r.info.programs?.length} programs`); scene.add(g.group); const mats = [...g.materials];
  if (q.has('boxes')) { const m = new THREE.MeshStandardMaterial({ color: 0xb8aa94, roughness: 0.9 }); mats.push(m); import('../world/layout.ts').then(({ houses, lotToWorld }) => { for (const l of houses) { const b = new THREE.Mesh(new THREE.BoxGeometry(12, 4, 9), m); const [x, z] = lotToWorld(l, -2.4, 2); b.position.set(x, 2, z); b.castShadow = b.receiveShadow = true; scene.add(b); } }); }
  env.register(mats); const ctl = new OrbitControls(cam, r.domElement); ctl.target.copy(v('tgt', [PIZZERIA.x + 8, 0.6, PIZZERIA.z + 9])); ctl.update(); env.resize(innerWidth, innerHeight); addEventListener('resize', () => env.resize(innerWidth, innerHeight));
  if (q.has('marks')) { const [mx, , mz] = v('at', [PIZZERIA.x, 0, PIZZERIA.z + 22.2]).toArray(); const run = (id: number, f: (t: number) => [number, number, number], n = 240) => { for (let i = 0; i <= n; i++) { const [x, z, s] = f(i / n); g.skid(id, x, z, 1, 0, 0.2, s); if (i % 60 === 59) g.update(0, cam.position); } g.skidEnd(id); };
    for (const o of [-0.75, 0.75]) { run(1, t => [mx - 12 + t * 26, mz + o + 1.2 * Math.sin(t * 5) * t, Math.min(1, t * 3)]); run(2, t => { const a = t * 5.2; return [mx + 8 + Math.cos(a) * (3.6 + o), mz + 1 + Math.sin(a) * (3.6 + o), 0.9]; }); run(3, t => [mx + 2 + t * 6 + o * 0.8, mz - 4 - t * 26 + o * 0.3, 0.38]); run(4, t => [mx - 9 + t * 8 + o * 0.7, mz + 5 + 14 * t + o * 0.5, t < 0.4 ? 0.4 : 0.9]); }
    g.stain(mx - 5, mz + 1.5, 1.8, 'scorch'); g.stain(mx + 16, mz + 1, 2.6, 'water'); g.stain(mx + 1, mz + 7, 2.2, 'dust'); g.stain(mx - 9, mz + 9, 1.6, 'scorch'); }
  if (q.has('surf')) { const c = { asphalt: 0x4060ff, concrete: 0xffe040, grass: 0x30d040 }, P: number[] = [], C: number[] = [], k = new THREE.Color(), o = v('at', [0, 0, 0]), e = num('surf', 40); for (let x = -e; x < e; x += e / 160) for (let z = -e; z < e; z += e / 160) { P.push(o.x + x, 0.12, o.z + z); k.set(c[g.surfaceAt(o.x + x, o.z + z)]); C.push(k.r, k.g, k.b); } const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); scene.add(new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.07, vertexColors: true }))); }
  const D = new THREE.Vector3(), lab = { g, env, scene, cam, ctl, r, look(a: number[], b: number[]) { cam.position.set(a[0], a[1], a[2]); ctl.target.set(b[0], b[1], b[2]); ctl.update(); env.cut(); } }; (window as any).lab = lab; if (q.has('time')) env.profile = true;
  let n = 0, last = performance.now(); r.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; ctl.update(); g.update(dt, cam.position, cam.getWorldDirection(D)); env.update(dt, ctl.target); env.render(dt); if (++n === 40) { (window as any).__ready = true; if (q.has('time')) console.log('[ground] ' + JSON.stringify(env.timings)); } });
};
