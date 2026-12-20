/**
 * The tank's packets on the unreliable channel (F1.4, docs/tank-drive.md),
 * packed by hand with DataView like src/net/pose-codec.ts, and allocation
 * free when given reusable buffers:
 *
 * - TankState, host → guest at 45 Hz: the tank's pose in world space (the
 *   guest moves its world by its inverse), how it moves, its RPM and
 *   gearbox, and (since F1.5) its gauges and the driver's controls it ran
 *   on, so a guest gunner sees the host driver's levers move.
 * - DriverControls, guest driver → host at 45 Hz: the tillers, the gear
 *   lever and the hand throttle, which the host simulates; since F1.16 the
 *   accelerator, the clutch and how the driver works the gearbox; since
 *   F1.17 the instrument box's switches and buttons and the Engine start setting.
 *
 * When a packet grows, decode the old length too (see decodePose).
 */

import { chokeLevel, ENGINE_STARTS, STALL_CAUSES } from '../sim/engine.js';
import { GEARBOX_MODES, REVERSE } from '../sim/gearbox.js';
import { type DriverControls, type Gear, type TankDrive } from '../sim/tank-drive.js';
import { PacketType } from './pose-codec.js';

/** Header: type(1) seq(2) time(4). */
const HEADER = 7;
/**
 * TankState: header, x, y, z (float32, m), then int16s: heading (2π over
 * 65534), pitch and roll (1e-4 rad), speed and accel (mm/s, mm/s²), yaw,
 * pitch and roll rates (1e-4 rad/s), left and right track (mm/s); RPM
 * (uint16), gear (uint8), flags (uint8: bit 0 grinding, bit 1 touching),
 * bumps (uint16) and odometer (float32, m). F1.5 added: coolant (uint8,
 * °C), fuel (uint8, 0-255), then the driver's controls as in
 * DriverControls. F1.16: gear 0 to 6 (6 reverse), flag bit 2 bogging,
 * and the controls' accelerator, clutch and gearbox mode. F1.17: the
 * controls' engine switches and start setting, then the engine (uint8
 * flags: ENGINE_FLAGS), its stalls and coughs (uint8 each, wrapping) and
 * why it last stalled (uint8, STALL_CAUSES' index). F5.3d (the going): the
 * tracks' sink into mud (uint8, 0-255 for 0 to 1), the sideways push on them
 * (uint8, SIDE_SCALE per m/s²), the track thrown (uint8: 0, 1 left, 2 right)
 * and the refit's seconds left (uint8, rounded up). Since the bridge fall's
 * fade (docs/biathlon-driving.md): a fall's time still to go (uint8, in
 * FALL_STEP s), so the guest's view fades with the host's.
 */
export const TANK_STATE_BYTES = HEADER + 12 + 20 + 2 + 1 + 1 + 2 + 4 + 2 + 9 + 4 + 4 + 1;
/** F5.3d's TankState, without a bridge fall's fade: still decoded, with no fall. */
export const TANK_STATE_V5_BYTES = TANK_STATE_BYTES - 1;
/** F1.17's TankState, without the going: still decoded, its tracks read as firm and on. */
export const TANK_STATE_V4_BYTES = TANK_STATE_V5_BYTES - 4;
/** F1.16's TankState, without the engine: still decoded, its engine read as running. */
export const TANK_STATE_V3_BYTES = TANK_STATE_V4_BYTES - 6;
/** F1.5's TankState, with the controls' first four bytes only: still decoded. */
export const TANK_STATE_V2_BYTES = TANK_STATE_V3_BYTES - 3;
/** F1.4's TankState, without the gauges and controls: still decoded, for a page on the previous build. */
export const TANK_STATE_V1_BYTES = TANK_STATE_V2_BYTES - 6;
/**
 * DriverControls: header, left and right tiller (int8, ±127), gear (uint8),
 * throttle (uint8, 0-255); F1.16 added the accelerator and the clutch
 * (uint8, 0-255) and the gearbox mode (uint8, GEARBOX_MODES' index);
 * F1.17 the engine's switches and buttons (uint8 bits: SWITCH_BITS) and the
 * Engine start setting (uint8, ENGINE_STARTS' index); F1.18 the parking
 * brake, a switch bit, so the length stays.
 */
export const DRIVER_CONTROLS_BYTES = HEADER + 9;
/** F1.16's DriverControls, without the engine's: read with the engine left running, as that build had it. */
export const DRIVER_CONTROLS_V2_BYTES = HEADER + 7;
/** F1.5's DriverControls, without the accelerator, clutch and mode: read as the automatic box. */
export const DRIVER_CONTROLS_V1_BYTES = HEADER + 4;

