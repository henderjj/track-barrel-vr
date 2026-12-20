/**
 * The tank's cabin: its main dimensions and the two seats, shared by the
 * procedural model (src/scene-assets/cabin.scene-asset.ts), the systems, the
 * practice crewmate and the tests, so they all use one set of numbers.
 * Engine-free, so it can be unit tested. Design note: docs/cabin.md.
 *
 * Hull space: the hull floor inside is at y = 0, the tank's front towards
 * -Z, +X to the driver's and gunner's right. The tank stays at the origin
 * and the world moves round it (plan decision 4), so hull space is the
 * scene's space and poses go over the network in it.
 *
 * Turret space: the same, turned about the turret ring's centre by the
 * turret's angle (0 while the turret faces forward, as it always does
 * until the turret is built in F1.8). The gunner's seat is fixed to the
 * turret basket, so it turns with the turret.
 */

import { SEATED_EYE } from './body-height.js';

/** The hull: inner faces of the walls, the roof's underside and the armour's drawn thickness, m. */
export const HULL = {
  /** The side walls' inner faces are at x = ±halfWidth. */
  halfWidth: 1.1,
  /** Inner face of the front plate. */
  front: -2.4,
  /** Inner face of the bulkhead in front of the engine. */
  rear: 2.0,
  /**
   * Underside of the roof: 20 cm over a seated driver's eyes, a Sherman's 15 to 20 cm (docs/crew-heights.md).
   * 24 cm until John's 2026-11-08 note: lower, the head-out driver's head clears the gun as a real one's did.
   */
  roof: 1.47,
  /** Thickness of the walls, roof and floor plate as drawn. */
  wall: 0.08,
} as const;

/**
 * The hull's front, as on a Sherman (docs/interior.md): an upright nose
 * plate from the floor in front of the driver's legs to `noseTop`, the
 * glacis sloping back from it at 57° from upright, as the Sherman's does
 * at 56°, and the driver's hood: an upright face from `hoodBottom` to the
 * roof with the vision slit in it, 30 cm ahead of the driver's eyes, so
 * they see out with their hands on the tillers. Inner faces, hull space, m.
 */
export const GLACIS = {
  /** Top of the nose plate, which stands at z = HULL.front. */
  noseTop: 0.82,
  /** Bottom of the hood's face, where the glacis meets it. */
  hoodBottom: 1.14,
  /** The hood face's inner face, hull z. */
  face: -1.9,
} as const;

/** The front armour's inner face at height `y` (hull space), hull z: the nose, the glacis or the hood's face. */
export function frontAt(y: number): number {
  const { noseTop, hoodBottom, face } = GLACIS;
  if (y <= noseTop) return HULL.front;
  if (y >= hoodBottom) return face;
  return HULL.front + ((y - noseTop) / (hoodBottom - noseTop)) * (face - HULL.front);
}

/** The glacis's slope from upright, radians. */
export const GLACIS_SLOPE = Math.atan2(GLACIS.face - HULL.front, GLACIS.hoodBottom - GLACIS.noseTop);

/** The ground under the tracks, m (the tracks reach down to it): a Sherman's 17 in of ground clearance and its floor plate. */
export const GROUND_Y = -0.46;

/**
 * The turret: its ring in the hull roof, the basket that hangs from it (the
 * gunner's floor, which turns with the turret), and its walls in turret
 * space, m.
 */
export const TURRET = {
  /** The ring's centre, hull z. */
  z: 0.2,
  /** Inner radius of the ring, the hole in the hull roof. */
  ringRadius: 0.92,
  /** Radius of the basket floor. */
  basketRadius: 0.86,
  /** Top of the basket floor above the hull floor, so the gunner's eyes are 20 cm over the gun's axis (GUN.y). */
  basketFloor: 0.71,
  /** Outer faces of the walls in turret space: x = ±halfWidth, z from front to rear. */
  halfWidth: 1.15,
  front: -1.15,
  rear: 1.15,
  /** Underside of the turret roof: 35 cm over the gunner's eyes, as a Sherman's (docs/crew-heights.md). */
  roof: 2.33,
} as const;

/**
 * The race ring the turret turns on, round the hole in the hull roof, turret
 * space: its middle's height and radius, its tube's radius across and its
 * half-height, m. Its inner edge is 87 cm from the middle, so the gunner's
 * crank and the hand on it turn inside it (docs/interior.md).
 */
export const TURRET_RING = { y: HULL.roof + HULL.wall - 0.02, radius: 0.91, tube: 0.04, halfHeight: 0.035 } as const;

