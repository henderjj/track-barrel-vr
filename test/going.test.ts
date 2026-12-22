import { describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { decodeTankState, encodeTankState, TANK_STATE_BYTES, TANK_STATE_V4_BYTES, TANK_STATE_V5_BYTES } from '../src/net/tank-codec.js';
import { penaltySeconds, raceClockLines, raceLine } from '../src/sim/biathlon.js';
import {
  BRIDGE,
  BRIDGE_FALL,
  BRIDGE_START,
  BYPASS,
  BYPASS_PATH,
  COURSE,
  COURSE_PATH,
  CourseProgress,
  deckHeight,
  FALL_SECONDS,
  FALL_TOTAL,
  fallDark,
  FAULT_SECONDS,
  GATES,
  goingAt,
  MUD,
  OBSTACLE_SPOTS,
  OBSTACLES as OBSTACLE_NAMES,
  samplePath,
  SLALOM_POSTS,
  westSideAt,
} from '../src/sim/course.js';
import {
  biting,
  DROWN_SECONDS,
  GEAR_GRADE,
  GEAR_PUSH,
  GRAVITY,
  groundPull,
  loadStrain,
  MUD_DRAG,
  mudDrag,
  PLOUGH_FREE,
  REFIT_SECONDS,
  spareShare,
  spinShare,
  stepSink,
  stepStrain,
  THROW_LIMIT,
  THROW_SECONDS,
} from '../src/sim/going.js';
import { MAX_SPEED } from '../src/sim/comfort.js';
import { type Gear, GEARS, wheelRpm } from '../src/sim/gearbox.js';
import { headingTo, steer } from '../src/sim/crew-bot.js';
import { BARRIER, BYPASS_WALLS, SOUTH_Z } from '../src/sim/mud-bypass.js';
import { type CourseFeed, formatRunTime, RangeRun, readRunEvent, runEvent, createRunSnapshot } from '../src/sim/range-run.js';
import { coolantTarget, createControls, createTankDrive, FALL_BACK, settle, stepDrive, type TankDrive } from '../src/sim/tank-drive.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';
import { BIATHLON, courseRelief, HILL, LONG_HILL_GRADES, STREAM } from '../src/sim/maps/biathlon.js';
import { fastestLine } from './support/fastest-line.js';

// The course is the biathlon ground's (F5.13).
useMap(BIATHLON);

/**
 * The biathlon's driving challenge (F5.3d, docs/biathlon-driving.md): the
 * going's rules, the course's obstacles driven through by the drive model,
 * the course and race counting slalom faults and bridge falls, and the
 * going's state in the tank's packet.
 */

const DT = 1 / 45;

/** A tank parked at Practice → Obstacles' spot for `name`, and its controls (the automatic box unless `stick`). */
function parked(name: keyof typeof OBSTACLE_SPOTS, stick = false) {
  const p = OBSTACLE_SPOTS[name];
  const t = createTankDrive(p.x, p.z, p.heading);
  const c = createControls();
  if (stick) c.mode = 'stick';
  return { t, c };
}

/** Drive for up to `seconds`, stopping early once `until` holds. */
function drive(
  t: TankDrive,
  c: ReturnType<typeof createControls>,
  seconds: number,
  until: (t: TankDrive) => boolean = () => false,
  each?: (t: TankDrive) => void,
): number {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    stepDrive(t, c, DT, OBSTACLES);
    each?.(t);
    if (until(t)) return (i + 1) * DT;
  }
  return seconds;
}

