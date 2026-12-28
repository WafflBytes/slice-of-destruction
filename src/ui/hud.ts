import './style.css';
import { installFont } from './woodtype.ts';
import { barcode, car, installTextures, logotype, pizza, tank } from './print.ts';
import { Minimap, streetAt } from './minimap.ts';

export type Mode = 'shift' | 'free' | 'rampage';
export interface HudOrder { id: number; customer: string; address: string; room: string; pizza: string; temp: number /*0..1*/; payout: number; distance: number; note: string }
export interface HudState { mode: Mode; speedKmh: number; gear: string; rpm: number /*0..1*/; damage: number /*0..1*/; cash: number; timeLeft: number; orders: HudOrder[]; active: number /*id or -1*/; propertyDamage: number; combo: number; comboLeft: number /*0..1*/; x: number; z: number; yaw: number; target: { x: number; z: number } | null; targetScreen: { x: number; y: number; behind: boolean; dist: number } | null /* px */; homes: number /* houses driven through this shift, or levelled */; gun: { /** where it points, px */ x: number; y: number; behind: boolean; load: number /*0..1*/; zoom: boolean } | null; people: { x: number; z: number }[]; destroyed: { x: number; z: number; d: number /*0..1*/ }[]; prompt: string; boost: number /*0..1 fuel*/; boosting: boolean; aimLabel: string /* label on the pin and arrow; '' = the order's room */; lost: { x: number; z: number }[] /* dropped pizzas */ }
export interface Summary { mode: Mode; deliveries: { customer: string; address: string; pizza: string; base: number; tip: number; note: string }[]; cash: number; propertyDamage: number; homes: number; bestCombo: number; topSpeed: number; airTime: number; thrown: number; rank: string; breakdown: [string, number][] /* e.g. 'Load-bearing walls' x 41 */ }
export interface Settings { quality: 0 | 1 | 2; /** chosen by hand; otherwise the game picks what suits the graphics card */ picked?: boolean; master: number; music: number; sfx: number; shake: number }
export type UiSound = 'tick' | 'select' | 'ticket' | 'cash' | 'stamp' | 'fail' | 'whoosh' | 'countdown';
type Screen = 'loading' | 'title' | 'play' | 'pause' | 'results';

const KEY = 'slice-of-destruction.settings';
const DEFAULTS: Settings = { quality: 2, master: 0.8, music: 0.5, sfx: 0.9, shake: 0.7 };
const MOTION = matchMedia('(prefers-reduced-motion: reduce)'), reduced = () => MOTION.matches;
const num = (v: unknown, d: number) => typeof v === 'number' && isFinite(v) ? Math.min(1, Math.max(0, v)) : d;
function loadSettings(): Settings {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? '{}'); const picked = j.picked === true && [0, 1, 2].includes(j.quality); return { picked, quality: picked ? j.quality : DEFAULTS.quality, master: num(j.master, DEFAULTS.master), music: num(j.music, DEFAULTS.music), sfx: num(j.sfx, DEFAULTS.sfx), shake: num(j.shake, reduced() ? 0 : DEFAULTS.shake) }; } catch { return { ...DEFAULTS, shake: reduced() ? 0 : DEFAULTS.shake }; }
}

