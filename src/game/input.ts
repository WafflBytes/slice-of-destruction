import type { DriveInput } from '../car/vehicle.ts';
/** Keyboard, mouse and gamepad, merged. */
export class Input {
  private down = new Set<string>(); private pressed = new Set<string>(); private padPrev: boolean[] = []; private kb = 0;
  constructor(el: HTMLElement) {
    addEventListener('keydown', e => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; if (!e.repeat) this.pressed.add(e.code); this.down.add(e.code); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code) && this.capture) e.preventDefault(); });
    addEventListener('keyup', e => this.down.delete(e.code)); addEventListener('blur', () => this.down.clear());
    el.addEventListener('mousedown', e => { if (e.button === 0) this.pressed.add('Mouse0'); });
  }
  /** True while driving: arrow keys, Tab and Space belong to the game, not to the menus. */
  capture = false;
  private pad() { for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && p.mapping === 'standard') return p; return null; }
  /** Forget everything pressed so far, so the button that closed a menu does nothing in the game. */
  sync() { this.pressed.clear(); this.padPrev = this.pad()?.buttons.map(b => b.pressed) ?? []; }
  hit(...c: string[]) { return c.some(k => this.pressed.has(k)); }
  held(...c: string[]) { return c.some(k => this.down.has(k)); }
  poll(): DriveInput & { slow: boolean; horn: boolean } {
    const p = this.pad(); const k = this.down; const ax = (v: number) => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86; const b = (i: number) => p?.buttons[i]?.value ?? 0;
    this.kb = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    if (p) { const map: Record<number, string> = { 5: 'KeyF', 3: 'KeyC', 8: 'KeyR', 9: 'Escape', 11: 'KeyM', 12: 'Tab', 13: 'Tab', 14: 'Tab', 15: 'Tab' }; p.buttons.forEach((q, i) => { if (q.pressed && !this.padPrev[i] && map[i]) this.pressed.add(map[i]); this.padPrev[i] = q.pressed; }); }
    const steer = this.kb || (p ? ax(p.axes[0]) : 0);
    return { throttle: Math.max(k.has('KeyW') || k.has('ArrowUp') ? 1 : 0, b(7)), brake: Math.max(k.has('KeyS') || k.has('ArrowDown') ? 1 : 0, b(6)), steer, handbrake: k.has('Space') || b(0) > 0.5, boost: k.has('ShiftLeft') || k.has('ShiftRight') || b(2) > 0.5, slow: k.has('KeyQ') || b(4) > 0.5, horn: k.has('KeyH') || b(10) > 0.5 };
  }
  endFrame() { this.pressed.clear(); }
}
