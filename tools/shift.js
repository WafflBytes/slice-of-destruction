// Scripted shift: deliver by hand, by throw, reload at the pizzeria, then let the clock run out.
(() => {
  const g = __game, out = []; const near = (o, d) => { const w = o.who, h = w.home; const yaw = h.yaw + Math.PI; P.at(w.x - Math.sin(yaw) * d, w.z - Math.cos(yaw) * d, yaw, 12); };
  const steer = o => { const c = g.car, dx = o.who.x - c.pos[0], dz = o.who.z - c.pos[2]; return Math.max(-1, Math.min(1, (dx * c.right[0] + dz * c.right[2]) * 0.4)); };
  const byHand = o => { near(o, 20); const id = o.id, cash = g.cash; let t = 0; for (; t < 12 && g.orders.list.some(q => q.id === id); t += 0.1) { const c = g.car, D = Math.hypot(o.who.x - c.pos[0], o.who.z - c.pos[2]); const v = D > 9 ? 12 : 2.4; P.go(0.1, { throttle: c.speed < v ? 1 : 0, brake: c.speed > v + 0.8 ? 1 : 0, steer: steer(o) }); } return { how: 'hand', house: o.who.home.st.bp.name, t: +t.toFixed(1), ok: !g.orders.list.some(q => q.id === id), plus: g.cash - cash, mode: o.who.mode, y: +o.who.y.toFixed(1) }; };
  const byThrow = o => { near(o, 14); g.orders.active = o.id; g.car.read(); const cash = g.cash; const w = [o.who.x, o.who.z]; g.throwPizza(); P.go(4, { brake: 0 }); return { how: 'throw', house: o.who.home.st.bp.name, ok: g.cash > cash, plus: g.cash - cash, left: g.loose.filter(l => l.order).length, moved: +Math.hypot(o.who.x - w[0], o.who.z - w[1]).toFixed(1) }; };
  const time0 = g.timeLeft; const L = [...g.orders.list]; out.push({ time0, n: L.length, y: L.map(o => +o.who.y.toFixed(1)) });
  L.forEach((o, i) => { if (g.mode === 'shift' && g.playing) out.push(i % 2 ? byThrow(o) : byHand(o)); });
  for (const l of g.loose) if (l.order) { const h = g.ph.heap; P.at(h[l.bp], h[l.bp + 2], 0, 0); P.go(0.5); }
  const S = [g.orders.list.length, g.timeLeft.toFixed(0)]; P.at(g.car.pos[0], g.car.pos[2], 0, 0);
  window.shiftOut = { out, S }; return window.shiftOut;
})()