/* ---------- tiny DOM helpers: nothing is written unless it changed ---------- */
type El = HTMLElement & { _t?: string; _s?: Record<string, string> };
const h = (tag: string, cls = '', parent?: Element | null, text?: string): El => { const e = document.createElement(tag) as El; if (cls) e.className = cls; if (text !== undefined) { e.textContent = text; e._t = text; } parent?.appendChild(e); return e; };
const txt = (e: El, s: string) => { if (e._t !== s) { e._t = s; e.textContent = s; } };
const sty = (e: El, k: string, v: string) => { const c = e._s ??= {}; if (c[k] !== v) { c[k] = v; e.style.setProperty(k, v); } };
const cls = (e: El, k: string, on: boolean) => { const c = e._s ??= {}, v = on ? '1' : ''; if ((c['.' + k] ?? '') !== v) { c['.' + k] = v; e.classList.toggle(k, on); } };
const html = (tag: string, c: string, parent: Element | null, inner: string): El => { const e = h(tag, c, parent); e.innerHTML = inner; return e; };
const fin = (v: number, d = 0) => Number.isFinite(v) ? v : d;
const int = (n: number) => Math.round(fin(n)).toLocaleString('en-US');
const money = (n: number) => '$' + fin(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const metres = (d: number) => { d = Math.max(0, fin(d)); return d > 950 ? `${(d / 1000).toFixed(1)} km` : `${d > 60 ? Math.round(d / 5) * 5 : Math.round(d)} m`; };
const TEMPS: [number, string][] = [[0.8, 'Piping hot'], [0.6, 'Hot'], [0.4, 'Warm'], [0.2, 'Tepid'], [-1, 'Stone cold']];
const CONDITION: [number, string][] = [[0.02, 'Showroom'], [0.08, 'Scuffed'], [0.18, 'Dented'], [0.35, 'Battered'], [0.65, 'Hanging on'], [9, 'Mostly tape']];
const COMBOS: [number, string][] = [[3, 'House call'], [6, 'Open plan'], [10, 'Knock-through'], [16, 'Full renovation'], [28, 'Demolition permit'], [1e9, 'Act of pizza']];

/** Till reels: each digit is a little drum that turns to its number. */
class Reels {
  private s = ''; private cells: El[] = [];
  constructor(private el: El) { }
  set(s: string) {
    if (s === this.s) return;
    if (s.length !== this.s.length || [...s].some((c, i) => /\d/.test(c) !== /\d/.test(this.s[i]))) {
      this.el.textContent = ''; this.cells = [...s].map(c => { const e = h('i', /\d/.test(c) ? 'd' : c === '$' ? 'p cur' : 'p', this.el); if (/\d/.test(c)) { const w = h('b', '', e); w.textContent = '0123456789'; sty(w, 'transform', `translateY(-${+c * 10}%)`); return w; } e.textContent = c; return e; });
    } else for (let i = 0; i < s.length; i++) if (s[i] !== this.s[i]) { if (/\d/.test(s[i])) sty(this.cells[i], 'transform', `translateY(-${+s[i] * 10}%)`); else this.cells[i].textContent = s[i]; }
    this.s = s;
  }
}

class Ticket {
  readonly el: El; private n: El; private who: El; private dist: El; private room: El; private addr: El; private pie: El; private pay: El; private note: El; private word: El; private bar: El;
  constructor(o: HudOrder) {
    const e = this.el = h('article', 'ticket'); sty(e, '--tilt', `${((o.id * 37) % 17 - 8) / 11}deg`);
    const top = h('div', 't-top', e); this.n = h('b', 't-n', top); this.who = h('span', 't-who', top); this.dist = h('span', 't-dist', top);
    this.room = h('div', 't-room wood', e); this.addr = h('div', 't-addr', e);
    const body = h('div', 't-body', e), row = h('div', 't-row', body); this.pie = h('span', 't-pie', row); this.pay = h('span', 't-pay', row); this.note = h('div', 't-note', body);
    const t = h('div', 't-temp', e); this.word = h('span', 't-word', t); const g = h('span', 't-bar', t); this.bar = h('i', '', g);
  }
  update(o: HudOrder, i: number, active: boolean) {
    cls(this.el, 'on', active); txt(this.n, String(i + 1)); txt(this.who, o.customer); txt(this.dist, metres(o.distance)); txt(this.room, o.room); txt(this.addr, o.address); txt(this.pie, '1 × ' + o.pizza); txt(this.pay, '$' + fin(o.payout).toFixed(2)); txt(this.note, o.note);
    const t = Math.min(1, Math.max(0, fin(o.temp))); txt(this.word, TEMPS.find(k => t > k[0] || k[0] < 0)![1]); sty(this.bar, 'transform', `scaleX(${(Math.round(t * 200) / 200).toFixed(3)})`);
    sty(this.el, '--heat', t > 0.6 ? 'var(--tomato)' : t > 0.4 ? '#c97a16' : t > 0.2 ? '#7d7a62' : '#46617a'); sty(this.el, '--heat-ink', t > 0.6 ? 'var(--tomato)' : t > 0.4 ? '#8f5200' : t > 0.2 ? '#5f5c48' : '#46617a'); cls(this.el, 'cold', t <= 0.2);
  }
}

interface Choice { label: string; sub: string; run: () => void }

export class Hud {
  onStart: (mode: Mode) => void = () => { };
  onResume: () => void = () => { };
  onRestart: () => void = () => { };
  onQuit: () => void = () => { };
  /** Pause menu: end the session now and print the receipt. */
  onClockOut: () => void = () => { };
  onSettings: (s: Settings) => void = () => { };
  /** Menu noises and receipt printing. Wire to GameAudio.ui. The last-seconds countdown belongs to the game. */
  onUi: (kind: UiSound) => void = () => { };
  settings: Settings = loadSettings();
  private scr: Screen = 'loading'; private root: El; private pages: Record<Screen, El>;
  private leaf: El; private leafKind: '' | 'settings' | 'controls' = ''; private leafFrom: HTMLElement | null = null;
  private loadPie: El[] = []; private loadLabel: El; private loadPct: El;
  private tickets = new Map<number, Ticket>(); private railEl: El; private order = '';
  private rCash: Reels; private rTime: Reels; private rDmg: Reels; private lblTime: El; private lblDmg: El; private timeBox: El; private shownCash = 0; private shownDmg = 0;
  private map = new Minimap(); private plate: El;
  private needle: El; private speed: El; private gear: El; private rpmArc: El; private boostArc: El; private boostTag: El; private shift = false; private dry = 0; private dial: El; private carBox: El; private carPic: El; private kit = ''; private sight: El; private gunEl: El; private loadArc: El; private lblCash: El; private carLvl: El; private carWord: El;
  private comboBox: El; private comboN: El; private comboWord: El; private comboSl: El[]; private comboOut: El; private lastCombo = 0;
  private promptEl: El; private promptS = ''; private pin: El; private pinRoom: El; private pinDist: El; private arrow: El; private arrowHead: El; private arrowDist: El; private arrowRoom: El;
  private toasts: El; private popLayer: El; private pops: El[] = []; private popI = 0; private lastPop = 0;
  private paper: El; private scroll: El; private choices: El; private next: El; private lines: { el: El; s?: UiSound; wait?: number }[] = []; private printT = 0; private printing = 0; private after: El;
  private w = innerWidth; private h = innerHeight; private rem = 16; private padPrev = 0;

  constructor(root: HTMLElement) {
    installFont(); installTextures();
    const R = this.root = h('div', 'sod', root); R.dataset.screen = 'loading';
    const page = (n: Screen) => { const e = h('section', `page ${n}`, R); return e; };
    this.pages = { play: page('play'), loading: page('loading'), title: page('title'), pause: page('pause'), results: page('results') };

    // ---------------- loading ----------------
    {
      const L = h('div', 'load-lid', this.pages.loading); html('div', 'load-logo print', L, logotype());
      const row = h('div', 'load-row', L), pie = html('div', 'load-pie', row, pizza()); this.loadPie = [...pie.querySelectorAll<HTMLElement>('.sl')] as El[];
      const t = h('div', 'load-text', row); this.loadPct = h('div', 'wood load-pct', t, '0%'); this.loadLabel = h('div', 'mono', t, 'Lighting the oven'); L.setAttribute('role', 'status');
    }
    // ---------------- play ----------------
    const P = this.pages.play;
    this.pin = h('div', 'pin', P); { const f = h('div', 'flag', this.pin); this.pinRoom = h('span', 'wood', f); this.pinDist = h('span', 'mono', f); h('i', 'stick', this.pin); }
    this.arrow = h('div', 'arrow', P); { this.arrowHead = html('div', 'head', this.arrow, '<svg viewBox="-40 -40 80 80"><path d="M38 0L14 -20L14 20Z" fill="#221a15"/><path d="M34 0L13 -16L13 16Z" fill="#a92617"/></svg>'); const c = h('div', 'disc', this.arrow); this.arrowDist = h('b', 'wood', c); this.arrowRoom = h('span', 'mono', this.arrow); }
    this.sight = html('div', 'sight', P, '<svg viewBox="-50 -50 100 100"><circle r="2.6" class="dot"/><path d="M-34 0H-16M16 0H34M0 16V34M0 -34V-16"/><circle r="42" class="lt"/><circle r="42" class="lp" pathLength="100" transform="rotate(-90)"/></svg>'); this.loadArc = this.sight.querySelector('.lp') as unknown as El; this.gunEl = html('div', 'gunmark', P, '<svg viewBox="-20 -20 40 40"><circle r="11"/></svg>');
    this.popLayer = h('div', 'pops', P); for (let i = 0; i < 14; i++) this.pops.push(h('div', 'pop wood', this.popLayer));
    this.railEl = h('div', 'rail', P);
    const right = h('div', 'right', P), till = h('div', 'till', right);
    const cell = (c: string, label: string) => { const e = h('div', 'cell ' + c, till), l = h('span', 'lbl', e, label), w = h('div', 'win wood', e); return { e, l, r: new Reels(w) }; };
    const a = cell('time', 'Shift ends'), b = cell('cash', 'Till'), c = cell('dmg', 'Property damage'); this.timeBox = a.e; this.lblTime = a.l; this.rTime = a.r; this.rCash = b.r; this.lblCash = b.l; this.rDmg = c.r; this.lblDmg = c.l;
    this.toasts = h('div', 'toasts', right); this.toasts.setAttribute('aria-live', 'polite');
    { const m = h('div', 'mapbox', P), pan = h('div', 'pan', m); pan.appendChild(this.map.canvas); this.plate = h('div', 'plate wood', m); }
    {
      const d = h('div', 'dash', P); const cb = this.carBox = h('div', 'cartag', d); this.carPic = html('div', 'carpic', cb, car()); this.carLvl = cb.querySelector('.lvl') as unknown as El; this.carWord = h('span', 'mono', cb);
      let s = '<circle r="100" class="rim"/><circle r="91" class="face"/>'; const A = (v: number) => (-225 + v * 270) * Math.PI / 180, pt = (r: number, t: number) => `${(Math.cos(t) * r).toFixed(1)} ${(Math.sin(t) * r).toFixed(1)}`;
      for (let i = 0; i <= 36; i++) { const t = A(i / 36), M = i % 4 === 0; s += `<path d="M${pt(74, t)}L${pt(M ? 63 : 68, t)}" class="${i >= 28 ? 'tk hot' : 'tk'}" stroke-width="${M ? 3.4 : 1.6}"/>`; if (M && i % 8 === 0) { const q = pt(51, t).split(' '); s += `<text x="${q[0]}" y="${+q[1] + 5}" class="tn">${i * 5}</text>`; } }
      const arc = `M${pt(83, A(0))}A83 83 0 1 1 ${pt(83, A(1))}`; const hot = `M${pt(95.3, A(0))}A95.3 95.3 0 1 1 ${pt(95.3, A(1))}`; s += `<path d="${hot}" class="bt"/><path d="${hot}" class="bp" pathLength="100"/>`; s += `<path d="${arc}" class="rt"/><path d="${arc}" class="rp" pathLength="100"/><g class="needle"><path d="M-14 -4L70 -1.2L70 1.2L-14 4Z"/><circle r="9"/><circle r="3.4" class="hub"/></g>`;
      this.dial = html('div', 'dial', d, `<svg viewBox="-100 -100 200 200" aria-hidden="true">${s}</svg>`); this.needle = this.dial.querySelector('.needle') as unknown as El; this.rpmArc = this.dial.querySelector('.rp') as unknown as El; this.boostArc = this.dial.querySelector('.bp') as unknown as El;
      const r = h('div', 'read', this.dial); this.speed = h('b', 'wood', r, '0'); h('span', 'kmh', r, 'km/h'); this.gear = h('i', 'gear wood', this.dial, 'N'); this.boostTag = h('span', 'fuel wood', this.dial, 'Boost');
    }
    { const e = this.comboBox = h('div', 'combo', P); const p = html('div', 'c-pie', e, pizza()); this.comboSl = [...p.querySelectorAll<HTMLElement>('.sl')] as El[]; const t = h('div', 'c-txt', e); this.comboN = h('b', 'wood', t); this.comboWord = h('span', 'wood', t); this.comboOut = e; }
    this.promptEl = h('div', 'prompt', P);

    // ---------------- menus ----------------
    this.leaf = h('div', 'leaf');
    {
      const D = h('div', 'desk', this.pages.title), B = h('div', 'lid', D); h('div', 'frame', B); html('div', 'lid-top mono', B, '<span>Hot</span><span>Fresh</span><span>Straight through the wall</span>'); html('h1', 'print', B, logotype()).setAttribute('aria-label', 'Slice of Destruction');
      this.menu(B, [{ label: 'Start shift', sub: 'Beat the clock', run: () => this.onStart('shift') }, { label: 'Free roam', sub: 'No clock, no boss', run: () => this.onStart('free') }, { label: 'Rampage', sub: 'Pizza by tank', run: () => this.onStart('rampage') }, { label: 'Settings', sub: 'Picture & sound', run: () => this.openLeaf('settings') }, { label: 'Controls', sub: 'How to drive', run: () => this.openLeaf('controls') }]);
      h('div', 'lid-foot mono', B, 'Tick one box. Property damage is covered by Acts-of-Pizza insurance.');
    }
    {
      const D = h('div', 'desk', this.pages.pause), B = h('div', 'check', D); html('div', 'check-top', B, '<span class="mono">Table 1</span><b class="wood">Guest check</b><span class="mono">No. 0455</span>'); h('div', 'wood check-title', B, 'On a break');
      this.menu(B, [{ label: 'Resume', sub: 'Esc or P', run: () => this.onResume() }, { label: 'Restart', sub: 'From the pizzeria', run: () => { this.stale = true; this.onRestart(); } }, { label: 'Settings', sub: 'Picture & sound', run: () => this.openLeaf('settings') }, { label: 'Controls', sub: 'How to drive', run: () => this.openLeaf('controls') }, { label: 'Clock out', sub: 'Take the receipt', run: () => this.onClockOut() }, { label: 'Quit', sub: 'To the title', run: () => { this.stale = true; this.onQuit(); } }]);
      h('div', 'check-foot mono', B, 'Pizza cools while you read this. Only joking.');
    }
    // ---------------- results ----------------
    {
      const e = this.pages.results, col = h('div', 'printer', e); this.scroll = h('div', 'scroll', col); this.paper = h('div', 'receipt', h('div', 'feed', this.scroll)); html('div', 'machine', col, '<i class="slot"></i><span class="wood">Forno 80</span><i class="led"></i>'); this.scroll.tabIndex = -1;
      this.after = h('div', 'after', e); this.choices = h('div', 'lid small', this.after); h('div', 'frame', this.choices);
      this.next = h('div', '', this.choices); h('div', 'lid-foot mono', this.choices, 'Page up / down or the wheel to read the receipt.'); this.scroll.addEventListener('click', () => this.finishPrint());
    }
    addEventListener('keydown', this.key, true); const sh = (e: KeyboardEvent) => { if (e.key === 'Shift') this.shift = e.type === 'keydown'; }; addEventListener('keydown', sh, true); addEventListener('keyup', sh, true); addEventListener('blur', () => { this.shift = false; }); addEventListener('resize', this.measure); this.measure();
    const pad = () => { requestAnimationFrame(pad); if (this.scr !== 'play' && this.scr !== 'loading') this.pad(); }; pad();
  }
  get current(): string { return this.scr; }
  /** The player asked the system for less motion. */
  get reducedMotion(): boolean { return reduced(); }

  private measure = () => { this.w = innerWidth; this.h = innerHeight; this.rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16; if (this.scr === 'play') this.map.resize(this.map.canvas.clientWidth || this.rem * 12.4); };

  /* ---------- menus ---------- */
  private menu(parent: Element, cs: Choice[]) {
    const n = h('nav', 'menu', parent);
    for (const c of cs) {
      const b = html('button', 'opt', n, `<i class="box"><svg viewBox="0 0 40 40"><path d="M7 21C11 25 14 30 17 35C22 21 29 11 39 3"/></svg></i>`) as unknown as HTMLButtonElement; b.type = 'button'; h('span', 'wood o-l', b, c.label); h('i', 'dots', b); h('span', 'mono o-s', b, c.sub);
      b.onclick = () => { this.onUi('select'); c.run(); }; b.onpointermove = () => { if (document.activeElement !== b) b.focus({ preventScroll: true }); }; b.onfocus = () => { if (this.quiet) this.quiet = false; else this.onUi('tick'); };
    }
  }
  private quiet = false; private stale = false;
  private focus(e: HTMLElement | null | undefined) { if (!e) return; this.quiet = e.classList.contains('opt'); e.focus({ preventScroll: true }); this.quiet = false; }

  private openLeaf(kind: 'settings' | 'controls') {
    const desk = this.pages[this.scr].querySelector('.desk'); if (!desk) return; if (this.leafKind === kind && this.leaf.parentElement === desk) { this.closeLeaf(); return; }
    this.leafKind = kind; this.leafFrom = document.activeElement as HTMLElement; const L = this.leaf; L.textContent = ''; L.className = 'leaf ' + kind; desk.appendChild(L); if (!reduced()) L.animate([{ transform: 'translateX(-4rem) rotate(-1.5deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: 'cubic-bezier(.2,.8,.3,1)' });
    if (kind === 'controls') {
      h('h2', 'wood', L, 'How to drive'); const T = h('div', 'keys', L);
      const rows: [string[], string, string][] = [[['W', 'S'], 'Drive, or arrows', 'RT/LT'], [['A', 'D'], 'Steer, or arrows', 'Left stick'], [['Space'], 'Handbrake', 'A'], [['Shift'], 'Boost', 'X'], [['F', 'Click'], 'Throw a pizza', 'RB'], [['Tab', '1-4'], 'Choose order', 'D-pad'], [['C'], 'Camera', 'Y'], [['Q'], 'Slow motion', 'LB'], [['R'], 'Reset the car', 'Back'], [['H'], 'Horn', 'L3'], [['M'], 'Radio', 'R3'], [['Esc', 'P'], 'Pause', 'Start']];
      html('div', 'k head mono', T, '<span>Keyboard</span><i></i><span>Gamepad</span>');
      for (const [k, d, g] of rows) { const r = h('div', 'k', T), c = h('span', 'caps', r); for (const x of k) h('kbd', '', c, x); h('span', 'what', r, d); h('i', 'dots', r); h('span', 'mono pad', r, g); }
      h('p', 'mono small', L, 'Rampage: W A S D drives the tank, the mouse, arrow keys or right stick aim the gun, F, click or RB fires, C looks through the gun sight. Esc frees the mouse.');
      h('p', 'mono small', L, 'Stop beside a customer to hand over, or throw the box at them. Any wall can be a door.');
    } else {
      h('h2', 'wood', L, 'House settings'); const s = this.settings, F = h('div', 'form', L); const save = () => { try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* private mode: keep for this session */ } this.onSettings({ ...this.settings }); };
      const q = h('div', 'f', F); h('span', 'fl', q, 'Picture'); const g = h('div', 'radios', q); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', 'Picture quality');
      ['Light', 'Good', 'The works'].forEach((n, i) => { const l = h('label', '', g), r = h('input', '', l) as unknown as HTMLInputElement; r.type = 'radio'; r.name = 'sod-q'; r.checked = s.quality === i; h('span', '', l, n); r.onchange = () => { s.quality = i as 0 | 1 | 2; s.picked = true; this.onUi('tick'); save(); }; });
      const slide = (label: string, k: 'master' | 'music' | 'sfx' | 'shake') => { const f = h('label', 'f', F); h('span', 'fl', f, label); const r = h('input', '', f) as unknown as HTMLInputElement, v = h('span', 'fv mono', f); r.type = 'range'; r.min = '0'; r.max = '1'; r.step = '0.05'; r.value = String(s[k]); const show = () => { txt(v, `${Math.round(s[k] * 100)}`); r.style.setProperty('--v', String(s[k])); }; show(); r.oninput = () => { s[k] = +r.value; show(); save(); }; r.onchange = () => this.onUi('tick'); };
      slide('Volume', 'master'); slide('Radio', 'music'); slide('Crashes', 'sfx'); slide('Camera shake', 'shake');
    }
    const b = h('button', 'back wood', L, 'Back') as unknown as HTMLButtonElement; b.type = 'button'; b.onclick = () => { this.onUi('select'); this.closeLeaf(); }; this.focus(this.focusables(L)[0]);
  }
  private closeLeaf() { if (!this.leafKind) return; this.leafKind = ''; this.leaf.remove(); this.focus(this.leafFrom); this.leafFrom = null; }
  private focusables(e: Element): HTMLElement[] { return [...e.querySelectorAll<HTMLElement>('button,input')].filter(x => !(x instanceof HTMLInputElement && x.type === 'radio' && !x.checked)); }
  private move(d: number) { const scope = this.leafKind ? this.leaf : this.pages[this.scr]; const f = this.focusables(scope); if (!f.length) return; const i = f.indexOf(document.activeElement as HTMLElement); const t = f[i < 0 ? 0 : (i + d + f.length) % f.length]; t.focus({ preventScroll: true }); if (!t.classList.contains('opt')) this.onUi('tick'); }
  private back() { if (this.leafKind) { this.onUi('tick'); this.closeLeaf(); } else if (this.scr === 'pause') { this.onUi('select'); this.onResume(); } else if (this.scr === 'results') this.finishPrint(); }

  /** Runs in the capture phase: keys used by an open menu never reach the game. */
  private key = (e: KeyboardEvent) => {
    if (this.scr === 'play' || this.scr === 'loading' || e.ctrlKey || e.metaKey || e.altKey) return; const a = document.activeElement, field = a instanceof HTMLInputElement; let used = true;
    if (this.scr === 'results' && this.printing && e.key !== 'Tab') { this.finishPrint(); e.preventDefault(); e.stopImmediatePropagation(); return; }
    switch (e.code) {
      case 'ArrowUp': case 'KeyW': this.move(-1); break;
      case 'ArrowDown': case 'KeyS': this.move(1); break;
      case 'Escape': if (e.repeat) break; this.back(); break;
      case 'KeyP': if (this.scr !== 'pause') used = false; else if (!e.repeat && !this.leafKind) this.back(); break;
      case 'PageUp': case 'PageDown': if (this.scr === 'results') this.scroll.scrollBy({ top: (e.code === 'PageUp' ? -0.6 : 0.6) * this.h, behavior: reduced() ? 'auto' : 'smooth' }); else used = false; break;
      case 'Enter': case 'NumpadEnter': case 'Space': if (e.repeat) break; if (field && (a.type === 'checkbox' || a.type === 'radio')) a.click(); else if (!field && a instanceof HTMLButtonElement && this.root.contains(a)) a.click(); else this.move(0); break;
      case 'ArrowLeft': case 'ArrowRight': case 'KeyA': case 'KeyD': this.nudge(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1); break;
      case 'Tab': this.move(e.shiftKey ? -1 : 1); break;
      default: used = false;
    }
    if (used) e.preventDefault(); e.stopImmediatePropagation();
  };
  private nudge(d: number) {
    const a = document.activeElement; if (!(a instanceof HTMLInputElement)) return;
    if (a.type === 'range') { if (d > 0) a.stepUp(); else a.stepDown(); a.dispatchEvent(new Event('input')); a.dispatchEvent(new Event('change')); }
    else if (a.type === 'radio') { const g = [...this.leaf.querySelectorAll<HTMLInputElement>('input[type=radio]')], t = g[g.indexOf(a) + d]; if (t) { t.checked = true; t.focus({ preventScroll: true }); t.dispatchEvent(new Event('change')); } } else a.click();
  }
  private pad() {
    let b = 0; for (const p of navigator.getGamepads?.() ?? []) { if (!p) continue; const B = (i: number) => p.buttons[i]?.pressed, y = p.axes[1] ?? 0, x = p.axes[0] ?? 0; if (B(12) || y < -0.6) b |= 1; if (B(13) || y > 0.6) b |= 2; if (B(14) || x < -0.6) b |= 4; if (B(15) || x > 0.6) b |= 8; if (B(0)) b |= 16; if (B(1)) b |= 32; if (B(9)) b |= 64; }
    const n = b & ~this.padPrev; this.padPrev = b; if (!n) return; if (this.printing) { this.finishPrint(); return; }
    if (n & 1) this.move(-1); if (n & 2) this.move(1); if (n & 4) this.nudge(-1); if (n & 8) this.nudge(1); if (n & 16) { const a = document.activeElement; if (a instanceof HTMLElement && this.root.contains(a)) a.click(); } if (n & 32 || (n & 64 && this.scr === 'pause')) this.back();
  }

  /* ---------- screens ---------- */
  setLoading(p: number, label: string): void { p = Math.min(1, Math.max(0, fin(p))); const n = Math.round(p * 8); this.loadPie.forEach((s, i) => cls(s, 'off', i >= n)); txt(this.loadPct, `${Math.round(p * 100)}%`); txt(this.loadLabel, label); }
  screen(s: Screen): void {
    if (this.leafKind) { this.leafKind = ''; this.leaf.remove(); this.leafFrom = null; }
    const was = this.scr; this.scr = s; this.root.dataset.screen = s; this.padPrev = 0xffff;
    if (s === 'play') { (document.activeElement as HTMLElement | null)?.blur?.(); this.measure(); if (was !== 'pause' || this.stale) this.fresh(); this.stale = false; } else if (s === 'title' || s === 'pause') this.focus(this.pages[s].querySelector<HTMLElement>('.opt'));
    if (s !== 'results') this.printing = 0;
  }
  private fresh() { for (const t of this.tickets.values()) t.el.remove(); this.tickets.clear(); this.order = ''; this.toasts.textContent = ''; this.shownCash = this.shownDmg = 0; this.dry = 0; this.lastCombo = 0; for (const p of this.pops) p.getAnimations().forEach(a => a.cancel()); }

  /* ---------- in play ---------- */
  update(s: HudState, dt: number): void {
    if (this.scr !== 'play') return; dt = Math.min(0.1, Math.max(0, fin(dt)));
    // tickets
    const key = s.orders.map(o => o.id).join();
    if (key !== this.order) {
      this.order = key; const live = new Set(s.orders.map(o => o.id));
      for (const [id, t] of this.tickets) if (!live.has(id)) { this.tickets.delete(id); const e = t.el; const w = e.offsetWidth; if (reduced()) e.remove(); else { e.animate([{ transform: 'none', marginRight: '0px' }, { transform: 'translateY(2.5rem) rotate(7deg)', opacity: 1, offset: 0.35, marginRight: '0px' }, { transform: 'translateY(-130%) rotate(-4deg)', opacity: 1, marginRight: `${-w}px` }], { duration: 480, easing: 'ease-in' }).onfinish = () => e.remove(); } }
      s.orders.forEach((o, i) => { let t = this.tickets.get(o.id); if (!t) { t = new Ticket(o); this.tickets.set(o.id, t); if (!reduced()) t.el.animate([{ transform: 'translateY(-110%)' }, { transform: 'translateY(.5rem) rotate(1.5deg)', offset: 0.7 }, { transform: `rotate(var(--tilt))` }], { duration: 380, delay: i * 70, fill: 'backwards', easing: 'ease-out' }); } this.railEl.appendChild(t.el); });
    }
    let act: HudOrder | undefined; s.orders.forEach((o, i) => { const on = o.id === s.active; if (on) act = o; this.tickets.get(o.id)?.update(o, i, on); }); cls(this.railEl, 'empty', !s.orders.length);
    // till
    if (this.kit !== s.mode) { const t = s.mode === 'rampage'; if (t !== (this.kit === 'rampage')) { this.carPic.innerHTML = t ? tank() : car(); this.carLvl = this.carPic.querySelector(t ? '.loadbar i' : '.lvl') as unknown as El; } this.kit = s.mode; txt(this.lblCash, t ? 'Homes left' : 'Till'); cls(this.root, 'armed', t); }
    const ease = (a: number, b: number) => Math.abs(b - a) < 0.5 ? b : a + (b - a) * Math.min(1, dt * 7);
    this.shownCash = ease(this.shownCash, fin(s.cash)); this.shownDmg = ease(this.shownDmg, fin(s.propertyDamage)); const gap = Math.abs(fin(s.propertyDamage) - this.shownDmg);
    if (s.mode === 'rampage') this.rCash.set(String(s.destroyed.length - s.homes)); else this.rCash.set('$' + Math.round(this.shownCash).toLocaleString('en-US')); this.rDmg.set('$' + (gap > 400 ? Math.round(this.shownDmg / 100) * 100 : Math.round(this.shownDmg)).toLocaleString('en-US')); txt(this.lblDmg, s.homes > 0 && s.mode !== 'rampage' ? `Property damage, ${s.homes} home${s.homes > 1 ? 's' : ''}` : 'Property damage');
    if (s.mode !== 'shift') { txt(this.lblTime, s.mode === 'free' ? 'Homes visited' : 'Levelled'); this.rTime.set(String(s.homes)); cls(this.timeBox, 'low', false); } else { txt(this.lblTime, 'Shift ends'); const t = Math.max(0, Math.ceil(fin(s.timeLeft))); this.rTime.set(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`); cls(this.timeBox, 'low', t <= 30); }
    // dashboard
    const v = Math.max(0, fin(s.speedKmh)); txt(this.speed, String(Math.round(v))); sty(this.needle, 'transform', `rotate(${(-225 + Math.min(1.03, v / 180) * 270).toFixed(1)}deg)`); txt(this.gear, s.gear); const rp = Math.min(1, Math.max(0, fin(s.rpm))); sty(this.rpmArc, 'stroke-dashoffset', (100 - Math.round(rp * 100)).toString()); cls(this.dial, 'red', rp > 0.9);
    // boost: fuel around the rim; asking for more than there is makes it blink for at least one pulse
    const fuel = Math.min(1, Math.max(0, fin(s.boost))), low = fuel < (this.dry > 0 ? 0.2 : 0.15) && !s.boosting, ask = low && (this.shift || [...navigator.getGamepads?.() ?? []].some(p => p?.buttons[2]?.pressed)); this.dry = ask ? 0.7 : low ? Math.max(0, this.dry - dt) : 0;
    sty(this.boostArc, 'stroke-dashoffset', (100 - Math.round(fuel * 100)).toString()); cls(this.dial, 'burn', s.boosting); cls(this.dial, 'dry', this.dry > 0); txt(this.boostTag, this.dry > 0 ? 'Empty' : 'Boost');
    const gun = s.gun; cls(this.sight, 'show', !!gun); cls(this.gunEl, 'show', !!gun && !gun.behind);
    if (gun) { const l = Math.min(1, Math.max(0, fin(gun.load))), k = String(100 - Math.round(l * 100)); sty(this.loadArc, 'stroke-dashoffset', k); cls(this.sight, 'ready', l >= 1); cls(this.sight, 'zoom', gun.zoom); if (Number.isFinite(gun.x) && Number.isFinite(gun.y)) sty(this.gunEl, 'transform', `translate(${gun.x.toFixed(1)}px,${gun.y.toFixed(1)}px)`); sty(this.carLvl, 'transform', `scaleX(${l.toFixed(3)})`); cls(this.carBox, 'unloaded', l < 1); txt(this.carWord, l >= 1 ? 'Loaded' : 'Reloading'); }
    else { const d = Math.min(1, Math.max(0, fin(s.damage))); sty(this.carLvl, 'transform', `translateX(${(-Math.round(d * 100) * 1.32).toFixed(1)}px)`); const lv = CONDITION.findIndex(k => d < k[0]); txt(this.carWord, CONDITION[lv][1]); cls(this.carBox, 'bad', lv > 3); const cr = this.carBox._s ??= {}; const nc = String(Math.min(4, lv)); if (cr.crk !== nc) { cr.crk = nc; this.carBox.dataset.cracks = nc; } }
    // map
    this.map.draw({ x: fin(s.x), z: fin(s.z), yaw: fin(s.yaw), speed: v, target: s.target, people: s.people, destroyed: s.destroyed, lost: s.lost }, dt); const st = streetAt(s.x, s.z); if (st) txt(this.plate, st);
    // combo
    const on = s.combo > 1; cls(this.comboBox, 'show', on);
    if (on) { txt(this.comboN, `×${Math.round(s.combo)}`); txt(this.comboWord, COMBOS.find(k => s.combo <= k[0])![1]); const n = Math.ceil(Math.min(1, Math.max(0, fin(s.comboLeft))) * 8); this.comboSl.forEach((e, i) => cls(e, 'off', i >= n)); cls(this.comboBox, 'big', s.combo > 10); if (s.combo > this.lastCombo && !reduced()) this.comboN.animate([{ transform: 'scale(1.38) rotate(-5deg)' }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.9,.3,1)' }); } this.lastCombo = s.combo;
    // prompt: [F] becomes a key cap
    if (s.prompt !== this.promptS) { this.promptS = s.prompt; this.promptEl.textContent = ''; for (const part of s.prompt.split(/(\[[^\]]+\])/)) if (part) { if (part[0] === '[') h('kbd', '', this.promptEl, part.slice(1, -1)); else if (part.trim()) h('span', '', this.promptEl, part.trim()); } cls(this.promptEl, 'show', !!s.prompt); }
    this.aim(s, act);
  }
  private aim(s: HudState, act: HudOrder | undefined) {
    const t = s.targetScreen; if (!t || !s.target || !Number.isFinite(t.x) || !Number.isFinite(t.y)) { cls(this.pin, 'show', false); cls(this.arrow, 'show', false); return; }
    const m = this.rem * 2, vis = !t.behind && t.x > m && t.x < this.w - m && t.y > this.rem * 3 && t.y < this.h - m; cls(this.pin, 'show', vis); cls(this.arrow, 'show', !vis); const room = s.aimLabel || (act?.room ?? 'Drop-off'), dist = metres(t.dist);
    if (vis) { txt(this.pinRoom, room); txt(this.pinDist, dist); sty(this.pin, 'transform', `translate(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px)`); cls(this.pin, 'near', t.dist < 9); }
    else {
      let dx = t.x - this.w / 2, dy = t.y - this.h / 2; if (t.behind) { dx = -dx; dy = Math.abs(dy) + this.h * 0.25; } const a = Math.atan2(dy, dx), c = Math.cos(a), n = Math.sin(a), A = this.w / 2 - this.rem * 6, B = this.h / 2 - this.rem * 7;
      // superellipse: hugs the edge but stays clear of the corner panels
      const k = 1 / Math.pow(Math.pow(Math.abs(c / A), 2.4) + Math.pow(Math.abs(n / B), 2.4), 1 / 2.4); const u = this.rem, x = this.w / 2 + c * k; let y = this.h / 2 + n * k;
      // keep off the map, the dials, the tickets and the till
      if (x < u * 20 || x > this.w - u * 29) y = Math.min(y, this.h - u * 21); y = Math.max(y, x < u * 50 ? u * 20 : this.w <= 1240 ? u * 16 : x > this.w - u * 30 ? u * 12 : u * 10);
      txt(this.arrowDist, dist); txt(this.arrowRoom, room); sty(this.arrow, 'transform', `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`); sty(this.arrowHead, 'transform', `rotate(${(a * 57.2958).toFixed(1)}deg)`);
    }
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' | 'chaos'): void {
    type Slip = El & { _k?: string; _n?: number; _r?: number; _t0?: number }; const live = () => ([...this.toasts.children] as Slip[]).filter(e => !e.classList.contains('out'));
    const drop = (o: Slip) => { clearTimeout(o._t0); if (!o.isConnected) return; o.classList.add('out'); setTimeout(() => o.remove(), 260); }, stay = (o: Slip) => { clearTimeout(o._t0); o._t0 = window.setTimeout(drop, 3200 + Math.min(2500, text.length * 35), o); };
    const up = live(), same = up.find(e => e._k === kind + text); // repeated messages count up on the slip that is already there
    if (same) { same._n = (same._n ?? 1) + 1; txt(same.querySelector('.q') as El, `×${same._n}`); stay(same); return; }
    // three slips at most: orders and money on top, notes below, rubble last, and the lowest gives way
    const rank = { chaos: 0, info: 1, good: 2, bad: 2 }[kind]; if (up.length > 2) { if (!rank && up[up.length - 1]._r) return; drop(up[up.length - 1]); }
    const o = h('div', 'toast ' + kind) as Slip; o._k = kind + text; o._r = rank; const i = h('div', 'slip', h('div', 'clip', o)); h('b', 'mark wood', i, { good: 'Paid', bad: 'Void', info: 'Note', chaos: 'Smash' }[kind]); h('span', '', i, text); h('span', 'q wood', i, ''); this.toasts.insertBefore(o, live().find(e => (e._r ?? 0) <= rank) ?? null); stay(o);
  }
  popup(text: string, x: number, y: number, kind: 'cash' | 'chaos'): void {
    if (this.scr !== 'play' || !Number.isFinite(x) || !Number.isFinite(y)) return; const now = performance.now(); if (kind === 'chaos' && now - this.lastPop < 60) return; this.lastPop = now;
    const e = this.pops[this.popI++ % this.pops.length]; e.className = 'pop wood ' + kind; txt(e, text); const px = Math.min(this.w - this.rem * 5, Math.max(this.rem * 5, x)), py = Math.min(this.h - this.rem * 5, Math.max(this.rem * 7, y)), r = ((this.popI * 7) % 9 - 4) * 1.6, dx = ((this.popI * 13) % 11 - 5) * 0.35; const at = (oy: number, s: number, q = r) => `translate(${px}px,${py}px) translate(-50%,-50%) translate(${dx}rem,${oy}rem) rotate(${q}deg) scale(${s})`;
    e.getAnimations().forEach(a => a.cancel()); if (reduced()) e.animate([{ transform: at(0, 1, 0), opacity: 1 }, { transform: at(0, 1, 0), opacity: 1, offset: 0.8 }, { transform: at(0, 1, 0), opacity: 0 }], { duration: 1100 });
    else e.animate([{ transform: at(0, 0.5, r * 3), opacity: 1 }, { transform: at(-1.2, 1.18), opacity: 1, offset: 0.12 }, { transform: at(-1.6, 1), opacity: 1, offset: 0.24 }, { transform: at(-3.4, 1), opacity: 1, offset: 0.78 }, { transform: at(-4.4, 0.96), opacity: 0 }], { duration: kind === 'cash' ? 1500 : 1050, easing: 'ease-out' });
  }

  /* ---------- the bill ---------- */
  results(s: Summary): void {
    const P = this.paper, tank = s.mode === 'rampage', free = s.mode === 'free' || tank; P.textContent = ''; this.lines = []; clearTimeout(this.printT);
    const line = (c: string, parts: string[] = [], snd: UiSound | undefined = 'ticket', wait = 85) => { const e = h('div', 'ln ' + c, P); parts.forEach(p => h('span', '', e, p)); this.lines.push({ el: e, s: snd, wait }); return e; }; const rule = () => line('rule', [], undefined, 40); const row = (a: string, b: string, c = '') => line('row ' + c, [a, b]);
    const d = new Date(), base = s.deliveries.reduce((a, x) => a + x.base, 0), tips = s.deliveries.reduce((a, x) => a + x.tip, 0); const p2 = (n: number) => String(n).padStart(2, '0');
    line('hd wood', ['Slice of Destruction'], 'ticket', 180); line('ct', ['Pizza to your room, by any route']); row(`${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}  ${p2(d.getHours())}:${p2(d.getMinutes())}`, tank ? 'Rampage' : free ? 'Free roam' : 'Shift'); rule();
    const broken = () => { line('sec wood', [free ? 'Rearranged' : 'Also delivered']); if (!s.breakdown.length) line('sub', ['Nothing broken. Are you feeling well?']); for (const [n, q] of s.breakdown) row(n, `× ${int(q)}`); rule(); };
    if (free) broken(); // no clock: the rubble is the point, pizzas are a footnote
    if (!free || s.deliveries.length) line('sec wood', [s.deliveries.length ? `${s.deliveries.length} deliver${s.deliveries.length > 1 ? 'ies' : 'y'}` : 'No deliveries']);
    if (!free && !s.deliveries.length) line('sub', ['The pizzas have been eaten by the driver.']);
    s.deliveries.forEach((x, i) => { row(`${i + 1}  ${x.pizza}`, money(x.base).slice(1), 'b'); line('sub', [`${x.customer}, ${x.address}`]); row(`   Tip${x.note ? ': ' + x.note : ''}`, money(x.tip).slice(1), 'sub2'); });
    const o = s.cash - base - tips, extra = Math.abs(o) > 0.005; if (s.deliveries.length) { rule(); row('Pizzas', money(base).slice(1)); row('Tips', money(tips).slice(1)); } if (extra && (s.deliveries.length || !free)) row(o > 0 ? 'Bonuses' : 'Deductions', o.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })); if (!free || s.deliveries.length) rule();
    if (!free) broken(); row('Property damage', money(s.propertyDamage)); row('Acts-of-Pizza cover', (s.propertyDamage > 0 ? '-' : '') + money(s.propertyDamage)); row('You owe', '$0.00', 'b'); rule();
    row(tank ? 'Homes levelled' : 'Homes driven through', int(s.homes)); row('Best combo', `× ${int(s.bestCombo)}`); row('Top speed', `${int(s.topSpeed)} km/h`); row('Air time', `${fin(s.airTime).toFixed(1)} s`); if (!free || s.thrown) row(tank ? 'Shells fired' : 'Pizzas thrown', int(s.thrown)); if (free && s.cash > 0) row('Take home', money(s.cash), 'b'); rule();
    line('total wood', free ? ['Damage', '$' + int(s.propertyDamage)] : ['Take home', money(s.cash)], 'cash', 420); const st = line('stamped', [], 'stamp', 700); const k = h('div', 'stamp', st); h('small', 'mono', k, 'Driver rank'); h('b', 'wood', k, s.rank); sty(k.querySelector('b') as El, 'font-size', `${Math.min(2.6, 22.5 / (Math.max(1, s.rank.length) * 0.56)).toFixed(2)}rem`); line('ct', ['Thank you. Mind the rubble.'], undefined); const bc = line('bars', [], undefined); bc.innerHTML = barcode(Math.round(s.cash * 100 + s.homes)); line('tail', [], undefined);
    const again = { label: 'Another rampage', sub: 'Fresh town', run: () => this.onStart('rampage') }, shift = { label: free ? 'Start shift' : 'Another shift', sub: free ? 'Beat the clock' : 'Fresh town', run: () => this.onStart('shift') }, roam = { label: s.mode === 'free' ? 'Roam again' : 'Free roam', sub: s.mode === 'free' ? 'Fresh town' : 'No clock, no boss', run: () => this.onStart('free') }; this.next.textContent = ''; this.menu(this.next, [...(tank ? [again, shift, roam] : free ? [roam, shift] : [shift, roam]), { label: 'Quit', sub: 'To the title', run: () => this.onQuit() }]);
    this.choices.classList.remove('in'); if (this.scr !== 'results') this.screen('results'); this.pages.results.classList.add('busy'); (document.activeElement as HTMLElement | null)?.blur?.(); this.scroll.scrollTop = this.scroll.scrollHeight; this.printing = 1; let i = 0; const tk = this.printing = performance.now();
    if (reduced()) { this.finishPrint(); return; }
    const step = () => { if (this.printing !== tk) return; const l = this.lines[i++]; if (!l) { this.finishPrint(); return; } l.el.classList.add('p'); if (l.s) this.onUi(l.s); this.scroll.scrollTop = this.scroll.scrollHeight; this.printT = window.setTimeout(step, l.wait ?? 85); }; this.printT = window.setTimeout(step, 450);
  }
  private finishPrint() { if (!this.printing) return; clearTimeout(this.printT); this.printing = 0; for (const l of this.lines) if (!l.el.classList.contains('p')) l.el.classList.add('p', 'now'); this.pages.results.classList.remove('busy'); this.scroll.scrollTop = this.scroll.scrollHeight; this.choices.classList.add('in'); this.focus(this.choices.querySelector<HTMLElement>('.opt')); }
}