describe('the going (src/sim/going.ts)', () => {
  it('lets each lower gear climb a steeper slope: 3rd holds its speed up the hill but for the brow, which 2nd climbs', () => {
    for (let g = 1; g < 5; g++) expect(GEAR_GRADE[g]).toBeGreaterThan(GEAR_GRADE[g + 1]);
    // The hill's slopes up its south slope, the way a lap climbs it (north up the course's east side, F5.18), along the middle line, cell to cell as the ground joins its corners.
    const slopes: number[] = [];
    for (let z = HILL.crest; z < HILL.crest + HILL.behind; z += 16) {
      slopes.push(Math.atan(Math.abs(groundHeight(COURSE.east, z + 16) - groundHeight(COURSE.east, z)) / 16));
    }
    slopes.forEach((a, i) => expect(a * (180 / Math.PI)).toBeCloseTo(LONG_HILL_GRADES[i], 6));
    // Only the brow, one cell just below the crest, is too steep for 3rd; 2nd climbs it.
    expect(slopes.filter((a) => a > GEAR_GRADE[3]).length).toBe(1);
    expect(slopes[1]).toBeGreaterThan(GEAR_GRADE[3]);
    expect(Math.max(...slopes)).toBeLessThan(GEAR_GRADE[2]);
    // The cells below it slow 4th.
    expect(slopes[2]).toBeGreaterThan(GEAR_GRADE[4]);
    expect(courseRelief(COURSE.east, HILL.crest)).toBeCloseTo(HILL.height, 5);
  });

  it("answers the ground's pull with the engine and brakes, and passes on what they can't", () => {
    // Flat and firm: nothing.
    expect(groundPull({ gravity: 0, drag: 0, speed: 3, drive: 1, push: 2, driving: true, hold: 0 })).toBeCloseTo(0, 9);
    // Climbing within the gear's push: answered; beyond it, the rest slows the tank.
    expect(groundPull({ gravity: -1, drag: 0, speed: 3, drive: 1, push: 2, driving: true, hold: 0 })).toBeCloseTo(0, 9);
    expect(groundPull({ gravity: -3, drag: 0, speed: 3, drive: 1, push: 2, driving: true, hold: 0 })).toBeCloseTo(-1, 6);
    // Running on downhill: the hold takes some, the rest speeds it up.
    expect(groundPull({ gravity: 2, drag: 0, speed: 3, drive: 1, push: 2, driving: true, hold: 0.5 })).toBeCloseTo(1.5, 6);
    // Standing in mud: the drag only resists starting off.
    expect(groundPull({ gravity: 0, drag: 1.6, speed: 0, drive: 1, push: 2, driving: true, hold: 0 })).toBeCloseTo(0, 9);
    // Driving through it: the drag is against the motion.
    expect(groundPull({ gravity: 0, drag: 1.6, speed: 2, drive: 1, push: 1, driving: false, hold: 0 })).toBeCloseTo(-1.6, 6);
    expect(spareShare(0, 2)).toBe(1);
    expect(spareShare(1, 2)).toBe(0.5);
    expect(spareShare(3, 2)).toBe(0);
    expect(loadStrain(0.3 * GEAR_PUSH[2], 2)).toBe(0);
    expect(loadStrain(GEAR_PUSH[2], 2)).toBe(1);
  });

  it('sinks a tank spun hard and slow in mud, frees it backing out, and lets it go out of the mud', () => {
    let sink = 0;
    for (let i = 0; i < 45 * 6; i++) sink = stepSink(sink, 1, 1, 0.5, true, DT);
    expect(sink).toBe(1);
    // Gentle on the throttle it doesn't dig in.
    expect(stepSink(0.5, 1, 0.4, 0.5, true, 1)).toBe(0.5);
    for (let i = 0; i < 45; i++) sink = stepSink(sink, 1, 0.5, -1, false, DT);
    expect(sink).toBeLessThan(1);
    expect(stepSink(0.8, 0, 1, 0.5, true, DT)).toBe(0);
    // Backing floored digs in too; gently in a low gear the tracks bite and it works free, standing still.
    expect(stepSink(0.5, 1, 1, -0.1, true, 1)).toBeGreaterThan(0.5);
    expect(stepSink(1, 1, 0.5, 0, true, 1, true)).toBeLessThan(1);
    expect(stepSink(1, 1, 0.5, 0, true, 1, false)).toBe(1);
    expect(biting(1, 0.5)).toBe(true);
    expect(biting(2, 0.3)).toBe(true);
    expect(biting(6, 0.6)).toBe(true);
    expect(biting(3, 0.5)).toBe(false);
    expect(biting(1, 0.8)).toBe(false);
    expect(biting(1, 0)).toBe(false);
  });

  it("ploughs a bow of mud that pushes back harder the faster the tank goes, hardly at all at 3rd gear's speed", () => {
    expect(mudDrag(1, 0)).toBe(MUD_DRAG);
    expect(mudDrag(1, 14 / 3.6)).toBe(MUD_DRAG);
    expect(mudDrag(1, -PLOUGH_FREE - 1)).toBeCloseTo(mudDrag(1, PLOUGH_FREE + 1), 9);
    expect(mudDrag(1, 35 / 3.6)).toBeGreaterThan(3 * MUD_DRAG);
    expect(mudDrag(0.5, 35 / 3.6)).toBeCloseTo(mudDrag(1, 35 / 3.6) / 2, 9);
    expect(mudDrag(0, 35 / 3.6)).toBe(0);
    // The tracks spin past 60% throttle, all the way at full; only on mud.
    expect(spinShare(1, 0.6)).toBe(0);
    expect(spinShare(1, 0.8)).toBeCloseTo(0.5, 9);
    expect(spinShare(1, 1)).toBe(1);
    expect(spinShare(0.2, 1)).toBe(0);
  });

  it('throws a track only past the limit for a while, and eases off below it', () => {
    expect(stepStrain(0, THROW_LIMIT - 0.01, 1)).toBe(0);
    let strain = 0;
    let t = 0;
    while (strain < 1 && t < 10) {
      strain = stepStrain(strain, THROW_LIMIT + 0.4, DT);
      t += DT;
    }
    expect(t).toBeLessThan(THROW_SECONDS);
    expect(stepStrain(0.5, 0, 1)).toBeLessThan(0.5);
  });

  it('heats the engine more labouring against the ground (option 4)', () => {
    expect(coolantTarget(2000, 2, 1)).toBeGreaterThan(coolantTarget(2000, 2, 0));
    expect(coolantTarget(2000, 2, 0)).toBe(coolantTarget(2000, 2));
    expect(coolantTarget(2000, 2, 1)).toBeGreaterThan(coolantTarget(2000, 2, 0.5));
  });
});

