/**
 * The AI tanks' packet on the unreliable channel (F5.19,
 * docs/allied-tanks.md), packed by hand with DataView like
 * src/net/periscope-codec.ts, and allocation free when given reusable
 * buffers.
 *
 * Units, from the host at 15 Hz: each AI tank's id, flags, place, heading
 * and turret, 10 bytes a tank (docs/ctf-plan.md). The place is the tank's
 * copy in the map's own square (wrapTile), in tenths of a metre (±3.2 km),
 * so a long drive over ground that repeats never overflows it; the guest
 * takes the copy nearest its own tank.
 *
 * When the packet grows, decode the old length too (see decodePose).
 */

import { wrapAngle } from '../sim/turret.js';
import { PacketType } from './pose-codec.js';
import type { TankHeader } from './tank-codec.js';

/** Header: type(1) seq(2) time(4) count(1). */
const HEADER = 8;
/** Each tank: id(1) flags(1) x(2) z(2) heading(2) turret(2). */
export const UNIT_BYTES = 10;
/** Most tanks in one packet (12 a side, docs/ctf-plan.md). */
export const MAX_UNITS = 24;
export const UNITS_MAX_BYTES = HEADER + MAX_UNITS * UNIT_BYTES;

/** The flags' bits. */
export const UnitFlag = {
  Alive: 1,
  Moving: 2,
  /** Carrying a flag (F5.22). */
  Carrying: 4,
  /** On the enemy's side (else the crew's). */
  Enemy: 8,
  /** Its track broken. */
  Immobile: 16,
} as const;

const POS_SCALE = 10;
const ANGLE_SCALE = 32767 / Math.PI;

/** Every AI tank as one packet says. */
export interface UnitsFrame {
  count: number;
  id: Uint8Array;
  flags: Uint8Array;
  x: Float32Array;
  z: Float32Array;
  heading: Float32Array;
  turret: Float32Array;
}

export function createUnitsFrame(): UnitsFrame {
  return {
    count: 0,
    id: new Uint8Array(MAX_UNITS),
    flags: new Uint8Array(MAX_UNITS),
    x: new Float32Array(MAX_UNITS),
    z: new Float32Array(MAX_UNITS),
    heading: new Float32Array(MAX_UNITS),
    turret: new Float32Array(MAX_UNITS),
  };
}

function int16(v: number): number {
  const r = Math.round(v);
  return r < -32767 ? -32767 : r > 32767 ? 32767 : r;
}

/** Write the units packet into `buffer` (at least UNITS_MAX_BYTES long); returns its length. */
export function encodeUnits(buffer: ArrayBuffer, seq: number, timeMs: number, frame: Readonly<UnitsFrame>): number {
  const view = new DataView(buffer);
  const n = Math.min(MAX_UNITS, frame.count);
  view.setUint8(0, PacketType.Units);
  view.setUint16(1, seq & 0xffff);
  view.setUint32(3, Math.floor(timeMs) >>> 0);
  view.setUint8(7, n);
  for (let k = 0; k < n; k++) {
    const at = HEADER + k * UNIT_BYTES;
    view.setUint8(at, frame.id[k]);
    view.setUint8(at + 1, frame.flags[k]);
    view.setInt16(at + 2, int16(frame.x[k] * POS_SCALE));
    view.setInt16(at + 4, int16(frame.z[k] * POS_SCALE));
    view.setInt16(at + 6, int16(wrapAngle(frame.heading[k]) * ANGLE_SCALE));
    view.setInt16(at + 8, int16(wrapAngle(frame.turret[k]) * ANGLE_SCALE));
  }
  return HEADER + n * UNIT_BYTES;
}

/** Decode a units packet into `out`; false if it isn't one (or is cut short). */
export function decodeUnits(view: DataView, header: TankHeader, out: UnitsFrame): boolean {
  if (view.byteLength < HEADER || view.getUint8(0) !== PacketType.Units) return false;
  const n = Math.min(MAX_UNITS, view.getUint8(7));
  if (view.byteLength < HEADER + n * UNIT_BYTES) return false;
  header.seq = view.getUint16(1);
  header.timeMs = view.getUint32(3);
  out.count = n;
  for (let k = 0; k < n; k++) {
    const at = HEADER + k * UNIT_BYTES;
    out.id[k] = view.getUint8(at);
    out.flags[k] = view.getUint8(at + 1);
    out.x[k] = view.getInt16(at + 2) / POS_SCALE;
    out.z[k] = view.getInt16(at + 4) / POS_SCALE;
    out.heading[k] = view.getInt16(at + 6) / ANGLE_SCALE;
    out.turret[k] = view.getInt16(at + 8) / ANGLE_SCALE;
  }
  return true;
}

/** A jump this big between two packets is a wrap round the map's square (or a tank put somewhere), not a drive, m. */
const JUMP = 200;

/** How a jitter buffer (src/net/state-buffer.ts) holds units frames: tanks matched by id, angles the short way round. */
export const unitsKind = {
  create: createUnitsFrame,
  copy(from: UnitsFrame, to: UnitsFrame): UnitsFrame {
    to.count = from.count;
    to.id.set(from.id);
    to.flags.set(from.flags);
    to.x.set(from.x);
    to.z.set(from.z);
    to.heading.set(from.heading);
    to.turret.set(from.turret);
    return to;
  },
  lerp(a: UnitsFrame, b: UnitsFrame, t: number, out: UnitsFrame): UnitsFrame {
    unitsKind.copy(b, out);
    for (let k = 0; k < b.count; k++) {
      // The same tank in the older frame (almost always at the same index).
      let j = k < a.count && a.id[k] === b.id[k] ? k : -1;
      for (let m = 0; j < 0 && m < a.count; m++) if (a.id[m] === b.id[k]) j = m;
      if (j < 0 || Math.abs(b.x[k] - a.x[j]) > JUMP || Math.abs(b.z[k] - a.z[j]) > JUMP) continue;
      out.x[k] = a.x[j] + (b.x[k] - a.x[j]) * t;
      out.z[k] = a.z[j] + (b.z[k] - a.z[j]) * t;
      out.heading[k] = wrapAngle(a.heading[j] + wrapAngle(b.heading[k] - a.heading[j]) * t);
      out.turret[k] = wrapAngle(a.turret[j] + wrapAngle(b.turret[k] - a.turret[j]) * t);
    }
    return out;
  },
  /** Past the newest it holds still: an AI tank's next move isn't worth guessing for 150 ms. */
  extrapolate(state: UnitsFrame, _seconds: number, out: UnitsFrame): UnitsFrame {
    return unitsKind.copy(state, out);
  },
};
