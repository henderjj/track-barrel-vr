/**
 * The biathlon replay (docs/biathlon-replay.md): each page records the race
 * it shows (the tank's pose, the turret and the gun, ten times a second, and
 * the moments worth a word: a post knocked down, a miss, a thrown track),
 * then cuts it into chapters, one for each obstacle a lap drives through
 * and each halt in a firing box, so the crew can skip straight to the hill,
 * the slalom or the second box rather than watch the driving between.
 * A replay camera (chase, overhead, trackside or the crew's own eye) films
 * it on a screen in front of each player; the host keeps the playhead, so
 * both watch the same moment.
 *
 * Engine-free and deterministic: the replay system, the sample race and the
 * tests all read these. World space as src/sim/course.ts: +X east, -Z
 * north, headings 0 facing -Z and positive turning left. Records into one
 * buffer made up front; allocates nothing per frame.
 */

import { HULL, SEATS } from './cabin.js';
import { BOX_X, BRIDGE, BYPASS, COURSE, FIRING_BOX, GATES, JOIN, PENALTY, SLALOM, throughGate } from './course.js';
import { HILL, STREAM, streamBend, WOODS_LANE } from './maps/biathlon.js';
import { RACE } from './biathlon.js';

// ---------------------------------------------------------------- The tape

/** Samples a second. */
export const REPLAY_RATE = 10;
/** The longest race a tape holds, s: past it the rest isn't recorded (bronze is 20:15). */
export const REPLAY_MAX_SECONDS = 40 * 60;
/** Recording runs on this long after the finish, so the replay sees the tank stop, s. */
export const REPLAY_AFTER_FINISH = 6;

/** What one sample holds, in order. */
export const enum Field {
  T,
  X,
  Y,
  Z,
  Heading,
  Pitch,
  Roll,
  Turret,
  Elevation,
  Speed,
}
const FIELDS = 10;

/** A pose to record or play back: where the tank was, how it sat, where the gun pointed. */
export interface ReplayPose {
  x: number;
  /** The hull floor's height, m (TankDrive.y). */
  y: number;
  z: number;
  heading: number;
  pitch: number;
  roll: number;
  /** The turret's turn on the hull (positive left) and the gun's elevation, rad. */
  turret: number;
  elevation: number;
  /** Along the heading, m/s. */
  speed: number;
}

export function createReplayPose(): ReplayPose {
  return { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, turret: 0, elevation: 0, speed: 0 };
}

/** How a moment worth a word reads on the replay: news, a mistake (red), or good news. */
export type ReplayTone = 'info' | 'bad' | 'good';

/** A moment on the tape: when (s), what, and how it reads. */
export interface ReplayEvent {
  t: number;
  text: string;
  tone: ReplayTone;
}

const TWO_PI = 2 * Math.PI;

function angleDelta(a: number, b: number): number {
  let d = (b - a) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  else if (d < -Math.PI) d += TWO_PI;
  return d;
}

/**
 * One race as recorded: poses on the race's clock (s since Go; the
 * countdown's are negative) at REPLAY_RATE, and its moments. `key` names
 * the race (the run's id; -1 the sample race), so two pages can tell they
 * hold the same one.
 */
export class ReplayTape {
  readonly data = new Float32Array(REPLAY_MAX_SECONDS * REPLAY_RATE * FIELDS);
  count = 0;
  key = 0;
  readonly events: ReplayEvent[] = [];
  /** Bumped on every change, so the replay redraws only what changed. */
  v = 0;

  clear(key: number): void {
    this.count = 0;
    this.key = key;
    this.events.length = 0;
    this.v++;
  }

  get start(): number {
    return this.count > 0 ? this.data[Field.T] : 0;
  }

  get end(): number {
    return this.count > 0 ? this.data[(this.count - 1) * FIELDS + Field.T] : 0;
  }

  get full(): boolean {
    return this.count * FIELDS >= this.data.length;
  }

