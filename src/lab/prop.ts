/** Prop viewer: ?m=prop&k=<kind>&v=<variant>&p=<palette>, ?k=lineup, ?all=1 prints counts and floating pieces of everything.
 * ?crash=1&k=<kind>&x=&z=&sp=&thr= puts it in the physics world with the real car heading for -Z; window.__step(n) advances n fixed steps. */
import * as THREE from 'three';
import { BlueprintBuilder } from '../core/blueprint.ts';
import { StructRenderer } from '../core/structRender.ts';
import { PROP_KINDS, PROP_VARIANTS, buildProp, type PropKind } from '../world/props.ts';
import { stage } from './stage.ts';

export default async (q: URLSearchParams) => {
  // count unsupported pieces of whatever gets built
  let last = 0; const orig = BlueprintBuilder.prototype.build; BlueprintBuilder.prototype.build = function (this: BlueprintBuilder) { const r = orig.call(this); last = this.floating.length; return r; };
  const s = stage(q); void StructRenderer;
  const tx = import.meta.glob('../world/textures.ts') as Record<string, () => Promise<{ buildTextures?: (r: unknown) => Parameters<StructRenderer['setTextures']>[0] }>>;
  if (!q.has('flat')) try { const m = await tx['../world/textures.ts']?.(); if (m?.buildTextures) s.sr.setTextures(m.buildTextures(s.r)); } catch (e) { console.warn('[lab] textures not ready: ' + e); }
  if (q.has('all')) {
    let bad = 0; for (const k of PROP_KINDS) for (let v = 0; v < PROP_VARIANTS[k]; v++) { const t = performance.now(), m = buildProp(k, v), bp = m.bp, tri = (x: typeof bp.opaque) => ((x?.index.length ?? 0) / 3) | 0; if (last) bad++;
      console.log(`[all] ${k}/${v} floating=${last} pieces=${bp.pieces.length} tris=${tri(bp.opaque)}+${tri(bp.foliage)}+${tri(bp.glass)} kg=${bp.pieces.reduce((a, p) => a + p.mass, 0).toFixed(0)} size=${bp.max.map((x, i) => (x - bp.min[i]).toFixed(2)).join('x')} minY=${bp.min[1].toFixed(3)} anchors=${bp.pieces.filter(p => p.anchor).length} pal=${m.palettes.length} batch=${m.batch} ${(performance.now() - t).toFixed(0)}ms`); }
    console.log(`[all] kinds with floating pieces: ${bad}`);
  }
  if (q.has('crash')) { await crash(q, s); return; }
  const k = (q.get('k') ?? 'lineup') as PropKind | 'lineup' | 'trees';
  const put = (kind: PropKind, v: number, x: number, z: number, yaw = 0, p = v) => { const m = buildProp(kind, v); s.place(m.bp, m.palettes[p % m.palettes.length], x, z, yaw); };
  if (k === 'lineup') { let x = -24, z = 0, row = 0; for (const kind of PROP_KINDS) { if (kind === 'pizzeria' || kind === 'gasstation') continue; const n = kind === 'streetsign' ? 1 : PROP_VARIANTS[kind]; for (let v = 0; v < n; v++) { const w = Math.max(1.6, buildProp(kind, v).bp.max[0] - buildProp(kind, v).bp.min[0] + 0.8); if (x + w > 26) { x = -24; z += row; row = 0; } put(kind, v, x + w / 2, z); x += w; row = Math.max(row, buildProp(kind, v).bp.max[2] - buildProp(kind, v).bp.min[2] + 1.5); } } put('pizzeria', 0, -14, -16); put('gasstation', 0, 14, -18); }
  else if (k === 'trees') { let x = -18; for (const kind of ['oak', 'maple', 'birch', 'pine'] as const) for (let v = 0; v < 3; v++) { put(kind, v, x, v % 2 ? -6 : 0); x += 4.2; } }
  else if (q.has('chain')) { const L = Number(q.get('chain')); for (let i = -2; i < 3; i++) put(k, Number(q.get('v') ?? 0), i * L, 0); }
  else if (q.has('row')) { const n = PROP_VARIANTS[k]; let x = 0; const w = Array.from({ length: n }, (_, v) => buildProp(k, v).bp).map(b => b.max[0] - b.min[0] + 0.5); x = -w.reduce((a, c) => a + c, 0) / 2; for (let v = 0; v < n; v++) { put(k, v, x + w[v] / 2, 0); x += w[v]; } }
  else put(k, Number(q.get('v') ?? 0), 0, 0, Number(q.get('yaw') ?? 0), Number(q.get('p') ?? q.get('v') ?? 0));
  (window as any).S = s; s.start();
};