/** The gun, in turret space: its axis's height, its breech beside the gunner, and its barrel, m. */
export const GUN = {
  /** 2.24 m above the ground, a Sherman's line of fire (88 in), and 20 cm under the gunner's eyes so they load at chest height. */
  y: 1.78,
  /**
   * The breech: half its width, and the turret z its back (the breech
   * mouth) reaches, 50 cm ahead of the gunner's eyes so a seated gunner can
   * ram a shell home (F1.10, spike S4's reach).
   */
  breechHalfWidth: 0.14,
  breechHalfHeight: 0.15,
  breechBack: -0.7,
  /** From the mantlet to the muzzle. */
  barrelLength: 4.4,
  barrelRadius: 0.06,
} as const;

/** The driver's vision slit: an opening in the hood's face in front of the driver's eyes (middle x, y, z of the inner face; width, height), m. */
export const VISION_SLIT = { x: -0.5, y: SEATED_EYE, z: GLACIS.face, width: 0.34, height: 0.1 } as const;

/** Height of a seat's cushion above the floor it stands on, m: 79 cm under the eyes, as for a seated 1.75 m adult. */
export const CUSHION_HEIGHT = 0.48;

export type SeatId = 'driver' | 'gunner';
export const SEAT_IDS: readonly SeatId[] = ['driver', 'gunner'];

export interface Seat {
  id: SeatId;
  /** Shown in menus and signs. */
  label: string;
  /** What it is fixed to: the hull, or the turret basket (it turns with the turret). */
  frame: 'hull' | 'turret';
  /** The floor under the seat, in its frame: where the player's real floor goes, m. */
  floorY: number;
  /**
   * The design eye point, in its frame: a seated player's eyes (raised to
   * SEATED_EYE above the floor, src/sim/body-height.ts) land here.
   */
  eye: readonly [number, number, number];
  /**
   * The box the eyes move freely in, as offsets from the eye point in the
   * seat's frame: [left, right, forward, back], m. Each edge is where the
   * eyes come `EYE_CLEARANCE` from a wall or the hood, so leaning past it
   * fades the view as they meet it; where nothing stands in the way at eye
   * height, `OPEN_LEAN` (John's headset check, 2026-10-31).
   */
  headBox: readonly [number, number, number, number];
  /**
   * How far the eyes may rise above the eye point before they come
   * `EYE_CLEARANCE` from the roof, m (F1.2). Rising further (standing up
   * from the chair) fades the view.
   */
  headUp: number;
  /** Middle of the seat cushion's top, in its frame, m. */
  cushion: readonly [number, number, number];
  /**
   * How far above the eye point the player's eyes rest, m: the seat raised
   * under them while the eyepieces and controls built round the eye point
   * stay where they are (the gunner's, John 2026-11-28). The cushion is
   * already raised by it.
   */
  sitUp: number;
}

const DRIVER_FLOOR = 0;
const GUNNER_FLOOR = TURRET.basketFloor;
/**
 * The gunner's seat sits this much higher than the eye point the turret's
 * fittings are built round, m (John's headset note, 2026-11-28: raise it a
 * little to use the periscope comfortably). The periscope's window is met
 * that much lower, about as far up as the driver's; the gunsight's
 * eyepiece, at the eye point, is that much down, which the lean in to it
 * mostly covers (docs/crew-heights.md).
 */
export const GUNNER_SIT_UP = 0.04;
/**
 * How close the eyes come to a wall, the hood or the roof before the view
 * starts to fade, m: black `HEAD_FADE_DEPTH` later, 5 cm from it, where the
 * near clipping plane (iwsdk.config.json) would start to cut into it and
 * show what is behind. About the forehead's reach ahead of the eyes, so a
 * forehead at the brow pad is where the fade starts.
 */
export const EYE_CLEARANCE = 0.09;
/** How far the eyes may move where nothing stands in the way at eye height: past it the player has left the seat, m. */
export const OPEN_LEAN = 0.5;
/** How far the eyes may rise in a seat whose eye point is `eyeY`, under a roof at `roofY`, m. */
const headUpUnder = (roofY: number, eyeY: number) => roofY - EYE_CLEARANCE - eyeY;

