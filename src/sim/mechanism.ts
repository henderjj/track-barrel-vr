/**
 * The mechanism kit (F1.3): every control in the tank is one of a few
 * mechanisms, written once here and driven by MechanismSystem
 * (src/systems/mechanism-system.ts). Engine-free, so it is unit tested
 * (test/mechanism.test.ts). Design note: docs/mechanisms.md.
 *
 * - Lever: one axis, limits, spring back or notches, detents (tillers, gear
 *   lever, hand throttle, breech lever), or a ratchet that holds it until
 *   the trigger frees it (parking brake).
 * - Wheel: a handwheel gripped on its rim or a crank by its knob; turns
 *   for ever or between limits, with a tick every so often (traverse and
 *   elevation wheels).
 * - Twist grip with a trigger (power traverse).
 * - Yoke: two handles on a bar turning about an upright; one hand turns it
 *   slower (periscope).
 * - Button: pressed by a fingertip or a squeeze; momentary or a switch.
 *
 * Each mechanism has its own space (its owner puts it in the scene) and is
 * given the hands in that space each frame. A held mechanism follows the
 * hand; at a limit it stops and the hand keeps going (the drawn hand stays
 * on the handle, grip locking, see hand-lock.ts), and `strain` says how far
 * past it the real hand is. Angles are radians. Hands are indexed 0 left,
 * 1 right.
 */

export type Vec3 = [number, number, number];
/** 0 the left hand, 1 the right. */
export type HandIndex = 0 | 1;

/** One hand as a mechanism sees it this frame, in the mechanism's space. */
export interface HandInput {
  /** The middle of the fist, where a gripped handle runs through it. */
  fist: Vec3;
  /** A unit direction across the fist, square to the hole its fingers make: it turns as the wrist rolls (twist grips read it). */
  across: Vec3;
  /** The index fingertip while the finger is out straight enough to press with, or null (buttons read it). */
  tip: Vec3 | null;
  /** The trigger, 0 to 1. */
  trigger: number;
  /** A tracked hand rather than a controller: steadied harder. */
  tracked: boolean;
}

/** What happened to a mechanism this step: bits, for the haptics and its owner. */
export const MechEvent = {
  None: 0,
  /** It came up against a limit. */
  Limit: 1,
  /** It passed a detent or a tick mark. */
  Detent: 2,
  /** A button went in, or a trigger was pulled. */
  Press: 4,
  /** A button came back out, or a trigger was let go. */
  Release: 8,
} as const;

const DEG = Math.PI / 180;

/** A fist within this of a handle takes hold of it, m. */
export const REACH = 0.1;
/** A hand closer than this to a mechanism's axis can't turn it (its angle round the axis is meaningless), m. */
export const MIN_HAND_RADIUS = 0.05;
/** A limit (or a tick) is felt again only after the mechanism has come this far back off it. */
const REARM = 1 * DEG;

/** Wrap an angle into (−π, π]. */
export function wrap(a: number): number {
  return a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
}

/**
 * A one-euro filter (Casiez et al., CHI 2012) for a hand's angle: smooths
 * hard while the hand is nearly still, where tracking jitter shows, and
 * hardly at all while it moves, where lag shows. Tracked hands jitter by a
 * few millimetres, a degree or so on a 40 cm lever; a controller hardly does.
 */
export class OneEuro {
  private x = Number.NaN;
  private dx = 0;

  /**
   * `minCutoff` is the cut-off frequency at rest, Hz (lower is smoother);
   * `beta` how much it rises with speed (higher lags less); `dCutoff` the
   * cut-off for the speed estimate, Hz.
   */
  constructor(
    public minCutoff: number,
    public beta: number,
    public dCutoff = 1,
  ) {}

  reset(): void {
    this.x = Number.NaN;
    this.dx = 0;
  }

  /** Filter `value` taken `dt` seconds after the last. */
  filter(value: number, dt: number): number {
    if (Number.isNaN(this.x) || dt <= 0) {
      this.x = value;
      this.dx = 0;
      return value;
    }
    const rawDx = (value - this.x) / dt;
    this.dx += smoothing(dt, this.dCutoff) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += smoothing(dt, cutoff) * (value - this.x);
    return this.x;
  }
}

