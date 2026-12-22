import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  MeshBasicMaterial,
  SphereGeometry,
  ExtrudeGeometry,
  Mesh,
  MeshStandardMaterial,
  Path,
  Shape,
  TorusGeometry,
  Vector2,
  type Vector3,
} from '@iwsdk/core';
import { createDriverSeat, driverSeatBaseParts, seatShellParts } from './convoy-seat.scene-asset.js';
import { driverStationParts } from './driver-station.scene-asset.js';
import { beam, mergeParts, type Part } from './lowpoly.js';
import { DRIVER_HATCH_ROUND, GLACIS, GUN, HULL, SEATS, TURRET, TURRET_RING, VISION_SLIT } from '../sim/cabin.js';
import { GLACIS_OUTSIDE, HULL_REAR, SPONSON, TURRET_INSIDE_ROUNDING } from '../sim/exterior.js';
import { hullOutsideParts, mantletParts, turretShellParts } from './exterior.scene-asset.js';
import { ELEVATING_GEAR, MANTLET_DEPTH, mountToTurret, POWER_GRIP, STATION, type StationMount, TRUNNION } from '../sim/turret.js';
import { DOME_LAMPS } from '../sim/interior.js';
import { LID_ASIDE } from '../sim/convoy-seat.js';
import { GUNNER_HATCH_ROUND, GUNNER_LID_HINGE } from '../sim/hatches.js';
import { binParts, BREECH_BORE, BREECH_CHAMFER, breechFittings, rackParts } from './loading.scene-asset.js';
import { turretDialParts } from './turret-dial.scene-asset.js';
import { compassCaseParts } from './compass.scene-asset.js';
import { mapClipParts } from './map-case.scene-asset.js';
import { DRIVER_COMPASS, GUNNER_COMPASS } from '../sim/compass.js';
import { firingLampParts, lampRepeaterParts } from './firing-lamp.scene-asset.js';
import { litInside, unbaked } from './cabin-light.js';
import { interiorFinish } from './finish.js';
import { cradleFittingParts, driveTrainParts, hullAmmoParts, recoilRodParts, turretFittingParts } from './interior-fittings.js';

/**
 * The tank, seen from inside: the hull with the driver's seat, and the
 * turret with its basket, the gunner's seat, the breech and the gun. The
 * ground it drives on is src/scene-assets/terrain.scene-asset.ts. Sizes come from
 * src/sim/cabin.ts, so the systems and tests use the same numbers.
 *
 * Hull space: hull floor at y = 0, the front towards -Z. The turret is its
 * own mesh in turret space (origin at the ring's centre), so it can turn,
 * and the gun its own again inside it, so it can elevate (F1.8); the seats' moving controls come as their own meshes too (the driver's from DriverStationSystem, F1.5).
 * Each is merged into one draw call, vertex-coloured and flat-shaded.
 *
 * Plates are painted on the outside and ivory inside, as the real tanks'
 * crew compartments were, so the inside reads light even with the hatches
 * shut.
 */

const PAINT = 0x8f8a5c;
const PAINT_DARK = 0x6f6b47;
const IVORY = 0xe6dcc0;
/** A rib or casting on an ivory plate, a shade darker so it reads. */
const IVORY_SHADE = 0xcfc5a8;
const FLOOR = 0x55534c;
const BASKET = 0x6a6860;
const STEEL = 0x3c3d3f;
const STEEL_LIGHT = 0x5b5d60;
const LEATHER = 0x5a3d26;
const RUBBER = 0x1e1e1e;

type Vec3 = readonly [number, number, number];

function box(size: Vec3, position: Vec3, color: number): Part {
  return { geometry: new BoxGeometry(...size), color, position };
}

/**
 * A plate painted on the outside and ivory on the face that looks into the
 * cabin: each of the box's faces is ivory when it faces `inside` (a point
 * in the cabin), painted otherwise.
 */
function plate(size: Vec3, position: Vec3, inside: Vec3): Part {
  const half = [size[0] / 2, size[1] / 2, size[2] / 2];
  return {
    geometry: new BoxGeometry(...size),
    position,
    color: (_tri: number, c: Vector3) => {
      // The face's axis is the one along which the triangle sits at the box's surface.
      const d = [c.x - position[0], c.y - position[1], c.z - position[2]];
      let axis = 0;
      let best = 0;
      for (let i = 0; i < 3; i++) {
        const k = Math.abs(d[i]) / half[i];
        if (k > best) {
          best = k;
          axis = i;
        }
      }
      return d[axis] * (inside[axis] - position[axis]) > 0 && Math.abs(inside[axis] - position[axis]) > half[axis] ? IVORY : PAINT;
    },
  };
}

/**
 * A flat plate with holes, from an outline in the XZ plane (x, z points),
 * `thickness` thick with its top at `top`: ivory underneath, painted on
 * top and round its edges.
 */
function roof(outline: Shape, top: number, thickness: number): Part {
  // The shape's y becomes z; extruding along +z then turning about X puts the plate below y = 0.
  const geometry = new ExtrudeGeometry(outline, { depth: thickness, bevelEnabled: false, curveSegments: 20 });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, top, 0);
  return {
    geometry,
    color: (_tri: number, c: Vector3) => (c.y < top - thickness + 0.005 ? IVORY : PAINT),
  };
}