/**
 * The driver sits front left in the hull, under a hatch, with the vision
 * slit in the hood 30 cm ahead of their eyes and room under the glacis for
 * the tillers and the gear lever (F1.5); leaning 20 cm in brings the brow
 * to its pad, and the left wall is 60 cm away. The gunner sits in the
 * turret basket right of the gun, with the breech on their left at chest
 * height and the gunsight's eyepiece 18 cm ahead of their eyes, a short
 * lean away (F1.9, F1.10); the eyes come to its eyecup, and the turret's
 * wall is 67 cm to their right. Both leans keep the hands on the controls
 * (docs/interior.md). The head boxes' edges were measured from the cabin's
 * meshes (test/interior.test.ts checks them); the periscope's and the
 * gunsight's eyepieces are left out, as the eyes are meant to meet them.
 */
export const SEATS: Readonly<Record<SeatId, Seat>> = {
  driver: {
    id: 'driver',
    label: 'Driver',
    frame: 'hull',
    floorY: DRIVER_FLOOR,
    eye: [-0.5, DRIVER_FLOOR + SEATED_EYE, -1.6],
    // The left wall; the hood's brow pad; open to the right and behind.
    headBox: [0.51, OPEN_LEAN, 0.2, OPEN_LEAN],
    // Under the hull roof (the hatch above opens in F2.1).
    headUp: headUpUnder(HULL.roof, DRIVER_FLOOR + SEATED_EYE),
    cushion: [-0.5, DRIVER_FLOOR + CUSHION_HEIGHT, -1.45],
    sitUp: 0,
  },
  gunner: {
    id: 'gunner',
    label: 'Gunner',
    frame: 'turret',
    floorY: GUNNER_FLOOR,
    eye: [0.4, GUNNER_FLOOR + SEATED_EYE, -0.2],
    // Open to the left, over the breech, and behind; the turret's wall; the gunsight's eyecup 2 cm ahead of the eyes.
    headBox: [OPEN_LEAN, 0.58, 0.16, OPEN_LEAN],
    headUp: headUpUnder(TURRET.roof, GUNNER_FLOOR + SEATED_EYE),
    cushion: [0.4, GUNNER_FLOOR + CUSHION_HEIGHT + GUNNER_SIT_UP, -0.08],
    sitUp: GUNNER_SIT_UP,
  },
};

/**
 * The driver's round hatch in the hull roof, over their head: its middle
 * (x, z) and its radius, m. Its front edge is 12 cm ahead of their eyes, so
 * the periscope's head stands on the roof in front of it; its middle is 18
 * cm ahead, under where the head comes up with the seat raised (F2.8). Round,
 * as John asked (2026-11-11, docs/exterior.md); square before.
 */
export const DRIVER_HATCH_ROUND = { x: SEATS.driver.eye[0], z: SEATS.driver.eye[2] + 0.18, radius: 0.3 } as const;

/** The square round the driver's hatch (x0, z0, x1, z1), m. */
export const DRIVER_HATCH = [
  DRIVER_HATCH_ROUND.x - DRIVER_HATCH_ROUND.radius,
  DRIVER_HATCH_ROUND.z - DRIVER_HATCH_ROUND.radius,
  DRIVER_HATCH_ROUND.x + DRIVER_HATCH_ROUND.radius,
  DRIVER_HATCH_ROUND.z + DRIVER_HATCH_ROUND.radius,
] as const;

/** The gunsight's eyepiece, in turret space, m: 18 cm ahead of the gunner's eyes, over the elevation wheel. */
export const SIGHT_EYEPIECE = [0.32, SEATS.gunner.eye[1], -0.38] as const;

/** The other seat. */
export function otherSeat(seat: SeatId): SeatId {
  return seat === 'driver' ? 'gunner' : 'driver';
}

/** A seat id from text (a URL, an event), or `fallback`. */
export function parseSeat(raw: unknown, fallback: SeatId): SeatId {
  return raw === 'driver' || raw === 'gunner' ? raw : fallback;
}

/** Which seat each player sits in. The host decides (docs/cabin.md). */
export interface Seating {
  host: SeatId;
  guest: SeatId;
}

/**
 * The host's answer when `who` asks for `seat`: they get it, and the other
 * player the other one. With two seats and two players, there is no other
 * way to share them.
 */
export function seatingWith(who: 'host' | 'guest', seat: SeatId): Seating {
  return who === 'host' ? { host: seat, guest: otherSeat(seat) } : { host: otherSeat(seat), guest: seat };
}

/** The seat's frame's turn about the vertical, rad: 0 for the hull, the turret's angle for the turret. */
function frameYaw(seat: Seat, turretYaw: number): number {
  return seat.frame === 'turret' ? turretYaw : 0;
}

/**
 * A point in the seat's frame, in hull space, written to `out`. Turret
 * space turns about the ring's centre by `turretYaw` (rad, positive turns
 * left, as Three.js turns about +Y).
 */