function smoothing(dt: number, cutoff: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

/**
 * Filter settings for each kind of hand. Controllers barely jitter, so they
 * are filtered only lightly; tracked hands are steadied while still.
 */
export const CONTROLLER_FILTER = { minCutoff: 8, beta: 0.5 } as const;
export const TRACKED_HAND_FILTER = { minCutoff: 1.5, beta: 4 } as const;

/** Out from this share of a wheel's radius (now and last frame), a hand turns it by its angle round the axle (`HandAngle.stepAround`). */
const ON_RIM = 0.5;
/** A hand taking hold out from this share of a wheel's radius is on its knob, and starts off going round the axle. */
const ON_KNOB = 0.9;
/** Out from this share, a hand going round the axle does too. */
const ROUND_FROM = 0.3;
/** The hand's position is smoothed over this long for that, s, so a millimetre of tremor can't steer it. */
const STEADY_TIME = 0.03;
/** Where the hand has been lately, averaged over this long, s: the middle of the circles it is going round. */
const CENTRE_TIME = 0.5;
/** Nearer than this to where it has been lately, m, the hand isn't going round anything. */
const STILL = 0.006;
/** A swing round that middle bigger than this in a frame is a jerk, not going round. */
const JERK = 135 * DEG;
/** Which way the hand is going round now: its going round over about this long, s. */
const NOW_TIME = 0.15;
/** ...once that is at least this much. */
const NOW_SPIN = 8 * DEG;
/** Whether it is going round the axle: its going round, and round the axle, over about this long, s. */
const LATELY_TIME = 0.5;
/** ...once it has gone round at least this much... */
const LATELY_SPIN = 45 * DEG;
/** ...and round the axle at least this share as far. */
const ROUND_SHARE = 0.5;
/** How long it remembers going round the axle against the way the hand was going round, s... */
const BESIDE_TIME = 1.5;
/** ...which, once this much, says the hand is going round beside the axle, not round it. */
const BESIDE = 10 * DEG;
/** A hand moving further than this share of a wheel's radius in one frame jumped (the frame stalled). */
const JUMP = 0.5;
/**
 * A direct wheel's middle (where the hand's circles are centred: the axle
 * when it takes hold) moves to the middle of the hand's own circles this
 * fast, s, so a hand circling off the axle without looking turns it evenly
 * (John, 2026-11-20: laying the gun blind through the sight).
 */
const FIT_TIME = 0.15;
/** The circles are fitted to where the hand has been over about this long, s. */
const FIT_MEMORY = 1;
/** The middle stays within this share of the wheel's radius of the axle. */
const MAX_DRIFT = 0.6;
/**
 * The middle follows the hand's circles only while it is going round: at
 * full speed once it has gone this far round lately (over CIRCLING_TIME),
 * not at all while it nudges back and forth, so small turns on the knob
 * stay exact round the axle.
 */
const CIRCLING = 180 * DEG;
const CIRCLING_TIME = 1;
/** A direct wheel left behind the hand by a hand cutting in near its middle catches up with it over about this long, s, once the hand is back out. */
const LAG_TIME = 0.5;

/**
 * A hand's angle round a mechanism's axis, unwrapped (so a crank can go
 * round and round) and steadied by a one-euro filter.
 */
class HandAngle {
  private readonly filter = new OneEuro(CONTROLLER_FILTER.minCutoff, CONTROLLER_FILTER.beta);
  private last = 0;
  private unwrapped = 0;
  private lastX = 0;
  private lastY = 0;
  /** The hand's smoothed position. */
  private handX = 0;
  private handY = 0;
  /** Where the hand has been lately (the middle of its circles), and its angle round there (NaN: too near). */
  private midX = 0;
  private midY = 0;
  private aroundMid = Number.NaN;
  /** How far the hand went round that middle, just now and lately, and round the axle lately, radians (fading sums). */
  private spinNow = 0;
  private spinLately = 0;
  private roundLately = 0;
  /** How far it went round the axle against the way the hand was going round, lately (a fading sum). */
  private beside = 0;
  /** Which way the hand was last surely going round (+1 anticlockwise, -1, 0 not yet). */
  private way = 0;
  /**
   * Fading sums of where the hand has been, for fitting a circle to it
   * (`stepDirect`): x², xy, y², x, y, 1, x·r², y·r², r², each times dt.
   */
  private readonly sums = new Float64Array(9);
  /** How far a direct wheel is behind (+ ahead) of the hand's angle round the middle, radians: a hand that cut in near the middle left it there. */
  private lag = 0;

  /** The hand takes hold at `angle` (not NaN); returns it. */
  start(angle: number, tracked: boolean): number {
    const f = tracked ? TRACKED_HAND_FILTER : CONTROLLER_FILTER;
    this.filter.minCutoff = f.minCutoff;
    this.filter.beta = f.beta;
    this.filter.reset();
    this.last = angle;
    this.unwrapped = angle;
    return this.filter.filter(angle, 0);
  }

  /** The hand is at `angle` now (NaN: lost or over the axis), `dt` after the last: its steadied, unwrapped angle, or NaN. */
  step(angle: number, dt: number): number {
    if (Number.isNaN(angle)) {
      return Number.NaN;
    }
    this.unwrapped += wrap(angle - this.last);
    this.last = angle;
    return this.filter.filter(this.unwrapped, dt);
  }

  /**
   * Round a wheel's axle: the hand takes hold at (x, y) in wheel space,
   * reading as `angle` (not NaN); returns its steadied angle. Taking hold
   * out on the knob's circle of a wheel of `radius`, it is taken to be
   * going round the axle from the start.
   */
  startAround(x: number, y: number, angle: number, tracked: boolean, radius = 0): number {
    this.lastX = x;
    this.lastY = y;
    this.handX = x;
    this.handY = y;
    const onKnob = radius > 0 && x * x + y * y >= (ON_KNOB * radius) ** 2;
    this.midX = onKnob ? 0 : x;
    this.midY = onKnob ? 0 : y;
    this.aroundMid = Number.NaN;
    this.spinNow = 0;
    this.spinLately = 0;
    this.roundLately = 0;
    this.beside = 0;
    this.way = 0;
    return this.start(angle, tracked);
  }

  /**
   * Round a wheel's axle: the hand is at (x, y) in wheel space now, `dt`
   * after the last; its steadied, unwrapped angle.
   *
   * Two readings of how far the hand went round (John's headset notes,
   * 2026-11-07 and 11-08). One is its angle round the axle: exact while the
   * hand is on the knob, but near the axle it swings wildly, and for a hand
   * going round in circles beside the axle it goes back every circle. The
   * other is its angle round the middle of where it has been lately: a hand
   * going round in circles anywhere goes round that once a circle, always
   * the same way, and a hand drifting to and fro doesn't go round it at all.
   * Laptop touchpads read circular scrolling this way (Synaptics'
   * ChiralMotion): by which way the finger is going round, not where it is.
   *
   * A hand taking hold on the knob starts off going round the axle (the
   * middle starts there). The crank goes by the angle round the axle out on
   * the knob's circle, and nearer in while the hand is going round the
   * axle, unless that is against the way the hand is going round just now,
   * or has lately been (`BESIDE`: the hand is going round beside the axle;
   * forgotten when the hand turns back). Otherwise it goes by the angle
   * round the middle. So a hand going round in circles turns the crank once
   * a circle, wherever the circles are, and never backwards; and small,
   * careful turns on the knob, and turning back on it, are exact.
   */
  stepAround(x: number, y: number, radius: number, dt: number): number {
    // How far the (steadied) hand went round the middle of where it has been lately.
    const steady = dt > 0 ? 1 - Math.exp(-dt / STEADY_TIME) : 0;
    this.handX += steady * (x - this.handX);
    this.handY += steady * (y - this.handY);
    let bend = 0;
    const k = dt > 0 ? 1 - Math.exp(-dt / CENTRE_TIME) : 0;
    this.midX += k * (this.handX - this.midX);
    this.midY += k * (this.handY - this.midY);
    const ox = this.handX - this.midX;
    const oy = this.handY - this.midY;
    if (ox * ox + oy * oy < STILL * STILL) {
      this.aroundMid = Number.NaN;
    } else {
      // Measured like wheel angles, so going round anticlockwise turns the wheel anticlockwise.
      const a = Math.atan2(-ox, oy);
      if (!Number.isNaN(this.aroundMid)) {
        const t = wrap(a - this.aroundMid);
        if (Math.abs(t) < JERK) bend = t;
      }
      this.aroundMid = a;
    }
    // How far it went round the axle, when not too near it now and last frame.
    const r2 = Math.min(x * x + y * y, this.lastX * this.lastX + this.lastY * this.lastY);
    const round = r2 >= (ROUND_FROM * radius) ** 2 ? wrap(Math.atan2(-x, y) - Math.atan2(-this.lastX, this.lastY)) : 0;
    const now = Math.exp(-dt / NOW_TIME);
    const lately = Math.exp(-dt / LATELY_TIME);
    this.spinNow = this.spinNow * now + bend;
    this.spinLately = this.spinLately * lately + bend;
    this.roundLately = this.roundLately * lately + round;

    // A hand that jumped a long way in one frame (a stalled frame) can't be read going round: go by the axle.
    const dx = x - this.lastX;
    const dy = y - this.lastY;
    const jumped = dx * dx + dy * dy > (JUMP * radius) ** 2;
    const against = !jumped && Math.abs(this.spinNow) > NOW_SPIN && round * this.spinNow < 0;
    if (Math.abs(this.spinNow) > NOW_SPIN && Math.sign(this.spinNow) !== this.way) {
      // The hand turned back: what went before says nothing about where its new circles are.
      this.way = Math.sign(this.spinNow);
      this.beside = 0;
    }
    this.beside = this.beside * Math.exp(-dt / BESIDE_TIME) + (against ? Math.abs(round) : 0);
    const circling = Math.abs(this.spinLately) > LATELY_SPIN;
    const roundAxle = circling && this.roundLately * this.spinLately >= ROUND_SHARE * this.spinLately * this.spinLately;
    let turn = bend;
    if (jumped || (!against && this.beside < BESIDE && r2 >= (ROUND_FROM * radius) ** 2 && (roundAxle || r2 >= (ON_RIM * radius) ** 2))) {
      turn = round;
    }
    this.unwrapped += turn;
    this.lastX = x;
    this.lastY = y;
    return this.filter.filter(this.unwrapped, dt);
  }

  /**
   * A direct wheel: the hand takes hold at (x, y) in wheel space, reading
   * as `angle` (not NaN), on a wheel of `radius` that reads no nearer its
   * middle than `near`; returns its steadied angle. The middle starts on the
   * axle.
   */
  startDirect(x: number, y: number, angle: number, tracked: boolean, _near: number): number {
    this.lastX = x;
    this.lastY = y;
    this.midX = 0;
    this.midY = 0;
    this.roundLately = 0;
    this.lag = 0;
    this.sums.fill(0);
    return this.start(angle, tracked);
  }

  /**
   * Round a wheel's axle, directly (a `direct` wheel): the hand is at (x, y)
   * in wheel space now, `dt` after the last; its steadied, unwrapped angle.
   *
   * The angle moves on by how far the hand went round the middle of its own
   * circles as seen from where it was, never nearer that middle than
   * `near`: so a degree of hand round its circle is a degree of wheel, and
   * a hand cutting in close to the middle turns it less there instead of
   * making it jump. The middle starts on the axle, so small careful turns
   * on the knob read exactly as they did when it was always the axle (PR
   * #32, and again from 15 November 2026, PR #111).
   *
   * The middle then moves to where the hand's circles are really centred:
   * the middle of the circle that best fits where the hand has been over
   * the last FIT_MEMORY (Kasa's least-squares fit, with the oldest places
   * fading out), staying within MAX_DRIFT of the axle. A hand
   * going round blind, its eye at the sight, soon circles off the axle;
   * measured round the axle, a circle 3 cm off on an 8 cm crank turned it
   * twice as fast on one side as the other (John, 20 November 2026), but
   * round its own middle it turns evenly once that is found, within a turn.
   * The middle only moves while the hand is going round (CIRCLING), so a
   * hand held still or nudging back and forth leaves it where it is.
   */
  stepDirect(x: number, y: number, near: number, radius: number, dt: number): number {
    const hx = x - this.midX;
    const hy = y - this.midY;
    const lx = this.lastX - this.midX;
    const ly = this.lastY - this.midY;
    const out = Math.sqrt(Math.min(hx * hx + hy * hy, lx * lx + ly * ly));
    let turn: number;
    if (out >= near) {
      // Out on the circle: the wheel goes by the hand's angle round the middle (a degree for a degree), and any lag
      // left from a hand that cut in (below) is made up gently.
      if (dt > 0) this.lag *= Math.exp(-dt / LAG_TIME);
      turn = wrap(Math.atan2(-hx, hy) + this.lag - this.unwrapped);
    } else {
      // Near the middle: only as far as the hand's arc would turn it at `near` out, so a hand drifting in
      // towards the middle never spins it faster than on the circle (John, 2026-11-28: the periscope's
      // small crank spun with the hand near its middle). The wheel lags the hand's angle meanwhile.
      const round = out > 1e-6 ? wrap(Math.atan2(-hx, hy) - Math.atan2(-lx, ly)) : 0;
      turn = (round * out) / near;
      this.lag = wrap(this.unwrapped + turn - Math.atan2(-hx, hy));
    }
    this.unwrapped += turn;
    if (dt > 0) {
      // Where the hand has been, the oldest fading.
      const m = this.sums;
      const fade = Math.exp(-dt / FIT_MEMORY);
      for (let i = 0; i < 9; i++) m[i] *= fade;
      const r2 = x * x + y * y;
      m[0] += dt * x * x;
      m[1] += dt * x * y;
      m[2] += dt * y * y;
      m[3] += dt * x;
      m[4] += dt * y;
      m[5] += dt;
      m[6] += dt * x * r2;
      m[7] += dt * y * r2;
      m[8] += dt * r2;
      // Move the middle towards the fitted circle's, as far as the hand is going round.
      this.roundLately = this.roundLately * Math.exp(-dt / CIRCLING_TIME) + turn;
      const circling = Math.min(1, Math.abs(this.roundLately) / CIRCLING);
      if (circling > 0) this.fitMiddle(circling * (1 - Math.exp(-dt / FIT_TIME)), MAX_DRIFT * radius);
    }
    this.lastX = x;
    this.lastY = y;
    return this.filter.filter(this.unwrapped, dt);
  }

  /**
   * Move the middle share `k` of the way to the middle of the circle that
   * best fits where the hand has been (x² + y² + Dx + Ey + F = 0 by least
   * squares: Kasa 1976), kept within `most` of the axle. Nothing moves
   * while the places so far are too nearly in a line to fit a circle to.
   */
  private fitMiddle(k: number, most: number): void {
    const [xx, xy, yy, sx, sy, n, xr, yr, rr] = this.sums;
    // The normal equations [xx xy sx; xy yy sy; sx sy n] [D E F] = -[xr yr rr], by Cramer's rule.
    const c0 = yy * n - sy * sy;
    const c1 = xy * n - sy * sx;
    const c2 = xy * sy - yy * sx;
    const det = xx * c0 - xy * c1 + sx * c2;
    // Their scale: spread (m²) squared, times time (s) cubed.
    if (!(Math.abs(det) > 1e-12 * n * n * n)) return;
    const d = (-xr * c0 + xy * (yr * n - sy * rr) - sx * (yr * sy - yy * rr)) / det;
    const e = (-xx * (yr * n - sy * rr) + xr * c1 - sx * (xy * rr - yr * sx)) / det;
    let tx = -d / 2;
    let ty = -e / 2;
    const far = Math.hypot(tx, ty);
    if (far > most) {
      tx *= most / far;
      ty *= most / far;
    }
    this.midX += k * (tx - this.midX);
    this.midY += k * (ty - this.midY);
  }

  /** The middle of the hand's circles, wheel space, into `out` (a direct wheel's; tests). */
  middle(out: [number, number]): [number, number] {
    out[0] = this.midX;
    out[1] = this.midY;
    return out;
  }
}

/** Ticks as an angle passes marks every `every` radians, each felt again only once the angle has moved off it. */
class Ticker {
  private lastMark = Number.NaN;
  private armed = true;

  /** Returns true when the angle passed a mark going from `before` to `after`. */
  step(before: number, after: number, every: number): boolean {
    if (!(every > 0)) {
      return false;
    }
    if (!this.armed && Math.abs(after - this.lastMark) > REARM) {
      this.armed = true;
    }
    const a = Math.floor(before / every);
    const b = Math.floor(after / every);
    if (a === b) {
      return false;
    }
    // The mark crossed: the upper of the two going up, the same going down.
    const mark = Math.max(a, b) * every;
    if (mark === this.lastMark && !this.armed) {
      return false;
    }
    this.lastMark = mark;
    this.armed = false;
    return true;
  }
}

/** Felt once on reaching a limit, again only once it has come back `rearm` off it (radians). */
class LimitBump {
  private at = false;
  rearm = REARM;

  step(angle: number, min: number, max: number): boolean {
    const at = angle >= max - 1e-6 || angle <= min + 1e-6;
    if (at && !this.at) {
      this.at = true;
      return true;
    }
    if (this.at && angle < max - this.rearm && angle > min + this.rearm) {
      this.at = false;
    }
    return false;
  }
}

/** Distance from `p` to the segment from `a` along unit `d` for `lo` to `hi`, and the parameter of the nearest point. */
function segment(
  p: Vec3,
  ax: number,
  ay: number,
  az: number,
  dx: number,
  dy: number,
  dz: number,
  lo: number,
  hi: number,
  out: { t: number },
): number {
  const along = (p[0] - ax) * dx + (p[1] - ay) * dy + (p[2] - az) * dz;
  const t = along < lo ? lo : along > hi ? hi : along;
  out.t = t;
  return Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy, p[2] - az - t * dz);
}
const seg = { t: 0 };
const shifted: Vec3 = [0, 0, 0];