const HEADING_SCALE = 32767 / Math.PI;
const ANGLE_SCALE = 1e4;
const MM = 1000;

const FLAG_GRINDING = 1;
const FLAG_TOUCHING = 2;
const FLAG_BOGGING = 4;
/** The sideways push's scale in TankState, per m/s² (up to 5.1 m/s²). */
const SIDE_SCALE = 50;
/** A bridge fall's time to go in TankState counts in these, s (up to 5.1 s). */
export const FALL_STEP = 0.02;

/** The engine's flags in TankState (F1.17). */
const ENGINE_FLAGS = { running: 1, cranking: 2, power: 4, rough: 8, starterHot: 16 } as const;
/** The instrument box's switches and buttons in the controls (F1.17). */
/** The switch byte; the choke is `choke` fully out, `halfChoke` half out (since 31 October 2026; an older page reads half as in). */
const SWITCH_BITS = { battery: 1, ignition: 2, starter: 4, choke: 8, siren: 16, parkingBrake: 32, halfChoke: 64 } as const;

/** How far the controls go: F1.5's four bytes, F1.16's seven, F1.17's nine. */
type ControlsForm = 1 | 2 | 3;

function int16(v: number): number {
  return v < -32767 ? -32767 : v > 32767 ? 32767 : Math.round(v);
}

/** An angle within (-π, π]. */
function wrapAngle(a: number): number {
  const w = a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
  return w <= -Math.PI ? w + 2 * Math.PI : w;
}

export interface TankHeader {
  seq: number;
  timeMs: number;
}

function writeHeader(view: DataView, type: number, seq: number, timeMs: number): void {
  view.setUint8(0, type);
  view.setUint16(1, seq & 0xffff);
  view.setUint32(3, Math.floor(timeMs) >>> 0);
}

function readHeader(view: DataView, header: TankHeader): void {
  header.seq = view.getUint16(1);
  header.timeMs = view.getUint32(3);
}

/**
 * Write a TankState packet into `buffer` (at least TANK_STATE_BYTES long),
 * with the driver's `controls` the host drove it by; returns its length.
 */
export function encodeTankState(buffer: ArrayBuffer, seq: number, timeMs: number, s: TankDrive, controls: DriverControls): number {
  const view = new DataView(buffer);
  writeHeader(view, PacketType.TankState, seq, timeMs);
  let o = HEADER;
  view.setFloat32(o, s.x);
  view.setFloat32(o + 4, s.y);
  view.setFloat32(o + 8, s.z);
  o += 12;
  view.setInt16(o, int16(wrapAngle(s.heading) * HEADING_SCALE));
  view.setInt16(o + 2, int16(s.pitch * ANGLE_SCALE));
  view.setInt16(o + 4, int16(s.roll * ANGLE_SCALE));
  view.setInt16(o + 6, int16(s.speed * MM));
  view.setInt16(o + 8, int16(s.accel * MM));
  view.setInt16(o + 10, int16(s.yawRate * ANGLE_SCALE));
  view.setInt16(o + 12, int16(s.pitchRate * ANGLE_SCALE));
  view.setInt16(o + 14, int16(s.rollRate * ANGLE_SCALE));
  view.setInt16(o + 16, int16(s.leftTrack * MM));
  view.setInt16(o + 18, int16(s.rightTrack * MM));
  o += 20;
  view.setUint16(o, Math.max(0, Math.min(65535, Math.round(s.rpm))));
  view.setUint8(o + 2, s.gear);
  view.setUint8(o + 3, (s.grinding ? FLAG_GRINDING : 0) | (s.touching ? FLAG_TOUCHING : 0) | (s.bogging ? FLAG_BOGGING : 0));
  view.setUint16(o + 4, s.bumps & 0xffff);
  view.setFloat32(o + 6, s.odometer);
  o += 10;
  view.setUint8(o, Math.max(0, Math.min(255, Math.round(s.coolant))));
  view.setUint8(o + 1, Math.round(Math.max(0, Math.min(1, s.fuel)) * 255));
  writeControls(view, o + 2, controls);
  o += 11;
  view.setUint8(
    o,
    (s.running ? ENGINE_FLAGS.running : 0) |
      (s.cranking ? ENGINE_FLAGS.cranking : 0) |
      (s.power ? ENGINE_FLAGS.power : 0) |
      (s.rough ? ENGINE_FLAGS.rough : 0) |
      (s.starterRest > 0 ? ENGINE_FLAGS.starterHot : 0),
  );
  view.setUint8(o + 1, s.stalls & 0xff);
  view.setUint8(o + 2, s.coughs & 0xff);
  view.setUint8(o + 3, Math.max(0, STALL_CAUSES.indexOf(s.stallCause)));
  o += 4;
  view.setUint8(o, unit(s.sink));
  view.setUint8(o + 1, Math.max(0, Math.min(255, Math.round(s.side * SIDE_SCALE))));
  view.setUint8(o + 2, s.thrown);
  view.setUint8(o + 3, Math.max(0, Math.min(255, Math.ceil(s.refit))));
  o += 4;
  // Rounded up, so a fall still going never reads as none.
  view.setUint8(o, Math.max(0, Math.min(255, Math.ceil(s.fall / FALL_STEP - 1e-6))));
  return o + 1;
}

