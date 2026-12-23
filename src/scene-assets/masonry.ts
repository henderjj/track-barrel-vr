import { BoxGeometry, BufferAttribute, BufferGeometry, Vector3 } from '@iwsdk/core';
import type { Obstacle } from '../sim/maps/map-def.js';
import { groundHeight } from '../sim/terrain.js';
import { type Part, shade } from './lowpoly.js';
import { StonePattern } from './stone-pattern.js';

/**
 * Stone walls drawn as a Normandy farm's (docs/rustic-stone.md): coursed
 * rubble in lime mortar (the GPU draws the stones, StonePattern.rubble)
 * under a saddleback coping of dressed stones, and a square pier with a
 * pyramid cap at each free end, where a gateway or a gap opens. The
 * shapes the stone bridges are made of too (map-bridge.scene-asset.ts).
 */

/** Dressed stone: a coping, a pier's cap, a string course. */
export const COPING = 0xa49b8a;

/** A box without the faces named (BoxGeometry's order: +x, -x, +y, -y, +z, -z), where nothing ever sees them. */
export function openBox(width: number, height: number, depth: number, drop: readonly number[]): BufferGeometry {
  const box = new BoxGeometry(width, height, depth);
  const index = Array.from(box.index!.array);
  box.setIndex(index.filter((_, i) => !drop.includes(Math.floor(i / 6))));
  return box;
}
/** A box's faces to drop where it stands in the ground, where something sits on its top too, and where only its top is covered. */
export const NO_BOTTOM = [3] as const;
export const NO_TOP_OR_BOTTOM = [2, 3] as const;
export const NO_TOP = [2] as const;

type Corner = readonly [number, number, number];

/** Triangles from their corners, as a geometry. */
function triangles(list: readonly (readonly [Corner, Corner, Corner])[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(list.flat(2)), 3));
  return g;
}

/**
 * A saddleback coping's ridge along x: a prism `length` long, `width`
 * across its foot (y = 0) and `height` to its ridge; no foot (it sits on
 * the coping's course).
 */
export function ridge(length: number, width: number, height: number): BufferGeometry {
  const a = length / 2;
  const w = width / 2;
  return triangles([
    // The two slopes, facing +z and -z and up.
    [
      [-a, 0, w],
      [a, 0, w],
      [a, height, 0],
    ],
    [
      [-a, 0, w],
      [a, height, 0],
      [-a, height, 0],
    ],
    [
      [a, 0, -w],
      [-a, 0, -w],
      [-a, height, 0],
    ],
    [
      [a, 0, -w],
      [-a, height, 0],
      [a, height, 0],
    ],
    // The gable ends.
    [
      [a, 0, w],
      [a, 0, -w],
      [a, height, 0],
    ],
    [
      [-a, 0, -w],
      [-a, 0, w],
      [-a, height, 0],
    ],
  ]);
}

/** A square pyramid `2 * half` across its foot (y = 0, faced down too, where it overhangs) and `height` to its point. */
export function pyramid(half: number, height: number): BufferGeometry {
  const h = half;
  const top: Corner = [0, height, 0];
  return triangles([
    [[h, 0, h], [h, 0, -h], top],
    [[h, 0, -h], [-h, 0, -h], top],
    [[-h, 0, -h], [-h, 0, h], top],
    [[-h, 0, h], [h, 0, h], top],
    // The foot.
    [
      [h, 0, h],
      [-h, 0, h],
      [-h, 0, -h],
    ],
    [
      [h, 0, h],
      [-h, 0, -h],
      [h, 0, -h],
    ],
  ]);
}

const ab = new Vector3();
const ac = new Vector3();
const facing = new Vector3();

/**
 * Triangles through flat [x, y, z] corners, three a triangle, each turned
 * to face `towards` (a direction, or a point it faces away from with
 * `away`): flat faces of a shape built corner by corner.
 */
