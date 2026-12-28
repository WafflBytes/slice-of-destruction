/** Every free-standing thing of the town: trees, fences, street furniture, yard toys and the two special buildings. */
import type { Blueprint } from '../core/blueprint.ts';
import type { V3 } from '../core/math.ts';
import * as T from './prop/trees.ts';
import * as S from './prop/street.ts';
import * as G from './prop/yard.ts';
import { pizzeria } from './prop/pizzeria.ts';
import { gasstation } from './prop/gasstation.ts';

export { POWERPOLE_WIRES, STREET_SIGNS, streetSignVariant } from './prop/street.ts';

export interface PropModel {
  bp: Blueprint;
  /** choose one per instance */ palettes: number[][];
  /** blast radius m */ explosive?: number;
  water?: boolean;
  /** street light position */ lamp?: V3;
  /** small & many: draw instanced */ batch: boolean;
}
export type PropKind = 'oak'|'maple'|'birch'|'pine'|'bush'|'hedge'|'flowers'|'picket'|'privacy'|'lamppost'|'powerpole'|'hydrant'|'mailbox'|'bin'|'bbq'|'bench'|'swings'|'slide'|'trampoline'|'shed'|'gnome'|'flamingo'|'birdbath'|'patio'|'stopsign'|'streetsign'|'billboard'|'busstop'|'gazebo'|'doghouse'|'woodpile'|'pizzeria'|'gasstation'|'fountain';

const MAKE: Record<PropKind, [number, (v: number) => PropModel]> = {
  oak: [3, T.oak], maple: [3, T.maple], birch: [3, T.birch], pine: [3, T.pine], bush: [3, T.bush], hedge: [2, T.hedge], flowers: [3, T.flowers],
  picket: [2, S.picket], privacy: [2, S.privacy], lamppost: [2, S.lamppost], powerpole: [2, S.powerpole], hydrant: [1, S.hydrant], mailbox: [3, S.mailbox], bin: [2, S.bin],
  bbq: [2, G.bbq], bench: [2, S.bench], swings: [2, G.swings], slide: [1, G.slide], trampoline: [1, G.trampoline], shed: [1, G.shed], gnome: [3, G.gnome], flamingo: [2, G.flamingo], birdbath: [1, G.birdbath], patio: [2, G.patio],
  stopsign: [1, S.stopsign], streetsign: [S.STREET_SIGNS, S.streetsign], billboard: [2, S.billboard], busstop: [1, S.busstop], gazebo: [1, G.gazebo], doghouse: [1, G.doghouse], woodpile: [1, G.woodpile],
  pizzeria: [1, pizzeria], gasstation: [1, gasstation], fountain: [1, S.fountain],
};
export const PROP_KINDS = Object.keys(MAKE) as PropKind[];
export const PROP_VARIANTS = Object.fromEntries(PROP_KINDS.map(k => [k, MAKE[k][0]])) as Record<PropKind, number>;

const cache = new Map<string, PropModel>();
/** Deterministic; the same model object is returned for repeated calls. */
export function buildProp(kind: PropKind, variant: number): PropModel {
  const v = ((variant % PROP_VARIANTS[kind]) + PROP_VARIANTS[kind]) % PROP_VARIANTS[kind], key = kind + v; let m = cache.get(key);
  if (!m) cache.set(key, m = MAKE[kind][1](v)); return m;
}
