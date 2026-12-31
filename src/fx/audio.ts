/**
 * All game sound, 100% synthesised. The sample bank (synth.ts) is computed once in the constructor; the AudioContext is
 * created in resume(), which must be called from a user gesture. Everything before that is a safe no-op.
 *
 *   voices -> world -> slow-motion filter -> sfx volume --\
 *   engine/tyres -> cabin filter -> world                  > master -> compressor -> soft clip (hard ceiling 0.97) -> out
 *   radio -> small-speaker EQ -> music volume, ui --------/
 */
import type { SoundKind } from '../core/materials.ts';
import { clamp, Rng } from '../core/math.ts';
import { bank, KINDS, metal, midi, RPMS, SR, type Bank, type Buf, type Metal, type VoiceKind } from './synth.ts';

const MAX_VOICES = 32, STACK = 0.5;
const ok = (v: number, d = 0) => (Number.isFinite(v) ? v : d);
/** Volume slider to gain. */
const curve = (v: number) => v ** 1.5;
interface Voice { src: AudioBufferSourceNode; g: GainNode; t0: number; end: number; loud: number; rate: number; nodes: AudioNode[] }
interface Loop { src: AudioBufferSourceNode; g: GainNode; v: number }
interface Agg { n: number; e: number; x: number; y: number; z: number }
interface Hit { kind: SoundKind; x: number; y: number; z: number; ke: number; mass: number }
interface Play { x?: number; y?: number; z?: number; rate?: number; delay?: number; send?: number; lp?: number; bus?: AudioNode; prio?: number }

const buffers = new WeakMap<Buf, AudioBuffer>();
const toBuffer = (b: Buf): AudioBuffer => { let a = buffers.get(b); if (!a) { a = new AudioBuffer({ length: b.length, sampleRate: SR, numberOfChannels: 1 }); a.copyToChannel(b, 0); buffers.set(b, a); } return a; };

/** Where the metal line-up plugs in: two guitars left and right, the lead with its echo, everything else in the middle. */
interface Stacks { mid: AudioNode; left: AudioNode; right: AudioNode; lead: AudioNode }
interface Graph {
  ctx: BaseAudioContext; master: GainNode; world: GainNode; slow: BiquadFilterNode; sfx: GainNode; ui: GainNode; music: GainNode; radioIn: GainNode; radioLp: BiquadFilterNode; radioLv: GainNode; stacks: Stacks; stackLp: BiquadFilterNode;
  engBus: GainNode; cabin: BiquadFilterNode; engLp: BiquadFilterNode; dip: GainNode; engRoom: GainNode; room: GainNode; street: GainNode; roomOut: GainNode; streetOut: GainNode;
  on: Loop[]; off: Loop[]; squeal: Loop; asphalt: Loop; grass: Loop; rubble: Loop; wind: Loop; scrape: Loop; rattle: Loop; roomTone: Loop; horn: GainNode; truck: { g: GainNode; tones: { o: OscillatorNode; f: number }[]; from: number };
}

export class GameAudio {
  /** Set once resume() has built the graph. */
  private g: Graph | null = null; private b: Bank; private live: AudioContext | null = null; private r = new Rng(77);
  private vol = { master: 0.8, music: 0.5, sfx: 0.9 }; private ear = { x: 0, y: 0, z: 0, fx: 0, fz: 1 };
  private voices: Voice[] = []; private agg = new Map<SoundKind, Agg>(); private hits: Hit[] = []; private queued = false; private lastBreak = new Map<SoundKind, { t: number; l: number }>(); private cool = new Map<string, number>();
  private scale = 1; private held = false; private rpm = 0; private dipUntil = 0; private shiftT = -1; private missUntil = 0; private inside = 0; private surf = '';
  private metal: Metal | null = null; private radioWant = false; private band: Band | null = null; private timer = 0;

  /** Pass a context only for offline rendering (the self-test does). */
  constructor(ctx?: BaseAudioContext) { this.b = bank(); if (ctx) this.build(ctx); }
  /** Milliseconds spent on synthesis at start-up. */
  get buildMs(): number { return this.b.ms; }
  get activeVoices(): number { return this.voices.length; }

  /** Builds the graph while the game is loading, silent until resume(): it takes a quarter of a second, too long for the first moment of play. */
  prepare(): void {
    const C = globalThis.AudioContext; if (this.live || !C) return;
    try { this.live = new C({ latencyHint: 'interactive' }); void this.live.suspend().catch(() => { }); this.build(this.live); } catch (e) { console.warn('[audio] unavailable', e); this.live = null; }
  }
  private wired = false;
  resume(): void {
    this.prepare(); if (!this.live) return;
    if (!this.wired) {
      this.wired = true; document.addEventListener('visibilitychange', () => { const c = this.live; if (c) void (document.hidden ? c.suspend() : c.resume()).catch(() => { }); });
    }
    if (this.live.state !== 'running' && !document.hidden) void this.live.resume().catch(() => { });
  }

