import { BoxGeometry, CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial } from '@iwsdk/core';
import { ENEMY_TANK } from '../sim/enemy-tanks.js';
import { ENEMY_GEAR } from '../sim/running-gear.js';
import { loft, type Section, shell } from './hull-shapes.js';
import { beam, mergeParts, type Part, shade } from './lowpoly.js';
import { runningGearParts } from './running-gear.js';

/**
 * An enemy tank (F3.3, docs/enemy-tanks.md): a generic late-war medium
 * tank (docs/ai-tank-tracks.md): a superstructure with bevelled edges over
 * its tracks (four pairs of small road wheels a side), a sloped nose
 * between them, a welded turret with faces sloping in, a cupola and a long
 * gun, in dark yellow. Low poly, vertex coloured. Its
 * own space: the ground at y = 0 under its middle, the front along +Z. The
 * hull and the turret are two meshes so the turret can traverse: the
 * turret's own space has its ring's middle at the origin, set on the hull
 * at TURRET_RING. Knocked out it is one mesh: scorched dark, the turret
 * knocked round on its ring and its gun drooping.
 */

const PAINT = 0x8a7f55;
const TRACK = 0x2a2826;
const WHEEL = 0x4a4535;
/** How much darker a wrecked tank is. */
const SCORCH = 0.4;

/**
 * The lower hull's cross-sections between the tracks, front to back, m: the
 * nose's edge, where its upper and lower plates meet the sides, the rear.
 */
const LOWER_HULL: Section[] = [
  { z: 3.02, bottom: 0.62, top: 0.9, half: ENEMY_GEAR.hullSide - 0.05, bevel: 0.02 },
  { z: 2.72, bottom: 0.35, top: 1.24, half: ENEMY_GEAR.hullSide, bevel: 0.05 },
  { z: -2.7, bottom: 0.35, top: 1.24, half: ENEMY_GEAR.hullSide, bevel: 0.05 },
  { z: -2.95, bottom: 0.5, top: 1.1, half: ENEMY_GEAR.hullSide - 0.05, bevel: 0.04 },
];
/** The superstructure over the tracks, front to back, m: its upright front plate, the deck's end, the sloped rear. */
const SUPERSTRUCTURE: Section[] = [
  { z: 1.9, bottom: 1.05, top: 1.66, half: 1.42, bevel: 0.05 },
  { z: -2.35, bottom: 1.05, top: 1.67, half: 1.45, bevel: 0.07 },
  { z: -2.8, bottom: 1.08, top: 1.42, half: 1.42, bevel: 0.05 },
];

/** The turret ring's middle on the hull, hull space, m. */
export const TURRET_RING = [0, 1.65, -0.3] as const;
/** The muzzle in the turret's own space, m: ENEMY_TANK.muzzleAhead ahead of the ring's middle, at ENEMY_TANK.muzzleHeight above the ground. */
export const TANK_MUZZLE = [0, ENEMY_TANK.muzzleHeight - TURRET_RING[1], ENEMY_TANK.muzzleAhead] as const;

/** The turret seen from above, its own space (x, z), going round: the front narrow at the mantlet, the sides angled in to it, m. */
const TURRET_PLAN: [number, number][] = [
  [0.55, 1.15],
  [-0.55, 1.15],
  [-0.9, 0.55],
  [-0.9, -0.95],
  [-0.6, -1.2],
  [0.6, -1.2],
  [0.9, -0.95],
  [0.9, 0.55],
];
/** The turret's sides: a short upright foot, then sloping in to the roof. */
const TURRET_RINGS = [
  { y: -0.04, inset: 0 },
  { y: 0.06, inset: 0 },
  { y: 0.62, inset: 0.13 },
  { y: 0.7, inset: 0.2 },
];

/** The hull's parts. */
export function enemyTankHullParts(wrecked = false): Part[] {
  const paint = wrecked ? shade(PAINT, SCORCH) : PAINT;
  const track = wrecked ? shade(TRACK, 0.8) : TRACK;
  const wheel = wrecked ? shade(WHEEL, SCORCH) : WHEEL;
  const parts: Part[] = [];
  // The tracks either side round their sprockets, road wheels, rollers and idlers (src/sim/running-gear.ts).
  parts.push(
    ...runningGearParts(ENEMY_GEAR, { track, shoe: shade(track, 1.45), wheel, rubber: shade(track, 0.85), steel: shade(wheel, 0.75) }),
  );
  // The lower hull between the tracks with its sloped nose plates, and the superstructure over the tracks, its top edges bevelled.
  parts.push({ geometry: loft(LOWER_HULL), color: shade(paint, 0.9) });
  parts.push({ geometry: loft(SUPERSTRUCTURE), color: paint });
  // The driver's visor and the hull gun's ball on the superstructure's front plate.
  parts.push({ geometry: new BoxGeometry(0.5, 0.14, 0.06), color: shade(paint, 0.55), position: [0.6, 1.47, SUPERSTRUCTURE[0].z + 0.02] });
  parts.push({ geometry: new BoxGeometry(0.2, 0.2, 0.08), color: shade(paint, 0.7), position: [-0.6, 1.4, SUPERSTRUCTURE[0].z + 0.03] });
  // The engine deck's grilles.
  parts.push({ geometry: new BoxGeometry(1.6, 0.04, 0.7), color: shade(paint, 0.6), position: [0, 1.685, -1.95] });
  return parts;
}

