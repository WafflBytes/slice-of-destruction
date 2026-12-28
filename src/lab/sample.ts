import { BlueprintBuilder } from '../core/blueprint.ts';
import { Mat, Tex } from '../core/materials.ts';
import { stage } from './stage.ts';
/** Reference usage of the builder: a tiny shed with a window, a gable roof and a loose table. */
export function sampleShed() {
  const b = new BlueprintBuilder('sample', 3); const W = 4, D = 3, H = 2.4, y0 = 0.12;
  b.addSlab({ x: 0, z: 0, w: W + 0.2, d: D + 0.2, h: y0, tex: Tex.Concrete });
  const skin = { mat: Mat.Wood, pattern: 'planks' as const, cell: [1.1, 0.2] as [number, number], t: 0.02, front: { tex: Tex.Siding, tint: 1 }, back: Tex.Plywood, edge: Tex.WoodRaw };
  const dry = { mat: Mat.Drywall, pattern: 'voronoi' as const, cell: 0.65, t: 0.015, front: { tex: Tex.Plaster, tint: 2 }, back: Tex.Gypsum, edge: Tex.Gypsum, interior: true };
  // front wall (+Z): outer skin faces +Z, so u = +X, v = +Y. Openings are measured from the panel corner.
  const holes = [{ x: 0.5, y: 0.9, w: 1.1, h: 1 }, { x: 2.5, y: 0, w: 0.9, h: 2.05 }];
  b.addPanel({ ...skin, o: [-W / 2, y0, D / 2 - 0.02], u: [1, 0, 0], v: [0, 1, 0], w: W, h: H, holes });
  b.addPanel({ ...dry, o: [W / 2, y0, D / 2 - 0.12 + 0.015], u: [-1, 0, 0], v: [0, 1, 0], w: W, h: H, holes: holes.map(h => ({ ...h, x: W - h.x - h.w })) });
  b.addGlass({ o: [-W / 2 + 0.5, y0 + 0.9, D / 2 - 0.07], u: [1, 0, 0], v: [0, 1, 0], w: 1.1, h: 1 });
  b.addPanel({ ...skin, o: [W / 2, y0, -D / 2 + 0.02], u: [-1, 0, 0], v: [0, 1, 0], w: W, h: H });
  b.addPanel({ ...skin, o: [W / 2 - 0.02, y0, D / 2 - 0.02], u: [0, 0, -1], v: [0, 1, 0], w: D - 0.04, h: H });
  b.addPanel({ ...skin, o: [-W / 2 + 0.02, y0, -D / 2 + 0.02], u: [0, 0, 1], v: [0, 1, 0], w: D - 0.04, h: H });
  const stud = { mat: Mat.Timber, w: 0.045, h: 0.09, face: Tex.WoodRaw, interior: true, parts: 2 };
  for (const z of [D / 2 - 0.065, -D / 2 + 0.065]) for (let x = -W / 2 + 0.05; x <= W / 2; x += 0.65) { if (z > 0 && holes.some(h => x + W / 2 > h.x - 0.02 && x + W / 2 < h.x + h.w + 0.02)) continue; b.addBeam({ ...stud, a: [x, y0, z], b: [x, y0 + H, z], up: [0, 0, 1] }); }
  for (const z of [D / 2 - 0.065, -D / 2 + 0.065]) b.addBeam({ ...stud, parts: 3, w: 0.09, h: 0.045, a: [-W / 2, y0 + H + 0.022, z], b: [W / 2, y0 + H + 0.022, z] });
  // gable roof, ridge along X
  const rise = 1.1, top = y0 + H + 0.045;
  for (let x = -W / 2 + 0.03; x <= W / 2; x += 0.97) { b.addBeam({ ...stud, a: [x, top + 0.045, -D / 2], b: [x, top + 0.045, D / 2], w: 0.045 }); for (const s of [-1, 1]) b.addBeam({ ...stud, a: [x, top + 0.09, s * D / 2], b: [x, top + rise, 0] }); }
  const L = Math.hypot(rise, D / 2) + 0.35, cy = rise / Math.hypot(rise, D / 2), cz = (D / 2) / Math.hypot(rise, D / 2);
  for (const s of [-1, 1]) b.addPanel({ mat: Mat.Shingle, pattern: 'voronoi', cell: 0.7, t: 0.03, front: { tex: Tex.Shingle, tint: 3 }, back: Tex.Plywood, edge: Tex.Plywood, o: [s > 0 ? -W / 2 - 0.2 : W / 2 + 0.2, top + rise + 0.05 - L * cy, s * L * cz], u: [s, 0, 0], v: [0, cy, -s * cz], w: W + 0.4, h: L });
  b.loose(() => { b.push([-0.6, y0, -0.4], 0.3); b.addBox({ mat: Mat.Wood, c: [0, 0.73, 0], s: [1.1, 0.04, 0.6], face: { tex: Tex.WoodFine, tint: 4 }, interior: true }); for (const x of [-0.5, 0.5]) for (const z of [-0.25, 0.25]) b.addBox({ mat: Mat.Wood, c: [x, 0.355, z], s: [0.05, 0.71, 0.05], face: { tex: Tex.WoodFine, tint: 4 }, interior: true }); b.pop(); });
  b.anchorBelow(y0); // last: also grounds the loose furniture standing on the slab
  b.value = 4000; return b.build();
}
export default (q: URLSearchParams) => { const s = stage(q); s.place(sampleShed(), [0xffffff, 0x7f9aa8, 0xeadfc8, 0x6a5a52, 0xb07a4a]); s.start(); };
