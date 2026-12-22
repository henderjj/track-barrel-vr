/**
 * The AI crewmate driving the crew's tank to its team's jobs in an AI fight
 * (docs/ai-driver-jobs.md): the brain gives the crew's tank jobs only while
 * the crewmate drives it under no order; orders and "As you were"; a new
 * place drops the old order; and, headless, the real tank (its track and
 * engine model) driven by its jobs on Two Farms: to their flag through the
 * farm's gateway, taking it, and home with it to score.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS, TWO_FARMS_GRAPH } from '../src/sim/maps/two-farms.js';
import { CaptureTheFlag, CTF, defaultCtfSettings, flagHomes } from '../src/sim/ctf.js';
import { AiFight, type FightCrew, type FightShot, MAX_FIGHT } from '../src/sim/tank-ai.js';
import { JOB_WORDS, JobDriver, tripLegs } from '../src/sim/ai-driver-jobs.js';
import { BotDriver, createDriveWish, GOTO_KMH, GOTO_PASSED, JOB_KMH_MAX } from '../src/sim/crew-bot.js';
import { createTrip, RoadPlanner } from '../src/sim/road-graph.js';
import { allyBlocked } from '../src/sim/units.js';
import { createControls, createTankDrive, stepDrive } from '../src/sim/tank-drive.js';
import { OBSTACLES } from '../src/sim/terrain.js';
import { noJob, takesJobs } from '../src/sim/team-ai.js';
import { MAX_SPEED } from '../src/sim/comfort.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => useMap(DEFAULT_MAP));

const [OUR_FLAG, THEIR_FLAG] = flagHomes(TWO_FARMS);
const RING = CTF.ring;

function crewOf(x: number, z: number, heading: number, speed = 0): FightCrew {
  return { in: true, alive: true, x, z, heading, speed, turretYaw: 0, firedAgo: Infinity };
}

describe('the brain gives the crew’s tank jobs (docs/ai-driver-jobs.md)', () => {
  it('only while the AI crewmate drives it under no order', () => {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 3 }, { crew: true, seed: 7 });
    const u = c.fight.units[0];
    expect(u.ai).toBe(false);
    expect(takesJobs(u)).toBe(false);
    const out: FightShot[] = [];
    const ctx = { crew: crewOf(u.x, u.z, u.heading), clear: () => true, hold: true };
    for (let t = 0; t < 5; t += 0.1) c.step(0.1, ctx, out);
    expect(u.job.kind).toBe('none');
    u.jobs = true;
    for (let t = 0; t < 5; t += 0.1) c.step(0.1, ctx, out);
    expect(u.job.kind).not.toBe('none');
    // Its trip by the road graph, as an AI tank's.
    const trip = createTrip();
    expect(c.fight.planCrew(trip)).toBeGreaterThan(1);
  });

  it('takes its own lane: its slot after its team’s AI tanks', () => {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 4 }, { crew: true, seed: 7 });
    expect(c.fight.units[0].slot).toBe(3);
    expect([1, 2, 3].map((i) => c.fight.units[i].slot)).toEqual([0, 1, 2]);
  });
});

describe('the crewmate driver: orders and jobs', () => {
  const job = (kind: 'take' | 'carry' | 'none', x: number, z: number, key: number) => ({ ...noJob(), kind, x, z, heading: 0.5, key });
  const tank = { x: 0, z: 0, heading: 0, speed: 0 };
  const straight = (x: number, z: number) => (out: ReturnType<typeof createTrip>) => {
    out.x[0] = x;
    out.z[0] = z;
    out.speed[0] = 9;
    out.count = 1;
    return 1;
  };

  it('drives a job’s trip at the trip’s speeds (no faster than JOB_KMH_MAX), named for the menu', () => {
    const bot = new BotDriver();
    const jd = new JobDriver(bot, createTrip());
    expect(jd.news(true, false, 0, 0)).toBe(true);
    jd.step(0.1, job('take', 0, -200, 1), tank, straight(0, -200));
    expect(bot.mode).toBe('goto');
    expect(jd.line()).toBe(JOB_WORDS.take);
    const wish = createDriveWish();
    bot.update(0.1, tank, wish);
    expect(wish.left).toBeCloseTo(JOB_KMH_MAX / 3.6 / MAX_SPEED, 2);
  });

  it('an order stands till As you were; taking their flag or a new place ends it', () => {
    const bot = new BotDriver();
    const jd = new JobDriver(bot, createTrip());
    jd.news(true, false, 0, 0);
    jd.step(0.1, job('take', 0, -200, 1), tank, straight(0, -200));
    bot.call('halt', 0);
    jd.order();
    expect(jd.news(true, false, 0, 0)).toBe(false);
    jd.step(0.1, null, tank, straight(0, -200));
    expect(bot.mode).toBe('calls');
    expect(jd.line()).toBe(null);
    jd.asYouWere();
    expect(jd.news(true, false, 0, 0)).toBe(true);
    // The same job as before is driven again.
    jd.step(0.1, job('take', 0, -200, 1), tank, straight(0, -200));
    expect(bot.mode).toBe('goto');
    // Taking their flag: "Driver, take us home!"
    jd.order();
    expect(jd.news(true, true, 0, 0)).toBe(true);
    // A new tank at a spawn: halted, facing as it now does, back on jobs.
    jd.order();
    expect(jd.news(true, true, 1, 2)).toBe(true);
    expect(bot.mode).toBe('calls');
    expect(bot.heading).toBe(2);
    // No fight: no jobs, and the job it was on ends in a halt.
    jd.step(0.1, job('take', 0, -200, 3), tank, straight(0, -200));
    expect(jd.news(false, false, 1, 2)).toBe(false);
    jd.step(0.1, null, tank, straight(0, -200));
    expect(bot.mode).toBe('calls');
    expect(bot.motion).toBe('halt');
  });

  it('plans a carrier’s way again every few seconds, other jobs only when the brain moves them', () => {
    const bot = new BotDriver();
    const jd = new JobDriver(bot, createTrip());
    let plans = 0;
    const plan = (out: ReturnType<typeof createTrip>) => {
      plans++;
      return straight(0, 300)(out);
    };
    jd.news(true, true, 0, 0);
    for (let t = 0; t < 10; t += 0.1) jd.step(0.1, job('take', 0, -200, 1), tank, plan);
    expect(plans).toBe(1);
    for (let t = 0; t < 13; t += 0.1) jd.step(0.1, job('carry', 0, 300, 2), tank, plan);
    expect(plans).toBe(4);
  });
});

describe('a new place drops what the driver was doing there (docs/ai-driver-jobs.md)', () => {
  it('halted: it no longer turns back to the old heading', () => {
    const bot = new BotDriver();
    const wish = createDriveWish();
    bot.call('halt', 0);
    bot.placed(Math.PI);
    bot.update(0.05, { x: 0, z: 0, heading: Math.PI, speed: 0 }, wish);
    expect(wish.left).toBe(0);
    expect(wish.right).toBe(0);
  });

  it('driving to a spot: it halts rather than driving on to the old way', () => {
    const bot = new BotDriver();
    bot.goTo([[0, -200]], 'there', { x: 0, z: 0 });
    bot.placed(1);
    expect(bot.mode).toBe('calls');
    expect(bot.motion).toBe('halt');
  });
});

describe('map orders and jobs on Two Farms go by the road graph', () => {
  it('finds a way into their farmyard to the flag, where the grid found none', () => {
    const planner = new RoadPlanner(TWO_FARMS_GRAPH, allyBlocked);
    const trip = createTrip();
    const start = TWO_FARMS.teams![0].start;
    const path: [number, number][] = [];
    const kmh: number[] = [];
    expect(planner.plan(start.x, start.z, THEIR_FLAG[0], THEIR_FLAG[1], trip)).toBeGreaterThan(5);
    tripLegs(trip, THEIR_FLAG[0], THEIR_FLAG[1], GOTO_KMH, path, kmh);
    const [ex, ez] = path[path.length - 1];
    expect(Math.hypot(ex - THEIR_FLAG[0], ez - THEIR_FLAG[1])).toBeLessThan(1);
    expect(Math.max(...kmh)).toBeLessThanOrEqual(9 * 3.6 + 1e-6);
  });

  it('wades a ford at a ford’s speed (under the 8 km/h that drowns the engine)', () => {
    const planner = new RoadPlanner(TWO_FARMS_GRAPH, allyBlocked);
    const trip = createTrip();
    const path: [number, number][] = [];
    const kmh: number[] = [];
    // Either side of the east ford.
    planner.plan(440, 200, 440, -60, trip);
    tripLegs(trip, 440, -60, GOTO_KMH, path, kmh);
    expect(Math.min(...kmh)).toBeLessThan(8);
    expect(Math.max(...path.map(([x]) => x))).toBeGreaterThan(300);
  });
});

describe('a spot touched on the map: it stays facing the way it was going (John 2026-12-22)', () => {
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

  it('a spot passed close by, not quite reached, is there: no turning round to come back to it', () => {
    const bot = new BotDriver();
    const wish = createDriveWish();
    // Driving north (heading 0 faces -z) at 5 m/s; the spot 5 m to the side and now 1 m behind.
    bot.goTo([[5, 1]], 'there', { x: 0, z: 0 });
    bot.update(0.05, { x: 0, z: 0, heading: 0, speed: 5 }, wish);
    expect(bot.there).toBe(true);
    bot.update(0.05, { x: 0, z: -1, heading: 0, speed: 3 }, wish);
    expect(Math.abs(wish.left - wish.right)).toBeLessThan(1e-9);
    // But a spot behind a tank standing still it turns for: that is where it was sent.
    const still = new BotDriver();
    still.goTo([[0, GOTO_PASSED - 5]], 'behind', { x: 0, z: 0 });
    still.update(0.05, { x: 0, z: 0, heading: 0, speed: 0 }, wish);
    expect(still.there).toBe(false);
    expect(Math.abs(wish.left - wish.right)).toBeGreaterThan(0.01);
  });

  it('a spot beside the road short of the graph’s nearest point: off the road there, not on past it and back', () => {
    const planner = new RoadPlanner(TWO_FARMS_GRAPH, allyBlocked);
    const trip = createTrip();
    // From the south farm's back spawn's track north up the road; the goal off the road's side, short of a graph point.
    const shortcut = (leave: boolean): number[][] => {
      planner.leaveEarly = leave;
      planner.plan(65, -353, 26, -505, trip);
      return Array.from({ length: trip.count }, (_, k) => [trip.x[k], trip.z[k]]);
    };
    const lastTurn = (path: number[][]): number => {
      const n = path.length;
      const [ax, az] = path[n - 3];
      const [bx, bz] = path[n - 2];
      const [cx, cz] = path[n - 1];
      return Math.abs(wrap(Math.atan2(cx - bx, cz - bz) - Math.atan2(bx - ax, bz - az)));
    };
    const along = shortcut(false);
    const early = shortcut(true);
    // Without: past the goal to the graph's point and back (over 90° at the last corner).
    expect(lastTurn(along)).toBeGreaterThan(Math.PI / 2);
    expect(early.length).toBeLessThan(along.length);
    expect(lastTurn(early)).toBeLessThan(Math.PI / 3);
    expect(early[early.length - 1]).toEqual([26, -505]);
  });
});

describe('headless: the real tank driven by its jobs on Two Farms (docs/ai-driver-jobs.md)', () => {
  it('alone on its side, it goes for their flag, takes it in the yard and brings it home to score', () => {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 3, reinforce: false }, { crew: true, seed: 11 });
    // Nobody in the way: every AI tank of both sides out (no reinforcements: with them on, an ally's replacement drove
    // out after 90 s and could reach their flag first), so the crew's moves alone count.
    for (let i = 1; i < MAX_FIGHT; i++) c.fight.kill(i, -1);
    const u = c.fight.units[0];
    const tank = createTankDrive(u.x, u.z, u.heading);
    const bot = new BotDriver();
    const jd = new JobDriver(bot, createTrip());
    const wish = createDriveWish();
    const controls = createControls();
    const crew = crewOf(tank.x, tank.z, tank.heading);
    const ctx = { crew, clear: () => true, hold: true };
    const out: FightShot[] = [];
    const DT = 0.05;
    let took = -1;
    let t = 0;
    let thrown = 0;
    for (; t < 900 && c.score[0] === 0; t += 2 * DT) {
      const takes = jd.news(true, u.carrying, 0, tank.heading);
      u.jobs = takes;
      jd.step(2 * DT, takes ? u.job : null, tank, (trip) => c.fight.planCrew(trip));
      for (let k = 0; k < 2; k++) {
        bot.update(DT, tank, wish);
        controls.left = wish.left;
        controls.right = wish.right;
        stepDrive(tank, controls, DT, OBSTACLES);
      }
      thrown = Math.max(thrown, tank.thrown);
      crew.x = tank.x;
      crew.z = tank.z;
      crew.heading = tank.heading;
      crew.speed = tank.speed;
      c.step(2 * DT, ctx, out);
      if (took < 0 && u.carrying) took = t;
    }
    process.stderr.write(`[ai-driver] took their flag at ${took.toFixed(0)} s, scored at ${t.toFixed(0)} s\n`);
    expect(took).toBeGreaterThan(0);
    // Taken where the ring is, inside their yard.
    expect(c.score[0]).toBe(1);
    expect(thrown).toBe(0);
    // Out to its lane's post, on in, there and back: about ten minutes (each way about 1.1 km).
    expect(t).toBeLessThan(720);
    // Scored on driving into our ring.
    expect(Math.hypot(tank.x - OUR_FLAG[0], tank.z - OUR_FLAG[1])).toBeLessThan(RING + 1);
  });
});
