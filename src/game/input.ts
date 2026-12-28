import type { DriveInput } from '../car/vehicle.ts';
/** Some browsers report one huge jump when the pointer is caught. */
const clampMove = (v: number) => Math.abs(v) > 400 ? 0 : v;
/** Keyboard, mouse and gamepad, merged. */
export class Input {
  private down = new Set<string>(); private pressed = new Set<string>(); private padPrev: boolean[] = []; private kb = 0; private mx = 0; private my = 0;
  /** Mouse, arrow keys and the right stick aim a gun instead of being spare steering. */ aiming = false;
  constructor(private el: HTMLElement) {
    addEventListener('keydown', e => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; if (!e.repeat) this.pressed.add(e.code); this.down.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && this.capture) e.preventDefault(); });
    addEventListener('keyup', e => this.down.delete(e.code)); addEventListener('blur', () => this.down.clear());
    el.addEventListener('mousedown', e => { if (e.button === 0) this.pressed.add('Mouse0'); });
    addEventListener('mousemove', e => { if (this.capture && this.aiming) { this.mx += clampMove(e.movementX); this.my += clampMove(e.movementY); } });
  }
  get locked() { return document.pointerLockElement === this.el; }
  /** Hide the mouse pointer and keep it in the window. Browsers may refuse, then aiming works up to the edge of the window. */
  lock() { if (this.locked) return; try { (this.el.requestPointerLock() as Promise<void> | undefined)?.catch?.(() => { }); } catch { /* not allowed right now */ } }
  unlock() { if (this.locked) document.exitPointerLock(); }
  /** How far to turn the view since the last call, radians, + = right and down. */
  look(dt: number): [number, number] {
    const k = this.down, p = this.pad(), S = 0.0021, ax = (v = 0) => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86, c = (a: string, b: string) => (k.has(b) ? 1 : 0) - (k.has(a) ? 1 : 0); const sx = ax(p?.axes[2]), sy = ax(p?.axes[3]);
    const r: [number, number] = [this.mx * S + (c('ArrowLeft', 'ArrowRight') * 1.3 + sx * Math.abs(sx) * 2.8) * dt, this.my * S + (c('ArrowUp', 'ArrowDown') * 0.45 + sy * Math.abs(sy) * 1.5) * dt]; this.mx = this.my = 0; return r;
  }
  /** True while driving: arrow keys, Tab and Space belong to the game, not to the menus. */
  capture = false;
  private pad() { for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') return p; return null; }
  /** Forget everything pressed so far, so the button that closed a menu does nothing in the game. */
  sync() { this.pressed.clear(); this.mx = this.my = 0; this.padPrev = this.pad()?.buttons.map(b => b.pressed) ?? []; }
  hit(...c: string[]) { return c.some(k => this.pressed.has(k)); }
  held(...c: string[]) { return c.some(k => this.down.has(k)); }
  poll(): DriveInput & { slow: boolean; horn: boolean } {
    const p = this.pad(); const k = this.down; const ax = (v: number) => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86; const b = (i: number) => p?.buttons[i]?.value ?? 0;
    const ar = !this.aiming; this.kb = (k.has('KeyD') || ar && k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || ar && k.has('ArrowLeft') ? 1 : 0);
    if (p) { const map: Record<number, string> = { 5: 'KeyF', 3: 'KeyC', 8: 'KeyR', 9: 'Escape', 11: 'KeyM', 12: 'Tab', 13: 'Tab', 14: 'Tab', 15: 'Tab' }; p.buttons.forEach((q, i) => { if (q.pressed && !this.padPrev[i] && map[i]) this.pressed.add(map[i]); this.padPrev[i] = q.pressed; }); }
    const steer = this.kb || (p ? ax(p.axes[0]) : 0);
    return { throttle: Math.max(k.has('KeyW') || ar && k.has('ArrowUp') ? 1 : 0, b(7)), brake: Math.max(k.has('KeyS') || ar && k.has('ArrowDown') ? 1 : 0, b(6)), steer, handbrake: k.has('Space') || b(0) > 0.5, boost: k.has('ShiftLeft') || k.has('ShiftRight') || b(2) > 0.5, slow: k.has('KeyQ') || b(4) > 0.5, horn: k.has('KeyH') || b(10) > 0.5 };
  }
  endFrame() { this.pressed.clear(); }
}
