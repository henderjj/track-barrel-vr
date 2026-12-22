/**
 * The driver's station (F1.5, docs/driver-station.md): where the tillers,
 * the gear lever, the hand throttle, the parking brake (F1.18), the gauges and the vision slit's brow
 * pad are in the hull, how far each control moves, and how a control's
 * angle reads as the drive's controls (src/sim/tank-drive.ts) and back.
 * Engine-free, shared by the model, DriverStationSystem, the tests and,
 * from F1.13, the practice crewmate.
 *
 * Hull space as in src/sim/cabin.ts. Every control is a mechanism-kit
 * Lever (src/sim/mechanism.ts) on a mount that doesn't turn: lever space
 * is hull space moved to its pivot, so each swings fore and aft about X,
 * a positive angle tipping its top forwards (-Z).
 */

import { type Gear, DOWN_RPM, LEVER_ORDER, MAX_RPM, NEUTRAL, UP_RPM } from './gearbox.js';
import { SEATS } from './cabin.js';
import { BATTERY_VOLTS, CHOKE_COOLANT, HOT_COOLANT, RUNNING_VOLTS } from './engine.js';
import { TILLER } from './lever.js';
import type { ButtonSpec, LeverSpec, PullSpec, ToggleSpec } from './mechanism.js';

const DEG = Math.PI / 180;

/**
 * A tiller: spike S3's, which players drove a lane with (docs/spikes/s3-lever-feel.md):
 * 45 cm, the top 12 cm the handle, springing back upright with a tick at the middle. It
 * swings 20° each way (S3's went 25°), so full forwards stays within a seated arm's reach
 * (John's headset check, docs/interior.md).
 */
/** Held fully forwards (or back) a tiller jolts once at the stop, then stays still in the hand until pulled 3° off it (John, 22 December 2026). */
export const DRIVER_TILLER: LeverSpec = { ...TILLER, min: -20 * DEG, max: 20 * DEG, firmStop: 3 * DEG };

/** How far apart the gear lever's notches are. */
export const GEAR_STEP = 8 * DEG;
/** The gear lever's notch for each gear (F1.16): back to front reverse, neutral, 1st to 5th, GEAR_STEP apart, 2nd upright. */
export const GEAR_ANGLES: Readonly<Record<Gear, number>> = (() => {
  const angles = {} as Record<Gear, number>;
  LEVER_ORDER.forEach((gear, i) => (angles[gear] = (i - 3) * GEAR_STEP));
  return angles;
})();
/**
 * The gear lever: 40 cm, the top 10 cm the handle, with a notch for each
 * gear that it drops into when let go: reverse furthest back, then neutral,
 * then 1st to 5th forwards (F1.16; F1.5's had low, neutral and high).
 */
export const GEAR_LEVER: LeverSpec = {
  length: 0.4,
  gripLength: 0.1,
  min: GEAR_ANGLES[LEVER_ORDER[0]] - 3 * DEG,
  max: GEAR_ANGLES[LEVER_ORDER[LEVER_ORDER.length - 1]] + 3 * DEG,
  rest: 0,
  spring: 12,
  detents: LEVER_ORDER.map((gear) => GEAR_ANGLES[gear]),
  deadband: 0,
  notches: LEVER_ORDER.map((gear) => GEAR_ANGLES[gear]),
};
/** The lever is in a gear within this of its notch; anywhere else it is between gears (neutral). */
export const IN_GEAR = 3.5 * DEG;

/**
 * The hand throttle: a friction lever (it stays where it is left) on a
 * quadrant on the left wall, 24 cm with an 8 cm handle; upright is idle and
 * 40° forwards is full, with ticks at a third and two thirds.
 */
export const HAND_THROTTLE: LeverSpec = {
  length: 0.24,
  gripLength: 0.08,
  min: 0,
  max: 40 * DEG,
  rest: 0,
  spring: 0,
  detents: [(40 / 3) * DEG, (80 / 3) * DEG],
  deadband: 0,
};

/**
 * The parking brake (F1.18, docs/parking-brake.md): a 42 cm lever on a post
 * from the floor just left of the left tiller's pedestal, where the M4A4's
 * is (TM 9-754, figure 9). Off, it lies 35° forwards; pull it up and back
 * and its ratchet clicks every 4° and holds it wherever it is let go; on
 * from PARKING_BRAKE_ON back. To let it off, hold the trigger and push it
 * forwards: the trigger squeezes the release latch on the handle's front,
 * which lifts the ratchet's pawl by a rod down the lever, and a hand on the
 * handle is drawn with its index finger resting on the latch (John's
 * headset note, 20 November 2026), pointing the way the lever moves (his
 * note of 21 November).
 */
