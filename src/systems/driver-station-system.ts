import {
  CanvasTexture,
  createSystem,
  Group,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from '@iwsdk/core';
import { createConvoyGrip } from '../scene-assets/convoy-seat.scene-asset.js';
import {
  createDialFaceGeometry,
  createGearReadout,
  createLamp,
  createNeedle,
  createTripCounter,
  LAMP_DARK,
  tripCounterCentre,
} from '../scene-assets/driver-station.scene-asset.js';
import { CONVOY_GRIP, CONVOY_GRIP_OFFSET } from '../sim/convoy-seat.js';
import {
  createButtonCap,
  createLever,
  createLeverLatch,
  createPullKnob,
  createToggleBat,
  createToggleNut,
  LATCH,
  latchHinge,
} from '../scene-assets/mechanism.scene-asset.js';
import { createClutchPushRod, createPedal } from '../scene-assets/interior-fittings.js';
import { PEDAL_IDS, PEDALS, type PedalId, pedalTurn } from '../sim/interior-fittings.js';
import {
  CAP_PROUD,
  CHOKE_PLATE,
  DRIVER_TILLER,
  KNOB_PROUD,
  type Dial,
  dialCentre,
  DIALS,
  DRIVER_CONTROL_IDS,
  DRIVER_CONTROLS,
  type DriverControlId,
  ENGINE_CONTROL_IDS,
  ENGINE_CONTROLS,
  type EngineControlId,
  GEAR_ANGLES,
  gearOfLever,
  type LampId,
  LAMPS,
  TEMP_LAMP_COOLANT,
  needleAngle,
  onSwitchPanel,
  PANEL,
  parkingBrakeAngle,
  parkingBrakeOf,
  GEAR_PLATE,
  GEAR_READOUT,
  SPEED_LABEL_Y,
  TRIP_COUNTER,
  tripFigures,
  tripMetres,
  SWITCH_PANEL,
  throttleAngle,
  throttleOf,
  tillerAngle,
  TILLER_NAMES,
  ENGINE_NAMES,
  GEAR_LEVER_NAME,
  VOLT_DIAL,
  VOLTMETER,
  ZONE_COLORS,
  type ZoneKind,
  zoneOf,
} from '../sim/driver-station.js';
import { chokeLevel, volts } from '../sim/engine.js';
import { Button, Lever, MechEvent, PullKnob, Toggle } from '../sim/mechanism.js';
import { type Gear, GEARS, gearFits, NEUTRAL, realControls } from '../sim/gearbox.js';
import { type DriverControls, oilPressure, type TankDrive } from '../sim/tank-drive.js';
import { drive, engineStart, gearboxMode, setGear, shownDriverState, shownDriverControls } from './drive-system.js';
import { handUse } from './grip-system.js';
import { HoldKind } from './hand-lock.js';
import { buzz } from './haptics.js';
import { addControl, type Control, letGo } from './mechanism-system.js';
import { convoyUp } from './convoy-seat-system.js';
import { ride } from './ride-system.js';
import { seating } from './seating.js';
import { settings } from '../settings.js';
import { frameDelta } from '../sim/frame-clock.js';

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];
const DEG = Math.PI / 180;

/** Each control's `handUse` name and HoldKind. */
const NAMES: Record<DriverControlId, string> = {
  tillerLeft: TILLER_NAMES.left,
  tillerRight: TILLER_NAMES.right,
  gear: GEAR_LEVER_NAME,
  throttle: 'hand-throttle',
  brake: 'parking-brake',
};
const KINDS: Record<DriverControlId, number> = {
  tillerLeft: HoldKind.TillerLeft,
  tillerRight: HoldKind.TillerRight,
  gear: HoldKind.GearLever,
  throttle: HoldKind.HandThrottle,
  brake: HoldKind.ParkingBrake,
};

/** The voltmeter's needle is the dials' made smaller, and swings to a new reading at this rate, 1/s. */
const VOLT_NEEDLE_SCALE = 0.55;
const VOLT_RATE = 6;
/** With the battery off the dials' faces are this dark: the box's lamps light them. */
const UNLIT = 0.3;
/** The switch strip's face canvas, px. */
const STRIP_PX_W = 1024;
const STRIP_PX_H = Math.round((STRIP_PX_W * SWITCH_PANEL.height) / SWITCH_PANEL.width);

/** A toggle's bat swings to where its switch is at this rate, 1/s (on the crewmate's page, or set by a key). */
const TOGGLE_FOLLOW = 40;
/** The crewmate's levers ease to where their packets put them at this rate, 1/s (packets come 45 times a second). */
const FOLLOW_RATE = 20;
/** The pedals ease to how far they are pressed at this rate, 1/s (a foot is quick, but the packets come 45 times a second). */
const PEDAL_RATE = 18;
/** The parking brake's latch springs in and out at this rate, 1/s. */
const LATCH_RATE = 30;
/** While the gears grind, a rough buzz in each hand on a driver's control this often, s. */
const GRIND_EVERY = 0.08;
/** The dials' face canvas, px. */
const FACE_PX_W = 1024;
/** How wide a dial's coloured bands are, a share of its radius: they end at the rim's inside, under the short marks. */
const ZONE_WIDTH = 0.12;
const FACE_PX_H = Math.round((FACE_PX_W * PANEL.height) / PANEL.width);

/** The commander's map order (NavigatorSystem) asks for the trip counter to be zeroed: done at the next draw, from the odometer as drawn. */
let tripZeroAsked = false;

/** Zero the driver's trip counter (each map order, docs/navigator.md). */
export function zeroTripCounter(): void {
  tripZeroAsked = true;
}

/** Leaving a game for HQ: the hand throttle closed at the next frame, unless a hand holds it. */
let throttleCloseAsked = false;

/**
 * The driver's controls as a parked tank's are found (leaving a game for
 * HQ, docs/tank-park.md): the gear lever in neutral, the hand throttle
 * closed, the parking brake as the game starts (on, unless `brake=0`), the
 * battery and ignition off and the choke in. Each page does its own: on the
 * driver's page these drive the tank, and another page's follow the tank's.
 */
export function parkDriverControls(): void {
  setGear(NEUTRAL);
  drive.parkingBrake = settings.brake;
  drive.battery = false;
  drive.ignition = false;
  drive.choke = 0;
  drive.throttle = 0;
  throttleCloseAsked = true;
}

