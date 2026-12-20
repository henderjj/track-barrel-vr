import { BoxGeometry, CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Shape, ShapeGeometry } from '@iwsdk/core';
import { ALLY_GEAR } from '../sim/running-gear.js';
import { loft, roundedPlan, type Section, shell } from './hull-shapes.js';
import { beam, mergeParts, type Part, shade } from './lowpoly.js';
import { runningGearParts } from './running-gear.js';

/**
 * An allied tank (F5.19, docs/allied-tanks.md): a low-poly M4A4 Sherman
 * like the crew's own, in olive drab with the Allied white star on each
 * side of the hull and turret, so it is told from the enemy's dark-yellow
 * angular-turreted tank at a glance: a sloped glacis, sponsons and decks
 * with bevelled edges, a rounded cast turret and mantlet, and the M4A4's
 * running gear (docs/ai-tank-tracks.md). Vertex coloured. Its own space: the ground
 * at y = 0 under its middle, the front along +Z. The hull and the turret
 * are two meshes so the turret can traverse: the turret's own space has
 * its ring's middle at the origin, set on the hull at ALLY_TURRET_RING.
 * Knocked out it is one mesh: scorched dark, the turret knocked askew and
 * its gun drooping.
 *
 * The allies are drawn instanced (createAllyTankMeshes): one mesh each for
 * every hull, every turret and every wreck, so a troop of any size costs
 * three draw calls.
 */

const PAINT = 0x4b5130;
const TRACK = 0x2a2826;
const WHEEL = 0x3c3f2a;
const STAR = 0xe8e4d6;
/** How much darker a wrecked tank is. */
const SCORCH = 0.4;
/** Stars stand this far proud of the plate they're painted on, m: more than the 8 mm two faces need out in the world. */
const PROUD = 0.012;

/** The hull's upper sides (the sponsons), m: half their width, their bottom and top. */
const SPONSON = { half: 1.31, bottom: 1.16, top: 1.78 } as const;
/**
 * The upper hull's cross-sections, front to back, m: the glacis's foot over
 * the nose, the glacis's top where the deck begins, the deck's end, and the
 * engine deck's rear edge over the rear plate.
 */
const UPPER_HULL: Section[] = [
  { z: 2.78, bottom: 1.0, top: 1.06, half: 1.22, bevel: 0.03 },
  { z: 1.5, bottom: SPONSON.bottom, top: SPONSON.top, half: SPONSON.half, bevel: 0.06 },
  { z: -2.45, bottom: SPONSON.bottom, top: SPONSON.top, half: SPONSON.half, bevel: 0.06 },
  { z: -2.88, bottom: 1.2, top: 1.56, half: SPONSON.half - 0.03, bevel: 0.05 },
];
/** The turret ring's middle on the hull, hull space, m. */
export const ALLY_TURRET_RING = [0, SPONSON.top, 0.2] as const;
/**
 * The cast turret: seen from above a rounded oblong `half` wide either side,
 * `front` ahead and `rear` behind its middle, which is `ahead` of the ring's;
 * its sides upright to `upright`, then leaning in and rounding over to its
 * flat roof at `height`, m.
 */
const TURRET = { half: 0.95, front: 0.9, rear: 1.1, ahead: -0.1, upright: 0.5, height: 0.76 } as const;
/** The muzzle in the turret's own space, m. */
export const ALLY_MUZZLE = [0, 0.36, 3.0] as const;