  /** Record the pose at race time `t` if a sample is due (one every 1/REPLAY_RATE s); true if it was. */
  record(t: number, p: Readonly<ReplayPose>): boolean {
    if (this.full) return false;
    if (this.count > 0 && t < this.end + 1 / REPLAY_RATE - 1e-4) return false;
    const o = this.count * FIELDS;
    const d = this.data;
    d[o + Field.T] = t;
    d[o + Field.X] = p.x;
    d[o + Field.Y] = p.y;
    d[o + Field.Z] = p.z;
    d[o + Field.Heading] = p.heading;
    d[o + Field.Pitch] = p.pitch;
    d[o + Field.Roll] = p.roll;
    d[o + Field.Turret] = p.turret;
    d[o + Field.Elevation] = p.elevation;
    d[o + Field.Speed] = p.speed;
    this.count++;
    this.v++;
    return true;
  }

  /** Note a moment at race time `t`. */
  note(t: number, text: string, tone: ReplayTone): void {
    if (text === '') return;
    this.events.push({ t, text, tone });
    this.v++;
  }

  /** Sample `i`'s field `f`. */
  get(i: number, f: Field): number {
    return this.data[i * FIELDS + f];
  }

  /** The last sample at or before `t` (0 before the first). */
  indexAt(t: number): number {
    let lo = 0;
    let hi = this.count - 1;
    if (hi <= 0 || t <= this.data[Field.T]) return 0;
    if (t >= this.data[hi * FIELDS + Field.T]) return hi;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.data[mid * FIELDS + Field.T] <= t) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** The pose at race time `t`, between the samples either side, into `out`. */
  poseAt(t: number, out: ReplayPose): ReplayPose {
    if (this.count === 0) return out;
    const i = this.indexAt(t);
    const j = Math.min(i + 1, this.count - 1);
    const d = this.data;
    const a = i * FIELDS;
    const b = j * FIELDS;
    const span = d[b + Field.T] - d[a + Field.T];
    const k = span > 0 ? Math.min(1, Math.max(0, (t - d[a + Field.T]) / span)) : 0;
    // A jump (back to the bridge's start after a fall) isn't drawn as a glide.
    const jumped = Math.hypot(d[b + Field.X] - d[a + Field.X], d[b + Field.Z] - d[a + Field.Z]) > JUMP_METRES;
    const w = jumped ? 0 : k;
    out.x = d[a + Field.X] + (d[b + Field.X] - d[a + Field.X]) * w;
    out.y = d[a + Field.Y] + (d[b + Field.Y] - d[a + Field.Y]) * w;
    out.z = d[a + Field.Z] + (d[b + Field.Z] - d[a + Field.Z]) * w;
    out.heading = d[a + Field.Heading] + angleDelta(d[a + Field.Heading], d[b + Field.Heading]) * w;
    out.pitch = d[a + Field.Pitch] + (d[b + Field.Pitch] - d[a + Field.Pitch]) * w;
    out.roll = d[a + Field.Roll] + (d[b + Field.Roll] - d[a + Field.Roll]) * w;
    out.turret = d[a + Field.Turret] + angleDelta(d[a + Field.Turret], d[b + Field.Turret]) * w;
    out.elevation = d[a + Field.Elevation] + (d[b + Field.Elevation] - d[a + Field.Elevation]) * w;
    out.speed = d[a + Field.Speed] + (d[b + Field.Speed] - d[a + Field.Speed]) * w;
    return out;
  }
}

/** Between two samples further apart than this the tank was put somewhere, not driven, m. */
const JUMP_METRES = 15;

// ---------------------------------------------------------------- Moments worth a word

/** What the replay watches each frame to note its moments: counts from the course, the race and the tank. */
export interface ReplayWatchInput {
  /** Laps counted (the course's), slalom faults, falls off the bridge, penalty loops driven. */
  laps: number;
  faults: number;
  falls: number;
  penalties: number;
  /** The course's last note (a fault's words), for the fault's text. */
  courseNote: string;
  /** The race's boards down and rounds that missed. */
  boardsDown: number;
  misses: number;
  /** The last shot's words (FiringSystem's line: "missed just high"), for a miss's text. */
  shotLine: string;
  /** A track thrown (0 none), the tank bogged in the mud, and its engine's stalls so far. */
  thrown: number;
  bogged: boolean;
  stalls: number;
}

export function createReplayWatchInput(): ReplayWatchInput {
  return {
    laps: 0,
    faults: 0,
    falls: 0,
    penalties: 0,
    courseNote: '',
    boardsDown: 0,
    misses: 0,
    shotLine: '',
    thrown: 0,
    bogged: false,
    stalls: 0,
  };
}