interface StationDebug {
  /** Each control's `window.__mechanisms` name. */
  names: Record<DriverControlId, string>;
  /** Each lever's angle (degrees) and who holds it, what the station reads from them, and how often the gears ground. */
  state(): {
    angles: Record<DriverControlId, number>;
    heldBy: Record<DriverControlId, Side | 'both' | null>;
    left: number;
    right: number;
    gear: number;
    throttle: number;
    parkingBrake: boolean;
    /** The parking brake's pawl is lifted (the holding hand's trigger). */
    brakeFreed: boolean;
    tillersHeld: boolean;
    grinds: number;
    shifts: number;
    usable: boolean;
    /** What the gear indicator shows ('R', 'N', '1' to '5'; '' before the tank is drawn), and whether it is lit red for a grind. */
    readout: string;
    readoutGrinding: boolean;
    /** What the trip counter shows ('' before the tank is drawn), metres since the last map order. */
    trip: string;
    /** How far each pedal is drawn pressed, 0 to 1 (the clutch and accelerator the tank runs on), and the parking brake's latch squeezed. */
    pedals: Record<PedalId, number>;
    latch: number;
  };
  /** What each gauge's needle points at, in its dial's units (speed km/h, rpm, coolant °C, oil bar, fuel 0-1, volts). */
  gauges(): Record<Dial['id'], number>;
  /** The coloured band each gauge's reading (as gauges()) is in, null between bands, and each dial's bands (docs/gauge-zones.md). */
  zones(): { at: Record<Dial['id'], ZoneKind | null>; bands: Record<Dial['id'], Dial['zones']> };
  /** The instrument box (F1.17): each switch and button's kit name, whether it is on (pressed in), how often pressed, and the lamps lit. */
  engine(): {
    names: Record<EngineControlId, string>;
    on: Record<EngineControlId, boolean>;
    presses: Record<EngineControlId, number>;
    /** How far the choke knob is out, 0 to 1. */
    choke: number;
    lamps: Record<LampId, boolean>;
    lit: boolean;
  };
  /** The middle of an engine control's cap face (a toggle's pivot), scene space, the way out of the face and up it. */
  cap(id: EngineControlId): { at: number[]; out: number[]; up: number[] };
  /** The middle of a control's handle, scene space: where it is, or where it would be at `degrees`. */
  handle(id: DriverControlId, degrees?: number): number[];
}

/**
 * The driver's station (F1.5, docs/driver-station.md): two tillers, a gear
 * lever with a notch for each gear (F1.16, docs/gearbox.md: reverse,
 * neutral and 1st to 5th, back to front) and a hand throttle on the left
 * wall, all mechanism-kit levers, and five gauges in the instrument box
 * (speed, RPM, coolant, oil pressure, fuel). With the automatic box the
 * gear lever moves by itself to the gear engaged and can't be taken hold of.
 *
 * MechanismSystem takes hold of the levers and moves them; this system,
 * after it, reads them into `drive` for DriveSystem while this player sits
 * in the driver's seat. While no hand is on a tiller the sticks (or keys)
 * drive and the tillers are drawn where they would be. On the crewmate's
 * page the levers follow the controls the tank is driven by
 * (shownDriverControls: the guest's DriverControls packets on the host,
 * the host's TankState packets on a guest), so each sees the other's
 * hands work them. The needles follow the tank as this page draws it.
 *
 * The gears grind with a rough buzz in the driver's hands on the controls
 * (the sign is DriveSystem's), and a gear going in gives a clunk in the
 * hand on the gear lever.
 */
/** The levers that have convoy grips. */
type ConvoyGripId = 'tillerLeft' | 'tillerRight' | 'gear';

export class DriverStationSystem extends createSystem({}) {
  private root = new Group();
  private levers = {} as Record<DriverControlId, Lever>;
  private mounts = {} as Record<DriverControlId, Group>;
  private pivots = {} as Record<DriverControlId, Object3D>;
  /** The convoy grips on the tillers and the gear lever, shown while the driver's seat is raised (docs/convoy-seat.md). */
  private convoyGrips: { id: ConvoyGripId; mesh: Mesh; control: Control }[] = [];
  private convoy = false;
  private needles: Object3D[] = [];
  private grindClock = 0;
  private grinds = 0;
  private shifts = 0;
  private wasGrinding = false;
  /** Whether the automatic box had the lever last frame: changing to a manual box puts it in neutral. */
  private wasAuto = true;
  /** The gear engaged last frame (-1 before the first). */
  private engaged = -1;
  private tmp = new Vector3();
  private tmp2 = new Vector3();
  /** The instrument box's toggle switches and push buttons, their bats and caps, and their mounts (F1.17). */
  private buttons = {} as Record<EngineControlId, Button | Toggle | PullKnob>;
  /** The choke's knob (the same as `buttons.choke`). */
  private choke!: PullKnob;
  /** The choke as last agreed between the knob and the controls, to tell which of them moved. */
  private chokeSynced = 0;
  private caps = {} as Record<EngineControlId, Mesh>;
  private capMounts = {} as Record<EngineControlId, Group>;
  private lamps = {} as Record<LampId, MeshBasicMaterial>;
  private lampLit = {} as Record<LampId, boolean>;
  private faces: MeshBasicMaterial[] = [];
  private voltNeedle!: Object3D;
  /** The gear indicator's canvas and texture, and the gear (-1: none yet) and grind it shows. */
  private readoutCanvas!: HTMLCanvasElement;
  private readoutTexture!: CanvasTexture;
  private readoutGear = -1;
  private tripCanvas!: HTMLCanvasElement;
  private tripTexture!: CanvasTexture;
  /** The odometer reading the trip counter counts from, and the metres it shows (−1 before the tank is drawn). */
  private tripZero = 0;
  private tripShown = -1;
  private readoutGrinding = false;
  private voltsShown = 0;
  /** The engine ran last frame, and the Engine start setting then: started by a shortcut or changed to the Full procedure, the switches go on. */
  private wasRunning = false;
  private lastStart = engineStart();
  /** The clutch and accelerator pedals (they follow the controls the tank runs on), and how far each is pressed as drawn, 0 to 1. */
  private pedals = {} as Record<PedalId, Object3D>;
  private pedalPress = { clutch: 0, accelerator: 0 } as Record<PedalId, number>;
  private pushRod!: Object3D;
  /** The parking brake's release latch on its handle, and how far it is squeezed as drawn, 0 to 1. */
  private latch!: Object3D;
  private squeezed = 0;
  private brakeWas = 0;