export const PARKING_BRAKE: LeverSpec = {
  length: 0.42,
  gripLength: 0.1,
  min: -8 * DEG,
  max: 35 * DEG,
  rest: 35 * DEG,
  spring: 0,
  detents: Array.from({ length: 10 }, (_, i) => (28 - 4 * i) * DEG),
  deadband: 0,
  ratchet: -1,
  // Held 7 cm under the handle's top: the index finger, 3 cm above the fist's middle, round the latch's foot.
  latch: { fist: 0.35 },
};
/** The brake holds from here back, radians; where it is drawn on for the crewmate. */
export const PARKING_BRAKE_ON = 20 * DEG;
export const PARKING_BRAKE_SET = 0;
/** The post it stands on: its pivot inside the top, m. */
export const BRAKE_POST = { halfWidth: 0.025, depth: 0.06 } as const;

/** The tillers' and the gear lever's `handUse` names (the mechanism kit's). */
export const TILLER_NAMES = { left: 'driver-tiller-left', right: 'driver-tiller-right' } as const;
export const GEAR_LEVER_NAME = 'gear-lever';
/** Each engine control's `handUse` name (F1.17): pressed, not held, so HoldKind.None. */
export const ENGINE_NAMES = {
  battery: 'driver-battery',
  ignition: 'driver-ignition',
  choke: 'driver-choke',
  starter: 'driver-starter',
  siren: 'driver-siren',
} as const;

/**
 * Whether a hand on `use` (its `handUse`) works a pedal with its trigger
 * (John's headset test, 31 October 2026: picking menu options pressed the
 * accelerator): a hand on a tiller or the gear lever; the clutch also from
 * a hand on the switch strip, so the engine restarts in gear with the
 * clutch held. Not a hand on anything else (the parking brake's trigger is
 * its release). A hand holding nothing counts only while the sticks drive.
 */
export function pedalHandUse(use: string | null, clutch: boolean, tillersHeld: boolean): boolean {
  if (use === null) return !tillersHeld;
  if (use === TILLER_NAMES.left || use === TILLER_NAMES.right || use === GEAR_LEVER_NAME) return true;
  return (
    clutch &&
    (use === ENGINE_NAMES.battery ||
      use === ENGINE_NAMES.ignition ||
      use === ENGINE_NAMES.choke ||
      use === ENGINE_NAMES.starter ||
      use === ENGINE_NAMES.siren)
  );
}

/** How far each tiller's pivot is to the side of the driver's eyes, m: outside the knees. */
export const TILLER_SIDE = 0.21;
/** How far each tiller's pivot is under the driver's eyes, m (spike S3's rig had it 1 m under them): the handles 42 cm under the eyes. */
export const TILLER_DROP = 0.81;
/** How far each tiller's pivot is ahead of the driver's eyes, m: the handles 32 cm ahead upright, 45 cm pushed fully forwards and 19 cm pulled back. */
export const TILLER_AHEAD = 0.32;

/** The gearbox's hump beside the driver's legs: its sides, its top and its ends, hull space, m. */
export const GEARBOX = { x0: -0.2, x1: 0.3, top: 0.27, z0: -2.4, z1: -1.1 } as const;

export type DriverControlId = 'tillerLeft' | 'tillerRight' | 'gear' | 'throttle' | 'brake';
export const DRIVER_CONTROL_IDS: readonly DriverControlId[] = ['tillerLeft', 'tillerRight', 'gear', 'throttle', 'brake'];

