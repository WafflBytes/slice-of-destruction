/** Sample bank, computed by hand at start-up (no files, no context needed). Everything is mono Float32Array at SR. */
import { Rng, clamp } from '../core/math.ts';
import type { SoundKind } from '../core/materials.ts';

export const SR = 32000;
export type Buf = Float32Array<ArrayBuffer>;
const TAU = Math.PI * 2;
const make = (s: number): Buf => new Float32Array(Math.max(8, Math.floor(s * SR)));

/* ---------- blocks ---------- */
/** RBJ biquad run in place. */
export function biquad(b: Float32Array, type: 'lp' | 'hp' | 'bp' | 'pk', f: number, q = 0.707, gain = 0, passes = 1): void {
  const w = TAU * Math.min(f, SR * 0.46) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (gain / 40);
  let b0 = 0, b1 = 0, b2 = 0, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (type === 'hp') { b1 = -1 - c; b0 = b2 = -b1 / 2; } else if (type === 'bp') { b0 = al; b2 = -al; } else { b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const n = b.length;
  for (let p = 0; p < passes; p++) for (let i = 0; i < n; i++) { const x = b[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; b[i] = y; } // passes > 1: loops settle into a seamless cycle (state carries over)
}
const loopFilter = (b: Float32Array, type: 'lp' | 'hp' | 'bp' | 'pk', f: number, q = 0.707, g = 0) => { const src = b.slice(); const two = new Float32Array(b.length * 2); two.set(src); two.set(src, b.length); biquad(two, type, f, q, g); b.set(two.subarray(b.length)); };
const noise = (b: Float32Array, r: Rng, amp = 1, from = 0, to = b.length) => { for (let i = from; i < to; i++) b[i] += (r.next() * 2 - 1) * amp; return b; };
/** One struck resonance: exponentially damped sine. */
const ring = (b: Float32Array, at: number, f: number, decay: number, amp: number, ph = 0) => {
  const s = Math.floor(at * SR), n = Math.min(b.length - s, Math.floor(decay * 7 * SR)); if (f > SR * 0.45 || s < 0) return; const w = TAU * f / SR, c = 2 * Math.cos(w), k = Math.exp(-1 / (decay * SR)); let y1 = Math.sin(ph - w), y2 = Math.sin(ph - 2 * w), e = amp;
  for (let i = 0; i < n; i++) { const y = c * y1 - y2; y2 = y1; y1 = y; b[s + i] += y * e; e *= k; }
};
/** Short filtered noise hit added at a time. */
const burst = (b: Float32Array, r: Rng, at: number, dur: number, f: number, q: number, amp: number, type: 'bp' | 'lp' | 'hp' = 'bp', attack = 0.0006) => {
  const n = Math.floor(dur * 5 * SR), t = new Float32Array(n), k = Math.exp(-1 / (dur * SR)), a = Math.max(1, attack * SR); let e = 1; for (let i = 0; i < n; i++) { t[i] = (r.next() * 2 - 1) * e * Math.min(1, i / a); e *= k; } biquad(t, type, f, q); const s = Math.floor(at * SR), g = amp * (type === 'bp' ? 1 + q * 0.6 : 1); for (let i = 0; i < n && s + i < b.length; i++) b[s + i] += t[i] * g;
};
const mixIn = (b: Float32Array, src: Float32Array, at: number, amp: number, rate = 1) => { let s = Math.floor(at * SR), p = 0; const m = src.length - 1; for (; s < b.length && p < m; s++, p += rate) { const i = p | 0, f = p - i; b[s] += (src[i] * (1 - f) + src[i + 1] * f) * amp; } };
const fade = <T extends Float32Array>(b: T, s = 0.03): T => { const n = Math.min(b.length, Math.floor(s * SR)); for (let i = 0; i < n; i++) b[b.length - 1 - i] *= i / n; return b; };
const drive = <T extends Float32Array>(b: T, g: number): T => { for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * g); return b; };
export function normalise<T extends Float32Array>(b: T, peak = 0.9): T { let m = 0, dc = 0; if (b.length > SR * 0.9) { for (const v of b) dc += v; dc /= b.length; } /* on a short click removing the mean would add a step */ for (let i = 0; i < b.length; i++) { b[i] -= dc; m = Math.max(m, Math.abs(b[i])); } const k = m > 1e-9 ? peak / m : 0; for (let i = 0; i < b.length; i++) b[i] = Number.isFinite(b[i]) ? b[i] * k : 0; return b; }

/* ---------- materials: small = a single piece, big = a wall's worth ---------- */
const WOOD = [1, 1.58, 2.24, 2.92, 3.7, 4.9], GLASS = [1, 1.51, 2.32, 2.79, 3.6, 4.83], PLATE = [1, 1.42, 1.93, 2.41, 2.88, 3.63, 4.37, 5.72, 6.9];
const modes = (b: Float32Array, r: Rng, at: number, f: number, set: number[], decay: number, amp: number, damp = 0.75) => set.forEach((m, i) => ring(b, at, f * m * r.range(0.985, 1.015), decay * damp ** i, amp * r.range(0.4, 1) / (1 + i * 0.45), r.range(0, 1)));

/** A fibre crack: a very fast run of tiny snaps that accelerates into one loud break. */
const crack = (b: Float32Array, r: Rng, at: number, f: number, amp: number, tail: number) => { let t = at; const n = r.int(3, 7); for (let i = 0; i < n; i++) { burst(b, r, t, 0.0012, f * r.range(1.6, 3.4), 1.2, amp * r.range(0.2, 0.55)); t += r.range(0.002, 0.012) * (1 - i / n * 0.6); } burst(b, r, t, 0.004, f * 2.4, 0.7, amp); burst(b, r, t, 0.012, f, 0.9, amp * 0.8); modes(b, r, t, f * r.range(0.45, 0.6), WOOD, tail, amp * 0.42, 0.7); };
const HIT: Record<SoundKind, (r: Rng, big: boolean) => Buf> = {
  timber(r, big) { const b = make(big ? 0.95 : 0.4), n = big ? 5 : 1; for (let i = 0; i < n; i++) crack(b, r, i ? r.range(0.02, 0.34) : 0, r.range(420, 900), i ? r.range(0.3, 0.8) : 1, r.range(0.018, 0.04)); if (big) { ring(b, 0.01, 84, 0.075, 0.8); for (let i = 0; i < 14; i++) burst(b, r, r.range(0.1, 0.65), r.range(0.002, 0.008), r.range(1100, 3600), 1.6, r.range(0.05, 0.22)); } return b; },
  wood(r, big) { const b = make(big ? 0.7 : 0.26), n = big ? 6 : 1; for (let i = 0; i < n; i++) crack(b, r, i ? r.range(0.01, 0.26) : 0, r.range(800, 1700), i ? r.range(0.25, 0.75) : 1, r.range(0.009, 0.02)); for (let i = 0; i < (big ? 22 : 3); i++) burst(b, r, r.range(0.02, big ? 0.5 : 0.14), r.range(0.0015, 0.005), r.range(2200, 6200), 1.8, r.range(0.05, 0.25)); return b; }, // splintering
  plaster(r, big) { // dull thump, then paper-and-gypsum crunch
    const b = make(big ? 0.85 : 0.32); burst(b, r, 0, 0.02, 260, 0.8, 1.1); ring(b, 0, r.range(120, 160), 0.028, 0.55); burst(b, r, 0, 0.007, 1500, 0.6, 0.7); const n = big ? 90 : 15; for (let i = 0; i < n; i++) { const t = r.next() ** 2 * (big ? 0.62 : 0.2); burst(b, r, t, r.range(0.0015, 0.007), r.range(700, 4200), 0.9, r.range(0.05, 0.4) * (1 - t)); } burst(b, r, 0.02, big ? 0.16 : 0.05, 3000, 0.5, 0.12, 'bp', 0.01); return b; },
  brick(r, big) { const b = make(big ? 1.5 : 0.38), n = big ? 26 : 2; burst(b, r, 0, 0.012, 420, 0.8, 1); burst(b, r, 0, 0.003, 2400, 0.7, 0.7); for (let i = 0; i < n; i++) { const t = i ? r.next() ** 1.4 * (big ? 1.15 : 0.12) : 0, a = i ? r.range(0.12, 0.6) * (1 - t * 0.55) : 0.9, f = r.range(520, 1500); burst(b, r, t, 0.004, f * 1.7, 1, a); modes(b, r, t, f, [1, 1.83, 2.71], r.range(0.007, 0.018), a * 0.5); burst(b, r, t + 0.004, 0.018, 3800, 0.6, a * 0.16); } if (big) { burst(b, r, 0, 0.3, 190, 0.6, 0.75, 'lp', 0.01); ring(b, 0, 66, 0.1, 0.7); } return b; },
  glass(r, big) { // crash, then a rain of shards
    const b = make(big ? 1.7 : 0.6); burst(b, r, 0, big ? 0.045 : 0.012, 5200, 0.5, 0.9, 'hp'); burst(b, r, 0, 0.004, 2600, 0.8, 0.7); const n = big ? 60 : 9; for (let i = 0; i < n; i++) { const t = i < n * 0.3 ? r.range(0, 0.05) : r.next() ** 1.7 * (big ? 1.25 : 0.32), f = r.range(2300, 6400); modes(b, r, t, f, GLASS.slice(0, 3), r.range(0.012, 0.06), r.range(0.06, 0.34) * (1 - t * 0.5)); if (i % 3 === 0) burst(b, r, t, 0.0015, 7600, 1, 0.22); } return b; },
  metal(r, big) { const b = make(big ? 1.5 : 0.7), f = big ? r.range(140, 230) : r.range(420, 780); burst(b, r, 0, 0.004, 2600, 0.6, 0.8); modes(b, r, 0, f, PLATE, big ? 0.26 : 0.13, 0.7, 0.86); if (big) { for (let i = 0; i < 5; i++) { const t = r.range(0.05, 0.55); modes(b, r, t, r.range(300, 1100), PLATE.slice(0, 6), r.range(0.05, 0.16), r.range(0.15, 0.4)); burst(b, r, t, 0.006, 1900, 0.8, 0.3); } burst(b, r, 0, 0.07, 480, 0.7, 0.9); } return b; },
  ceramic(r, big) { const b = make(big ? 1 : 0.4), n = big ? 26 : 5; burst(b, r, 0, 0.004, 3000, 0.7, 0.9); for (let i = 0; i < n; i++) { const t = i ? r.next() ** 1.6 * (big ? 0.72 : 0.2) : 0; modes(b, r, t, r.range(1300, 3600), [1, 1.72, 2.6], r.range(0.006, 0.024), i ? r.range(0.12, 0.5) : 0.9); burst(b, r, t, 0.002, 5200, 0.9, 0.2); } return b; },
  soft(r, big) { const b = make(big ? 0.55 : 0.3); burst(b, r, 0, 0.035, 150, 0.7, 1.3, 'lp', 0.004); ring(b, 0, 74, 0.05, 0.6); burst(b, r, 0.004, big ? 0.07 : 0.03, 900, 0.5, 0.3, 'bp', 0.006); if (big) for (let i = 0; i < 40; i++) burst(b, r, 0.03 + i * 0.006 * r.range(0.8, 1.2), 0.002, r.range(1400, 2600), 1.2, 0.2); return b; }, // ripping seams
  leaf(r, big) { const b = make(big ? 0.9 : 0.4), n = big ? 170 : 40, L = big ? 0.6 : 0.24; for (let i = 0; i < n; i++) { const t = r.next() * L; burst(b, r, t, r.range(0.001, 0.006), r.range(2600, 8000), 0.9, r.range(0.05, 0.34) * Math.sin(Math.PI * (t / L * 0.86 + 0.12))); } for (let i = 0; i < (big ? 6 : 1); i++) crack(b, r, r.range(0, L * 0.6), r.range(1300, 2400), 0.35, 0.006); return b; },
  plastic(r, big) { const b = make(big ? 0.6 : 0.28), n = big ? 6 : 1; for (let i = 0; i < n; i++) { const t = i ? r.range(0.02, 0.32) : 0, f = r.range(380, 820); burst(b, r, t, 0.003, f * 3.6, 0.8, 0.8); modes(b, r, t, f, [1, 1.47, 2.12, 3.3], r.range(0.012, 0.03), 0.55); } return b; },
};
export const KINDS = Object.keys(HIT) as SoundKind[];

/* ---------- engine: a 4-stroke four, one loop per anchor speed, on and off the throttle ---------- */
export const RPMS = [850, 1500, 2300, 3300, 4600, 6300];
function engineLoop(rpm: number, load: boolean, r: Rng): Buf {
  const cyc = 120 / rpm, k = Math.max(4, Math.round(0.95 / cyc)), n = Math.round(k * cyc * SR), b = new Float32Array(n), intake = new Float32Array(n); const cyl = [1, 0.86, 0.95, 0.8], off = [0, 0.012, -0.01, 0.007];
  const width = load ? 0.0021 : 0.0032; // blow-down pulse
  for (let c = 0; c < k; c++) for (let j = 0; j < 4; j++) {
    const at = ((c + (j + off[j]) / 4 + r.range(-0.002, 0.002)) / k) * n, a = cyl[j] * r.range(load ? 0.92 : 0.7, 1.05); const L = Math.floor(SR * width * 7);
    for (let i = 0; i < L; i++) { const t = i / (SR * width), p = t * Math.exp(1 - t), q = -0.42 * Math.max(0, t - 1.8) * Math.exp(1.6 - (t - 1.8) * 1.1) * 0.6; b[(Math.floor(at) + i) % n] += a * (p + q) + (r.next() * 2 - 1) * p * (load ? 0.17 : 0.1); } // pressure, then rarefaction, with hot turbulence
    const vt = Math.floor(at + n / k / 8); for (let i = 0; i < 40; i++) b[(vt + i) % n] += (r.next() * 2 - 1) * 0.09 * (1 - i / 40); // tappets
    const half = n / k / 4; for (let i = 0; i < half; i++) intake[(Math.floor(at + half * 0.4) + i) % n] += (r.next() * 2 - 1) * Math.sin(Math.PI * i / half) ** 2;
  }
  // tail pipe: reflections off its two ends, then the box and the body
  const d1 = Math.round(SR * 0.0061), d2 = Math.round(SR * 0.0097); const o = b.slice(); for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) o[i] = b[i] - 0.46 * o[(i - d1 + n) % n] + 0.2 * o[(i - d2 + n) % n];
  loopFilter(o, 'pk', 118, 1.1, load ? 2 : 4); loopFilter(o, 'pk', 265, 1.4, 6); loopFilter(o, 'pk', 610, 1.2, load ? 8 : 3); loopFilter(o, 'pk', 1650, 1.1, load ? 6 : -2); loopFilter(o, 'lp', load ? 3600 + rpm * 0.35 : 1400 + rpm * 0.25); loopFilter(o, 'hp', 62);
  loopFilter(intake, 'bp', 420 + rpm * 0.09, 1.1); let m = 0; for (const v of o) m = Math.max(m, Math.abs(v)); const g = load ? 0.24 * m * (0.5 + rpm / 7000) : 0.07 * m; for (let i = 0; i < n; i++) o[i] = Math.tanh((o[i] + intake[i] * g) / m * (load ? 1.7 : 1.15)); 
  normalise(o, 1); let r2 = 0; for (const v of o) r2 += v * v; r2 = Math.sqrt(r2 / n); const kq = Math.min(1, 0.24 / r2); for (let i = 0; i < n; i++) o[i] *= kq; return o;
}
/** Seamless noise loop: tail cross-faded over the head. */
function loopNoise(sec: number, r: Rng, fn: (b: Float32Array) => void, peak = 0.8): Buf { const x = Math.floor(0.12 * SR), n = Math.floor(sec * SR), t = new Float32Array(n + x); fn(t); const b = new Float32Array(n); for (let i = 0; i < n; i++) b[i] = i < x ? t[i] * Math.sqrt(i / x) + t[n + i] * Math.sqrt(1 - i / x) : t[i]; void r; return normalise(b, peak); }