  init(): void {
    this.root.name = 'Driver Station';
    for (const id of DRIVER_CONTROL_IDS) {
      const { spec, pivot } = DRIVER_CONTROLS[id];
      const lever = new Lever(spec);
      this.levers[id] = lever;
      // The mount is the lever's space: at its pivot, turning with nothing but the hull.
      const mount = new Group();
      mount.position.set(pivot[0], pivot[1], pivot[2]);
      const part = createLever(spec);
      mount.add(part);
      this.root.add(mount);
      this.mounts[id] = mount;
      this.pivots[id] = part;
      const control: Control = {
        name: NAMES[id],
        mech: lever,
        frame: mount,
        kind: KINDS[id],
        // The automatic box works the gear lever itself.
        active: id === 'gear' ? () => this.usable() && gearboxMode() !== 'auto' : () => this.usable(),
      };
      this.cleanupFuncs.push(addControl(control));
      if (id === 'tillerLeft' || id === 'tillerRight' || id === 'gear') {
        const grip = createConvoyGrip();
        grip.visible = false;
        mount.add(grip);
        lever.offsetGripLength = CONVOY_GRIP.gripLength;
        this.convoyGrips.push({ id, mesh: grip, control });
      }
    }
    this.levers.gear.angle = GEAR_ANGLES[drive.gear];
    // The parking brake's release latch hangs on its handle's front, turning with it (John's headset note, 20 November 2026).
    this.latch = createLeverLatch();
    this.latch.position.fromArray(latchHinge(DRIVER_CONTROLS.brake.spec, [0, 0, 0]));
    this.pivots.brake.add(this.latch);
    // The pedals on their pivots, under the steering levers.
    for (const id of PEDAL_IDS) {
      const pedal = createPedal(id);
      const { x, pivot } = PEDALS[id];
      pedal.position.set(x, pivot[0], pivot[1]);
      this.root.add(pedal);
      this.pedals[id] = pedal;
    }
    // The clutch's push rod hangs on its arm at the clevis and stays level, sliding into the master cylinder.
    this.pushRod = createClutchPushRod();
    this.pushRod.position.set(0, -PEDALS.clutch.clevis, 0);
    this.pedals.clutch.add(this.pushRod);

    const panel = new Group();
    panel.position.set(...PANEL.centre);
    panel.rotation.set(-PANEL.tilt, PANEL.yaw, 0, 'YXZ');
    panel.add(this.createFace());
    const at: [number, number] = [0, 0];
    for (let i = 0; i < DIALS.length; i++) {
      const needle = createNeedle();
      dialCentre(i, at);
      needle.position.set(at[0], at[1], 0);
      panel.add(needle);
      this.needles.push(needle);
    }
    panel.add(this.createReadout());
    panel.add(this.createTripCounter());
    this.addSwitchPanel(panel);
    this.root.add(panel);
    this.world.createTransformEntity(this.root);
    this.draw();

    const self = this;
    const debug: StationDebug = {
      names: { ...NAMES },
      state: () => {
        const angles = {} as Record<DriverControlId, number>;
        const heldBy = {} as Record<DriverControlId, Side | 'both' | null>;
        for (const id of DRIVER_CONTROL_IDS) {
          const l = self.levers[id];
          angles[id] = l.angle / DEG;
          heldBy[id] = l.held[0] && l.held[1] ? 'both' : l.held[0] ? 'left' : l.held[1] ? 'right' : null;
        }
        return {
          angles,
          heldBy,
          left: drive.left,
          right: drive.right,
          gear: drive.gear,
          throttle: drive.throttle,
          tillersHeld: drive.tillersHeld,
          parkingBrake: drive.parkingBrake,
          brakeFreed: self.levers.brake.freed,
          grinds: self.grinds,
          shifts: self.shifts,
          usable: self.usable(),
          readout: self.readoutGear < 0 ? '' : GEARS[self.readoutGear].short,
          readoutGrinding: self.readoutGrinding,
          trip: self.tripShown < 0 ? '' : tripFigures(self.tripShown),
          pedals: { ...self.pedalPress },
          latch: self.squeezed,
        };
      },
      gauges: () => {
        const out = {} as Record<Dial['id'], number>;
        const s = shownDriverState();
        if (s) for (const dial of [...DIALS, VOLT_DIAL]) out[dial.id] = gaugeValue(dial, s);
        return out;
      },
      zones: () => {
        const at = {} as Record<Dial['id'], ZoneKind | null>;
        const bands = {} as Record<Dial['id'], Dial['zones']>;
        const s = shownDriverState();
        for (const dial of [...DIALS, VOLT_DIAL]) {
          at[dial.id] = zoneOf(dial, s ? gaugeValue(dial, s) : dial.min);
          bands[dial.id] = dial.zones;
        }
        return { at, bands };
      },
      engine: () => {
        const on = {} as Record<EngineControlId, boolean>;
        const presses = {} as Record<EngineControlId, number>;
        for (const id of ENGINE_CONTROL_IDS) {
          const b = self.buttons[id];
          on[id] = b instanceof PullKnob ? chokeLevel(b.share) > 0 : b.on;
          presses[id] = b instanceof PullKnob ? 0 : b.presses;
        }
        return {
          names: { ...ENGINE_NAMES },
          on,
          presses,
          choke: self.choke.share,
          lamps: { ...self.lampLit },
          lit: self.faces[0]?.color.r === 1,
        };
      },
      cap: (id) => {
        const mount = self.capMounts[id];
        mount.updateWorldMatrix(true, false);
        const at = self.tmp.set(0, 0, 0).applyMatrix4(mount.matrixWorld).toArray();
        const out = self.tmp2.set(0, 0, 1).transformDirection(mount.matrixWorld).toArray();
        const up = self.tmp2.set(0, 1, 0).transformDirection(mount.matrixWorld).toArray();
        return { at, out, up };
      },
      handle: (id, degrees) => {
        const { spec } = DRIVER_CONTROLS[id];
        const lever = self.levers[id];
        const a = degrees === undefined ? lever.angle : degrees * DEG;
        self.mounts[id].updateWorldMatrix(true, false);
        // With the seat raised, the convoy grip on it (docs/convoy-seat.md).
        const o = lever.gripOffset;
        if (o) {
          const top = spec.length;
          return self.tmp
            .set(o[0], top * Math.cos(a) + o[1] - lever.offsetGripLength / 2, -top * Math.sin(a) + o[2])
            .applyMatrix4(self.mounts[id].matrixWorld)
            .toArray();
        }
        const r = spec.length - spec.gripLength / 2;
        return self.tmp
          .set(0, r * Math.cos(a), -r * Math.sin(a))
          .applyMatrix4(self.mounts[id].matrixWorld)
          .toArray();
      },
    };
    (window as unknown as { __driverStation: StationDebug }).__driverStation = debug;
  }

