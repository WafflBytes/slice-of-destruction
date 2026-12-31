/**
 * Three shadow cascades. Each covers a fixed-size square in light space whose centre is snapped to whole shadow texels, so
 * nothing shimmers when the camera moves, turns or changes its field of view. The shader picks the first cascade that contains a point.
 */
import * as THREE from 'three';
import { SUN_COLOR, SUN_DIR, SUN_POWER } from './glsl.ts';

export const NEAR_CASTER_LAYER = 2;
/** Meshes that exist only to cast shadows: every cascade sees them, the camera does not. */ export const CASTER_LAYER = 3;
/** Buildings and trees: what the last cascade draws below top quality, where cars and people that far away cast nothing. */ export const FAR_CASTER_LAYER = 4;
/** The treeline around the town: left out of the last cascade at the lowest quality. */ export const EDGE_CASTER_LAYER = 5;
const RADIUS = [15, 52, 175], AHEAD = [11, 38, 125], EVERY = [[1, 6, 12], [1, 2, 4], [1, 2, 4]], PHASE = [0, 0, 1];
const SIZES = [[1536, 1280, 1024], [3072, 2048, 2048], [4096, 4096, 3072]];

export class Cascades {
  readonly lights: THREE.DirectionalLight[] = []; private radius = [...RADIUS]; private ahead = [...AHEAD];
  /** View distance, m, 0 = none. */ view = 0;
  private ax = new THREE.Vector3(); private ay = new THREE.Vector3(); private c = new THREE.Vector3(); private fwd = new THREE.Vector3(); private frame = 0;
  private fresh = true; private q = -1; private last = new THREE.Vector3(1e9, 0, 0); /** where and when the last cascade was drawn */ private farAt = new THREE.Vector3(1e9, 0, 0); private farAge = 0;

  constructor(scene: THREE.Scene, quality: number, private max = 4096) {
    const m = new THREE.Matrix4().lookAt(SUN_DIR, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)); m.extractBasis(this.ax, this.ay, new THREE.Vector3());
    for (let i = 0; i < 3; i++) {
      const l = new THREE.DirectionalLight(SUN_COLOR, i ? 0 : SUN_POWER); l.name = 'sun' + i; l.castShadow = true;
      const s = l.shadow, r = this.radius[i], depth = r * 1.7; s.autoUpdate = false;
      Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: depth * 2 + 60 }); s.camera.updateProjectionMatrix();
      s.camera.userData.cascade = i; s.camera.layers.enable(CASTER_LAYER); if (i === 0) s.camera.layers.enable(NEAR_CASTER_LAYER);
      scene.add(l, l.target); this.lights.push(l);
    }
    this.setQuality(quality);
  }

  /** view: nothing is drawn beyond this many metres (0 = no limit), so the last cascade need not reach further: fewer casters and finer shadows. */
  setQuality(q: number, view = 0) {
    if (q === this.q && view === this.view) return; this.q = q; this.view = view;
    { const R = this.radius[2] = view ? Math.min(RADIUS[2], view * 0.8) : RADIUS[2], c = this.lights[2].shadow.camera; this.ahead[2] = view ? Math.min(AHEAD[2], view * 0.45) : AHEAD[2]; Object.assign(c, { left: -R, right: R, top: R, bottom: -R, far: R * 3.4 + 60 }); c.updateProjectionMatrix(); }
    { const far = this.lights[2].shadow.camera.layers; if (q > 1) far.enable(0); else { far.disable(0); far.enable(FAR_CASTER_LAYER); } if (q > 0) far.enable(EDGE_CASTER_LAYER); else far.disable(EDGE_CASTER_LAYER); }
    this.lights.forEach((l, i) => {
      const s = l.shadow, size = Math.min(this.max, SIZES[q][i]), texel = this.radius[i] * 2 / size;
      if (!s.map || s.mapSize.x !== size) {
        // Only the depth is ever sampled. Left alone, three adds a full RGBA8 colour buffer of the same size; one channel is the least a render target can have.
        s.map?.depthTexture?.dispose(); s.map?.dispose(); const d = new THREE.DepthTexture(size, size, THREE.UnsignedIntType); d.name = l.name + '.shadowMap'; d.format = THREE.DepthFormat; d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
        s.map = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture: d, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
      }
      s.mapSize.set(size, size); s.normalBias = 0.006 + texel * 1.7; s.bias = -(0.012 + texel * 1.1) / (s.camera.far - s.camera.near);
    });
    this.fresh = true;
  }

  update(cam: THREE.PerspectiveCamera, focus: THREE.Vector3) {
    this.frame++; const f = this.fwd; cam.getWorldDirection(f); const e = cam.matrixWorld.elements, px = e[12], py = e[13], pz = e[14], every = EVERY[this.q];
    if (Math.hypot(px - this.last.x, py - this.last.y, pz - this.last.z) > 8) this.fresh = true; this.last.set(px, py, pz); // a camera cut
    const far = Math.hypot(px - focus.x, py - focus.y, pz - focus.z), toFocus = THREE.MathUtils.smoothstep(far, 11, 20);
    for (let i = 0; i < 3; i++) {
      if (!this.fresh && this.frame % every[i] !== PHASE[i] % every[i]) continue;
      if (i === 2 && this.q < 2 && !this.fresh && this.farAt.distanceTo(this.last) < 9 && this.farAge++ < 8) continue; // hardly moved: the old map is still right
      if (i === 2) { this.farAt.copy(this.last); this.farAge = 0; }
      const l = this.lights[i], r = this.radius[i], c = this.c, a = f.y < -0.02 ? Math.min(this.ahead[i], Math.max(py, 0) / -f.y + 0.01) : this.ahead[i];
      c.set(px + f.x * a, py + f.y * a, pz + f.z * a); if (i === 0) c.lerp(focus, toFocus);
      const texel = r * 2 / l.shadow.mapSize.x, u = Math.round(c.dot(this.ax) / texel) * texel, v = Math.round(c.dot(this.ay) / texel) * texel, w = Math.round(c.dot(SUN_DIR));
      l.target.position.set(0, 0, 0).addScaledVector(this.ax, u).addScaledVector(this.ay, v).addScaledVector(SUN_DIR, w);
      l.position.copy(l.target.position).addScaledVector(SUN_DIR, r * 1.7 + 60); l.updateMatrixWorld(); l.target.updateMatrixWorld(); l.shadow.needsUpdate = true;
    }
    this.fresh = false;
  }
  get quality() { return this.q; }
  /** Can a sphere throw a shadow into cascade i? The light looks along the sun, so only the distance across it counts. */
  covers(i: number, x: number, y: number, z: number, r: number): boolean {
    const t = this.lights[i].target.position, dx = x - t.x, dy = y - t.y, dz = z - t.z, R = this.radius[i] + r, a = this.ax, b = this.ay;
    return Math.abs(dx * a.x + dy * a.y + dz * a.z) < R && Math.abs(dx * b.x + dy * b.y + dz * b.z) < R;
  }
  /** Force every cascade to be redrawn next frame (after teleporting the camera). */
  invalidate() { this.fresh = true; }
  /** The maps hold nothing yet: update() has to run before the next frame is drawn. */
  get stale() { return this.fresh; }
  dispose() { for (const l of this.lights) { l.shadow.map?.depthTexture?.dispose(); l.shadow.dispose(); l.parent?.remove(l, l.target); } }
}