/** Each control's spec and its pivot in hull space, m. */
export const DRIVER_CONTROLS: Readonly<Record<DriverControlId, { spec: LeverSpec; pivot: readonly [number, number, number] }>> = (() => {
  const [ex, ey, ez] = SEATS.driver.eye;
  return {
    // Either side of the knees, the handles where seated hands rest with the elbows bent: 42 cm under the
    // eyes and 32 cm ahead, so full forwards needs no lean and the eyes stay at the slit (docs/interior.md).
    tillerLeft: { spec: DRIVER_TILLER, pivot: [ex - TILLER_SIDE, ey - TILLER_DROP, ez - TILLER_AHEAD] },
    tillerRight: { spec: DRIVER_TILLER, pivot: [ex + TILLER_SIDE, ey - TILLER_DROP, ez - TILLER_AHEAD] },
    // On the gearbox's hump at the driver's right knee.
    gear: { spec: GEAR_LEVER, pivot: [GEARBOX.x0 + 0.1, GEARBOX.top, ez - 0.35] },
    // On its quadrant against the left wall, by the driver's left knee, under the instrument box.
    throttle: { spec: HAND_THROTTLE, pivot: [-0.98, ey - 0.79, ez - 0.25] },
    // On its post just left of the left tiller's pedestal, the handle by the left knee: a hand drops to it off the tiller.
    brake: { spec: PARKING_BRAKE, pivot: [ex - 0.32, ey - 0.97, ez - 0.28] },
  };
})();

/** The quadrant box the hand throttle stands on, against the left wall, m. */
export const THROTTLE_QUADRANT = { halfWidth: 0.06, height: 0.1, depth: 0.2 } as const;

/** The pedestals the tillers stand on, from the floor: their pivots are inside the top, m. */
export const TILLER_PEDESTAL = { halfWidth: 0.04, depth: 0.12, above: 0.03 } as const;

/**
 * The instrument box: in front of the driver, standing on the glacis
 * between the tillers like a dashboard, a glance down from the slit (John's
 * headset check; the M4A4's is on the left front, TM 9-754 figure 9, where
 * ours was). Tilted back so its face looks at the eyes. Its face's middle
 * (hull space) and size, m. Five dials in two rows, three over two, and a
 * plate in the bottom row's third place saying which way the gear lever goes.
 */
export const PANEL = (() => {
  const centre = [-0.5, SEATS.driver.eye[1] - 0.35, -2.06] as const;
  const [ex, ey, ez] = SEATS.driver.eye;
  const dx = ex - centre[0];
  const dz = ez - centre[2];
  return {
    centre,
    width: 0.28,
    height: 0.16,
    /** Its turn about +Y from facing the hull's rear, and its tilt back from upright, so the face looks at the eyes, radians. */
    yaw: Math.atan2(dx, dz),
    tilt: Math.atan2(ey - centre[1], Math.hypot(dx, dz)),
    /** Each dial's radius, how far apart their middles are across a row, and how far apart the rows are, m. */
    dialRadius: 0.036,
    dialSpacing: 0.085,
    rowSpacing: 0.08,
    /** How far up the face the rows' middle is, from its middle, m. */
    dialY: 0.0,
  };
})();

/**
 * What a coloured band on a dial's rim means (John, 10 November 2026: the
 * gauges should say what a reading means, not only what it is): cold (blue)
 * an engine that needs the choke; normal (green) where it should run; caution (amber) a reading to act on
 * soon; danger (red) one to act on now. docs/gauge-zones.md.
 */
export type ZoneKind = 'cold' | 'normal' | 'caution' | 'danger';
/** A band on a dial's rim, in the dial's units, `from` below `to`. */
export interface DialZone {
  from: number;
  to: number;
  kind: ZoneKind;
}
/** Each kind's paint on the cream faces, picked to tell apart in the dim hull. */
export const ZONE_COLORS: Readonly<Record<ZoneKind, string>> = {
  cold: '#2f6fd0',
  normal: '#2f9a3c',
  caution: '#e0a020',
  danger: '#d02a22',
};

/**
 * The coolant's red, °C: boiling under the radiator's cap, where the TEMP
 * lamp lights. Hotter than the engine runs at full revs (COOLANT_FULL,
 * 92 °C); only an engine labouring in a low gear gets there (F3.7,
 * docs/overheating.md).
 */
export const OVERHEAT_COOLANT = HOT_COOLANT;
/** Oil pressure under this is too low for a running engine, bar: only a stopping or stopped engine's needle drops there (a hot idle reads about 1.1). */
export const LOW_OIL = 0.6;
/** The oil pressure's green: from just under a hot idle's to a cold engine's at full revs, bar. */
export const OIL_NORMAL = { from: 1, to: 5.2 } as const;
/** Fuel under this share is low: about 24 minutes left at full revs. */
export const LOW_FUEL = 0.2;
/** The voltmeter's green, the generator charging round RUNNING_VOLTS, and its amber, the battery alone round BATTERY_VOLTS, V. */
export const VOLTS_CHARGING = { from: RUNNING_VOLTS - 2, to: RUNNING_VOLTS + 2 } as const;
export const VOLTS_BATTERY = { from: BATTERY_VOLTS - 2, to: VOLTS_CHARGING.from } as const;