  private build(ctx: BaseAudioContext) {
    const gain = (v: number, to?: AudioNode) => { const n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
    const filt = (type: BiquadFilterType, f: number, q: number, to: AudioNode, g = 0) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.gain.value = g; n.connect(to); return n; };
    // output stage. The shaper is linear to 0.6 and then bends; its last point is the ceiling, so the sum can never clip.
    const clip = ctx.createWaveShaper(), N = 4097, cv = new Float32Array(N); for (let i = 0; i < N; i++) { const x = (i / (N - 1) * 2 - 1) * 4, a = Math.abs(x); cv[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.37 * Math.tanh((a - 0.6) / 0.37)); } clip.curve = cv; clip.connect(ctx.destination);
    const pre = gain(0.25, clip); const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -15; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2; comp.connect(pre);
    const master = gain(curve(this.vol.master), comp), sfx = gain(curve(this.vol.sfx), master), slow = filt('lowpass', 19000, 0.5, sfx), world = gain(1, slow), ui = gain(0.95, sfx), music = gain(curve(this.vol.music), master);
    const conv = (ir: Buf, out: GainNode) => { const c = ctx.createConvolver(); c.normalize = false; const k = SR / ctx.sampleRate, n = Math.floor(ir.length / k), a = ctx.createBuffer(1, n, ctx.sampleRate), d = a.getChannelData(0); for (let i = 0; i < n; i++) { const p = i * k, j = p | 0; d[i] = (ir[j] + ((ir[j + 1] ?? 0) - ir[j]) * (p - j)) * Math.sqrt(k); } c.buffer = a; c.connect(out); return gain(1, c); };
    const roomOut = gain(0, world), streetOut = gain(0.34, world), room = conv(this.b.irRoom, roomOut), street = conv(this.b.irOut, streetOut);
    const cabin = filt('lowpass', 16000, 0.6, world), engRoom = gain(0, room), engBus = gain(1, cabin); engBus.connect(engRoom); const dip = gain(1, engBus), engLp = filt('lowpass', 5000, 0.5, dip); const engLow = filt('peaking', 95, 0.9, engLp, 1.5);
    const loop = (b: Buf, to: AudioNode): Loop => { const src = ctx.createBufferSource(); src.buffer = toBuffer(b); src.loop = true; const g = gain(0, to); src.connect(g); src.start(0, this.r.next() * b.length / SR); return { src, g, v: 0 }; };
    // car horn: two reed trumpets a minor third apart, buzzing
    const horn = gain(0, engBus), hf = filt('peaking', 1900, 1.4, horn, 9), hh = filt('highpass', 320, 0.7, hf), re = new Float32Array(20), im = new Float32Array(20); for (let i = 1; i < 20; i++) im[i] = 1 / i ** 0.55; const pw = ctx.createPeriodicWave(re, im); for (const f of [408, 489]) { const o = ctx.createOscillator(); o.setPeriodicWave(pw); o.frequency.value = f; o.connect(gain(0.32, hh)); o.start(); }
    // truck horn: a rank of long trumpets blown by compressed air, low enough to feel, with its own echo down the street
    const tg = gain(0, engBus); tg.connect(gain(0.9, street)); const th = filt('highpass', 55, 0.7, tg), tl = filt('lowpass', 3400, 0.7, th), tb = filt('peaking', 130, 0.8, tl, 7), tm = filt('peaking', 620, 1.1, tb, 6), ts = ctx.createWaveShaper(), tc = new Float32Array(1025); for (let i = 0; i < 1025; i++) tc[i] = Math.tanh(2.2 * (i / 512 - 1)); ts.curve = tc; ts.connect(tm);
    const ar = new Float32Array(32), ai = new Float32Array(32); for (let i = 1; i < 32; i++) ai[i] = (i % 2 ? 1 : 0.8) / i ** 0.8; const tw = ctx.createPeriodicWave(ar, ai); const tones = [[87.3, 0.2], [116.5, 0.24], [117.3, 0.16], [146.8, 0.22], [174.6, 0.2], [175.7, 0.13], [233.1, 0.13]].map(([f, v]) => { const o = ctx.createOscillator(); o.setPeriodicWave(tw); o.frequency.value = f; o.connect(gain(v, ts)); o.start(); return { o, f }; });
    // radio: dashboard speaker with a torn-ish paper cone
    const radioLv = gain(0, music), rs = ctx.createWaveShaper(), rc = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = i / 512 - 1; rc[i] = Math.tanh(1.8 * x + 0.12) - Math.tanh(0.12); } rs.curve = rc; const radioLp = filt('lowpass', 4300, 0.8, radioLv); rs.connect(radioLp); const rp = filt('peaking', 1350, 0.9, rs, 5), rh = filt('highpass', 230, 0.8, rp), radioIn = gain(0.62, rh);
    // the metal version does not fit through a dashboard speaker: it gets its own full-range stack
    const stackLp = filt('lowpass', 12000, 0.6, radioLv), mid = gain(STACK, filt('highpass', 38, 0.7, stackLp)), pan = (p: number) => { const n = ctx.createStereoPanner(); n.pan.value = p; n.connect(mid); return n; }, lead = gain(1, mid), echo = ctx.createDelay(1), back = gain(0.24, echo); echo.delayTime.value = 0.29; lead.connect(echo); echo.connect(back); echo.connect(gain(0.2, mid));
    this.g = { stacks: { mid, left: pan(-0.75), right: pan(0.75), lead }, stackLp, ctx, master, world, slow, sfx, ui, music, radioIn, radioLp, radioLv, engBus, cabin, engLp, dip, engRoom, room, street, roomOut, streetOut, horn, truck: { g: tg, tones, from: 0 },
      on: this.b.on.map(x => loop(x, engLow)), off: this.b.off.map(x => loop(x, engLow)), squeal: loop(this.b.squeal, engBus), asphalt: loop(this.b.asphalt, engBus), grass: loop(this.b.grass, engBus), rubble: loop(this.b.rubble, engBus), wind: loop(this.b.wind, world), scrape: loop(this.b.scrape, engBus), rattle: loop(this.b.rattle, engBus), roomTone: loop(this.b.roomTone, world) };
    if (this.radioWant) { this.radioWant = false; this.radio(true); } if (this.held) this.suspend(true); this.setTimeScale(this.scale);
  }
  private get now(): number { return this.g?.ctx.currentTime ?? 0; }
  private to(p: AudioParam, v: number, tau = 0.04) { if (Number.isFinite(v)) p.setTargetAtTime(v, this.now, tau); }
  /** Loop level: only touches the graph when it moves audibly. */
  private lv(l: Loop, v: number, tau = 0.05) { v = clamp(ok(v), 0, 1.5); if (Math.abs(v - l.v) < 0.003 && (v > 0 || l.v === 0)) return; l.v = v; this.to(l.g.gain, v, tau); }
  private ready(key: string, gap: number): boolean { const t = this.now; if (t < (this.cool.get(key) ?? -1)) return false; this.cool.set(key, t + gap); return true; }

  setVolumes(master: number, music: number, sfx: number): void { this.vol = { master: clamp(ok(master, 0.8), 0, 1), music: clamp(ok(music, 0.5), 0, 1), sfx: clamp(ok(sfx, 0.9), 0, 1) }; const g = this.g; if (!g) return; this.to(g.master.gain, curve(this.vol.master)); this.to(g.music.gain, curve(this.vol.music)); this.to(g.sfx.gain, curve(this.vol.sfx)); }
  /** yaw as everywhere in the game: forward = (sin yaw, cos yaw). Pass the camera's. */
  listener(x: number, y: number, z: number, yaw: number): void { const e = this.ear; e.x = ok(x, e.x); e.y = ok(y, e.y); e.z = ok(z, e.z); yaw = ok(yaw); e.fx = Math.sin(yaw); e.fz = Math.cos(yaw); }

  /* ---------- one-shots ---------- */
  private play(buf: Buf, level: number, o: Play = {}): void {
    const g = this.g; if (!g || this.held && !o.bus || !(level > 0.004)) return; const t = this.now; let pan = 0, cut = o.lp ?? 20000, wet = o.send ?? 0.2;
    if (o.x !== undefined) {
      const e = this.ear, dx = ok(o.x) - e.x, dy = ok(o.y ?? 0) - e.y, dz = ok(o.z ?? 0) - e.z, d = Math.hypot(dx, dy, dz); level /= 1 + (d / 9) ** 1.35; if (level < 0.006) return;
      pan = clamp((-dx * e.fz + dz * e.fx) / Math.max(4, d), -1, 1) * 0.78; const front = (dx * e.fx + dz * e.fz) / Math.max(1, d); cut = Math.min(cut, Math.max(480, 19000 * Math.exp(-d / 34) * (front < 0 ? 1 + front * 0.35 : 1))); wet *= 1 + Math.min(1.6, d / 26);
    }
    level = Math.min(1.2, level); const V = this.voices; for (let i = V.length - 1; i >= 0; i--) if (V[i].end < t) this.drop(i);
    const pr = level * (o.prio ?? 1);
    if (V.length >= MAX_VOICES) { let k = 0, m = 1e9; for (let i = 0; i < V.length; i++) { const v = V[i], left = clamp((v.end - t) / Math.max(0.05, v.end - v.t0), 0, 1), s = v.loud * left * left; if (s < m) { m = s; k = i; } } if (m > pr) return; const v = V[k]; v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.006); try { v.src.stop(t + 0.04); } catch { /* already over */ } V.splice(k, 1); }
    const c = g.ctx, src = c.createBufferSource(); src.buffer = toBuffer(buf); const rate = clamp(ok(o.rate ?? 1, 1), 0.3, 3); const sr = rate * (o.bus ? 1 : this.warp); src.playbackRate.value = sr; const vg = c.createGain(); vg.gain.value = level; const nodes: AudioNode[] = [src, vg]; let n: AudioNode = src;
    if (cut < 17000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.4; n.connect(f); n = f; nodes.push(f); } n.connect(vg); n = vg;
    if (Math.abs(pan) > 0.02) { const p = c.createStereoPanner(); p.pan.value = pan; n.connect(p); n = p; nodes.push(p); } n.connect(o.bus ?? g.world); if (!o.bus && wet > 0) { const s = c.createGain(); s.gain.value = wet; n.connect(s); s.connect(g.room); s.connect(g.street); nodes.push(s); }
    const at = t + Math.max(0, o.delay ?? 0); src.start(at); const voice: Voice = { src, g: vg, t0: at, end: at + buf.length / SR / sr, loud: pr, rate, nodes }; V.push(voice);
    src.onended = () => { for (const x of nodes) x.disconnect(); const i = V.indexOf(voice); if (i >= 0) V.splice(i, 1); };
  }
  private drop(i: number) { this.voices.splice(i, 1); }
  private queue() { if (this.queued) return; this.queued = true; queueMicrotask(() => { this.queued = false; this.flush(); }); } // runs after the current frame's callback

  break(kind: SoundKind, x: number, y: number, z: number, energy: number): void {
    if (!this.g || this.held) return; const e = clamp(ok(energy), 1, 1e6), w = e; let a = this.agg.get(kind); if (!a) this.agg.set(kind, a = { n: 0, e: 0, x: 0, y: 0, z: 0 }); a.n++; a.e += e; a.x += ok(x) * w; a.y += ok(y) * w; a.z += ok(z) * w; this.queue();
  }
  impact(kind: SoundKind, x: number, y: number, z: number, dv: number, mass: number): void {
    if (!this.g || this.held) return; const m = clamp(ok(mass), 0.01, 1e5), v = Math.abs(ok(dv)), ke = 0.5 * m * v * v; if (ke < 0.6) return; const H = this.hits; if (H.length < 5) H.push({ kind, x: ok(x), y: ok(y), z: ok(z), ke, mass: m }); else { let k = 0; for (let i = 1; i < 5; i++) if (H[i].ke < H[k].ke) k = i; if (H[k].ke < ke) H[k] = { kind, x: ok(x), y: ok(y), z: ok(z), ke, mass: m }; } this.queue();
  }
  /** One frame's worth of breaking becomes at most a few layers per material. */
  private flush() {
    const t = this.now, b = this.b, r = this.r; let total = 0, tx = 0, ty = 0, tz = 0;
    for (const [k, a] of [...this.agg].sort((p, q) => q[1].e - p[1].e)) {
      const x = a.x / a.e, y = a.y / a.e, z = a.z / a.e, L = clamp(0.17 + 0.25 * Math.log10(1 + a.e / 25) + 0.04 * Math.log2(1 + a.n), 0, 1.15); total += a.e; tx += a.x; ty += a.y; tz += a.z;
      const p = this.lastBreak.get(k); const big = a.n >= 4 || a.e > 2200; if (p && t - p.t < (big ? 0.085 : 0.04) && L < p.l * 1.18) continue; this.lastBreak.set(k, { t, l: L });
      const at = { x, y, z }, heavy = clamp(1.12 - 0.07 * Math.log10(1 + a.e / 100), 0.82, 1.12);
      if (big) { this.play(r.pick(b.big[k]), L, { ...at, rate: heavy * r.range(0.9, 1.1), prio: 1.2 }); this.play(r.pick(b.small[k]), L * 0.7, { ...at, rate: r.range(0.85, 1.15) }); if (a.n >= 14) this.play(r.pick(b.big[k]), L * 0.65, { ...at, rate: heavy * r.range(0.72, 0.9), delay: r.range(0.04, 0.1) }); }
      else { this.play(r.pick(b.small[k]), L, { ...at, rate: heavy * r.range(0.86, 1.16) }); if (a.n > 1) this.play(r.pick(b.small[k]), L * 0.7, { ...at, rate: r.range(0.8, 1.2), delay: r.range(0.012, 0.05) }); }
    }
    if (total > 1500 && this.ready('bthud', 0.09)) this.play(b.thud[total > 12000 ? 2 : total > 5000 ? 1 : 0], clamp(0.22 * Math.log10(total / 150), 0, 0.95), { x: tx / total, y: ty / total, z: tz / total, rate: r.range(0.9, 1.1), prio: 1.4 });
    this.agg.clear();
    for (const h of this.hits.sort((p, q) => q.ke - p.ke)) {
      const L = clamp(0.04 + 0.15 * Math.log10(1 + h.ke / 2), 0, 0.9); if (!this.ready('hit' + h.kind, 0.055)) continue; const rate = clamp(1.32 - 0.2 * Math.log10(1 + h.mass), 0.55, 1.3) * r.range(0.92, 1.08);
      this.play(r.pick(b.small[h.kind]), L, { x: h.x, y: h.y, z: h.z, rate, lp: 3200 + 9000 * L }); if (h.ke > 350 && this.ready('hthud', 0.07)) this.play(b.thud[h.mass > 150 ? 2 : h.mass > 40 ? 1 : 0], L * 0.65, { x: h.x, y: h.y, z: h.z, rate: r.range(0.9, 1.12) });
    }
    this.hits.length = 0;
  }
  collapse(x: number, y: number, z: number, mass: number): void { const m = clamp(ok(mass), 1, 1e6); if (!this.g || !this.ready('collapse' + (m > 2500 ? 1 : 0), 0.45)) return; const L = clamp(0.4 + 0.28 * Math.log10(1 + m / 200), 0.3, 1.2); this.play(this.b.collapse[m > 2500 ? 1 : 0], L, { x, y, z, rate: clamp(1.12 - 0.09 * Math.log10(1 + m / 500), 0.75, 1.15) * this.r.range(0.95, 1.05), prio: 2, send: 0.45 }); }
  creak(x: number, y: number, z: number, amount: number): void { const a = clamp(ok(amount), 0, 1); if (!this.g || a < 0.02 || !this.ready('creak', 0.3 + this.r.next() * 0.3)) return; this.play(this.r.pick(this.b.creak), 0.12 + a * 0.34, { x, y, z, rate: this.r.range(0.72, 1.15) * (1.1 - a * 0.25), prio: 1.3 }); }
  /** size = blast radius in metres: 3 a gas grill (a sharp bang), 9 the gas station (deep, long, with a second swell). */
  explosion(x: number, y: number, z: number, size: number): void {
    const s = clamp(ok(size, 4), 0.5, 30); if (!this.g || !this.ready('boom', 0.08)) return; this.play(this.b.boom, clamp(0.32 + s * 0.1, 0, 1.2), { x, y, z, rate: clamp(1.42 - s * 0.075, 0.55, 1.4), prio: 3, send: 0.6 });
    const big = clamp((s - 4.5) / 4.5, 0, 1); if (big > 0) this.play(this.b.boom, big * 1.1, { x, y, z, rate: 0.46, lp: 420, delay: 0.11, prio: 2.5, send: 0.35 });
  }
  /** The tank's gun: crack, thump and echo; a moment later the next round goes in. */
  cannon(reload: number): void {
    if (!this.g) return; const b = this.b, r = this.r; this.play(b.boom, 0.95, { rate: r.range(1.12, 1.2), prio: 3, send: 0.8 }); this.play(b.thud[2], 1, { rate: 0.7, prio: 3 }); this.play(b.crash[1], 0.3, { rate: 1.7, lp: 5200, prio: 2 });
    this.play(b.small.metal[0], 0.32, { rate: 0.55, lp: 2600, delay: 0.42, prio: 1.6 }); this.play(b.thud[0], 0.34, { rate: 1.3, delay: reload - 0.42, prio: 1.6 }); this.play(b.crash[0], 0.16, { rate: 1.5, lp: 3000, delay: reload - 0.2, prio: 1.6 });
  }
  /** strength 0..1 */
  carCrash(strength: number): void { const s = clamp(ok(strength), 0, 1); if (!this.g || s < 0.02 || !this.ready('crash', 0.11)) return; this.play(this.b.crash[s > 0.45 ? 1 : 0], 0.2 + s * 0.75, { rate: this.r.range(0.9, 1.1) * (1.12 - s * 0.2), prio: 2, send: 0.25 }); }
  /** pitch is a multiplier: 0.8 deep, 1 normal, 1.35 child. */
  voice(kind: VoiceKind, x: number, y: number, z: number, pitch: number): void { if (!this.g || !this.b.voice[kind] || !this.ready('voice', 0.09)) return; this.play(this.r.pick(this.b.voice[kind]), { scream: 0.62, yelp: 0.55, angry: 0.55, happy: 0.55, gasp: 0.42 }[kind], { x, y, z, rate: clamp(ok(pitch, 1), 0.6, 1.7) * this.r.range(0.95, 1.05), prio: 1.8 }); }
  ui(kind: 'tick' | 'select' | 'ticket' | 'cash' | 'stamp' | 'fail' | 'whoosh' | 'countdown'): void { const g = this.g; if (!g || !this.b.ui[kind] || !this.ready('ui' + kind, 0.03)) return; this.play(this.b.ui[kind], { tick: 0.4, select: 0.7, ticket: 0.45, cash: 0.7, stamp: 1, fail: 0.65, whoosh: 0.6, countdown: 0.6 }[kind], { bus: g.ui, rate: kind === 'tick' || kind === 'ticket' ? this.r.range(0.95, 1.06) : 1, prio: 3 }); }

  /* ---------- the car ---------- */
  /** tank = 1: a big diesel, with tracks that clatter as fast as they run. */
  engine(rpm: number, throttle: number, speed: number, damage: number, tank = 0): void {
    const g = this.g; if (!g) return; rpm = clamp(ok(rpm), 0, 1); throttle = clamp(Math.abs(ok(throttle)), 0, 1); speed = Math.abs(ok(speed)); damage = clamp(ok(damage), 0, 1); const t = this.now, r = this.r;
    if (this.rpm - rpm > 0.11 && speed > 3 && t > this.shiftT + 0.35) { this.shiftT = t; this.dipUntil = t + 0.12; this.play(this.b.small.metal[0], 0.05, { rate: 0.7, lp: 1500, send: 0 }); } this.rpm = rpm; // up-shift
    if (damage > 0.35 && t > this.missUntil + 0.06 && r.next() < (damage - 0.3) * 0.09) this.missUntil = t + r.range(0.03, 0.09); // misfire
    const lim = rpm > 0.985 && (t * 14) % 1 < 0.4 ? 0.35 : 1, cut = t < this.dipUntil ? 0.3 : t < this.missUntil ? 0.35 : lim; this.to(g.dip.gain, cut, 0.018);
    const n = 850 + rpm * (tank ? 2600 : 5500), wob = 1 + (rpm < 0.06 ? Math.sin(t * 7.3) * 0.012 + Math.sin(t * 17.1) * 0.008 : 0); let k = 0; while (k < RPMS.length - 2 && n > RPMS[k + 1]) k++; const u = clamp(Math.log(n / RPMS[k]) / Math.log(RPMS[k + 1] / RPMS[k]), 0, 1); const load = 0.12 + 0.88 * throttle, amp = (tank ? 1.35 : 1) * (0.21 + 0.2 * rpm) * (0.6 + 0.4 * throttle);
    for (let i = 0; i < RPMS.length; i++) { const w = i === k ? Math.cos(u * Math.PI / 2) : i === k + 1 ? Math.sin(u * Math.PI / 2) : 0; this.lv(g.on[i], w * amp * Math.sqrt(load), 0.035); this.lv(g.off[i], w * amp * 0.85 * Math.sqrt(1 - load * 0.85), 0.05); if (w > 0) { const q = clamp(n / RPMS[i], 0.5, 2) * (tank ? 0.62 : 1) * wob * this.warp; this.to(g.on[i].src.playbackRate, q, 0.03); this.to(g.off[i].src.playbackRate, q, 0.03); } }
    this.to(g.engLp.frequency, 2300 + throttle * 3600 + rpm * 2400 + damage * 5000, 0.06); this.lv(g.rattle, tank ? Math.min(0.34, tank * 0.06) : damage ** 1.6 * (0.1 + 0.2 * rpm), 0.08); if (g.rattle.v > 0) this.to(g.rattle.src.playbackRate, tank ? 0.4 + tank * 0.07 : 0.6 + rpm * 1.3, 0.05);
    this.lv(g.wind, Math.min(0.42, (speed / 48) ** 1.8 * 0.4), 0.15); this.lv(g.asphalt, this.surf === 'grass' || this.surf === 'rubble' ? 0 : Math.min(0.2, speed / 42 * 0.17), 0.1); if (g.asphalt.v > 0) this.to(g.asphalt.src.playbackRate, 0.6 + Math.min(1.2, speed / 34), 0.1);
    if (this.surf === 'grass') this.lv(g.grass, clamp(Math.min(0.26, speed / 40) + this.slip * 0.3, 0, 0.55), 0.07); if (this.surf === 'rubble') this.lv(g.rubble, clamp(Math.min(0.4, speed / 22) + this.slip * 0.35, 0, 0.7) * (speed > 0.4 ? 1 : this.slip), 0.05);
  }
  private slip = 0;
  tyres(slip: number, surface: 'asphalt' | 'concrete' | 'grass' | 'rubble'): void {
    const g = this.g; this.slip = clamp(ok(slip), 0, 1); this.surf = surface; if (!g) return; const hard = surface === 'asphalt' || surface === 'concrete', s = this.slip;
    this.lv(g.squeal, hard && s > 0.08 ? ((s - 0.08) / 0.92) ** 1.25 * 0.4 : 0, 0.05); if (g.squeal.v > 0) this.to(g.squeal.src.playbackRate, (surface === 'concrete' ? 1.08 : 0.9) + s * 0.2, 0.08); if (surface !== 'grass') this.lv(g.grass, 0, 0.08); else this.lv(g.grass, Math.max(g.grass.v, s * 0.4), 0.06); if (surface !== 'rubble') this.lv(g.rubble, 0, 0.08); else this.lv(g.rubble, Math.max(g.rubble.v, s * 0.5), 0.06);
  }
  scrape(v: number): void { const g = this.g; if (!g) return; v = clamp(ok(v), 0, 1); this.lv(g.scrape, v ** 1.2 * 0.42, 0.04); if (v > 0) this.to(g.scrape.src.playbackRate, 0.75 + v * 0.45, 0.06); }
  interior(v: number): void { const g = this.g; v = clamp(ok(v), 0, 1); if (!g || Math.abs(v - this.inside) < 0.01 && v !== 0) return; if (v === this.inside) return; this.inside = v; this.to(g.cabin.frequency, 16000 * (1 - v) + 2100 * v, 0.09); this.to(g.roomOut.gain, 0.72 * v, 0.08); this.to(g.streetOut.gain, 0.34 * (1 - v * 0.8), 0.12); this.to(g.engRoom.gain, 0.6 * v, 0.08); this.lv(g.roomTone, 0.05 * v, 0.2); }
  horn(on: boolean, truck = false): void {
    const g = this.g; if (!g) return; const T = g.truck, t = g.ctx.currentTime;
    // The air needs a moment to build up and to run out, and the pitch goes with it. A tap still gives a proper blast.
    if (on && truck) { T.from = t; T.g.gain.cancelScheduledValues(t); T.g.gain.setTargetAtTime(0.44, t, 0.035); for (const { o, f } of T.tones) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(f * 0.94, t); o.frequency.setTargetAtTime(f, t, 0.05); } return; }
    if (T.from) { const e = Math.max(t, T.from + 0.45); T.from = 0; T.g.gain.setTargetAtTime(0, e, 0.075); for (const { o, f } of T.tones) o.frequency.setTargetAtTime(f * 0.93, e, 0.14); } this.to(g.horn.gain, on ? 0.42 : 0, on ? 0.008 : 0.025);
  }

  /* ---------- global ---------- */
  private get warp(): number { return 0.42 + 0.58 * this.scale; }
  setTimeScale(s: number): void { s = clamp(ok(s, 1), 0.05, 1); const ch = s !== this.scale; this.scale = s; const g = this.g; if (!g || !ch && s === 1) return; if (!ch) return; this.to(g.slow.frequency, s > 0.97 ? 19000 : 900 + 6500 * s, 0.09); for (const v of this.voices) this.to(v.src.playbackRate, v.rate * this.warp, 0.07); for (const l of [g.squeal, g.scrape, g.rubble, g.grass, g.wind]) this.to(l.src.playbackRate, this.warp, 0.07); if (this.band) this.band.warp = 0.7 + 0.3 * s; if (this.radioWant) { this.to(g.radioLp.frequency, 1100 + 3200 * s, 0.1); this.to(g.stackLp.frequency, 2000 + 10000 * s, 0.1); } }
  /** Pause: the world goes quiet, menu sounds still work and the radio carries on next door. */
  suspend(on: boolean): void { this.held = on; const g = this.g; if (!g) return; this.agg.clear(); this.hits.length = 0; this.to(g.world.gain, on ? 0 : 1, on ? 0.03 : 0.06); if (on) this.horn(false); this.to(g.radioLv.gain, this.radioWant ? (on ? 0.3 : 1) : 0, 0.1); this.to(g.radioLp.frequency, on ? 1200 : 4300, 0.1); this.to(g.stackLp.frequency, on ? 700 : 12000, 0.1); }
  radio(on: boolean): void {
    if (on === this.radioWant) return; this.radioWant = on; const g = this.g; if (!g) return; const t = this.now; this.play(this.b.static, 0.4, { bus: g.radioIn, prio: 2 }); g.radioLv.gain.cancelScheduledValues(t);
    if (on) { g.radioLv.gain.setTargetAtTime(this.held ? 0.3 : 1, t, 0.02); this.band ??= new Band(g.ctx, g.radioIn, g.stacks, this.b, Math.floor(performance.now()) % 997); if (this.metal) this.band.heavy(this.metal, 0); this.band.next = Math.max(this.band.next, t + 0.45); if (this.live) { clearInterval(this.timer); this.timer = window.setInterval(() => this.band?.pump(this.now + 0.7, this.now), 140); } }
    else { g.radioLv.gain.setTargetAtTime(0, t + 0.12, 0.05); clearInterval(this.timer); this.band?.stop(); }
  }
  /** Tune the metal instruments ahead of time, so that the switch itself costs nothing. */
  tuneUp(): void { metal(); }
  /** The band carries on with the very same tune as metal (from the next beat), or goes back to its old self (from the next bar). */
  heavy(on = true): void { if (on === !!this.metal) return; this.metal = on ? metal() : null; this.band?.heavy(this.metal, this.radioWant ? this.now : 0); }
  /** Offline rendering has no timers: schedule the radio up to a time by hand. */
  prerollRadio(until: number): void { this.band?.pump(until, 0); }
}

