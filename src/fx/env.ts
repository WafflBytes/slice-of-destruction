/**
 * Golden hour: one low sun with cascaded shadows, a matching sky, sky-coloured aerial perspective, and the whole post chain.
 * Create the renderer with { antialias: false } (the scene is rendered into a multisampled HDR target), then call
 * update() and render() once per frame instead of renderer.render().
 */
import * as THREE from 'three';
import { Cascades } from './post/csm.ts';
import { FOG_DENSITY, SUN_COLOR, SUN_DIR, installChunks } from './post/glsl.ts';
import { Pipeline } from './post/pipeline.ts';
import { atlasPass } from './post/puffs.ts';
import { Quad } from './post/quad.ts';
import { Sky } from './post/sky.ts';

export type Quality = 0 | 1 | 2;
/** How far one can see at each picture quality, m: about a block and a half, about two blocks, everything. Haze thickens from half way and nothing is drawn behind it. */
const VIEW = [120, 160, 0];

export class Environment {
  readonly sunDir = SUN_DIR.clone(); readonly sunColor = SUN_COLOR.clone();
  /** 0..1, drives the radial blur. */ speed = 0;
  /** Multiplies the automatic exposure. */ exposure = 1;
  /** Extra airborne dust around the camera 0..1 (set by Particles): makes light shafts visible. */ dustiness = 0;
  /** What the camera looks at (the car): puffs in between are thinned out. */ readonly focus = new THREE.Vector3();
  /** false: nothing is thinned out (hood and title cameras). */ focusOn = true;
  /** Share of the canvas resolution the picture is rendered at; the last pass scales it up. Changing the canvas itself would stop the game for a moment. */ scale = 1;
  /** Runs once the camera and the shadow cascades of this frame are final: the place to cull. */ beforeRender: () => void = () => { };
  readonly pipeline: Pipeline; readonly shadows: Cascades;
  private punch = 0; private quad: Quad; private sky: Sky; private size = new THREE.Vector2(); private haze = 0; private tmp = new THREE.Vector3(); private done = new WeakSet<THREE.Material>(); private atlas: THREE.Material | null = null;

  constructor(readonly renderer: THREE.WebGLRenderer, readonly scene: THREE.Scene, readonly camera: THREE.PerspectiveCamera, quality: Quality) {
    installChunks();
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor(0x000000, 0);
    this.quad = new Quad(renderer); this.sky = new Sky(renderer, this.quad, quality); scene.background = null; scene.add(this.sky.dome);
    scene.environment = this.sky.env; scene.environmentIntensity = 1; scene.fog = new THREE.FogExp2(0xb8b4b8, FOG_DENSITY);
    this.shadows = new Cascades(scene, quality, renderer.capabilities.maxTextureSize); this.pipeline = new Pipeline(renderer, this.quad, this.shadows, quality);
  }

  /**
   * Built-in lit materials get the cascades and the fog through three's shader chunks, so this only has to make sure that a
   * material uses them: it switches fog on and forces a recompile if it was compiled before the environment existed.
   */
  register(mats: THREE.Material[]): void {
    for (const m of mats) {
      if (this.done.has(m)) continue; this.done.add(m); const before = m.onBeforeCompile, key = m.customProgramCacheKey;
      m.onBeforeCompile = (s, r) => { before.call(m, s, r); }; m.customProgramCacheKey = () => key.call(m) + '|env';
      if ('fog' in m) (m as THREE.MeshStandardMaterial).fog = true; m.needsUpdate = true;
      // Cast from the lit side too: back faces alone leak light where thin walls meet ceilings.
      if (m.shadowSide === null) m.shadowSide = THREE.DoubleSide;
    }
  }

  /** Call right after the constructor: the dust shader takes seconds to compile, so the driver starts on it while the town is being built. */
  prewarm(): void { this.quad.warm([this.puffPass]); }
  /** The pass that bakes the dust puffs. Particles.attach() draws it once and then drops it. */
  get puffPass(): THREE.Material { return this.atlas ??= atlasPass(); }
  dropPuffPass(): void { this.atlas?.dispose(); this.atlas = null; }
  /** Compiles everything the first frames need. Call after setQuality() and Particles.attach(), before the first render(). */
  async compile(): Promise<void> { this.camera.updateMatrixWorld(); this.measure(); this.pipeline.prepare(this.size.x, this.size.y); await this.pipeline.compile(this.scene, this.camera); }

  /** Middle of the car in view space; w = how much of the dust around it is thinned out, 0 when the camera is on top of it, far away or focusOn is false. */
  focusView(out: THREE.Vector4): THREE.Vector4 {
    const v = this.tmp.copy(this.focus); v.y += 0.75; v.applyMatrix4(this.camera.matrixWorldInverse); const d = v.length();
    return out.set(v.x, v.y, v.z, this.focusOn && v.z < 0 && d < 25 ? Math.min(1, Math.max(0, (d - 2) / 2)) : 0);
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.punch *= Math.exp(-dt * 4.2); if (this.punch < 0.004) this.punch = 0;
    this.haze += (this.dustiness - this.haze) * (1 - Math.exp(-dt * (this.dustiness > this.haze ? 3 : 0.7)));
    this.focus.copy(focus); this.camera.updateMatrixWorld(); this.shadows.update(this.camera, focus);
  }

  render(dt: number): void {
    const p = this.pipeline; this.measure(); p.speed = THREE.MathUtils.clamp(this.speed, 0, 1); p.kick = this.punch; p.exposure = this.exposure; p.dust = 0.030 * this.haze; this.focusView(p.focus);
    if (this.shadows.stale) this.shadows.update(this.camera, this.focus); // quality changed while paused
    this.beforeRender();
    p.render(this.scene, this.camera, dt, this.size);
  }

  private measure(): void { this.renderer.getDrawingBufferSize(this.size); if (this.scale < 1) this.size.multiplyScalar(this.scale).round(); }
  /** CSS pixels. Sets the renderer size and the camera aspect too; the pixel ratio of the renderer is respected. */
  resize(w: number, h: number): void { this.renderer.setSize(w, h); this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix(); }
  /** Does nothing when the quality is already set. */
  setQuality(q: Quality): void {
    const v = this.view = VIEW[q]; this.shadows.setQuality(q, v); this.pipeline.setQuality(q); this.pipeline.shared.uView.value = this.sky.view.value = v;
    (this.scene.fog as THREE.FogExp2).color.setRGB(v, 0, 0); // the sky gives the fog its colour, so this is free to carry the distance
    this.camera.far = v ? v + 2 : 1600; this.camera.updateProjectionMatrix();
  }
  /** View distance, m; 0 = everything is drawn. */ view = 0;
  /** 0..1 punch for impacts; decays by itself. */
  kick(v: number): void { this.punch = Math.min(1, Math.max(this.punch, v)); }
  /** After a hard camera cut: redraw all shadow cascades and jump to the right exposure. */
  cut(): void { this.shadows.invalidate(); this.pipeline.cut(); }
  /** Smoothed GPU milliseconds per stage; set profile = true first. */
  get timings() { return this.pipeline.timer.ms; }
  set profile(v: boolean) { this.pipeline.timer.enabled = v; }
  get profile() { return this.pipeline.timer.enabled; }
  dispose(): void { this.dropPuffPass(); this.shadows.dispose(); this.pipeline.dispose(); this.sky.dispose(); this.quad.dispose(); }
}
