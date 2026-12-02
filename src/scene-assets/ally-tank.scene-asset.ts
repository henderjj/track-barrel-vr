import { BoxGeometry, CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Shape, ShapeGeometry } from '@iwsdk/core';
import { ALLY_GEAR } from '../sim/running-gear.js';
import { beam, mergeParts, type Part, shade } from './lowpoly.js';
import { runningGearParts } from './running-gear.js';

/**
 * An allied tank (F5.19, docs/allied-tanks.md): a low-poly M4A4 Sherman
 * like the crew's own, in olive drab with the Allied white star on each
 * side of the hull and turret, so it is told from the enemy's dark-yellow
 * box-turreted tank at a glance. Vertex coloured. Its own space: the ground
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
/** The turret ring's middle on the hull, hull space, m. */
export const ALLY_TURRET_RING = [0, SPONSON.top, 0.2] as const;
/** The turret: its radius (eight flat sides, one facing each way) and height, m. */
const TURRET = { radius: 1.0, height: 0.78 } as const;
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
  parts.push(...runningGearParts(ALLY_GEAR, { track, shoe: shade(track, 1.45), wheel, rubber: shade(track, 0.85), steel: shade(wheel, 0.75) }));
  for (const side of [-1, 1]) {
    // The white star on the sponson's side.
    if (!wrecked) {
      const s = star(0.26);
      s.rotateY((side * Math.PI) / 2);
      parts.push({ geometry: s, color: STAR, position: [side * (SPONSON.half + PROUD), (SPONSON.bottom + SPONSON.top) / 2, 0.3] });
    }
  }
  // The lower hull between the tracks, the sponsons over them, the sloped glacis and the rounded transmission nose.
  parts.push({ geometry: new BoxGeometry(1.6, 0.8, 5.5), color: shade(paint, 0.9), position: [0, 0.75, 0] });
  parts.push({ geometry: new BoxGeometry(2 * SPONSON.half, SPONSON.top - SPONSON.bottom, 4.4), color: paint, position: [0, (SPONSON.bottom + SPONSON.top) / 2, -0.5] });
  // The glacis: its middle down to the nose between the tracks, its sides over the tracks stopping short of their top run.
  const inside = ALLY_GEAR.track.x - ALLY_GEAR.track.width / 2;
  parts.push({ geometry: new BoxGeometry(2 * inside, 0.08, 1.55), color: paint, position: [0, 1.36, 2.18], rotation: [1.0, 0, 0] });
  for (const side of [-1, 1]) {
    // 1.2 m of its 1.55 m, from its top: its foot 1.0 m up, over the track at the sprocket.
    const cut = 0.35;
    const along = [Math.cos(1.0), -Math.sin(1.0)];
    const [dz, dy] = [along[0] * (-cut / 2), along[1] * (-cut / 2)];
    parts.push({ geometry: new BoxGeometry(1.25 - inside + 0.01, 0.08, 1.55 - cut), color: paint, position: [side * (1.25 + inside - 0.01) / 2, 1.36 + dy, 2.18 + dz], rotation: [1.0, 0, 0] });
  }
  // Between the tracks, its ends just inside the lower hull's sides: the sprockets turn either side of it.
  const nose = new CylinderGeometry(0.42, 0.42, 2 * ALLY_GEAR.hullSide - 0.02, 8, 1);
  nose.rotateZ(Math.PI / 2);
  parts.push({ geometry: nose, color: shade(paint, 0.85), position: [0, 0.72, 2.6] });
  // The driver's hoods, and the engine deck's grilles at the back.
  for (const x of [-0.55, 0.55]) parts.push({ geometry: new BoxGeometry(0.5, 0.16, 0.5), color: shade(paint, 0.8), position: [x, 1.84, 1.35] });
  parts.push({ geometry: new BoxGeometry(2.0, 0.05, 1.5), color: shade(paint, 0.6), position: [0, 1.805, -2.0] });
  return parts;
}

/** The turret's parts, in its own space (the ring's middle at the origin), its gun drooping by `droop` rad. */
export function allyTurretParts(wrecked = false, droop = 0): Part[] {
  const paint = wrecked ? shade(PAINT, SCORCH) : PAINT;
  const parts: Part[] = [];
  // The cast turret as eight flat sides, one square to each side and the front.
  const body = new CylinderGeometry(TURRET.radius, TURRET.radius, TURRET.height, 8, 1);
  body.rotateY(Math.PI / 8);
  parts.push({ geometry: body, color: paint, position: [0, TURRET.height / 2, -0.1] });
  // The commander's cupola, a little left at the back.
  parts.push({ geometry: new CylinderGeometry(0.33, 0.35, 0.14, 8, 1), color: shade(paint, 0.85), position: [-0.35, TURRET.height + 0.07, -0.45] });
  // The mantlet and the 75 mm.
  const y = ALLY_MUZZLE[1];
  parts.push({ geometry: new BoxGeometry(0.9, 0.48, 0.3), color: shade(paint, 0.85), position: [0, y, 0.95] });
  const end = ALLY_MUZZLE[2];
  const from = 1.08;
  parts.push(beam([0, y, from], [0, y - Math.sin(droop) * (end - from), from + Math.cos(droop) * (end - from)], 0.055, shade(paint, 0.8), 8));
  if (!wrecked) {
    // White stars on the turret's sides.
    const apothem = TURRET.radius * Math.cos(Math.PI / 8);
    for (const side of [-1, 1]) {
      const s = star(0.24);
      s.rotateY((side * Math.PI) / 2);
      parts.push({ geometry: s, color: STAR, position: [side * (apothem + PROUD), TURRET.height / 2, -0.1] });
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