describe("the course's obstacles, driven (F5.3d)", () => {
  it('has a Practice spot for each obstacle, on the course and firm', () => {
    expect(Object.keys(OBSTACLE_SPOTS).sort()).toEqual([...OBSTACLE_NAMES].sort());
    for (const p of Object.values(OBSTACLE_SPOTS)) expect(goingAt(p.x, p.z)).toBe(0);
  });

  it('climbs the hill with the automatic box changing down, and runs on down the far side', () => {
    const { t, c } = parked('hill');
    c.left = c.right = 1;
    let lowest = 5;
    let fastest = 0;
    let crested = false;
    const took = drive(
      t,
      c,
      90,
      (s) => s.z < HILL.crest - HILL.ahead,
      (s) => {
        if (s.z > HILL.crest) lowest = Math.min(lowest, s.gear);
        if (s.z < HILL.crest) crested = true;
        if (crested) fastest = Math.max(fastest, s.speed);
      },
    );
    expect(took).toBeLessThan(90);
    expect(lowest).toBeLessThanOrEqual(2);
    expect(t.running).toBe(true);
    // Down the far side it runs on past the flat's 3rd-gear speed.
    expect(fastest).toBeGreaterThan(3.99);
  });

  it('stalls or stops in 5th on the hill: the driver must change down', () => {
    const { t, c } = parked('hill', true);
    c.gear = 5;
    t.gear = 5;
    t.speed = 9;
    c.accel = 1;
    let slowest = Infinity;
    drive(t, c, 25, undefined, (s) => {
      if (s.z < HILL.crest + HILL.behind - 10) slowest = Math.min(slowest, Math.abs(s.speed));
    });
    expect(t.z).toBeGreaterThan(HILL.crest);
    expect(slowest < 1 || !t.running).toBe(true);
  });

  describe('up Long Hill with the stick (John, 22 December 2026: 3rd with momentum, or 3rd and change down near the top)', () => {
    /** A tank coming out of the south-east corner at `gear`'s top speed with the accelerator at `accel`; it changes down to `down` once its speed is under `down`'s top (if given). */
    const climb = (gear: Gear, accel: number, down?: Gear) => {
      const t = createTankDrive(COURSE.east, -20, 0);
      const c = createControls();
      c.mode = 'stick';
      c.gear = t.gear = gear;
      c.accel = accel;
      t.speed = GEARS[gear].top;
      let slowest = Infinity;
      const took = drive(
        t,
        c,
        90,
        (s) => s.z < HILL.crest - 10 || s.speed < -0.5,
        (s) => {
          if (s.z < HILL.crest + HILL.behind && s.z > HILL.crest) slowest = Math.min(slowest, s.speed);
          if (down !== undefined && c.gear === gear && s.z < HILL.crest + HILL.behind && s.speed < GEARS[down].top) c.gear = down;
        },
      );
      return { t, took, slowest, over: t.z < HILL.crest - 10 };
    };

    it('carries over the brow in 3rd flat out on its momentum, slowing but not stopping', () => {
      const r = climb(3, 1);
      expect(r.over).toBe(true);
      expect(r.t.gear).toBe(3);
      expect(r.slowest * 3.6).toBeGreaterThan(3);
      expect(r.slowest).toBeLessThan(GEARS[3].top * 0.75);
      expect(r.t.running).toBe(true);
    });

    it('stops on the brow in 3rd short of full throttle, unless the driver changes down to 2nd near the top', () => {
      expect(climb(3, 0.8).over).toBe(false);
      const changed = climb(3, 0.8, 2);
      expect(changed.over).toBe(true);
      expect(changed.t.gear).toBe(2);
    });

    it('is quickest up in 3rd, then 3rd and a change down, then 2nd all the way', () => {
      const third = climb(3, 1).took;
      const changed = climb(3, 0.8, 2).took;
      const second = climb(2, 1).took;
      expect(third).toBeLessThan(changed);
      expect(changed).toBeLessThan(second);
      // 2nd all the way gives away a good ten seconds.
      expect(second - third).toBeGreaterThan(10);
    });

    it('takes a 4th-gear run at it partway up, changing down to 3rd', () => {
      expect(climb(4, 1).over).toBe(false);
      expect(climb(4, 1, 3).over).toBe(true);
    });
  });

  it('slows a gear flat out up a slope too steep for it only by what the slope pulls beyond its push', () => {
    // On the brow in 3rd at its top speed, flat out: the slowing is gravity's pull past 3rd's push, not more.
    const t = createTankDrive(COURSE.east, HILL.crest + 24, 0);
    settle(t);
    const c = createControls();
    c.mode = 'stick';
    c.gear = t.gear = 3;
    c.accel = 1;
    t.speed = GEARS[3].top * 0.9;
    const before = t.speed;
    for (let i = 0; i < 9; i++) stepDrive(t, c, DT, OBSTACLES);
    const slowing = (before - t.speed) / (9 * DT);
    const beyond = GRAVITY * Math.sin(Math.abs(t.pitch)) - GEAR_PUSH[3];
    expect(slowing).toBeGreaterThan(0);
    expect(slowing).toBeLessThan(beyond + 0.1);
  });

  it('bogs in the mud at full throttle, but crosses gently', () => {
    const full = parked('mud');
    full.c.left = full.c.right = 1;
    drive(full.t, full.c, 40, (s) => s.sink >= 1);
    expect(full.t.sink).toBe(1);
    expect(full.t.x).toBeGreaterThan(MUD.from);
    expect(full.t.x).toBeLessThan(MUD.to);
    // Bogged, it can't drive on.
    const at = full.t.x;
    drive(full.t, full.c, 5);
    expect(full.t.x - at).toBeLessThan(0.5);

    const gentle = parked('mud');
    gentle.c.left = gentle.c.right = 0.55;
    const took = drive(gentle.t, gentle.c, 60, (s) => s.x > MUD.to + 5);
    expect(took).toBeLessThan(60);
    expect(gentle.t.sink).toBeLessThan(1);
  });

  describe("floored into the mud from full speed (John's play test of 2026-11-28: it slid right across)", () => {
    /** A tank 150 m short of the mud, flat out with the automatic box, switched to `mode` 30 m short (Stick shift keeps its gear), floored until it stops bogged. */
    const floored = (mode: 'auto' | 'stick') => {
      const t = createTankDrive(MUD.from - 150, COURSE.south, OBSTACLE_SPOTS.mud.heading);
      const c = createControls();
      c.left = c.right = 1;
      let entry = 0;
      let at15 = Infinity;
      let spun = 0;
      let revs = 0;
      for (let n = 0; n < 40 * 45 && !(t.sink >= 1 && Math.abs(t.speed) < 0.05); n++) {
        if (mode === 'stick' && c.mode === 'auto' && t.x > MUD.from - 30 && t.toGear === 0 && t.gear !== 0) {
          c.mode = 'stick';
          c.gear = t.gear;
          c.accel = 1;
          c.left = c.right = 0;
        }
        const before = t.x;
        stepDrive(t, c, DT, OBSTACLES);
        if (before <= MUD.from && t.x > MUD.from) entry = t.speed;
        if (before <= MUD.from + 15 && t.x > MUD.from + 15) at15 = t.speed;
        if (t.x > MUD.from) {
          spun = Math.max(spun, Math.min(t.leftTrack, t.rightTrack) - t.speed);
          if (t.gear !== 0 && t.toGear === 0) revs = Math.max(revs, t.rpm - wheelRpm(t.speed, t.gear));
        }
      }
      return { t, c, entry, at15, spun, revs };
    };

    for (const mode of ['auto', 'stick'] as const) {
      it(`slows it hard within 15 m and bogs it short of the far side, the tracks spinning and the engine revving (${mode})`, () => {
        const run = floored(mode);
        expect(run.entry * 3.6).toBeGreaterThan(30);
        expect(run.at15 * 3.6).toBeLessThan(12);
        expect(run.t.sink).toBe(1);
        expect(Math.abs(run.t.speed)).toBeLessThan(0.05);
        expect(run.t.x).toBeLessThan(MUD.to - 4);
        // The tracks ran on ahead of the hull, and the engine revved with them.
        expect(run.spun).toBeGreaterThan(1.5);
        expect(run.revs).toBeGreaterThan(300);
      });
    }

    it('bogged, more throttle only spins the tracks, forwards or back', () => {
      const { t, c } = floored('auto');
      const at = t.x;
      drive(t, c, 5);
      expect(Math.abs(t.x - at)).toBeLessThan(0.1);
      c.left = c.right = -1;
      drive(t, c, 5);
      expect(Math.abs(t.x - at)).toBeLessThan(0.3);
      expect(t.sink).toBe(1);
      // Its tracks still turn (and are heard).
      expect(Math.abs(t.leftTrack)).toBeGreaterThan(1);
    });

    it('bogged, backs out gently in reverse with either box', () => {
      const auto = floored('auto');
      auto.c.left = auto.c.right = -0.5;
      expect(drive(auto.t, auto.c, 30, (s) => s.x < MUD.from - 3)).toBeLessThan(30);
      const stick = floored('stick');
      stick.c.accel = 0.5;
      expect(
        drive(
          stick.t,
          stick.c,
          30,
          (s) => s.x < MUD.from - 3,
          (s) => {
            if (Math.abs(s.speed) < 0.15) stick.c.gear = 6;
          },
        ),
      ).toBeLessThan(30);
    });

    it('bogged, works free gently in 1st and drives on, but not in 3rd', () => {
      const third = floored('stick');
      third.c.gear = 3;
      third.c.accel = 0.5;
      const at = third.t.x;
      drive(third.t, third.c, 6);
      expect(third.t.sink).toBe(1);
      expect(Math.abs(third.t.x - at)).toBeLessThan(0.1);
      third.c.gear = 1;
      expect(drive(third.t, third.c, 30, (s) => s.x > MUD.to + 3)).toBeLessThan(30);
    });

    it('bogged, rocks free sooner than easing on gently alone', () => {
      const free = (rock: boolean) => {
        const { t, c } = floored('auto');
        let time = 0;
        return drive(
          t,
          c,
          20,
          (s) => s.sink === 0,
          () => {
            time += DT;
            c.left = c.right = rock && Math.floor(time / 1.2) % 2 === 1 ? -0.5 : 0.5;
          },
        );
      };
      const easing = free(false);
      const rocking = free(true);
      expect(easing).toBeLessThan(6);
      expect(rocking).toBeLessThan(easing - 0.5);
    });
  });

  describe('the mud against the walled bypass (John: the mud quicker if done well, the bypass not cut)', () => {
    const end = BYPASS.to + 10;
    const from = BYPASS.from - 10;
    /** The hull's middle keeps this far off a wall, m: half the hull's width and a little. */
    const HULL_CLEAR = 1.5;
    /** Parked 50 m short of the bypass (more run-up than Practice's spot), so each route is timed from full speed. */
    const runUp = () => {
      const t = createTankDrive(BYPASS.from - 50, COURSE.south, OBSTACLE_SPOTS.mud.heading);
      return { t, c: createControls() };
    };
    /** Seconds from `from` to `end` along the course's south side, flat out on the gravel and `inMud` of the tillers in the mud. */
    const throughMud = (inMud: number): number => {
      const { t, c } = runUp();
      let start = -1;
      for (let n = 0; n < 120 * 45; n++) {
        c.left = c.right = t.x > MUD.from - 3 && t.x < MUD.to ? inMud : 1;
        stepDrive(t, c, DT, OBSTACLES);
        if (start < 0 && t.x > from) start = n;
        if (t.x > end) return (n - start) * DT;
      }
      return Infinity;
    };
    const mud = throughMud(0.6);

    it("stands the bypass's walls clear of its gravel, the course and the mud", () => {
      expect(SOUTH_Z).toBe(COURSE.south);
      const normal: [number, number] = [0, 0];
      const nearest = (x: number, z: number) => Math.min(...BYPASS_WALLS.map((w) => obstacleDistance(w, x, z, normal)));
      for (const p of samplePath(BYPASS_PATH, 0, BYPASS_PATH.length, 1)) expect(nearest(p.x, p.z)).toBeGreaterThan(BYPASS.halfWidth + 0.4);
      for (const p of samplePath(COURSE_PATH, 0, COURSE_PATH.length, 1)) expect(nearest(p.x, p.z)).toBeGreaterThan(COURSE.halfWidth + 0.4);
      for (const w of BYPASS_WALLS) {
        expect(OBSTACLES).toContain(w);
        for (const [dx, dz] of [
          [-w.hx, -w.hz],
          [w.hx, -w.hz],
          [w.hx, w.hz],
          [-w.hx, w.hz],
          [0, 0],
        ]) {
          const x = w.x + dx * Math.cos(w.yaw) + dz * Math.sin(w.yaw);
          const z = w.z - dx * Math.sin(w.yaw) + dz * Math.cos(w.yaw);
          expect(goingAt(x, z)).toBe(0);
        }
      }
    });

    it('drives round the bypass at a careful speed without touching a wall or throwing a track', () => {
      const { t, c } = runUp();
      const aims = [...samplePath(BYPASS_PATH, 0, BYPASS_PATH.length, 1), { x: end + 20, z: COURSE.south }];
      const tillers = { left: 0, right: 0 };
      const normal: [number, number] = [0, 0];
      let k = 0;
      let closest = Infinity;
      let took = Infinity;
      for (let n = 0; n < 150 * 45; n++) {
        while (k < aims.length - 1 && Math.hypot(aims[k].x - t.x, aims[k].z - t.z) < 5) k++;
        const error = headingTo(aims[k].x - t.x, aims[k].z - t.z) - t.heading;
        steer(t.x < BYPASS.from - 40 || t.x > BYPASS.to ? 1 : 0.33, Math.atan2(Math.sin(error), Math.cos(error)), 8, tillers);
        c.left = tillers.left;
        c.right = tillers.right;
        stepDrive(t, c, DT, OBSTACLES);
        expect(t.thrown).toBe(0);
        for (const w of BYPASS_WALLS) closest = Math.min(closest, obstacleDistance(w, t.x, t.z, normal));
        if (t.x > end) {
          took = n * DT;
          break;
        }
      }
      expect(took).toBeLessThan(150);
      expect(closest).toBeGreaterThan(HULL_CLEAR);
    });

    it("gives no line round the bypass, even a perfect driver's, as quick as the mud eased through; floored, the mud bogs", () => {
      // Start on the bypass's middle line with the course either side, and let the line find its quickest way between the walls.
      const start = [
        ...Array.from({ length: 16 }, (_, i) => ({ x: BYPASS.from - 60 + i * 4, z: COURSE.south })),
        ...samplePath(BYPASS_PATH, 0, BYPASS_PATH.length, 2),
        ...Array.from({ length: 16 }, (_, i) => ({ x: BYPASS.to + 2 + i * 4, z: COURSE.south })),
      ];
      const inMud = (x: number, z: number) =>
        x > MUD.from - HULL_CLEAR && x < MUD.to + HULL_CLEAR && Math.abs(z - COURSE.south) < MUD.half + HULL_CLEAR;
      const best = fastestLine(start, from, end, { walls: BYPASS_WALLS, clear: HULL_CLEAR, banned: inMud, tries: 60000 });
      const deepest = Math.min(...best.zs);
      console.info(
        `[going] mud eased through: ${mud.toFixed(1)} s; the bypass's quickest line: ${best.time.toFixed(1)} s, out to z ${deepest.toFixed(0)}`,
      );
      // The quickest line still goes all the way round the walled lane: no corner cut through.
      expect(deepest).toBeLessThan(COURSE.south - BYPASS.depth + BYPASS.halfWidth);
      expect(mud).toBeLessThan(best.time - 3);
      // Floored, the tank bogs: far slower than either.
      expect(throughMud(1)).toBeGreaterThan(best.time + 30);
    }, 30000);

    it('leaves going round the walls across the field far slower than the mud', () => {
      // From gate 8 (the last before the mud, at the south-west corner) to gate 9 (just after it), in straight lines at full speed: quicker than any real way round.
      const g5 = GATES[8];
      const g6 = GATES[9];
      const direct = Math.hypot(g6.x - g5.x, g6.z - g5.z) / MAX_SPEED;
      const c = HULL_CLEAR;
      const south =
        (Math.hypot(BARRIER.fromX - c - g5.x, BARRIER.south + c - g5.z) +
          (BARRIER.toX - BARRIER.fromX + 2 * c) +
          Math.hypot(g6.x - BARRIER.toX - c, g6.z - BARRIER.south - c)) /
        MAX_SPEED;
      const north =
        (Math.hypot(BARRIER.x - g5.x, BARRIER.north - c - g5.z) + Math.hypot(g6.x - BARRIER.x, g6.z - BARRIER.north + c)) / MAX_SPEED;
      // The mud costs the eased-through driver its time less the same stretch flat out.
      const mudCost = mud - (end - from) / MAX_SPEED;
      expect(g5.x).toBeLessThan(BARRIER.fromX);
      expect(g6.x).toBeLessThan(BARRIER.toX);
      expect(south - direct).toBeGreaterThan(mudCost + 5);
      expect(north - direct).toBeGreaterThan(mudCost + 5);
    });
  });

  it('lays the bypass on firm ground all the way round the mud', () => {
    for (const p of samplePath(BYPASS_PATH, 0, BYPASS_PATH.length, 1)) expect(goingAt(p.x, p.z)).toBe(0);
  });

  it('drowns the engine taken through the ford too fast, and not at a crawl', () => {
    const fast = parked('ford');
    fast.c.left = fast.c.right = 1;
    drive(fast.t, fast.c, 30, (s) => !s.running);
    expect(fast.t.running).toBe(false);
    expect(fast.t.stallCause).toBe('water');
    expect(fast.t.starterRest).toBeGreaterThan(DROWN_SECONDS - 1);
    // In the stream, driven south down the course's west side (F5.18).
    expect(Math.abs(fast.t.z - STREAM.at)).toBeLessThan(STREAM.half);

    const slow = parked('ford', true);
    slow.c.gear = 1;
    slow.c.accel = 1;
    const took = drive(slow.t, slow.c, 90, (s) => s.z > STREAM.at + STREAM.half);
    expect(took).toBeLessThan(90);
    expect(slow.t.running).toBe(true);
  });

  it('throws a track turning hard at speed in a corner, and holds the tank for the refit', () => {
    const t = createTankDrive(COURSE.east, -260, 0);
    const c = createControls();
    t.speed = 9.5;
    t.gear = 5;
    // Near top speed, the turn rate held to 15°/s: past THROW_LIMIT (it was 0.4, a turn that slowed to 24 km/h, before
    // the limits were raised on 2026-11-14).
    c.left = 0.9;
    c.right = 1;
    const took = drive(t, c, 6, (s) => s.thrown !== 0);
    expect(took).toBeLessThan(6);
    // Turning left, the right track comes off.
    expect(t.thrown).toBe(2);
    expect(t.refit).toBeCloseTo(REFIT_SECONDS, 0);
    // It rolls to a stop at the comfort limit's braking, and stays.
    drive(t, c, 10);
    expect(Math.abs(t.speed)).toBeLessThan(0.3);
    const at = [t.x, t.z];
    drive(t, c, REFIT_SECONDS - 14);
    expect(Math.hypot(t.x - at[0], t.z - at[1])).toBeLessThan(0.5);
    drive(t, c, 5);
    expect(t.thrown).toBe(0);
  });

  it('carries a tank lined up across the bridge, and drops one off line back to its start', () => {
    const { t, c } = parked('bridge');
    c.left = c.right = 0.3;
    let lowest = Infinity;
    const took = drive(
      t,
      c,
      60,
      (s) => s.z > BRIDGE.z + BRIDGE.length / 2 + 4,
      (s) => {
        if (Math.abs(s.z - BRIDGE.z) < 10) lowest = Math.min(lowest, s.y);
      },
    );
    expect(took).toBeLessThan(60);
    expect(t.falls).toBe(0);
    // Over the ditch the tank rides on the deck, not down in it.
    expect(lowest).toBeGreaterThan(groundHeight(BRIDGE.x, BRIDGE.z) + 1);
    expect(deckHeight(BRIDGE.x + BRIDGE.gauge, BRIDGE.z)).toBeCloseTo(BRIDGE.height, 6);

    const off = parked('bridge');
    off.t.x += 0.8;
    settle(off.t);
    off.c.left = off.c.right = 0.3;
    drive(off.t, off.c, 40, (s) => s.falls > 0);
    expect(off.t.falls).toBe(1);
    expect(off.t.x).toBeCloseTo(BRIDGE_START.x, 3);
    expect(off.t.z).toBeCloseTo(BRIDGE_START.z, 3);
    expect(off.t.speed).toBe(0);
  });

  it('fades a fall out, puts the tank back at the start in the dark, fades it in, and leaves the engine off to restart', () => {
    const { t, c } = parked('bridge');
    t.x += 0.8;
    settle(t);
    c.left = c.right = 0.3;
    // Engine start: Running, which starts the engine as it is chosen but doesn't restart one after a stall.
    c.start = 'running';
    drive(t, c, 40, (s) => s.fall > 0);
    expect(t.fall).toBeGreaterThan(0);
    expect(t.falls).toBe(0);
    // Over the edge: the engine dies (said why), the view starts to darken, the tank is still where it went over.
    expect(t.running).toBe(false);
    expect(t.stallCause).toBe('fall');
    expect(fallDark(t.fall)).toBeLessThan(0.1);
    const edge = { x: t.x, z: t.z };
    // Fading out: held, going nowhere much, never yet back at the start; the dark only deepens.
    let dark = 0;
    let moved = 0;
    drive(
      t,
      c,
      BRIDGE_FALL.out - 2 * DT,
      () => false,
      (s) => {
        expect(fallDark(s.fall)).toBeGreaterThanOrEqual(dark);
        dark = fallDark(s.fall);
        moved = Math.hypot(s.x - edge.x, s.z - edge.z);
      },
    );
    expect(t.falls).toBe(0);
    expect(moved).toBeLessThan(2);
    // Black, and still not moved back until a frame has been black (the fade drawn lags a frame).
    c.starter = true;
    drive(t, c, 4 * DT);
    expect(fallDark(t.fall)).toBe(1);
    expect(t.falls).toBe(0);
    // Halfway through the black it goes back to the start, at rest; the starter does nothing while the view is dark.
    drive(t, c, t.fall - FALL_BACK + DT / 2);
    expect(t.falls).toBe(1);
    expect(fallDark(t.fall)).toBe(1);
    expect(Math.hypot(t.x - BRIDGE_START.x, t.z - BRIDGE_START.z)).toBeLessThan(0.01);
    expect(t.heading).toBe(BRIDGE_START.heading);
    expect(t.speed).toBe(0);
    // Fading in: the tracks held, the tillers pushed or not, until the fall is over.
    drive(t, c, t.fall - 2 * DT);
    expect(t.fall).toBeGreaterThan(0);
    expect(t.running).toBe(false);
    expect(Math.hypot(t.x - BRIDGE_START.x, t.z - BRIDGE_START.z)).toBeLessThan(0.01);
    drive(t, c, 4 * DT);
    expect(t.fall).toBe(0);
    expect(fallDark(t.fall)).toBe(0);
    // The view back: the engine must be started again.
    c.starter = false;
    drive(t, c, 2);
    expect(t.running).toBe(false);
    c.starter = true;
    drive(t, c, 3, (s) => s.running);
    expect(t.running).toBe(true);
    expect(t.falls).toBe(1);
  });

  it('fades the view out, holds it black, then fades it in over a fall', () => {
    expect(fallDark(0)).toBe(0);
    expect(fallDark(FALL_TOTAL)).toBe(0);
    expect(fallDark(FALL_TOTAL - BRIDGE_FALL.out / 2)).toBeCloseTo(0.5, 6);
    expect(fallDark(FALL_TOTAL - BRIDGE_FALL.out)).toBe(1);
    expect(fallDark(BRIDGE_FALL.in)).toBe(1);
    expect(fallDark(BRIDGE_FALL.in / 2)).toBeCloseTo(0.5, 6);
    // Gentle both ways: no faster than black in half a second.
    expect(BRIDGE_FALL.out).toBeGreaterThanOrEqual(0.5);
    expect(BRIDGE_FALL.in).toBeGreaterThanOrEqual(0.5);
  });
});