/** What every mechanism offers its system: taking hold, following the hands, and where a hand on it is drawn. */
export abstract class Mechanism {
  /** Which hands hold it, [left, right]. */
  readonly held: [boolean, boolean] = [false, false];
  /** How far each holding hand is past where the mechanism could follow it, radians (felt as a strain buzz). */
  readonly strain: [number, number] = [0, 0];
  /** A fist within this of a handle takes hold of it, m. */
  reachRadius = REACH;

  /** Whether a hand pushing on past where it can go feels a light buzz for it (MechanismSystem); a lever with a `firmStop` doesn't. */
  get strainFelt(): boolean {
    return true;
  }

  /** Held by either hand. */
  get anyHeld(): boolean {
    return this.held[0] || this.held[1];
  }

  /** How far `hand`'s fist is from where it could take hold, m (Infinity: it can't, say because the other hand has the only handle). */
  abstract reach(side: HandIndex, hand: HandInput): number;

  /** `hand` takes hold; false when it can't from there. */
  abstract grab(side: HandIndex, hand: HandInput): boolean;

  release(side: HandIndex): void {
    this.held[side] = false;
    this.strain[side] = 0;
  }

  /** Step `dt` seconds with the hands as they are now (null: not there). Returns MechEvent bits. */
  abstract update(dt: number, hands: readonly (HandInput | null)[]): number;

  /**
   * Grip locking: where a fist at `fist` closes on the handle (into
   * `point`) and which way the handle runs (`axis`, unit). `side` is a hand
   * of this page's that holds it, or -1 for the crewmate's hand, which is
   * put on the handle nearest it.
   */
  abstract lock(side: HandIndex | -1, fist: Vec3, point: Vec3, axis: Vec3): void;

  /** A point to take hold at, for tests and the practice crewmate: `which` picks a handle (0 left, 1 right) where there are two. */
  abstract handle(which: HandIndex, out: Vec3): Vec3;

  /** How far `hand`'s fist is from where it would hold this, m, for those that say (a wheel). */
  offHandle?(hand: HandInput): number;
}

// ---------------------------------------------------------------- Lever

export interface LeverSpec {
  /** Pivot to the top of the handle, m. */
  length: number;
  /** The handle: this much of the top of the lever is gripped, m. */
  gripLength: number;
  /** Furthest back and forwards it goes, radians. */
  min: number;
  max: number;
  /** Where it springs back to when let go, radians. */
  rest: number;
  /** How fast it goes back when let go: the rate of its exponential return, 1/s (0 stays where it was left). */
  spring: number;
  /** Angles that tick in the hand as the lever passes them, radians. */
  detents: readonly number[];
  /** Angles this close to rest count as rest when read as a drive demand, radians. */
  deadband: number;
  /** Notches it settles into when let go, at the spring's rate (a gate or a ratchet): the nearest one, instead of `rest`. */
  notches?: readonly number[];
  /**
   * A ratchet (F1.18's parking brake): the hand moves the lever only this way
   * (+1 forwards, -1 back) unless its trigger is pulled, which frees the
   * pawl (the release latch on the handle) and lets it go back.
   */
  ratchet?: 1 | -1;
  /**
   * A squeeze latch on the handle's front, under the index finger (the
   * parking brake's release): a hand on the handle is drawn closed round it
   * this far from the pivot, m, thumb up and its fingers round the handle's
   * front (the side it leans to), so the index finger rests on the latch.
   */
  latch?: { fist: number };
  /**
   * A firm stop at each limit, radians: one jolt on reaching it and then
   * nothing while the hand holds the lever there, however hard it pushes on,
   * until the lever has come back this far off it (the driver's tillers, held
   * fully forwards: John's headset test, 22 December 2026). Without it a hand
   * pushing past a limit feels a light strain buzz, and the jolt comes again
   * `REARM` off.
   */
  firmStop?: number;
}