async function crash(q: URLSearchParams, s: ReturnType<typeof stage>) {
  const [{ Physics, FIXED_DT, Layer }, { Destruction }, { Vehicle }] = await Promise.all([import('../core/physics.ts'), import('../core/destruct.ts'), import('../car/vehicle.ts')]);
  const n = (k: string, d: number) => Number(q.get(k) ?? d), nop = () => { }, ph = await Physics.create(); const log = { breaks: 0, collapses: 0 };
  const d = new Destruction(ph, s.sr, { dust: nop, chips: nop, sparks: nop, smoke: nop, fire: nop, water: nop }, { onBreak: () => { log.breaks++; }, onImpact: nop, onCollapse: () => { log.collapses++; }, onCreak: nop }, 60000);
  ph.body(ph.box([200, 5, 200], 1), [0, -5, 0], [0, 0, 0, 1], false, Layer.World, { friction: 0.9 });
  const m = buildProp((q.get('k') ?? 'oak') as PropKind, n('v', 0)); const st = d.add(m.bp, 0, 0, 0, m.palettes[0], false);
  for (const l of m.bp.slabs) { ph.body(ph.box([l.w / 2, l.h / 2 + 0.5, l.d / 2], 1), [l.x, l.h / 2 - 0.5, l.z], [0, 0, 0, 1], false, Layer.World, { friction: 0.9 }); const g = new THREE.Mesh(new THREE.BoxGeometry(l.w, l.h, l.d), new THREE.MeshStandardMaterial({ color: 0xaaa69c })); g.position.set(l.x, l.h / 2, l.z); g.receiveShadow = true; s.scene.add(g); }
  type P = [number, number, number]; const low: P[] = [], cab: P[] = []; for (const x of [-0.8, 0.8]) for (const y of [0.27, 0.85]) for (const z of [-1.9, 1.9]) low.push([x, y, z]); for (const x of [-0.62, 0.62]) for (const [y, z] of [[0.85, -1.4], [0.85, 0.8], [1.4, -1.1], [1.4, 0.2]]) cab.push([x, y, z]);
  const car = new Vehicle(ph, { wheelBase: 2.45, track: 1.46, wheelRadius: 0.31, wheelWidth: 0.2, hubY: 0.31, length: 3.9, width: 1.68, height: 1.42, hulls: [low, cab] }, [n('x', 0), 0.15, n('z', 12)], Math.PI, () => 'asphalt'); ph.setVel(car.body, [0, 0, -n('sp', 15)]); car.read();
  const g = new THREE.Group(), red = new THREE.MeshStandardMaterial({ color: 0xb02a1c }); for (const [w, h, l, y, z] of [[1.68, 0.6, 3.9, 0.56, 0], [1.3, 0.55, 2, 1.12, -0.3]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), red); b.position.set(0, y, z); b.castShadow = true; g.add(b); } s.scene.add(g);
  const inp = { throttle: n('thr', 1), brake: 0, steer: 0, handbrake: false, boost: false }; let worst = 0, sum = 0, steps = 0;
  (window as any).__step = (c: number) => { for (let i = 0; i < c; i++) { const t0 = performance.now(); d.stream(car.pos[0], car.pos[2], car.absSpeed); car.update(inp, FIXED_DT); const hits: Parameters<typeof d.ram>[2] = []; for (const b of car.ramBoxes(inp.throttle)) d.ram(b, FIXED_DT, hits); car.applyHits(hits); d.preStep(); ph.step(FIXED_DT); car.post(FIXED_DT); d.postStep(); const t = performance.now() - t0; worst = Math.max(worst, t); sum += t; steps++; } d.frame(1); car.pose(1, g.position, g.quaternion); return JSON.stringify({ k: q.get('k'), ...log, destroyed: +st.destroyed.toFixed(3), broken: st.broken, of: m.bp.pieces.length, actors: d.stats.actors, car: car.pos.map(p => +p.toFixed(1)), v: +car.absSpeed.toFixed(1), avgMs: +(sum / steps).toFixed(2), worstMs: +worst.toFixed(1) }); };
  (window as any).S = s; s.start();
}
