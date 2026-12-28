/** Everybody who lives here: customers waiting for pizza, neighbours, pedestrians. Slapstick only: they always get up again. */
import * as THREE from 'three';
import { Person } from '../car/people.ts';
import type { Destruction, Structure } from '../core/destruct.ts';
import { Rng, type V3, clamp } from '../core/math.ts';
import { TOWN_D, TOWN_W, ROAD_W, VERGE, WALK, roads } from '../world/layout.ts';
import { type Home, type Town, homeToWorld } from './town.ts';

const FIRST = ['Gina', 'Marco', 'Mrs. Alvarez', 'Dale', 'Priya', 'Old Pete', 'Tamsin', 'Mr. Okafor', 'Lucia', 'Bogdan', 'Ingrid', 'Tony', 'Yuki', 'Carl', 'Rosa', 'Winston', 'Nadia', 'Hank', 'Beatrix', 'Omar', 'Delphine', 'Gus', 'Maeve', 'Sal', 'Petra', 'Lionel', 'Dot', 'Ravi', 'Colette', 'Earl', 'Magda', 'Vince', 'Suki', 'Arlo', 'Fern', 'Bruno', 'Ottilie', 'Reggie', 'Noor', 'Stan', 'Ivy', 'Clem', 'Zofia', 'Milo', 'Peg'];
type P2 = [number, number];
export interface Resident {
  person: Person; name: string; home: Home | null; room: number; x: number; y: number; z: number; yaw: number; mode: 'calm' | 'flee' | 'dive' | 'tossed' | 'down' | 'getup' | 'angry' | 'happy'; t: number; vx: number; vy: number; vz: number; speed: number; customer: boolean; pitch: number; path: { axis: 'x' | 'z'; at: number; a: number; b: number; dir: number } | null; safe: number;
  /** waypoints still to walk */ way: P2[]; pace: number; /** waiting for a route */ busy: boolean; /** where they settled */ spot: 'room' | 'lawn' | 'here'; sx: number; sz: number; /** s until the next attempt to get home */ wait: number; fails: number; stuck: number; ghost: boolean; /** rubble height under the feet */ rub: number;
}
export interface CarInfo { pos: V3; vel: V3; fwd: V3; right: V3; speed: number; half: V3 }

/** Nobody walks further out than this: the car can still get within arm's reach. */
const LIM_X = TOWN_W / 2 + 5, LIM_Z = TOWN_D / 2 + 5;
/** Past this share of destruction people wait on the lawn instead of in their room. */
const WRECKED = 0.35;
const CELL = 0.4, BODY = 0.21;