  /** This player can work the controls: in the driver's seat, not riding or sat somewhere else. */
  private usable(): boolean {
    return seating.mine === 'driver' && !seating.away && !ride.active;
  }

  update(iwsdkDelta: number, time: number): void {
    const delta = frameDelta(iwsdkDelta, time);
    const dt = Math.min(delta, 0.1);
    const { tillerLeft, tillerRight, gear, throttle, brake } = this.levers;
    const shown = shownDriverControls();
    const state = shownDriverState();
    const k = 1 - Math.exp(-FOLLOW_RATE * dt);
    // With a Sherman's controls the tillers are brakes: they rest against a forward stop and only pull back.
    const brakesOnly = realControls(seating.mine === 'driver' ? gearboxMode() : (shown?.mode ?? 'auto'));
    tillerLeft.forwardStop = tillerRight.forwardStop = brakesOnly ? DRIVER_TILLER.rest : null;
    if (throttleCloseAsked) {
      throttleCloseAsked = false;
      if (!throttle.anyHeld) throttle.angle = throttleAngle(0);
    }
    if (seating.mine === 'driver') {
      const auto = gearboxMode() === 'auto';
      if (auto) {
        // The automatic box moves the lever to the gear it engages (the kit lets go of it: it isn't active).
        drive.gearAsked = null;
        if (state) gear.angle += (GEAR_ANGLES[engagedGear(state)] - gear.angle) * k;
        drive.gear = state ? engagedGear(state) : drive.gear;
      } else {
        // Taken over from the automatic box, the lever starts in neutral: the driver picks the gear, the clutch out
        // in the gear the box left would bog the engine.
        if (this.wasAuto && drive.gearAsked === null) drive.gearAsked = NEUTRAL;
        // The stick, keys or a test moved the gear lever.
        if (drive.gearAsked !== null) {
          if (!gear.anyHeld) gear.angle = GEAR_ANGLES[drive.gearAsked];
          drive.gearAsked = null;
        }
        // Stick shift won't take a gear too low for the speed (it grinds): the lever goes back to the gear the box kept.
        if (gearboxMode() === 'stick' && state?.grinding && !gear.anyHeld && !gearFits(gearOfLever(gear.angle), state.speed)) {
          gear.angle = GEAR_ANGLES[state.gear];
        }
        drive.gear = gearOfLever(gear.angle);
      }
      this.wasAuto = auto;
      this.readSwitches(state);
      const held = tillerLeft.anyHeld || tillerRight.anyHeld;
      drive.tillersHeld = held && this.usable();
      drive.left = tillerLeft.demand();
      drive.right = tillerRight.demand();
      drive.throttle = throttleOf(throttle.angle);
      // The parking brake: the lever in a hand sets it; key P (or a test) sets it, and the lever goes there.
      if (brake.anyHeld) drive.parkingBrake = parkingBrakeOf(brake.angle);
      else if (parkingBrakeOf(brake.angle) !== drive.parkingBrake) brake.angle = parkingBrakeAngle(drive.parkingBrake);
      // The sticks or keys drive while no hand is on a tiller: draw the tillers where they would be.
      if (!held && shown) {
        tillerLeft.angle = tillerAngle(shown.left, brakesOnly);
        tillerRight.angle = tillerAngle(shown.right, brakesOnly);
      }
    } else {
      drive.tillersHeld = false;
      drive.gearAsked = null;
      drive.starter = false;
      drive.siren = false;
      // An empty driver's seat runs on the automatic box.
      this.wasAuto = true;
      if (shown) {
        // The switches stay as the tank's driver set them, so they are where they were when this player sits down.
        drive.battery = shown.battery;
        drive.ignition = shown.ignition;
        drive.choke = shown.choke;
        drive.parkingBrake = shown.parkingBrake;
        // The crewmate drives (or nobody does): the levers follow the controls the tank runs on.
        tillerLeft.angle += (tillerAngle(shown.left, brakesOnly) - tillerLeft.angle) * k;
        tillerRight.angle += (tillerAngle(shown.right, brakesOnly) - tillerRight.angle) * k;
        gear.angle += (GEAR_ANGLES[leverGear(shown, state)] - gear.angle) * k;
        throttle.angle += (throttleAngle(shown.throttle) - throttle.angle) * k;
        brake.angle += (parkingBrakeAngle(shown.parkingBrake) - brake.angle) * k;
      }
    }
    this.wasRunning = state?.running ?? this.wasRunning;
    this.lastStart = engineStart();
    this.movePedals(dt, shown);
    this.feel(dt);
    this.draw();
    this.drawEngine(dt, shown, state);
  }

  /**
   * The pedals follow the clutch and accelerator the tank runs on (this
   * driver's, or the crewmate driver's as their packets say), and the
   * parking brake's latch is squeezed while the holding hand's trigger frees
   * the pawl, or, on the crewmate's page, while the lever goes forwards off.
   */
  private movePedals(dt: number, shown: DriverControls | null): void {
    const k = 1 - Math.exp(-PEDAL_RATE * dt);
    this.pedalPress.clutch += ((shown?.clutch ?? 0) - this.pedalPress.clutch) * k;
    this.pedalPress.accelerator += ((shown?.accel ?? 0) - this.pedalPress.accelerator) * k;
    for (const id of PEDAL_IDS) this.pedals[id].rotation.x = pedalTurn(id, this.pedalPress[id]);
    this.pushRod.rotation.x = -this.pedals.clutch.rotation.x;
    const brake = this.levers.brake;
    const releasing = brake.anyHeld ? brake.freed : brake.angle - this.brakeWas > 0.2 * DEG * dt * 60;
    this.brakeWas = brake.angle;
    this.squeezed += ((releasing ? 1 : 0) - this.squeezed) * (1 - Math.exp(-LATCH_RATE * dt));
    this.latch.rotation.x = -LATCH.squeeze * this.squeezed;
  }

