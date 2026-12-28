/** lab.html?m=house&k=<kind>&hide=<y>&x=1&p=<palette seed>[&tex=0][&all=1][&fp=1 floor plan from above] */
import * as THREE from 'three';
import { Rng } from '../core/math.ts';
import { MATS } from '../core/materials.ts';
import { HOUSE_KINDS, buildHouse, housePalette } from '../world/houses.ts';
import { stage } from './stage.ts';

export default async (q: URLSearchParams) => {
  if (q.get('x')) q.set('explode', q.get('x') === '1' ? '0.22' : q.get('x')!); if (q.get('fp')) { q.set('hide', q.get('hide') ?? '2.45'); if (!q.get('cam')) { q.set('cam', '0,17,0.01'); q.set('tgt', '0,0,0'); } }
  const s = stage(q); if (q.get('tex') !== '0') { try { const m = import.meta.glob('../world/textures.ts') as Record<string, () => Promise<{ buildTextures(r: THREE.WebGLRenderer): never }>>; const l = m['../world/textures.ts']; if (l) s.sr.setTextures((await l()).buildTextures(s.r)); } catch (e) { console.warn('[house] real textures unavailable: ' + e); } }
  const kinds = q.get('all') ? [...Array(HOUSE_KINDS).keys()] : [Number(q.get('k') ?? 0)]; let i = 0;
  for (const k of kinds) {
    const t0 = performance.now(), w = console.warn; let warn = ''; console.warn = (...a: unknown[]) => { warn += a.join(' '); w(...a); }; const h = buildHouse(k); console.warn = w; const ms = performance.now() - t0; const bp = h.bp;
    const by: Record<string, number> = {}; for (const p of bp.pieces) by[MATS[p.mat].name] = (by[MATS[p.mat].name] ?? 0) + 1; const tri = (x: { index: Uint32Array } | null) => (x?.index.length ?? 0) / 3; let ext = 0; for (const x of [bp.opaque, bp.glass, bp.foliage]) ext += (x?.exteriorCount ?? 0) / 3;
    console.log(`[house] kind ${k} ${bp.name}: ${bp.pieces.length} pieces, ${tri(bp.opaque) + tri(bp.foliage) + tri(bp.glass)} tris (${ext} exterior), build ${ms.toFixed(0)} ms, floating: ${warn ? warn.slice(0, 700) : 'none'}; ${h.rooms.length} rooms, ${h.lamps.length} lamps; ${JSON.stringify(by)}`);
    const x = q.get('all') ? ((i % 4) - 1.5) * 21 : 0, z = q.get('all') ? (i >> 2 ? 12 : -12) : 0, yaw = Number(q.get('yaw') ?? 0); s.place(bp, housePalette(k, new Rng(Number(q.get('p') ?? 1) + i * 7)), x, z, yaw); i++;
    if (q.get('rooms')) for (const r of h.rooms) { const m = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.02, r.d), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(Math.random(), 0.8, 0.5), transparent: true, opacity: 0.5 })); m.position.set(r.x, r.y + 0.02, r.z); s.scene.add(m); }
    if (q.get('lamps') !== '0' && !q.get('all')) for (const l of h.lamps) { const p = new THREE.PointLight(0xffc890, 5, 7, 1.8); p.position.set(...l); s.scene.add(p); }
  }
  s.start(); (window as unknown as { __cam: unknown }).__cam = (p: number[], t: number[], fov?: number) => { s.cam.position.set(p[0], p[1], p[2]); s.ctl.target.set(t[0], t[1], t[2]); if (fov) { s.cam.fov = fov; s.cam.updateProjectionMatrix(); } s.ctl.update(); };
};