/** A miss's words from the shot's line, short: "Missed just high". */
export function missText(shotLine: string): string {
  const m = /miss(?:ed)?[^.,;]*/i.exec(shotLine);
  if (m === null) return 'Missed';
  const text = m[0].trim();
  return text[0].toUpperCase() + text.slice(1);
}

/**
 * Notes the race's moments by watching its counts go up: each new fault,
 * fall, miss, board down, penalty loop, lap, thrown track, bogging and
 * stall goes on the tape. The first look only takes the counts.
 */
export class ReplayWatch {
  private last = createReplayWatchInput();
  private seen = false;

  reset(): void {
    this.seen = false;
  }

  step(t: number, now: Readonly<ReplayWatchInput>, tape: ReplayTape): void {
    const last = this.last;
    if (this.seen) {
      if (now.faults > last.faults) tape.note(t, faultText(now.courseNote), 'bad');
      if (now.falls > last.falls) tape.note(t, 'Fell off the bridge', 'bad');
      if (now.misses > last.misses) tape.note(t, missText(now.shotLine), 'bad');
      if (now.boardsDown > last.boardsDown) tape.note(t, 'Board down', 'good');
      if (now.penalties > last.penalties) tape.note(t, `Penalty loop ${now.penalties}`, 'info');
      if (now.laps > last.laps && now.laps <= RACE.laps) tape.note(t, `Lap ${now.laps} done`, 'info');
      if (now.thrown !== 0 && last.thrown === 0) tape.note(t, 'Track thrown', 'bad');
      if (now.bogged && !last.bogged) tape.note(t, 'Bogged in the mud', 'bad');
      if (now.stalls > last.stalls) tape.note(t, 'Engine stalled', 'bad');
    }
    this.seen = true;
    Object.assign(last, now);
  }
}

/** A slalom fault's words without its time ("Slalom: post knocked down, +10 s" → "Post knocked down"). */
function faultText(note: string): string {
  const m = /^Slalom:\s*([^,]+)/.exec(note);
  if (m === null) return 'Slalom fault';
  return m[1][0].toUpperCase() + m[1].slice(1);
}

// ---------------------------------------------------------------- Chapters

/** What a chapter shows: an obstacle, a halt in a firing box, a penalty loop, or the start and the finish. */
export type ChapterKind =
  | 'start'
  | 'hill'
  | 'woods'
  | 'slalom'
  | 'ford'
  | 'bridge'
  | 'mud'
  | 'bypass'
  | 'box1'
  | 'box2'
  | 'loop'
  | 'finish';

export const CHAPTER_NAMES: Readonly<Record<ChapterKind, string>> = {
  start: 'Start',
  hill: 'Hill',
  woods: 'Woods',
  slalom: 'Slalom',
  ford: 'Ford',
  bridge: 'Bridge',
  mud: 'Mud',
  bypass: 'Bypass',
  box1: 'Box 1',
  box2: 'Box 2',
  loop: 'Loop',
  finish: 'Finish',
};

/** An area round an obstacle (x, z, a rectangle), m: the tank inside it is at that obstacle. */
interface Zone {
  kind: ChapterKind;
  west: number;
  east: number;
  north: number;
  south: number;
}

/** Margin either side of the course's middle line an obstacle's area reaches, m. */
const SIDE = COURSE.halfWidth + 10;
const fordZ = STREAM.at + streamBend(COURSE.west);
const PENALTY_NORTH = COURSE.south - 2 * PENALTY.radius - PENALTY.halfWidth - 4;

/**
 * Each obstacle's area, in a lap's order. The mud's reaches out over its
 * walled bypass, so taking the bypass is the same chapter (named Bypass).
 * A box's is the box itself and a little round it; the penalty loop's is
 * its oval north of the straight.
 */