  /**
   * The driver's switches into `drive`: a latching switch pressed flips its
   * setting (the kit's `moved`), and is drawn from it here, so keys and
   * tests move it too; the buttons count while held in. Started by a
   * Practice shortcut, or changed to the Full procedure with it running,
   * the battery and ignition go on as if this driver had done it.
   */
  private readSwitches(state: TankDrive | null): void {
    const usable = this.usable();
    drive.starter = usable && (this.buttons.starter as Button).on;
    drive.siren = usable && (this.buttons.siren as Button).on;
    const running = state?.running ?? false;
    const start = engineStart();
    if (start === 'full' && running && ((!this.wasRunning && !(this.buttons.starter as Button).on) || this.lastStart !== 'full')) {
      drive.battery = true;
      drive.ignition = true;
    }
    for (const id of ['battery', 'ignition'] as const) (this.buttons[id] as Toggle).on = drive[id];
    // The choke knob: moved by a hand (a fist drawing it, a fingertip pushing it in), it sets the choke;
    // otherwise it stays put, and keys, the crewmate and tests move it.
    if (usable && this.choke.share !== this.chokeSynced) drive.choke = this.choke.share;
    else this.choke.share = drive.choke;
    this.chokeSynced = this.choke.share;
  }

  /** The kit pressed or let go of an engine control: a toggle flipped sets its setting, with a tick in the hand. */
  private pressed(id: EngineControlId, events: number): void {
    const b = this.buttons[id];
    if (events & MechEvent.Press) {
      if (b instanceof Toggle && (id === 'battery' || id === 'ignition')) drive[id] = b.on;
      const by = b instanceof PullKnob ? -1 : b.pressedBy;
      const side = by === 0 ? 'left' : by === 1 ? 'right' : null;
      if (side) buzz(this.input.xr.gamepads[side]?.gamepad, side, 0.5, 20);
    }
  }

  /** The switch strip: its face, the voltmeter's needle, the lamps, and a kit button on a mount for each switch (F1.17). */
  private addSwitchPanel(panel: Group): void {
    panel.add(this.createStripFace());
    panel.add(this.createChokeFace());
    const at: [number, number] = [0, 0];
    this.voltNeedle = createNeedle();
    onSwitchPanel(VOLTMETER.x, 0, at);
    this.voltNeedle.position.set(at[0], at[1], 0);
    this.voltNeedle.scale.set(VOLT_NEEDLE_SCALE, VOLT_NEEDLE_SCALE, 1);
    panel.add(this.voltNeedle);
    for (const lamp of LAMPS) {
      const mesh = createLamp(lamp.color);
      onSwitchPanel(lamp.x, lamp.y, at);
      mesh.position.set(at[0], at[1], 0);
      panel.add(mesh);
      this.lamps[lamp.id] = mesh.material as MeshBasicMaterial;
      this.lampLit[lamp.id] = false;
      this.cleanupFuncs.push(() => {
        mesh.geometry.dispose();
        (mesh.material as MeshBasicMaterial).dispose();
      });
    }
    for (const id of ENGINE_CONTROL_IDS) {
      const c = ENGINE_CONTROLS[id];
      const mount = new Group();
      onSwitchPanel(c.x, c.y ?? SWITCH_PANEL.capY, at);
      let mech: Button | Toggle | PullKnob;
      if (c.kind === 'pull') {
        // The mount is the handle's space: its shaft out of its plate's face (the handle KNOB_PROUD clear of it pushed in).
        this.choke = mech = new PullKnob(c.spec);
        mount.position.set(at[0], at[1], KNOB_PROUD);
        this.caps[id] = createPullKnob(c.spec, c.color);
      } else if (c.kind === 'toggle') {
        // The mount is the toggle's space: its pivot on the strip's face, its nut round it, its bat turning.
        mech = new Toggle(c.spec);
        mount.position.set(at[0], at[1], 0);
        const nut = createToggleNut();
        mount.add(nut);
        this.cleanupFuncs.push(() => nut.geometry.dispose());
        this.caps[id] = createToggleBat(c.spec, c.color);
      } else {
        // The mount is the button's space: its cap's face, out, CAP_PROUD plus its travel in front of the strip.
        mech = new Button(c.spec);
        mount.position.set(at[0], at[1], CAP_PROUD + c.spec.travel);
        this.caps[id] = createButtonCap(c.spec, c.color);
      }
      this.buttons[id] = mech;
      const cap = this.caps[id];
      mount.add(cap);
      panel.add(mount);
      this.capMounts[id] = mount;
      this.cleanupFuncs.push(() => {
        cap.geometry.dispose();
        (cap.material as MeshStandardMaterial).dispose();
      });
      const control: Control = {
        name: ENGINE_NAMES[id],
        mech,
        frame: mount,
        kind: HoldKind.None,
        active: () => this.usable(),
        moved: (events) => this.pressed(id, events),
      };
      this.cleanupFuncs.push(addControl(control));
    }
  }