/* ---------- voices ---------- */
type Vw = 'a' | 'e' | 'i' | 'o' | 'u' | 'ae' | 'uh';
const F: Record<Vw, [number, number, number, number]> = { a: [760, 1180, 2550, 3500], e: [500, 1850, 2560, 3500], i: [300, 2280, 3050, 3700], o: [470, 860, 2450, 3400], u: [330, 760, 2300, 3300], ae: [700, 1720, 2480, 3500], uh: [580, 1150, 2450, 3400] };
/** [time, vowel, pitch Hz, level, breath] keyframes; everything glides between them. */
type Key = [number, Vw, number, number, number];
function speak(keys: Key[], r: Rng, vib = 0.02, rough = 0.02): Buf {
  const L = keys[keys.length - 1][0], b = make(L + 0.06), n = b.length; const st = [0, 0, 0, 0, 0, 0, 0, 0]; let ph = 0, ki = 0, jit = 0, last = 0; const co = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], amp = [1, 0.62, 0.3, 0.16]; let f0 = 200, lv = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    if (i % 48 === 0) { while (ki < keys.length - 2 && t > keys[ki + 1][0]) ki++; const A = keys[ki], B = keys[ki + 1]; let u = clamp((t - A[0]) / Math.max(1e-4, B[0] - A[0]), 0, 1); u = u * u * (3 - 2 * u); jit += (r.range(-1, 1) - jit) * 0.3; f0 = (A[2] + (B[2] - A[2]) * u) * (1 + vib * Math.sin(TAU * 5.6 * t) * Math.min(1, t * 5) + jit * rough); lv = A[3] + (B[3] - A[3]) * u; br = A[4] + (B[4] - A[4]) * u;
      for (let k = 0; k < 4; k++) { const f = Math.max(F[A[1]][k] + (F[B[1]][k] - F[A[1]][k]) * u, k ? 0 : f0 * 1.02), bw = [90, 110, 170, 240][k], R = Math.exp(-Math.PI * bw / SR); co[k][0] = 2 * R * Math.cos(TAU * Math.min(f, 13000) / SR); co[k][1] = -R * R; co[k][2] = (1 - R) * Math.sqrt(1 - 2 * R * Math.cos(2 * TAU * f / SR) + R * R); } }
    ph += f0 / SR; if (ph >= 1) ph -= 1; const g = ph < 0.6 ? 0.5 - 0.5 * Math.cos(Math.PI * ph / 0.6) : ph < 0.72 ? Math.cos(Math.PI / 2 * (ph - 0.6) / 0.12) : 0; const src = (g - last) * 5 * (1 - br) + (r.next() * 2 - 1) * (0.03 + br * 0.55); last = g; let y = 0;
    for (let k = 0; k < 4; k++) { const v = co[k][2] * src + co[k][0] * st[k * 2] + co[k][1] * st[k * 2 + 1]; st[k * 2 + 1] = st[k * 2]; st[k * 2] = v; y += v * amp[k] * (k % 2 ? -1 : 1); }
    b[i] = y * lv;
  }
  biquad(b, 'hp', 140); normalise(b, 1); drive(b, 1.6); return normalise(fade(b), 0.85);
}
export type VoiceKind = 'scream' | 'yelp' | 'angry' | 'happy' | 'gasp';
const VOICES: Record<VoiceKind, Key[][]> = {
  scream: [[[0, 'uh', 380, 0, 0.3], [0.05, 'ae', 620, 0.9, 0.05], [0.25, 'a', 830, 1, 0.05], [0.75, 'a', 790, 1, 0.06], [1.05, 'a', 520, 0.5, 0.2], [1.2, 'uh', 320, 0, 0.5]], [[0, 'o', 300, 0, 0.2], [0.06, 'o', 420, 0.8, 0.05], [0.3, 'a', 700, 1, 0.05], [0.55, 'a', 560, 1, 0.05], [0.8, 'a', 760, 1, 0.05], [1.1, 'uh', 400, 0, 0.3]], [[0, 'i', 560, 0, 0.3], [0.05, 'i', 780, 1, 0.05], [0.6, 'i', 940, 1, 0.04], [0.85, 'e', 700, 0.6, 0.1], [0.95, 'e', 520, 0, 0.3]]],
  yelp: [[[0, 'u', 300, 0, 0.2], [0.03, 'u', 360, 0.8, 0.05], [0.13, 'a', 690, 1, 0.05], [0.26, 'a', 480, 0.6, 0.1], [0.33, 'uh', 330, 0, 0.3]], [[0, 'i', 520, 0, 0.2], [0.03, 'i', 720, 1, 0.05], [0.14, 'i', 1000, 0.9, 0.05], [0.2, 'i', 860, 0, 0.3]], [[0, 'a', 420, 0, 0.3], [0.03, 'a', 560, 1, 0.05], [0.12, 'i', 760, 1, 0.05], [0.17, 'i', 640, 0.15, 0.1], [0.23, 'a', 520, 1, 0.05], [0.36, 'a', 340, 0, 0.3]]],
  angry: [[[0, 'e', 170, 0, 0.6], [0.04, 'e', 230, 1, 0.05], [0.2, 'i', 270, 1, 0.05], [0.27, 'i', 220, 0.05, 0.1], [0.36, 'uh', 200, 0.05, 0.4], [0.4, 'ae', 250, 1, 0.05], [0.6, 'i', 200, 0.9, 0.05], [0.66, 'u', 190, 0.1, 0.1], [0.72, 'u', 230, 1, 0.05], [0.95, 'u', 150, 0, 0.2]], [[0, 'a', 180, 0, 0.1], [0.05, 'a', 240, 1, 0.04], [0.16, 'uh', 230, 0.12, 0.02], [0.21, 'a', 260, 1, 0.04], [0.34, 'i', 230, 0.15, 0.02], [0.4, 'i', 290, 1, 0.04], [0.55, 'uh', 250, 0.12, 0.02], [0.6, 'a', 220, 1, 0.04], [0.85, 'a', 140, 0, 0.2]], [[0, 'o', 200, 0, 0.3], [0.04, 'o', 260, 1, 0.05], [0.18, 'i', 300, 1, 0.05], [0.25, 'i', 240, 0, 0.2], [0.4, 'o', 210, 0, 0.3], [0.44, 'o', 290, 1, 0.05], [0.66, 'i', 330, 1, 0.05], [0.85, 'i', 190, 0, 0.2]]],
  happy: [[[0, 'u', 260, 0, 0.3], [0.05, 'u', 320, 0.9, 0.05], [0.25, 'u', 560, 1, 0.05], [0.33, 'u', 420, 0.25, 0.2], [0.4, 'u', 470, 1, 0.05], [0.75, 'u', 330, 0, 0.2]], [[0, 'i', 260, 0, 0.1], [0.05, 'i', 330, 0.7, 0.05], [0.16, 'ae', 480, 1, 0.05], [0.42, 'e', 420, 1, 0.05], [0.62, 'i', 330, 0, 0.2]], [[0, 'o', 260, 0, 0.2], [0.05, 'o', 330, 1, 0.05], [0.2, 'o', 300, 0.1, 0.4], [0.26, 'o', 380, 1, 0.05], [0.4, 'o', 330, 0.1, 0.4], [0.46, 'o', 430, 1, 0.05], [0.8, 'o', 260, 0, 0.3]]],
  gasp: [[[0, 'uh', 300, 0, 1], [0.12, 'a', 420, 0.8, 0.94], [0.32, 'a', 520, 1, 0.9], [0.4, 'a', 520, 0, 1]], [[0, 'u', 320, 0, 1], [0.1, 'o', 420, 0.7, 0.95], [0.26, 'a', 560, 1, 0.85], [0.34, 'a', 600, 0, 1]]],
};