/** A dial: what it reads, its range, the face's numbers and its coloured bands. Needles sweep clockwise through DIAL_SWEEP from the bottom left. */
export interface Dial {
  id: 'speed' | 'rpm' | 'coolant' | 'oil' | 'fuel' | 'volts';
  label: string;
  min: number;
  max: number;
  /** Numbered marks on the face, in the dial's units. */
  marks: readonly number[];
  /** How a mark's number is written on the face. */
  text: (mark: number) => string;
  /** Coloured bands round the rim, lowest first, apart, inside min to max; none on the speedometer. */
  zones: readonly DialZone[];
}

/** The gauges, left to right. */
export const DIALS: readonly Dial[] = [
  { id: 'speed', label: 'KM/H', min: 0, max: 40, marks: [0, 10, 20, 30, 40], text: String, zones: [] },
  {
    id: 'rpm',
    label: 'RPM ×100',
    min: 0,
    max: 3000,
    marks: [0, 500, 1000, 1500, 2000, 2500, 3000],
    text: (m) => String(m / 100),
    // Green where the automatic box keeps it; amber above where it changes up; red past the governor's top, which the needle stops at.
    zones: [
      { from: DOWN_RPM, to: UP_RPM, kind: 'normal' },
      { from: UP_RPM, to: MAX_RPM, kind: 'caution' },
      { from: MAX_RPM, to: 3000, kind: 'danger' },
    ],
  },
  {
    id: 'coolant',
    label: 'WATER °C',
    min: 0,
    max: 120,
    marks: [0, 30, 60, 90, 120],
    text: String,
    // Blue needs the choke to start; red boils. Nothing between (John, 12 November 2026: a green band ending short of the red looked odd).
    zones: [
      { from: 0, to: CHOKE_COOLANT, kind: 'cold' },
      { from: OVERHEAT_COOLANT, to: 120, kind: 'danger' },
    ],
  },
  {
    id: 'oil',
    label: 'OIL BAR',
    min: 0,
    max: 6,
    marks: [0, 2, 4, 6],
    text: String,
    zones: [
      { from: 0, to: LOW_OIL, kind: 'danger' },
      { from: OIL_NORMAL.from, to: OIL_NORMAL.to, kind: 'normal' },
    ],
  },
  {
    id: 'fuel',
    label: 'FUEL',
    min: 0,
    max: 1,
    marks: [0, 0.5, 1],
    text: (m) => (m === 0 ? 'E' : m === 1 ? 'F' : '½'),
    zones: [{ from: 0, to: LOW_FUEL, kind: 'danger' }],
  },
];

/** The band a reading of `value` falls in on `dial`, or null between bands; a value on the edge of two is in the upper one. */
export function zoneOf(dial: Dial, value: number): ZoneKind | null {
  let found: ZoneKind | null = null;
  for (const z of dial.zones) if (value >= z.from && value <= z.to) found = z.kind;
  return found;
}
/** A needle's sweep from its dial's minimum to its maximum, clockwise, radians; it starts at the bottom left. */
export const DIAL_SWEEP = 270 * DEG;

/** How many dials the top row holds; the rest go under its first ones, left to right. */
export const TOP_ROW = 3;
/** The gear plate's place: the bottom row's third. */
export const GEAR_PLATE = TOP_ROW + 2;

/**
 * The gear indicator (John's headset test, 31 October 2026: the gear is
 * hard to judge from the lever): a lit window in the gear plate showing
 * the gear the box has engaged (R, N, 1 to 5), its size, its middle's
 * height above the plate's middle and how far it stands proud of the face,
 * m (3 mm or more, test/z-fighting.test.ts). It is a game's aid: a
 * Sherman's driver had only the lever's gate.
 */
export const GEAR_READOUT = { width: 0.034, height: 0.03, y: 0.003, proud: 0.004 } as const;