export const ZONES: readonly Zone[] = [
  { kind: 'hill', west: COURSE.east - SIDE, east: COURSE.east + SIDE, north: HILL.crest - HILL.ahead, south: HILL.crest + HILL.behind },
  { kind: 'woods', west: WOODS_LANE.x - 75, east: WOODS_LANE.x + 75, north: COURSE.north - SIDE, south: COURSE.north + SIDE },
  {
    kind: 'slalom',
    west: SLALOM.xs[SLALOM.xs.length - 1] - 12,
    east: SLALOM.xs[0] + 12,
    north: COURSE.north - SIDE,
    south: COURSE.north + SIDE,
  },
  { kind: 'ford', west: COURSE.west - SIDE, east: COURSE.west + SIDE, north: fordZ - STREAM.half - 6, south: fordZ + STREAM.half + 6 },
  {
    kind: 'bridge',
    west: COURSE.west - SIDE,
    east: COURSE.west + SIDE,
    // Far enough short of it that a fall's restart (BRIDGE_START, 8 m short) is still at the bridge.
    north: BRIDGE.z - BRIDGE.length / 2 - 12,
    south: BRIDGE.z + BRIDGE.length / 2 + 6,
  },
  { kind: 'mud', west: BYPASS.from - 5, east: BYPASS.to + 5, north: COURSE.south - BYPASS.depth - 8, south: COURSE.south + SIDE },
  ...BOX_X.map((x, k) => ({
    kind: (k === 0 ? 'box1' : 'box2') as ChapterKind,
    west: x - FIRING_BOX.length / 2 - 2,
    east: x + FIRING_BOX.length / 2 + 2,
    north: COURSE.south - FIRING_BOX.width / 2 - 2,
    south: COURSE.south + FIRING_BOX.width / 2 + 2,
  })),
  {
    kind: 'loop',
    west: JOIN.back - 4,
    east: JOIN.leave + PENALTY.radius,
    north: PENALTY_NORTH,
    south: COURSE.south - COURSE.halfWidth - 1,
  },
];

/** The obstacle area (x, z) is in, or null between them. */
export function zoneAt(x: number, z: number): ChapterKind | null {
  for (const zone of ZONES) {
    if (x >= zone.west && x <= zone.east && z >= zone.north && z <= zone.south) return zone.kind;
  }
  return null;
}

/** A chapter: what, on which lap, from when to watch (a little before the tank gets there), when it got there and left, and its mistakes. */
export interface Chapter {
  kind: ChapterKind;
  /** The lap it was on, 1 to RACE.laps. */
  lap: number;
  /** Where the chapter starts playing, s: CHAPTER_LEAD before `enter`. */
  from: number;
  enter: number;
  leave: number;
  /** The moments noted while it was there (or just after), and how many were mistakes. */
  events: ReplayEvent[];
  mistakes: number;
}

/** A chapter starts playing this long before the tank reaches its obstacle, s. */
export const CHAPTER_LEAD = 4;
/** Out of an obstacle's area for less than this and back in is still the same chapter, s. */
const MERGE_GAP = 3;
/** A box driven through without halting isn't a chapter: the tank must stand still (under HALTED m/s) there this long, s. */
const BOX_STAY = 2;
const HALTED = 0.3;
/** Moments up to this long after leaving an obstacle count as its own (a miss lands after the round is fired), s. */
const EVENT_TAIL = 3;
/** The finish chapter starts this long before the finish line, s. */
const FINISH_LEAD = 6;

/** North of this the tank at the mud is out on its bypass (the mud chapter is then named Bypass), m. */
const BYPASS_OUT = COURSE.south - COURSE.halfWidth - 6;

/**
 * Cut a tape into chapters: the start, each obstacle on each lap (merged
 * over short gaps), each halt in a box, each penalty loop and the finish,
 * in time order, each with the moments noted while it was there.
 */