/* ---------- instruments ---------- */
/** Doubled steel strings, plucked close to the bridge. */
function pluck(f: number, sec: number, bright: number, r: Rng, double = true): Buf {
  const b = make(sec); for (let s = 0; s < (double ? 2 : 1); s++) { const p = SR / (f * (s ? 1.0035 : 1)), n = Math.floor(p - 0.5), fr = p - 0.5 - n, d = new Float32Array(n + 1); for (let i = 0; i <= n; i++) d[i] = r.next() * 2 - 1; const q = d.slice(); const pk = Math.max(1, Math.floor(n * 0.13)); for (let i = 0; i <= n; i++) d[i] = q[i] - q[(i + pk) % (n + 1)]; for (let i = 1; i <= n; i++) d[i] = d[i] * bright + d[i - 1] * (1 - bright); let k = 0, prev = 0; const g = Math.pow(0.001, 1 / (f * sec * 1.25)); for (let i = Math.floor(s * 0.0012 * SR); i < b.length; i++) { const a = d[k], c = d[(k + 1) % (n + 1)], v = a + (c - a) * (1 - fr); b[i] += v; const lp = (v + prev) * 0.5 * g; prev = v; d[k] = lp; k = (k + 1) % (n + 1); } }
  biquad(b, 'pk', 480, 1.2, 4); biquad(b, 'pk', 1900, 1, 3); return normalise(fade(b, 0.05), 0.8);
}
/** Two musette reeds beating against each other; long, with a gentle bellows swell. */
function reed(f: number, sec: number): Buf {
  const b = make(sec), N = 1024, w = new Float32Array(N + 1); for (let h = 1; h <= 9 && f * h < 9000; h++) for (let i = 0; i <= N; i++) w[i] += Math.sin(TAU * (i % N) / N * h + h) * [1, 0.62, 0.74, 0.3, 0.36, 0.16, 0.18, 0.08, 0.08][h - 1];
  for (const d of [0.9965, 1.0042]) { let p = 0; const st = f * d * N / SR; for (let i = 0; i < b.length; i++) { const k = p | 0; b[i] += w[k] + (w[k + 1] - w[k]) * (p - k); p += st; if (p >= N) p -= N; } }
  for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] *= Math.min(1, t / 0.03) * Math.min(1, Math.max(0, sec - t) / 0.09); } return normalise(b, 0.6);
}

