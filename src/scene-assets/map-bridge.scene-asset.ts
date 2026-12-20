import { BoxGeometry, PlaneGeometry } from '@iwsdk/core';
import { MAP_BRIDGES, MAP_WATERS, PARAPET } from '../sim/map-bridges.js';
import type { MapBridge } from '../sim/maps/map-def.js';
import { groundHeight } from '../sim/terrain.js';
import type { Part } from './lowpoly.js';

/**
 * A map's own stone bridges and still water (F5.16, docs/escort-map.md;
 * src/sim/map-bridges.ts): each bridge a deck on a pier with a parapet
 * each side, and each water a flat sheet in the ground's hollow, cut into
 * pieces so each sits in one chunk of ground. The ground's model
 * (terrain.scene-asset.ts) merges them into its chunks.
 *
 * The parapets stand 20 cm past the deck's ends and down its sides to the
 * deck's underside, so the deck's faces never lie in a parapet's plane
 * facing the same way (docs/testing.md#z-fighting).
 */

const STONE = 0x8f877a;
const DECK = 0xa69c8a;
const WATER = 0x3f6e84;
/** The deck's thickness under its surface, m. */
const DECK_THICK = 0.8;
/** The water is cut in pieces about this long, m. */
const WATER_PIECE = 200;

/** Bridge `b`'s parts, each with the (x, z) to file it under. */
function bridgeParts(b: MapBridge): { part: Part; x: number; z: number }[] {
  const out: { part: Part; x: number; z: number }[] = [];
  const along = b.length;
  const width = 2 * b.half;
  const box = (alongSize: number, acrossSize: number, height: number, across: number, y: number, color: number) => {
    const geometry = b.alongZ ? new BoxGeometry(acrossSize, height, alongSize) : new BoxGeometry(alongSize, height, acrossSize);
    const x = b.alongZ ? b.x + across : b.x;
    const z = b.alongZ ? b.z : b.z + across;
    out.push({ part: { geometry, color, position: [x, y, z] }, x, z });
  };
  // The deck: its surface at the bridge's height.
  box(along, width, DECK_THICK, 0, b.y - DECK_THICK / 2, DECK);
  // The parapets, from the deck's underside to PARAPET.height over it.
  const parapetHeight = DECK_THICK + PARAPET.height;
  for (const side of [-1, 1])
    box(along + 0.4, PARAPET.thick, parapetHeight, side * (b.half + PARAPET.thick / 2), b.y - DECK_THICK + parapetHeight / 2, STONE);
  // The pier at its middle, from below the river's bed to the deck's underside, a little narrower than the deck.
  const bed = groundHeight(b.x, b.z) - 0.4;
  const top = b.y - DECK_THICK;
  if (top > bed) box(2.4, width - 0.6, top - bed, 0, (top + bed) / 2, STONE);
  return out;
}

/** The active map's bridges and water in pieces, each with the (x, z) to file it under. */
export function mapBridgeParts(): { part: Part; x: number; z: number }[] {
  const out: { part: Part; x: number; z: number }[] = [];
  for (const b of MAP_BRIDGES) out.push(...bridgeParts(b));
  for (const w of MAP_WATERS) {
    const width = w.east - w.west;
    const depth = w.south - w.north;
    const alongX = width >= depth;
    const length = alongX ? width : depth;
    const pieces = Math.max(1, Math.round(length / WATER_PIECE));
    for (let k = 0; k < pieces; k++) {
      const a = (length * k) / pieces;
      const size = length / pieces;
      const geometry = alongX ? new PlaneGeometry(size, depth) : new PlaneGeometry(width, size);
      // Facing up.
      geometry.rotateX(-Math.PI / 2);
      const x = alongX ? w.west + a + size / 2 : (w.west + w.east) / 2;
      const z = alongX ? (w.north + w.south) / 2 : w.north + a + size / 2;
      out.push({ part: { geometry, color: WATER, position: [x, w.y, z] }, x, z });
    }
  }
  return out;
}
