import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial } from '@iwsdk/core';
import { CTF } from '../sim/ctf.js';
import { DROP_MARK, FLAG_LOW, RING_MARK } from '../sim/ctf-zone.js';
import { mergeParts, type Part, shade } from './lowpoly.js';

/**
 * Capture the flag's flags (F5.22, docs/ctf.md): each farm's mast with its
 * team's flag, and the flag as it rides a carrier's aerial or stands where
 * it was dropped. Low poly, vertex coloured, one mesh each. Their own space:
 * the ground at y = 0 at the mast's foot.
 *
 * - The **mast**: a 6 m pole on a stone footing, a continuous whitewashed
 *   kerb round it on the ground CTF.ring out, the ring a tank halts in to
 *   take the flag, and eight small flags in the team's colour on white
 *   poles just outside it, so the ring reads from a seat (docs/ctf-zone.md).
 * - The **ring's fill**: the taker's colour painted over the kerb, a piece
 *   at a time as the flag is taken (drawn up to the take's progress).
 * - A **dropped flag's ring**: twelve small flags in its colour,
 *   CTF.reach round it, each stood on the ground where it is.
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
/** How far the flag on the mast comes down as it is taken: from where it flies to its foot FLAG_LOW above the mast's foot, m. */
export const MAST_FLAG_TRAVEL = 0.25 + MAST.height - 0.1 - MAST.flag.height - FLAG_LOW;
/** A carrier's aerial: from its hull's top (this high above the ground), this tall, m; its pennant's size. */
export const AERIAL = { base: 1.9, height: 2.4, flag: { length: 1.2, height: 0.7 } } as const;
/** How far a dropped flag's pennant comes down its stake as it is picked up or sent home: to half a metre off the ground, m. */
export const DROP_FLAG_TRAVEL = AERIAL.base + AERIAL.height - AERIAL.flag.height - 0.05 - 0.5;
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

/** The mast, its footing, the ring's kerb and its small flags in team `team`'s colour, without the flag. */
export function mastParts(team: number): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: new BoxGeometry(1.1, 0.5, 1.1), color: STONE, position: [0, 0.25, 0] });
  parts.push({
    geometry: new CylinderGeometry(0.06, 0.09, MAST.height, 8, 1),
    color: POLE,
    position: [0, 0.5 + MAST.height / 2 - 0.25, 0],
  });
  // A ball on top.
  parts.push({
    geometry: new CylinderGeometry(0.12, 0.12, 0.16, 8, 1),
    color: shade(POLE, 0.8),
    position: [0, 0.25 + MAST.height + 0.05, 0],
  });
  // The ring: a kerb of whitewashed stones all the way round, its middle CTF.ring out, its pieces meeting at their outer corners.
  const { width, height, pieces } = RING_MARK.kerb;
  const length = 2 * (CTF.ring + width / 2) * Math.tan(Math.PI / pieces);
  for (let k = 0; k < pieces; k++) {
    const a = ((k + 0.5) / pieces) * Math.PI * 2;
    parts.push({
      geometry: new BoxGeometry(length, height, width),
      color: RING,
      position: [Math.sin(a) * CTF.ring, height / 2, Math.cos(a) * CTF.ring],
      rotation: [0, a, 0],
    });
  }
  // Small flags just outside it in the team's colour.
  const F = RING_MARK.flags;
  const r = CTF.ring + width / 2 + F.out;
  for (let j = 0; j < F.count; j++) {
    const a = (j / F.count) * Math.PI * 2;
    parts.push(...markerFlag(Math.sin(a) * r, Math.cos(a) * r, a, F, TEAM_COLOURS[team]));
  }
  return parts;
}

/** A small marker flag standing at x, z: a white pole `height` tall, its flag in `colour` at the top flying along the ring (turned `a`, so it shows broadside from inside and outside). */
function markerFlag(
  x: number,
  z: number,
  a: number,
  m: { height: number; pole: number; length: number; depth: number },
  colour: number,
): Part[] {
  // Along the ring at x, z: the flag's fly from the pole.
  const along = m.pole + m.length / 2 - 0.005;
  const fx = x + Math.cos(a) * along;
  const fz = z - Math.sin(a) * along;
  return [
    { geometry: new CylinderGeometry(m.pole, m.pole, m.height, 6, 1), color: RING, position: [x, m.height / 2, z], rotation: [0, a, 0] },
    {
      geometry: new BoxGeometry(m.length, m.depth, 0.02),
      color: colour,
      position: [fx, m.height - 0.03 - m.depth / 2, fz],
      rotation: [0, a, 0],
    },
  ];
}

/** Vertices in one marker flag (pole and flag, unindexed). */
export const MARKER_FLAG_VERTICES = 72 + 36;