export interface Bank {
  small: Record<SoundKind, Buf[]>; big: Record<SoundKind, Buf[]>; on: Buf[]; off: Buf[]; squeal: Buf; asphalt: Buf; grass: Buf; rubble: Buf; wind: Buf; scrape: Buf; rattle: Buf; roomTone: Buf;
  collapse: Buf[]; creak: Buf[]; boom: Buf; thud: Buf[]; crash: Buf[]; voice: Record<VoiceKind, Buf[]>; mando: Map<number, Buf>; bass: Map<number, Buf>; reed: Map<number, Buf>; brush: Buf; tap: Buf; tamb: Buf; twang: Map<number, Buf>; static: Buf; irOut: Buf; irRoom: Buf; ui: Record<string, Buf>; ms: number;
}
export const midi = (m: number) => 440 * 2 ** ((m - 69) / 12);
let cache: Bank | null = null;
export function bank(): Bank {
  if (cache) return cache; const t0 = performance.now(), r = new Rng(455);
  const kinds = (big: boolean, n: number) => Object.fromEntries(KINDS.map(k => [k, Array.from({ length: n }, () => normalise(fade(drive(normalise(HIT[k](r, big), 1), big ? 1.7 : 1.3)), 0.85))])) as Record<SoundKind, Buf[]>;
  const small = kinds(false, 3), big = kinds(true, 2);
  const on = RPMS.map(x => engineLoop(x, true, r)), off = RPMS.map(x => engineLoop(x, false, r));
  // tyres
  const squeal = loopNoise(1.7, r, b => { const ph = [0, 0, 0, 0], f = [742, 1068, 1491, 2230], a = [0.7, 1, 0.55, 0.2]; let w = 0, w2 = 0; for (let i = 0; i < b.length; i++) { w += (r.range(-1, 1) - w) * 0.004; w2 += (r.range(-1, 1) - w2) * 0.02; let v = 0; for (let k = 0; k < 4; k++) { ph[k] += f[k] * (1 + w * 0.9 + w2 * 0.12) / SR; v += Math.sin(TAU * ph[k] + 0.9 * Math.sin(TAU * ph[k])) * a[k]; } b[i] = v * (0.7 + w2 * 1.6) + (r.next() * 2 - 1) * 0.5; } biquad(b, 'bp', 1150, 0.5); drive(b, 0.9); }, 0.7);
  const asphalt = loopNoise(1.3, r, b => { noise(b, r); biquad(b, 'bp', 520, 0.5); }, 0.8), wind = loopNoise(2.1, r, b => { noise(b, r); biquad(b, 'lp', 780); biquad(b, 'hp', 90); let g = 0; for (let i = 0; i < b.length; i++) { g += (r.range(-1, 1) - g) * 0.0006; b[i] *= 0.75 + g * 9; } }, 0.8);
  const grass = loopNoise(1.5, r, b => { for (let i = 0; i < 420; i++) burst(b, r, r.next() * b.length / SR, r.range(0.001, 0.007), r.range(1500, 6500), 0.8, r.range(0.05, 0.4)); const l = noise(new Float32Array(b.length), r, 1); biquad(l, 'lp', 130); for (let i = 0; i < b.length; i++) b[i] += l[i] * 1.3; });
  const rubble = loopNoise(1.7, r, b => { for (let i = 0; i < 230; i++) { const t = r.next() * b.length / SR, a = r.next() ** 2; burst(b, r, t, r.range(0.0015, 0.005), r.range(600, 3800), 1.2, 0.1 + a * 0.9); if (i % 4 === 0) ring(b, t, r.range(500, 1700), 0.01, a * 0.5); } });
  const scrape = loopNoise(1.3, r, b => { noise(b, r, 0.8); const c = b.slice(); biquad(b, 'bp', 1750, 4); biquad(c, 'bp', 2900, 7); let g = 0; for (let i = 0; i < b.length; i++) { g += (r.range(-1, 1) - g) * 0.01; b[i] = (b[i] * 1.6 + c[i] * 1.6) * (0.5 + Math.abs(g) * 7); } biquad(b, 'pk', 410, 2, 6); drive(b, 1.5); });
  const rattle = loopNoise(1.1, r, b => { for (let i = 0; i < 34; i++) { const t = (i + r.range(-0.3, 0.3)) / 34 * b.length / SR; modes(b, r, Math.max(0, t), r.range(900, 1900), PLATE.slice(0, 4), 0.012, r.range(0.2, 0.9)); } });
  const roomTone = loopNoise(1.9, r, b => { noise(b, r); biquad(b, 'bp', 165, 0.9); });
  // long tumbles are grown from the short sounds
  const tumble = (sec: number, n: number, heavy: number) => { const b = make(sec); const lo = noise(new Float32Array(b.length), r, 1); biquad(lo, 'lp', 95); biquad(lo, 'lp', 140); let pk = 0; for (const v of lo) pk = Math.max(pk, Math.abs(v)); const env = (t: number) => Math.min(1, t / 0.22) * Math.exp(-Math.max(0, t - 0.35) * 3.1 / sec); let g = 0; for (let i = 0; i < b.length; i++) { g += (r.range(-1, 1) - g) * 0.001; b[i] = lo[i] / pk * env(i / SR) * (0.8 + g * 6) * heavy; } const set: [SoundKind, number][] = [['timber', 3], ['plaster', 4], ['brick', 4], ['wood', 3], ['glass', 1], ['ceramic', 1]]; const bag = set.flatMap(([k, w]) => Array<SoundKind>(w).fill(k)); for (let i = 0; i < n; i++) { const t = r.next() ** 1.5 * (sec - 0.5), k = r.pick(bag), L = r.chance(0.28); mixIn(b, r.pick(L ? big[k] : small[k]), t, env(t) * r.range(0.12, 0.5) * (L ? 0.8 : 0.7), r.range(0.5, 1.05)); } for (let i = 0; i < 4; i++) { const t = r.range(0.05, sec * 0.4); ring(b, t, r.range(34, 52), 0.16, 0.8 * env(t) * heavy); burst(b, r, t, 0.05, 110, 0.7, 0.9 * env(t), 'lp'); } drive(b, 1.15); return normalise(fade(b, 0.4), 0.9); };
  const collapse = [tumble(2.6, 60, 0.7), tumble(4.4, 130, 1.1)];
  const creak = [0, 1, 2].map(k => { const b = make(0.9 + k * 0.25); let t = 0.02; const L = b.length / SR; const f = [310, 230, 410][k]; while (t < L - 0.12) { const u = t / L, a = Math.sin(Math.PI * u) ** 0.7; ring(b, t, f * (1 + 0.16 * u), 0.011, a, 0.4); ring(b, t, f * 2.37, 0.006, a * 0.7); ring(b, t, f * 4.1, 0.003, a * 0.45); t += (0.0075 + 0.014 * (0.5 + 0.5 * Math.sin(u * (7 + k * 3)))) * r.range(0.9, 1.12); } return normalise(fade(b), 0.8); });
  const boom = (() => { const b = make(3.4); let ph = 0; for (let i = 0; i < b.length; i++) { const t = i / SR; ph += (29 + 85 * Math.exp(-t * 9)) / SR; b[i] = Math.sin(TAU * ph) * Math.exp(-t * 2.6) * 1.25; } const n1 = noise(new Float32Array(b.length), r); let y = 0; for (let i = 0; i < n1.length; i++) { const t = i / SR, k = 0.02 + 0.5 * Math.exp(-t * 7); y += (n1[i] - y) * k; b[i] += y * (1.7 * Math.exp(-t * 4) + 0.55 * Math.exp(-t * 1.25)) * Math.min(1, t * 900); } burst(b, r, 0, 0.004, 2200, 0.5, 1.6); drive(b, 1.6); for (let i = 0; i < 50; i++) mixIn(b, r.pick(small[r.pick(['metal', 'brick', 'glass', 'wood'] as SoundKind[])]), 0.35 + r.next() ** 1.3 * 2.3, r.range(0.02, 0.13), r.range(0.6, 1.2)); return normalise(fade(b, 0.5), 0.95); })();
  const thud = [0, 1, 2].map(k => { const b = make(0.42), f = [92, 70, 54][k]; ring(b, 0, f, 0.05 + k * 0.016, 1, 0.3); ring(b, 0, f * 1.9, 0.025, 0.4); burst(b, r, 0, 0.012, 330, 0.7, 0.9, 'lp'); return normalise(fade(b), 0.9); });
  const crash = [0, 1].map(k => { const b = make(k ? 1.9 : 0.8); mixIn(b, thud[k + 1], 0, 0.95); mixIn(b, big.metal[k], 0, 0.55, 0.72); for (let i = 0; i < 26 + k * 40; i++) { const t = r.next() ** 1.8 * (0.16 + k * 0.32); burst(b, r, t, r.range(0.002, 0.012), r.range(260, 2400), 1.4, r.range(0.15, 0.7)); } for (let i = 0; i < 3 + k * 5; i++) mixIn(b, r.pick(small[r.pick(['metal', 'plastic', 'metal'] as SoundKind[])]), r.range(0.02, 0.3 + k * 0.6), r.range(0.15, 0.45), r.range(0.55, 1.1)); if (k) mixIn(b, big.glass[0], 0.04, 0.4); drive(b, 1.5); return normalise(fade(b, 0.1), 0.92); });
  const voice = Object.fromEntries((Object.keys(VOICES) as VoiceKind[]).map(k => [k, VOICES[k].map(v => speak(v, r, k === 'scream' ? 0.035 : 0.015, k === 'angry' ? 0.05 : 0.02))])) as Record<VoiceKind, Buf[]>;
  // band: one sample every three semitones
  const mando = new Map<number, Buf>(), bass = new Map<number, Buf>(), rd = new Map<number, Buf>(), twang = new Map<number, Buf>();
  for (let m = 57; m <= 90; m += 3) mando.set(m, pluck(midi(m), 0.62, 0.75, r)); for (let m = 33; m <= 57; m += 4) bass.set(m, (() => { const b = pluck(midi(m), 0.6, 0.18, r, false); for (let i = 0; i < b.length; i++) b[i] += Math.sin(TAU * midi(m) * i / SR) * Math.exp(-i / SR * 6) * 0.8; return normalise(fade(b, 0.05), 0.85); })()); for (let m = 52; m <= 76; m += 4) rd.set(m, reed(midi(m), 0.95)); for (let m = 48; m <= 78; m += 4) twang.set(m, (() => { const b = pluck(midi(m), 0.95, 0.5, r, false), n = b.length; for (let i = 0; i < n; i++) b[i] *= 0.72 + 0.28 * Math.sin(TAU * 7.5 * i / SR); const d = Math.floor(0.09 * SR); for (let i = n - 1; i >= d; i--) b[i] += b[i - d] * 0.3; return normalise(fade(b, 0.08), 0.8); })());
  const mk = (sec: number, fn: (b: Buf) => void, p = 0.8) => { const b = make(sec); fn(b); return normalise(fade(b, 0.012), p); };
  const brush = mk(0.2, b => burst(b, r, 0, 0.035, 5200, 0.5, 1, 'bp', 0.012)), tap = mk(0.14, b => { burst(b, r, 0, 0.014, 1700, 0.6, 0.8); ring(b, 0, 210, 0.03, 0.7); }), tamb = mk(0.2, b => { for (let i = 0; i < 7; i++) modes(b, r, r.range(0, 0.02), r.range(4200, 7600), [1, 1.4, 1.8], 0.028, 0.4); burst(b, r, 0, 0.012, 7000, 0.8, 0.5); });
  const stat = mk(0.75, b => { noise(b, r, 0.5); biquad(b, 'bp', 1900, 0.7); for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] = b[i] * Math.exp(-t * 3) + Math.sin(TAU * (900 * t + 260 * Math.sin(t * 13))) * 0.12 * Math.exp(-t * 6); } });
  const ir = (sec: number, dens: number, lp: number, early: number[]) => { const b = make(sec); for (const e of early) { const i = Math.floor(e * SR); if (i < b.length) b[i] += (r.chance(0.5) ? 1 : -1) * 0.8 * Math.exp(-e * 4 / sec); } for (let i = Math.floor(0.004 * SR); i < b.length; i++) if (r.next() < dens) b[i] += (r.next() * 2 - 1) * Math.exp(-i / SR * 6.5 / sec) * 0.5; biquad(b, 'lp', lp); let e = 0; for (const v of b) e += v * v; const k = 1 / Math.sqrt(e); for (let i = 0; i < b.length; i++) b[i] *= k; return b; };
  const irRoom = ir(0.42, 0.6, 4200, [0.004, 0.007, 0.011, 0.013, 0.019, 0.026]), irOut = ir(1.25, 0.12, 2300, [0.031, 0.058, 0.09, 0.13]); // street: facades across the road
  // paper, stamps and the till
  const ui: Record<string, Buf> = {
    tick: mk(0.05, b => { burst(b, r, 0, 0.0018, 2500, 1.5, 1); ring(b, 0, 1150, 0.004, 0.5); }), select: mk(0.16, b => { burst(b, r, 0, 0.003, 1500, 1, 0.8); ring(b, 0, 320, 0.018, 0.9); burst(b, r, 0.05, 0.003, 2600, 1, 0.5); }), // pen tick on cardboard
    ticket: mk(0.09, b => { for (let i = 0; i < 6; i++) { burst(b, r, i * 0.011, 0.0022, 3300, 2.4, 0.8); ring(b, i * 0.011, 870, 0.003, 0.35); } }, 0.6), cash: mk(1.2, b => { burst(b, r, 0, 0.008, 1100, 0.8, 0.9); modes(b, r, 0.07, 2093, [1, 2.76, 5.4], 0.24, 0.8); modes(b, r, 0.07, 2637, [1, 2.76], 0.2, 0.45); for (let i = 0; i < 5; i++) ring(b, 0.12 + i * 0.03, r.range(3500, 6500), 0.02, 0.18); burst(b, r, 0.2, 0.05, 420, 0.8, 0.4); }),
    stamp: mk(0.4, b => { ring(b, 0, 88, 0.045, 1, 0.3); burst(b, r, 0, 0.01, 700, 0.7, 0.9); burst(b, r, 0.12, 0.012, 1900, 0.8, 0.18, 'bp', 0.01); }, 0.9), fail: mk(0.85, b => { [[0, 233], [0.17, 220], [0.34, 174.6]].forEach(([t, f], j) => { const s = Math.floor(t * SR), L = Math.floor((j === 2 ? 0.45 : 0.15) * SR); for (let i = 0; i < L; i++) { const u = i / SR; let v = 0; for (let h = 1; h < 9; h++) v += Math.sin(TAU * f * h * (u + (j === 2 ? 0.0009 * Math.sin(u * 34) : 0))) / h ** 0.8; b[s + i] += v * Math.min(1, u * 90) * Math.min(1, (L - i) / 700) * 0.4; } }); biquad(b, 'bp', 760, 0.7); drive(b, 1.4); }, 0.75), // muted trumpet
    whoosh: mk(0.42, b => { noise(b, r); let l = 0, m = 0; for (let i = 0; i < b.length; i++) { const u = i / b.length, e = Math.sin(Math.PI * u) ** 2, k = 0.05 + 0.3 * e; l += (b[i] - l) * k; m += (l - m) * k * 0.3; b[i] = (l - m) * e; } }, 0.7), countdown: mk(0.3, b => { ring(b, 0, 1568, 0.05, 0.8); ring(b, 0, 3136 * 1.01, 0.02, 0.3); burst(b, r, 0, 0.002, 3000, 1, 0.4); }),
  };
  const out: Bank = { small, big, on, off, squeal, asphalt, grass, rubble, wind, scrape, rattle, roomTone, collapse, creak, boom, thud, crash, voice, mando, bass, reed: rd, twang, brush, tap, tamb, static: stat, irOut, irRoom, ui, ms: 0 }; out.ms = performance.now() - t0; return cache = out;
}