/**
 * Decode a TankState packet into `out`, and the driver's controls into
 * `controls`; returns false if it isn't one. The heading comes back within
 * (-π, π]: the guest unwraps it against the last one it drew (lerpTankDrive
 * takes the short way round). An F1.4 packet leaves the gauges in `out`
 * and `controls` as they were; an F1.5 one reads its controls as the
 * automatic box's; an F1.16 one has the engine running. The stall and
 * cough counts come back within 0-255 (the counts' changes are what matter).
 */
export function decodeTankState(view: DataView, header: TankHeader, out: TankDrive, controls: DriverControls | null = null): boolean {
  if (view.byteLength < TANK_STATE_V1_BYTES || view.getUint8(0) !== PacketType.TankState) {
    return false;
  }
  readHeader(view, header);
  let o = HEADER;
  out.x = view.getFloat32(o);
  out.y = view.getFloat32(o + 4);
  out.z = view.getFloat32(o + 8);
  o += 12;
  out.heading = view.getInt16(o) / HEADING_SCALE;
  out.pitch = view.getInt16(o + 2) / ANGLE_SCALE;
  out.roll = view.getInt16(o + 4) / ANGLE_SCALE;
  out.speed = view.getInt16(o + 6) / MM;
  out.accel = view.getInt16(o + 8) / MM;
  out.yawRate = view.getInt16(o + 10) / ANGLE_SCALE;
  out.pitchRate = view.getInt16(o + 12) / ANGLE_SCALE;
  out.rollRate = view.getInt16(o + 14) / ANGLE_SCALE;
  out.leftTrack = view.getInt16(o + 16) / MM;
  out.rightTrack = view.getInt16(o + 18) / MM;
  o += 20;
  out.rpm = view.getUint16(o);
  out.gear = gearOf(view.getUint8(o + 2));
  const flags = view.getUint8(o + 3);
  out.grinding = (flags & FLAG_GRINDING) !== 0;
  out.touching = (flags & FLAG_TOUCHING) !== 0;
  out.bogging = (flags & FLAG_BOGGING) !== 0;
  out.bumps = view.getUint16(o + 4);
  out.odometer = view.getFloat32(o + 6);
  out.shiftTimer = 0;
  out.toGear = 0;
  o += 10;
  if (view.byteLength >= TANK_STATE_V2_BYTES) {
    out.coolant = view.getUint8(o);
    out.fuel = view.getUint8(o + 1) / 255;
    const form: ControlsForm = view.byteLength >= TANK_STATE_V4_BYTES ? 3 : view.byteLength >= TANK_STATE_V3_BYTES ? 2 : 1;
    if (controls) readControls(view, o + 2, controls, form);
  }
  o += 11;
  if (view.byteLength >= TANK_STATE_V4_BYTES) {
    const flags = view.getUint8(o);
    out.running = (flags & ENGINE_FLAGS.running) !== 0;
    out.cranking = (flags & ENGINE_FLAGS.cranking) !== 0;
    out.power = (flags & ENGINE_FLAGS.power) !== 0;
    out.rough = (flags & ENGINE_FLAGS.rough) !== 0;
    out.starterRest = (flags & ENGINE_FLAGS.starterHot) !== 0 ? 1 : 0;
    out.stalls = view.getUint8(o + 1);
    out.coughs = view.getUint8(o + 2);
    out.stallCause = STALL_CAUSES[view.getUint8(o + 3)] ?? 'none';
  } else {
    out.running = true;
    out.cranking = false;
    out.power = true;
    out.rough = false;
    out.starterRest = 0;
  }
  o += 4;
  if (view.byteLength >= TANK_STATE_V5_BYTES) {
    out.sink = view.getUint8(o) / 255;
    out.side = view.getUint8(o + 1) / SIDE_SCALE;
    const thrown = view.getUint8(o + 2);
    out.thrown = thrown === 1 || thrown === 2 ? thrown : 0;
    out.refit = view.getUint8(o + 3);
  } else {
    out.sink = 0;
    out.side = 0;
    out.thrown = 0;
    out.refit = 0;
  }
  o += 4;
  out.fall = view.byteLength >= TANK_STATE_BYTES ? view.getUint8(o) * FALL_STEP : 0;
  return true;
}