export class Residents {
  /** People further away than this are not drawn, m. */ range = 95;
  readonly list: Resident[] = []; readonly group = new THREE.Group(); private R = new Rng(77); private clock = 0; private frame = 0;
  private watched: { h: Home; ref: number; t: number }[]; private jobs: { r: Resident; run: Generator<void, P2[] | null>; x: number; z: number; done: (w: P2[] | null) => void }[] = [];
  private boxes: { m: THREE.Object3D; vx: number; vy: number; vz: number; flying: boolean }[] = [];
  onVoice: (k: 'scream' | 'yelp' | 'angry' | 'happy' | 'gasp', r: Resident) => void = () => { }; onHit: (r: Resident) => void = () => { }; onSay: (r: Resident, text: string) => void = () => { };
  constructor(town: Town, private d: Destruction) {
    this.watched = town.homes.map(h => ({ h, ref: 0, t: 0 }));
    town.homes.forEach((h, i) => this.make(i, h)); const inner = roads.slice(1, 3).concat(roads.slice(5, 7)); for (let i = 0; i < 10; i++) { const r = inner[i % inner.length]; const side = i % 2 ? 1 : -1; const at = r.at + side * (ROAD_W / 2 + VERGE + WALK / 2); const p = this.make(100 + i, null); p.path = { axis: r.axis, at, a: r.from + 12, b: r.to - 12, dir: i % 3 ? 1 : -1 }; const t = this.R.range(p.path.a, p.path.b); if (r.axis === 'x') { p.x = t; p.z = at; } else { p.z = t; p.x = at; } p.y = 0; }
  }
  private make(seed: number, home: Home | null): Resident {
    const person = new Person(seed * 13 + 5); const r: Resident = { person, name: FIRST[seed % FIRST.length], home, room: 0, x: 0, y: 0, z: 0, yaw: this.R.range(0, 6), mode: 'calm', t: this.R.range(0, 5), vx: 0, vy: 0, vz: 0, speed: 0, customer: false, pitch: 0.75 + this.R.next() * 0.7, path: null, safe: 0, way: [], pace: 1, busy: false, spot: 'room', sx: 0, sz: 0, wait: 0, fails: 0, stuck: 0, ghost: false, rub: 0 };
    if (home) { const g = home.model.rooms.map((m, i) => ({ m, i })).filter(q => q.m.y < 0.5 && Math.min(q.m.w, q.m.d) > 1.8 && !/garage|hall/i.test(q.m.name)); r.room = (g.length ? this.R.pick(g) : { i: 0 }).i; const m = home.model.rooms[r.room];[r.x, r.z] = homeToWorld(home, m.x, m.z); r.y = m.y; r.sx = r.x; r.sz = r.z; }
    this.group.add(person.group); person.group.visible = false; this.list.push(r); return r;
  }
  /** Where to look for them right now. */
  roomName(r: Resident) {
    const h = r.home; if (!h) return 'sidewalk'; const x = h.st.lx(r.x, r.z), z = h.st.lz(r.x, r.z), f = h.model.footprint; if (Math.abs(x) < f.w / 2 + 0.3 && Math.abs(z) < f.d / 2 + 0.3) return h.model.rooms[r.room].name;
    return Math.abs(x) < f.w / 2 + 5 && z > 0 && z < f.d / 2 + 8 ? 'front lawn' : Math.abs(x) < f.w / 2 + 5 && Math.abs(z) < f.d / 2 + 8 ? 'garden' : 'out on the street';
  }
  private go(r: Resident, m: Resident['mode'], t: number) { r.mode = m; r.t = t; if (m !== 'calm' && m !== 'flee') this.halt(r); if (m === 'calm') r.wait = 0; }
  private halt(r: Resident) { r.way.length = 0; r.stuck = 0; r.ghost = false; r.busy = false; this.jobs = this.jobs.filter(j => j.r !== r); }
  private static up(r: Resident) { return r.mode !== 'tossed' && r.mode !== 'dive' && r.mode !== 'down' && r.mode !== 'getup'; }
  private inside(r: Resident, h: Home, pad = 0) { return Math.abs(h.st.lx(r.x, r.z)) < h.model.footprint.w / 2 + pad && Math.abs(h.st.lz(r.x, r.z)) < h.model.footprint.d / 2 + pad; }