/** A square `half` either side of the middle, its corners rounded with `radius`, as a shape in the XZ plane (x, z points). */
function roundedSquare(half: number, radius: number): Shape {
  const shape = new Shape();
  const c = half - radius;
  shape.moveTo(c, -half);
  shape.absarc(c, -c, radius, -Math.PI / 2, 0, false);
  shape.lineTo(half, c);
  shape.absarc(c, c, radius, 0, Math.PI / 2, false);
  shape.lineTo(-c, half);
  shape.absarc(-c, c, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(-half, -c);
  shape.absarc(-c, -c, radius, Math.PI, (3 * Math.PI) / 2, false);
  return shape;
}

/** The gunner's round hatch in the turret roof, turret space, over their seat (src/sim/hatches.ts). */
const GUNNER_HATCH = GUNNER_HATCH_ROUND;
/**
 * The plate at the turret's foot, turret space: it stands `lift` above the hull roof it turns on and is `thickness`
 * thick, its top just over the cast shell's foot (src/sim/exterior.ts), its hole round the ring clear of the ring's
 * torus, m.
 */
const TURRET_FOOT = { lift: 0.01, thickness: 0.04, hole: TURRET_RING.radius + TURRET_RING.tube + 0.01 } as const;

/** A seat: cushion, backrest and a post down to its floor, in its frame. */
function seatParts(cushion: Vec3, floorY: number): Part[] {
  const [x, top, z] = cushion;
  return [...seatShellParts(x, top, z), box([0.06, top - 0.095 - floorY + 0.01, 0.06], [x, (top - 0.095 + floorY) / 2, z + 0.05], STEEL)];
}

/**
 * The hull's outline seen from the side, (z, y) points, the inside's or
 * the armour's outside `out` m beyond it: up the nose, along the glacis and
 * up the hood's face (src/sim/cabin.ts, GLACIS). The outside's bends are
 * where the offset faces meet.
 */
function frontProfile(out: number, bottom: number, top: number): [number, number][] {
  const { noseTop, hoodBottom, face } = GLACIS;
  const front = HULL.front;
  if (out === 0)
    return [
      [front, bottom],
      [front, noseTop],
      [face, hoodBottom],
      [face, top],
    ];
  // The glacis's outward normal (z, y): forwards and up.
  const len = Math.hypot(face - front, hoodBottom - noseTop);
  const nz = -(hoodBottom - noseTop) / len;
  const ny = (face - front) / len;
  // Where the glacis moved out by `out` meets an upright moved out by `out` at z0 - out.
  const meet = (z0: number, y0: number): [number, number] => {
    const z = z0 - out;
    // Along the glacis from (z0 + out nz, y0 + out ny) to z.
    const k = (z - (z0 + out * nz)) / (face - front);
    return [z, y0 + out * ny + k * (hoodBottom - noseTop)];
  };
  return [[front - out, bottom], meet(front, noseTop), meet(face, hoodBottom), [face - out, top]];
}

/** A solid from a (z, y) outline, `width` across in x from `x0`, coloured per triangle. */
function sideways(outline: [number, number][], x0: number, width: number, color: Part['color']): Part {
  // The shape's x is -z, so turning it a quarter about +Y lays the extrusion along +X.
  const shape = new Shape(outline.map(([z, y]) => new Vector2(-z, y)));
  const geometry = new ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geometry.rotateY(Math.PI / 2);
  geometry.translate(x0, 0, 0);
  return { geometry, color };
}

/** The nose plate and the glacis: ivory on their inside faces, painted elsewhere. */
function frontArmour(bottom: number): Part {
  const t = HULL.wall;
  const w = HULL.halfWidth;
  const inner = frontProfile(0, bottom, GLACIS.hoodBottom);
  const outer = frontProfile(t, bottom, GLACIS.hoodBottom);
  // Inside up to the glacis's top, out along the hood face's bottom to the outside, and back down it.
  const outline: [number, number][] = [inner[0], inner[1], inner[2], [GLACIS.face - t, GLACIS.hoodBottom], outer[2], outer[1], outer[0]];
  const { noseTop, hoodBottom, face } = GLACIS;
  const len = Math.hypot(face - HULL.front, hoodBottom - noseTop);
  return sideways(outline, -w, 2 * w, (_tri, c) => {
    if (Math.abs(c.x) > w - 0.001) return PAINT;
    if (c.y <= noseTop && Math.abs(c.z - HULL.front) < 0.001) return IVORY;
    // On the glacis's inner face: no distance from the line through the nose's top and the hood's bottom.
    const off = ((c.z - HULL.front) * (hoodBottom - noseTop) - (c.y - noseTop) * (face - HULL.front)) / len;
    return Math.abs(off) < 0.001 && c.y > noseTop ? IVORY : PAINT;
  });
}

/**
 * A side of the hull, ivory on the face towards the cabin: the lower hull's
 * wall between the track and the cabin, up to the sponson's floor, and over
 * it the sponson, out over the track (src/sim/exterior.ts), cut to the
 * front's slope. Both run back past the cabin to the rear plate, the lower
 * one's foot sloping up to it.
 */
function sideWall(side: -1 | 1, bottom: number, top: number): Part[] {
  const t = HULL.wall;
  const w = HULL.halfWidth;
  const r = HULL_REAR;
  const floor = SPONSON.floor;
  const color = (_tri: number, c: Vector3) => (Math.abs(Math.abs(c.x) - w) < 0.001 ? IVORY : PAINT);
  // The lower wall's top runs up into the sponson, so no face of it lies in the sponson's floor.
  const lower: [number, number][] = [
    [HULL.front - t, bottom],
    [HULL.front - t, floor + 0.04],
    [r.plate, floor + 0.04],
    [r.plate, r.lowY],
    [r.bellyEnd, bottom],
  ];
  // The cabin's wall above it, cut to the cabin's front; outboard of it the sponson, its front the long glacis
  // carried on up to the deck (src/sim/exterior.ts).
  const wall: [number, number][] = [...frontProfile(t, floor, top), [r.plate, top], [r.plate, floor]];
  const g = GLACIS_OUTSIDE;
  const sponson: [number, number][] = [
    [g.foot[0], floor],
    [g.deck[0], top],
    [r.plate, top],
    [r.plate, floor],
  ];
  const out = SPONSON.halfWidth - w - t;
  return [
    sideways(lower, side < 0 ? -w - t : w, t, color),
    sideways(wall, side < 0 ? -w - t : w, t, color),
    sideways(sponson, side < 0 ? -w - t - out : w + t, out, () => PAINT),
  ];
}

/** Everything fixed to the hull, as seen from inside: plates, floor, the driver's seat, dash and slit, tracks. */
function hullParts(): Part[] {
  const w = HULL.halfWidth;
  const t = HULL.wall;
  const outer = w + t;
  const bottom = -0.1;
  const top = HULL.roof + t;
  const inside: Vec3 = [0, HULL.roof / 2, -0.2];
  const height = top - bottom;
  const midY = (top + bottom) / 2;
  const parts: Part[] = [
    // Floor plate.
    box([2 * w, 0.1, HULL.rear - HULL.front], [0, -0.05, (HULL.rear + HULL.front) / 2], FLOOR),
    // Side walls and sponsons, running the hull's full length and cut to the front's slope; the front and the bulkhead fit
    // between them.
    ...sideWall(-1, bottom, top),
    ...sideWall(1, bottom, top),
    // The bulkhead in front of the engine.
    plate([2 * w, height, t], [0, midY, HULL.rear + t / 2], inside),
    // The engine compartment behind it: its floor, the rear plate and the lower plate sloping under to the belly.
    box([2 * w, 0.1, HULL_REAR.bellyEnd - HULL.rear - 0.04], [0, -0.05, (HULL_REAR.bellyEnd + HULL.rear + 0.04) / 2], PAINT),
    box([2 * w, top - HULL_REAR.lowY, t], [0, (top + HULL_REAR.lowY) / 2, HULL_REAR.plate - t / 2], PAINT),
    rearSlope(bottom),
    // The nose and the glacis, up to the hood's face.
    frontArmour(bottom),
  ];
  // The hood's face, round the vision slit.
  const s = VISION_SLIT;
  const slitBottom = s.y - s.height / 2;
  const slitTop = s.y + s.height / 2;
  const fz = s.z - t / 2;
  parts.push(
    plate([2 * w, slitBottom - GLACIS.hoodBottom, t], [0, (slitBottom + GLACIS.hoodBottom) / 2, fz], inside),
    plate([2 * w, top - slitTop, t], [0, (top + slitTop) / 2, fz], inside),
    plate([s.x - s.width / 2 + w, s.height, t], [(s.x - s.width / 2 - w) / 2, s.y, fz], inside),
    plate([w - (s.x + s.width / 2), s.height, t], [(s.x + s.width / 2 + w) / 2, s.y, fz], inside),
  );
  // The roof over the cabin, the sponsons and the engine deck, with the turret ring and the driver's round hatch cut out.
  // Four plates, meeting over the side walls' and the bulkhead's tops: the cabin's own, with the holes, between the walls'
  // outer faces, so none of its faces reaches out over a sponson. Drawn as one, its faces fanned out from the holes to
  // the sponsons' far corners, long and thin, half inside the cabin; the bake (docs/cabin-bake.md) cut only those whose
  // middle was inside, leaving T-junctions that sparkled along the others' edges, up and left of the driver's hatch.
  const deck = SPONSON.halfWidth;
  // Over the sponsons it starts where their glacis meets it, behind the hoods' face.
  const hood = GLACIS.face - t;
  const sponsonFront = GLACIS_OUTSIDE.deck[0];
  const bulkhead = HULL.rear + t;
  const rectangle = (x0: number, z0: number, x1: number, z1: number) =>
    new Shape([new Vector2(x0, z0), new Vector2(x1, z0), new Vector2(x1, z1), new Vector2(x0, z1)]);
  const cabinRoof = rectangle(-outer, hood, outer, bulkhead);
  cabinRoof.holes.push(new Path().absarc(0, TURRET.z, TURRET.ringRadius, 0, Math.PI * 2, true));
  const hatch = DRIVER_HATCH_ROUND;
  cabinRoof.holes.push(new Path().absarc(hatch.x, hatch.z, hatch.radius, 0, Math.PI * 2, true));
  parts.push(
    roof(cabinRoof, top, t),
    roof(rectangle(-deck, sponsonFront, -outer, bulkhead), top, t),
    roof(rectangle(outer, sponsonFront, deck, bulkhead), top, t),
    roof(rectangle(-deck, bulkhead, deck, HULL_REAR.plate), top, t),
  );

  // The driver's place: seat, the gearbox's hump beside their legs, and the station's fixed parts (F1.5).
  // The driver's seat rises to the convoy position (docs/convoy-seat.md): here its sleeve; the seat is its own mesh.
  parts.push(...driverSeatBaseParts());
  // The transmission under the gear lever, the differential and brakes in the nose, the propeller shaft and the pedals.
  parts.push(...driveTrainParts());
  parts.push(...driverStationParts());
  // The turret position dial's case on the hood's face, right of the slit (F2.3).
  parts.push(...turretDialParts());
  // The firing lamp's bezel on the hood's face beside the turret dial (F2.5).
  parts.push(...firingLampParts());
  // The driver's compass's case on the hood's face right of the firing lamp (F2.9).
  parts.push(...compassCaseParts(DRIVER_COMPASS));
  // The rest of a Sherman's front compartment (docs/interior.md).
  parts.push(...hullDetailParts());

  return parts;
}

/** The lower rear plate, sloping from the belly's end up and back to the foot of the rear plate, between the lower walls. */
function rearSlope(bottom: number): Part {
  const r = HULL_REAR;
  const t = HULL.wall;
  const w = HULL.halfWidth;
  return sideways(
    [
      [r.bellyEnd - 0.06, bottom],
      [r.bellyEnd, bottom],
      [r.plate, r.lowY],
      [r.plate, r.lowY + t],
      [r.plate - t, r.lowY + t],
    ],
    -w,
    2 * w,
    () => PAINT,
  );
}

const RED = 0xa8281c;
const BRASS = 0xb08a3c;
const OLIVE = 0x5d5f45;
const RADIO = 0x55594a;

/** A dome lamp's housing (steel, on the roof's underside at `roofY`) over the light's point, in its frame. */
function lampHousing(at: Vec3, roofY: number): Part[] {
  return [
    {
      geometry: new CylinderGeometry(0.055, 0.06, roofY - at[1] + 0.005, 10, 1),
      color: STEEL_LIGHT,
      position: [at[0], (roofY + at[1]) / 2, at[2]],
    },
  ];
}

/**
 * The hull's front compartment past the driver's station, as on an M4A4
 * (TM 9-754, figure 9): the final drive's housing in the nose between the
 * seats with ribs across it, the assistant driver's seat and the bow
 * machine gun in the glacis in front of it, two fire extinguishers on the
 * right, the 75 mm rounds in the left sponson's rack behind the driver,
 * cable conduits along both walls, and the dome lamp's housing.
 */
function hullDetailParts(): Part[] {
  const parts: Part[] = [];
  const w = HULL.halfWidth;
  // The assistant driver's seat, the driver's mirrored.
  const [cx, cy, cz] = SEATS.driver.cushion;
  parts.push(...seatParts([-cx, cy, cz], SEATS.driver.floorY));
  // The bow machine gun's ball in the glacis ahead of that seat, the gun's body and grips inside, its barrel out.
  const ballY = GLACIS.noseTop + 0.16;
  const ballZ = frontAtGlacis(ballY) - HULL.wall / 2;
  parts.push({ geometry: new SphereGeometry(0.085, 10, 6), color: PAINT_DARK, position: [-cx, ballY, ballZ] });
  parts.push(box([0.07, 0.09, 0.4], [-cx, ballY - 0.01, ballZ + 0.24], STEEL));
  parts.push(box([0.11, 0.03, 0.03], [-cx, ballY - 0.06, ballZ + 0.38], RUBBER));
  const barrel = new CylinderGeometry(0.018, 0.018, 0.3, 8, 1);
  barrel.rotateX(Math.PI / 2);
  parts.push({ geometry: barrel, color: STEEL, position: [-cx, ballY, ballZ - 0.2] });
  // Two fire extinguishers standing on the floor by the right wall, behind the assistant driver.
  for (const z of [-0.98, -0.82]) {
    parts.push({ geometry: new CylinderGeometry(0.065, 0.065, 0.5, 10, 1), color: RED, position: [w - 0.09, 0.25, z] });
    parts.push({ geometry: new CylinderGeometry(0.02, 0.03, 0.08, 8, 1), color: STEEL_LIGHT, position: [w - 0.09, 0.53, z] });
  }
  parts.push(box([0.03, 0.04, 0.3], [w - 0.02, 0.4, -0.9], STEEL));
  // The left sponson's ready rounds behind the driver: a rack on the wall, six rounds lying fore and aft, their brass bases towards the back.
  const rack = { x: -w + 0.1, y: 0.95, z0: -1.12, z1: -0.62 };
  parts.push(box([0.2, 0.42, 0.03], [rack.x, rack.y, rack.z0 - 0.015], OLIVE));
  parts.push(box([0.2, 0.42, 0.03], [rack.x, rack.y, rack.z1 + 0.035], OLIVE));
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const round = new CylinderGeometry(0.04, 0.04, rack.z1 - rack.z0 + 0.04, 8, 1);
      round.rotateX(Math.PI / 2);
      parts.push({
        geometry: round,
        color: BRASS,
        position: [rack.x - 0.05 + col * 0.1, rack.y - 0.12 + row * 0.12, (rack.z0 + rack.z1) / 2 + 0.02],
      });
    }
  }
  // Cable conduits along both walls, standing 3 cm off them on their brackets.
  for (const side of [-1, 1]) {
    parts.push(
      beam(
        [side * (w - 0.03), HULL.roof - 0.08, GLACIS.face + 0.02],
        [side * (w - 0.03), HULL.roof - 0.08, HULL.rear - 0.02],
        0.012,
        STEEL,
        6,
      ),
    );
    for (let z = -1.6; z < HULL.rear; z += 0.7) parts.push(box([0.05, 0.02, 0.02], [side * (w - 0.02), HULL.roof - 0.08, z], STEEL));
  }
  // The ammunition racks either side of the turret basket.
  parts.push(...hullAmmoParts());
  // The dome lamp's housing.
  for (const lamp of DOME_LAMPS) if (lamp.frame === 'hull') parts.push(...lampHousing(lamp.at, HULL.roof));
  return parts;
}

