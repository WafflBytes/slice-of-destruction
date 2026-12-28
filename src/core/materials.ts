/**
 * Physical materials (Mat) decide how a piece breaks. Texture layers (Tex) decide how a face looks.
 * A drywall sheet is Mat.Drywall with a painted front face (Tex.Plaster) and raw gypsum on its broken edges (Tex.Gypsum).
 */
export enum Mat { Drywall, Wood, Timber, Brick, Concrete, Glass, Metal, Tile, Shingle, Fabric, Foliage, Ceramic, Plastic, Bark, Count }

export type ChipKind = 'plaster' | 'splinter' | 'brick' | 'concrete' | 'glass' | 'metal' | 'ceramic' | 'shingle' | 'fabric' | 'leaf' | 'plastic';
export type SoundKind = 'plaster' | 'wood' | 'timber' | 'brick' | 'glass' | 'metal' | 'ceramic' | 'soft' | 'leaf' | 'plastic';

export interface MatDef {
  name: string;
  density: number;     // kg/m3
  strength: number;    // bond capacity in N per m2 of contact area
  minCap: number;      // lowest capacity of any bond, N (nails, screws, glue)
  toughness: number;   // J per piece bond set, scaled by piece size; energy the rammer pays
  breakSpeed: number;  // m/s a car needs to break it outright
  brittle: number;     // 0..1 how readily clusters of it split on impact
  shatter: number;     // m/s impact speed at which a loose piece turns into chips; 0 = never
  friction: number; restitution: number;
  chip: ChipKind; sound: SoundKind;
  dust: number;        // 0..1 dust amount
  dustColor: [number, number, number];
}

const m = (d: Partial<MatDef> & { name: string }): MatDef => ({
  density: 600, strength: 2e5, minCap: 600, toughness: 100, breakSpeed: 2, brittle: 0.5, shatter: 0, friction: 0.7, restitution: 0.1,
  chip: 'splinter', sound: 'wood', dust: 0.3, dustColor: [0.7, 0.64, 0.55], ...d,
});

export const MATS: MatDef[] = [];
MATS[Mat.Drywall]  = m({ name: 'drywall', density: 720, strength: 1.2e5, minCap: 350, toughness: 45, breakSpeed: 1.2, brittle: 0.95, shatter: 9, chip: 'plaster', sound: 'plaster', dust: 1.0, dustColor: [0.88, 0.86, 0.82] });
MATS[Mat.Wood]     = m({ name: 'wood', density: 520, strength: 6e5, minCap: 1200, toughness: 110, breakSpeed: 1.8, brittle: 0.6, chip: 'splinter', sound: 'wood', dust: 0.3 });
MATS[Mat.Timber]   = m({ name: 'timber', density: 500, strength: 1.6e6, minCap: 5000, toughness: 320, breakSpeed: 2.8, brittle: 0.35, chip: 'splinter', sound: 'timber', dust: 0.25 });
MATS[Mat.Brick]    = m({ name: 'brick', density: 1800, strength: 3.5e5, minCap: 1800, toughness: 420, breakSpeed: 4.0, brittle: 0.8, chip: 'brick', sound: 'brick', dust: 0.9, dustColor: [0.62, 0.42, 0.33], friction: 0.8 });
MATS[Mat.Concrete] = m({ name: 'concrete', density: 2300, strength: 9e5, minCap: 6000, toughness: 1500, breakSpeed: 7.0, brittle: 0.6, chip: 'concrete', sound: 'brick', dust: 0.8, dustColor: [0.68, 0.67, 0.65], friction: 0.85 });
MATS[Mat.Glass]    = m({ name: 'glass', density: 2500, strength: 1e5, minCap: 300, toughness: 12, breakSpeed: 0.8, brittle: 1, shatter: 0.6, chip: 'glass', sound: 'glass', dust: 0, friction: 0.4 });
MATS[Mat.Metal]    = m({ name: 'metal', density: 1400, strength: 3e6, minCap: 7000, toughness: 600, breakSpeed: 3.5, brittle: 0.1, chip: 'metal', sound: 'metal', dust: 0, friction: 0.45, restitution: 0.2 });
MATS[Mat.Tile]     = m({ name: 'tile', density: 2000, strength: 2e5, minCap: 500, toughness: 60, breakSpeed: 1.8, brittle: 1, shatter: 5, chip: 'ceramic', sound: 'ceramic', dust: 0.4, dustColor: [0.8, 0.79, 0.77] });
MATS[Mat.Shingle]  = m({ name: 'shingle', density: 700, strength: 4e5, minCap: 900, toughness: 90, breakSpeed: 1.8, brittle: 0.6, chip: 'shingle', sound: 'wood', dust: 0.5, dustColor: [0.4, 0.38, 0.36] });
MATS[Mat.Fabric]   = m({ name: 'fabric', density: 90, strength: 5e5, minCap: 900, toughness: 60, breakSpeed: 2.5, brittle: 0.15, chip: 'fabric', sound: 'soft', dust: 0.15, friction: 0.9, restitution: 0.15 });
MATS[Mat.Foliage]  = m({ name: 'foliage', density: 14, strength: 2e5, minCap: 500, toughness: 8, breakSpeed: 1.5, brittle: 0.3, chip: 'leaf', sound: 'leaf', dust: 0, friction: 0.9, restitution: 0 });
MATS[Mat.Ceramic]  = m({ name: 'ceramic', density: 1500, strength: 4e5, minCap: 900, toughness: 90, breakSpeed: 2, brittle: 1, shatter: 6, chip: 'ceramic', sound: 'ceramic', dust: 0.2, dustColor: [0.9, 0.9, 0.9] });
MATS[Mat.Plastic]  = m({ name: 'plastic', density: 300, strength: 1e6, minCap: 1500, toughness: 50, breakSpeed: 2, brittle: 0.4, chip: 'plastic', sound: 'plastic', dust: 0, restitution: 0.3 });
MATS[Mat.Bark]     = m({ name: 'trunk', density: 600, strength: 2.2e6, minCap: 9000, toughness: 900, breakSpeed: 4.5, brittle: 0.15, chip: 'splinter', sound: 'timber', dust: 0.1, friction: 0.8 });