export function findChapters(tape: ReplayTape): Chapter[] {
  const chapters: Chapter[] = [];
  if (tape.count === 0) return chapters;
  chapters.push({ kind: 'start', lap: 1, from: tape.start, enter: tape.start, leave: tape.start, events: [], mistakes: 0 });
  let lap = 0;
  let current: Chapter | null = null;
  let outSince = 0;
  let bypass = false;
  let finishAt = -1;
  let still = 0;
  const close = () => {
    if (current === null) return;
    const isBox = current.kind === 'box1' || current.kind === 'box2';
    if (!isBox || still >= BOX_STAY) {
      if (current.kind === 'mud' && bypass) current.kind = 'bypass';
      chapters.push(current);
    }
    current = null;
  };
  for (let i = 0; i < tape.count; i++) {
    const t = tape.get(i, Field.T);
    const x = tape.get(i, Field.X);
    const z = tape.get(i, Field.Z);
    if (i > 0 && throughGate(GATES[0], tape.get(i - 1, Field.X), tape.get(i - 1, Field.Z), x, z) === 1) {
      lap++;
      if (lap > RACE.laps) finishAt = t;
    }
    const shownLap = Math.min(RACE.laps, Math.max(1, lap));
    const kind = finishAt >= 0 ? null : zoneAt(x, z);
    if (current !== null && kind === current.kind) {
      current.leave = t;
      outSince = t;
      if (Math.abs(tape.get(i, Field.Speed)) < HALTED) still += 1 / REPLAY_RATE;
      if (z < BYPASS_OUT && kind === 'mud') bypass = true;
      continue;
    }
    if (current !== null && t - outSince < MERGE_GAP && kind === null) continue;
    close();
    if (kind !== null) {
      bypass = kind === 'mud' && z < BYPASS_OUT;
      still = 0;
      current = { kind, lap: shownLap, from: Math.max(tape.start, t - CHAPTER_LEAD), enter: t, leave: t, events: [], mistakes: 0 };
      outSince = t;
    }
  }
  close();
  if (finishAt >= 0) {
    chapters.push({
      kind: 'finish',
      lap: RACE.laps,
      from: Math.max(tape.start, finishAt - FINISH_LEAD),
      enter: finishAt,
      leave: tape.end,
      events: [],
      mistakes: 0,
    });
  }
  for (const e of tape.events) {
    for (let k = chapters.length - 1; k >= 0; k--) {
      const c = chapters[k];
      if (c.kind === 'start' || e.t < c.enter - 1 || e.t > c.leave + EVENT_TAIL) continue;
      c.events.push(e);
      if (e.tone === 'bad') c.mistakes++;
      break;
    }
  }
  return chapters;
}

/** A chapter's button: its name, with a mark for each mistake made there. */
export function chapterLabel(c: Readonly<Chapter>): string {
  const name = CHAPTER_NAMES[c.kind];
  return c.mistakes > 0 ? `${name} !${c.mistakes > 1 ? c.mistakes : ''}` : name;
}

/** The chapter playing at `t`: the last whose start is at or before it (-1 before the first). */
export function chapterAt(chapters: readonly Chapter[], t: number): number {
  let found = -1;
  for (let k = 0; k < chapters.length; k++) {
    if (chapters[k].from <= t + 1e-3) found = k;
  }
  return found;
}

/** The next chapter after the one playing at `t`, or the next with a mistake when `mistakes` (-1: none left). */
export function nextChapter(chapters: readonly Chapter[], t: number, mistakes = false): number {
  for (let k = 0; k < chapters.length; k++) {
    if (chapters[k].from > t + 0.5 && (!mistakes || chapters[k].mistakes > 0)) return k;
  }
  return -1;
}

/** The chapter before: the one playing if more than 2 s into it, else the one before that. */
export function previousChapter(chapters: readonly Chapter[], t: number): number {
  const k = chapterAt(chapters, t);
  if (k < 0) return 0;
  if (t - chapters[k].from > 2) return k;
  return Math.max(0, k - 1);
}

/** The moment noted most recently before `t`, within `within` s, or null. */
export function eventNear(tape: ReplayTape, t: number, within: number): ReplayEvent | null {
  let found: ReplayEvent | null = null;
  for (const e of tape.events) {
    if (e.t <= t && t - e.t <= within) found = e;
  }
  return found;
}