/* ---------- the same band after a trip to the amplifier shop ---------- */
export interface Metal { chug: Map<number, Buf>[]; chord: Map<number, Buf>[]; lead: Map<number, Buf>; bass: Map<number, Buf>; kick: Buf; snare: Buf; hat: Buf; crash: Buf }
/** Valve head and a closed cabinet: tight low end in, two clipping stages, a scooped speaker out. */
const amp = (b: Buf, gain: number, scoop: number, top: number): Buf => { biquad(b, 'hp', 110, 0.7); biquad(b, 'pk', 900, 0.8, 5); biquad(b, 'lp', 4200, 0.7); normalise(b, 1); drive(b, gain); biquad(b, 'hp', 70, 0.7); drive(b, 1.8); biquad(b, 'pk', 520, 0.9, scoop); biquad(b, 'pk', 2500, 1.1, 5); biquad(b, 'pk', 115, 1, 3); biquad(b, 'lp', top, 0.8, 0, 2); return b; };
/** How far a plucked string landed from its pitch, as a playback rate that puts it right. */
const tuning = (b: Buf, f: number): number => { let best = -Infinity, at = 1; for (let k = 0.98; k < 1.02; k += 0.0005) { const l = SR / f * k * 16, n = Math.floor(l), q = l - n; let s = 0; for (let i = 2000; i < 6000; i++) s += b[i] * (b[i + n] * (1 - q) + b[i + n + 1] * q); if (s > best) { best = s; at = k; } } return at; };
let metalCache: Metal | null = null;
/** Built only when a tank is handed out. */
export function metal(): Metal {
  if (metalCache) return metalCache; const r = new Rng(666);
  const five = (m: number, sec: number, bright: number) => { const b = make(sec); [0, 7, 12].forEach((s, i) => mixIn(b, pluck(midi(m + s) * r.range(0.9985, 1.0015), sec * 1.6, bright, r, false), i * 0.0015, [1, 0.8, 0.55][i])); return b; };
  const chug = [0, 1].map(() => new Map<number, Buf>()), chord = [0, 1].map(() => new Map<number, Buf>()), lead = new Map<number, Buf>(), bass = new Map<number, Buf>();
  for (let m = 37; m <= 46; m += 3) for (const take of [0, 1]) { // two takes, one for each side
    const c = five(m, 0.3, 0.45); for (let i = 0; i < c.length; i++) c[i] *= Math.exp(-i / SR * 13); amp(c, 14, -4, 4600); for (let i = 0; i < c.length; i++) c[i] *= Math.exp(-i / SR * 7); chug[take].set(m, normalise(fade(c, 0.06), 0.85)); chord[take].set(m, normalise(fade(amp(five(m, 2, 0.6), 30, -3, 5200), 0.3), 0.8));
  }
  for (let m = 60; m <= 87; m += 3) { // singing lead: vibrato grows in once the note has settled
    const src = pluck(midi(m), 1.6, 0.6, r, false), b = make(1.25), tune = tuning(src, midi(m)); let p = 0; for (let i = 0; i < b.length; i++) { const k = p | 0, f = p - k; b[i] = (src[k] ?? 0) * (1 - f) + (src[k + 1] ?? 0) * f; const t = i / SR; p += tune + 0.009 * Math.sin(TAU * 5.8 * t) * clamp((t - 0.16) / 0.2, 0, 1); } amp(b, 38, 2, 5600); lead.set(m, normalise(fade(b, 0.2), 0.8));
  }
  for (let m = 28; m <= 40; m += 4) { const b = pluck(midi(m), 0.9, 0.5, r, false), d = b.slice(); biquad(d, 'hp', 300, 0.7); drive(d, 9); biquad(d, 'lp', 2600, 0.8); for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * 2 + Math.sin(TAU * midi(m) * i / SR) * Math.exp(-i / SR * 3)) * 0.8 + d[i] * 0.3; bass.set(m, normalise(fade(b, 0.08), 0.85)); }
  const kick = make(0.28); { let p = 0; for (let i = 0; i < kick.length; i++) { const t = i / SR; p += (52 + 150 * Math.exp(-t * 55)) / SR; kick[i] = Math.sin(TAU * p) * Math.exp(-t * 17); } burst(kick, r, 0, 0.004, 3600, 0.9, 0.9); drive(kick, 1.6); normalise(fade(kick), 0.95); }
  const snare = make(0.42); ring(snare, 0, 196, 0.06, 1); ring(snare, 0, 331, 0.04, 0.6); burst(snare, r, 0, 0.055, 2400, 0.5, 0.9); burst(snare, r, 0, 0.085, 5200, 0.7, 0.5, 'hp'); drive(snare, 1.7); normalise(fade(snare, 0.1), 0.95);
  const hat = make(0.16); burst(hat, r, 0, 0.028, 7000, 0.8, 1, 'hp'); normalise(fade(hat), 0.7);
  const crash = make(1.9); burst(crash, r, 0, 0.36, 4200, 0.6, 1, 'hp'); for (let i = 0; i < 16; i++) ring(crash, 0, r.range(2300, 9500), r.range(0.15, 0.5), 0.09, r.next()); normalise(fade(crash, 0.4), 0.8);
  return metalCache = { chug, chord, lead, bass, kick, snare, hat, crash };
}