/** The glacis's inner face at height `y` (between the nose's top and the hood's bottom), hull z. */
function frontAtGlacis(y: number): number {
  const { noseTop, hoodBottom, face } = GLACIS;
  return HULL.front + ((y - noseTop) / (hoodBottom - noseTop)) * (face - HULL.front);
}

/**
 * The turret's bustle: the radio set on a shelf against the rear wall, as an
 * SCR-508's two cases side by side, the transmitter on the left and the
 * receivers on the right, their dial windows, tuning knobs, switches and
 * handles towards the crew, a headset hung on the right; and the dome
 * lamp's housing; turret space.
 */
function turretDetailParts(): Part[] {
  const parts: Part[] = [];
  const back = TURRET.rear - HULL.wall + 0.01;
  const shelfY = GUN.y - 0.03;
  const depth = 0.26;
  parts.push(box([0.66, 0.03, depth + 0.04], [0, shelfY - 0.015, back - depth / 2 - 0.01], STEEL));
  // The shelf's brackets down the wall.
  for (const x of [-0.28, 0.28]) parts.push(box([0.03, 0.12, 0.03], [x, shelfY - 0.09, back - 0.025], STEEL));
  const knob = (x: number, y: number, z: number, r: number) =>
    parts.push({
      geometry: new CylinderGeometry(r, r * 0.9, 0.026, 10, 1),
      color: RUBBER,
      position: [x, y, z - 0.013],
      rotation: [Math.PI / 2, 0, 0],
    });
  for (const unit of [
    { x: -0.15, width: 0.3, height: 0.32, knobs: 3, switches: 3 },
    { x: 0.17, width: 0.26, height: 0.27, knobs: 2, switches: 0 },
  ]) {
    const y = shelfY + unit.height / 2;
    const front = back - depth;
    parts.push(box([unit.width, unit.height, depth], [unit.x, y, back - depth / 2], RADIO));
    // A rim round its front panel, standing proud.
    parts.push(box([unit.width + 0.012, unit.height - 0.03, 0.012], [unit.x, y, front + 0.002], RADIO));
    // The dial's window and its frame.
    parts.push(box([unit.width - 0.09, 0.075, 0.008], [unit.x, y + unit.height / 2 - 0.07, front - 0.008], STEEL));
    parts.push(box([unit.width - 0.11, 0.055, 0.008], [unit.x, y + unit.height / 2 - 0.07, front - 0.012], IVORY));
    for (let i = 0; i < unit.knobs; i++)
      knob(unit.x - unit.width / 2 + ((i + 0.5) / unit.knobs) * unit.width, y - 0.04, front - 0.004, 0.022);
    for (let i = 0; i < unit.switches; i++)
      parts.push(box([0.012, 0.03, 0.02], [unit.x - 0.08 + i * 0.08, y - 0.11, front - 0.012], STEEL_LIGHT));
    // Carrying handles at each side of the panel.
    for (const side of [-1, 1])
      parts.push(box([0.014, 0.12, 0.03], [unit.x + side * (unit.width / 2 - 0.02), y + 0.02, front - 0.02], STEEL_LIGHT));
  }
  // The headset on a hook right of the receivers: a band and two ear cups.
  const hook: Vec3 = [0.36, shelfY + 0.22, back - 0.06];
  parts.push(box([0.02, 0.02, 0.06], [hook[0], hook[1], hook[2] + 0.02], STEEL));
  const band = new TorusGeometry(0.08, 0.008, 4, 12, Math.PI);
  band.rotateY(Math.PI / 2);
  parts.push({ geometry: band, color: RUBBER, position: [hook[0], hook[1] - 0.08, hook[2]] });
  for (const dz of [-0.08, 0.08])
    parts.push({
      geometry: new CylinderGeometry(0.035, 0.035, 0.03, 10, 1),
      color: LEATHER,
      position: [hook[0], hook[1] - 0.09, hook[2] + dz],
      rotation: [Math.PI / 2, 0, 0],
    });
  for (const lamp of DOME_LAMPS) if (lamp.frame === 'turret') parts.push(...lampHousing(lamp.at, TURRET.roof));
  return parts;
}