describe('slalom faults and bridge falls on the course and in the race (F5.3d)', () => {
  /** Drive the course's progress straight along the north side's middle line, west, from x0 to x1. */
  function straightThrough(p: CourseProgress, x0: number, x1: number, z: number): void {
    for (let x = x0; x >= x1; x -= 0.25) p.step(DT, x, z, 5, Math.PI / 2, 0);
  }

  it("counts a knocked post and a gate passed outside as faults, and the course's events carry them", () => {
    const p = new CourseProgress();
    // Down the middle line the tank clips a post of each gate set towards it (driven west along the north side, F5.18).
    const east = SLALOM_POSTS[0][0] + 50;
    const west = SLALOM_POSTS[SLALOM_POSTS.length - 1][0] - 50;
    straightThrough(p, east, west, COURSE.north);
    expect(p.s.faults).toBeGreaterThan(0);
    expect(p.s.knocked).not.toBe(0);
    expect(p.s.note).toMatch(/Slalom/);
    // Clean: weaving through each gate's middle.
    const clean = new CourseProgress();
    // Held on each gate's middle while any of the hull is level with its posts, and straight from one to the next between.
    const keys: [number, number][] = [[east + 10, COURSE.north]];
    for (let k = 0; k < SLALOM_POSTS.length; k += 2) {
      const gx = SLALOM_POSTS[k][0];
      const mid = (SLALOM_POSTS[k][1] + SLALOM_POSTS[k + 1][1]) / 2;
      keys.push([gx + 5, mid], [gx - 5, mid]);
    }
    keys.push([west - 10, COURSE.north]);
    for (let x = east; x >= west; x -= 0.25) {
      let k = 0;
      while (keys[k + 1][0] > x) k++;
      const [x0, z0] = keys[k];
      const [x1, z1] = keys[k + 1];
      const z = z0 + ((z1 - z0) * (x0 - x)) / (x0 - x1);
      clean.step(DT, x, z, 3, Math.PI / 2, 0);
    }
    expect(clean.s.faults).toBe(0);
    expect(clean.s.knocked).toBe(0);
  });

  it('counts a fall off the bridge when the tank comes back to its start, not as a jump', () => {
    const p = new CourseProgress();
    const z0 = BRIDGE.z - 30;
    for (let z = z0; z < BRIDGE.z; z += 0.2) p.step(DT, BRIDGE.x, z, 3, Math.PI, 0);
    p.step(DT, BRIDGE_START.x, BRIDGE_START.z, 0, Math.PI, 1);
    expect(p.s.falls).toBe(1);
    expect(p.s.note).toBe(`Fell off the bridge: +${FALL_SECONDS} s. Restart the engine`);
    expect(westSideAt(BRIDGE_START.z)).toBeLessThan(westSideAt(BRIDGE.z));
  });

  it("adds FAULT_SECONDS a fault to a race's time", () => {
    const r = new RangeRun();
    const c: CourseFeed = { laps: 0, missed: 0, penalties: 0, box: -1, halted: false, faults: 0, falls: 0 };
    r.start('biathlon');
    for (let i = 0; i < 45 * 6; i++) {
      r.course(c);
      r.step(DT);
    }
    c.faults = 2;
    r.course(c);
    expect(r.s.faults).toBe(2);
    expect(penaltySeconds(r.s)).toBe(2 * FAULT_SECONDS);
  });

  it("adds FALL_SECONDS a bridge fall to a race's time, shown on the clocks as it happens and at the finish", () => {
    const r = new RangeRun();
    const c: CourseFeed = { laps: 0, missed: 0, penalties: 0, box: -1, halted: false, faults: 0, falls: 0 };
    r.start('biathlon');
    for (let i = 0; i < 45 * 6; i++) {
      r.course(c);
      r.step(DT);
    }
    expect(raceClockLines(r.s, formatRunTime)[0]).toBe('Lap 1/3');
    c.falls = 1;
    r.course(c);
    expect(r.s.falls).toBe(1);
    expect(penaltySeconds(r.s)).toBe(FALL_SECONDS);
    expect(raceClockLines(r.s, formatRunTime)[0]).toBe('Lap 1/3   +0:30');
    expect(raceLine(r.s, formatRunTime)).toMatch(/\+0:30 in penalties/);
    // The guest hears of it; a page on an older build sends no falls.
    const copy = createRunSnapshot();
    expect(readRunEvent(runEvent(r.s, 0), copy)).not.toBeNull();
    expect(copy.falls).toBe(1);
    const old = runEvent(r.s, 0);
    delete old.falls;
    expect(readRunEvent(old, copy)).not.toBeNull();
    expect(copy.falls).toBe(0);
    // Through to the finish: the time carries the fall, and the finish says so.
    for (const laps of [1, 2, 3]) {
      c.laps = laps;
      r.course(c);
      r.step(DT);
    }
    expect(r.s.phase).toBe('done');
    expect(r.s.time).toBeCloseTo(r.s.clock, 6);
    expect(r.s.time).toBeGreaterThan(FALL_SECONDS + 6);
    expect(raceLine(r.s, formatRunTime)).toMatch(/1 bridge fall/);
    expect(raceClockLines(r.s, formatRunTime)[2]).toMatch(/Falls 1/);
  });
});

