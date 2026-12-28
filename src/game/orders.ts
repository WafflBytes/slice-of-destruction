import type { HudOrder, Summary } from '../ui/hud.ts';
import { PIZZERIA } from '../world/layout.ts';
import type { Resident, Residents } from './residents.ts';

const PIZZAS: [string, number][] = [['Margherita', 14], ['Double Pepperoni', 18], ['Quattro Formaggi', 19], ['Capricciosa', 20], ['Diavola, extra hot', 18], ['Hawaiian (no judging)', 17], ['Funghi & Truffle', 23], ['Marinara', 13], ['Meat Avalanche', 24], ['Garden Veggie', 17], ['Anchovy Surprise', 16], ['Calzone, folded', 18]];
const NOTES = ['Do NOT ring the bell, baby asleep', 'Side door is open', 'Mind the vase', 'Leave it on the table', 'Please be careful, new floors', 'Come right in!', 'The dog is friendly', 'Extra napkins', 'We are watching the game', 'Hurry, hungry teenagers', 'Shoes off, please', 'No contact delivery', 'Back door sticks', 'Fragile staircase', 'Just renovated!'];
const CAP = 4;

export interface Order { id: number; who: Resident; pizza: string; base: number; temp: number; cool: number; note: string }

export class Orders {
  list: Order[] = []; active = -1; private id = 1; delivered: Summary['deliveries'] = []; private used: Resident[] = [];
  constructor(private res: Residents) { }
  /** Pick up to four fresh orders. Later runs reach further across town. */
  reload(run: number, x = PIZZERIA.x, z = PIZZERIA.z): number {
    const free = (r: Resident) => r.home && !r.customer; const reach = 95 + run * 35; const had = this.list.length;
    // First choice: someone new in an intact home. When the town runs short, anybody still standing will do.
    const tiers: ((r: Resident) => boolean)[] = [r => !this.used.includes(r) && r.home!.st.destroyed < 0.5 && r.mode === 'calm', r => r.home!.st.destroyed < 0.5 && r.mode === 'calm', r => r.mode !== 'tossed' && r.mode !== 'down'];
    for (const ok of tiers) {
      const pool = this.res.list.filter(r => free(r) && ok(r));
      while (this.list.length < CAP && pool.length) {
        const near = pool.filter(r => Math.hypot(r.x - x, r.z - z) < reach); const src = near.length ? near : pool; const r = src[Math.floor(Math.random() * src.length)]; pool.splice(pool.indexOf(r), 1); this.used.push(r); if (this.used.length > 28) this.used.shift(); r.customer = true;
        const p = PIZZAS[Math.floor(Math.random() * PIZZAS.length)], d = Math.hypot(r.x - x, r.z - z); this.list.push({ id: this.id++, who: r, pizza: p[0], base: p[1], temp: 1, cool: 1 / (62 + d * 0.42 + this.list.length * 14), note: NOTES[Math.floor(Math.random() * NOTES.length)] });
      }
    }
    this.nearest(x, z); return this.list.length - had;
  }
  nearest(x: number, z: number) { let b = 1e9; this.active = -1; for (const o of this.list) { const d = Math.hypot(o.who.x - x, o.who.z - z); if (d < b) { b = d; this.active = o.id; } } }
  cycle(dir = 1) { if (!this.list.length) return; const i = this.list.findIndex(o => o.id === this.active); this.active = this.list[(i + dir + this.list.length) % this.list.length].id; }
  pick(i: number) { if (this.list[i]) this.active = this.list[i].id; }
  get current() { return this.list.find(o => o.id === this.active) ?? null; }
  update(dt: number) { for (const o of this.list) o.temp = Math.max(0, o.temp - o.cool * dt); }
  /** Completes an order and returns its money. */
  deliver(o: Order, thrown: boolean, combo: number, wrecked: boolean): { base: number; tip: number; note: string } {
    this.list = this.list.filter(q => q !== o); let tip = o.temp > 0.75 ? 12 : o.temp > 0.45 ? 7 : o.temp > 0.15 ? 3 : 0; let note = o.temp > 0.75 ? 'Piping hot' : o.temp > 0.45 ? 'Still warm' : o.temp > 0.15 ? 'Lukewarm' : 'Stone cold';
    if (thrown) { tip += 6; note += ', airmail'; } if (wrecked) note += ', new skylight'; tip = Math.round(tip * (1 + Math.min(1.5, combo * 0.02)));
    this.delivered.push({ customer: o.who.name, address: this.address(o), pizza: o.pizza, base: o.base, tip, note }); return { base: o.base, tip, note };
  }
  address(o: Order) { const l = o.who.home!.lot; return `${l.number} ${l.street}`; }
  hud(x: number, z: number): HudOrder[] { return this.list.map(o => ({ id: o.id, customer: o.who.name, address: this.address(o), room: this.res.roomName(o.who), pizza: o.pizza, temp: o.temp, payout: o.base, distance: Math.hypot(o.who.x - x, o.who.z - z), note: o.note })); }
}
export const rankFor = (cash: number, damage: number, n: number): string => {
  if (n === 0) return damage > 4e6 ? 'Act of God' : damage > 1.5e6 ? 'Demolition contractor' : damage > 4e5 ? 'Human wrecking ball' : damage > 5e4 ? 'Open-plan enthusiast' : 'Still in training';
  if (cash > 620) return damage > 3e6 ? 'Il Terremoto' : 'Capo di Consegna'; if (cash > 400) return damage > 1.5e6 ? 'Human wrecking ball' : 'Neighbourhood legend';
  if (cash > 230) return 'Shortcut specialist'; if (cash > 100) return 'Reliable-ish courier'; return 'Trainee with a licence';
};