/**
 * The turret roof's underside, turret space: a collar round the hatch, the
 * ventilator's housing over the loader's side and a rib across the roof
 * behind the hatch. The cast turret's rounded inside is the shell's
 * (exterior.scene-asset.ts).
 */
function turretRoofParts(): Part[] {
  const parts: Part[] = [];
  const inner = TURRET.halfWidth - HULL.wall;
  // A collar round the hatch, under the roof.
  const h = GUNNER_HATCH;
  const collar = new TorusGeometry(h.radius + 0.03, 0.03, 4, 20);
  collar.rotateX(Math.PI / 2);
  collar.scale(1, 0.7, 1);
  parts.push({ geometry: collar, color: STEEL_LIGHT, position: [h.x, TURRET.roof - 0.015, h.z] });
  // The ventilator's round housing over the loader's side, with a grille of bars under it.
  const vent = { x: -0.5, z: -0.5, radius: 0.12, depth: 0.08 };
  parts.push({
    geometry: new CylinderGeometry(vent.radius, vent.radius, vent.depth, 14, 1),
    color: STEEL,
    position: [vent.x, TURRET.roof - vent.depth / 2, vent.z],
  });
  for (let i = -2; i <= 2; i++) {
    const half = Math.sqrt(vent.radius * vent.radius - (i * 0.045) ** 2) - 0.01;
    parts.push(box([2 * half, 0.012, 0.014], [vent.x, TURRET.roof - vent.depth - 0.012, vent.z + i * 0.045], STEEL_LIGHT));
  }
  // A rib across the roof behind the hatch and the dome lamp, its ends and top sunk into the rounded roof.
  parts.push(box([2 * (inner - TURRET_INSIDE_ROUNDING / 2), 0.045, 0.06], [0, TURRET.roof - 0.0125, 0.72], IVORY_SHADE));
  return parts;
}

