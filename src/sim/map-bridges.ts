/**
 * A map's own bridges and water (F5.16, docs/escort-map.md): the stone
 * bridges a map lists in `MapDef.bridges`, their decks the tracks ride on
 * (src/sim/course.ts driveHeight), the parapets that keep a tank on them,
 * and the still water (`MapWater`) of its rivers and ponds.
 *
 * Engine-free. World space as src/sim/terrain.ts: +X east, -Z north, m.
 */

import { activeMap, onMapChange } from './maps/active-map.js';
import { block, type MapBridge, type MapWater, type Obstacle } from './maps/map-def.js';
import { groundHeight } from './terrain.js';

/** The active map's bridges and water (none on one without). Live: they follow the map. */
export let MAP_BRIDGES: readonly MapBridge[] = activeMap().bridges ?? [];
export let MAP_WATERS: readonly MapWater[] = activeMap().waters ?? [];
onMapChange((map) => {
  MAP_BRIDGES = map.bridges ?? [];
  MAP_WATERS = map.waters ?? [];
});

/**
 * A bridge deck's height over the ground at its ends, m: a centimetre under
 * a map road's drawn surface (MAP_ROAD_LIFT, 4 cm), the least that keeps
 * the two from flickering (docs/testing.md#z-fighting), so the road runs
 * onto it with no step to see (8 cm before 2026-12-12 showed one). Not
 * 5 cm: a tank parked at the bridge has a face there.
 */
export const DECK_Y = 0.03;

/** A bridge's parapets: 0.4 m thick, standing this high over its deck, m. */
export const PARAPET = { thick: 0.4, height: 0.9 } as const;

/** (x, z) in bridge `b`'s own axes: [along, across], from its middle. */
function local(b: MapBridge, x: number, z: number, out: [number, number]): [number, number] {
  out[0] = b.alongZ ? z - b.z : x - b.x;
  out[1] = b.alongZ ? x - b.x : z - b.z;
  return out;
}
const p: [number, number] = [0, 0];

/** The height of a bridge's deck at (x, z), m, or -Infinity where no bridge's deck is. */
export function bridgeDeckHeight(x: number, z: number): number {
  let h = -Infinity;
  for (const b of MAP_BRIDGES) {
    local(b, x, z, p);
    if (Math.abs(p[0]) <= b.length / 2 && Math.abs(p[1]) <= b.half) h = Math.max(h, b.y);
  }
  return h;
}

/**
 * How far off each end of a bridge's deck its tracks start to rise onto it,
 * m: the deck stands a hair over the road (MapBridge.y), and the tracks
 * ride up that over this much rather than meeting a step (John's Two
 * Farms drive, 2026-12-12).
 */
export const DECK_APPROACH = 2;

/**
 * The height the tracks ride on at (x, z) because of a bridge, m: its deck
 * on it, easing from the ground up to the deck over DECK_APPROACH m off
 * each end, or -Infinity where no bridge is (src/sim/course.ts driveHeight).
 */
export function bridgeRideHeight(x: number, z: number): number {
  let h = -Infinity;
  for (const b of MAP_BRIDGES) {
    local(b, x, z, p);
    if (Math.abs(p[1]) > b.half) continue;
    const past = Math.abs(p[0]) - b.length / 2;
    if (past <= 0) h = Math.max(h, b.y);
    else if (past < DECK_APPROACH) h = Math.max(h, b.y * (1 - past / DECK_APPROACH));
  }
  return h;
}

/** Whether (x, z) is on a bridge's deck. */
export function onBridge(x: number, z: number): boolean {
  return bridgeDeckHeight(x, z) > -Infinity;
}

/**
 * Whether (x, z) is on a bridge's deck or on its line up to `reach` m off
 * either end: the way onto it, where the ends of its parapets are near but
 * not in the way (src/sim/nav-path.ts).
 */
export function onBridgeWay(x: number, z: number, reach: number): boolean {
  for (const b of MAP_BRIDGES) {
    local(b, x, z, p);
    if (Math.abs(p[0]) <= b.length / 2 + reach && Math.abs(p[1]) <= b.half) return true;
  }
  return false;
}

/**
 * On a bridge's deck or its way on (within `reach` m of an end), heading
 * along (fx, fz): the point `ahead` m on along the bridge and `keep` m to the
 * left of its middle line, into `out`, so two tanks meeting on it each keep
 * to their own side and pass (docs/tank-collisions.md). False off a bridge,
 * or heading straight across one.
 */