export function seatToHull(seat: Seat, turretYaw: number, p: readonly number[], out: [number, number, number]): [number, number, number] {
  if (seat.frame === 'hull') {
    out[0] = p[0];
    out[1] = p[1];
    out[2] = p[2];
    return out;
  }
  const c = Math.cos(turretYaw);
  const s = Math.sin(turretYaw);
  const x = p[0];
  const z = p[2];
  out[0] = x * c + z * s;
  out[1] = p[1];
  out[2] = -x * s + z * c + TURRET.z;
  return out;
}

/** A hull-space point in the seat's frame, written to `out` (the inverse of seatToHull). */
export function hullToSeat(seat: Seat, turretYaw: number, p: readonly number[], out: [number, number, number]): [number, number, number] {
  if (seat.frame === 'hull') {
    out[0] = p[0];
    out[1] = p[1];
    out[2] = p[2];
    return out;
  }
  const c = Math.cos(turretYaw);
  const s = Math.sin(turretYaw);
  const x = p[0];
  const z = p[2] - TURRET.z;
  out[0] = x * c - z * s;
  out[1] = p[1];
  out[2] = x * s + z * c;
  return out;
}

/**
 * Beyond the head box by more than this the player has left the seat (stood
 * up and stepped away, or the room's floor moved under them), m: the view
 * stays black and, after `OUT_OF_SEAT_SIGN_AFTER`, a sign says how to get
 * back. Nothing moves the seat: only the menu's Back in my seat, a change
 * of seats or the headset's own recentre do (John's play-test, 2026-11-15:
 * a far lean used to put him back in the seat, a jump of the view).
 */
export const OUT_OF_SEAT = 0.3;
/** How long the head stays out of the seat before the sign says how to get back, s. */
export const OUT_OF_SEAT_SIGN_AFTER = 1;
/** How far past the head box's edge, or over the roof stop, the view has faded to black, m: the eyes then 5 cm from the wall (`EYE_CLEARANCE`). */
export const HEAD_FADE_DEPTH = 0.04;

/**
 * How dark the view is with the head `depth` m past the box's edge or the
 * roof stop: 0 at the edge, 1 (black) from `HEAD_FADE_DEPTH`, easing in.
 */
export function headFade(depth: number): number {
  const t = Math.min(1, Math.max(0, depth / HEAD_FADE_DEPTH));
  return t * t * (3 - 2 * t);
}

/** Where the head is: inside its box, past the edge (the view fades), or far outside. */
export type HeadFix = 'inside' | 'fade' | 'out';

/**
 * Keeping the head in the seat's box. `head` is the head's hull-space
 * position (only x and z are used). Writes to `out` the hull-space x and z
 * from the head back to the box's edge (its length is how far out the head
 * is), and says where the head is:
 *
 * - 'inside': nothing to do (out is [0, 0]);
 * - 'fade': the eyes leant past the edge, up to a wall or the hood, so
 *   the view fades (`headFade`); the seat stays where the
 *   player calibrated it, and leaning back clears the view;
 * - 'out': the head is far outside (`OUT_OF_SEAT`): the player stood up
 *   and walked, or leant a long way. The view stays black and the seat
 *   stays put; the player leans back in, or chooses Back in my seat.
 */
export function headFix(seat: Seat, turretYaw: number, head: readonly number[], out: [number, number]): HeadFix {
  const local = hullToSeat(seat, turretYaw, head, tmpLocal);
  const [left, right, forward, back] = seat.headBox;
  const ex = seat.eye[0];
  const ez = seat.eye[2];
  const x = Math.min(ex + right, Math.max(ex - left, local[0]));
  const z = Math.min(ez + back, Math.max(ez - forward, local[2]));
  const dx = x - local[0];
  const dz = z - local[2];
  out[0] = 0;
  out[1] = 0;
  if (dx === 0 && dz === 0) {
    return 'inside';
  }
  if (Math.hypot(dx, dz) > OUT_OF_SEAT) {
    return 'out';
  }
  // The correction turned from seat space into hull space.
  const yaw = frameYaw(seat, turretYaw);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out[0] = dx * c + dz * s;
  out[1] = -dx * s + dz * c;
  return 'fade';
}
const tmpLocal: [number, number, number] = [0, 0, 0];

/**
 * How far over the seat's roof stop a head at height `headY` (hull space)
 * is, as a drop (m, 0 or less): the eyes may rise `seat.headUp` above the
 * eye point before the head meets the roof. Past it the view fades
 * (`headFade` of the drop's size).
 */