/**
 * The names of a hatch's two lids: one drawn swinging open, one shut in the hole. HatchSystem turns the swinging
 * one (about the driver's lid's post, or the gunner's lid's hinge) and shows the shut one only once it is all the way
 * shut (docs/hatches.md).
 */
export const HATCH_LID_NAMES = {
  driver: { open: 'Driver Hatch Open', closed: 'Driver Hatch Closed' },
  gunner: { open: 'Gunner Hatch Open', closed: 'Gunner Hatch Closed' },
} as const;

/**
 * A hatch's lids, in the hull's frame for the driver's and the turret's for the gunner's: the swinging one (shown,
 * standing open) and the shut one (hidden).
 * The swinging lid's mesh sits on its turning axis: the driver's on its post's upright (turned about Y: 0 lies open
 * aside, DRIVER_LID_SWING over the hole), the gunner's on its hinge (turned about X: 0 lies flat over the hole,
 * GUNNER_LID_HINGE.open stands up behind it).
 * Shut, it is a plug a little wider than the hole, through the roof: its underside 1 cm under the roof's, inside the
 * cabin and lit as it is, and its top 3 cm over the roof's, painted.
 */
function createHatchLids(hatch: 'driver' | 'gunner'): Mesh[] {
  const open: Part[] = [];
  let shut: BufferGeometry;
  let underside: number;
  /** Where the swinging lid turns, its frame's x, y, z: its mesh sits there. */
  let axis: [number, number, number];
  if (hatch === 'driver') {
    // The round lid, lifted and swung aside, lying flat beside the hole on its post, so nothing stands in front of a
    // driver's face with their head out (docs/convoy-seat.md); clear of the turret's overhang.
    const h = DRIVER_HATCH_ROUND;
    const top = HULL.roof + HULL.wall;
    const a = LID_ASIDE;
    const lid = new CylinderGeometry((a.x1 - a.x0) / 2, (a.x1 - a.x0) / 2, a.y1 - a.y0, 28, 1);
    open.push({ geometry: lid, color: PAINT_DARK, position: [(a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, (a.z0 + a.z1) / 2] });
    open.push({
      geometry: new CylinderGeometry(a.post.radius, a.post.radius, a.y0 - top + 0.02, 8, 1),
      color: PAINT_DARK,
      position: [a.post.x, (top - 0.01 + a.y0 + 0.01) / 2, a.post.z],
    });
    // Its arm from the post to the lid's edge.
    open.push(box([a.post.x - a.x1 + 0.06, 0.02, 0.05], [(a.post.x + a.x1) / 2 - 0.03, (a.y0 + a.y1) / 2, a.post.z], PAINT_DARK));
    underside = HULL.roof - LID_PLUG.under;
    const height = top + LID_PLUG.over - underside;
    shut = new CylinderGeometry(h.radius + LID_PLUG.rim, h.radius + LID_PLUG.rim, height, 28, 1);
    shut.translate(h.x, underside + height / 2, h.z);
    axis = [a.post.x, 0, a.post.z];
  } else {
    // The round lid, lying shut over the hole (it is drawn turned up on its hinge, standing open behind the hole).
    const h = GUNNER_HATCH;
    const top = TURRET.roof + HULL.wall;
    const lid = new CylinderGeometry(h.radius + 0.02, h.radius + 0.02, 0.05, 16, 1);
    open.push({ geometry: lid, color: PAINT_DARK, position: [h.x, top + GUNNER_LID_HINGE.up + 0.03, h.z] });
    underside = TURRET.roof - LID_PLUG.under;
    const height = top + LID_PLUG.over - underside;
    shut = new CylinderGeometry(h.radius + LID_PLUG.rim, h.radius + LID_PLUG.rim, height, 20, 1);
    shut.translate(h.x, underside + height / 2, h.z);
    axis = [0, top + GUNNER_LID_HINGE.up, h.z + GUNNER_LID_HINGE.back];
  }
  const names = HATCH_LID_NAMES[hatch];
  const swinging = mergeParts(open, interiorFinish);
  swinging.translate(-axis[0], -axis[1], -axis[2]);
  const opened = new Mesh(swinging, material);
  opened.name = names.open;
  opened.position.set(...axis);
  if (hatch === 'gunner') opened.rotation.x = GUNNER_LID_HINGE.open;
  const closed = new Mesh(
    mergeParts([{ geometry: shut, color: (_tri, c) => (c.y < underside + 0.005 ? IVORY : PAINT_DARK) }], interiorFinish),
    material,
  );
  closed.name = names.closed;
  closed.visible = false;
  return [opened, closed];
}
/** A shut lid's plug: how far it reaches under the roof and over it, and past the hole's edge all round, m. */
const LID_PLUG = { under: 0.01, over: 0.03, rim: 0.01 } as const;

/** The dome lamps' glowing lenses, each just under its housing, in the frame `frame` (a separate mesh: they glow). */
function createLampLenses(frame: 'hull' | 'turret'): Mesh {
  const parts: Part[] = DOME_LAMPS.filter((l) => l.frame === frame).map((l): Part => ({
    geometry: new CylinderGeometry(0.04, 0.03, 0.03, 10, 1),
    color: 0xffd9a0,
    position: [l.at[0], l.at[1] - 0.012, l.at[2]],
  }));
  const mesh = new Mesh(mergeParts(parts), lampMaterial);
  mesh.name = 'Dome Lamp';
  return mesh;
}
const lampMaterial = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });

