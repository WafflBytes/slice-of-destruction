import * as THREE from 'three';
import { Tex } from './materials.ts';
import type { TexSet } from './structRender.ts';
/** Flat colours, only for labs that do not need the real textures. */
export function placeholderTextures(): TexSet {
  const N = 32, a = new Uint8Array(N * N * 4 * Tex.Count), b = new Uint8Array(N * N * 4 * Tex.Count);
  const col: Partial<Record<Tex, number>> = { [Tex.Brick]: 0xa8604a, [Tex.BrickCore]: 0x9a5038, [Tex.WoodRaw]: 0xd9b98a, [Tex.WoodFine]: 0xb98a5c, [Tex.WoodFloor]: 0xa9784c, [Tex.Plywood]: 0xc49f68, [Tex.Shingle]: 0x6b6763, [Tex.RoofTile]: 0xb5603c, [Tex.Screen]: 0x111318, [Tex.Rust]: 0x7a4a2c, [Tex.Bark]: 0x6a5442, [Tex.WoodRings]: 0xcaa574, [Tex.Insulation]: 0xe8a0a8, [Tex.Stone]: 0x8f8a80, [Tex.LeafBroad]: 0x5f8a3a, [Tex.LeafPine]: 0x3f6a3c, [Tex.LeafHedge]: 0x4f7a34, [Tex.Flower]: 0xd05a7a };
  for (let l = 0; l < Tex.Count; l++) for (let i = 0; i < N * N; i++) {
    const o = (l * N * N + i) * 4, c = col[l as Tex] ?? 0xe8e6e2, g = 1 - 0.08 * (((i % N) >> 3) + ((i / N) >> 3) & 1);
    a[o] = (c >> 16) * g; a[o + 1] = ((c >> 8) & 255) * g; a[o + 2] = (c & 255) * g; a[o + 3] = l >= Tex.LeafBroad ? (((i * 7919) % 100) < 60 ? 255 : 0) : 255; b[o] = b[o + 1] = 128; b[o + 2] = 190; b[o + 3] = 255;
  }
  const mk = (d: Uint8Array, srgb: boolean) => { const t = new THREE.DataArrayTexture(d, N, N, Tex.Count); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  return { albedo: mk(a, true), nrm: mk(b, false) };
}