/**
 * The angle round the pivot of a point at height `y` and depth `z` in lever
 * space, as a lever angle (0 straight up, positive forwards), or NaN when it
 * is too close to the pivot to say.
 */
export function angleOf(y: number, z: number): number {
  if (y * y + z * z < MIN_HAND_RADIUS * MIN_HAND_RADIUS) {
    return Number.NaN;
  }
  return Math.atan2(-z, y);
}

/**
 * A lever. Lever space: it turns about the X axis through its pivot at the
 * origin; at angle 0 it stands straight up (+Y), and a positive angle tips
 * its top forwards, towards -Z, the way the player faces.
 *
 * While held, the lever's angle follows the angle of the hand round the
 * pivot, measured in the plane the lever swings in (the hand's sideways
 * position doesn't matter), keeping the difference there was when the hand
 * took hold so the lever never jumps. It stops at its limits; `overshoot`
 * says how far past the limit the real hand is. Let go, it springs back to
 * its rest angle, settles into its nearest notch, or stays put.
 */
export class Lever extends Mechanism {
  /** Where the lever is now, radians. */
  angle: number;
  /** How far past a limit the hand would take it, radians (signed: negative past `min`); 0 within the limits. */
  overshoot = 0;
  /** A ratchet's pawl is lifted: the holding hand's trigger is pulled (`spec.ratchet`). */
  freed = false;
  /**
   * A stop short of `spec.max` the lever can't be pushed past, radians, or null for none: a
   * Sherman's tillers rest against one and are only pulled back (John's headset test, 1 November 2026).
   */
  forwardStop: number | null = null;
  /**
   * A grip away from the handle, or null for none: its top this far from the
   * handle's top, lever space, m, moving with the handle without turning (a
   * rod joins them). While it is set the hands hold that grip, upright and
   * `offsetGripLength` long, instead of the handle, and a hand on it moves
   * the lever just as it would on the handle. The driver's convoy grips
   * (src/sim/convoy-seat.ts).
   */
  gripOffset: Readonly<Vec3> | null = null;
  /** The length of the grip at `gripOffset`, m. */
  offsetGripLength = 0.1;
  private holder: HandIndex | -1 = -1;
  private offset = 0;
  private readonly hand = new HandAngle();
  private readonly bump = new LimitBump();

  constructor(readonly spec: LeverSpec) {
    super();
    this.angle = spec.rest;
    if (spec.firmStop !== undefined) this.bump.rearm = spec.firmStop;
  }

  get strainFelt(): boolean {
    return this.spec.firmStop === undefined;
  }

  reach(side: HandIndex, hand: HandInput): number {
    if (this.holder !== -1 && this.holder !== side) {
      return Infinity;
    }
    const { length, gripLength } = this.spec;
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const o = this.gripOffset;
    if (o) return segment(hand.fist, o[0], length * c + o[1], -length * s + o[2], 0, -1, 0, 0, this.offsetGripLength, seg);
    return segment(hand.fist, 0, 0, 0, 0, c, -s, length - gripLength, length, seg);
  }

  /** Where a fist at `fist` would be on the handle itself: the fist less the offset grip's offset. */
  private onHandle(fist: Vec3): Vec3 {
    const o = this.gripOffset;
    if (!o) return fist;
    shifted[0] = fist[0] - o[0];
    shifted[1] = fist[1] - o[1];
    shifted[2] = fist[2] - o[2];
    return shifted;
  }

  grab(side: HandIndex, hand: HandInput): boolean {
    const f = this.onHandle(hand.fist);
    const a = angleOf(f[1], f[2]);
    if (Number.isNaN(a) || (this.holder !== -1 && this.holder !== side)) {
      return false;
    }
    this.offset = wrap(this.angle - this.hand.start(a, hand.tracked));
    this.holder = side;
    this.held[side] = true;
    return true;
  }

  release(side: HandIndex): void {
    super.release(side);
    if (this.holder === side) {
      this.holder = -1;
      this.overshoot = 0;
      this.freed = false;
    }
  }

  update(dt: number, hands: readonly (HandInput | null)[]): number {
    const { min, ratchet } = this.spec;
    const max = this.forwardStop === null ? this.spec.max : Math.min(this.spec.max, this.forwardStop);
    const before = this.angle;
    let events: number = MechEvent.None;
    if (this.holder !== -1) {
      const hand = hands[this.holder];
      const f = hand ? this.onHandle(hand.fist) : null;
      const smooth = this.hand.step(f ? angleOf(f[1], f[2]) : Number.NaN, dt);
      // NaN keeps the lever where it is for this step: the hand is over the pivot or lost.
      if (ratchet) {
        const trigger = hand ? hand.trigger : 0;
        this.freed = this.freed ? trigger > TRIGGER_OFF : trigger > TRIGGER_ON;
      }
      if (!Number.isNaN(smooth)) {
        const wanted = smooth + this.offset;
        let angle = wanted < min ? min : wanted > max ? max : wanted;
        // The pawl holds it against the hand going the other way.
        if (ratchet && !this.freed && (angle - before) * ratchet < 0) angle = before;
        this.angle = angle;
        this.overshoot = wanted - this.angle;
      }
      this.strain[this.holder] = Math.abs(this.overshoot);
    } else {
      this.angle += (this.settle() - this.angle) * (1 - Math.exp(-this.spec.spring * dt));
      if (this.angle > max) this.angle = max;
      this.overshoot = 0;
    }
    if (this.bump.step(this.angle, min, max)) {
      events |= MechEvent.Limit;
    }
    if (this.holder !== -1) {
      for (const d of this.spec.detents) {
        if ((before < d && this.angle >= d) || (before > d && this.angle <= d)) {
          events |= MechEvent.Detent;
        }
      }
    }
    return events;
  }

  /** Where it goes when let go: its nearest notch, or rest. */
  private settle(): number {
    const notches = this.spec.notches;
    if (!notches || notches.length === 0) {
      return this.spec.rest;
    }
    return notches[this.notch()];
  }

  /** The index of the notch nearest the lever now (0 when it has none). */
  notch(): number {
    const notches = this.spec.notches;
    let best = 0;
    if (notches) {
      for (let i = 1; i < notches.length; i++) {
        if (Math.abs(notches[i] - this.angle) < Math.abs(notches[best] - this.angle)) best = i;
      }
    }
    return best;
  }

  /** The lever as a demand from −1 (fully back) to 1 (fully forwards), 0 within the deadband round rest. */
  demand(): number {
    const { rest, min, max, deadband } = this.spec;
    const a = this.angle - rest;
    if (Math.abs(a) <= deadband) {
      return 0;
    }
    return a > 0 ? (a - deadband) / (max - rest - deadband) : (a + deadband) / (rest - min - deadband);
  }

  /** The handle's middle in lever space at the current angle, into `out`. */
  gripCentre(out: Vec3): Vec3 {
    const o = this.gripOffset;
    if (o) {
      out[0] = o[0];
      out[1] = this.spec.length * Math.cos(this.angle) + o[1] - this.offsetGripLength / 2;
      out[2] = -this.spec.length * Math.sin(this.angle) + o[2];
      return out;
    }
    const r = this.spec.length - this.spec.gripLength / 2;
    out[0] = 0;
    out[1] = r * Math.cos(this.angle);
    out[2] = -r * Math.sin(this.angle);
    return out;
  }

  handle(_which: HandIndex, out: Vec3): Vec3 {
    return this.gripCentre(out);
  }

  lock(_side: HandIndex | -1, fist: Vec3, point: Vec3, axis: Vec3): void {
    const { length, gripLength } = this.spec;
    const c = Math.cos(this.angle);
    const s = Math.sin(this.angle);
    const o = this.gripOffset;
    if (o) {
      const ty = length * c + o[1];
      segment(fist, o[0], ty, -length * s + o[2], 0, -1, 0, 0, this.offsetGripLength, seg);
      point[0] = o[0];
      point[1] = ty - seg.t;
      point[2] = -length * s + o[2];
      axis[0] = 0;
      axis[1] = 1;
      axis[2] = 0;
      return;
    }
    // A handle with a latch is held where the index finger finds the latch.
    let t = this.spec.latch?.fist ?? 0;
    if (!this.spec.latch) {
      segment(fist, 0, 0, 0, 0, c, -s, length - gripLength, length, seg);
      t = seg.t;
    }
    point[0] = 0;
    point[1] = t * c;
    point[2] = -t * s;
    axis[0] = 0;
    axis[1] = c;
    axis[2] = -s;
  }
}