/** Everything fixed to the turret, in turret space: walls, roof and hatch, gun and breech, basket, the gunner's seat and sight. */
function turretParts(): Part[] {
  const bottom = HULL.roof + HULL.wall;
  const footTop = bottom + TURRET_FOOT.lift + TURRET_FOOT.thickness;
  // The cast turret: its rounded outside, its square inside with rounded corners, its roof and the hatch's hole
  // (docs/exterior.md); its inside starts in the foot plate.
  const parts: Part[] = turretShellParts(footTop - 0.02);
  // The turret's foot: a plate from its walls in to the ring, so where a turned turret overhangs the hull's sides
  // nobody sees the ground past the hull roof's edge. Its edge is sunk in the walls' inside.
  const inner = TURRET.halfWidth - HULL.wall + 0.01;
  const foot = roundedSquare(inner, TURRET_INSIDE_ROUNDING + 0.01);
  foot.holes.push(new Path().absarc(0, 0, TURRET_FOOT.hole, 0, Math.PI * 2, true));
  parts.push({
    ...roof(foot, footTop, TURRET_FOOT.thickness),
    color: (_tri: number, c: Vector3) => (c.y > footTop - 0.005 ? IVORY : PAINT),
  });
  // The roof's underside: the hatch's collar, the ventilator and a rib.
  parts.push(...turretRoofParts());
  // The ring the turret turns on.
  // The ring the turret turns on, flattened, with the basket's posts hanging from it.
  // Narrow, at the hole's edge, so the gunner's crank and hands turn inside it.
  const ringTop = TURRET_RING.y;
  const ring = new TorusGeometry(TURRET_RING.radius, TURRET_RING.tube, 4, 24);
  ring.rotateX(Math.PI / 2);
  ring.scale(1, TURRET_RING.halfHeight / TURRET_RING.tube, 1);
  parts.push({ geometry: ring, color: STEEL, position: [0, ringTop, 0] });

  // The gun is its own mesh, so it can elevate (createGun).
  // The gunner's station: a gearbox behind each wheel on a column from the basket floor, and the power grip's pedestal (F1.8).
  parts.push(...stationParts());

  // The gunsight hangs from the roof at SIGHT_EYEPIECE (spike S1's, src/systems/sight-system.ts, until F1.9).

  // The basket: its floor, and posts up to the ring with a rail round them at hand height.
  const floor = TURRET.basketFloor;
  parts.push({
    geometry: new CylinderGeometry(TURRET.basketRadius, TURRET.basketRadius, 0.04, 20, 1),
    color: BASKET,
    position: [0, floor - 0.02, 0],
  });
  const postRadius = 0.86;
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const x = Math.sin(a) * postRadius;
    const z = Math.cos(a) * postRadius;
    parts.push(beam([x, floor - 0.01, z], [x, ringTop, z], 0.018, STEEL, 6));
  }
  const rail = new TorusGeometry(postRadius, 0.02, 4, 24);
  rail.rotateX(Math.PI / 2);
  parts.push({ geometry: rail, color: STEEL_LIGHT, position: [0, floor + 0.55, 0] });
  const gunner = SEATS.gunner;
  parts.push(...seatParts(gunner.cushion, gunner.floorY));
  // Loading (F1.10): the ready rack on the right wall and the casing bin under the breech. The loading board
  // and the range run's clocks (F1.11) are their own meshes, shown only while a test needs them.
  parts.push(...rackParts(), ...binParts());
  // The firing lamp's repeater's bezel on the front wall, right of the gunsight (F2.5).
  parts.push(...lampRepeaterParts());
  // The gunner's compass's case on the front wall over the crew board (F2.9).
  parts.push(...compassCaseParts(GUNNER_COMPASS));
  // The clips the commander's map case hangs on, on the right wall beside the gunner (F2.10).
  parts.push(...mapClipParts());
  // The radio in the turret's bustle and the dome lamp's housing (docs/interior.md).
  parts.push(...turretDetailParts());
  // The traverse gearbox and motor, the turret lock, the basket's skirt, the pistol port and the interphone box.
  parts.push(...turretFittingParts());
  return parts;
}

