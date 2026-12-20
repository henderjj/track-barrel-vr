import { BoxGeometry, CylinderGeometry, InstancedMesh, Mesh, MeshStandardMaterial, Shape, ShapeGeometry } from '@iwsdk/core';
import { beam, mergeParts, type Part, rng, shade } from './lowpoly.js';

/**
 * What is left of a tank once a replacement has taken its place in capture
 * the flag (docs/ctf.md, "Wrecks"): instead of a whole knocked-out tank
 * standing there for the rest of the match, a burnt patch of ground with
 * low scraps on it, none higher than the engine's burnt block: the hull's
 * floor broken in two, a length of thrown track, two road wheels, a bent
 * hatch in the team's paint and the gun's barrel. Seen from
 * a tank it reads as "something burnt here" without hiding anything behind
 * it. Vertex coloured, one mesh. Its own space: the ground at y = 0 under
 * its middle, the front (where the tank faced) along +Z.
 *
 * Drawn instanced (createTankRemainsMeshes): one mesh for each side's, so
 * however many there are they cost two draw calls.
 */

/** Each side's paint and running-gear colours, as their tanks' models (ally-tank / enemy-tank scene assets). */
const SIDES = [
  { paint: 0x4b5130, wheel: 0x3c3f2a },
  { paint: 0x8a7f55, wheel: 0x4a4535 },
] as const;
const SCORCH_GROUND = 0x1f1c18;
const BURNT = 0x2b2824;
const TRACK = 0x232120;
const RUST = 0x4e3626;
/** How much darker burnt paint is. */
const BURN = 0.4;

/** The remains stand no higher than this, m (a Sherman's hull top is 1.8 m). */
export const REMAINS_HEIGHT = 0.65;
/** The scorch's widest reach from the middle, m. */
export const REMAINS_REACH = 3.1;
/** The scorch lies this far above the ground, m: more than the 8 mm two faces need out in the world. */
const SCORCH_LIFT = 0.025;

/** The burnt patch: an uneven blot round the middle, longer than wide (the tank burnt where it stood). */
function scorch(): ShapeGeometry {
  const random = rng(5224);
  const shape = new Shape();
  const n = 14;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const r = 0.78 + random() * 0.22;
    const x = Math.sin(a) * 2.2 * r;
    const z = Math.cos(a) * REMAINS_REACH * r;
    if (k === 0) shape.moveTo(x, z);
    else shape.lineTo(x, z);
  }
  shape.closePath();
  const g = new ShapeGeometry(shape);
  // The shape is drawn in x, y; lay it flat, facing up, y becoming −z (so turn it to keep it longer front to back).
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A road wheel, `radius` m, as a disc `width` thick, its axle along y. */
function wheel(radius: number, width: number): CylinderGeometry {
  return new CylinderGeometry(radius, radius, width, 10, 1);
}

/** The remains' parts for side `team` (0 ours, 1 theirs). */
export function tankRemainsParts(team: 0 | 1): Part[] {
  const side = SIDES[team];
  const paint = shade(side.paint, BURN);
  const steel = shade(side.wheel, BURN);
  const parts: Part[] = [];
  parts.push({ geometry: scorch(), color: SCORCH_GROUND, position: [0, SCORCH_LIFT, 0] });
  // The hull's floor, burnt out and broken in two, sunk a little into the ground and skewed.
  parts.push({ geometry: new BoxGeometry(1.8, 0.26, 1.5), color: BURNT, position: [-0.15, 0.09, 0.95], rotation: [0.05, -0.1, 0.03] });
  parts.push({
    geometry: new BoxGeometry(1.9, 0.26, 1.7),
    color: shade(BURNT, 0.85),
    position: [0.05, 0.08, -0.95],
    rotation: [-0.03, 0.2, -0.05],
  });
  // The engine's burnt block on the rear piece.
  parts.push({ geometry: new BoxGeometry(0.8, 0.36, 0.85), color: RUST, position: [0.15, 0.36, -1.15], rotation: [0.06, 0.32, 0.04] });
  // A stump of the sponson wall still on the front piece's right edge.
  parts.push({ geometry: new BoxGeometry(0.07, 0.26, 1.2), color: paint, position: [0.72, 0.3, 0.9], rotation: [0, -0.1, -0.3] });
  // A thrown track lying flat beside it, bending away at the front.
  for (let k = 0; k < 11; k++) {
    const bend = Math.max(0, k - 6) * 0.09;
    const x = 1.45 + Math.max(0, k - 6) ** 2 * 0.03;
    parts.push({ geometry: new BoxGeometry(0.42, 0.07, 0.23), color: TRACK, position: [x, 0.07, -1.7 + k * 0.27], rotation: [0, bend, 0] });
  }
  // Two road wheels: one flat on the ground, one leaning on the rear piece's left side.
  parts.push({ geometry: wheel(0.26, 0.16), color: steel, position: [-1.45, 0.1, 1.55] });
  parts.push({ geometry: wheel(0.26, 0.16), color: steel, position: [-1.2, 0.28, -0.75], rotation: [0, 0, 0.95] });
  // A hatch blown off, bent, in the team's paint.
  parts.push({ geometry: new BoxGeometry(0.62, 0.05, 0.5), color: paint, position: [0.95, 0.09, 2.2], rotation: [0.14, 0.6, 0.1] });
  // A sheet of plate, rusting, on the left behind.
  parts.push({ geometry: new BoxGeometry(0.9, 0.04, 0.6), color: RUST, position: [-1.2, 0.08, -2.25], rotation: [-0.05, -0.4, 0.12] });
  // The gun's barrel, fallen across the front.
  parts.push(beam([-0.35, 0.11, 1.95], [-1.85, 0.1, 2.55], 0.06, steel, 8));
  return parts;
}

const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });

/** One side's remains as a mesh (the z-fighting test and the renders). */
export function createTankRemains(team: 0 | 1): Mesh {
  const mesh = new Mesh(mergeParts(tankRemainsParts(team)), material);
  mesh.name = team === 0 ? 'Ally Tank Remains' : 'Enemy Tank Remains';
  return mesh;
}

/** Every tank's remains, `max` of each side's, drawn instanced (the system sets each one's matrix and the counts). */
export function createTankRemainsMeshes(max: number): { ally: InstancedMesh; enemy: InstancedMesh } {
  const make = (team: 0 | 1) => {
    const mesh = new InstancedMesh(mergeParts(tankRemainsParts(team)), material, max);
    mesh.name = team === 0 ? 'Ally Tank Remains' : 'Enemy Tank Remains';
    mesh.count = 0;
    // Spread over the map: one bounding sphere round them all isn't worth keeping up.
    mesh.frustumCulled = false;
    return mesh;
  };
  return { ally: make(0), enemy: make(1) };
}