/** The turret's parts, in its own space (the ring's middle at the origin), its gun drooping by `droop` rad. */
export function enemyTankTurretParts(wrecked = false, droop = 0): Part[] {
  const paint = wrecked ? shade(PAINT, SCORCH) : PAINT;
  const parts: Part[] = [];
  // The welded turret, its faces sloping in to the roof, narrower at the front; its cupola, a little to the left at the back.
  parts.push({ geometry: shell(TURRET_PLAN, TURRET_RINGS), color: paint });
  const cupola = new CylinderGeometry(0.28, 0.32, 0.25, 10, 1);
  parts.push({ geometry: cupola, color: shade(paint, 0.85), position: [-0.4, 0.81, -0.6] });
  // The mantlet, bevelled, and the long gun with its muzzle brake.
  const y = TANK_MUZZLE[1];
  parts.push({
    geometry: loft([
      { z: 1.0, bottom: y - 0.25, top: y + 0.25, half: 0.36, bevel: 0.1 },
      { z: 1.45, bottom: y - 0.22, top: y + 0.22, half: 0.32, bevel: 0.09 },
    ]),
    color: shade(paint, 0.85),
  });
  const end = TANK_MUZZLE[2];
  const from = 1.43;
  parts.push(
    beam([0, y, from], [0, y - Math.sin(droop) * (end - from), from + Math.cos(droop) * (end - from)], 0.07, shade(paint, 0.8), 8),
  );
  parts.push({
    geometry: new BoxGeometry(0.2, 0.2, 0.3),
    color: shade(paint, 0.6),
    position: [0, y - Math.sin(droop) * (end - from - 0.12), from + Math.cos(droop) * (end - from - 0.12)],
    rotation: [droop, 0, 0],
  });
  return parts;
}

const material = new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });

/** Enemy tank `j`'s hull, its turret a child set on TURRET_RING (the system turns it). */
export function createEnemyTank(j: number): { hull: Mesh; turret: Mesh } {
  const hull = new Mesh(mergeParts(enemyTankHullParts()), material);
  hull.name = `Enemy Tank ${j + 1}`;
  const turret = new Mesh(mergeParts(enemyTankTurretParts()), material);
  turret.name = `Enemy Tank ${j + 1} Turret`;
  turret.position.set(TURRET_RING[0], TURRET_RING[1], TURRET_RING[2]);
  return { hull, turret };
}

/** The wreck's one geometry: scorched, its turret knocked round and askew on its ring, its gun drooping. */
function wreckGeometry() {
  const turret = mergeParts(enemyTankTurretParts(true, 0.2));
  const m = new Matrix4().makeRotationY(0.7);
  m.premultiply(new Matrix4().makeRotationZ(0.08));
  m.premultiply(new Matrix4().makeTranslation(TURRET_RING[0] + 0.15, TURRET_RING[1] + 0.08, TURRET_RING[2]));
  turret.applyMatrix4(m);
  return mergeParts([...enemyTankHullParts(true), { geometry: turret, color: 'own' }]);
}

/** Enemy tank `j` knocked out: one mesh, scorched, its turret knocked round and askew on its ring, its gun drooping. */
export function createEnemyTankWreck(j: number): Mesh {
  const mesh = new Mesh(wreckGeometry(), material);
  mesh.name = `Enemy Tank ${j + 1} Wreck`;
  return mesh;
}

/**
 * The AI fight's enemy tanks (F5.20): `max` hulls, turrets and wrecks drawn
 * instanced, the same model as createEnemyTank's (the system sets each
 * one's matrix and the counts): three draw calls however many.
 */
export function createEnemyTankMeshes(max: number): { hulls: InstancedMesh; turrets: InstancedMesh; wrecks: InstancedMesh } {
  const make = (geometry: ReturnType<typeof mergeParts>, name: string) => {
    const mesh = new InstancedMesh(geometry, material, max);
    mesh.name = name;
    mesh.count = 0;
    // Tanks spread over hundreds of metres and move: one bounding sphere round them all isn't worth keeping up.
    mesh.frustumCulled = false;
    return mesh;
  };
  return {
    hulls: make(mergeParts(enemyTankHullParts()), 'Enemy AI Tank Hulls'),
    turrets: make(mergeParts(enemyTankTurretParts()), 'Enemy AI Tank Turrets'),
    wrecks: make(wreckGeometry(), 'Enemy AI Tank Wrecks'),
  };
}