describe("the course's drawn going (F5.3d)", () => {
  it('lays every track on the ground at its lift, over the hill and through the ford too', async () => {
    const { trackParts } = await import('../src/scene-assets/course.scene-asset.js');
    let lowest = Infinity;
    let highest = -Infinity;
    for (const { part } of trackParts()) {
      const p = part.geometry.getAttribute('position');
      for (let i = 0; i < p.count; i += 3) {
        // Each triangle's corners' and edges' middles and its centre, against the ground there.
        for (const w of [
          [1 / 3, 1 / 3, 1 / 3],
          [0.5, 0.5, 0],
          [0, 0.5, 0.5],
          [0.5, 0, 0.5],
        ]) {
          let x = 0;
          let y = 0;
          let z = 0;
          for (let k = 0; k < 3; k++) {
            x += w[k] * p.getX(i + k);
            y += w[k] * p.getY(i + k);
            z += w[k] * p.getZ(i + k);
          }
          const lift = y - groundHeight(x, z);
          lowest = Math.min(lowest, lift);
          highest = Math.max(highest, lift);
        }
      }
    }
    // The bypass's 2 cm to the gravel's 3 cm, nothing sunk into the ground or standing off it.
    expect(lowest).toBeGreaterThan(0.0195);
    expect(highest).toBeLessThan(0.0305);
  });
});