/**
 * The trip counter (John, 2026-12-01, docs/navigator.md): a window of four
 * figures in the speedometer, below its middle where the needle never
 * goes, counting the metres run since the commander's last map order, so
 * the driver can count off the ordered distance. A Sherman's speedometer
 * had a mileage counter in the same place; this one is zeroed by each
 * order rather than by a knob. Its size and its middle's height below the
 * dial's middle, m. Since John's headset check (4 December 2026: it looked
 * to float in front of the dial) it is a window cut in the face with the
 * drums `sunk` behind it, in a dark well, and a steel `rim` painted round
 * it flush on the face, as a real mileage counter is seen through its dial.
 * The drums are 3 mm behind the face and 3 mm in front of the housing
 * (FACE_GAP, 6 mm), test/z-fighting.test.ts; the needles stand NEEDLE_GAP
 * in front and never sweep through the bottom quarter it sits in.
 */
export const TRIP_COUNTER = { width: 0.024, height: 0.009, y: -0.025, sunk: 0.003, rim: 0.0015 } as const;
/** The speedometer's name sits this far above its middle, a share of the radius, out of the trip counter's way (the other dials' sit 0.62 below). */
export const SPEED_LABEL_Y = 0.3;

/** The trip counter's reading: whole metres since it was zeroed, rolling over past 9999 as a drum does. */
export function tripMetres(odometer: number, zero: number): number {
  return Math.floor(Math.max(0, odometer - zero)) % 10000;
}

/** The trip counter's four figures for a reading. */
export function tripFigures(metres: number): string {
  return String(metres).padStart(4, '0');
}

/** Each dial's middle in panel space (x right, y up the face), m; index GEAR_PLATE is the gear plate's. */
export function dialCentre(index: number, out: [number, number]): [number, number] {
  const row = index < TOP_ROW ? 0 : 1;
  const column = row === 0 ? index : index - TOP_ROW;
  out[0] = (column - (TOP_ROW - 1) / 2) * PANEL.dialSpacing;
  out[1] = PANEL.dialY + (row === 0 ? 1 : -1) * (PANEL.rowSpacing / 2);
  return out;
}

/** A needle's angle clockwise from straight up for `value` on `dial`, radians, pinned at its ends. */
export function needleAngle(dial: Dial, value: number): number {
  const t = Math.min(1, Math.max(0, (value - dial.min) / (dial.max - dial.min)));
  return -DIAL_SWEEP / 2 + t * DIAL_SWEEP;
}

/** A dial's value from a needle angle (the inverse of needleAngle within its range), for the tests. */
export function dialValue(dial: Dial, angle: number): number {
  return dial.min + ((angle + DIAL_SWEEP / 2) / DIAL_SWEEP) * (dial.max - dial.min);
}

/**
 * The switch panel (F1.17, docs/engine.md): a strip of the instrument box
 * under the dials, the same tilt and turn, with the voltmeter, the warning
 * lamps, and the engine's switches and buttons, pressed with a fingertip
 * (or held in by a fist squeezed on them). Panel space as the dials'; the
 * strip's middle is `y` up the face from the panel's middle, m.
 */
export const SWITCH_PANEL = {
  y: -0.127,
  width: 0.3,
  height: 0.07,
  /** The caps' and the lamps' middles above the strip's middle, and the labels' under it, m. */
  capY: 0.008,
  labelY: -0.024,
} as const;

/** The instrument box's housing: round the dials' face and the switch strip, m (panel space; FACE_GAP behind them). */
export const PANEL_HOUSING = (() => {
  const top = PANEL.height / 2 + 0.015;
  const bottom = SWITCH_PANEL.y - SWITCH_PANEL.height / 2 - 0.015;
  return { width: SWITCH_PANEL.width + 0.02, top, bottom, middle: (top + bottom) / 2, height: top - bottom };
})();

export type EngineControlId = 'battery' | 'ignition' | 'choke' | 'starter' | 'siren';
export const ENGINE_CONTROL_IDS: readonly EngineControlId[] = ['battery', 'ignition', 'choke', 'starter', 'siren'];

/**
 * The switches that stay where they are put (battery, ignition): toggle
 * switches since John's headset test (31 October 2026), as a Sherman's
 * master and ignition switches were. Flicked up with a fingertip they are
 * on, down off; a fist squeezed on one flips it.
 */
export const PANEL_TOGGLE: ToggleSpec = { length: 0.024, radius: 0.0032, lean: 25 * DEG };
/**
 * The choke (John, 31 October 2026): pulled out, as on a WWII petrol
 * engine, to start cold and eased in as it warms; it clicks half out and
 * stays wherever it is left. Since John's headset test (1 November 2026) a
 * T-handle 7 cm across with 5 cm of travel, gripped to pull it and to push
 * it, on a plate of its own under the strip's left end.
 */