/** A race time as m:ss (negative during the countdown). */
export function replayClock(t: number): string {
  const sign = t < 0 ? '-' : '';
  const whole = Math.floor(Math.abs(t));
  return `${sign}${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- Playing it

/** The speeds a replay plays at. */
export const REPLAY_SPEEDS: readonly number[] = [0.5, 1, 2, 4];

/**
 * Where the replay is: shown or not, the playhead `at` (race time, s) as it
 * stood at `stamp` (this page's ms), whether it plays and how fast, and
 * which race (the tape's key). The host keeps it; a guest asks for a
 * change and takes the host's word.
 */
export interface ReplayPlay {
  open: boolean;
  at: number;
  stamp: number;
  playing: boolean;
  speed: number;
  key: number;
}

export function createReplayPlay(): ReplayPlay {
  return { open: false, at: 0, stamp: 0, playing: false, speed: 1, key: 0 };
}

/** The playhead at this page's `nowMs`, between `start` and `end`. */
export function playhead(p: Readonly<ReplayPlay>, nowMs: number, start: number, end: number): number {
  const at = p.playing ? p.at + ((nowMs - p.stamp) / 1000) * p.speed : p.at;
  return Math.min(end, Math.max(start, at));
}

/** Move the playhead to `at` at `nowMs`, keeping whether it plays. */
export function seek(p: ReplayPlay, at: number, nowMs: number): void {
  p.at = at;
  p.stamp = nowMs;
}

/** The `replay` event for the playhead as it stands at `nowMs` (this page's clock). */
export function replayEvent(p: Readonly<ReplayPlay>, nowMs: number, start: number, end: number): { t: 'replay' } & Record<string, unknown> {
  return { t: 'replay', open: p.open, at: playhead(p, nowMs, start, end), playing: p.playing, speed: p.speed, key: p.key, sentAt: nowMs };
}

/**
 * Read a `replay` (or `replay-ask`) event into `out`: the playhead as it
 * stood at its sending, placed on this page's clock by `toLocal` (the
 * crewmate's ms to ours). False if it doesn't read as one.
 */
export function readReplayEvent(e: Record<string, unknown>, toLocal: (peerMs: number) => number, out: ReplayPlay): boolean {
  if (typeof e.open !== 'boolean' || typeof e.at !== 'number' || !Number.isFinite(e.at)) return false;
  if (typeof e.playing !== 'boolean' || typeof e.speed !== 'number' || typeof e.key !== 'number') return false;
  out.open = e.open;
  out.at = e.at;
  out.playing = e.playing;
  out.speed = REPLAY_SPEEDS.includes(e.speed) ? e.speed : 1;
  out.key = e.key;
  out.stamp = typeof e.sentAt === 'number' ? toLocal(e.sentAt) : 0;
  return true;
}

// ---------------------------------------------------------------- The cameras

/** The replay's camera views. */
export const REPLAY_VIEWS = ['chase', 'overhead', 'trackside', 'crew'] as const;
export type ReplayView = (typeof REPLAY_VIEWS)[number];
export const REPLAY_VIEW_NAMES: Readonly<Record<ReplayView, string>> = {
  chase: 'Chase',
  overhead: 'Overhead',
  trackside: 'Trackside',
  crew: "Crew's eye",
};

/** Where a replay camera stands, what it looks at (world space, m) and its field from top to bottom, degrees. */
export interface ReplayShot {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
}

export function createReplayShot(): ReplayShot {
  return { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: -1, fov: 50 };
}

/** The chase camera: this far behind the tank, this high over its floor, looking at a point this high over it, m. */
export const CHASE = { back: 13, up: 5.5, look: 1.6, fov: 55 } as const;
/** The overhead camera: this high over the tank, looking straight down, m; its picture is turned so the tank's way at the chapter's start runs up it. */
export const OVERHEAD = { up: 48, fov: 50 } as const;
/**
 * The trackside camera: a camera beside the track that the tank drives
 * towards and past, like a broadcast's, moved on every `every` s: it
 * stands where the tank will be `ahead` s into that stretch, `side` m to
 * its left and `up` m high, and zooms to keep the tank about `frame` m tall.
 */
export const TRACKSIDE = { every: 8, ahead: 5.5, side: 16, up: 3, frame: 9, minFov: 8, maxFov: 60 } as const;
/** The crew's eye: the driver's head out of the hatch while driving, the gunsight's view while halted in a box. */
export const CREW = { driverFov: 70, sightFov: 12.5, look: 50 } as const;
/**
 * Where the crew's eye films from, hull space (x right, y up from the hull
 * floor, -z ahead), m: the driver's head 45 cm out of their hatch, and the
 * gunsight beside the gun, a little ahead of the gunner's eyes (turned with
 * the turret).
 */
export const CREW_EYES = {
  driver: [SEATS.driver.eye[0], HULL.roof + 0.45, SEATS.driver.eye[2]],
  gunner: [SEATS.gunner.eye[0], SEATS.gunner.eye[1], SEATS.gunner.eye[2] - 0.3],
} as const;

/** A hull-space point (x right, y up from the hull floor, -z ahead) of a tank at `p`, into the shot's camera place (ignores pitch and roll). */
function placeOnTank(p: Readonly<ReplayPose>, hx: number, hy: number, hz: number, yaw: number, out: ReplayShot): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = p.x + hx * c + hz * s;
  out.y = p.y + hy;
  out.z = p.z - hx * s + hz * c;
}

/**
 * Where view `view` films the tank at `p` (race time `t`) from: the chase
 * camera's heading is eased by the caller (`chaseHeading`), the overhead's
 * picture turned to `upHeading`; the trackside camera reads the tape for
 * where the tank will be; the crew's eye is the gunsight's in a box
 * (`sighting`). `out.up*` is the picture's up for the overhead (else world up).
 */
export function replayShot(
  view: ReplayView,
  tape: ReplayTape,
  t: number,
  p: Readonly<ReplayPose>,
  chaseHeading: number,
  sighting: boolean,
  out: ReplayShot,
  scratch: ReplayPose,
): ReplayShot {
  switch (view) {
    case 'chase': {
      const fx = -Math.sin(chaseHeading);
      const fz = -Math.cos(chaseHeading);
      out.x = p.x - fx * CHASE.back;
      out.y = p.y + CHASE.up;
      out.z = p.z - fz * CHASE.back;
      out.lookX = p.x + fx * 4;
      out.lookY = p.y + CHASE.look;
      out.lookZ = p.z + fz * 4;
      out.fov = CHASE.fov;
      break;
    }
    case 'overhead': {
      out.x = p.x;
      out.y = p.y + OVERHEAD.up;
      out.z = p.z;
      out.lookX = p.x;
      out.lookY = p.y;
      out.lookZ = p.z;
      out.fov = OVERHEAD.fov;
      break;
    }
    case 'trackside': {
      const stretch = Math.floor((t - tape.start) / TRACKSIDE.every);
      const spotAt = tape.start + stretch * TRACKSIDE.every + TRACKSIDE.ahead;
      tape.poseAt(spotAt, scratch);
      // Beside the track on the tank's left there (the infield, driven anticlockwise), standing off its way.
      const lx = -Math.cos(scratch.heading);
      const lz = Math.sin(scratch.heading);
      out.x = scratch.x + lx * TRACKSIDE.side;
      out.y = scratch.y + TRACKSIDE.up;
      out.z = scratch.z + lz * TRACKSIDE.side;
      out.lookX = p.x;
      out.lookY = p.y + 1.4;
      out.lookZ = p.z;
      const distance = Math.max(1, Math.hypot(p.x - out.x, p.z - out.z));
      const fov = (2 * Math.atan(TRACKSIDE.frame / 2 / distance) * 180) / Math.PI;
      out.fov = Math.min(TRACKSIDE.maxFov, Math.max(TRACKSIDE.minFov, fov));
      break;
    }
    case 'crew': {
      const eye = sighting ? CREW_EYES.gunner : CREW_EYES.driver;
      const yaw = p.heading + (sighting ? p.turret : 0);
      placeOnTank(p, eye[0], eye[1], eye[2], yaw, out);
      const pitch = p.pitch + (sighting ? p.elevation : -0.06);
      const flat = Math.cos(pitch) * CREW.look;
      out.lookX = out.x - Math.sin(yaw) * flat;
      out.lookY = out.y + Math.sin(pitch) * CREW.look;
      out.lookZ = out.z - Math.cos(yaw) * flat;
      out.fov = sighting ? CREW.sightFov : CREW.driverFov;
      break;
    }
  }
  return out;
}

/** The overhead picture's up for a chapter: the way the tank faced as it got there (so the picture doesn't spin), rad. */
export function overheadUp(tape: ReplayTape, chapters: readonly Chapter[], t: number, scratch: ReplayPose): number {
  const k = chapterAt(chapters, t);
  const at = k >= 0 ? chapters[k].enter : t;
  return tape.poseAt(at, scratch).heading;
}

/** Whether the crew's eye shows the gunsight at `t`: in a box chapter, between getting there and leaving. */
export function sightingAt(chapters: readonly Chapter[], t: number): boolean {
  const k = chapterAt(chapters, t);
  if (k < 0) return false;
  const c = chapters[k];
  return (c.kind === 'box1' || c.kind === 'box2') && t >= c.enter && t <= c.leave;
}
