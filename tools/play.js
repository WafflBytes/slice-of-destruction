// Injected by tools/shot.mjs --inject tools/play.js : deterministic scripted driving for tests and screenshots.
(() => {
  const g = window.__game; g.renderer.setAnimationLoop(null);
  const base = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, slow: false, horn: false };
  const T = []; window.P = {
    /** Advance s seconds with input i, drawing every nth step (0 = only at the end). */
    go(s, i = {}, every = 0) { const inp = { ...base, ...i }; const n = Math.round(s * 60); let sim = 0, dr = 0, w = 0; for (let k = 0; k < n; k++) { const t0 = performance.now(); g.advance(1 / 60, inp); const t1 = performance.now(); sim += t1 - t0; w = Math.max(w, t1 - t0); if (k === n - 1 || (every && k % every === 0)) { g.renderer.info.reset(); g.draw(1 / 60); dr += performance.now() - t1; } } return P.info({ sim: +(sim / n).toFixed(2), worst: +w.toFixed(1), draw: +dr.toFixed(1) }); },
    at(x, z, yaw, v = 0) { g.car.place(x, 0.05, z, yaw); g.ph.setVel(g.car.body, [Math.sin(yaw) * v, 0, Math.cos(yaw) * v]); g.car.read(); g.camYaw = yaw; g.camPos.set(x - Math.sin(yaw) * 6, 2.4, z - Math.cos(yaw) * 6); return P.info(); },
    /** In front of home n (street side), facing it, d metres from its centre, dx sideways. */
    home(n, d = 16, dx = 0, v = 16) { const h = g.town.homes[n]; const x = h.st.wx(dx, d), z = h.st.wz(dx, d); P.at(x, z, h.yaw + Math.PI, v); return { kind: h.st.bp.name, lot: h.lot.number + ' ' + h.lot.street, ...P.info() }; },
    /** Free camera for the next screenshot. */
    cam(px, py, pz, tx, ty, tz, fov = 50) { const u = g.updateCamera; g.updateCamera = function () { const c = this.camera; c.position.set(px, py, pz); c.lookAt(tx, ty, tz); c.fov = fov; c.updateProjectionMatrix(); c.updateMatrixWorld(); }; g.updateCamera.off = u; g.renderer.info.reset(); g.draw(1 / 60); const s = window.__cut; void s; delete g.updateCamera; return g.renderer.info.render; },
    info(o = {}) { const c = g.car; return { ...o, pos: c.pos.map(v => +v.toFixed(1)), v: +c.speed.toFixed(1), hp: +g.hp.toFixed(2), bill: Math.round(g.damageBill), cash: g.cash, ...g.d.stats, calls: g.renderer.info.render.calls, tris: g.renderer.info.render.triangles }; },
  };
  void T; for (let k = 0; k < 3; k++) P.go(0.1);
})();
