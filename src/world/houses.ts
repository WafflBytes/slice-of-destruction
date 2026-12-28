/** The houses of the town. Structure lives in house/shell.ts, floor plans in house/plans*.ts, furniture in furniture.ts. */
import type { Rng } from '../core/math.ts';
import type { HouseModel } from './house/common.ts';
import { brick, colonial, mediterranean, ranch } from './house/plans1.ts';
import { craftsman, modern, splitGable } from './house/plans2.ts';

export type { HouseModel, Room } from './house/common.ts';
const KINDS: (() => HouseModel)[] = [ranch, colonial, brick, mediterranean, craftsman, splitGable, modern];
export const HOUSE_KINDS: number = KINDS.length;
const cache = new Map<number, HouseModel>();
/** Deterministic; repeated calls return the same shared model. */
export function buildHouse(kind: number): HouseModel { const k = ((kind % HOUSE_KINDS) + HOUSE_KINDS) % HOUSE_KINDS; let m = cache.get(k); if (!m) cache.set(k, m = KINDS[k]()); return m; }

/** Exterior schemes: [walls, trim, roof, accent (door, shutters)]. */
const EXT: number[][][] = [
  /* ranch */ [[0xeadfc6, 0xf6f1e6, 0x6b6058, 0x2f5a58], [0xa9b59a, 0xf4efe2, 0x5b5852, 0x7c2f2a], [0x8ea6b8, 0xf7f4ec, 0x4f5358, 0x22384f], [0xd9b36c, 0xf8f1df, 0x6a5447, 0x4a5a3c]],
  /* colonial */ [[0xf3eee0, 0xffffff, 0x4c4a48, 0x20382f], [0xe3c98c, 0xfbf7ea, 0x54504c, 0x2a3440], [0x93a7ae, 0xf8f6ee, 0x45484c, 0x7a2a24], [0xb8bfa6, 0xf6f3e6, 0x5a534c, 0x33291f]],
  /* brick */ [[0xb5654a, 0xf0e8d8, 0x57504b, 0x274a42], [0x9c4f3f, 0xefe9dc, 0x46464a, 0x1f2f44], [0xc98f6a, 0xf4ecdc, 0x6a5a4e, 0x6a2a22]],
  /* mediterranean */ [[0xf0dfc0, 0xe7cfa6, 0xc26a42, 0x2f6a78], [0xe6b98c, 0xf3e2c4, 0xb8603c, 0x3c5a3a], [0xf4ece0, 0xe2cfb2, 0xbd6844, 0x2c5486], [0xe2a07a, 0xf2dfc2, 0xa95a3a, 0x35605c]],
  /* craftsman */ [[0x7d8a6a, 0xf0e6d0, 0x54483e, 0x9a5a34], [0x5f7480, 0xf2ead8, 0x4a4640, 0xa87a48], [0xb98a4e, 0xf3e7cc, 0x5c4a3e, 0x5a4632], [0x8c4a38, 0xefe2c8, 0x4c4640, 0xb08a5a]],
  /* split gable */ [[0x59636b, 0xf7f5f0, 0x3c3e42, 0x9aa4a8], [0xd8d2c4, 0xffffff, 0x5a5550, 0x7a6a58], [0x7b93a5, 0xf8f5ee, 0x4a4d52, 0xc4ccd0], [0xc9b895, 0xfbf6e8, 0x5e4c40, 0x8a5a40]],
  /* modern */ [[0xf3f0ea, 0xf3f0ea, 0x8f8a82, 0xc8632f], [0xdad6ce, 0xf0ece4, 0x7c7a76, 0x2f5a63], [0x6b6c6c, 0xeceae4, 0x86827a, 0xd9a43c], [0xe8dccb, 0xf2ebe0, 0x8a837a, 0x4a3a32]],
];
const WALLS_A = [0xe9dcc3, 0xd9cdb8, 0xc7cdb9, 0xe3cfae, 0xcfc6c0], WALLS_B = [0xb9c8cf, 0xd8c3c0, 0xb7c2a6, 0xe3d3a8, 0xc3bccf], WALLS_C = [0xe8c98a, 0xa9c0b4, 0xe6ddcb, 0xd99e76, 0x9fb7c4];
const FLOORS = [0xb98654, 0x8e5f3a, 0xc9a06c, 0x74492d], WOOD_D = [0x5e3b24, 0x4a2f20, 0x6f4a2c, 0x7d4a2a], WOOD_L = [0xc39a66, 0xb58450, 0xd0ac7c, 0xa8744a];
const SOFA = [0x5d6f63, 0x7b5a46, 0x43566b, 0x9a4a35, 0x6d6a66, 0xa58a68], SOFT = [0x9fb0b8, 0xd8ccb8, 0xb8a58f, 0x8d9a86, 0xb98f88], CAB = [0xf1ece0, 0x8ba39a, 0x4f6272, 0xd8cdb5, 0xb08050];

export function housePalette(kind: number, rng: Rng): number[] {
  const k = ((kind % HOUSE_KINDS) + HOUSE_KINDS) % HOUSE_KINDS; const e = rng.pick(EXT[k]);
  return [0xffffff, e[0], e[1], e[2], e[3], rng.pick(WALLS_A), rng.pick(WALLS_B), rng.pick(WALLS_C), 0xffd49a, rng.pick(FLOORS), rng.pick(SOFA), rng.pick(SOFT), rng.pick(WOOD_D), rng.pick(WOOD_L), rng.pick(CAB), 0x2b2a2a];
}