  /**
   * The instrument box as the engine stands: the toggles up or down (their
   * knobs glowing while on), the buttons in or out (on the crewmate's page
   * they follow the driver's), the lamps, the voltmeter, and the faces dark
   * with the battery off.
   */
  private drawEngine(dt: number, shown: DriverControls | null, s: TankDrive | null): void {
    const mine = seating.mine === 'driver';
    const swing = 1 - Math.exp(-TOGGLE_FOLLOW * dt);
    for (const id of ENGINE_CONTROL_IDS) {
      const b = this.buttons[id];
      const c = ENGINE_CONTROLS[id];
      if (b instanceof PullKnob) {
        // On the crewmate's page it eases to where the driver's is.
        if (!mine) b.out += ((shown ? shown.choke : 0) * b.spec.travel - b.out) * swing;
        this.caps[id].position.z = b.out;
        const out = chokeLevel(b.share) > 0;
        const lit = this.caps[id].material as MeshStandardMaterial;
        lit.emissive.setHex(out ? c.color : 0x000000);
        lit.emissiveIntensity = out ? 0.3 : 0;
        continue;
      }
      const on = mine ? b.on : shown ? Boolean(shown[id]) : false;
      if (b instanceof Toggle) {
        b.angle += ((on ? b.spec.lean : -b.spec.lean) - b.angle) * swing;
        this.caps[id].rotation.x = -b.angle;
      } else {
        this.caps[id].position.z = -Math.max(mine ? b.depth : 0, on ? b.spec.travel : 0);
      }
      const lit = this.caps[id].material as MeshStandardMaterial;
      lit.emissive.setHex(on ? c.color : 0x000000);
      lit.emissiveIntensity = on ? (c.kind === 'toggle' ? 0.4 : 0.6) : 0;
    }
    const power = s?.power ?? false;
    const stopped = s ? !s.running : true;
    this.lampLit.oil = power && stopped;
    this.lampLit.generator = power && stopped;
    this.lampLit.brake = power && (mine ? drive.parkingBrake : (shown?.parkingBrake ?? false));
    this.lampLit.temp = power && (s?.coolant ?? 0) >= TEMP_LAMP_COOLANT;
    for (const lamp of LAMPS) this.lamps[lamp.id].color.setHex(lamp.color).multiplyScalar(this.lampLit[lamp.id] ? 1 : LAMP_DARK);
    const target = s ? volts(s) : 0;
    this.voltsShown += (target - this.voltsShown) * (1 - Math.exp(-VOLT_RATE * dt));
    this.voltNeedle.rotation.z = -needleAngle(VOLT_DIAL, this.voltsShown);
    for (const face of this.faces) face.color.setScalar(power ? 1 : UNLIT);
  }