/**
 * Texture array layers. "tintable" layers are near-white and are multiplied by the palette colour of the face's tint slot;
 * tint slot 0 is always white.
 * scale = metres covered by one texture repeat (uv = metres / scale; the builder does this for you).
 */
export enum Tex {
  Plaster,        // smooth painted wall, slight roller texture (tintable)
  Gypsum,         // broken drywall core, chalky white with paper fibre
  Siding,         // horizontal clapboard paint, 1 repeat = 6 boards = 1.2 m (tintable)
  Brick,          // running bond brick with mortar, 1 repeat = 1.2 m (tintable, mortar stays grey)
  BrickCore,      // broken brick interior, rough
  WoodRaw,        // pale raw framing lumber / splintered ends
  WoodFine,       // finished furniture wood grain (tintable)
  WoodFloor,      // plank floorboards, 1 repeat = 1.6 m (tintable)
  Plywood,        // sheathing, chipboard/OSB flakes
  Shingle,        // asphalt roof shingles, 1 repeat = 1.6 m (tintable)
  RoofTile,       // clay barrel roof tiles (tintable)
  Tile,           // glazed square tiles with grout, 1 repeat = 0.8 m (tintable)
  Checker,        // black/white checker lino, 1 repeat = 0.8 m
  Carpet,         // carpet pile (tintable)
  Fabric,         // woven upholstery (tintable)
  Leather,        // leather/vinyl (tintable)
  Metal,          // painted sheet metal (tintable)
  Steel,          // brushed stainless / chrome
  Rust,           // rusted bare metal
  Concrete,       // cast concrete (tintable)
  Stone,          // rough fieldstone veneer
  Ceramic,        // smooth glossy ceramic (tintable)
  Plastic,        // matte plastic (tintable)
  Bark,           // tree bark, vertical
  WoodRings,      // cut tree trunk end rings
  Paper,          // cardboard/paper (tintable)
  Books,          // row of colourful book spines, 1 repeat = 0.8 m x 0.3 m
  Screen,         // black glossy screen (TV off)
  Insulation,     // pink fibreglass wool
  Wallpaper,      // patterned wallpaper (tintable)
  Stucco,         // rough exterior render (tintable)
  Painting,       // framed-art canvas, a few abstract colour fields; full image = 1 repeat (uv 0..1)
  PizzaSign,      // illustrated pizza-shop sign art, full image = 1 repeat (uv 0..1)
  Glow,           // plain white, rendered emissive (tint gives light colour)
  LeafBroad,      // FOLIAGE bucket: alpha-tested broadleaf cluster card, uv 0..1
  LeafPine,       // FOLIAGE bucket: alpha-tested conifer branch card, uv 0..1
  LeafHedge,      // FOLIAGE bucket: alpha-tested dense small-leaf card, uv 0..1
  Flower,         // FOLIAGE bucket: alpha-tested flowers card, uv 0..1
  Count,
}
export const TEX_SCALE: number[] = new Array(Tex.Count).fill(1);
TEX_SCALE[Tex.Siding] = 1.2; TEX_SCALE[Tex.Brick] = 1.2; TEX_SCALE[Tex.WoodFloor] = 1.6; TEX_SCALE[Tex.Shingle] = 1.6;
TEX_SCALE[Tex.RoofTile] = 1.6; TEX_SCALE[Tex.Tile] = 0.8; TEX_SCALE[Tex.Checker] = 0.8; TEX_SCALE[Tex.Books] = 0.8;
TEX_SCALE[Tex.Carpet] = 0.8; TEX_SCALE[Tex.Fabric] = 0.5; TEX_SCALE[Tex.Leather] = 0.6; TEX_SCALE[Tex.Concrete] = 2; TEX_SCALE[Tex.Stone] = 1.5;
TEX_SCALE[Tex.Plaster] = 1.5; TEX_SCALE[Tex.Stucco] = 1.5; TEX_SCALE[Tex.Plywood] = 1.2; TEX_SCALE[Tex.Wallpaper] = 0.8; TEX_SCALE[Tex.Bark] = 0.9;