/* ---------- the house band: writes a new tune every minute or so ---------- */
type Chord = { root: number; t: number[] };
const MINOR = [0, 2, 3, 5, 7, 8, 10], CH: Record<string, Chord> = { i: { root: 0, t: [0, 3, 7] }, iv: { root: 5, t: [5, 8, 0] }, V: { root: 7, t: [7, 11, 2] }, III: { root: 3, t: [3, 7, 10] }, VII: { root: 10, t: [10, 2, 5] }, VI: { root: 8, t: [8, 0, 3] } };
const PROG = { tarA: ['i i V i iv i V i', 'i V V i i iv V i', 'i iv i V i iv V i'], tarB: ['III VII III III iv i V i', 'III III VII III VI III V i', 'VI VII III III iv i V V'], surfA: ['i i VI VI iv V i i', 'i VII VI V i VII V i', 'i i iv i VI V i V'], surfB: ['iv iv i i VI VI V V', 'VI VII i i VI VII V V'] };
interface Note { s: number; d: number; m: number; v: number }
interface Plan { surf: boolean; key: number; step: number; form: ('A' | 'B' | 'V')[]; ch: { A: Chord[]; B: Chord[] }; mel: { A: Note[][]; B: Note[][] } }
/** One bar as it was handed to the speakers. */
interface Bar { P: Plan; bar: number; t0: number; st: number }
class Band {
  next = 0; warp = 1; private song = 0; private bar = 0; private r: Rng; private live = new Map<AudioBufferSourceNode, { g: GainNode; t: number }>(); private plan!: Plan; private metal: Metal | null = null; private past: Bar[] = []; private from = 0;
  constructor(private ctx: BaseAudioContext, private out: AudioNode, private stacks: Stacks, private b: Bank, seed: number) { this.r = new Rng(seed + 3); this.compose(); }
  private compose() {
    const r = this.r, surf = this.song++ % 3 === 2, key = r.pick([57, 59, 62, 64, 55]); const pick = (a: string[]) => r.pick(a).split(' ').map(x => CH[x]); const A = pick(surf ? PROG.surfA : PROG.tarA), B = pick(surf ? PROG.surfB : PROG.tarB);
    this.plan = { surf, key, step: surf ? 60 / r.range(148, 162) / 2 : 60 / r.range(122, 134) / 3, form: r.pick([['V', 'A', 'A', 'B', 'A', 'V'], ['A', 'A', 'B', 'B', 'A'], ['V', 'A', 'B', 'A', 'A']] as ('A' | 'B' | 'V')[][]), ch: { A, B }, mel: { A: this.tune(A, surf, 0), B: this.tune(B, surf, 3) } }; this.bar = 0;
  }
  /** Two-bar motif, restated on the changing harmony, answered by a cadence: that is what makes it sound like a tune. */
  private tune(ch: Chord[], surf: boolean, lift: number): Note[][] {
    const r = this.r, n = surf ? 8 : 6, RH = surf ? [[1, 1, 1, 1, 1, 1, 1, 1], [2, 0, 1, 1, 2, 0, 1, 1], [1, 1, 2, 0, 1, 1, 2, 0], [3, 0, 0, 1, 2, 0, 2, 0]] : [[1, 1, 1, 1, 1, 1], [2, 0, 1, 2, 0, 1], [1, 1, 1, 2, 0, 1], [2, 0, 1, 1, 1, 1], [3, 0, 0, 1, 1, 1]];
    const rh = [r.pick(RH), r.pick(RH)], shape = [0, 1].map(() => Array.from({ length: n }, () => r.pick([-1, -1, 1, 1, 1, -2, 2]))); let deg = 7 + lift; // scale degree above the key note
    const at = (d: number) => { const o = Math.floor(d / 7); return MINOR[((d % 7) + 7) % 7] + 12 * o; }; const snap = (d: number, c: Chord) => { for (const k of [0, 1, -1, 2, -2]) if (c.t.includes((((at(d + k)) % 12) + 12) % 12) || (at(d + k) % 12 === 10 && c.t.includes(11))) return d + k; return d; };
    return ch.map((c, bi) => { const out: Note[] = []; const cad = bi === ch.length - 1, R = cad ? (surf ? [2, 0, 2, 0, 4, 0, 0, 0] : [1, 1, 1, 3, 0, 0]) : rh[bi % 2], S = shape[bi % 2]; if (bi % 4 === 0) deg = 7 + lift + (bi ? -1 : 0);
      for (let s = 0; s < n; s++) { if (!R[s]) continue; const strong = s % (surf ? 4 : 3) === 0; if (strong) deg = snap(deg, c); if (cad && s >= (surf ? 4 : 3)) deg = 7; let m = at(deg); if (c.t.includes(11) && ((m % 12) + 12) % 12 === 10) m += 1; out.push({ s, d: R[s], m, v: strong ? 1 : 0.7 }); deg += S[s]; if (deg > 12 + lift) deg -= 3; if (deg < 4) deg += 3; } return out; });
  }
  private hit(buf: Buf, t: number, v: number, rate = 1, dur = 0, to = this.out) {
    if (t < this.from) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = toBuffer(buf); s.playbackRate.value = rate * this.warp; g.gain.setValueAtTime(v, t); if (dur) g.gain.setTargetAtTime(0, t + dur, 0.03); s.connect(g); g.connect(to); s.start(t); if (dur) s.stop(t + dur + 0.2); this.live.set(s, { g, t }); s.onended = () => { s.disconnect(); g.disconnect(); this.live.delete(s); };
  }
  private tone(set: Map<number, Buf>, m: number, t: number, v: number, dur = 0, to = this.out) { let k = 0, d = 99; for (const q of set.keys()) if (Math.abs(q - m) < d) { d = Math.abs(q - m); k = q; } this.hit(set.get(k)!, t, v, midi(m) / midi(k), dur, to); }
  stop() { this.past.length = 0; for (const s of this.live.keys()) try { s.stop(this.ctx.currentTime + 0.25); } catch { /* not started */ } }
  /** Hand the tune over on the next strong beat, or bar on the way back: what the old line-up has already queued from there on is taken back and played again on the new instruments. */
  heavy(kit: Metal | null, now: number) {
    this.metal = kit; const on = this.past.filter(b => b.t0 + b.st * (b.P.surf ? 8 : 6) > now + 0.05); if (!now || !on.length) return;
    let at = on[on.length - 1].t0 + on[on.length - 1].st * (on[on.length - 1].P.surf ? 8 : 6), from = on[0]; find: for (const b of on) for (let s = 0; s < (b.P.surf ? 8 : 6); s += !kit ? 8 : b.P.surf ? 2 : 3) if (b.t0 + s * b.st > now + 0.05) { at = b.t0 + s * b.st; from = b; break find; }
    for (const [s, n] of this.live) if (n.t > at - 0.02) try { s.stop(now); } catch { /* not started */ } else n.g.gain.setTargetAtTime(0, at - 0.01, kit ? 0.02 : 0.14);
    if (!kit) { this.from = at - 0.002; for (const b of on) this.plain(b); this.from = 0; return; }
    for (let t = at - from.st / 2, k = 0; t > now + 0.03 && k < 6; t -= from.st / 2, k++) this.hit(kit.snare, t, 0.75 - k * 0.09, 1 - k * 0.04, 0, this.stacks.mid); // a fill up to the beat
    for (const b of on) this.thrash(b, kit, at - 0.002); this.hit(kit.crash, at, 0.6, 1, 0, this.stacks.mid);
  }
  pump(until: number, now: number) { if (this.next < now) this.next = now + 0.05; let guard = 0; while (this.next < until && guard++ < 200) this.play(); }
  private play() {
    const P = this.plan, st = P.step / this.warp; if (this.bar >= P.form.length * 8) { this.next += P.step * 6; this.compose(); return; }
    const b: Bar = { P, bar: this.bar++, t0: this.next, st }; this.past.push(b); if (this.past.length > 5) this.past.shift(); this.next += st * (P.surf ? 8 : 6); if (this.metal) this.thrash(b, this.metal, 0); else this.plain(b);
  }
  /** One bar on accordion, mandolin and tambourine, or on the surf guitar. */
  private plain({ P, bar, t0, st }: Bar) {
    const sec = Math.floor(bar / 8), part = P.form[sec], i = bar % 8;
    const c = part === 'B' ? P.ch.B[i] : P.ch.A[i], mel = part === 'V' ? null : P.mel[part][i], r = this.r, T = (s: number) => t0 + s * st + r.range(0, 0.006), b = this.b, last = sec === P.form.length - 1 && i === 7, second = sec > 0 && P.form[sec - 1] === part;
    const low = (s: number) => { let m = P.key - 24 + s; while (m > 52) m -= 12; while (m < 36) m += 12; return m; }, near = (s: number, lo: number) => { let m = P.key + s; while (m >= lo + 12) m -= 12; while (m < lo) m += 12; return m; };
    if (last) { this.tone(b.bass, low(0), t0, 0.6); for (const x of CH.i.t) { this.tone(b.reed, near(x, 57), t0, 0.16, st * 2.5); this.tone(b.mando, near(x, 67), t0 + 0.02, 0.3); } this.hit(b.tamb, t0, 0.4); return; }
    if (!P.surf) { // tarantella: oom-pah-pah twice a bar, tambourine shakes, bellows on the off-beats
      this.tone(b.bass, low(c.root), T(0), 0.62); this.tone(b.bass, low(c.root + 7), T(3), 0.5); for (const s of [1, 2, 4, 5]) for (const x of c.t) this.tone(b.reed, near(x, 57), T(s), 0.052, st * 0.62); for (let s = 0; s < 6; s++) this.hit(b.tamb, T(s), s % 3 === 0 ? 0.2 : 0.09); this.hit(b.tap, T(0), 0.3); this.hit(b.brush, T(3), 0.22);
      for (const q of mel ?? []) { const m = P.key + 12 + q.m; this.tone(b.mando, m, T(q.s), 0.42 * q.v); if (q.d > 1) for (let k = 1; k < q.d * 2; k++) this.tone(b.mando, m, t0 + (q.s + k / 2) * st, 0.2 * q.v); if (second) this.tone(b.reed, m - 12, T(q.s), 0.12 * q.v, q.d * st * 0.85); } // long notes are tremolo-picked
      if (!mel) for (let s = 0; s < 6; s++) this.tone(b.mando, near(c.t[[0, 1, 2, 0, 2, 1][s]], 69), T(s), 0.24);
    } else { // surf: spring-reverb guitar over a galloping snare
      for (let s = 0; s < 8; s++) this.tone(b.bass, low(c.root + [0, 0, 7, 7, 12, 12, 7, 7][s]), T(s), s % 2 ? 0.34 : 0.5); for (const s of [0, 4]) this.hit(b.tap, T(s), 0.42, 0.7); for (const s of [2, 3, 6]) this.hit(b.brush, T(s), s === 3 ? 0.2 : 0.4, 0.9); for (let s = 0; s < 8; s += 2) this.hit(b.tamb, T(s + 1), 0.08); for (const x of c.t) this.tone(b.reed, near(x, 60), T(2), 0.045, st * 0.8), this.tone(b.reed, near(x, 60), T(6), 0.045, st * 0.8);
      for (const q of mel ?? []) { const m = P.key + q.m; this.tone(b.twang, m, T(q.s), 0.46 * q.v, q.d * st + 0.18); if (second) this.tone(b.mando, m + 12, T(q.s), 0.16 * q.v); } if (!mel) for (let s = 0; s < 8; s++) this.tone(b.twang, near(c.t[[0, 1, 2, 1, 0, 2, 1, 2][s]], 55), T(s), 0.26, st + 0.1);
    }
  }
  /** The same bar for two rhythm guitars, bass, double kick and a lead that carries the melody. Nothing before `from` is played. */
  private thrash({ P, bar, t0, st }: Bar, k: Metal, from: number) {
    const sec = Math.floor(bar / 8), part = P.form[sec], i = bar % 8, c = part === 'B' ? P.ch.B[i] : P.ch.A[i], mel = part === 'V' ? null : P.mel[part][i], n = P.surf ? 8 : 6, beat = P.surf ? 4 : 3, last = sec === P.form.length - 1 && i === 7, second = sec > 0 && P.form[sec - 1] === part, o = this.stacks;
    const fit = (s: number, lo: number) => { let m = P.key + s; while (m >= lo + 12) m -= 12; while (m < lo) m += 12; return m; }, root = fit(c.root, 36), deep = fit(c.root, 28);
    const hit = (b: Buf, s: number, v: number, rate = 1) => { const t = t0 + s * st; if (t >= from) this.hit(b, t, v, rate, 0, o.mid); }, tone = (set: Map<number, Buf>, m: number, s: number, v: number, d: number, to: AudioNode) => { const t = t0 + s * st; if (t >= from) this.tone(set, m, t, v, d, to); };
    const chord = (s: number, d: number, v = 0.62) => { tone(k.chord[0], root, s, v, d * st, o.left); tone(k.chord[1], root, s + 0.03, v, d * st, o.right); }, chug = (s: number, v = 0.74) => { tone(k.chug[0], root, s, v, 0, o.left); tone(k.chug[1], root, s + 0.03, v, 0, o.right); };
    const sing = (m: number, s: number, d: number, v: number) => tone(k.lead, m, s, v, d * st * 0.94, o.lead);
    if (last) { chord(0, n, 0.72); tone(k.bass, deep, 0, 0.6, st * n, o.mid); hit(k.kick, 0, 0.8); hit(k.snare, 0, 0.6); hit(k.crash, 0, 0.55); sing(P.key + 12, 0, n * 0.8, 0.3); return; }
    if (i % 4 === 0) hit(k.crash, 0, i ? 0.3 : 0.5); const open = part === 'B', roll = open || second;
    if (open) { chord(0, beat); chord(beat, n - beat, 0.56); } else for (let b = 0; b < n; b += beat) { chord(b, 0.95, 0.64); for (let s = 1; s < beat; s++) { chug(b + s); if (P.surf && s !== 2) chug(b + s + 0.5, 0.56); } }
    for (let s = 0; s < n; s++) { tone(k.bass, deep, s, s % beat ? 0.25 : 0.34, st * 0.95, o.mid); hit(k.hat, s, s % beat ? 0.1 : 0.2); }
    if (P.surf) { for (const s of [2, 6]) hit(k.snare, s, 0.62); for (const s of roll ? [0, 0.5, 1, 1.5, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6.5, 7, 7.5] : [0, 1, 1.5, 3, 4, 5, 5.5, 7]) hit(k.kick, s, s % 4 ? 0.48 : 0.7); }
    else { hit(k.snare, 3, 0.65); for (const s of roll ? [0, 0.5, 1, 1.5, 2, 2.5, 3.5, 4, 4.5, 5, 5.5] : [0, 1, 2, 4, 5]) hit(k.kick, s, s ? 0.48 : 0.7); }
    if (i === 7) for (let s = n - 2; s < n; s += 0.5) hit(k.snare, s, 0.4 + (s - n + 2) * 0.1, 0.94);
    for (const q of mel ?? []) { const m = P.key + q.m; sing(m, q.s, q.d, 0.36 + 0.06 * q.v); if (second) { const d = MINOR.indexOf((((q.m === 11 ? 10 : q.m) % 12) + 12) % 12); sing(m + (d < 0 ? 3 : (MINOR[(d + 2) % 7] - MINOR[d] + 12) % 12), q.s, q.d, 0.2); } } // the repeat is played as twin guitars, a third apart
    if (!mel) for (let s = 0; s < n; s++) sing(P.surf ? fit(c.t[[0, 1, 2, 1, 0, 2, 1, 2][s]], 60) : fit(c.t[[0, 1, 2, 0, 2, 1][s]], 69), s, 1, 0.3);
  }
}
export { KINDS };