// ---------------------------------------------------------------- Wheel

export interface WheelSpec {
  /** The rim's radius, to the middle of its tube (crank: the knob's distance from the axle), m. */
  radius: number;
  /** 'rim': gripped anywhere on the rim, by one hand or both; 'crank': by a knob standing out of the face, one hand. */
  grip: 'rim' | 'crank';
  /** How far the crank's knob stands out of the wheel's face, m (unused for a rim). */
  knobLength: number;
  /** Limits, radians of wheel turn (−Infinity and Infinity: it turns for ever). */
  min: number;
  max: number;
  /** A tick in the hand every this many radians turned (0: none). */
  tickEvery: number;
  /** What one turn is worth to whatever it drives (degrees of traverse, say): `value()` is turns times this. */
  perTurn: number;
  /** A crank with a trigger bar along its knob, pulled by the holding hand's index finger: `firing`, with Press and Release events. */
  trigger?: boolean;
  /**
   * Turns with the hand's angle round the middle of its circles, which
   * starts on the axle (`HandAngle.stepDirect`): a degree of hand round the
   * knob's circle is a degree of wheel, for precise laying, and circles
   * that drift off the axle still turn it evenly. Otherwise it follows the
   * hand's circling (`HandAngle.stepAround`), which forgives circles off
   * the axle but reads small careful moves less exactly. The turret's
   * traverse crank and elevation handwheel are direct.
   */
  direct?: boolean;
}

/** Nearer a direct wheel's axle than this share of its radius, a hand turns it less the nearer it is (`HandAngle.stepDirect`). */
const NEAR_AXLE = 0.5;
/**
 * ...and never less than this, m, so a small crank's hand drifting in
 * towards the middle turns it no faster than this much lever would (John,
 * 2026-11-28: the periscope's 4 cm crank spun with the hand near its
 * middle). The gun's 8 cm cranks keep half their radius.
 */
const MIN_LEVER = 0.03;
/** Where a direct wheel of `radius` starts to turn less than the hand's angle round its middle, m. */
const nearOf = (radius: number) => Math.max(NEAR_AXLE * radius, MIN_LEVER);

/** The angle round a wheel's axle of a point at (x, y) in wheel space: 0 at the top, positive anticlockwise seen from the front, or NaN near the axle. */
export function wheelAngleOf(x: number, y: number): number {
  if (x * x + y * y < MIN_HAND_RADIUS * MIN_HAND_RADIUS) {
    return Number.NaN;
  }
  return Math.atan2(-x, y);
}

/**
 * A handwheel or a crank. Wheel space: the axle runs along Z through the
 * origin and the wheel's face looks along +Z, towards the player; its angle
 * is positive anticlockwise as they see it (as Three.js turns about +Z), 0
 * with the crank's knob at the top.
 *
 * A held wheel follows the hand's movement round the axle, unwrapped so it
 * can turn many times: each frame it turns by how far the hand moved round
 * since the last (`HandAngle.stepAround`), so where the hand took hold
 * doesn't matter, a hand going round a little off the axle (as hands
 * turning a crank do) still turns it smoothly, and one drifting over the
 * middle doesn't make it jump. A `direct` wheel (the turret's) instead
 * follows the hand's angle round the middle of its circles, found from the
 * axle out (`HandAngle.stepDirect`), so small turns are exact and blind
 * circles off the axle turn it evenly. Two hands on a rim turn it
 * by the mean of where each would take it. It stops
 * at its limits like a lever; a wheel let go stays where it is. A crank
 * with a `trigger` reads its holding hand's trigger as `firing`, like a
 * twist grip.
 */
export class Wheel extends Mechanism {
  /** How far it has turned from the start, radians (many turns). */
  angle = 0;
  /** The holding hand's trigger is pulled (a crank with a `trigger`). */
  firing = false;
  private readonly hands = [new HandAngle(), new HandAngle()];
  private readonly offset: [number, number] = [0, 0];
  /** Where on the rim each hand closed, relative to the wheel's turn. */
  private readonly spot: [number, number] = [0, 0];
  private readonly ticker = new Ticker();
  private readonly bump = new LimitBump();

  constructor(readonly spec: WheelSpec) {
    super();
  }

  /** Turns from the start. */
  get turns(): number {
    return this.angle / (2 * Math.PI);
  }

  /** Turns times `perTurn`. */
  value(): number {
    return this.turns * this.spec.perTurn;
  }

  reach(side: HandIndex, hand: HandInput): number {
    if (this.held[side] || (this.spec.grip === 'crank' && this.anyHeld)) {
      return Infinity;
    }
    const [x, y, z] = hand.fist;
    const r = this.spec.radius;
    if (this.spec.grip === 'crank') {
      const kx = -r * Math.sin(this.angle);
      const ky = r * Math.cos(this.angle);
      const kz = z < 0 ? 0 : z > this.spec.knobLength ? this.spec.knobLength : z;
      return Math.hypot(x - kx, y - ky, z - kz);
    }
    return Math.hypot(Math.hypot(x, y) - r, z);
  }

  grab(side: HandIndex, hand: HandInput): boolean {
    if (this.reach(side, hand) === Infinity) {
      return false;
    }
    this.held[side] = true;
    // A fist too near the axle to read its angle (on a small crank) is taken to be on the knob, and turns it from there.
    let a = wheelAngleOf(hand.fist[0], hand.fist[1]);
    if (Number.isNaN(a)) a = this.angle;
    const start = this.spec.direct
      ? this.hands[side].startDirect(hand.fist[0], hand.fist[1], a, hand.tracked, nearOf(this.spec.radius))
      : this.hands[side].startAround(hand.fist[0], hand.fist[1], a, hand.tracked, this.spec.radius);
    this.offset[side] = this.angle - start;
    this.spot[side] = this.spec.grip === 'crank' ? 0 : wrap(a - this.angle);
    return true;
  }

  update(dt: number, hands: readonly (HandInput | null)[]): number {
    const { min, max } = this.spec;
    const before = this.angle;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < 2; i++) {
      if (!this.held[i]) continue;
      const hand = hands[i];
      if (!hand) continue;
      const [x, y] = hand.fist;
      const r = this.spec.radius;
      sum += (this.spec.direct ? this.hands[i].stepDirect(x, y, nearOf(r), r, dt) : this.hands[i].stepAround(x, y, r, dt)) + this.offset[i];
      count++;
    }
    let overshoot = 0;
    if (count > 0) {
      const wanted = sum / count;
      this.angle = wanted < min ? min : wanted > max ? max : wanted;
      overshoot = Math.abs(wanted - this.angle);
    }
    if (this.held[0]) this.strain[0] = overshoot;
    if (this.held[1]) this.strain[1] = overshoot;
    let events: number = MechEvent.None;
    if ((Number.isFinite(min) || Number.isFinite(max)) && this.bump.step(this.angle, min, max)) {
      events |= MechEvent.Limit;
    }
    if (this.anyHeld && this.ticker.step(before, this.angle, this.spec.tickEvery)) {
      events |= MechEvent.Detent;
    }
    if (this.spec.trigger) {
      const hand = this.held[0] ? hands[0] : this.held[1] ? hands[1] : null;
      const trigger = hand ? hand.trigger : 0;
      const pulled = this.firing ? trigger > TRIGGER_OFF : trigger > TRIGGER_ON;
      if (pulled !== this.firing) {
        this.firing = pulled;
        events |= pulled ? MechEvent.Press : MechEvent.Release;
      }
    }
    return events;
  }

  /**
   * How far `hand`'s fist is from where it holds this wheel, m: from a
   * crank's knob (anywhere along it), or from the rim. Felt as a buzz when
   * a hand laying the gun blind wanders off its handle (MechanismSystem).
   */
  offHandle(hand: HandInput): number {
    const [x, y, z] = hand.fist;
    const r = this.spec.radius;
    if (this.spec.grip === 'crank') {
      const kz = z < 0 ? 0 : z > this.spec.knobLength ? this.spec.knobLength : z;
      return Math.hypot(x + r * Math.sin(this.angle), y - r * Math.cos(this.angle), z - kz);
    }
    return Math.hypot(Math.hypot(x, y) - r, z);
  }

  /** The middle of `side`'s circles while it holds a direct wheel, wheel space, into `out` (tests). */
  middle(side: HandIndex, out: [number, number]): [number, number] {
    return this.hands[side].middle(out);
  }

  handle(which: HandIndex, out: Vec3): Vec3 {
    const r = this.spec.radius;
    // A crank's knob halfway out; a rim at its left or right side.
    const a = this.spec.grip === 'crank' ? this.angle : which === 0 ? Math.PI / 2 : -Math.PI / 2;
    out[0] = -r * Math.sin(a);
    out[1] = r * Math.cos(a);
    out[2] = this.spec.grip === 'crank' ? this.spec.knobLength / 2 : 0;
    return out;
  }

  lock(side: HandIndex | -1, fist: Vec3, point: Vec3, axis: Vec3): void {
    const r = this.spec.radius;
    if (this.spec.grip === 'crank') {
      const kz = this.spec.knobLength;
      point[0] = -r * Math.sin(this.angle);
      point[1] = r * Math.cos(this.angle);
      point[2] = fist[2] < 0 ? 0 : fist[2] > kz ? kz : fist[2];
      axis[0] = 0;
      axis[1] = 0;
      axis[2] = 1;
      return;
    }
    // On the rim where this hand closed, turning with the wheel; the crewmate's at the nearest point.
    let a = side !== -1 && this.held[side] ? this.angle + this.spot[side] : wheelAngleOf(fist[0], fist[1]);
    if (Number.isNaN(a)) a = 0;
    point[0] = -r * Math.sin(a);
    point[1] = r * Math.cos(a);
    point[2] = 0;
    // Along the rim.
    axis[0] = -Math.cos(a);
    axis[1] = -Math.sin(a);
    axis[2] = 0;
  }
}