export const CHOKE_KNOB: PullSpec = { radius: 0.008, depth: 0.016, travel: 0.05, detents: [0.5], bar: 0.07 };
/** The handle's back stands this far proud of its plate's face pushed in, m (test/z-fighting.test.ts). */
export const KNOB_PROUD = 0.003;
/**
 * The choke's plate, hung from the instrument box's housing under the
 * strip's left end, apart from the switches: its middle (strip x, and y
 * from the strip's middle), size and how deep it is, m; its face is level
 * with the strip's. The handle stands out of it at `handleY`, its label
 * painted under it at `labelY`.
 */
export const CHOKE_PLATE = { x: -0.1, y: -0.08, width: 0.1, height: 0.06, depth: 0.012, handleY: -0.075, labelY: -0.1 } as const;
/** The starter: a big push button, held in with a fingertip or a fist (John's headset test: the old one was too small). */
export const STARTER_BUTTON: ButtonSpec = { radius: 0.018, travel: 0.008, latching: false };
/** The siren's push button, held in. */
export const PANEL_BUTTON: ButtonSpec = { radius: 0.011, travel: 0.007, latching: false };

/**
 * An engine control: a toggle switch or a push button, where across the strip (panel x, m) and,
 * off the strip's row, how far up from its middle, its label and its colour.
 */
export type EngineControl = { x: number; y?: number; label: string; color: number } & (
  | { kind: 'toggle'; spec: ToggleSpec }
  | { kind: 'button'; spec: ButtonSpec }
  | { kind: 'pull'; spec: PullSpec }
);

/** The engine controls, left to right after the lamps: two toggles, the starter and the siren; and the choke on its plate under them. */
export const ENGINE_CONTROLS: Readonly<Record<EngineControlId, EngineControl>> = {
  battery: { kind: 'toggle', spec: PANEL_TOGGLE, x: -0.036, label: 'BATTERY', color: 0x3a6fa8 },
  ignition: { kind: 'toggle', spec: PANEL_TOGGLE, x: 0, label: 'IGNITION', color: 0xc9a227 },
  choke: { kind: 'pull', spec: CHOKE_KNOB, x: CHOKE_PLATE.x, y: CHOKE_PLATE.handleY, label: 'CHOKE', color: 0xd8d2bf },
  starter: { kind: 'button', spec: STARTER_BUTTON, x: 0.08, label: 'STARTER', color: 0x2f8a3a },
  siren: { kind: 'button', spec: PANEL_BUTTON, x: 0.126, label: 'SIREN', color: 0xa83228 },
};
/** A cap's face, out, stands this far in front of the strip's face, m: pushed fully in it stays 3 mm proud (test/z-fighting.test.ts). */
export const CAP_PROUD = 0.004;

/** The voltmeter: a small dial at the strip's left, 0 to 32 V (F1.17). */
export const VOLTMETER = { x: -0.12, radius: 0.024, min: 0, max: 32, marks: [0, 8, 16, 24, 32] } as const;
/** The voltmeter as a Dial, for the needle's sums. */
export const VOLT_DIAL: Dial = {
  id: 'volts',
  label: 'VOLTS',
  min: VOLTMETER.min,
  max: VOLTMETER.max,
  marks: VOLTMETER.marks,
  text: String,
  // Amber on the battery alone (the starter dips it under), green with the generator charging.
  zones: [
    { from: VOLTS_BATTERY.from, to: VOLTS_BATTERY.to, kind: 'caution' },
    { from: VOLTS_CHARGING.from, to: VOLTS_CHARGING.to, kind: 'normal' },
  ],
};

export type LampId = 'temp' | 'oil' | 'generator' | 'brake';
/**
 * The warning lamps, in a column between the voltmeter and the switches
 * (F1.17): oil pressure and generator, lit with the battery on and the
 * engine stopped; the parking brake's comes with F1.18, and the coolant's
 * TEMP, lit from HOT_COOLANT, at the top with F3.7 (amber, to tell it from
 * the red ones). Panel x, each one's height from the strip's middle, its
 * label and lit colour.
 */
