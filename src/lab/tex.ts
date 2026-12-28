import * as THREE from 'three';
import { BlueprintBuilder } from '../core/blueprint.ts';
import { Mat, Tex, TEX_SCALE } from '../core/materials.ts';
import { structUniforms } from '../core/structRender.ts';
import { buildTextures } from '../world/textures.ts';
import { stage } from './stage.ts';

/** Example palette colour per tintable layer, to judge them as they appear in the game. */
const TINT: Partial<Record<Tex, number>> = { [Tex.Plaster]: 0xd9c7a4, [Tex.Siding]: 0x8fa9b5, [Tex.Brick]: 0xa85a42, [Tex.WoodFine]: 0xa8703f, [Tex.WoodFloor]: 0xb07c48, [Tex.Shingle]: 0x6b625c, [Tex.RoofTile]: 0xc0673f, [Tex.Tile]: 0xbfd8d4, [Tex.Carpet]: 0x9a8f7c, [Tex.Fabric]: 0x4f6b7a, [Tex.Leather]: 0x6b3a24, [Tex.Metal]: 0x9c2f26, [Tex.Concrete]: 0xffffff, [Tex.Ceramic]: 0xf2efe8, [Tex.Plastic]: 0x2f6fa8, [Tex.Paper]: 0xc49a68, [Tex.Wallpaper]: 0xb9c4a0, [Tex.Stucco]: 0xe6cfa6 };
/** lab.html?m=tex : wall of all layers. &t=Brick (name or number) : one layer on a wall + box + sphere. &raw=1 : no tint. &flat=1 : unlit albedo grid. */
export default (q: URLSearchParams) => {
  const one = q.get('t'); if (!q.has('cam')) q.set('cam', one ? '1.2,1.5,3.1' : '0,5.2,14.5'); if (!q.has('tgt')) q.set('tgt', one ? '0.2,0.95,0' : '0,4.6,0');
  const s = stage(q); const set = buildTextures(s.r); s.sr.setTextures(set); (window as any).__tex = set; void structUniforms;
  const gl = s.r.getContext(), ex = gl.getExtension('WEBGL_debug_renderer_info'); if (ex) console.log('[lab] gpu ' + gl.getParameter(ex.UNMASKED_RENDERER_WEBGL));
  const tint = (t: Tex) => (q.has('raw') ? 0xffffff : TINT[t] ?? 0xffffff);
  if (one !== null) {
    const t = (isNaN(Number(one)) ? (Tex as any)[one] : Number(one)) as Tex; const fol = t >= Tex.LeafBroad && t <= Tex.Flower; const fit = [Tex.Books, Tex.Painting, Tex.PizzaSign].includes(t);
    const b = new BlueprintBuilder('tex' + t, 1);
    if (fol) { for (const [x, z, w] of [[0, 0, 1.6], [1.6, -0.6, 1], [-1.7, -1, 1.2]]) b.addMesh({ mat: Mat.Foliage, anchor: true, bucket: 'foliage', c: [x, w / 2 + 0.05, z], pos: [-w / 2, -w / 2, 0, w / 2, -w / 2, 0, w / 2, w / 2, 0, -w / 2, -w / 2, 0, w / 2, w / 2, 0, -w / 2, w / 2, 0], uv: [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], face: t }); }
    else { const w = t === Tex.PizzaSign ? 3.4 : t === Tex.Books ? 2.1 : 2.4, h = t === Tex.PizzaSign ? 1.42 : t === Tex.Books ? 0.8 : 1.8; b.addBox({ mat: Mat.Brick, c: [-0.3, h / 2 + 0.05, -0.6], s: [w, h, 0.2], face: { tex: t, tint: 1 }, fit }); if (!fit) { b.addBox({ mat: Mat.Brick, c: [0.75, 0.35, 0.35], s: [0.6, 0.6, 0.6], face: { tex: t, tint: 1 } }); sphere(b, t, [-0.45, 0.5, 0.35], 0.42); } }
    b.anchorBelow(0.1); s.place(b.build(), [0xffffff, tint(t)]);
  } else {
    const nx = 10; for (let t = 0; t < Tex.Count; t++) { const b = new BlueprintBuilder('t' + t, 1), fol = t >= Tex.LeafBroad; const x = (t % nx - (nx - 1) / 2) * 1.9, y = 8 - Math.floor(t / nx) * 2.2; const fit = [Tex.Books, Tex.Painting, Tex.PizzaSign].includes(t);
      if (fol) b.addMesh({ mat: Mat.Foliage, anchor: true, bucket: 'foliage', c: [x, y, 0], pos: [-0.8, -0.8, 0, 0.8, -0.8, 0, 0.8, 0.8, 0, -0.8, -0.8, 0, 0.8, 0.8, 0, -0.8, 0.8, 0], uv: [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], face: t }); else b.addBox({ mat: Mat.Brick, anchor: true, c: [x, y, 0], s: [1.6, 1.6, 0.2], face: { tex: t, tint: 1 }, fit });
      s.place(b.build(), [0xffffff, tint(t)]); }
  }
  if (q.has('far')) { const b = new BlueprintBuilder('far', 1); const w = 1.6; for (let i = 0; i < 7; i++) for (let k = 0; k < 4; k++) b.addMesh({ mat: Mat.Foliage, anchor: true, bucket: 'foliage', c: [-3 + k * 2 + i * 1.5 * (k - 1.5), 1, -i * i * 4], pos: [-w / 2, -w / 2, 0, w / 2, -w / 2, 0, w / 2, w / 2, 0, -w / 2, -w / 2, 0, w / 2, w / 2, 0, -w / 2, w / 2, 0], uv: [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], face: Tex.LeafBroad + k }); s.place(b.build(), [0xffffff]); }
  s.start();
};
function sphere(b: BlueprintBuilder, t: Tex, c: [number, number, number], r: number) {
  const pos: number[] = [], nrm: number[] = [], uv: number[] = [], U = 40, V = 24, sc = TEX_SCALE[t]; const P = (i: number, j: number) => { const a = i / U * Math.PI * 2, e = j / V * Math.PI - Math.PI / 2; const n = [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]; pos.push(n[0] * r, n[1] * r, n[2] * r); nrm.push(...n); uv.push(a * r / sc, e * r / sc); };
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { P(i, j); P(i + 1, j); P(i + 1, j + 1); P(i, j); P(i + 1, j + 1); P(i, j + 1); }
  b.addMesh({ mat: Mat.Brick, c, pos, nrm, uv, face: { tex: t, tint: 1 } });
}