// ---------------------------------------------------------------- Twist grip

export interface TwistSpec {
  /** The handle runs up the Y axis from `base` to `base + length`, m. */
  base: number;
  length: number;
  /** Furthest it twists each way, radians. */
  max: number;
  /** How fast it springs back to the middle when let go, 1/s. */
  spring: number;
  /** Twists this small read as none, radians. */
  deadband: number;
}

/** The trigger reads as pulled above this, and let go again below `TRIGGER_OFF`. */
export const TRIGGER_ON = 0.6;
export const TRIGGER_OFF = 0.4;

/** A hand's roll about a twist grip's handle (+Y): the angle of `across` round it (as Three.js turns about +Y), or NaN when it lies along the handle. */
export function rollOf(across: Vec3): number {
  const x = across[0];
  const z = across[2];
  if (x * x + z * z < 0.09) {
    return Number.NaN;
  }
  return Math.atan2(-z, x);
}

/**
 * A twist grip with a trigger. Twist space: the handle stands up the Y
 * axis and twists about it; positive is anticlockwise seen from above (as
 * Three.js turns about +Y), so twisting to the right is negative. The twist
 * follows the roll of the hand round the handle, keeping the difference at
 * taking hold, up to `max` either way, and springs back to the middle when
 * let go. Pulling the holding hand's trigger reads as `firing` (Press and
 * Release events).
 */
export class TwistGrip extends Mechanism {
  /** The twist now, radians. */
  angle = 0;
  /** The holding hand's trigger is pulled. */
  firing = false;
  private holder: HandIndex | -1 = -1;
  private offset = 0;
  private readonly hand = new HandAngle();
  private readonly bump = new LimitBump();

  constructor(readonly spec: TwistSpec) {
    super();
  }

  reach(side: HandIndex, hand: HandInput): number {
    if (this.holder !== -1 && this.holder !== side) {
      return Infinity;
    }
    const { base, length } = this.spec;
    return segment(hand.fist, 0, 0, 0, 0, 1, 0, base, base + length, seg);
  }

  grab(side: HandIndex, hand: HandInput): boolean {
    if (this.holder !== -1) {
      return false;
    }
    // A hand lying along the handle can still take hold; it twists once its roll means something.
    const roll = rollOf(hand.across);
    this.offset = Number.isNaN(roll) ? Number.NaN : this.angle - this.hand.start(roll, hand.tracked);
    this.holder = side;
    this.held[side] = true;
    return true;
  }

  release(side: HandIndex): void {
    super.release(side);
    if (this.holder === side) {
      this.holder = -1;
    }
  }

  update(dt: number, hands: readonly (HandInput | null)[]): number {
    const { max } = this.spec;
    let events: number = MechEvent.None;
    let pulled = false;
    if (this.holder !== -1) {
      const hand = hands[this.holder];
      const roll = hand ? rollOf(hand.across) : Number.NaN;
      if (Number.isNaN(this.offset) && !Number.isNaN(roll)) {
        this.offset = this.angle - this.hand.start(roll, hand!.tracked);
      }
      const smooth = Number.isNaN(this.offset) ? Number.NaN : this.hand.step(roll, dt);
      let overshoot = 0;
      if (!Number.isNaN(smooth)) {
        const wanted = smooth + this.offset;
        this.angle = wanted < -max ? -max : wanted > max ? max : wanted;
        overshoot = Math.abs(wanted - this.angle);
      }
      this.strain[this.holder] = overshoot;
      const trigger = hand ? hand.trigger : 0;
      pulled = this.firing ? trigger > TRIGGER_OFF : trigger > TRIGGER_ON;
    } else {
      this.angle *= Math.exp(-this.spec.spring * dt);
    }
    if (pulled !== this.firing) {
      this.firing = pulled;
      events |= pulled ? MechEvent.Press : MechEvent.Release;
    }
    if (this.bump.step(this.angle, -max, max)) {
      events |= MechEvent.Limit;
    }
    return events;
  }

  /** The twist as a demand from −1 (fully right) to 1 (fully left), 0 within the deadband. */
  demand(): number {
    const { max, deadband } = this.spec;
    const a = Math.abs(this.angle);
    if (a <= deadband) {
      return 0;
    }
    return (Math.sign(this.angle) * (a - deadband)) / (max - deadband);
  }

  handle(_which: HandIndex, out: Vec3): Vec3 {
    out[0] = 0;
    out[1] = this.spec.base + this.spec.length / 2;
    out[2] = 0;
    return out;
  }

  lock(_side: HandIndex | -1, fist: Vec3, point: Vec3, axis: Vec3): void {
    const { base, length } = this.spec;
    point[0] = 0;
    point[1] = fist[1] < base ? base : fist[1] > base + length ? base + length : fist[1];
    point[2] = 0;
    axis[0] = 0;
    axis[1] = 1;
    axis[2] = 0;
  }
}

// ---------------------------------------------------------------- Yoke

export interface YokeSpec {
  /** Each handle runs out along ±X from `inner` to `outer` from the middle, m. */
  inner: number;
  outer: number;
  /** Limits, radians (−Infinity and Infinity: it turns all the way round). */
  min: number;
  max: number;
  /** Fastest it turns held in one hand, rad/s; in both, it keeps up with them. */
  oneHandSpeed: number;
  /** A tick in the hand every this many radians turned (0: none). */
  tickEvery: number;
}

/**
 * A two-handled yoke. Yoke space: it turns about +Y through the origin
 * (positive anticlockwise seen from above, as Three.js turns about +Y),
 * with a handle out along each side, -X the left and +X the right. Both
 * hands turn it by the mean of where each would take it, as fast as they
 * go; one hand turns it too, but no faster than `oneHandSpeed`, so the
 * hand gets ahead of it and feels the strain.
 */
export class Yoke extends Mechanism {
  /** Its turn now, radians. */
  angle = 0;
  /** Which handle each hand holds: -1 the left, 1 the right, 0 none. */
  private readonly grips: [number, number] = [0, 0];
  private readonly hands = [new HandAngle(), new HandAngle()];
  private readonly offset: [number, number] = [0, 0];
  private readonly ticker = new Ticker();
  private readonly bump = new LimitBump();

  constructor(readonly spec: YokeSpec) {
    super();
  }

  /** The angle of a point round the upright, measured from handle `dir` (-1 left, 1 right), or NaN near the upright. */
  private angleFrom(dir: number, fist: Vec3): number {
    const x = fist[0] * dir;
    const z = fist[2] * dir;
    if (x * x + z * z < MIN_HAND_RADIUS * MIN_HAND_RADIUS) {
      return Number.NaN;
    }
    return Math.atan2(-z, x);
  }

  /** Distance from `fist` to handle `dir`, at the yoke's angle now. */
  private gap(dir: number, fist: Vec3): number {
    const c = Math.cos(this.angle) * dir;
    const s = -Math.sin(this.angle) * dir;
    return segment(fist, 0, 0, 0, c, 0, s, this.spec.inner, this.spec.outer, seg);
  }

