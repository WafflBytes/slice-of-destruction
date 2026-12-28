import * as THREE from 'three';
import { Vehicle, type DriveInput } from '../car/vehicle.ts';
import { type CarModel, buildDeliveryCar } from '../car/carModel.ts';
import { buildPizzaBox } from '../car/people.ts';
import { Destruction, type RamHit, type Structure } from '../core/destruct.ts';
import { MATS, Mat } from '../core/materials.ts';
import { type V3, clamp, lerp, smooth } from '../core/math.ts';
import { FIXED_DT, Layer, Physics } from '../core/physics.ts';
import { StructRenderer, structUniforms } from '../core/structRender.ts';
import { GameAudio } from '../fx/audio.ts';
import { Environment, type Quality } from '../fx/env.ts';
import { Particles } from '../fx/particles.ts';
import { Hud, type HudState } from '../ui/hud.ts';
import { Ground } from '../world/ground.ts';
import { BOUNDS, GAS, PIZZERIA, ROAD_W, roads } from '../world/layout.ts';
import { buildTextures } from '../world/textures.ts';
import { Cars } from './cars.ts';
import { Input } from './input.ts';
import { type Order, Orders, rankFor } from './orders.ts';
import { type Resident, Residents } from './residents.ts';
import { type Home, type PropTag, Town } from './town.ts';

/** Rendering resolution relative to what the picture quality asks for: goes down step by step while the graphics card cannot keep up. */
const SCALES = [1, 0.85, 0.72, 0.6];
/** A sensible first picture quality: graphics built into the processor get the light one. */
function guessQuality(r: THREE.WebGLRenderer): Quality {
  const gl = r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), n = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (/nvidia|geforce|quadro|radeon (rx|pro)|\barc\b/i.test(n)) return /quadro|\bmx ?\d|gt ?\d{3}\b|gtx ?[4-9]\d\d\b/i.test(n) ? 1 : 2;
  return /intel|radeon|adreno|mali|swiftshader|basic render|llvmpipe/i.test(n) ? 0 : 2;
}
const CAPACITY = 262144; const G = 9.81;
interface Loose { o: THREE.Object3D; body: any; bp: number; mp: number; order: Order | null; t: number; box: boolean; v: V3; still: number; told?: boolean }
type CamMode = 'chase' | 'far' | 'hood';

export class Game {
  renderer!: THREE.WebGLRenderer; scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(62, 1, 0.12, 1600);
  ph!: Physics; sr!: StructRenderer; d!: Destruction; env!: Environment; fx!: Particles; ground!: Ground; town!: Town; cars!: Cars; res!: Residents; orders!: Orders; car!: Vehicle; model!: CarModel; hud: Hud; audio = new GameAudio(); input: Input;
  mode: 'shift' | 'free' = 'free'; playing = false; paused = false; private started = false;
  time = 0; timeLeft = 0; cash = 0; damageBill = 0; combo = 0; comboLeft = 0; bestCombo = 0; topSpeed = 0; airTime = 0; thrown = 0; run = 0; homesCrossed = 0; hp = 0; radio = true;
  private acc = 0; private last = 0; private trauma = 0; private camMode: CamMode = 'chase'; private camPos = new THREE.Vector3(); private camYaw = 0; private slowT = 0; private autoSlow = 0; private slowCd = 0; private inside: Home | null = null; private insideK = 0;
  private loose: Loose[] = []; private bombs: { t: number; x: number; y: number; z: number; r: number }[] = []; private jets: { x: number; z: number; t: number }[] = []; private fires: { x: number; y: number; z: number; t: number; s: number }[] = [];
  private lamps: THREE.PointLight[] = []; private lampT = 0; private counts = new Map<string, number>(); private marker = new THREE.Group(); private smokeT = 0; private hornOn = false; private crashCd = 0; private hits: RamHit[] = []; private dentT = 0; private lowTime = 11; private reloadHint = false; private stuckT = 0;
  private quality = -1; private scrapeK = 0; private lookBack = false; private lookT = 0; private recoverCd = 0; private lastRecover = { t: -99, x: 0, z: 0 }; private seen = new Set<string>(); private wallHit = new Map<number, number>(); private simTime = 0;
  readonly perf = { phys: 0, frame: 0, worst: 0 };

  constructor(private canvas: HTMLCanvasElement, ui: HTMLElement) { this.hud = new Hud(ui); this.input = new Input(canvas); }

