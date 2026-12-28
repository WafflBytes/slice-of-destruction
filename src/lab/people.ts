/**
 * People viewer. ?s=<state>  &n=8 seeds from &from=1  &gap=0.95  &speed=m/s  &hold=1  &t=seconds to pre-roll  &move=1 (really walk)  &strip=k (one seed, k time samples)  &yaw=deg
 */
import * as THREE from 'three';
import { stage } from './stage.ts';
import { Person, type PersonState } from '../car/people.ts';

export default (q: URLSearchParams) => {
  const st = (q.get('s') ?? 'idle') as PersonState, n = Number(q.get('n') ?? 8), from = Number(q.get('from') ?? 1), gap = Number(q.get('gap') ?? 0.95), strip = Number(q.get('strip') ?? 0); const defV: Partial<Record<PersonState, number>> = { walk: 1.35, run: 3.6, panic: 3.4 }; const speed = Number(q.get('speed') ?? defV[st] ?? 0);
  if (!q.get('cam')) q.set('cam', '0,1.35,7.2'); if (!q.get('tgt')) q.set('tgt', '0,0.92,0'); if (!q.get('fov')) q.set('fov', '34'); const s = stage(q); const t0 = performance.now(); const P: Person[] = []; const m = strip || n;
  for (let i = 0; i < m; i++) { const p = new Person(strip ? from : from + i, q.get('outfit') ?? undefined); p.group.position.x = (i - (m - 1) / 2) * gap; p.group.rotation.y = Number(q.get('yaw') ?? 0) * Math.PI / 180; p.holding = q.get('hold') === '1'; if (q.get('side')) p.diveSide = Number(q.get('side')) as 1; const prev = (q.get('prev') ?? 'idle') as PersonState; p.setState(prev); for (let k = 0; k < 30; k++) p.update(1 / 60, 0); p.setState(st); const T = strip ? Number(q.get('t0') ?? 0) + i * Number(q.get('dt') ?? 0.12) : Number(q.get('t') ?? 1); for (let k = 0; k < T * 120; k++) p.update(1 / 120, speed); P.push(p); s.scene.add(p.group); }
  const g = (P[0].group.children[0] as THREE.Mesh).geometry; const tr = P.map(p => (p.group.children[0] as THREE.Mesh).geometry.index!.count / 3); console.log(`[lab] ${m} people in ${(performance.now() - t0).toFixed(0)} ms, tris ${tr.join(' ')}, verts ${g.attributes.position.count}, heights ${P.map(p => p.height.toFixed(2)).join(' ')}`);
  const frozen = strip || q.get('freeze') === '1'; let z = 0; const t1 = performance.now(); for (let i = 0; i < 2000; i++) P[i % m].update(0, speed); console.log(`[lab] update ${((performance.now() - t1) / 2000 * 1000).toFixed(1)} us`);
  s.start(dt => { if (frozen) return; z += dt * speed; P.forEach(p => { p.update(dt, speed); if (q.get('move')) p.group.position.z = -3 + (z % 6); }); }); (window as any).lab = { P, s };
};