/** The ring's fill on team `ring`'s kerb, in the taking team's colour: a cap over each kerb piece's top and the top of its sides, piece 0 at +Z, on round towards +X. The system draws the first n pieces (FILL_PIECE_VERTICES each). */
export function ringFillParts(ring: number): Part[] {
  const { width, height, pieces } = RING_MARK.kerb;
  const F = RING_MARK.fill;
  const w = width + 2 * F.over;
  const thick = F.down + F.up;
  // Each cap a little longer than its kerb piece, so it covers that piece's ends where it meets the next.
  const length = 2 * (CTF.ring + w / 2) * Math.tan(Math.PI / pieces) + 2 * F.over;
  const parts: Part[] = [];
  for (let k = 0; k < pieces; k++) {
    const a = ((k + 0.5) / pieces) * Math.PI * 2;
    parts.push({
      geometry: new BoxGeometry(length, thick, w),
      color: TEAM_COLOURS[1 - ring],
      position: [Math.sin(a) * CTF.ring, height - F.down + thick / 2, Math.cos(a) * CTF.ring],
      rotation: [0, a, 0],
    });
  }
  return parts;
}

/** Vertices in each piece of the ring's fill (a box, unindexed). */
export const FILL_PIECE_VERTICES = 36;

/** A dropped flag's ring of small flags, CTF.reach round it, each at y = 0 (the system stands each on the ground). Flag k's vertices start at k times MARKER_FLAG_VERTICES. */
export function dropRingParts(team: number): Part[] {
  const parts: Part[] = [];
  for (let k = 0; k < DROP_MARK.count; k++) {
    const [x, z] = dropStakeAt(k);
    parts.push(...markerFlag(x, z, (k / DROP_MARK.count) * Math.PI * 2, DROP_MARK, TEAM_COLOURS[team]));
  }
  return parts;
}

/** Where marker flag k of a dropped flag's ring stands, round its middle, m. */
export function dropStakeAt(k: number): [number, number] {
  const a = (k / DROP_MARK.count) * Math.PI * 2;
  return [Math.sin(a) * CTF.reach, Math.cos(a) * CTF.reach];
}

/** Team `team`'s flag on its mast, alone (its hoist just clear of the pole). */
export function mastFlagParts(team: number): Part[] {
  const top = 0.25 + MAST.height - 0.1;
  return [
    {
      geometry: flagGeometry(MAST.flag.length, MAST.flag.height, 0.03),
      color: TEAM_COLOURS[team],
      position: [0.1, top - MAST.flag.height, 0],
    },
  ];
}

/** Team `team`'s pennant on its aerial, in a tank's space (its foot on the ground, the aerial from the hull's top). */
export function pennantParts(team: number): Part[] {
  const top = AERIAL.base + AERIAL.height;
  return [
    { geometry: new CylinderGeometry(0.02, 0.03, AERIAL.height, 6, 1), color: POLE, position: [0, AERIAL.base + AERIAL.height / 2, 0] },
    {
      geometry: flagGeometry(AERIAL.flag.length, AERIAL.flag.height, 0.025),
      color: TEAM_COLOURS[team],
      position: [0.04, top - AERIAL.flag.height - 0.05, 0],
    },
  ];
}

/** A dropped flag's stake, driven into the ground (from the ground to the aerial's top). */
export function droppedStakeParts(): Part[] {
  const top = AERIAL.base + AERIAL.height;
  return [{ geometry: new CylinderGeometry(0.03, 0.04, top, 6, 1), color: POLE, position: [0, top / 2, 0] }];
}

/** A dropped flag's pennant where it flies on its stake (it comes down the stake by DROP_FLAG_TRAVEL as it is picked up). */
export function droppedFlagParts(team: number): Part[] {
  const top = AERIAL.base + AERIAL.height;
  return [
    {
      geometry: flagGeometry(AERIAL.flag.length, AERIAL.flag.height, 0.025),
      color: TEAM_COLOURS[team],
      position: [0.05, top - AERIAL.flag.height - 0.05, 0],
    },
  ];
}

/** A dropped flag: its pennant on a stake. */
export function droppedParts(team: number): Part[] {
  return [...droppedStakeParts(), ...droppedFlagParts(team)];
}

const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });

function make(parts: Part[], name: string): Mesh {
  const mesh = new Mesh(mergeParts(parts), material);
  mesh.name = name;
  return mesh;
}

export function createMast(team: number): Mesh {
  return make(mastParts(team), `CTF Mast ${team}`);
}

/** Team `ring`'s ring's fill, all of it drawn (the system draws as much as the take has done). */
export function createRingFill(ring: number): Mesh {
  return make(ringFillParts(ring), `CTF Ring Fill ${ring}`);
}

/** Team `team`'s dropped flag's ring of stakes, at y = 0. */
export function createDropRing(team: number): Mesh {
  return make(dropRingParts(team), `CTF Drop Ring ${team}`);
}

export function createMastFlag(team: number): Mesh {
  return make(mastFlagParts(team), `CTF Mast Flag ${team}`);
}

export function createPennant(team: number): Mesh {
  return make(pennantParts(team), `CTF Pennant ${team}`);
}

/** A dropped flag: its pennant on its stake, together (for the flicker test), or `part` alone, as the system draws them. */
export function createDroppedFlag(team: number, part?: 'stake' | 'flag'): Mesh {
  const parts = part === 'stake' ? droppedStakeParts() : part === 'flag' ? droppedFlagParts(team) : droppedParts(team);
  return make(parts, `CTF Dropped ${part === 'stake' ? 'Stake' : 'Flag'} ${team}`);
}