/** The fixed parts of the gunner's station, in turret space: what the moving controls (src/systems/turret-system.ts) are mounted on. */
function stationParts(): Part[] {
  const parts: Part[] = [];
  const floor = TURRET.basketFloor;
  for (const key of ['elevation', 'crank'] as const) {
    const mount: StationMount = STATION[key];
    // The gearbox sits behind the wheel's hub, which ends inside it; its column stands on the basket floor.
    const centre = mountToTurret(mount, [0, 0, -0.04], [0, 0, 0]);
    // Either a tilt or a turn, so the order of the two doesn't matter.
    parts.push({
      geometry: new BoxGeometry(0.08, 0.08, 0.05),
      color: STEEL_LIGHT,
      position: centre,
      rotation: [mount.tilt, mount.yaw ?? 0, 0],
    });
    parts.push(beam([centre[0], floor - 0.01, centre[2]], [centre[0], centre[1] - 0.02, centre[2]], 0.022, STEEL, 6));
    if (key === 'elevation') {
      // As on the Sherman: the drive rises from the gearbox, right of the wheel, to a bevel box above it, and a shaft runs
      // from there over the gunner's hand to the elevating pinion, which meshes with the arc on the gun (gunParts).
      const { pinion, pinionRadius, bevel, housing } = ELEVATING_GEAR;
      parts.push(beam([centre[0], centre[1] + 0.02, centre[2]], [bevel[0], bevel[1] - 0.02, bevel[2]], 0.018, STEEL, 6));
      parts.push({ geometry: new BoxGeometry(0.05, 0.05, 0.05), color: STEEL_LIGHT, position: bevel });
      parts.push(beam([bevel[0] - 0.02, bevel[1], bevel[2]], [housing[0] + 0.012, housing[1], housing[2]], 0.014, STEEL, 6));
      parts.push({ geometry: new BoxGeometry(0.035, 0.05, 0.06), color: STEEL_LIGHT, position: housing });
      parts.push({
        geometry: new CylinderGeometry(pinionRadius, pinionRadius, 0.03, 10, 1),
        color: STEEL,
        position: pinion,
        rotation: [0, 0, Math.PI / 2],
      });
    }
  }
  // The power grip's pedestal: its top 15 mm under the grip's flange, as the kit's bench has it.
  const { at } = STATION.twist;
  const top = at[1] + POWER_GRIP.base - 0.015;
  parts.push({
    geometry: new CylinderGeometry(0.034, 0.042, top - floor + 0.01, 10, 1),
    color: PAINT_DARK,
    position: [at[0], (top + floor - 0.01) / 2, at[2]],
  });
  return parts;
}

/**
 * The gun's cradle, in gun space: its origin on the trunnions (place it at
 * (0, TRUNNION.y, TRUNNION.z) in turret space) and elevated with
 * `rotation.x`. Only the mantlet: the barrel and breech recoil through it
 * (gunRecoilParts), and the gunsight hangs on it (F1.9).
 */
function gunParts(): Part[] {
  return [...mantletParts(), ...elevatingArcParts(), ...cradleFittingParts()];
}

/**
 * The toothed elevating arc on the cradle's right side (src/sim/turret.ts
 * ELEVATING_GEAR), gun space: a curved bar round the trunnions with teeth on
 * its outer edge for the pinion, on two spokes from a boss just inside the
 * front plate. It turns with the gun, so the handwheel is seen to work it.
 */
function elevatingArcParts(): Part[] {
  const { x, radius: r, half, from, to } = ELEVATING_GEAR;
  const parts: Part[] = [];
  const at = (angle: number, radius: number): Vec3 => [x, radius * Math.cos(angle), radius * Math.sin(angle)];
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const a = from + ((to - from) * i) / steps;
    const b = from + ((to - from) * (i + 1)) / steps;
    // Each piece runs a little into the next, so the bar has no gaps.
    parts.push(beam(at(a - 0.004, r), at(b + 0.004, r), half, STEEL_LIGHT, 4));
  }
  // A tooth every 3°.
  const teeth = Math.round((to - from) / (Math.PI / 60));
  for (let i = 0; i <= teeth; i++) {
    const a = from + ((to - from) * i) / teeth;
    parts.push(beam(at(a, r + half - 0.004), at(a, r + half + 0.008), 0.004, STEEL, 4));
  }
  const boss: Vec3 = [x, 0, HULL.wall + 0.04];
  for (const spoke of ELEVATING_GEAR.spokes) parts.push(beam(boss, at(spoke, r - half + 0.002), 0.012, STEEL, 5));
  parts.push({ geometry: new CylinderGeometry(0.03, 0.03, 0.03, 8, 1), color: STEEL_LIGHT, position: boss, rotation: [0, 0, Math.PI / 2] });
  return parts;
}