function gearOf(v: number): Gear {
  return Math.min(REVERSE, v) as Gear;
}

function unit(v: number): number {
  return Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 255);
}

function tiller(v: number): number {
  return Math.round((v < -1 ? -1 : v > 1 ? 1 : v) * 127);
}

function writeControls(view: DataView, o: number, c: DriverControls): void {
  view.setInt8(o, tiller(c.left));
  view.setInt8(o + 1, tiller(c.right));
  view.setUint8(o + 2, c.gear);
  view.setUint8(o + 3, unit(c.throttle));
  view.setUint8(o + 4, unit(c.accel));
  view.setUint8(o + 5, unit(c.clutch));
  view.setUint8(o + 6, Math.max(0, GEARBOX_MODES.indexOf(c.mode)));
  view.setUint8(
    o + 7,
    (c.battery ? SWITCH_BITS.battery : 0) |
      (c.ignition ? SWITCH_BITS.ignition : 0) |
      (c.starter ? SWITCH_BITS.starter : 0) |
      (chokeLevel(c.choke) === 1 ? SWITCH_BITS.choke : chokeLevel(c.choke) === 0.5 ? SWITCH_BITS.halfChoke : 0) |
      (c.siren ? SWITCH_BITS.siren : 0) |
      (c.parkingBrake ? SWITCH_BITS.parkingBrake : 0),
  );
  view.setUint8(o + 8, Math.max(0, ENGINE_STARTS.indexOf(c.start)));
}

/**
 * The controls at `o`, as far as `form` goes: without F1.16's three bytes
 * they read as the automatic box's, and without F1.17's two as an engine
 * left running with nothing pressed.
 */
function readControls(view: DataView, o: number, out: DriverControls, form: ControlsForm): void {
  out.left = view.getInt8(o) / 127;
  out.right = view.getInt8(o + 1) / 127;
  out.gear = gearOf(view.getUint8(o + 2));
  out.throttle = view.getUint8(o + 3) / 255;
  if (form >= 3) {
    const bits = view.getUint8(o + 7);
    out.battery = (bits & SWITCH_BITS.battery) !== 0;
    out.ignition = (bits & SWITCH_BITS.ignition) !== 0;
    out.starter = (bits & SWITCH_BITS.starter) !== 0;
    out.choke = (bits & SWITCH_BITS.choke) !== 0 ? 1 : (bits & SWITCH_BITS.halfChoke) !== 0 ? 0.5 : 0;
    out.siren = (bits & SWITCH_BITS.siren) !== 0;
    out.parkingBrake = (bits & SWITCH_BITS.parkingBrake) !== 0;
    out.start = ENGINE_STARTS[view.getUint8(o + 8)] ?? 'starter';
  } else {
    out.battery = false;
    out.ignition = false;
    out.starter = false;
    out.choke = 0;
    out.siren = false;
    out.parkingBrake = false;
    out.start = 'running';
  }
  if (form >= 2) {
    out.accel = view.getUint8(o + 4) / 255;
    out.clutch = view.getUint8(o + 5) / 255;
    out.mode = GEARBOX_MODES[view.getUint8(o + 6)] ?? 'auto';
  } else {
    out.accel = 0;
    out.clutch = 0;
    out.mode = 'auto';
  }
}

/** Write a DriverControls packet into `buffer` (at least DRIVER_CONTROLS_BYTES long); returns its length. */
export function encodeDriverControls(buffer: ArrayBuffer, seq: number, timeMs: number, c: DriverControls): number {
  const view = new DataView(buffer);
  writeHeader(view, PacketType.DriverControls, seq, timeMs);
  writeControls(view, HEADER, c);
  return DRIVER_CONTROLS_BYTES;
}

/** Decode a DriverControls packet into `out` (an F1.5 one as the automatic box's, an F1.16 one with the engine left running); returns false if it isn't one. */
export function decodeDriverControls(view: DataView, header: TankHeader, out: DriverControls): boolean {
  if (view.byteLength < DRIVER_CONTROLS_V1_BYTES || view.getUint8(0) !== PacketType.DriverControls) {
    return false;
  }
  readHeader(view, header);
  const n = view.byteLength;
  readControls(view, HEADER, out, n >= DRIVER_CONTROLS_BYTES ? 3 : n >= DRIVER_CONTROLS_V2_BYTES ? 2 : 1);
  return true;
}