  /** The switch strip's face, drawn once: the voltmeter's dial, the lamps' and switches' labels. */
  /** The choke plate's face, level with the strip's, its label under the handle (John's headset test, 1 November 2026). */
  private createChokeFace(): Mesh {
    const { x, y, width, height, handleY, labelY } = CHOKE_PLATE;
    const canvas = document.createElement('canvas');
    const pxPerM = STRIP_PX_W / SWITCH_PANEL.width;
    canvas.width = Math.round(width * pxPerM);
    canvas.height = Math.round(height * pxPerM);
    const ctx = canvas.getContext('2d')!;
    const Y = (v: number) => canvas.height / 2 - (v - y) * pxPerM;
    ctx.fillStyle = '#26281f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // A ring round the shaft, and the label.
    ctx.strokeStyle = '#8d8a78';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(canvas.width / 2, Y(handleY), 0.007 * pxPerM, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#c9c0a0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(0.0075 * pxPerM)}px sans-serif`;
    ctx.fillText('CHOKE: PULL', canvas.width / 2, Y(labelY), width * 0.9 * pxPerM);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
    const face = new Mesh(new PlaneGeometry(width, height), material);
    face.position.set(x, SWITCH_PANEL.y + y, 0);
    face.name = 'Choke Plate Face';
    this.cleanupFuncs.push(() => {
      face.geometry.dispose();
      texture.dispose();
      material.dispose();
    });
    return face;
  }

  private createStripFace(): Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = STRIP_PX_W;
    canvas.height = STRIP_PX_H;
    const ctx = canvas.getContext('2d')!;
    const px = STRIP_PX_W / SWITCH_PANEL.width;
    const X = (x: number) => STRIP_PX_W / 2 + x * px;
    const Y = (y: number) => STRIP_PX_H / 2 - y * px;
    ctx.fillStyle = '#26281f';
    ctx.fillRect(0, 0, STRIP_PX_W, STRIP_PX_H);
    // The voltmeter.
    const vx = X(VOLTMETER.x);
    const vy = Y(0);
    const r = VOLTMETER.radius * px;
    ctx.fillStyle = '#efe6c8';
    ctx.beginPath();
    ctx.arc(vx, vy, r, 0, 2 * Math.PI);
    ctx.fill();
    ctx.strokeStyle = '#1a1a14';
    ctx.lineWidth = 3;
    ctx.stroke();
    zoneBands(ctx, VOLT_DIAL, vx, vy, r);
    ctx.fillStyle = '#1a1a14';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(r * 0.3)}px sans-serif`;
    for (const mark of VOLTMETER.marks) {
      const a = needleAngle(VOLT_DIAL, mark);
      tick(ctx, vx, vy, r, a, 0.2, 3);
      ctx.fillText(String(mark), vx + Math.sin(a) * r * 0.6, vy - Math.cos(a) * r * 0.6);
    }
    ctx.font = `bold ${Math.round(r * 0.24)}px sans-serif`;
    ctx.fillText('VOLTS', vx, vy + r * 0.62);
    // The lamps' and switches' labels, painted on the box.
    ctx.fillStyle = '#c9c0a0';
    ctx.textAlign = 'left';
    ctx.font = `bold ${Math.round(0.0075 * px)}px sans-serif`;
    // Squeezed to end short of the Battery switch's label, which the bottom lamp's shares a line with.
    for (const lamp of LAMPS) ctx.fillText(lamp.label, X(lamp.x + 0.01), Y(lamp.y), 0.02 * px);
    ctx.textAlign = 'center';
    for (const id of ENGINE_CONTROL_IDS) {
      const { x, y, label } = ENGINE_CONTROLS[id];
      // The choke's is on its own plate.
      if (y === undefined) ctx.fillText(label, X(x), Y(SWITCH_PANEL.labelY), 0.029 * px);
    }
    // Each toggle's ON over it and OFF under it, smaller.
    ctx.font = `bold ${Math.round(0.0055 * px)}px sans-serif`;
    for (const id of ENGINE_CONTROL_IDS) {
      const c = ENGINE_CONTROLS[id];
      if (c.kind !== 'toggle') continue;
      ctx.fillText('ON', X(c.x), Y(SWITCH_PANEL.capY + c.spec.length * Math.sin(c.spec.lean) + 0.009));
      ctx.fillText('OFF', X(c.x), Y(SWITCH_PANEL.capY - 0.012));
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({ map: texture, toneMapped: false });
    const face = new Mesh(new PlaneGeometry(SWITCH_PANEL.width, SWITCH_PANEL.height), material);
    face.position.set(0, SWITCH_PANEL.y, 0);
    face.name = 'Switch Panel Face';
    this.faces.push(material);
    this.cleanupFuncs.push(() => {
      texture.dispose();
      face.geometry.dispose();
      material.dispose();
    });
    return face;
  }

  /** The gears grinding buzz the driver's hands on the controls; a gear going in clunks in the hand on the lever. */
  private feel(dt: number): void {
    const s = shownDriverState();
    if (!s) return;
    const mine = seating.mine === 'driver';
    if (s.grinding && !this.wasGrinding) this.grinds++;
    this.wasGrinding = s.grinding;
    if (s.gear !== 0 && s.gear !== this.engaged && this.engaged !== -1) {
      this.shifts++;
      if (mine) this.pulseHolding(this.levers.gear, 0.7, 45);
    }
    this.engaged = s.gear;
    if (!mine || !s.grinding) {
      this.grindClock = GRIND_EVERY;
      return;
    }
    this.grindClock += dt;
    if (this.grindClock < GRIND_EVERY) return;
    this.grindClock = 0;
    for (const id of DRIVER_CONTROL_IDS) this.pulseHolding(this.levers[id], id === 'gear' ? 0.75 : 0.4, 30);
  }

  private pulseHolding(lever: Lever, intensity: number, ms: number): void {
    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      if (lever.held[i] && handUse[side] !== null) buzz(this.input.xr.gamepads[side]?.gamepad, side, intensity, ms);
    }
  }

  /**
   * With the driver's seat raised (on this page: the player's own, or the
   * crewmate driver's), the hands hold the tillers and the gear lever by
   * their convoy grips, which ride on the handles' tops without turning.
   * Hands on them let go as the seat moves, so no lever jumps.
   */
  private drawConvoyGrips(): void {
    const up = convoyUp();
    for (const g of this.convoyGrips) {
      const lever = this.levers[g.id];
      if (up !== this.convoy) letGo(g.control);
      lever.gripOffset = up ? CONVOY_GRIP_OFFSET : null;
      g.mesh.visible = up;
      if (up) g.mesh.position.set(0, lever.spec.length * Math.cos(lever.angle), -lever.spec.length * Math.sin(lever.angle));
    }
    this.convoy = up;
  }

  /** Turn each lever and needle to where it is now, and show the gear engaged. */
  private draw(): void {
    for (const id of DRIVER_CONTROL_IDS) this.pivots[id].rotation.x = -this.levers[id].angle;
    this.drawConvoyGrips();
    const s = shownDriverState();
    if (!s) return;
    for (let i = 0; i < DIALS.length; i++) {
      this.needles[i].rotation.z = -needleAngle(DIALS[i], gaugeValue(DIALS[i], s));
    }
    if (s.gear !== this.readoutGear || s.grinding !== this.readoutGrinding) this.paintReadout(s.gear, s.grinding);
    if (tripZeroAsked || s.odometer < this.tripZero) {
      // Zeroed by an order, or counting from nought on a fresh tank.
      this.tripZero = tripZeroAsked ? s.odometer : 0;
      tripZeroAsked = false;
    }
    const trip = tripMetres(s.odometer, this.tripZero);
    if (trip !== this.tripShown) this.paintTrip(trip);
  }

  /** The trip counter's window in the speedometer (TRIP_COUNTER); painted when its reading changes. */
  private createTripCounter(): Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = Math.round((192 * TRIP_COUNTER.height) / TRIP_COUNTER.width);
    this.tripCanvas = canvas;
    this.tripTexture = new CanvasTexture(canvas);
    this.tripTexture.colorSpace = SRGBColorSpace;
    const mesh = createTripCounter();
    const material = mesh.material as MeshBasicMaterial;
    material.map = this.tripTexture;
    const at = tripCounterCentre([0, 0]);
    mesh.position.set(at[0], at[1], 0);
    this.faces.push(material);
    this.paintTrip(0);
    this.tripShown = -1;
    this.cleanupFuncs.push(() => {
      this.tripTexture.dispose();
      mesh.geometry.dispose();
      material.dispose();
      (mesh.children[0] as Mesh).geometry.dispose();
    });
    return mesh;
  }

  /** The trip counter's figures, white on black drums seen through the window (its steel rim is painted on the face), the last (units) drum white with black figures as a mileage counter's tenths. */
  private paintTrip(metres: number): void {
    this.tripShown = metres;
    const canvas = this.tripCanvas;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;
    const figures = tripFigures(metres);
    // The gaps between the drums: the well's shadow.
    ctx.fillStyle = '#1c1d19';
    ctx.fillRect(0, 0, w, h);
    const cell = w / figures.length;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(h * 0.85)}px monospace`;
    for (let i = 0; i < figures.length; i++) {
      const last = i === figures.length - 1;
      ctx.fillStyle = last ? '#efe6c8' : '#0d0e0a';
      ctx.fillRect(i * cell + 2, 0, cell - 4, h);
      ctx.fillStyle = last ? '#0d0e0a' : '#efe6c8';
      ctx.fillText(figures[i], (i + 0.5) * cell, h / 2 + h * 0.05);
    }
    this.tripTexture.needsUpdate = true;
  }

  /** The gear indicator's window in the gear plate (GEAR_READOUT); painted when the gear changes. */
  private createReadout(): Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = Math.round((128 * GEAR_READOUT.height) / GEAR_READOUT.width);
    this.readoutCanvas = canvas;
    this.readoutTexture = new CanvasTexture(canvas);
    this.readoutTexture.colorSpace = SRGBColorSpace;
    const mesh = createGearReadout();
    const material = mesh.material as MeshBasicMaterial;
    material.map = this.readoutTexture;
    const at: [number, number] = [0, 0];
    dialCentre(GEAR_PLATE, at);
    mesh.position.set(at[0], at[1] + GEAR_READOUT.y, 0);
    this.faces.push(material);
    this.paintReadout(NEUTRAL, false);
    this.readoutGear = -1;
    this.cleanupFuncs.push(() => {
      this.readoutTexture.dispose();
      mesh.geometry.dispose();
      material.dispose();
    });
    return mesh;
  }

  /** The gear's letter, amber on black in a steel rim; red while the gears grind. */
  private paintReadout(gear: Gear, grinding: boolean): void {
    this.readoutGear = gear;
    this.readoutGrinding = grinding;
    const canvas = this.readoutCanvas;
    const ctx = canvas.getContext('2d')!;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#8c8a80';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0d0e0a';
    ctx.fillRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = grinding ? '#ff4a32' : '#ffb63a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.round(h * 0.78)}px sans-serif`;
    ctx.fillText(GEARS[gear].short, w / 2, h / 2 + h * 0.04);
    this.readoutTexture.needsUpdate = true;
  }

  /** The dials' faces, drawn once: numbered marks round each, its name under it, and a line on the gear lever. */
  private createFace(): Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = FACE_PX_W;
    canvas.height = FACE_PX_H;
    const ctx = canvas.getContext('2d')!;
    const px = FACE_PX_W / PANEL.width;
    ctx.fillStyle = '#26281f';
    ctx.fillRect(0, 0, FACE_PX_W, FACE_PX_H);
    const at: [number, number] = [0, 0];
    for (let i = 0; i < DIALS.length; i++) {
      const dial = DIALS[i];
      dialCentre(i, at);
      const cx = FACE_PX_W / 2 + at[0] * px;
      const cy = FACE_PX_H / 2 - at[1] * px;
      const r = PANEL.dialRadius * px;
      ctx.fillStyle = '#efe6c8';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, 2 * Math.PI);
      ctx.fill();
      ctx.strokeStyle = '#1a1a14';
      ctx.lineWidth = 3;
      ctx.stroke();
      zoneBands(ctx, dial, cx, cy, r);
      // Marks: the numbered ones long, a short one between each pair.
      ctx.fillStyle = '#1a1a14';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `bold ${Math.round(r * 0.3)}px sans-serif`;
      const marks = dial.marks;
      for (let m = 0; m < marks.length; m++) {
        const a = needleAngle(dial, marks[m]);
        tick(ctx, cx, cy, r, a, 0.22, 4);
        ctx.fillText(dial.text(marks[m]), cx + Math.sin(a) * r * 0.58, cy - Math.cos(a) * r * 0.58);
        if (m + 1 < marks.length) tick(ctx, cx, cy, r, needleAngle(dial, (marks[m] + marks[m + 1]) / 2), 0.12, 2);
      }
      ctx.font = `bold ${Math.round(r * 0.22)}px sans-serif`;
      // The speedometer's name over its middle: the trip counter has the space below.
      ctx.fillText(dial.label, cx, dial.id === 'speed' ? cy - r * SPEED_LABEL_Y : cy + r * 0.62);
    }
    // The trip counter's window (cut out of the face, createDialFaceGeometry) in a steel rim painted flush round it.
    const trip = tripCounterCentre(at);
    const rim = TRIP_COUNTER.rim * px;
    ctx.fillStyle = '#8c8a80';
    ctx.fillRect(
      FACE_PX_W / 2 + (trip[0] - TRIP_COUNTER.width / 2) * px - rim,
      FACE_PX_H / 2 - (trip[1] + TRIP_COUNTER.height / 2) * px - rim,
      TRIP_COUNTER.width * px + 2 * rim,
      TRIP_COUNTER.height * px + 2 * rim,
    );
    // The gear plate, in the bottom row's third place.
    dialCentre(GEAR_PLATE, at);
    const gx = FACE_PX_W / 2 + at[0] * px;
    const gy = FACE_PX_H / 2 - at[1] * px;
    const line = PANEL.dialRadius * px * 0.42;
    ctx.fillStyle = '#c9c0a0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Round the gear indicator's window: its name over it, the lever's gate under it.
    const readoutTop = gy - (GEAR_READOUT.y + GEAR_READOUT.height / 2) * px;
    const readoutBottom = gy - (GEAR_READOUT.y - GEAR_READOUT.height / 2) * px;
    ctx.font = `bold ${Math.round(line * 0.95)}px sans-serif`;
    ctx.fillText('GEAR', gx, readoutTop - line * 0.7, PANEL.dialSpacing * px - 8);
    ctx.font = `bold ${Math.round(line * 0.8)}px sans-serif`;
    ctx.fillText('R N 1 2 3 4 5  >', gx, readoutBottom + line * 0.75, PANEL.dialSpacing * px - 8);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    const face = new Mesh(createDialFaceGeometry(), new MeshBasicMaterial({ map: texture, toneMapped: false }));
    face.name = 'Gauge Face';
    this.faces.push(face.material as MeshBasicMaterial);
    this.cleanupFuncs.push(() => {
      texture.dispose();
      face.geometry.dispose();
      (face.material as MeshBasicMaterial).dispose();
    });
    return face;
  }
}

