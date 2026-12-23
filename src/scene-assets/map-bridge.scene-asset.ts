import { PlaneGeometry } from '@iwsdk/core';
import { ARCADE, bridgeArcade, MAP_BRIDGES, MAP_WATERS, PARAPET } from '../sim/map-bridges.js';
import type { MapBridge } from '../sim/maps/map-def.js';
import { groundHeight } from '../sim/terrain.js';
import { type Part, shade } from './lowpoly.js';
import { COPING, COPE, facing3, NO_TOP_OR_BOTTOM, openBox, pyramid, ridge } from './masonry.js';
import { StonePattern } from './stone-pattern.js';

/**
 * A map's own stone bridges and still water (F5.16, docs/escort-map.md;
 * src/sim/map-bridges.ts), drawn as an old Normandy road bridge
 * (docs/rustic-stone.md): segmental arches of dressed voussoirs over the
 * river on piers with pointed cutwaters, its faces of dressed blocks (the
 * GPU draws them, StonePattern.ashlar) under a string course at the deck,
 * and parapets with a saddleback coping ending in square piers with
 * pyramid caps; and each water a flat sheet in the ground's hollow, cut
 * into pieces so each sits in one chunk of ground. The ground's model
 * (terrain.scene-asset.ts) merges them into its chunks.
 *
 * The parapets' outer faces are the arches' faces carried up, the string
 * course standing proud over their join; the end piers stand 2 cm back
 * from the parapets' inner faces and 4 cm past the bridge's ends, so no
 * two faces lie in one plane facing the same way
 * (docs/testing.md#z-fighting).
 */

/** A bridge's dressed stone, its voussoirs (two shades in turn) and its deck. */
const STONE = 0x9c9381;
const VOUSSOIR = [0xaaa08c, 0x988f7c] as const;
/** A cutwater's cap: dressed, a little lighter than the faces. */
const CUTWATER_CAP = 0x9a917f;
const DECK = 0xa69c8a;
const WATER = 0x3f6e84;
/** How much darker an arch's underside is drawn: the sky's light hardly reaches it. */
const UNDER_ARCH = 0.55;
/** The deck's thickness under its surface, m: over the arches' crowns with their rings. */
const DECK_THICK = 0.3;
/** Each arch is drawn in this many pieces, a voussoir each. */
const VOUSSOIRS = 10;
/** A pier's cutwater: how far its point stands out from the bridge's face, and the heights under the deck where its sides end and its cap peaks, m. */
const CUTWATER = { nose: 0.9, top: 0.75, peak: 0.25 } as const;
/** The parapets' end piers: their side, how far past the bridge's end they stand and their height over the deck, and their caps' height, m. */
const END_PIER = { side: 0.7, past: 0.04, back: 0.02, height: 1.15, cap: 0.25, overhang: 0.05 } as const;
/** Faces of a box along the bridge (its x along it) that show: the rest are in the parapets, the end piers or under the road. */
const ONLY_TOP = [0, 1, 3, 4, 5] as const;
const ONLY_SIDES = [0, 1, 2, 3] as const;
const NO_ENDS = [0, 1] as const;
/** How far the string course stands proud of the faces, and how far back into the parapet it reaches, m. */
const COURSE_PROUD = 0.06;
const COURSE_BACK = 0.3;
/** The water is cut in pieces about this long, m. */
const WATER_PIECE = 200;

