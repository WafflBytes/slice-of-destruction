/**
 * The two texture arrays every destructible surface is drawn with. Rendered on the GPU at start-up, one layer per Tex value.
 *   albedo: rgb = sRGB colour; a = coverage on foliage layers, on all others a TINT MASK (1 = painted/tinted, 0 = own colour: mortar, grout, bare wood under chipped paint)
 *   nrm:    rg = tangent normal, b = roughness, a = cavity
 */
import type * as THREE from 'three';
import type { TexSet } from '../core/structRender.ts';
import { type Baked, bakeLayers } from './texgen/bake.ts';
import { LAYERS } from './texgen/layers.ts';

const cache = new WeakMap<THREE.WebGLRenderer, Baked>();
/** Builds the set once per renderer; later calls return the same textures. */
export function buildTextures(renderer: THREE.WebGLRenderer): TexSet {
  let b = cache.get(renderer);
  if (!b) { const t0 = performance.now(); b = bakeLayers(renderer, LAYERS); cache.set(renderer, b); console.log(`[textures] ${LAYERS.length} layers in ${(performance.now() - t0).toFixed(0)} ms`); }
  return { albedo: b.albedo, nrm: b.nrm };
}
