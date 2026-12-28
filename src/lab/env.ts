/**
 * Environment and particle lab. lab.html?m=env
 *   cam= tgt= fov=       as in stage.ts          q=0|1|2 quality        walk=1  camera glides forward (shadow stability)
 *   fx=dust|chips|sparks|smoke|fire|water|crash|all   continuous bursts   kind=<ChipKind>   stress=1 fill every pool
 *   timing=1 prints GPU/CPU milliseconds            exp=, kick=, speed=   dbg helpers on window.lab
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { StructRenderer } from '../core/structRender.ts';
import { placeholderTextures } from '../core/placeholderTextures.ts';
import type { ChipKind } from '../core/materials.ts';
import type { Blueprint } from '../core/blueprint.ts';
import { Environment } from '../fx/env.ts';
import { Particles } from '../fx/particles.ts';
import { KIND_LIST } from '../fx/post/chips.ts';
import { sampleShed } from './sample.ts';

export default (q: URLSearchParams) => {
  const num = (k: string, d: number) => Number(q.get(k) ?? d), Q = num('q', 2) as 0 | 1 | 2; const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); r.setPixelRatio(num('dpr', 1)); document.body.appendChild(r.domElement);
  const v = (k: string, d: number[]) => new THREE.Vector3(...((q.get(k)?.split(',').map(Number) ?? d) as [number, number, number]));
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(num('fov', 60), 1, 0.1, 900); cam.position.copy(v('cam', [-14, 2.2, 4])); const ctl = new OrbitControls(cam, r.domElement); ctl.target.copy(v('tgt', [0, 1.5, 0])); ctl.update();
  const t0 = performance.now(), env = new Environment(r, scene, cam, Q); r.getContext().finish(); console.log(`[env] environment built in ${(performance.now() - t0).toFixed(0)} ms`);
  const fx = new Particles(Q); scene.add(fx.group); env.resize(innerWidth, innerHeight); addEventListener('resize', () => env.resize(innerWidth, innerHeight));
  const mats: THREE.Material[] = [], M = (color: number, rough = 0.9, metal = 0) => { const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }); mats.push(m); return m; };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; scene.add(b); return b; };
  // Street along X with verges, sidewalks and dashes.
  const flat = (w: number, d: number, x: number, z: number, y: number, m: THREE.Material) => { const g = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m); g.position.set(x, y, z); g.receiveShadow = true; scene.add(g); };
  const grain = (a: number, b: number, rep: number) => { const n = 256, d = new Uint8Array(n * n * 4), ca = new THREE.Color(a), cb = new THREE.Color(b); for (let i = 0; i < n * n; i++) { const k = Math.random() * 0.7 + 0.3 * Math.random() * (0.5 + 0.5 * Math.sin(i * 0.02)); d[i * 4] = 255 * (ca.r + (cb.r - ca.r) * k) ** (1 / 2.2); d[i * 4 + 1] = 255 * (ca.g + (cb.g - ca.g) * k) ** (1 / 2.2); d[i * 4 + 2] = 255 * (ca.b + (cb.b - ca.b) * k) ** (1 / 2.2); d[i * 4 + 3] = 255; } const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }); mats.push(m); return m; };
  flat(700, 700, 0, 0, -0.02, grain(0x3f5226, 0x6f7f3c, 260)); flat(700, 8, 0, 12, 0, grain(0x3a3a3c, 0x55545a, 200)); for (const s of [-1, 1]) flat(700, 1.6, 0, 12 + s * 6.4, 0.01, grain(0xa19c92, 0xbab4a8, 200)); const dash = M(0xe8e4d8); for (let x = -120; x < 120; x += 6) flat(2.4, 0.14, x, 12, 0.012, dash);
  // Houses as simple boxes with gable roofs, chimneys and glossy windows.
  const walls = [0xd9cdb8, 0xb9c4c6, 0xe5dccb, 0xc9a58a, 0x9fae98, 0xe9e5dc], roofs = [0x4c4644, 0x6b4437, 0x3f444a], glass = M(0x20282e, 0.06, 0.2), trunk = M(0x4c3a2b), leaves = M(0x4d6428, 0.9), wood = M(0xeeeae0);
  const roofGeo = (w: number, d: number, h: number) => { const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]); return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2); };
  let k = 0; for (const side of [-1, 1]) for (let x = -130; x <= 130; x += 26, k++) {
    if (side < 0 && Math.abs(x) < 20) continue; const z = 12 + side * 21, W = 11 + (k % 3) * 1.5, H = 3 + (k % 4 === 1 ? 2.7 : 0), wm = M(walls[k % walls.length]); box(W, H, 9, x, H / 2, z, wm); const rf = new THREE.Mesh(roofGeo(W + 0.8, 10, 2.6), M(roofs[k % 3])); rf.position.set(x, H, z); rf.castShadow = rf.receiveShadow = true; scene.add(rf); box(0.8, 2.2, 0.8, x + W * 0.3, H + 2, z + 1, M(0x8a5140));
    for (const wx of [-0.32, 0.3]) for (let wy = 1.5; wy < H; wy += 2.7) { box(1.7, 1.3, 0.06, x + W * wx, wy, z - side * 4.52, glass); box(1.9, 0.12, 0.12, x + W * wx, wy - 0.7, z - side * 4.55, wood); } box(1, 2.1, 0.08, x, 1.05, z - side * 4.52, M(0x7a3b2c, 0.5));
    const tx = x + 11, tz = 12 + side * 11.5; const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 3.4, 9), trunk); tr.position.set(tx, 1.7, tz); tr.castShadow = true; scene.add(tr); for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 + (i % 3) * 0.35, 1), leaves); c.position.set(tx + Math.sin(i * 2.4) * 1.3, 3.8 + (i % 4) * 0.55, tz + Math.cos(i * 2.4) * 1.3); c.castShadow = c.receiveShadow = true; scene.add(c); }
    if (side > 0) for (let i = 0; i < 9; i++) box(0.09, 1.0, 0.03, x - 10 + i * 0.16, 0.5, 19.6, wood);
  }
  for (const [x, c] of [[-22, 0xa8281e], [9, 0x2c4a66], [36, 0xd8d6d0]] as const) { const cm = M(c, 0.28, 0.35); cm.envMapIntensity = 1.2; box(4.3, 0.62, 1.75, x, 0.62, 14.7, cm); box(2.2, 0.52, 1.5, x - 0.1, 1.18, 14.7, glass); box(2.0, 0.06, 1.45, x - 0.1, 1.46, 14.7, cm); for (const a of [-1.35, 1.35]) for (const b of [-0.8, 0.8]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 20).rotateX(Math.PI / 2), M(0x18181a)); w.position.set(x + a, 0.32, 14.7 + b); w.castShadow = true; scene.add(w); } }
  // An open room to judge interior light, plus test spheres.
  const plaster = M(0xe8e0d0), rx = 14, rz = -10; box(6, 0.1, 5, rx, 0.05, rz, M(0x8a5e38, 0.45)); box(0.12, 2.7, 5, rx + 3, 1.4, rz, plaster); box(6, 2.7, 0.12, rx, 1.4, rz - 2.5, plaster); box(0.12, 2.7, 5, rx - 3, 1.4, rz, plaster); box(6.4, 0.14, 5.4, rx, 2.82, rz, plaster); for (const [w, x] of [[1.1, -2.45], [1.3, 0], [1.1, 2.45]]) box(w, 2.7, 0.12, rx + x, 1.4, rz + 2.5, plaster); for (const x of [-1.27, 1.27]) box(1.26, 0.9, 0.12, rx + x, 0.5, rz + 2.5, plaster); box(1.8, 0.45, 0.8, rx - 1.6, 0.32, rz - 1.6, M(0x5d7284)); box(1.8, 0.5, 0.2, rx - 1.6, 0.75, rz - 1.95, M(0x5d7284)); box(1.0, 0.05, 0.6, rx, 0.45, rz - 0.4, M(0x6d4526, 0.4)); for (const a of [-0.42, 0.42]) for (const b of [-0.22, 0.22]) box(0.05, 0.35, 0.05, rx + a, 0.27, rz - 0.4 + b, M(0x6d4526, 0.4));
  [[0.05, 1], [0.35, 1], [0.1, 0], [0.8, 0]].forEach(([a, b], i) => { const s = new THREE.Mesh(new THREE.SphereGeometry(0.4, 40, 24), M(b ? 0xdddddd : 0xc05030, a, b)); s.position.set(-6 + i, 0.4, 5.5); s.castShadow = s.receiveShadow = true; scene.add(s); });
  const sr = new StructRenderer(140000, placeholderTextures()); scene.add(sr.group); const bp: Blueprint = sampleShed(), pal = [0xffffff, 0x7f9aa8, 0xeadfc8, 0x6a5a52, 0xb07a4a];
  for (const [x, z, yaw, hide] of [[0, 0, 0, 99], [-9, -4, 0.5, 99], [7, 1, -0.25, 2.3]]) { const base = sr.alloc(bp.pieces.length), c = Math.cos(yaw), s = Math.sin(yaw); bp.pieces.forEach((p, i) => sr.set(base + i, x + c * p.c[0] + s * p.c[2], p.c[1], z - s * p.c[0] + c * p.c[2], p.c[1] > hide ? 0 : 1, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2))); sr.add(bp, base, sr.palette(pal), new THREE.Vector3(x, 0, z), false).damaged = true; for (const sl of bp.slabs) { const m = box(sl.w, sl.h, sl.d, x + c * sl.x + s * sl.z, sl.h / 2, z - s * sl.x + c * sl.z, M(0xa9a59c)); m.rotation.y = yaw; } }
  env.register([...mats, ...sr.materials]);
  // town=1: the real houses, trees and textures of the other modules on the far side of the street, for judging the grade.
  if (q.has('town')) void (async () => {
    const [H, P, X, { Rng }] = await Promise.all([import('../world/houses.ts'), import('../world/props.ts'), import('../world/textures.ts'), import('../core/math.ts')]); sr.setTextures(X.buildTextures(r)); const rng = new Rng(4);
    const put = (b: Blueprint, p: number[], x: number, z: number, yaw: number) => { const base = sr.alloc(b.pieces.length), c = Math.cos(yaw), s = Math.sin(yaw); b.pieces.forEach((e, i) => sr.set(base + i, x + c * e.c[0] + s * e.c[2], e.c[1], z - s * e.c[0] + c * e.c[2], 1, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2))); sr.add(b, base, sr.palette(p), new THREE.Vector3(x, 0, z), false); for (const sl of b.slabs) { const m = box(sl.w, sl.h, sl.d, x + c * sl.x + s * sl.z, sl.h / 2, z - s * sl.x + c * sl.z, M(0xa9a59c)); m.rotation.y = yaw; env.register(mats); } };
    for (let i = 0; i < 4; i++) { put(H.buildHouse(i % H.HOUSE_KINDS).bp, H.housePalette(i % H.HOUSE_KINDS, rng), 60 + i * 26, -10, 0); const t = P.buildProp((['oak', 'maple', 'birch', 'pine'] as const)[i], 0); put(t.bp, t.palettes[0], 72 + i * 26, 2, i); } const C = await import('../car/carModel.ts'), car = C.buildDeliveryCar(); car.group.position.set(68, 0, 10.5); car.group.rotation.y = Math.PI / 2 - 0.12; scene.add(car.group); env.register(car.materials); (window as unknown as { town: boolean }).town = true;
  })().catch(e => console.error('[env] town: ' + (e?.stack ?? e)));

  const at = v('at', [-3, 1.2, 6]), kind = q.get('kind') as ChipKind | null, what = q.get('fx') ?? ''; let T = 0, n = 0, next = 0;
  const burst = (w: string, x = at.x, y = at.y, z = at.z) => {
    if (w === 'dust' || w === 'crash') for (let i = 0; i < 9; i++) fx.dust(x + Math.random() * 2 - 1, y * Math.random() * 1.6, z + Math.random() * 1.2 - 0.6, 3.2 + Math.random() * 2, 0.6, Math.random() - 0.5, 0.35 + Math.random() * 0.4, 0.55 + Math.random() * 0.45, 0.88, 0.86, 0.82);
    if (w === 'chips' || w === 'crash') (kind ? [kind] : w === 'crash' ? (['plaster', 'splinter', 'plaster', 'glass', 'splinter'] as ChipKind[]) : KIND_LIST).forEach((c, i) => fx.chips(c, x + (kind || w === 'crash' ? 0 : (i - 5) * 0.9), y, z, w === 'crash' ? 5 : 0.5, 2, 0, w === 'crash' ? 60 : 45, 2.6));
    if (w === 'sparks' || w === 'crash') fx.sparks(x, y * 0.6, z, 5, 1.5, 1, 70);
  };
  const cont = (w: string, dt: number) => { if (w === 'smoke' && (next -= dt) < 0) { next = 0.07; fx.smoke(at.x, at.y * 0.4, at.z, 0.35, 0.85); } if (w === 'fire') { fx.fire(at.x, 0.05, at.z, 0.7); if ((next -= dt) < 0) { next = 0.09; fx.smoke(at.x, 1.3, at.z, 0.4, 0.9); } } if (w === 'water') fx.water(at.x, 0.5, at.z, 0.4, 9.5, 0.3, 14); };
  const lab = { env, fx, scene, cam, ctl, r, sr, burst, paused: false, step(s: number) { for (let i = 0; i < s * 60; i++) { cont(what, 1 / 60); fx.update(1 / 60, cam, env); } }, look(a: number[], b: number[]) { cam.position.set(a[0], a[1], a[2]); ctl.target.set(b[0], b[1], b[2]); ctl.update(); env.cut(); } }; (window as unknown as { lab: typeof lab }).lab = lab;
  env.profile = q.has('timing'); if (q.has('exp')) env.exposure = num('exp', 1); if (what && !['smoke', 'fire', 'water'].includes(what)) burst(what); if (what) { cam.updateMatrixWorld(); lab.step(num('age', 0.6)); if (q.has('freeze')) lab.paused = true; }
  if (q.has('stress')) { for (let i = 0; i < 400; i++) fx.dust(Math.random() * 14 - 7, Math.random() * 2.5, Math.random() * 10, 1, 0.4, 0, 0.6, 1, 0.8, 0.76, 0.7); for (let i = 0; i < 150; i++) fx.chips(KIND_LIST[i % 11], Math.random() * 12 - 6, 1 + Math.random() * 2, Math.random() * 10, 0, 3, 0, 40, 3); }
  let last = performance.now(), cpu = 0;
  r.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; T += dt; if (!lab.paused) { cont(what, dt); if (what === 'sparks' && T % 0.5 < dt) burst('sparks'); }
    if (q.has('walk')) { cam.position.x += dt * num('walk', 1) * 4; ctl.target.x += dt * num('walk', 1) * 4; } ctl.update(); env.speed = num('speed', 0); if (q.has('kick')) env.kick(num('kick', 1)); sr.flush(); fx.update(lab.paused ? 0 : dt, cam, env);
    const c0 = performance.now(); env.update(dt, ctl.target.clone()); env.render(dt); cpu += (performance.now() - c0 - cpu) * 0.1;
    if (++n === 5) (window as unknown as { __ready: boolean }).__ready = true; if (q.has('timing') && n % 90 === 0) console.log(`[env] ${r.domElement.width}x${r.domElement.height} q${Q} gpu ms ${JSON.stringify(env.timings, (_, x) => typeof x === 'number' ? +x.toFixed(2) : x)} cpu render ${cpu.toFixed(2)} particles ${fx.cpu.toFixed(2)} ${JSON.stringify(fx.counts)} frame ${(dt * 1000).toFixed(1)}`);
  });
};