/** Bridge `b`'s parts, each with the (x, z) to file it under. */
function bridgeParts(b: MapBridge): { part: Part; x: number; z: number }[] {
  const out: { part: Part; x: number; z: number }[] = [];
  const along = b.length;
  /** The bridge's faces, either side of its middle line, m: the parapets' outer faces. */
  const face = b.half + PARAPET.thick;
  /** World [x, y, z] of a point `a` m along the bridge from its middle, `c` m across (+ to the +x or +z side), `y` up. */
  const at = (a: number, c: number, y: number): [number, number, number] => (b.alongZ ? [b.x + c, y, b.z + a] : [b.x + a, y, b.z + c]);
  /** A world direction from one along, across and up. */
  const dir = (a: number, c: number, y: number): [number, number, number] => (b.alongZ ? [c, y, a] : [a, y, c]);
  const yaw = b.alongZ ? Math.PI / 2 : 0;
  /** A box along the bridge (its x along it), centred `c` across and at height `y`. */
  const box = (
    a: number,
    c: number,
    y: number,
    sizeAlong: number,
    sizeAcross: number,
    height: number,
    drop: readonly number[],
    color: number,
    pattern: number,
  ) => {
    const [x, , z] = at(a, c, y);
    out.push({
      part: { geometry: openBox(sizeAlong, height, sizeAcross, drop), color, position: [x, y, z], rotation: [0, yaw, 0], pattern },
      x,
      z,
    });
  };
  /** Triangles from corners given as [along, across, up], three a triangle, turned to face `towards` ([along, across, up]). */
  const tris = (corners: number[][], towards: [number, number, number], color: number, pattern: number) => {
    const flat: number[] = [];
    let sa = 0;
    let sc = 0;
    for (const [a, c, y] of corners) {
      flat.push(...at(a, c, y));
      sa += a;
      sc += c;
    }
    const [x, , z] = at(sa / corners.length, sc / corners.length, 0);
    out.push({ part: { geometry: facing3(flat, dir(...towards)), color, pattern }, x, z });
  };

  // The deck: its surface at the bridge's height, the road across it (its sides are in the parapets, its ends under the road).
  box(0, 0, b.y - DECK_THICK / 2, along, 2 * b.half, DECK_THICK, ONLY_TOP, DECK, StonePattern.none);

  const courseLow = b.y - ARCADE.course.low;
  const courseHigh = b.y - ARCADE.course.high;
  const copeAt = b.y + PARAPET.height - COPE.course - COPE.ridge;
  for (const side of [-1, 1]) {
    const mid = side * (b.half + PARAPET.thick / 2);
    // The parapet, from behind the string course up to its coping.
    box(0, mid, (courseLow + copeAt) / 2, along, PARAPET.thick, copeAt - courseLow, ONLY_SIDES, STONE, StonePattern.ashlar);
    // Its coping: a course and a ridge.
    box(0, mid, copeAt + COPE.course / 2, along, PARAPET.thick + 2 * COPE.proud, COPE.course, ONLY_SIDES, COPING, StonePattern.coping);
    const [rx, ry, rz] = at(0, mid, copeAt + COPE.course);
    out.push({
      part: {
        geometry: ridge(along, PARAPET.thick + 2 * COPE.proud, COPE.ridge),
        color: COPING,
        position: [rx, ry, rz],
        rotation: [0, yaw, 0],
        pattern: StonePattern.coping,
      },
      x: rx,
      z: rz,
    });
    // The string course along the face, the length of the bridge, its ends in the end piers and its back in the parapet.
    const courseDepth = COURSE_BACK + COURSE_PROUD;
    box(
      0,
      side * (face + COURSE_PROUD - courseDepth / 2),
      (courseLow + courseHigh) / 2,
      along,
      courseDepth,
      courseHigh - courseLow,
      NO_ENDS,
      COPING,
      StonePattern.coping,
    );
    // A square pier with a pyramid cap at each end of the parapet.
    for (const end of [-1, 1]) {
      const pierA = end * (along / 2 + END_PIER.past - END_PIER.side / 2);
      const pierC = side * (b.half + END_PIER.back + END_PIER.side / 2);
      const [gx, , gz] = at(pierA, pierC, 0);
      const low = Math.min(b.y, groundHeight(gx, gz)) - 0.6;
      const high = b.y + END_PIER.height;
      box(pierA, pierC, (low + high) / 2, END_PIER.side, END_PIER.side, high - low, NO_TOP_OR_BOTTOM, STONE, StonePattern.ashlar);
      const [px, py, pz] = at(pierA, pierC, high);
      out.push({
        part: {
          geometry: pyramid(END_PIER.side / 2 + END_PIER.overhang, END_PIER.cap),
          color: COPING,
          position: [px, py, pz],
          rotation: [0, yaw, 0],
          pattern: StonePattern.coping,
        },
        x: px,
        z: pz,
      });
    }
  }

  const arcade = bridgeArcade(b);
  if (!arcade) {
    // No water under it: its faces down into the ground.
    for (const side of [-1, 1]) {
      const low = groundHeight(b.x, b.z) - 0.4;
      tris(
        [
          [-along / 2, side * face, low],
          [along / 2, side * face, low],
          [along / 2, side * face, courseLow],
          [-along / 2, side * face, low],
          [along / 2, side * face, courseLow],
          [-along / 2, side * face, courseLow],
        ],
        [0, side, 0],
        STONE,
        StonePattern.ashlar,
      );
    }
    return out;
  }

  const { arches, springing, crown } = arcade;
  const bed = groundHeight(b.x, b.z) - 0.4;
  const span = arches[0][1] - arches[0][0];
  const rise = crown - springing;
  // A segmental arch: a circle through both springings and the crown.
  const radius = (span * span) / 4 / (2 * rise) + rise / 2;
  const opening = Math.asin(span / 2 / radius);
  const centreY = crown - radius;
  /** Arch `k`'s intrados (r = radius) or extrados (r = radius + ring) point `i` of VOUSSOIRS: [along, up]. */
  const point = (k: number, i: number, r: number): [number, number] => {
    const t = -opening + (2 * opening * i) / VOUSSOIRS;
    const middle = (arches[k][0] + arches[k][1]) / 2;
    return [middle + r * Math.sin(t), centreY + r * Math.cos(t)];
  };
  const outer = radius + ARCADE.ring;
  for (let k = 0; k < arches.length; k++) {
    for (let i = 0; i < VOUSSOIRS; i++) {
      const [a0, y0] = point(k, i, radius);
      const [a1, y1] = point(k, i + 1, radius);
      const [e0, f0] = point(k, i, outer);
      const [e1, f1] = point(k, i + 1, outer);
      for (const side of [-1, 1]) {
        const c = side * face;
        // The voussoir, then the face over it up to the string course.
        tris(
          [
            [a0, c, y0],
            [a1, c, y1],
            [e1, c, f1],
            [a0, c, y0],
            [e1, c, f1],
            [e0, c, f0],
          ],
          [0, side, 0],
          VOUSSOIR[i % 2],
          StonePattern.none,
        );
        tris(
          [
            [e0, c, f0],
            [e1, c, f1],
            [e1, c, courseLow],
            [e0, c, f0],
            [e1, c, courseLow],
            [e0, c, courseLow],
          ],
          [0, side, 0],
          STONE,
          StonePattern.ashlar,
        );
      }
      // The arch's underside, across the bridge, facing in towards the circle's middle.
      const mid = (arches[k][0] + arches[k][1]) / 2;
      const towards: [number, number, number] = [mid - (a0 + a1) / 2, 0, centreY - (y0 + y1) / 2];
      tris(
        [
          [a0, -face, y0],
          [a1, -face, y1],
          [a1, face, y1],
          [a0, -face, y0],
          [a1, face, y1],
          [a0, face, y0],
        ],
        towards,
        shade(STONE, UNDER_ARCH),
        StonePattern.ashlar,
      );
    }
  }

  // Between the arches and at the bridge's ends, the faces from the springings up, the piers and their cutwaters below.
  const first = point(0, 0, outer);
  const lastK = arches.length - 1;
  for (const side of [-1, 1]) {
    const c = side * face;
    const n = (pts: [number, number][]) => pts.map(([a, y]) => [a, c, y]);
    // The ends: from the bridge's end to the first and last arches' springings, down into the bank.
    for (const end of [-1, 1]) {
      const spring = end < 0 ? arches[0][0] : arches[lastK][1];
      const [ea, ey] = end < 0 ? first : point(lastK, VOUSSOIRS, outer);
      const tip = (end * along) / 2;
      const low = springing - 0.4;
      tris(
        n([
          [tip, low],
          [spring, low],
          [spring, springing],
          [tip, low],
          [spring, springing],
          [ea, ey],
          [tip, low],
          [ea, ey],
          [tip, courseLow],
          [ea, ey],
          [ea, courseLow],
          [tip, courseLow],
        ]),
        [0, side, 0],
        STONE,
        StonePattern.ashlar,
      );
    }
    // Over each pier: from the springings either side up to the string course.
    for (let k = 0; k < lastK; k++) {
      const left = arches[k][1];
      const right = arches[k + 1][0];
      const [la, ly] = point(k, VOUSSOIRS, outer);
      const [ra, ry] = point(k + 1, 0, outer);
      tris(
        n([
          [left, springing],
          [right, springing],
          [ra, ry],
          [left, springing],
          [ra, ry],
          [la, ly],
          [la, ly],
          [ra, ry],
          [ra, courseLow],
          [la, ly],
          [ra, courseLow],
          [la, courseLow],
        ]),
        [0, side, 0],
        STONE,
        StonePattern.ashlar,
      );
    }
  }
  for (let k = 0; k < lastK; k++) {
    const left = arches[k][1];
    const right = arches[k + 1][0];
    const middle = (left + right) / 2;
    // The pier itself is all under the water, from the bed to the springings: only its cutwaters show.
    // A pointed cutwater on each face, with a sloping cap.
    const top = b.y - CUTWATER.top;
    const peak = b.y - CUTWATER.peak;
    for (const side of [-1, 1]) {
      const c = side * face;
      const nose = side * (face + CUTWATER.nose);
      tris(
        [
          [left, c, bed],
          [middle, nose, bed],
          [middle, nose, top],
          [left, c, bed],
          [middle, nose, top],
          [left, c, top],
        ],
        [-1, side * 0.7, 0],
        STONE,
        StonePattern.ashlar,
      );
      tris(
        [
          [middle, nose, bed],
          [right, c, bed],
          [right, c, top],
          [middle, nose, bed],
          [right, c, top],
          [middle, nose, top],
        ],
        [1, side * 0.7, 0],
        STONE,
        StonePattern.ashlar,
      );
      tris(
        [
          [left, c, top],
          [middle, nose, top],
          [middle, c, peak],
        ],
        [-0.5, side * 0.5, 1],
        CUTWATER_CAP,
        StonePattern.coping,
      );
      tris(
        [
          [middle, nose, top],
          [right, c, top],
          [middle, c, peak],
        ],
        [0.5, side * 0.5, 1],
        CUTWATER_CAP,
        StonePattern.coping,
      );
    }
  }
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