/** The barrel's and muzzle brake's sides. */
const BARREL_SIDES = 24;

/**
 * What recoils when the gun fires (F1.10), gun space with the gun in
 * battery: the barrel and muzzle brake outside the front plate, and the
 * breech beside the gunner, with a round mouth at its back that a shell
 * goes into, the guides its block slides in and the lever's axle.
 */
function gunRecoilParts(): Part[] {
  const t = HULL.wall;
  const z0 = TRUNNION.z;
  const parts: Part[] = [];
  // Thicker at the mantlet end (+Z once turned).
  // Round: 24 sides, so its flat-shaded facets don't show as flats along it.
  const barrel = new CylinderGeometry(GUN.barrelRadius * 1.15, GUN.barrelRadius, GUN.barrelLength, BARREL_SIDES, 1);
  barrel.rotateX(Math.PI / 2);
  const muzzle = TURRET.front - MANTLET_DEPTH - GUN.barrelLength - z0;
  parts.push({ geometry: barrel, color: PAINT_DARK, position: [0, 0, muzzle + GUN.barrelLength / 2 + 0.02] });
  const brake = new CylinderGeometry(0.09, 0.09, 0.26, BARREL_SIDES, 1);
  brake.rotateX(Math.PI / 2);
  parts.push({ geometry: brake, color: PAINT_DARK, position: [0, 0, muzzle + 0.12] });
  // The breech ring: a square block with its edges chamfered, bored through round for the chamber, the bore's mouth
  // chamfered too so a shell's nose finds it (the M3 gun's breech ring is square outside, its chamber round).
  const front = TURRET.front + t - z0;
  const back = GUN.breechBack - z0;
  const length = back - front;
  const w = GUN.breechHalfWidth;
  const h = GUN.breechHalfHeight;
  const c = BREECH_CHAMFER;
  const ring = new Shape();
  ring.moveTo(-(w - c), -(h - c));
  ring.lineTo(w - c, -(h - c));
  ring.lineTo(w - c, h - c);
  ring.lineTo(-(w - c), h - c);
  ring.closePath();
  // The bevel grows the block out by `c` and closes the bore in by `c` along its length, so the bore is BREECH_BORE
  // and the mouth at each end `c` wider.
  const bore = new Path();
  bore.absarc(0, 0, BREECH_BORE + c, 0, Math.PI * 2, true);
  ring.holes.push(bore);
  const breech = new ExtrudeGeometry(ring, {
    depth: length - 2 * c,
    bevelEnabled: true,
    bevelThickness: c,
    bevelSize: c,
    bevelSegments: 1,
    curveSegments: BARREL_SIDES,
  });
  parts.push({ geometry: breech, color: STEEL, position: [0, 0, front + c] });
  const hole = BREECH_BORE;
  // The chamber's far end, dark, so the mouth reads as a hole: 3 cm ahead of the breech, clear of a rammed shell's driving band.
  parts.push(box([2 * hole + 0.02, 2 * hole + 0.02, 0.01], [0, 0, front - 0.03], RUBBER));
  parts.push(...breechFittings(w));
  // The recoil pistons' rods, back into their cylinders on the cradle.
  parts.push(...recoilRodParts());
  return parts;
}

const material = litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), {
  finish: true,
});
// The hull's and the turret's insides draw their baked shading (docs/cabin-bake.md): a material each.
const hullMaterial = litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), {
  finish: true,
  bake: 'hull',
});
const turretMaterial = litInside(new MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }), {
  finish: true,
  bake: 'turret',
});

/** The name of the hull's outside's mesh: the tracks and running gear, the nose's cover, the hoods, lights, the engine deck and the rear (docs/exterior.md). */
export const HULL_OUTSIDE_NAME = 'Hull Outside';

/** The hull, with everything fixed to it, in one mesh, and what stands on its outside in another. */
export function createHull(): Mesh {
  const mesh = new Mesh(unbaked(mergeParts(hullParts(), interiorFinish)), hullMaterial);
  mesh.name = 'Hull';
  // The hull's material, so its outside draws exactly as the hull's faces it meets (it is never inside, so never baked).
  const outside = new Mesh(unbaked(mergeParts(hullOutsideParts(), interiorFinish)), hullMaterial);
  outside.name = HULL_OUTSIDE_NAME;
  mesh.add(outside, createLampLenses('hull'), ...createHatchLids('driver'), createDriverSeat());
  return mesh;
}

/**
 * The gun, in gun space: place it on the trunnions, (0, TRUNNION.y,
 * TRUNNION.z) in turret space, and elevate it with rotation.x. The mesh
 * is the cradle; its child 'Gun Recoil' (the barrel and breech) slides
 * back along +Z when it fires (LoadingSystem).
 */
export function createGun(): Mesh {
  const mesh = new Mesh(mergeParts(gunParts(), interiorFinish), material);
  mesh.name = 'Gun';
  const recoil = new Mesh(mergeParts(gunRecoilParts(), interiorFinish), material);
  recoil.name = 'Gun Recoil';
  mesh.add(recoil);
  return mesh;
}

/** The turret and its basket in one mesh, in turret space (the gun apart): place it at the ring's centre, (0, 0, TURRET.z). */
export function createTurret(): Mesh {
  const mesh = new Mesh(unbaked(mergeParts(turretParts(), interiorFinish)), turretMaterial);
  mesh.name = 'Turret';
  mesh.add(createLampLenses('turret'), ...createHatchLids('gunner'));
  return mesh;
}