export function bridgeLane(
  x: number,
  z: number,
  fx: number,
  fz: number,
  reach: number,
  keep: number,
  ahead: number,
  out: [number, number],
): boolean {
  for (const b of MAP_BRIDGES) {
    local(b, x, z, p);
    if (Math.abs(p[0]) > b.length / 2 + reach || Math.abs(p[1]) > b.half) continue;
    const along = b.alongZ ? fz : fx;
    if (Math.abs(along) < 0.3) return false;
    const dir = along > 0 ? 1 : -1;
    // Left of the way along: (fz, -fx) turned onto the bridge's axes.
    const a = p[0] + dir * ahead;
    const across = b.alongZ ? dir * keep : -dir * keep;
    out[0] = b.alongZ ? b.x + across : b.x + a;
    out[1] = b.alongZ ? b.z + a : b.z + across;
    return true;
  }
  return false;
}

/**
 * A bridge's two parapets as obstacles the tank stops against (drawn with
 * the bridge, not by themselves): their inner faces at the deck's edges,
 * each `ground` m (the ground under its middle) plus enough to stand
 * PARAPET.height over the deck, so a sight line over the deck passes over
 * them only above that.
 */
export function parapets(b: MapBridge, ground: number): Obstacle[] {
  const half = PARAPET.thick / 2;
  const off = b.half + half;
  const height = b.y + PARAPET.height - ground;
  const len = b.length / 2;
  return b.alongZ
    ? [block('edge', b.x - off, b.z, half, len, 0, height), block('edge', b.x + off, b.z, half, len, 0, height)]
    : [block('edge', b.x, b.z - off, len, half, 0, height), block('edge', b.x, b.z + off, len, half, 0, height)];
}

/** The water's surface height at (x, z), m, or -Infinity where there is none. */
export function waterAt(x: number, z: number): number {
  let h = -Infinity;
  for (const w of MAP_WATERS) if (x >= w.west && x <= w.east && z >= w.north && z <= w.south) h = Math.max(h, w.y);
  return h;
}

/**
 * How a bridge's arches are laid (docs/rustic-stone.md): the river is
 * crossed by an odd number of segmental arches about `span` m wide on
 * piers `pier` m thick, the arcade reaching `onBank` m onto each bank past
 * the water's edge; the arches spring `under` m below the water and their
 * crowns stand `crownUnder` m below the deck, the arch ring `ring` m deep
 * over them, under the string course along the bridge's faces
 * (`course`, from `course.low` to `course.high` m below the deck). Only
 * how the bridge looks: the tank rides on its deck (bridgeRideHeight).
 */
export const ARCADE = {
  span: 5.5,
  pier: 1.2,
  onBank: 1.6,
  under: 0.4,
  crownUnder: 0.34,
  ring: 0.2,
  course: { low: 0.13, high: 0 },
} as const;

/** A bridge's arches: each [from, to] along it from its middle, m; the height they spring from and their crowns' (the arch's underside), m. */
export interface Arcade {
  arches: [number, number][];
  springing: number;
  crown: number;
}

/**
 * Bridge `b`'s arches over its water, or null where it has none under
 * it: from where the ground rises out of the water on its further bank,
 * plus ARCADE.onBank, to the same distance the other side of its middle.
 */
export function bridgeArcade(b: MapBridge): Arcade | null {
  const water = waterAt(b.x, b.z);
  if (water === -Infinity) return null;
  const at = (a: number) => (b.alongZ ? groundHeight(b.x, b.z + a) : groundHeight(b.x + a, b.z));
  let edge = 0;
  while (edge < b.length / 2 && (at(edge) < water || at(-edge) < water)) edge += 0.25;
  const half = Math.min(edge + ARCADE.onBank, b.length / 2 - 2);
  const n = 2 * Math.max(0, Math.round((2 * half) / ARCADE.span / 2 - 0.5)) + 1;
  const span = (2 * half - (n - 1) * ARCADE.pier) / n;
  const arches: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const from = -half + k * (span + ARCADE.pier);
    arches.push([from, from + span]);
  }
  return { arches, springing: water - ARCADE.under, crown: b.y - ARCADE.crownUnder };
}
