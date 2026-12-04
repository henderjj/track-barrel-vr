import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from '@iwsdk/core';
import { CTF } from '../sim/ctf.js';
import { mergeParts, type Part, shade } from './lowpoly.js';

/**
 * Capture the flag's flags (F5.22, docs/ctf.md): each farm's mast with its
 * team's flag, and the flag as it rides a carrier's aerial or stands where
 * it was dropped. Low poly, vertex coloured, one mesh each. Their own space:
 * the ground at y = 0 at the mast's foot.
 *
 * - The **mast**: a 6 m pole on a stone footing, a white ring of stones round
 *   it on the ground CTF.ring out, the ring a tank halts in to take the flag.
 * - The **flag** on the mast: a long swallow-tailed pennant in the team's
 *   colour near its top (hidden while the flag is away).
 * - The **pennant**: the same flag, smaller, on an aerial from a tank's hull
 *   top (a carrier's), or standing on its own (dropped).
 *
 * Each flag is a thin slab of one colour, so its two faces never flicker.
 */

/** Each team's colour: the crew's (south) blue, the other's red. */
export const TEAM_COLOURS: readonly number[] = [0x2b4fb8, 0xb8322b];
const POLE = 0x8a8a84;
const STONE = 0x9a968a;
const RING = 0xe6e2d6;

/** The mast's height, m, and where its flag flies: from its top down this far. */
export const MAST = { height: 6, flag: { length: 2.2, height: 1.2 } } as const;
/** A carrier's aerial: from its hull's top (this high above the ground), this tall, m; its pennant's size. */
export const AERIAL = { base: 1.9, height: 2.4, flag: { length: 1.2, height: 0.7 } } as const;
/** Where the aerial stands on a tank, its own space (+Z forward): the left rear of the hull. */
export const AERIAL_AT = [-0.85, 0, -1.7] as const;

/** A swallow-tailed flag `length` long and `height` high, `thick` m thick, its hoist along +Y at x = 0, flying along +X. */
function flagGeometry(length: number, height: number, thick: number): BufferGeometry {
  // The outline, hoist top, fly top, the swallow's notch, fly bottom, hoist bottom.
  const outline: [number, number][] = [
    [0, height],
    [length, height * 0.82],
    [length * 0.72, height / 2],
    [length, height * 0.18],
    [0, 0],
  ];
  const z = thick / 2;
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  // Front (+Z) and back (−Z) as a fan from the hoist's middle.
  const centre = [length * 0.3, height / 2];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    tri([centre[0], centre[1], z], [a[0], a[1], z], [b[0], b[1], z]);
    tri([centre[0], centre[1], -z], [b[0], b[1], -z], [a[0], a[1], -z]);
    // The edge between them.
    tri([a[0], a[1], z], [a[0], a[1], -z], [b[0], b[1], -z]);
    tri([a[0], a[1], z], [b[0], b[1], -z], [b[0], b[1], z]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The mast, its footing and the ring of stones, without the flag. */
export function mastParts(): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: new BoxGeometry(1.1, 0.5, 1.1), color: STONE, position: [0, 0.25, 0] });
  parts.push({ geometry: new CylinderGeometry(0.06, 0.09, MAST.height, 8, 1), color: POLE, position: [0, 0.5 + MAST.height / 2 - 0.25, 0] });
  // A ball on top.
  parts.push({ geometry: new CylinderGeometry(0.12, 0.12, 0.16, 8, 1), color: shade(POLE, 0.8), position: [0, 0.25 + MAST.height + 0.05, 0] });
  // The ring: low white stones, CTF.ring out.
  const stones = 24;
  for (let k = 0; k < stones; k++) {
    const a = (k / stones) * Math.PI * 2;
    parts.push({ geometry: new BoxGeometry(0.5, 0.16, 0.28), color: RING, position: [Math.sin(a) * CTF.ring, 0.08, Math.cos(a) * CTF.ring], rotation: [0, a, 0] });
  }
  return parts;
}

/** Team `team`'s flag on its mast, alone (its hoist just clear of the pole). */
export function mastFlagParts(team: number): Part[] {
  const top = 0.25 + MAST.height - 0.1;
  return [{ geometry: flagGeometry(MAST.flag.length, MAST.flag.height, 0.03), color: TEAM_COLOURS[team], position: [0.1, top - MAST.flag.height, 0] }];
}

/** Team `team`'s pennant on its aerial, in a tank's space (its foot on the ground, the aerial from the hull's top). */
export function pennantParts(team: number): Part[] {
  const top = AERIAL.base + AERIAL.height;
  return [
    { geometry: new CylinderGeometry(0.02, 0.03, AERIAL.height, 6, 1), color: POLE, position: [0, AERIAL.base + AERIAL.height / 2, 0] },
    { geometry: flagGeometry(AERIAL.flag.length, AERIAL.flag.height, 0.025), color: TEAM_COLOURS[team], position: [0.04, top - AERIAL.flag.height - 0.05, 0] },
  ];
}

/** A dropped flag: its pennant on a stake driven into the ground (the stake from the ground to the aerial's top). */
export function droppedParts(team: number): Part[] {
  const top = AERIAL.base + AERIAL.height;
  return [
    { geometry: new CylinderGeometry(0.03, 0.04, top, 6, 1), color: POLE, position: [0, top / 2, 0] },
    { geometry: flagGeometry(AERIAL.flag.length, AERIAL.flag.height, 0.025), color: TEAM_COLOURS[team], position: [0.05, top - AERIAL.flag.height - 0.05, 0] },
  ];
}

const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });

function make(parts: Part[], name: string): Mesh {
  const mesh = new Mesh(mergeParts(parts), material);
  mesh.name = name;
  return mesh;
}

export function createMast(team: number): Mesh {
  return make(mastParts(), `CTF Mast ${team}`);
}

export function createMastFlag(team: number): Mesh {
  return make(mastFlagParts(team), `CTF Mast Flag ${team}`);
}

export function createPennant(team: number): Mesh {
  return make(pennantParts(team), `CTF Pennant ${team}`);
}

export function createDroppedFlag(team: number): Mesh {
  return make(droppedParts(team), `CTF Dropped Flag ${team}`);
}