  /** The free handle nearest `fist`, and its distance, into `pick`. */
  private nearest(fist: Vec3, pick: { dir: number; d: number }): void {
    pick.dir = 0;
    pick.d = Infinity;
    for (let dir = -1; dir <= 1; dir += 2) {
      if (this.grips[0] === dir || this.grips[1] === dir) continue;
      const d = this.gap(dir, fist);
      if (d < pick.d) {
        pick.d = d;
        pick.dir = dir;
      }
    }
  }
  private readonly pick = { dir: 0, d: 0 };

  reach(side: HandIndex, hand: HandInput): number {
    if (this.held[side]) {
      return Infinity;
    }
    this.nearest(hand.fist, this.pick);
    return this.pick.d;
  }

  grab(side: HandIndex, hand: HandInput): boolean {
    if (this.held[side]) {
      return false;
    }
    this.nearest(hand.fist, this.pick);
    const dir = this.pick.dir;
    const a = dir === 0 ? Number.NaN : this.angleFrom(dir, hand.fist);
    if (Number.isNaN(a)) {
      return false;
    }
    this.offset[side] = this.angle - this.hands[side].startAround(hand.fist[0], hand.fist[1], a, hand.tracked);
    this.grips[side] = dir;
    this.held[side] = true;
    return true;
  }

  release(side: HandIndex): void {
    super.release(side);
    this.grips[side] = 0;
  }

  update(dt: number, hands: readonly (HandInput | null)[]): number {
    const { min, max } = this.spec;
    const before = this.angle;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < 2; i++) {
      if (!this.held[i]) continue;
      const hand = hands[i];
      const smooth = this.hands[i].step(hand ? this.angleFrom(this.grips[i], hand.fist) : Number.NaN, dt);
      if (!Number.isNaN(smooth)) {
        sum += smooth + this.offset[i];
        count++;
      }
    }
    let lag = 0;
    if (count > 0) {
      let wanted = sum / count;
      wanted = wanted < min ? min : wanted > max ? max : wanted;
      const holders = (this.held[0] ? 1 : 0) + (this.held[1] ? 1 : 0);
      const step = holders >= 2 ? Infinity : this.spec.oneHandSpeed * dt;
      const move = wanted - this.angle;
      this.angle += move > step ? step : move < -step ? -step : move;
      lag = Math.abs(sum / count - this.angle);
    }
    if (this.held[0]) this.strain[0] = lag;
    if (this.held[1]) this.strain[1] = lag;
    let events: number = MechEvent.None;
    if ((Number.isFinite(min) || Number.isFinite(max)) && this.bump.step(this.angle, min, max)) {
      events |= MechEvent.Limit;
    }
    if (this.anyHeld && this.ticker.step(before, this.angle, this.spec.tickEvery)) {
      events |= MechEvent.Detent;
    }
    return events;
  }

  handle(which: HandIndex, out: Vec3): Vec3 {
    const dir = which === 0 ? -1 : 1;
    const r = (this.spec.inner + this.spec.outer) / 2;
    out[0] = r * Math.cos(this.angle) * dir;
    out[1] = 0;
    out[2] = -r * Math.sin(this.angle) * dir;
    return out;
  }

  lock(side: HandIndex | -1, fist: Vec3, point: Vec3, axis: Vec3): void {
    let dir = side !== -1 ? this.grips[side] : 0;
    if (dir === 0) {
      dir = this.gap(-1, fist) < this.gap(1, fist) ? -1 : 1;
    }
    const c = Math.cos(this.angle) * dir;
    const s = -Math.sin(this.angle) * dir;
    segment(fist, 0, 0, 0, c, 0, s, this.spec.inner, this.spec.outer, seg);
    point[0] = seg.t * c;
    point[1] = 0;
    point[2] = seg.t * s;
    axis[0] = c;
    axis[1] = 0;
    axis[2] = s;
  }
}

// ---------------------------------------------------------------- Button

export interface ButtonSpec {
  /** The cap's radius, m. */
  radius: number;
  /** How far it goes in, m. */
  travel: number;
  /** A switch: each press turns it on or off. Otherwise it is on only while held in. */
  latching: boolean;
}

/** A fingertip this far outside a cap's rim (or a toggle's bat) still works it, m: a drawn finger is hard to place to the millimetre. */
export const TIP_SLACK = 0.01;

/** Whether a fingertip is over a cap's face of `radius`, from 4 cm in front of it to just behind it. */
function onFace(tip: Vec3 | null, radius: number): boolean {
  return tip !== null && tip[2] < 0.04 && tip[2] > -0.02 && Math.hypot(tip[0], tip[1]) < radius;
}

/** A button goes in (Press) at this share of its travel, and comes back out (Release) below `BUTTON_OUT`. */
export const BUTTON_IN = 0.7;
export const BUTTON_OUT = 0.3;

/**
 * A push button or a push-on, push-off switch. Button space: the cap's
 * face is at the origin facing +Z and it goes in along -Z. A fingertip
 * pushes it in as far as the tip goes past the face (within the cap's
 * radius); a squeeze of a fist at the cap holds it right in. It is held
 * like a handle only in that the squeezing hand can't take hold of
 * anything else; the hand isn't drawn on it.
 */
export class Button extends Mechanism {
  /** How far in it is now, m. */
  depth = 0;
  /** In past the press point. */
  down = false;
  /** A switch that is on, or a button held in. */
  on = false;
  /** How many times it has been pressed. */
  presses = 0;
  /** The hand that pressed it last, for the buzz (-1 before any). */
  pressedBy: HandIndex | -1 = -1;

  constructor(readonly spec: ButtonSpec) {
    super();
    this.reachRadius = 0.06;
  }

  reach(side: HandIndex, hand: HandInput): number {
    if (this.held[side]) {
      return Infinity;
    }
    // A fingertip on the cap picks it over its neighbours, so pointing at one and squeezing takes that one.
    if (onFace(hand.tip, this.spec.radius + TIP_SLACK)) return 0;
    const [x, y, z] = hand.fist;
    return Math.hypot(x, y, z);
  }

  grab(side: HandIndex, _hand: HandInput): boolean {
    this.held[side] = true;
    return true;
  }

  update(_dt: number, hands: readonly (HandInput | null)[]): number {
    const { radius, travel } = this.spec;
    let depth = 0;
    let by: HandIndex | -1 = -1;
    for (let i = 0; i < 2; i++) {
      const side = i as HandIndex;
      let d = 0;
      if (this.held[side]) {
        d = travel;
      } else {
        const tip = hands[side]?.tip;
        // A fingertip over the cap, past its face but not so far it came from behind.
        if (tip && tip[2] < 0.005 && tip[2] > -travel - 0.03 && Math.hypot(tip[0], tip[1]) < radius + TIP_SLACK) {
          d = Math.min(travel, -tip[2]);
        }
      }
      if (d > depth) {
        depth = d;
        by = side;
      }
    }
    this.depth = depth > 0 ? depth : 0;
    let events: number = MechEvent.None;
    if (!this.down && this.depth >= BUTTON_IN * travel) {
      this.down = true;
      this.presses++;
      this.pressedBy = by;
      this.on = this.spec.latching ? !this.on : true;
      events |= MechEvent.Press;
    } else if (this.down && this.depth < BUTTON_OUT * travel) {
      this.down = false;
      if (!this.spec.latching) this.on = false;
      events |= MechEvent.Release;
    }
    return events;
  }

  handle(_which: HandIndex, out: Vec3): Vec3 {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return out;
  }

  lock(_side: HandIndex | -1, _fist: Vec3, point: Vec3, axis: Vec3): void {
    point[0] = 0;
    point[1] = 0;
    point[2] = 0;
    axis[0] = 1;
    axis[1] = 0;
    axis[2] = 0;
  }
}

// ---------------------------------------------------------------- Toggle

export interface ToggleSpec {
  /** The bat's length out of the face, and its radius, m. */
  length: number;
  radius: number;
  /** How far the bat leans from straight out, up when on and down when off, radians. */
  lean: number;
}

/** A fingertip flicks a toggle once it is this far past the bat's middle, up or down, m. */
export const TOGGLE_FLICK = 0.006;
/** How far up and down the face a fingertip across a toggle's bat counts as coming at it, m. */
const TOGGLE_COLUMN = 0.08;
/** The bat swings over to its new side at this rate, 1/s. */
const TOGGLE_RATE = 40;

/**
 * A toggle switch (John's headset test, 31 October 2026: the push-on,
 * push-off switches were hard to press): a bat standing out of the face
 * that a fingertip flicks up (on) or down (off), or a fist squeezed on it
 * flips. Toggle space: the bat's pivot at the origin of a face facing +Z,
 * +Y up the face; it leans up when on. A fingertip in the box round the
 * bat that has been level with its middle or below and moves TOGGLE_FLICK
 * above turns it on, and from level or above to below turns it off; then
 * the finger leaves the bat before it works it again. A squeeze flips it once and
 * holds it; the hand isn't drawn on it.
 */