export function headDrop(seat: Seat, headY: number): number {
  return Math.min(0, seat.eye[1] + seat.headUp - headY);
}

/** Where the play space goes to put a player in a seat: its x, z and turn about the vertical (rad). */
export interface RigPlace {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Put a player in a seat: turn their play space so they face the seat's
 * way, and move it so their eyes are over the seat's eye point. `headX`,
 * `headZ` and `headYaw` are the head's position and heading in the play
 * space (as tracked, before the play space is placed). The height is left
 * to the body-height system, on top of the seat's floor.
 */
export function placeInSeat(seat: Seat, turretYaw: number, headX: number, headZ: number, headYaw: number, out: RigPlace): RigPlace {
  const eye = seatToHull(seat, turretYaw, seat.eye, tmpEye);
  return placeHead(eye[0], eye[2], frameYaw(seat, turretYaw), headX, headZ, headYaw, out);
}
const tmpEye: [number, number, number] = [0, 0, 0];

/**
 * Place the play space so the tracked head (`headX`, `headZ`, `headYaw` in
 * the play space) ends up over (`eyeX`, `eyeZ`) facing `facing` (rad, as
 * Three.js turns about +Y: 0 faces -Z, the tank's front).
 */
export function placeHead(
  eyeX: number,
  eyeZ: number,
  facing: number,
  headX: number,
  headZ: number,
  headYaw: number,
  out: RigPlace,
): RigPlace {
  const yaw = facing - headYaw;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // The head's offset from the play space's origin, turned as the play space will be.
  out.x = eyeX - (headX * c + headZ * s);
  out.z = eyeZ - (-headX * s + headZ * c);
  out.yaw = yaw;
  return out;
}

/**
 * Where a player stands outside the tank while HQ is up (John, 2026-12-13:
 * the big menu inside the cabin looked odd against the walls at different
 * depths), hull space, m. See docs/game-menu.md "HQ outside the tank".
 */
export const OUTSIDE = {
  /** Off the tank's front corner: the driver off the left (x negative), the gunner off the right, so a crew never share a spot. */
  x: 4.6,
  z: -6.8,
  /** Eyes above the ground: a standing adult's. */
  eye: 1.62,
  /** How far the player faces away from the tank (rad), so HQ stands beside it rather than hiding it. */
  aside: (40 * Math.PI) / 180,
} as const;

/**
 * Where `seat`'s player stands outside, and which way they face: towards
 * the tank, turned `OUTSIDE.aside` away from it, so the tank stands to the
 * right of HQ for the driver and to its left for the gunner.
 */
export function outsideSpot(seat: SeatId, out: RigPlace): RigPlace {
  const side = seat === 'driver' ? -1 : 1;
  out.x = side * OUTSIDE.x;
  out.z = OUTSIDE.z;
  // Facing the hull's middle is atan2(x, z) (facing yaw looks along (-sin, -cos)); the driver turns left of it, the gunner right.
  out.yaw = Math.atan2(out.x, out.z) - side * OUTSIDE.aside;
  return out;
}

/**
 * Where the play-space origin goes when the player turns by `angle` (rad,
 * positive turns left) about their head, so the head stays put. `out` gets
 * [x, z].
 */
export function turnAboutHead(
  originX: number,
  originZ: number,
  headX: number,
  headZ: number,
  angle: number,
  out: [number, number],
): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const ox = originX - headX;
  const oz = originZ - headZ;
  out[0] = headX + ox * c + oz * s;
  out[1] = headZ - ox * s + oz * c;
  return out;
}

/** Where a seated crewmate's hips are: on the cushion, a little back from its middle, in the seat's frame, m. */
export function hipPoint(seat: Seat, out: [number, number, number]): [number, number, number] {
  out[0] = seat.cushion[0];
  out[1] = seat.cushion[1] + 0.08;
  out[2] = seat.cushion[2] + 0.04;
  return out;
}

/** How long a player's ask to swap seats waits for the crewmate's word, s. */
export const SWAP_WAIT_SECONDS = 30;

/**
 * In a crew, seats change only when both players want to swap (plan
 * decision 5): the host keeps when each last asked (s on the host's clock,
 * -Infinity for never) and swaps the pair once both asks are fresh.
 */
export interface SwapAsks {
  host: number;
  guest: number;
}

/** Whether both players have asked to swap seats within `SWAP_WAIT_SECONDS` of `now`. */
export function swapAgreed(asks: SwapAsks, now: number): boolean {
  return now - asks.host <= SWAP_WAIT_SECONDS && now - asks.guest <= SWAP_WAIT_SECONDS;
}
