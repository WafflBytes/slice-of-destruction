// Injected after tools/play.js: a bot that plays by itself. BOT.play(gameSeconds) returns running statistics.
(() => {
  const g = __game, B = { t: 0, tip: 0, tips: 0, stuck: 0, recovers: 0, delivered: 0, frames: 0, slow: 0, worst: 0, combo: [], log: [], maxActors: 0, maxAwake: 0, out: 0 };
  let rev = 0, still = 0, tries = 0, wasTip = false; const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)); const dt = 1 / 20;
  const inp = () => {
    const c = g.car, t = g.target(); const i = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, slow: false, horn: false }; if (!t) return i;
    const D = Math.hypot(t.x - c.pos[0], t.z - c.pos[2]), e = wrap(Math.atan2(t.x - c.pos[0], t.z - c.pos[2]) - Math.atan2(c.fwd[0], c.fwd[2]));
    if (rev > 0) { rev -= dt; i.brake = 1; i.steer = e > 0 ? 1 : -1; return i; }
    // turning towards +yaw means steering left, which is negative input
    i.steer = Math.max(-1, Math.min(1, -e * 1.8)); const want = D < 7 ? 1.5 : D < 14 ? 7 : Math.abs(e) > 1 ? 7 : 19; if (c.speed < want) i.throttle = 1; else if (c.speed > want + 1.5) i.brake = 1;
    if (Math.abs(e) > 2 && D < 12) rev = 1.4; still = c.absSpeed < 0.6 && D > 5 ? still + dt : 0; if (still > 2.5) { still = 0; B.stuck++; (B.where ??= []).push(`${B.t.toFixed(0)}s D${D.toFixed(1)} jam${c.jam.toFixed(1)} y${c.pos[1].toFixed(1)} up${c.up[1].toFixed(2)} wh${c.onGround} hp${g.hp.toFixed(2)} ${g.inside ? 'inside' : 'outside'} ${t.label || g.orders.current?.who.mode} ty${t.y.toFixed(1)} at ${c.pos[0].toFixed(0)},${c.pos[2].toFixed(0)} ${g.prompt}`); if (++tries % 3 === 0) { g.recover(); B.recovers++; } else rev = 1.6; } if (c.absSpeed > 6) tries = 0; return i;
  };
  window.BOT = { stats: B, play(sec, dt = 1 / 20, draw = true) {
    for (let k = 0; k < sec / dt && g.playing; k++) {
      const n0 = g.orders.delivered.length, t0 = performance.now(); g.advance(dt, inp()); const t1 = performance.now(); g.renderer.info.reset(); if (draw || k % 40 === 0) g.draw(dt); if (dt < 0.02) g.renderer.getContext().finish(); (B.ms ??= []).push(performance.now() - t0); const ms = performance.now() - t0; B.t += dt; B.frames++; if (ms > 33) B.slow++; if (ms > B.worst) { B.worst = ms; B.worstAt = `${B.t.toFixed(1)}s sim ${(t1 - t0).toFixed(0)} draw ${(ms - t1 + t0).toFixed(0)} actors ${g.d.stats.actors} programs ${g.renderer.info.programs.length}`; }
      const tip = g.car.up[1] < 0.5; if (tip) { B.tip += dt; if (!wasTip) B.tips++; } wasTip = tip; if (k % 20 === 0) B.combo.push(g.combo); B.maxActors = Math.max(B.maxActors, g.d.stats.actors); B.maxAwake = Math.max(B.maxAwake, g.d.stats.awake);
      if (g.orders.delivered.length > n0) { B.delivered++; B.log.push(`${B.t.toFixed(0)}s run${g.run} left${g.timeLeft.toFixed(0)}`); }
    }
    const C = [...B.combo].sort((a, b) => a - b); const M = B.ms.splice(0).sort((a, b) => a - b); return { msP50: +M[M.length >> 1].toFixed(1), msP95: +M[Math.floor(M.length * 0.95)].toFixed(1), msP99: +M[Math.floor(M.length * 0.99)].toFixed(1), t: +B.t.toFixed(0), playing: g.playing, run: g.run, delivered: B.delivered, timeLeft: +g.timeLeft.toFixed(0), cash: g.cash, bill: Math.round(g.damageBill), homes: g.homesCrossed, comboP50: +C[C.length >> 1].toFixed(1), comboP90: +C[Math.floor(C.length * 0.9)].toFixed(1), best: +g.bestCombo.toFixed(1), tips: B.tips, tipSec: +B.tip.toFixed(1), stuck: B.stuck, recovers: B.recovers, maxActors: B.maxActors, maxAwake: B.maxAwake, slowFrames: B.slow, worst: +B.worst.toFixed(0), worstAt: B.worstAt, where: B.where, last: B.log.slice(-4) };
  } };
})();