  async load() {
    const tick = (p: number, l: string) => { this.hud.setLoading(p, l); return new Promise<void>(r => { let done = false; const f = () => { if (!done) { done = true; r(); } }; requestAnimationFrame(() => setTimeout(f)); setTimeout(f, 60); }); };
    this.hud.screen('loading'); await tick(0.02, 'Preheating'); const S = this.hud.settings;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); r.setPixelRatio(Math.min(devicePixelRatio, 1.5)); r.setSize(innerWidth, innerHeight, false); r.shadowMap.enabled = true; r.info.autoReset = false; r.debug.checkShaderErrors = import.meta.env.DEV; if (!S.picked) S.quality = guessQuality(r);
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.env = new Environment(r, this.scene, this.camera, S.quality); this.env.prewarm(); await tick(0.08, 'Mixing paint'); const tex = buildTextures(r); await tick(0.18, 'Tossing dough');
    this.ph = await Physics.create(); this.sr = new StructRenderer(CAPACITY, tex); this.scene.add(this.sr.group); this.fx = new Particles(S.quality); this.scene.add(this.fx.group);
    this.d = new Destruction(this.ph, this.sr, this.fx, { onBreak: this.onBreak, onImpact: (m, x, y, z, dv, mass) => { if (dv > 2) this.audio.impact(MATS[m].sound, x, y, z, dv, mass); }, onCollapse: (x, y, z, mass) => { this.audio.collapse(x, y, z, mass); this.town.slabs.hit(x, 0, z, mass * G * Math.max(1, y)); const near = 1 - clamp(Math.hypot(x - this.car.pos[0], z - this.car.pos[2]) / 40, 0, 1); this.shake(near * Math.min(0.5, mass / 9000)); this.fx.dust(x, Math.max(0.5, y * 0.5), z, 0, 0.6, 0, 2.2, Math.min(1, mass / 2500), 0.82, 0.78, 0.72); }, onCreak: (x, y, z, a) => this.audio.creak(x, y, z, a) }, CAPACITY);
    this.ground = new Ground(r); this.scene.add(this.ground.group); await tick(0.24, 'Paving streets');
    const W = Layer.World; this.ph.body(this.ph.box([400, 5, 400], 1), [0, -5, 0], [0, 0, 0, 1], false, W, { friction: 0.9 }); for (const s of [-1, 1]) { this.ph.body(this.ph.box([2, 20, 400], 1), [s * (BOUNDS.x + 2), 20, 0], [0, 0, 0, 1], false, W, { friction: 0.1 }); this.ph.body(this.ph.box([400, 20, 2], 1), [0, 20, s * (BOUNDS.z + 2)], [0, 0, 0, 1], false, W, { friction: 0.1 }); }
    this.town = new Town(this.ph, this.d); this.scene.add(this.town.group); for (const [p, l] of this.town.build()) await tick(0.26 + p * 0.5, l);
    for (const h of this.town.homes) { const m = h.model; this.ground.setHouse(h.lot.id, m.frontDoor[0] - 2.4, m.frontDoor[2] + 2, m.footprint.w, m.footprint.d); }
    const slabs = this.town.slabs; this.d.ground = (x, z) => slabs.floor(x, z); this.fx.floor = (x, z) => slabs.floor(x, z); this.fx.sky = (x, _y, z) => { const h = this.homeAt(x, z); return h ? 0.35 + 0.65 * smooth(0.05, 0.4, h.st.destroyed) : 1; };
    slabs.onRemoved = (x, y, z, q) => this.d.thaw(x, y, z, q); slabs.onChips = (x, y, z, n) => { this.fx.chips(MATS[Mat.Concrete].chip, x, y, z, 0, 3, 0, n, 3); this.fx.dust(x, y + 0.2, z, 0, 0.8, 0, 1, 0.7, 0.72, 0.7, 0.66); };
    await tick(0.78, 'Parking cars'); this.cars = new Cars(this.ph, this.d, (_c, x, y, z, dv) => { this.audio.impact('metal', x, y, z, dv, 900); if (dv > 3) { this.fx.sparks(x, y + 0.4, z, 0, 1, 0, 10); this.count('Parked and moving cars'); this.bill(900 * dv); this.score(1); } }); this.scene.add(this.cars.group);
    this.cars.onLoose = (m, half, mass, v) => this.throwLoose(m, half, mass, v); this.cars.onWreck = (x, y, z) => { this.fires.push({ x, y: y + 0.3, z, t: 20, s: 0.7 }); this.count('Cars written off'); this.bill(14000); this.audio.explosion(x, y, z, 2.5); };
    this.town.parked.forEach((p, i) => this.cars.add(p.x, p.z, p.yaw, i)); for (let i = 0; i < 7; i++) this.cars.addTraffic(i);
    await tick(0.86, 'Waking the neighbours'); this.res = new Residents(this.town, this.d); this.scene.add(this.res.group); this.orders = new Orders(this.res);
    this.res.onVoice = (k, p) => this.audio.voice(k, p.x, p.y + 1.6, p.z, p.pitch); this.res.onSay = (p, t) => { const s = this.project(p.x, p.y + 1.95, p.z); if (s && !s.behind && s.dist < 45) this.hud.popup(t, s.x, s.y, 'chaos'); }; this.res.onHit = p => { this.count('Startled residents (unharmed)'); this.hud.toast(`${p.name} is fine. Annoyed, but fine.`, 'chaos'); this.shake(0.25); };
    this.model = buildDeliveryCar(); this.scene.add(this.model.group); const sp = PIZZERIA.spawn; this.car = new Vehicle(this.ph, this.model.spec, [sp.x, 0.05, sp.z], sp.yaw, (x, z) => this.ground.surfaceAt(x, z)); this.model.setLights(true, false, false);
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xffc98a, 0, 9, 1.6); l.position.set(0, -50, 0); this.lamps.push(l); this.scene.add(l); } this.buildMarker();
    const mats = new Set<THREE.Material>([...this.sr.materials, ...this.town.slabs.materials, ...this.ground.materials, ...this.model.materials]); for (const c of this.cars.list) for (const m of c.model.materials) mats.add(m); for (const p of this.res.list) for (const m of p.person.materials) mats.add(m); this.env.register([...mats]);
    await tick(0.93, 'Sharpening shadows'); this.wire(); this.applySettings(); this.camPos.set(sp.x - 16, 7, sp.z + 14); this.resetCamera(); this.res.update(0.016, this.carInfo(), this.camera.position); this.d.frame(1); this.sr.flush(); this.env.focusOn = false; this.fx.attach(this.env); this.env.beforeRender = () => this.sr.cull(this.camera, this.env.shadows); this.env.update(0.016, new THREE.Vector3(...this.car.pos)); await this.env.compile(); this.env.render(0.016); await tick(1, 'Order up');
    this.last = performance.now(); this.renderer.setAnimationLoop(() => this.frame()); this.hud.screen('title');
  }

  private wire() {
    addEventListener('resize', () => { this.renderer.setSize(innerWidth, innerHeight, false); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.env.resize(innerWidth, innerHeight); });
    const h = this.hud; h.onStart = m => this.started ? this.reload(m) : this.start(m); h.onClockOut = () => this.finish(); h.onUi = k => { if (k !== 'countdown') this.audio.ui(k); }; h.onResume = () => this.pause(false); h.onRestart = () => this.reload(this.mode); h.onQuit = () => this.reload(null); h.onSettings = () => this.applySettings();
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.playing && !this.paused) this.pause(true); }); addEventListener('pointerdown', () => this.audio.resume(), { once: false }); addEventListener('keydown', () => this.audio.resume());
  }
  private scale = 0; private pace = 1 / 60; private paceT = 0; private best = 0;
  private resolution() { this.renderer.setPixelRatio(Math.min(devicePixelRatio, [0.75, 1, 1.5][this.quality]) * SCALES[this.scale]); this.env.resize(innerWidth, innerHeight); }
  /** Trades resolution for speed. dt = real time since the last frame, cpu = seconds of it spent in script: fewer pixels do not help a slow processor. */
  private govern(dt: number, cpu: number) {
    if (this.quality === 2 && this.hud.settings.picked) return; // asked for by hand: the full picture, whatever it costs
    if (dt > 0.09 || document.hidden) dt = Math.min(dt, 0.09); this.pace += (dt - this.pace) * 0.04; this.paceT += dt; if (this.paceT < 2.5) return;
    if (this.pace > 1 / 42 && cpu < this.pace * 0.6 && this.scale < SCALES.length - 1) { this.scale++; this.best = this.scale; } // too slow: remember that the step above was too much
    else if (this.pace < 1 / 57 && this.scale > this.best && this.paceT > 12) this.scale--; else return;
    this.paceT = 0; this.pace = 1 / 50; this.resolution();
  }
  private applySettings() {
    const s = this.hud.settings; if (s.quality !== this.quality) { this.quality = s.quality; this.scale = this.best = 0; this.paceT = 0; this.pace = 1 / 60; this.env.setQuality(s.quality); this.resolution(); this.ground.setQuality(s.quality); this.res.range = [55, 80, 95][s.quality]; this.cars.range = [130, 200, 260][s.quality]; this.cars.sharp = [16, 32, Infinity][s.quality]; for (const o of [this.model, ...this.cars.list.map(c => c.model), ...this.res.list.map(r => r.person)]) o.crisp(s.quality === 2); }
    this.audio.setVolumes(s.master, s.music, s.sfx); }
  /** A fresh town is a fresh page: every brick has to go back where it was. */
  private reload(m: 'shift' | 'free' | null) { try { if (m) sessionStorage.setItem('sod-autostart', m); else sessionStorage.removeItem('sod-autostart'); } catch { /* private mode */ } location.reload(); }

  start(mode: 'shift' | 'free') {
    if (this.started) return; this.started = true; this.mode = mode; this.playing = true; this.paused = false; this.input.capture = true; this.input.sync(); this.env.cut(); this.timeLeft = mode === 'shift' ? 150 : 0; this.audio.resume(); this.audio.radio(this.radio); this.hud.screen('play'); this.orders.reload(0); this.camYaw = PIZZERIA.spawn.yaw; this.audio.ui('ticket');
    this.hud.toast(mode === 'shift' ? 'Four pizzas on board. The shortest route is a straight line.' : 'Free roam. No clock, no conscience.', 'info');
  }
  pause(on: boolean) { if (!this.playing) return; this.paused = on; this.input.capture = !on; this.audio.suspend(on); this.hud.screen(on ? 'pause' : 'play'); if (!on) this.input.sync(); this.last = performance.now(); }
  private finish() {
    if (!this.playing) return; this.playing = false; if (this.paused) { this.paused = false; this.audio.suspend(false); } this.input.capture = false; this.scrapeK = 0; this.audio.scrape(0); this.audio.radio(false); this.audio.horn(false); const s = [...this.counts].sort((a, b) => b[1] - a[1]).slice(0, 9);
    this.hud.results({ mode: this.mode, deliveries: this.orders.delivered, cash: this.cash, propertyDamage: this.damageBill, homes: this.homesCrossed, bestCombo: this.bestCombo, topSpeed: this.topSpeed * 3.6, airTime: this.airTime, thrown: this.thrown, rank: rankFor(this.cash, this.damageBill, this.orders.delivered.length), breakdown: s }); this.hud.screen('results');
  }

  /* ---------------- events ---------------- */
  private count(k: string, n = 1) { this.counts.set(k, (this.counts.get(k) ?? 0) + n); }
  private bill(v: number) { this.damageBill += v; }
  /** The combo counts events (a wall, a piece of furniture, a fence, a car), not splinters. */
  private score(v: number) { if (!this.playing) return; this.combo += v; this.comboLeft = Math.min(1, this.comboLeft + (v >= 1 ? 0.4 : v > 0.1 ? 0.12 : 0)); if (this.combo > this.bestCombo) this.bestCombo = this.combo; }
  private homeAt(x: number, z: number, m = 0): Home | null { for (const h of this.town.homes) { if (Math.abs(h.x - x) + Math.abs(h.z - z) > 24) continue; if (Math.abs(h.st.lx(x, z)) < h.model.footprint.w / 2 - m && Math.abs(h.st.lz(x, z)) < h.model.footprint.d / 2 - m) return h; } return null; }
  private onBreak = (m: number, x: number, y: number, z: number, e: number, byCar: boolean, value: number, s: Structure, i: number) => {
    this.damageBill += value; if (e > 0) this.audio.break(MATS[m].sound, x, y, z, e); const tag = s.tag as (PropTag & { home?: boolean }) | null; const p = s.bp.pieces[i];
    if (tag?.home) { if (p.group > 0) this.count('Furniture parts'); else if (m === Mat.Timber) this.count('Load-bearing studs'); else if (m === Mat.Glass) this.count('Windows'); else if (m === Mat.Drywall) this.count('Drywall sheets'); else if (m === Mat.Brick) this.count('Brickwork'); else if (m === Mat.Shingle || m === Mat.Tile) this.count('Roof and tile'); }
    else if (tag?.kind) {
      if (s.broken === 1) this.count(PROP_NAMES[tag.kind] ?? 'Garden fixtures');
      if (tag.water && !tag.used) { tag.used = true; this.jets.push({ x: s.x, z: s.z, t: 26 }); this.ground.stain(s.x, s.z, 5, 'water'); this.hud.toast('Hydrant down. Free car wash.', 'chaos'); }
      if (tag.explosive && !tag.used && e > 0 && m === Mat.Metal) { tag.used = true; this.bombs.push({ t: 0.16 + Math.random() * 0.2, x: s.x, y: 0.8, z: s.z, r: tag.explosive }); }
    }
    if (byCar && this.playing) {
      const id = s.id, g = p.group, key = `${id}:${g}`; let v = 0.005;
      if (g === 0 && tag?.home) { if (this.simTime - (this.wallHit.get(id) ?? -9) > 0.5) v = 1; this.wallHit.set(id, this.simTime); } else if (!this.seen.has(key)) { this.seen.add(key); v = g === 0 ? 1 : p.mass > 8 ? 0.5 : 0.1; }
      this.score(v);
    }
  };
  private explode(b: { x: number; y: number; z: number; r: number }) {
    this.d.explode(b.x, b.y, b.z, b.r, 1.2 + b.r * 0.12); this.audio.explosion(b.x, b.y, b.z, b.r); this.town.slabs.blast(b.x, b.z, b.r); this.cars.blast(b.x, b.z, b.r); this.res.blast(b.x, b.z, b.r); this.score(2); this.ground.stain(b.x, b.z, b.r * 0.55, 'scorch'); for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28, q = Math.random() * b.r * 0.35; this.fx.fire(b.x + Math.cos(a) * q, b.y + Math.random() * 1.5, b.z + Math.sin(a) * q, 1 + b.r * 0.2 * Math.random()); this.fx.smoke(b.x + Math.cos(a) * q, b.y + 1 + Math.random() * 2, b.z + Math.sin(a) * q, 1.4 + b.r * 0.15, 0.8); } this.fx.sparks(b.x, b.y, b.z, 0, 7, 0, 60);
    const c = this.car; const dx = c.pos[0] - b.x, dz = c.pos[2] - b.z, D = Math.hypot(dx, dz); if (D < b.r * 1.3) { const k = 1 - D / (b.r * 1.3); this.ph.impulse(c.body, [dx / (D || 1) * k * 7000, k * 8500, dz / (D || 1) * k * 7000], c.world([0, 0.4, 0.5])); this.hurt(k * 0.14); } this.shake(clamp(1.1 - D / 50, 0, 1));
    this.fires.push({ x: b.x, y: 0.2, z: b.z, t: 14, s: b.r * 0.14 }); this.count('Explosions'); if (b.r > 7) this.bombs.push(...[[-3, 2], [3, -2]].map(([ox, oz]) => ({ t: 0.5 + Math.random() * 0.6, x: b.x + ox, y: 1, z: b.z + oz, r: b.r * 0.8 })).filter(() => this.fires.length < 4)); this.hud.toast('Kaboom. That was propane.', 'chaos');
  }
  private shake(v: number) { const k = v * this.hud.settings.shake; this.trauma = Math.min(1, this.trauma + k); if (k > 0.2) this.env.kick(k); }
  private hurt(v: number) { const was = this.hp; this.hp = clamp(this.hp + v, 0, 1); if (was < 0.6 && this.hp >= 0.6) this.hud.toast('Engine is smoking. Swing by the pizzeria or the gas station for repairs.', 'bad'); }
  private carInfo() { const c = this.car; return { pos: c.pos, vel: c.vel, fwd: c.fwd, right: c.right, speed: c.speed, half: [c.spec.width / 2, c.spec.height / 2, c.spec.length / 2] as V3 }; }

  /* ---------------- simulation ---------------- */
  step(inp: DriveInput) {
    const c = this.car, dt = FIXED_DT; c.power = 1 - 0.45 * smooth(0.45, 1, this.hp); this.d.stream(c.pos[0], c.pos[2], c.absSpeed); c.update(inp, dt);
    this.hits.length = 0; for (const b of c.ramBoxes(this.onPush(inp), inp.brake > 0 && c.speed < 1 ? -1 : 1)) this.d.ram(b, dt, this.hits); c.applyHits(this.hits);
    if (this.hits.length) { let J = 0; const at: V3 = [0, 0, 0], j: V3 = [0, 0, 0]; for (const h of this.hits) { const m = Math.hypot(...h.j); J += m; for (let k = 0; k < 3; k++) { at[k] += h.at[k] * m; j[k] += h.j[k]; } } const dv = J / c.mass; this.hurt(dv * 0.006); this.scrapeK = Math.max(this.scrapeK, Math.min(1, dv)); this.shake(Math.min(0.4, dv * 0.16)); this.dentT += dv; if (this.dentT > 0.5 && J > 0) { const l = c.toLocal(at.map(v => v / J) as V3), dir = c.local(j), n = Math.hypot(...dir) || 1; this.dent([l[0] + (Math.random() - 0.5) * 0.5, clamp(l[1], 0.35, 1.2), l[2]], dir.map(v => v / n) as V3, Math.min(0.3, this.dentT * 0.07)); if (this.dentT > 1.6 && c.absSpeed > 13 && this.slowCd <= 0) { this.autoSlow = 0.3; this.slowCd = 9; } this.dentT = 0; } }
    { const back = inp.brake > 0 && c.speed < 1 ? -1 : 1; this.cars.pre(dt, c.pos, 2, { jam: c.jam, dir: [c.fwd[0] * back, 0, c.fwd[2] * back] }); } this.pizzaRams(dt); c.jam = this.d.crush(c.pos[0], c.pos[2], p => c.toLocal(p), c.spec.width / 2 + 0.1, c.spec.length / 2 + 0.1, c.absSpeed, inp.brake > 0 && c.speed < 1 ? -inp.brake : inp.throttle); this.d.preStep(); const v0: V3 = [...c.vel]; this.ph.step(dt); c.post(dt); this.d.postStep(); this.cars.post(dt); this.town.slabs.step(dt); this.postLoose(dt); this.simTime += dt; this.recoverCd -= dt;
    // Whatever stopped the car that was not a breaking wall is a real crash.
    let h = 0; for (const q of this.hits) h += Math.hypot(q.j[0], q.j[2]); const dv = Math.hypot(c.vel[0] - v0[0], c.vel[2] - v0[2]) - h / c.mass - 0.5; this.crashCd -= dt; if (dv > 1.8 && this.crashCd <= 0) { this.crashCd = 0.12; this.hurt((dv - 1.2) * 0.012); this.audio.carCrash(Math.min(1, dv / 11)); this.shake(Math.min(0.8, dv * 0.07)); const L = c.local([c.vel[0] - v0[0], 0, c.vel[2] - v0[2]]), n = Math.hypot(...L) || 1, s = c.spec, k = 1 / Math.max(Math.abs(L[0] / n) / (s.width / 2), Math.abs(L[2] / n) / (s.length / 2)); const p: V3 = [-L[0] / n * k, 0.55, -L[2] / n * k]; this.dent(p, [L[0] / n, 0, L[2] / n], Math.min(0.4, dv * 0.04)); const w = c.world(p); this.town.slabs.hit(w[0], 0.1, w[2], 0.5 * c.mass * dv * dv); this.fx.sparks(w[0], w[1], w[2], c.vel[0] * 0.3, 1.5, c.vel[2] * 0.3, Math.min(40, dv * 5)); }
    if (this.playing) { this.topSpeed = Math.max(this.topSpeed, c.absSpeed); if (c.airTime > 0.25) this.airTime += dt; }
    this.slowCd -= dt; for (const b of this.bombs) { b.t -= dt; if (b.t <= 0) this.explode(b); } this.bombs = this.bombs.filter(b => b.t > 0);
  }
  /** How hard the engine leans on whatever is in front, so a stuck car can still push through a partition. */
  private onPush(i: DriveInput) { return Math.max(i.throttle, i.brake * 0.8) * (i.boost ? 1.5 : 1); }
  private dent(p: V3, d: V3, s: number) { this.model.dent(p, d, s); for (const l of this.model.takeLoose()) { this.throwLoose(l.mesh, l.half, l.mass, this.car.vel); } }
  private throwLoose(o: THREE.Object3D, half: V3, mass: number, u: V3) {
    const old = this.loose.filter(l => !l.box); if (old.length > 60) { const l = old[0]; this.loose.splice(this.loose.indexOf(l), 1); this.scene.remove(l.o); this.ph.remove(l.body); }
    this.scene.add(o); const q = o.quaternion; const b = this.ph.body(this.ph.box([Math.max(half[0], 0.03), Math.max(half[1], 0.03), Math.max(half[2], 0.03)], 200), o.position.toArray() as V3, [q.x, q.y, q.z, q.w], true, Layer.Small, { mass, v: [u[0] * 0.7 + (Math.random() - 0.5) * 3, 3 + Math.random() * 2, u[2] * 0.7 + (Math.random() - 0.5) * 3], w: [Math.random() * 8 - 4, Math.random() * 6 - 3, Math.random() * 8 - 4], friction: 0.5 }); if (b) this.loose.push({ o, body: b, bp: this.ph.bodyPtr(b), mp: this.ph.motionPtr(b), order: null, t: 0, box: false, v: [0, 0, 0], still: 0 }); }

  throwPizza() {
    const o = this.orders.current; if (!o || !this.playing) return; const c = this.car, w = o.who; const D = Math.hypot(w.x - c.pos[0], w.z - c.pos[2]); if (D > 32) { this.hud.toast('Too far to throw. Get within 30 metres.', 'info'); return; }
    this.orders.list = this.orders.list.filter(q => q !== o); this.orders.active = -1; this.thrown++; const side = (w.x - c.pos[0]) * c.right[0] + (w.z - c.pos[2]) * c.right[2] > 0 ? 1 : -1; const p = c.world([side * (c.spec.width / 2 + 0.35), 1.25, 0.2]); const T = clamp(D / 15, 0.4, 1.7); const v: V3 = [(w.x - p[0]) / T, (w.y + 1.2 - p[1] + 0.5 * G * T * T) / T, (w.z - p[2]) / T];
    const m = buildPizzaBox(); m.traverse(q => { q.castShadow = true; }); this.scene.add(m); const b = this.ph.body(this.ph.box([0.21, 0.025, 0.21], 100, 0.005), p, [0, 0, 0, 1], true, Layer.Small, { mass: 0.9, v, w: [0, 9, 0], friction: 0.6, linDamp: 0, ccd: true }); this.loose.push({ o: m, body: b, bp: this.ph.bodyPtr(b), mp: this.ph.motionPtr(b), order: o, t: 0, box: true, v, still: 0 }); this.audio.ui('whoosh');
  }
  private pizzaRams(dt: number) { for (const l of this.loose) if (l.box && l.t < 3) { const s = Math.hypot(...l.v); if (s < 4) continue; const h = this.ph.heap, p: V3 = [h[l.bp], h[l.bp + 1], h[l.bp + 2]]; const hits: RamHit[] = []; this.d.ram({ p, ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1], half: [0.25, 0.12, 0.25], v: l.v, w: [0, 0, 0], com: p, mass: 1.8, push: 0 }, dt, hits); } }
  private postLoose(dt: number) {
    const h = this.ph.heap; for (const l of this.loose) {
      l.t += dt; l.v = [h[l.mp], h[l.mp + 1], h[l.mp + 2]]; if (!l.order) continue; const x = h[l.bp], y = h[l.bp + 1], z = h[l.bp + 2]; const w = l.order.who; const D = Math.hypot(w.x - x, w.z - z); const still = Math.hypot(...l.v) < 0.5; l.still = still ? l.still + dt : 0;
      if ((D < 1.3 && y < w.y + 2.4) || (l.still > 0.3 && D < 4)) { this.deliver(l.order, true); l.order = null; l.o.visible = D > 1.3; }
      else if (Math.abs(x) > BOUNDS.x - 2 || Math.abs(z) > BOUNDS.z - 2) this.writeOff(l);
      else if (l.still > 0.4 || l.t > 6) { if (!l.told) { l.told = true; this.hud.toast('Missed. Drive over the box to pick it up again.', 'bad'); if (!this.orders.current) this.orders.nearest(this.car.pos[0], this.car.pos[2]); } const C = this.car.pos; if (Math.hypot(C[0] - x, C[2] - z) < 3) { this.orders.list.push(l.order); this.orders.active = l.order.id; l.order = null; l.o.visible = false; this.audio.ui('ticket'); this.hud.toast('Pizza recovered. Barely dented.', 'good'); } }
    }
  }
  private writeOff(l: Loose) { if (!l.order) return; l.order.who.customer = false; this.hud.toast(`Wrote off the pizza for ${l.order.who.name}.`, 'bad'); l.order = null; if (!this.orders.current) this.orders.nearest(this.car.pos[0], this.car.pos[2]); }
  private deliver(o: Order, thrown: boolean) {
    const home = o.who.home!; const r = this.orders.deliver(o, thrown, this.combo, home.st.destroyed > 0.12); const sum = r.base + r.tip; this.cash += sum; const extra = this.mode === 'shift' ? this.bonus(8 + (o.temp > 0.6 ? 3 : 0)) : 0; this.timeLeft += extra; this.res.celebrate(o.who); this.audio.ui('cash'); const s = this.project(o.who.x, o.who.y + 2, o.who.z); this.hud.popup(`+$${sum}${extra ? `  +${extra} s` : ''}`, s?.x ?? innerWidth / 2, s?.y ?? innerHeight / 2, 'cash'); this.hud.toast(`${o.pizza} delivered. ${r.note}.`, 'good'); this.orders.nearest(this.car.pos[0], this.car.pos[2]); if (!this.orders.list.length) this.hud.toast('Bag is empty. Back to the pizzeria.', 'info');
  }

  /** Extra seconds shrink with every trip back to the oven, so a shift always ends. */
  private bonus(s: number) { return Math.round(s * 0.7 ** this.run); }
  /** A pizza cannot be passed through a wall: make a door or throw it. */
  private canReach(o: Order) { const h = o.who.home!, c = this.car, f = h.model.footprint; const inn = (x: number, z: number) => Math.abs(h.st.lx(x, z)) < f.w / 2 && Math.abs(h.st.lz(x, z)) < f.d / 2; return h.st.destroyed > 0.4 || !inn(o.who.x, o.who.z) || inn(c.pos[0], c.pos[2]) || !this.d.wallBetween(h.st, c.pos[0], c.pos[2], o.who.x, o.who.z); }

  private rules(dt: number) {
    const c = this.car; this.comboLeft = Math.max(0, this.comboLeft - dt / 2.6); if (this.comboLeft <= 0) this.combo = 0; if (!this.playing) return; this.time += dt; this.orders.update(dt);
    const slow = c.absSpeed < 3.2; this.prompt = ''; for (const o of this.orders.list) { const d = Math.hypot(o.who.x - c.pos[0], o.who.z - c.pos[2]); if (d > 6.5) continue; if (!this.canReach(o)) { this.prompt = 'They are inside. Make a door, or throw it.'; continue; } if (slow) { this.prompt = ''; this.deliver(o, false); break; } this.prompt = 'Slow down to hand it over'; }
    const [px, pz] = [PIZZERIA.spawn.x, PIZZERIA.spawn.z]; const home = Math.hypot(c.pos[0] - px, c.pos[2] - pz) < 13; const gas = Math.hypot(c.pos[0] - GAS.x, c.pos[2] - GAS.z) < 11;
    if (home && !this.orders.list.length && !this.loose.some(l => l.order && !l.told)) { if (c.absSpeed < 5) { for (const l of this.loose) this.writeOff(l); if (this.orders.reload(this.run + 1) > 0) { this.run++; const extra = this.mode === 'shift' ? this.bonus(16) : 0; this.timeLeft += extra; this.audio.ui('ticket'); this.hud.toast(extra ? `Fresh batch loaded. +${extra} s` : 'Fresh batch loaded.', 'good'); } } else this.prompt = 'Slow down to load pizzas'; }
    if ((home || gas) && this.hp > 0.12 && slow) { this.hp = 0; this.model.repair(); this.audio.ui('stamp'); this.hud.toast('Panels hammered straight. Good as new.', 'good'); this.model.setLights(true, false, false); }
    const was = this.inside; this.inside = this.homeAt(c.pos[0], c.pos[2], 0.3);
    if (was && !this.inside && !was.crossed && was.st.destroyed > 0.012) { was.crossed = true; this.homesCrossed++; this.cash += 5; this.audio.ui('tick'); this.hud.toast(`Shortcut through ${was.lot.number} ${was.lot.street}  +$5`, 'chaos'); }
    if (this.mode === 'shift') { this.timeLeft -= dt; const s = Math.ceil(this.timeLeft); if (s < this.lowTime && s > 0) { this.audio.ui('countdown'); } this.lowTime = Math.min(11, s + 0); if (this.timeLeft <= 0) { this.timeLeft = 0; this.finish(); } }
  }
  private prompt = '';

  /* ---------------- presentation ---------------- */
  private buildMarker() { const g = this.marker; const mk = (geo: THREE.BufferGeometry, c: number, o: number, side: THREE.Side) => { const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side, forceSinglePass: true, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(c) }, o: { value: o } }, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 u; uniform vec3 c; uniform float o; void main(){ float a=pow(max(0.,1.-u.y),2.2); gl_FragColor=vec4(c*a*o,a*o); }' })); m.renderOrder = 8; g.add(m); }; mk(new THREE.CylinderGeometry(1.0, 1.0, 16, 28, 1, true).translate(0, 8, 0), 0xffb04a, 0.5, THREE.DoubleSide); mk(new THREE.CylinderGeometry(1.25, 1.05, 0.5, 40, 1, true).translate(0, 0.27, 0), 0xff7a3a, 1.6, THREE.DoubleSide); g.visible = false; this.scene.add(g); }
  private static V = new THREE.Vector3(); private static V2 = new THREE.Vector3();
  project(x: number, y: number, z: number) { const v = Game.V.set(x, y, z); const d = v.distanceTo(this.camera.position); v.project(this.camera); const behind = Game.V2.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse).z > 0; return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, behind, dist: d }; }
  private target(): { x: number; y: number; z: number; label: string } | null {
    const o = this.orders.current; if (o) return { x: o.who.x, y: o.who.y, z: o.who.z, label: '' }; const l = this.loose.find(q => q.order); if (l) { const w = l.order!.who; return l.told ? { x: l.o.position.x, y: 0, z: l.o.position.z, label: 'Dropped pizza' } : { x: w.x, y: w.y, z: w.z, label: 'In the air' }; }
    return this.playing ? { x: PIZZERIA.spawn.x, y: 0, z: PIZZERIA.spawn.z, label: 'Pizzeria' } : null;
  }

  private resetCamera() { this.camera.position.copy(this.camPos); this.camera.lookAt(this.car.pos[0], 1.5, this.car.pos[2]); this.camera.updateMatrixWorld(); }
  private updateCamera(dt: number, pos: THREE.Vector3, q: THREE.Quaternion) {
    const cam = this.camera, c = this.car; const cut = structUniforms.uCut.value;
    if (!this.started) { const t = performance.now() / 1000 * 0.05; const R = 24; cam.position.set(PIZZERIA.x + Math.sin(t + 0.5) * R, 6.5 + Math.sin(t * 1.7) * 1.5, PIZZERIA.z + 4 + Math.cos(t + 0.5) * R); cam.lookAt(PIZZERIA.x, 2.6, PIZZERIA.z - 2); cut.w = 0; cam.fov = 48; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); return; }
    this.insideK = lerp(this.insideK, this.inside ? 1 : 0, 1 - Math.exp(-dt * 5)); const sp = c.absSpeed; this.trauma = Math.max(0, this.trauma - dt * 1.5); const T = this.trauma ** 2, n = performance.now() / 1000; const sh = (a: number, f: number) => Math.sin(n * f + a * 7.1) * Math.sin(n * f * 1.31 + a * 3.3) * T;
    const f = Game.V.set(0, 0, 1).applyQuaternion(q); let hy = Math.atan2(f.x, f.z); if (sp > 4 && c.speed > 0) { const vy = Math.atan2(c.vel[0], c.vel[2]); let e = vy - hy; e = Math.atan2(Math.sin(e), Math.cos(e)); hy += e * 0.35; } const rev = c.speed < -4 && this.braking0, fwdAgain = this.throttle > 0 && !this.braking0 || c.speed > 0.5; this.lookT = (this.lookBack ? fwdAgain : rev) ? this.lookT + dt : 0; if (this.lookT > (this.lookBack ? 0.3 : 0.4)) { this.lookBack = !this.lookBack; this.lookT = 0; } const back = this.input.held('KeyB') || this.lookBack ? Math.PI : 0; let e = hy + back - this.camYaw; e = Math.atan2(Math.sin(e), Math.cos(e)); this.camYaw += e * (1 - Math.exp(-dt * (back ? 9 : 4.6)));
    if (this.camMode === 'hood') { const p = Game.V2.set(0, 1.18, 0.52).applyQuaternion(q).add(pos); cam.position.copy(p); cam.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)); cam.rotateX(-0.04 + sh(1, 31) * 0.05); cam.rotateZ(sh(2, 27) * 0.05); cut.w = 0; this.camPos.set(pos.x - Math.sin(this.camYaw) * 5.9, Math.max(0.6, pos.y + 2.35), pos.z - Math.cos(this.camYaw) * 5.9); }
    else {
      const far = this.camMode === 'far'; const D = lerp(far ? 9.5 : 5.9, far ? 7.5 : 5.0, this.insideK) + sp * 0.03, H = lerp(far ? 4.6 : 2.35, far ? 3.4 : 1.95, this.insideK); const tx = pos.x - Math.sin(this.camYaw) * D, tz = pos.z - Math.cos(this.camYaw) * D; const k = 1 - Math.exp(-dt * 14); this.camPos.x += (tx - this.camPos.x) * k; this.camPos.z += (tz - this.camPos.z) * k; this.camPos.y += (Math.max(0.6, pos.y + H) - this.camPos.y) * (1 - Math.exp(-dt * 6));
      cam.position.set(this.camPos.x + sh(1, 33) * 0.3, this.camPos.y + sh(2, 37) * 0.3, this.camPos.z + sh(3, 29) * 0.3); cam.up.set(0, 1, 0); cam.lookAt(pos.x + Math.sin(this.camYaw) * 2.4, pos.y + 1.05, pos.z + Math.cos(this.camYaw) * 2.4); cam.rotateZ(sh(4, 25) * 0.04);
      cam.updateMatrixWorld(); const v = Game.V2.set(pos.x, pos.y + 0.75, pos.z).applyMatrix4(cam.matrixWorldInverse); cut.set(v.x, v.y, v.z, 1);
    }
    const calm = this.hud.reducedMotion ? 0.3 : 1; const fov = 60 + (clamp(sp * 0.42, 0, 17) + (c.boosting ? 6 : 0)) * calm; cam.fov += (fov - cam.fov) * (1 - Math.exp(-dt * 4)); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }

  private tyres(dt: number) {
    const c = this.car; let slip = 0; let surf: 'asphalt' | 'concrete' | 'grass' | 'rubble' = 'asphalt'; const sp = c.absSpeed;
    c.wheels.forEach((w, i) => {
      const dir = [c.fwd[0], c.fwd[2]]; if (!w.contact) { this.ground.skidEnd(i); return; } if (w.slip > slip) slip = w.slip; surf = w.surface; const s = w.surface === 'grass' ? (sp > 1 ? 0.35 + Math.min(0.65, w.slip * 0.15) : 0) : w.slip > 2.2 ? Math.min(1, (w.slip - 2.2) * 0.16) : 0; const L = Math.hypot(c.vel[0], c.vel[2]) || 1;
      if (s > 0.02 && w.y < 0.1) { this.ground.skid(i, w.x, w.z, sp > 1 ? c.vel[0] / L : dir[0], sp > 1 ? c.vel[2] / L : dir[1], c.spec.wheelWidth, s); if (Math.random() < s * dt * 26) { if (w.surface === 'grass') { this.fx.dust(w.x, 0.1, w.z, c.vel[0] * 0.15, 0.7, c.vel[2] * 0.15, 0.3, 0.3, 0.42, 0.34, 0.22); if (w.slip > 2) this.fx.chips('leaf', w.x, 0.1, w.z, -c.fwd[0] * 3, 2, -c.fwd[2] * 3, 3, 1.4); } else this.fx.dust(w.x, 0.12, w.z, c.vel[0] * 0.1, 0.5, c.vel[2] * 0.1, 0.45, s * 0.6, 0.8, 0.8, 0.82); } } else this.ground.skidEnd(i);
    });
    this.audio.tyres(clamp((slip - 1.6) / 7, 0, 1), surf); if (this.hp > 0.55) { this.smokeT += dt; if (this.smokeT > 0.07) { this.smokeT = 0; const p = c.world([(Math.random() - 0.5) * 0.6, 0.95, c.spec.length * 0.36]); this.fx.smoke(p[0], p[1], p[2], 0.3 + this.hp * 0.3, this.hp > 0.8 ? 0.85 : 0.4); if (this.hp > 0.92) this.fx.fire(p[0], p[1], p[2], 0.4); } }
  }
  private ambience(dt: number) {
    for (const j of this.jets) { j.t -= dt; if (Math.hypot(j.x - this.camera.position.x, j.z - this.camera.position.z) < 90) this.fx.water(j.x, 0.3, j.z, (Math.random() - 0.5) * 0.8, 9.5 * Math.min(1, j.t / 5), (Math.random() - 0.5) * 0.8, Math.ceil(220 * dt)); } this.jets = this.jets.filter(j => j.t > 0);
    for (const f of this.fires) { f.t -= dt; if (Math.random() < dt * 14) this.fx.fire(f.x + (Math.random() - 0.5) * f.s * 2, f.y + 0.2, f.z + (Math.random() - 0.5) * f.s * 2, 0.5 + f.s * 0.5); if (Math.random() < dt * 5) this.fx.smoke(f.x, f.y + 1.2, f.z, 0.9 + f.s, 0.8); } this.fires = this.fires.filter(f => f.t > 0);
    this.lampT -= dt; if (this.lampT <= 0) { this.lampT = 0.25; const c = this.camera.position; const L: { x: number; y: number; z: number; d: number }[] = []; for (const h of this.town.homes) { if (Math.abs(h.x - c.x) + Math.abs(h.z - c.z) > 42 || h.st.destroyed > 0.35) continue; for (const l of h.model.lamps) { const x = h.st.wx(l[0], l[2]), z = h.st.wz(l[0], l[2]); L.push({ x, y: l[1] - 0.35, z, d: Math.hypot(x - c.x, z - c.z) }); } } L.sort((a, b) => a.d - b.d); this.lamps.forEach((l, i) => { const t = L[i]; if (t && t.d < 26) { l.position.set(t.x, t.y, t.z); l.intensity = 9 * (1 - smooth(18, 26, t.d)); } else l.intensity = 0; }); }
  }

  frame() {
    const now = performance.now(); let dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; if (dt <= 0) dt = 0.001; this.renderer.info.reset(); const inp = this.input;
    const raw = inp.poll(); if (this.playing) { if (inp.hit('Escape', 'KeyP')) this.pause(!this.paused); }
    if (this.paused) { inp.sync(); this.env.update(0, this.model.group.position); this.env.render(0); return; }
    this.advance(dt, this.playing ? raw : { throttle: 0, brake: 0, steer: 0, handbrake: !this.playing, boost: false, slow: false, horn: false }); if (this.playing) {
      if (inp.hit('KeyF', 'Mouse0')) this.throwPizza(); if (inp.hit('Tab')) { this.orders.cycle(); this.audio.ui('select'); } for (let i = 0; i < 4; i++) if (inp.hit('Digit' + (i + 1))) { this.orders.pick(i); this.audio.ui('select'); } if (inp.hit('KeyC')) { const was = this.camMode; this.camMode = was === 'chase' ? 'far' : was === 'far' ? 'hood' : 'chase'; if (was === 'hood' || this.camMode === 'hood') this.env.cut(); } if (inp.hit('KeyR')) this.recover(); if (inp.hit('KeyM')) { this.radio = !this.radio; this.audio.radio(this.radio); }
    } if (raw.horn !== this.hornOn) { this.hornOn = raw.horn; this.audio.horn(raw.horn && this.playing); } inp.endFrame(); this.draw(dt);
    const t = performance.now() - now; if (this.playing) this.govern(dt, this.perf.frame / 1000); this.perf.frame = this.perf.frame * 0.95 + t * 0.05; if (t > this.perf.worst) this.perf.worst = t;
  }
  /** First press puts the car on its wheels; a second one soon after means it is really stuck, so it goes back to the nearest road. */
  private recover() {
    if (this.recoverCd > 0) return; this.recoverCd = 1.2; const c = this.car, L = this.lastRecover; const again = this.simTime - L.t < 6 && Math.hypot(c.pos[0] - L.x, c.pos[2] - L.z) < 4; this.lastRecover = { t: this.simTime, x: c.pos[0], z: c.pos[2] };
    if (!again) { c.recover(); return; } let best = 1e9, bx = 0, bz = 0, yaw = 0;
    for (const r of roads) { const ax = r.axis === 'x'; const t = clamp(ax ? c.pos[0] : c.pos[2], r.from, r.to); const dir = (ax ? c.fwd[0] : c.fwd[2]) >= 0 ? 1 : -1, o = r.at + (ax ? 1 : -1) * dir * ROAD_W / 4; const x = ax ? t : o, z = ax ? o : t, d = Math.hypot(x - c.pos[0], z - c.pos[2]); if (d < best) { best = d; bx = x; bz = z; yaw = ax ? dir * Math.PI / 2 : dir > 0 ? 0 : Math.PI; } }
    this.d.thaw(bx, 0.5, bz, 3); c.place(bx, 0.1, bz, yaw); this.camYaw = yaw; this.env.cut(); this.hud.toast('Towed to the nearest road.', 'info'); this.lastRecover.t = -99;
  }
  private rdt = 0; private alpha = 1;
  /** Advance the world by dt seconds of real time. */
  advance(dt: number, inp: DriveInput & { slow?: boolean }) {
    this.autoSlow = Math.max(0, this.autoSlow - dt); const ts = inp.slow ? 0.22 : this.autoSlow > 0 ? 0.4 : 1; this.slowT = lerp(this.slowT || 1, ts, 1 - Math.exp(-dt * 12)); this.audio.setTimeScale(this.slowT); const sdt = this.rdt = dt * this.slowT; this.acc += sdt; let n = 0; const t0 = performance.now(); let cut = false; while (this.acc >= FIXED_DT && n < 4) { this.step(inp); this.acc -= FIXED_DT; n++; if (n < 4 && this.acc >= FIXED_DT && performance.now() - t0 > 10) { cut = true; break; } } if (n === 4 || cut) { cut ||= this.acc >= FIXED_DT; this.acc = Math.min(this.acc, FIXED_DT * 0.99); } if (n) this.perf.phys = this.perf.phys * 0.95 + (performance.now() - t0) / n * 0.05; this.alpha = clamp(this.acc / FIXED_DT, 0, 1); /* a slow machine gets slow motion, and its clock slows down with it */ this.rules(cut ? n * FIXED_DT : sdt); this.braking0 = inp.brake > 0; this.braking = inp.brake > 0 && this.car.speed > 0.5 || inp.handbrake; this.throttle = Math.max(inp.throttle, this.car.speed < 0.5 ? inp.brake : 0);
  }
  private braking0 = false; private braking = false; private throttle = 0; private lit = '';
  draw(dt: number) {
    const sdt = this.rdt, c = this.car, g = this.model.group; c.pose(this.alpha, g.position, g.quaternion); for (let i = 0; i < 4; i++) { const w = c.wheelPose(i, this.alpha), m = this.model.wheels[i]; m.rotation.order = 'YXZ'; m.position.y = w.y; m.rotation.set(w.spin, w.steer, 0); }
    const lit = `${this.braking}${c.gear < 0}`; if (lit !== this.lit) { this.lit = lit; this.model.setLights(true, this.braking, c.gear < 0); } this.updateCamera(dt, g.position, g.quaternion); const cam = this.camera.position;
    for (const l of this.loose) { const h = this.ph.heap, b = l.bp; l.o.position.set(h[b], h[b + 1], h[b + 2]); l.o.quaternion.set(h[b + 4], h[b + 5], h[b + 6], h[b + 7]); }
    this.res.update(sdt, this.carInfo(), cam); this.cars.frame(this.alpha, cam); this.town.slabs.frame(this.alpha); this.d.frame(this.alpha); this.tyres(sdt); this.ambience(sdt); structUniforms.uTime.value += sdt; this.ground.update(sdt, cam); this.sr.lod(cam); this.sr.flush();
    const o = this.orders.current; this.marker.visible = this.playing; const t = this.target(); if (t) this.marker.position.set(t.x, o ? Math.max(0.02, t.y) : 0.02, t.z);
    this.audio.scrape(this.scrapeK); this.scrapeK *= Math.exp(-sdt / 0.12); if (this.scrapeK < 0.02) this.scrapeK = 0; this.env.focusOn = this.started && this.camMode !== 'hood';
    this.audio.listener(cam.x, cam.y, cam.z, this.camYaw); this.audio.engine(c.rpm, this.throttle, c.absSpeed, this.hp); this.audio.interior(this.inside ? 1 - smooth(0.1, 0.5, this.inside.st.destroyed) : 0); this.env.speed = this.camMode === 'hood' ? 0 : (smooth(20, 46, c.absSpeed) + (c.boosting ? 0.25 : 0)) * (this.hud.reducedMotion ? 0.3 : 1); this.fx.update(sdt, this.camera, this.env); this.env.update(dt, g.position); this.env.render(dt); if (this.playing || this.started) this.hud.update(this.state(t), dt);
  }
  private state(t: { x: number; y: number; z: number; label: string } | null): HudState {
    const c = this.car; const s = t ? this.project(t.x, t.y + 2.3, t.z) : null; const gear = c.gear < 0 ? 'R' : c.gear === 0 ? 'N' : String(c.gear);
    return { mode: this.mode, speedKmh: Math.abs(c.speed) * 3.6, gear, rpm: c.rpm, damage: this.hp, cash: this.cash, timeLeft: this.timeLeft, orders: this.orders.hud(c.pos[0], c.pos[2]), active: this.orders.active, propertyDamage: this.damageBill, combo: Math.floor(this.combo), comboLeft: this.comboLeft, x: c.pos[0], z: c.pos[2], yaw: Math.atan2(c.fwd[0], c.fwd[2]), target: t ? { x: t.x, z: t.z } : null, targetScreen: s && t ? { x: s.x, y: s.y, behind: s.behind, dist: Math.hypot(t.x - c.pos[0], t.z - c.pos[2]) } : null, homes: this.homesCrossed, people: this.res.list.filter((r: Resident) => r.customer).map(r => ({ x: r.x, z: r.z })), destroyed: this.town.homes.map(h => ({ x: h.x, z: h.z, d: h.st.destroyed })), prompt: this.prompt, boost: c.boostFuel, boosting: c.boosting, aimLabel: t?.label ?? '', lost: this.loose.filter(l => l.order && l.told).map(l => ({ x: l.o.position.x, z: l.o.position.z })) };
  }
}
const PROP_NAMES: Record<string, string> = { oak: 'Mature trees', maple: 'Mature trees', birch: 'Mature trees', pine: 'Mature trees', bush: 'Shrubbery', hedge: 'Hedges', flowers: 'Flower beds', picket: 'Fence panels', privacy: 'Fence panels', lamppost: 'Street lamps', powerpole: 'Power poles', hydrant: 'Fire hydrants', mailbox: 'Mailboxes', bin: 'Wheelie bins', gnome: 'Garden gnomes', flamingo: 'Plastic flamingos', stopsign: 'Stop signs (ironic)', streetsign: 'Street signs', trampoline: 'Trampolines', bbq: 'Barbecues', pizzeria: 'Own pizzeria (awkward)' };