/** A five-pointed star of `radius`, flat, facing +Z. */
function star(radius: number): ShapeGeometry {
  const shape = new Shape();
  for (let k = 0; k < 10; k++) {
    const r = k % 2 === 0 ? radius : radius * 0.382;
    const a = (k * Math.PI) / 5;
    const x = Math.sin(a) * r;
    const y = Math.cos(a) * r;
    if (k === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new ShapeGeometry(shape);
}

/** The hull's parts. */
export function allyHullParts(wrecked = false): Part[] {
  const paint = wrecked ? shade(PAINT, SCORCH) : PAINT;
  const track = wrecked ? shade(TRACK, 0.8) : TRACK;
  const wheel = wrecked ? shade(WHEEL, SCORCH) : WHEEL;
  const parts: Part[] = [];
  // The tracks round their sprockets, three bogies' road wheels, return rollers and idlers (src/sim/running-gear.ts).
  parts.push(
    ...runningGearParts(ALLY_GEAR, { track, shoe: shade(track, 1.45), wheel, rubber: shade(track, 0.85), steel: shade(wheel, 0.75) }),
  );
  for (const side of [-1, 1]) {
    // The white star on the sponson's side.
    if (!wrecked) {
      const s = star(0.24);
      s.rotateY((side * Math.PI) / 2);
      parts.push({ geometry: s, color: STAR, position: [side * (SPONSON.half + PROUD), (SPONSON.bottom + SPONSON.top) / 2, 0.3] });
    }
  }
  // The lower hull between the tracks, from the rear plate to behind the nose, its top inside the upper hull.
  parts.push({ geometry: new BoxGeometry(2 * ALLY_GEAR.hullSide, 0.83, 5.2), color: shade(paint, 0.9), position: [0, 0.765, -0.15] });
  // The upper hull over the tracks: the glacis sloping up from over the nose to the deck, the sponsons' sides, the deck
  // and the engine deck sloping down to the rear, its top edges bevelled.
  parts.push({ geometry: loft(UPPER_HULL), color: paint });
  // The transmission's rounded cover on the nose, between the tracks (the sprockets turn either side), its ends just inside the lower hull's sides.
  const nose = new CylinderGeometry(0.38, 0.38, 2 * ALLY_GEAR.hullSide - 0.02, 12, 1);
  nose.rotateZ(Math.PI / 2);
  parts.push({ geometry: nose, color: shade(paint, 0.85), position: [0, 0.66, 2.56] });
  // The driver's hoods, and the engine deck's grilles.
  for (const x of [-0.55, 0.55])
    parts.push({ geometry: new BoxGeometry(0.5, 0.16, 0.5), color: shade(paint, 0.8), position: [x, 1.84, 1.3] });
  parts.push({ geometry: new BoxGeometry(2.0, 0.05, 1.05), color: shade(paint, 0.6), position: [0, 1.805, -1.83] });
  return parts;
}

/** The turret's parts, in its own space (the ring's middle at the origin), its gun drooping by `droop` rad. */
export function allyTurretParts(wrecked = false, droop = 0): Part[] {
  const paint = wrecked ? shade(PAINT, SCORCH) : PAINT;
  const parts: Part[] = [];
  // The cast turret: a rounded oblong, tucked in at its foot, upright, then rounding over to the roof.
  const plan = roundedPlan(TURRET.half, TURRET.front, TURRET.rear, 0.35, 0.5, 3).map(([x, z]): [number, number] => [x, z + TURRET.ahead]);
  const rings = [
    { y: 0, inset: 0.05 },
    { y: 0.08, inset: 0 },
    { y: TURRET.upright, inset: 0 },
    { y: 0.66, inset: 0.1 },
    { y: TURRET.height, inset: 0.28 },
  ];
  parts.push({ geometry: shell(plan, rings), color: paint });
  // The commander's cupola, a little left at the back.
  parts.push({
    geometry: new CylinderGeometry(0.3, 0.34, 0.15, 10, 1),
    color: shade(paint, 0.85),
    position: [-0.35, TURRET.height + 0.06, -0.45],
  });
  // The mantlet and the 75 mm.
  const y = ALLY_MUZZLE[1];
  // The rounded mantlet across the turret's front.
  const mantlet = new CylinderGeometry(0.25, 0.25, 0.9, 10, 1);
  mantlet.rotateZ(Math.PI / 2);
  parts.push({ geometry: mantlet, color: shade(paint, 0.85), position: [0, y, TURRET.front + TURRET.ahead + 0.02] });
  const end = ALLY_MUZZLE[2];
  const from = 1.08;
  parts.push(
    beam([0, y, from], [0, y - Math.sin(droop) * (end - from), from + Math.cos(droop) * (end - from)], 0.055, shade(paint, 0.8), 8),
  );
  if (!wrecked) {
    // White stars on the turret's upright sides.
    for (const side of [-1, 1]) {
      const s = star(0.2);
      s.rotateY((side * Math.PI) / 2);
      parts.push({ geometry: s, color: STAR, position: [side * (TURRET.half + PROUD), 0.3, TURRET.ahead] });
    }
  }
  return parts;
}

const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });

/** The knocked-out tank's one geometry: scorched, the turret knocked round and askew, its gun drooping. */
function wreckGeometry() {
  const turret = mergeParts(allyTurretParts(true, 0.22));
  const m = new Matrix4().makeRotationY(-0.6);
  m.premultiply(new Matrix4().makeRotationZ(-0.07));
  m.premultiply(new Matrix4().makeTranslation(ALLY_TURRET_RING[0] - 0.12, ALLY_TURRET_RING[1] + 0.07, ALLY_TURRET_RING[2]));
  turret.applyMatrix4(m);
  return mergeParts([...allyHullParts(true), { geometry: turret, color: 'own' }]);
}

/** One allied tank's hull, its turret a child set on ALLY_TURRET_RING (the z-fighting test turns it). */
export function createAllyTank(): { hull: Mesh; turret: Mesh } {
  const hull = new Mesh(mergeParts(allyHullParts()), material);
  hull.name = 'Ally Tank';
  const turret = new Mesh(mergeParts(allyTurretParts()), material);
  turret.name = 'Ally Tank Turret';
  turret.position.set(...ALLY_TURRET_RING);
  return { hull, turret };
}

/** One allied tank knocked out. */
export function createAllyTankWreck(): Mesh {
  const mesh = new Mesh(wreckGeometry(), material);
  mesh.name = 'Ally Tank Wreck';
  return mesh;
}

/** Every allied tank's hulls, turrets and wrecks, `max` of each, drawn instanced (the system sets each one's matrix and the counts). */
export function createAllyTankMeshes(max: number): { hulls: InstancedMesh; turrets: InstancedMesh; wrecks: InstancedMesh } {
  const make = (geometry: ReturnType<typeof mergeParts>, name: string) => {
    const mesh = new InstancedMesh(geometry, material, max);
    mesh.name = name;
    mesh.count = 0;
    // Tanks spread over hundreds of metres and move: one bounding sphere round them all isn't worth keeping up.
    mesh.frustumCulled = false;
    return mesh;
  };
  return {
    hulls: make(mergeParts(allyHullParts()), 'Ally Tank Hulls'),
    turrets: make(mergeParts(allyTurretParts()), 'Ally Tank Turrets'),
    wrecks: make(wreckGeometry(), 'Ally Tank Wrecks'),
  };
}