/**
 * A dial's coloured bands (docs/gauge-zones.md): arcs just inside the rim,
 * under the marks, from each band's start to its end along the needle's
 * sweep. A needle angle is clockwise from up; the canvas's is clockwise from
 * right, a quarter turn on.
 */
function zoneBands(ctx: CanvasRenderingContext2D, dial: Dial, cx: number, cy: number, r: number): void {
  // Leave the pen as it was: the marks drawn next keep their own colour.
  ctx.save();
  ctx.lineWidth = r * ZONE_WIDTH;
  ctx.lineCap = 'butt';
  for (const zone of dial.zones) {
    ctx.strokeStyle = ZONE_COLORS[zone.kind];
    ctx.beginPath();
    ctx.arc(cx, cy, r * (0.95 - ZONE_WIDTH / 2), needleAngle(dial, zone.from) - Math.PI / 2, needleAngle(dial, zone.to) - Math.PI / 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** A mark from the rim inwards by `length` of the radius. */
function tick(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, a: number, length: number, width: number): void {
  const sx = Math.sin(a);
  const cy2 = -Math.cos(a);
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(cx + sx * r * 0.95, cy + cy2 * r * 0.95);
  ctx.lineTo(cx + sx * r * (0.95 - length), cy + cy2 * r * (0.95 - length));
  ctx.stroke();
}

/** The gear the box has engaged, or is putting in. */
function engagedGear(s: TankDrive): Gear {
  return s.gear !== NEUTRAL ? s.gear : s.toGear;
}

/** Where the driver's gear lever is drawn on the other page: the gear the automatic box engaged, or the driver's lever. */
function leverGear(c: DriverControls, s: TankDrive | null): Gear {
  return c.mode === 'auto' && s ? engagedGear(s) : c.gear;
}

/** What a dial reads for the tank as drawn. */
function gaugeValue(dial: Dial, s: TankDrive): number {
  switch (dial.id) {
    case 'speed':
      return Math.abs(s.speed) * 3.6;
    case 'rpm':
      return s.rpm;
    case 'coolant':
      return s.coolant;
    case 'oil':
      return oilPressure(s.rpm, s.coolant);
    case 'fuel':
      return s.fuel;
    case 'volts':
      return volts(s);
  }
}