export function facing3(corners: number[], towards: readonly [number, number, number], away = false): BufferGeometry {
  const out = corners.slice();
  for (let t = 0; t < out.length; t += 9) {
    ab.set(out[t + 3] - out[t], out[t + 4] - out[t + 1], out[t + 5] - out[t + 2]);
    ac.set(out[t + 6] - out[t], out[t + 7] - out[t + 1], out[t + 8] - out[t + 2]);
    ab.cross(ac);
    if (away) facing.set(out[t] - towards[0], out[t + 1] - towards[1], out[t + 2] - towards[2]);
    else facing.set(...towards);
    if (ab.dot(facing) < 0) {
      // Swap the second and third corners.
      for (let k = 0; k < 3; k++) {
        const v = out[t + 3 + k];
        out[t + 3 + k] = out[t + 6 + k];
        out[t + 6 + k] = v;
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(out), 3));
  return g;
}

/**
 * A wall's coping: its course this tall over the wall's body, its ridge
 * this tall over that, this far proud of each face, and this much short
 * of each end, so where a wall's end meets another's face (a yard's
 * corner) the coping's end never lies in that face, m.
 */
export const COPE = { course: 0.06, ridge: 0.08, proud: 0.04, short: 0.02 } as const;
/** A wall's end pier: this far proud of each face, this much taller than the wall, its cap this tall and overhanging this much, m. */
export const PIER = { proud: 0.1, over: 0.22, cap: 0.16, overhang: 0.04, past: 0.04 } as const;

/** A shade from 0.92 to 1.08 seeded by a position, the same for every copy and every build. */
function seeded(x: number, z: number): number {
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return 0.92 + 0.16 * (h - Math.floor(h));
}

/**
 * Wall `o` standing at (x, z) (a copy of it in some tile), in `color`:
 * its body of coursed rubble from `base` (in the ground) to under its
 * coping, the coping's course and ridge to `o.height` over the ground at
 * its middle, and a pier at each end in `ends` ([-long end, +long end],
 * true where it stands free).
 */
export function wallParts(o: Obstacle, x: number, z: number, color: number, base: number, ends: readonly [boolean, boolean]): Part[] {
  const top = groundHeight(x, z) + o.height;
  const bodyTop = top - COPE.course - COPE.ridge;
  const alongX = o.hx >= o.hz;
  const long = alongX ? o.hx : o.hz;
  const half = alongX ? o.hz : o.hx;
  // Turned so the wall's length lies along its own x.
  const yaw = alongX ? o.yaw : o.yaw + Math.PI / 2;
  const coping = shade(COPING, seeded(o.x, o.z));
  const out: Part[] = [
    {
      geometry: openBox(2 * o.hx, bodyTop - base, 2 * o.hz, NO_TOP_OR_BOTTOM),
      color,
      position: [x, (bodyTop + base) / 2, z],
      rotation: [0, o.yaw, 0],
      pattern: StonePattern.rubble,
    },
    {
      geometry: openBox(2 * (long - COPE.short), COPE.course, 2 * (half + COPE.proud), NO_TOP_OR_BOTTOM),
      color: coping,
      position: [x, bodyTop + COPE.course / 2, z],
      rotation: [0, yaw, 0],
      pattern: StonePattern.coping,
    },
    {
      geometry: ridge(2 * (long - COPE.short), 2 * (half + COPE.proud), COPE.ridge),
      color: coping,
      position: [x, bodyTop + COPE.course, z],
      rotation: [0, yaw, 0],
      pattern: StonePattern.coping,
    },
  ];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const pierHalf = half + PIER.proud;
  for (let k = 0; k < 2; k++) {
    if (!ends[k]) continue;
    const sign = k === 0 ? -1 : 1;
    // Its outer face just past the wall's end, so the end never lies in it.
    const along = sign * (long + PIER.past - pierHalf);
    const px = x + along * c;
    const pz = z - along * s;
    const pierTop = top + PIER.over;
    const pierBase = Math.min(base, groundHeight(px, pz) - 0.3);
    const bodyHigh = pierTop - PIER.cap;
    out.push(
      {
        geometry: openBox(2 * pierHalf, bodyHigh - pierBase, 2 * pierHalf, NO_TOP_OR_BOTTOM),
        color,
        position: [px, (bodyHigh + pierBase) / 2, pz],
        rotation: [0, yaw, 0],
        pattern: StonePattern.rubble,
      },
      {
        geometry: pyramid(pierHalf + PIER.overhang, PIER.cap),
        color: coping,
        position: [px, bodyHigh, pz],
        rotation: [0, yaw, 0],
        pattern: StonePattern.coping,
      },
    );
  }
  return out;
}