  /* ---------------- walls and ways ---------------- */
  /** Does anything that still stands (walls, fences, trunks) cross this line? Somebody already caught inside a hedge may leave it. */
  private blocked(x0: number, z0: number, x1: number, z1: number) {
    let hit = false; this.d.near((x0 + x1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, z1 - z0) / 2 + 0.05, s => { if (!hit && this.d.wallBetween(s, x0, z0, x1, z1) && !this.d.wallBetween(s, x0, z0, x0, z0)) hit = true; }); return hit;
  }
  /** One step that stops at walls and slides along them. 0 = stuck, 1 = slid, 2 = free. */
  private move(r: Resident, dx: number, dz: number, look = 0.28): 0 | 1 | 2 {
    const l = Math.hypot(dx, dz); if (l < 1e-6) return 2; const k = (l + look) / l; if (r.ghost || !this.blocked(r.x, r.z, r.x + dx * k, r.z + dz * k)) { r.x += dx; r.z += dz; return 2; }
    // Houses and fences stand square to the world axes.
    for (const a of Math.abs(dx) > Math.abs(dz) ? [0, 1] : [1, 0]) { const c = a ? dz : dx; if (Math.abs(c) < l * 0.12) continue; const e = c + Math.sign(c) * look; if (this.blocked(r.x, r.z, r.x + (a ? 0 : e), r.z + (a ? e : 0))) continue; if (a) r.z += c; else r.x += c; return 1; }
    return 0;
  }
  /** A* on a grid of free standing room, a slice per frame. Null = no way there. */
  private *search(x0: number, z0: number, x1: number, z1: number): Generator<void, P2[] | null> {
    const pad = 6, ox = clamp(Math.min(x0, x1) - pad, -LIM_X, LIM_X), oz = clamp(Math.min(z0, z1) - pad, -LIM_Z, LIM_Z), W = Math.ceil((clamp(Math.max(x0, x1) + pad, -LIM_X, LIM_X) - ox) / CELL) + 1, H = Math.ceil((clamp(Math.max(z0, z1) + pad, -LIM_Z, LIM_Z) - oz) / CELL) + 1; if (W * H > 40000) return null;
    const near: Structure[] = []; this.d.near(ox + W * CELL / 2, oz + H * CELL / 2, Math.hypot(W, H) * CELL / 2, s => { if (s.tag?.home || !this.d.wallBetween(s, x0, z0, x0, z0)) near.push(s); });
    const free = new Uint8Array(W * H), cost = new Float32Array(W * H).fill(1e9), from = new Int32Array(W * H).fill(-1), shut = new Uint8Array(W * H); const X = (i: number) => ox + i % W * CELL, Z = (i: number) => oz + Math.floor(i / W) * CELL; const cell = (x: number, z: number) => clamp(Math.round((x - ox) / CELL), 0, W - 1) + W * clamp(Math.round((z - oz) / CELL), 0, H - 1);
    const ok = (i: number) => { if (!free[i]) { const x = X(i), z = Z(i); free[i] = 1; for (const s of near) { const q = s.bp.radius + 0.4; if ((s.x - x) ** 2 + (s.z - z) ** 2 < q * q && (this.d.wallBetween(s, x - BODY, z, x + BODY, z) || this.d.wallBetween(s, x, z - BODY, x, z + BODY))) { free[i] = 2; break; } } } return free[i] === 1; };
    const a = cell(x0, z0), g = cell(x1, z1); free[a] = 1; const gx = X(g), gz = Z(g); const est = (i: number) => Math.hypot(X(i) - gx, Z(i) - gz); const heap: P2[] = [];
    const push = (f: number, i: number) => { let k = heap.length; heap.push([f, i]); while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break;[heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0], e = heap.pop()!; if (heap.length) { heap[0] = e; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break;[heap[k], heap[c]] = [heap[c], heap[k]]; k = c; } } return top[1]; };
    cost[a] = 0; push(est(a), a); let n = 0, end = -1;
    while (heap.length) {
      const i = pop(); if (shut[i]) continue; shut[i] = 1; if (est(i) < 0.65) { end = i; break; } if (++n % 60 === 0) yield; const cx = i % W, cz = Math.floor(i / W);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx, nz = cz + dz; if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= W || nz >= H) continue; const j = nx + W * nz; if (shut[j] || !ok(j) || (dx && dz && (!ok(cx + dx + W * cz) || !ok(cx + W * nz)))) continue;
        const c = cost[i] + CELL * (dx && dz ? 1.414 : 1); if (c < cost[j]) { cost[j] = c; from[j] = i; push(c + est(j), j); }
      }
    }
    if (end < 0) return null; const pts: number[] = []; for (let i = end; i >= 0; i = from[i]) pts.push(i); pts.reverse();
    // Pull the string tight.
    const line = (i: number, j: number) => { const l = Math.hypot(X(j) - X(i), Z(j) - Z(i)), m = Math.ceil(l / 0.15); for (let k = 1; k < m; k++) { const x = X(i) + (X(j) - X(i)) * k / m, z = Z(i) + (Z(j) - Z(i)) * k / m; if (!ok(cell(x, z))) return false; } return true; };
    const out: P2[] = []; let i = 0; while (i < pts.length - 1) { let j = Math.min(pts.length - 1, i + 30); while (j > i + 1 && !line(pts[i], pts[j])) j--; out.push([X(pts[j]), Z(pts[j])]); i = j; } return out.length ? out : [[x1, z1]];
  }
  /** Ask for a way to a point; `done` gets null when walls close it off. */
  private route(r: Resident, x: number, z: number, done: (w: P2[] | null) => void, urgent = false) { r.busy = true; const j = { r, run: this.search(r.x, r.z, x, z), x: r.x, z: r.z, done }; if (urgent) this.jobs.unshift(j); else this.jobs.push(j); }
  private think() { const j = this.jobs[0]; if (!j) return; const q = j.run.next(); if (!q.done) return; this.jobs.shift(); j.r.busy = false; j.done(Math.hypot(j.r.x - j.x, j.r.z - j.z) < 0.6 ? q.value : null); }
  /** A clear patch of grass in front of the house. */
  private lawn(h: Home): P2 {
    const f = h.model.footprint, dx = h.model.frontDoor[0]; let best: P2 | null = null, low = 1e9;
    for (const lz of [2.6, 3.5, 4.4, 5.4]) for (const o of [1.2, -1.2, 2.8, -2.8, 4.4, -4.4]) { const lx = clamp(dx + o, -f.w / 2, f.w / 2), [x, z] = homeToWorld(h, lx, f.d / 2 + lz); if (this.blocked(x - 0.5, z, x + 0.5, z) || this.blocked(x, z - 0.5, x, z + 0.5) || this.blocked(x + 0.5, z, x - 0.5, z)) continue; const q = this.rubble(x, z); if (q < 0.12) return [x, z]; if (q < low) { low = q; best = [x, z]; } }
    return best ?? homeToWorld(h, dx, f.d / 2 + 5.4);
  }
  private inRoom(r: Resident) { const h = r.home!, m = h.model.rooms[r.room]; return Math.abs(h.st.lx(r.x, r.z) - m.x) < m.w / 2 + 0.1 && Math.abs(h.st.lz(r.x, r.z) - m.z) < m.d / 2 + 0.1; }
  private settled(r: Resident) {
    if (r.path) { const p = r.path; return Math.abs((p.axis === 'x' ? r.z : r.x) - p.at) < 0.5; }
    if (r.spot === 'here' && r.wait > 0) return true; if (r.home!.st.destroyed > WRECKED || (r.spot === 'lawn' && r.wait > 0)) return r.spot === 'lawn' && Math.hypot(r.x - r.sx, r.z - r.sz) < 1.2; return this.inRoom(r);
  }
  /** Back to the room; if that is gone or walled off, to the lawn; if there is no way at all, stay put and try again later. */
  private home(r: Resident, urgent = false) {
    const h = r.home!, bad = h.st.destroyed > WRECKED; const lawn = () => {
      const [x, z] = this.lawn(h); this.route(r, x, z, w => { if (w) { r.way = w; r.spot = 'lawn'; [r.sx, r.sz] = w[w.length - 1]; r.wait = 12; r.fails = 0; return; } r.spot = 'here'; r.wait = 4 + r.fails * 2; if (++r.fails > 1 && h.st.destroyed > 0.5) { r.way = [[x, z]]; r.ghost = true; r.spot = 'lawn'; r.sx = x; r.sz = z; r.wait = 12; } }, urgent);
    };
    if (bad || urgent) { lawn(); return; } const m = h.model.rooms[r.room], [x, z] = homeToWorld(h, m.x, m.z); this.route(r, x, z, w => { if (w) { r.way = w; r.spot = 'room'; r.sx = x; r.sz = z; r.fails = 0; } else if (this.inside(r, h) || r.mode !== 'calm') { r.spot = 'here'; r.wait = 8; } else lawn(); });
  }
  /** Walk the current way. Returns the speed really made. */
  private follow(r: Resident, pace: number, dt: number) {
    const [x, z] = r.way[0], ex = x - r.x, ez = z - r.z, l = Math.hypot(ex, ez); if (l < 0.1) { r.way.shift(); if (!r.way.length) r.ghost = false; return pace; } const s = Math.min(l, pace * dt);
    r.yaw = turn(r.yaw, Math.atan2(ex, ez), dt * 9); if (this.move(r, ex / l * s, ez / l * s, 0.12)) { r.stuck = 0; return pace; } r.stuck += dt; if (r.stuck > 0.6) { this.halt(r); r.wait = Math.min(r.wait, 0.5); r.spot = 'room'; } return 0;
  }

  /* ---------------- rubble, blasts, collapses ---------------- */
  /** Height of the rubble somebody would stand on. */
  private rubble(x: number, z: number) {
    const h = this.d['ph'].heap, g = this.d.ground(x, z); let top = 0; for (const a of this.d['actors']) { if (a.dead || !a.body || Math.abs(a.cur[0] - x) > a.r || Math.abs(a.cur[2] - z) > a.r) continue; const b = a.bp, y0 = h[b + 9], y1 = h[b + 13], ex = (h[b + 12] - h[b + 8]) * 0.1, ez = (h[b + 14] - h[b + 10]) * 0.1; if (y1 - y0 > 0.6 || y1 - g > 1.1 || x < h[b + 8] + ex || x > h[b + 12] - ex || z < h[b + 10] + ez || z > h[b + 14] - ez || a.v[0] ** 2 + a.v[1] ** 2 + a.v[2] ** 2 > 1) continue; if (y1 - g > top) top = y1 - g; } return top;
  }
  private floor(r: Resident) { return this.d.ground(r.x, r.z) + r.rub; }
  private toss(r: Resident, vx: number, vy: number, vz: number, t = 3) {
    if (r.person.holding) this.dropBox(r); this.go(r, 'tossed', t); r.vx = vx; r.vy = vy; r.vz = vz; r.person.setState('dive'); this.onHit(r);
  }
  private dropBox(r: Resident) {
    const src = r.person['box'] as THREE.Mesh, m = new THREE.Mesh(src.geometry, src.material); m.castShadow = m.receiveShadow = true; m.position.set(r.x, r.y + 1.15, r.z); m.rotation.y = r.yaw; r.person.holding = false; this.group.add(m); this.boxes.push({ m, vx: Math.sin(r.yaw) * 2 + r.vx * 0.4, vy: 3.5, vz: Math.cos(r.yaw) * 2 + r.vz * 0.4, flying: true });
    if (this.boxes.length > 12) this.group.remove(this.boxes.shift()!.m);
  }
  private flyBoxes(dt: number) {
    for (const b of this.boxes) if (b.flying) { const p = b.m.position; b.vy -= 9.81 * dt; if (this.blocked(p.x, p.z, p.x + b.vx * dt, p.z + b.vz * dt)) b.vx = b.vz = 0; p.x += b.vx * dt; p.y += b.vy * dt; p.z += b.vz * dt; b.m.rotation.x += dt * 7; b.m.rotation.z += dt * 4; const f = this.d.ground(p.x, p.z) + 0.03; if (p.y < f) { p.y = f; b.flying = false; b.m.rotation.x = b.m.rotation.z = 0; } }
  }
  /** An explosion at x,z: thrown when close, running when near. */
  blast(x: number, z: number, r: number) {
    for (const p of this.list) {
      const dx = p.x - x, dz = p.z - z, q = Math.hypot(dx, dz); if (q > r * 2 || p.mode === 'tossed') continue; const ux = q > 0.05 ? dx / q : 1, uz = q > 0.05 ? dz / q : 0;
      if (q < r * 0.7) { const k = 1 - q / r; this.onVoice('scream', p); this.toss(p, ux * (3 + 6 * k), 3 + 3 * k, uz * (3 + 6 * k)); continue; }
      if (!Residents.up(p)) continue; this.onVoice(Math.random() < 0.5 ? 'gasp' : 'scream', p);
      if (p.customer) { if (q < r * 1.2) { p.vx = ux * 4; p.vz = uz * 4; p.vy = 2.6; p.yaw = Math.atan2(ux, uz); this.go(p, 'dive', 2); p.person.setState('dive'); } continue; }
      this.halt(p); this.go(p, 'flee', 2 + Math.random()); p.person.setState('panic'); p.vx = ux; p.vz = uz;
    }
  }
  /** Homes that suddenly lose a good part of themselves empty in a hurry. */
  private watch() {
    for (const w of this.watched) {
      const v = w.h.st.destroyed; if (v - w.ref > 0.08 || (w.ref < WRECKED && v >= WRECKED)) { w.ref = v; w.t = this.clock; for (const r of this.list) if (r.home === w.h && Residents.up(r) && (r.mode !== 'flee' || !r.way.length) && !r.busy && this.inside(r, w.h, 0.4)) { this.halt(r); this.go(r, 'flee', 2.5); r.person.setState('panic'); r.vx = r.vz = 0; this.onVoice('scream', r); this.home(r, true); } }
      else if (this.clock - w.t > 0.6) { w.ref = v; w.t = this.clock; }
    }
  }
  /** Falling and flying pieces knock people over. */
  private debris(car: CarInfo, cam: THREE.Vector3) {
    if (!this.d.stats.awake) return; const near = this.list.filter(r => Residents.up(r) && r.safe <= 0 && (Math.hypot(r.x - cam.x, r.z - cam.z) < 70 || Math.hypot(r.x - car.pos[0], r.z - car.pos[2]) < 50)); if (!near.length) return; const h = this.d['ph'].heap;
    for (const a of this.d['actors']) {
      if (a.dead || a.asleep || a.frozen || !a.body || a.mass < 7) continue; const v = Math.hypot(a.v[0], a.v[1], a.v[2]); if (v < 2.6) continue; const b = a.bp;
      for (const r of near) if (r.x > h[b + 8] - 0.1 && r.x < h[b + 12] + 0.1 && r.z > h[b + 10] - 0.1 && r.z < h[b + 14] + 0.1 && h[b + 9] < r.y + 1.7 && h[b + 13] > r.y + 0.3 && r.safe <= 0) { const k = Math.min(0.5, 4.5 / v) * Math.min(1, 0.4 + a.mass / 60); r.safe = 1; this.onVoice('yelp', r); this.toss(r, a.v[0] * k, 1.6, a.v[2] * k); }
    }
  }

  update(dt: number, car: CarInfo, cam: THREE.Vector3) {
    this.clock += dt; this.frame++; this.watch(); this.think(); this.debris(car, cam); this.flyBoxes(dt); let slot = 0;
    for (const r of this.list) {
      const dx = r.x - car.pos[0], dz = r.z - car.pos[2], d = Math.hypot(dx, dz); const vis = Math.hypot(r.x - cam.x, r.z - cam.z) < this.range; r.person.group.visible = vis; slot++;
      r.t -= dt; r.safe -= dt; r.wait -= dt; if (!vis && d > 60 && r.mode === 'calm' && !r.path && !r.way.length && this.settled(r)) continue; const sp = Math.hypot(car.vel[0], car.vel[2]); const grounded = Residents.up(r);
      if (vis && this.d.stats.actors && (d < 60 || r.rub || (r.home && r.home.st.destroyed > 0.02)) && (this.frame + slot * 3) % 12 === 0) r.rub = this.rubble(r.x, r.z); else if (!vis) r.rub = 0;
      const lx = dx * car.right[0] + dz * car.right[2], lz = dx * car.fwd[0] + dz * car.fwd[2]; const under = Math.abs(lx) < car.half[0] + 0.25 && Math.abs(lz) < car.half[2] + 0.25;
      if (grounded && r.safe <= 0) {
        // closest approach of the car within the next 1.1 s
        const t = sp > 0.5 ? clamp((dx * car.vel[0] + dz * car.vel[2]) / (sp * sp), 0, 1.1) : 0; const cx = dx - car.vel[0] * t, cz = dz - car.vel[2] * t, miss = Math.hypot(cx, cz);
        if (under && car.pos[1] < r.y + 1.6) {
          if (sp > 3) { const s = Math.min(9, 2.5 + sp * 0.35), o = Math.sign(lx) || 1; this.onVoice('scream', r); this.toss(r, car.vel[0] * 0.45 + car.right[0] * o * s * 0.5, 3 + sp * 0.12, car.vel[2] * 0.45 + car.right[2] * o * s * 0.5); }
          else { const o = Math.sign(lx) || 1, k = car.half[0] + 0.3 - Math.abs(lx), e = Math.sign(lz) || 1, q = car.half[2] + 0.3 - Math.abs(lz); if (this.move(r, car.right[0] * o * k, car.right[2] * o * k, 0.1) !== 2) this.move(r, car.fwd[0] * e * q, car.fwd[2] * e * q, 0.1); }
        } else if (sp > 5 && miss < 1.9 && t < 0.62 && d < 16) {
          const sx = -car.vel[2] / sp, sz = car.vel[0] / sp, off = cx * sx + cz * sz; let o = Math.sign(off) || (Math.random() < 0.5 ? 1 : -1); if (Math.abs(off) < 0.6 && this.blocked(r.x, r.z, r.x + sx * o * 1.4, r.z + sz * o * 1.4) && !this.blocked(r.x, r.z, r.x - sx * o * 1.8, r.z - sz * o * 1.8)) o = -o;
          r.vx = sx * o * 5.2; r.vz = sz * o * 5.2; r.vy = 2.6; r.yaw = Math.atan2(r.vx, r.vz); this.go(r, 'dive', 2); r.person.setState('dive'); this.onVoice('yelp', r);
        } else if (sp > 6 && d < 15 && r.mode !== 'flee' && miss < 5 && !r.customer) { this.halt(r); this.go(r, 'flee', 1.6 + Math.random()); r.person.setState('panic'); this.onVoice(Math.random() < 0.5 ? 'gasp' : 'scream', r); const o = Math.random() - 0.5; r.vx = dx / d + car.right[0] * o; r.vz = dz / d + car.right[2] * o; }
      }
      let move = 0;
      switch (r.mode) {
        case 'tossed': case 'dive': {
          // Whoever ends up in the car's way rolls over the roof.
          if (r.mode === 'tossed' && under && sp > 2 && r.y < car.pos[1] + car.half[1] * 2) r.vy = Math.max(r.vy, 4.5);
          r.vy -= 9.81 * dt; r.y += r.vy * dt; if (r.vy > 0 && r.y > 0.75 && r.home && !under && r.home.st.destroyed < 0.3 && this.inside(r, r.home)) { r.y = Math.min(r.y, 0.8); r.vy = 0; } if (!this.move(r, r.vx * dt, r.vz * dt, 0.35)) { const k = r.mode === 'tossed' ? -0.2 : 0; r.vx *= k; r.vz *= k; }
          const f = this.floor(r); if (r.y <= f && r.vy < 0) { r.y = f; if (r.mode === 'tossed' && r.vy < -3) { r.vy *= -0.3; r.vx *= 0.5; r.vz *= 0.5; } else { this.go(r, 'down', 0.9 + Math.random() * 0.8); r.person.setState('down'); } } break;
        }
        case 'down': { const k = Math.max(0, 1 - 5 * dt); r.vx *= k; r.vz *= k; this.move(r, r.vx * dt, r.vz * dt); if (r.t <= 0) { this.go(r, 'getup', 0.9); r.person.setState('getup'); r.safe = 1.4; } break; }
        case 'getup': if (r.t <= 0) { this.go(r, 'angry', r.customer ? 1.8 : 4.5); r.person.setState('angry'); this.onVoice('angry', r); if (Math.random() < 0.8) this.onSay(r, LINES[Math.floor(Math.random() * LINES.length)]); } break;
        case 'flee': {
          if (r.way.length) { move = this.follow(r, 4.6, dt); if (!r.way.length) this.go(r, 'angry', 3); }
          else if (!r.busy) {
            const l = Math.hypot(r.vx, r.vz); if (l > 0.01) { const ux = r.vx / l, uz = r.vz / l; if (this.move(r, ux * 4.6 * dt, uz * 4.6 * dt)) { move = 4.6; r.yaw = turn(r.yaw, Math.atan2(ux, uz), dt * 10); } else { let o = -uz * dx + ux * dz > 0 ? 1 : -1; if (this.blocked(r.x, r.z, r.x - uz * o * 0.6, r.z + ux * o * 0.6)) o = -o; if (this.blocked(r.x, r.z, r.x - uz * o * 0.6, r.z + ux * o * 0.6)) r.vx = r.vz = 0; else { r.vx = -uz * o; r.vz = ux * o; } } }
            if (r.t <= 0) this.go(r, 'angry', 3);
          }
          if ((r.mode as Resident['mode']) === 'angry') { r.person.setState('angry'); if (d < 25) this.onVoice('angry', r); } break;
        }
        case 'angry': r.yaw = turn(r.yaw, Math.atan2(-dx, -dz), dt * 6); if (r.t <= 0) { this.go(r, 'calm', 2); r.person.setState('idle'); } break;
        case 'happy': r.yaw = turn(r.yaw, Math.atan2(-dx, -dz), dt * 5); if (r.t <= 0) { this.go(r, 'calm', 4); r.person.setState('idle'); } break;
        default: move = this.calm(r, dt, dx, dz, d, sp, vis);
      }
      r.x = clamp(r.x, -LIM_X, LIM_X); r.z = clamp(r.z, -LIM_Z, LIM_Z); if (Residents.up(r)) r.y += clamp(this.floor(r) - r.y, -3 * dt, 3 * dt); r.speed = move;
      if (vis) { r.person.group.position.set(r.x, r.y, r.z); r.person.group.rotation.y = r.yaw; r.person.update(dt, move); }
    }
  }
  private pose(r: Resident, s: 'idle' | 'walk' | 'run' | 'wave') { if (r.person.state !== s) r.person.setState(s); }
  private calm(r: Resident, dt: number, dx: number, dz: number, d: number, sp: number, vis: boolean): number {
    const face = () => { r.yaw = turn(r.yaw, Math.atan2(-dx, -dz), dt * 5); this.pose(r, 'wave'); return 0; }; const hurry = r.customer && !this.settled(r);
    // The pizza is right here: no need to go in first.
    if (r.customer && d < 9 && sp < 4 && !this.inside(r, r.home!)) { this.halt(r); return face(); }
    if (r.way.length) { const v = this.follow(r, hurry || (r.ghost && r.home) ? 2.7 : r.pace, dt); this.pose(r, v ? (v > 2 ? 'run' : 'walk') : 'idle'); return v; }
    if (!this.settled(r)) {
      if (!r.busy && r.wait <= 0 && this.jobs.length < 8) {
        if (r.home) this.home(r); else { const p = r.path!, x = p.axis === 'x' ? clamp(r.x, p.a, p.b) : p.at, z = p.axis === 'x' ? p.at : clamp(r.z, p.a, p.b); r.pace = 1.35; this.route(r, x, z, w => { if (w) { r.way = w; r.way.push([x, z]); r.fails = 0; return; } r.wait = 5; if (++r.fails > 1) { if (!vis) { r.x = x; r.z = z; } else { r.way = [[x, z]]; r.ghost = true; } r.fails = 0; } }); }
      }
      if (r.customer && d < 26) return face(); this.pose(r, 'idle'); return 0;
    }
    if (r.path) { const p = r.path, v = 1.35, k = p.axis === 'x' ? 'x' : 'z', o = k === 'x' ? 'z' : 'x'; r[k] += p.dir * v * dt; r[o] += clamp(p.at - r[o], -1.2 * dt, 1.2 * dt); if ((p.dir > 0 && r[k] > p.b) || (p.dir < 0 && r[k] < p.a)) p.dir *= -1; r.yaw = turn(r.yaw, p.axis === 'x' ? p.dir * Math.PI / 2 : p.dir > 0 ? 0 : Math.PI, dt * 6); this.pose(r, 'walk'); return v; }
    if (r.customer && d < 26) return face(); this.pose(r, 'idle');
    if (r.t <= 0 && this.inRoom(r)) { r.t = 3 + Math.random() * 6; const h = r.home!, m = h.model.rooms[r.room]; const cx = Math.max(0, Math.min(m.w, 3) / 2 - 0.7), cz = Math.max(0, Math.min(m.d, 3) / 2 - 0.7); r.pace = 1; const p = homeToWorld(h, m.x + (Math.random() * 2 - 1) * cx, m.z + (Math.random() * 2 - 1) * cz); if (!this.blocked(r.x, r.z, p[0], p[1])) r.way = [p]; }
    return 0;
  }
  celebrate(r: Resident) { this.go(r, 'happy', 7); r.person.holding = true; r.person.setState('celebrate'); r.customer = false; this.onVoice('happy', r); }
}
const turn = (a: number, b: number, k: number) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + clamp(d, -k, k); };
const LINES = ['MY SOFA!', 'I had the door open!', 'That was load-bearing!', 'We JUST painted!', 'Use the doorbell!', 'I own a mailbox, you know!', 'Zero stars!', 'My gnome!', 'You missed the driveway!', 'I am calling your manager!', 'Not the good china!', 'It was thirty minutes OR free!', 'Who parks like that?!', 'My security deposit!', 'There is a DOOR!', 'Again?!'];