export const LAMPS: readonly { id: LampId; x: number; y: number; label: string; color: number }[] = [
  { id: 'temp', x: -0.086, y: 0.024, label: 'TEMP', color: 0xffa020 },
  { id: 'oil', x: -0.086, y: 0.008, label: 'OIL', color: 0xff3b2a },
  { id: 'generator', x: -0.086, y: -0.008, label: 'GEN', color: 0xff3b2a },
  { id: 'brake', x: -0.086, y: -0.024, label: 'BRAKE', color: 0xff3b2a },
];
/** The TEMP lamp is lit with the battery on and the coolant at least this hot, °C (F3.7). */
export const TEMP_LAMP_COOLANT = HOT_COOLANT;
/** A lamp's lens: its radius and how far it stands proud of the strip's face, m. */
export const LAMP = { radius: 0.006, proud: 0.005 } as const;

/** A point on the switch strip (x across, y up from its middle) in panel space. */
export function onSwitchPanel(x: number, y: number, out: [number, number]): [number, number] {
  out[0] = x;
  out[1] = SWITCH_PANEL.y + y;
  return out;
}

/** The vision slit's brow pad and frame in the hood's face (docs/driver-station.md#vision-slit), m. */
export const SLIT_FRAME = {
  /** The steel frame's bars round the slit: how wide, how far into the cabin, and how far back from the opening's edges. */
  bar: 0.03,
  depth: 0.03,
  inset: 0.009,
  /** The leather brow pad over the frame: its bottom above the slit's top, its height and its depth. */
  padAbove: 0.04,
  padHeight: 0.035,
  padDepth: 0.06,
} as const;

/** The gear the lever is in at `angle`: the gear whose notch it is within IN_GEAR of, or neutral between them. */
export function gearOfLever(angle: number): Gear {
  for (const gear of LEVER_ORDER) if (Math.abs(angle - GEAR_ANGLES[gear]) <= IN_GEAR) return gear;
  return NEUTRAL;
}

/** The hand throttle's setting at `angle`: 0 upright (idle) to 1 fully forwards. */
export function throttleOf(angle: number): number {
  const { min, max } = HAND_THROTTLE;
  return Math.min(1, Math.max(0, (angle - min) / (max - min)));
}

/** The parking brake holds with its lever at `angle`. */
export function parkingBrakeOf(angle: number): boolean {
  return angle <= PARKING_BRAKE_ON;
}

/** Where the parking brake's lever stands, on or off, radians. */
export function parkingBrakeAngle(on: boolean): number {
  return on ? PARKING_BRAKE_SET : PARKING_BRAKE.max;
}

/** Where the hand throttle stands for `throttle` (0 to 1), radians. */
export function throttleAngle(throttle: number): number {
  const { min, max } = HAND_THROTTLE;
  return min + Math.min(1, Math.max(0, throttle)) * (max - min);
}

/**
 * Where a tiller stands for a drive demand (-1 to 1), radians: the inverse
 * of Lever.demand() outside its deadband, upright for none. For drawing
 * the crewmate's tillers, and this player's while the sticks drive.
 */
export function tillerAngle(demand: number, brakesOnly = false): number {
  const { rest, min, max, deadband } = DRIVER_TILLER;
  // With a Sherman's controls the tillers only brake: they rest against their forward stop.
  const d = Math.min(brakesOnly ? 0 : 1, Math.max(-1, demand));
  if (d === 0) return rest;
  return d > 0 ? rest + deadband + d * (max - rest - deadband) : rest - deadband + d * (rest - min - deadband);
}

/**
 * A point in panel space (x right along the face, y up it, z out of it
 * towards the driver) in hull space, into `out`. The face tilts back about
 * its X, then turns about +Y (Three.js: rotation.set(-tilt, yaw, 0, 'YXZ')).
 */
export function panelToHull(p: readonly number[], out: [number, number, number]): [number, number, number] {
  const c = Math.cos(-PANEL.tilt);
  const s = Math.sin(-PANEL.tilt);
  const y = p[1] * c - p[2] * s;
  const z = p[1] * s + p[2] * c;
  const cy = Math.cos(PANEL.yaw);
  const sy = Math.sin(PANEL.yaw);
  out[0] = PANEL.centre[0] + p[0] * cy + z * sy;
  out[1] = PANEL.centre[1] + y;
  out[2] = PANEL.centre[2] - p[0] * sy + z * cy;
  return out;
}