export class Toggle extends Mechanism {
  on = false;
  /** The bat's lean now, radians: + up (on). */
  angle: number;
  /** How many times it has been flipped. */
  presses = 0;
  /** The hand that flipped it last, for the buzz (-1 before any). */
  pressedBy: HandIndex | -1 = -1;
  /** Whether each fingertip on the bat has been level with its middle or below (to flick it up), or level or above (down), and whether it flipped it on this visit. */
  private wasBelow: [boolean, boolean] = [false, false];
  private wasAbove: [boolean, boolean] = [false, false];
  private spent: [boolean, boolean] = [false, false];
  private grabbed: [boolean, boolean] = [false, false];

  constructor(readonly spec: ToggleSpec) {
    super();
    this.reachRadius = 0.05;
    this.angle = -spec.lean;
  }

  reach(side: HandIndex, hand: HandInput): number {
    if (this.held[side]) return Infinity;
    if (this.onBat(hand.tip)) return 0;
    const [x, y, z] = hand.fist;
    return Math.hypot(x, y, z - this.spec.length / 2);
  }

  grab(side: HandIndex, _hand: HandInput): boolean {
    this.held[side] = true;
    this.grabbed[side] = true;
    return true;
  }

  release(side: HandIndex): void {
    super.release(side);
    this.grabbed[side] = false;
  }

  update(dt: number, hands: readonly (HandInput | null)[]): number {
    let events: number = MechEvent.None;
    for (let i = 0; i < 2; i++) {
      const side = i as HandIndex;
      if (this.grabbed[side]) {
        // A fresh squeeze flips it once.
        this.grabbed[side] = false;
        events |= this.flip(side);
        continue;
      }
      const tip = this.held[side] ? null : (hands[side]?.tip ?? null);
      if (!this.inColumn(tip)) {
        this.wasBelow[side] = false;
        this.wasAbove[side] = false;
        this.spent[side] = false;
        continue;
      }
      const y = tip![1];
      const below = this.wasBelow[side];
      const above = this.wasAbove[side];
      if (y <= 0) this.wasBelow[side] = true;
      if (y >= 0) this.wasAbove[side] = true;
      if (this.spent[side] || !this.onBat(tip)) continue;
      if ((!this.on && below && y > TOGGLE_FLICK) || (this.on && above && y < -TOGGLE_FLICK)) {
        this.spent[side] = true;
        events |= this.flip(side);
      }
    }
    const target = this.on ? this.spec.lean : -this.spec.lean;
    this.angle += (target - this.angle) * (1 - Math.exp(-TOGGLE_RATE * dt));
    return events;
  }

  private flip(side: HandIndex): number {
    this.on = !this.on;
    this.presses++;
    this.pressedBy = side;
    return MechEvent.Press;
  }

  /** Whether a fingertip is in the box round the bat: across it, out along it, and up or down its swing. */
  private onBat(tip: Vec3 | null): boolean {
    return this.inColumn(tip) && Math.abs(tip![1]) < this.spec.length + TIP_SLACK;
  }

  /**
   * Whether a fingertip is across the bat and out along it, anywhere within
   * TOGGLE_COLUMN up or down: where it is seen below (or above) before a
   * flick, so a quick flick seen only once on the bat still counts.
   */
  private inColumn(tip: Vec3 | null): boolean {
    if (tip === null) return false;
    const { length, radius } = this.spec;
    return Math.abs(tip[0]) < radius + TIP_SLACK && tip[2] > -0.002 && tip[2] < length + TIP_SLACK && Math.abs(tip[1]) < TOGGLE_COLUMN;
  }

  handle(_which: HandIndex, out: Vec3): Vec3 {
    out[0] = 0;
    out[1] = 0;
    out[2] = this.spec.length / 2;
    return out;
  }

  lock(_side: HandIndex | -1, _fist: Vec3, point: Vec3, axis: Vec3): void {
    point[0] = 0;
    point[1] = 0;
    point[2] = this.spec.length / 2;
    axis[0] = 1;
    axis[1] = 0;
    axis[2] = 0;
  }
}

// ---------------------------------------------------------------- PullKnob

export interface PullSpec {
  /** The knob's radius and thickness, m, and how far it pulls out of the face, m. */
  radius: number;
  depth: number;
  travel: number;
  /** Where it clicks on the way, as shares of its travel (a half-out notch, say). */
  detents: readonly number[];
  /**
   * A T-handle's bar, its length across (along X), m; `radius` and `depth` are then the bar's
   * radius and thickness. A T-handle is gripped to pull it and to push it: a fingertip doesn't move it.
   */
  bar?: number;
}

/**
 * A pull-out knob on a shaft, as a WWII engine's choke (John, 31 October
 * 2026: a choke is pulled out to start and eased in as the engine warms,
 * so it often sits half out). Knob space: the shaft comes out of a face at
 * the origin along +Z; `out` is how far the knob's back stands out of the
 * face, 0 (in) to `travel`, and its face is `depth` further out. A fist squeezed on the knob takes it and pulls
 * it out or pushes it in, ticking at its detents and stopping at its ends;
 * it stays where it is let go (a friction shaft). A fingertip on its face
 * pushes it in. The hand isn't drawn on it.
 */
export class PullKnob extends Mechanism {
  /** How far out it is, m. */
  out = 0;
  /** The hand holding it: where along the shaft its fist was taken, less where the knob was. */
  private offset = 0;
  private lastShare = 0;
  private atLimit = true;

  constructor(readonly spec: PullSpec) {
    super();
    this.reachRadius = 0.06;
  }

  /** How far out, as a share of its travel, 0 to 1. */
  get share(): number {
    return this.out / this.spec.travel;
  }

  set share(v: number) {
    this.out = Math.min(1, Math.max(0, v)) * this.spec.travel;
    this.lastShare = this.share;
  }

  reach(side: HandIndex, hand: HandInput): number {
    if (this.held[side] || this.held[side === 0 ? 1 : 0]) return Infinity;
    const { bar, depth, radius } = this.spec;
    const face = this.out + depth;
    if (!bar && onFace(hand.tip && [hand.tip[0], hand.tip[1], hand.tip[2] - face], radius + TIP_SLACK)) return 0;
    const [x, y, z] = hand.fist;
    // A T-handle's bar is taken anywhere along it.
    const along = bar ? Math.max(0, Math.abs(x) - bar / 2) : x;
    return Math.hypot(along, y, z - this.out - depth / 2);
  }

  grab(side: HandIndex, hand: HandInput): boolean {
    this.held[side] = true;
    this.offset = this.out - hand.fist[2];
    return true;
  }

  update(_dt: number, hands: readonly (HandInput | null)[]): number {
    const { travel, radius, depth } = this.spec;
    let events: number = MechEvent.None;
    let to = this.out;
    for (let i = 0; i < 2; i++) {
      const side = i as HandIndex;
      const hand = hands[side];
      if (this.held[side]) {
        this.strain[side] = 0;
        if (!hand) continue;
        const want = hand.fist[2] + this.offset;
        to = Math.min(travel, Math.max(0, want));
        this.strain[side] = Math.abs(want - to) > 0.01 ? Math.abs(want - to) * 10 : 0;
      } else if (!this.spec.bar) {
        // A fingertip on the knob's face pushes it in.
        const tip = hand?.tip;
        if (tip && Math.hypot(tip[0], tip[1]) < radius + TIP_SLACK && tip[2] < to + depth + 0.002 && tip[2] > to + depth - 0.03) {
          to = Math.max(0, Math.min(to, tip[2] - depth));
        }
      }
    }
    this.out = to;
    const share = this.share;
    for (const d of this.spec.detents) {
      if (this.lastShare < d !== share < d) events |= MechEvent.Detent;
    }
    const limit = share <= 0 || share >= 1;
    if (limit && !this.atLimit && share !== this.lastShare) events |= MechEvent.Limit;
    this.atLimit = limit;
    this.lastShare = share;
    return events;
  }

  handle(_which: HandIndex, out: Vec3): Vec3 {
    out[0] = 0;
    out[1] = 0;
    out[2] = this.out + this.spec.depth / 2;
    return out;
  }

  lock(_side: HandIndex | -1, _fist: Vec3, point: Vec3, axis: Vec3): void {
    point[0] = 0;
    point[1] = 0;
    point[2] = this.out + this.spec.depth / 2;
    axis[0] = 1;
    axis[1] = 0;
    axis[2] = 0;
  }
}