describe("the going in the tank's packet (F5.3d)", () => {
  it('round-trips the sink, the sideways push, a thrown track and its refit, and reads an older packet as none', () => {
    const s = Object.assign(createTankDrive(), { sink: 0.6, side: 1.7, thrown: 2 as const, refit: 33.2 });
    const buffer = new ArrayBuffer(TANK_STATE_BYTES);
    expect(encodeTankState(buffer, 1, 10, s, createControls())).toBe(TANK_STATE_BYTES);
    const out = createTankDrive();
    expect(decodeTankState(new DataView(buffer), { seq: 0, timeMs: 0 }, out)).toBe(true);
    expect(out.sink).toBeCloseTo(0.6, 2);
    expect(out.side).toBeCloseTo(1.7, 1);
    expect(out.thrown).toBe(2);
    expect(out.refit).toBe(34);
    const old = Object.assign(createTankDrive(), { sink: 1, thrown: 1 });
    expect(decodeTankState(new DataView(buffer, 0, TANK_STATE_V4_BYTES), { seq: 0, timeMs: 0 }, old)).toBe(true);
    expect(old.sink).toBe(0);
    expect(old.thrown).toBe(0);
    expect(old.refit).toBe(0);
  });

  it("round-trips a bridge fall's time to go, never reading one still going as over, and reads an older packet as none", () => {
    const buffer = new ArrayBuffer(TANK_STATE_BYTES);
    const out = createTankDrive();
    for (const fall of [0, 0.001, 0.5, 1.37, FALL_TOTAL]) {
      encodeTankState(buffer, 1, 10, Object.assign(createTankDrive(), { fall }), createControls());
      expect(decodeTankState(new DataView(buffer), { seq: 0, timeMs: 0 }, out)).toBe(true);
      if (fall === 0) expect(out.fall).toBe(0);
      else expect(out.fall).toBeGreaterThan(0);
      expect(Math.abs(out.fall - fall)).toBeLessThan(0.021);
    }
    encodeTankState(buffer, 1, 10, Object.assign(createTankDrive(), { fall: 1, sink: 0.5 }), createControls());
    const old = Object.assign(createTankDrive(), { fall: 1 });
    expect(decodeTankState(new DataView(buffer, 0, TANK_STATE_V5_BYTES), { seq: 0, timeMs: 0 }, old)).toBe(true);
    expect(old.fall).toBe(0);
    expect(old.sink).toBeCloseTo(0.5, 2);
  });
});
