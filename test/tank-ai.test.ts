/**
 * Tank AI (F5.20, docs/tank-ai.md): the behaviour tree runtime, the road
 * graph's trips, the team brain's jobs, each branch of the tank's tree, the
 * work caps, the skirmish's phases, the shared state, and the headless
 * AI-against-AI simulation on Two Farms.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { action, condition, FAILURE, RUNNING, selector, sequence, SUCCESS, type TreeContext, when } from '../src/sim/behaviour-tree.js';
import { AI_TANK_TARGETS, AI_TARGETS, AI_WRECK_TARGETS } from '../src/sim/ballistics.js';
import { driveHeight, waterDepth } from '../src/sim/course.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS, TWO_FARMS_BRIDGE, TWO_FARMS_GRAPH, TWO_FARMS_POSITIONS } from '../src/sim/maps/two-farms.js';
import { groundHeight } from '../src/sim/terrain.js';
import { createThreats, createTrip, exposure, LEG_SPEED, OFF_GRAPH, RoadPlanner, THREAT } from '../src/sim/road-graph.js';
import {
  contactPlaces,
  homesOf,
  noSkirmish,
  parseSkirmish,
  Skirmish,
  SKIRMISH,
  skirmishLine,
  skirmishSetup,
  startPlaces,
} from '../src/sim/skirmish.js';
import {
  AiFight,
  type FightContext,
  type FightCrew,
  fightShared,
  type FightShot,
  MAX_FIGHT,
  MAX_GUNS,
  MAX_UNITS,
  MAX_SIDE,
  parseFight,
  parseFightShot,
  TANK_AI,
} from '../src/sim/tank-ai.js';
import { along, type BrainTank, noJob, TEAM_AI, TeamBrain } from '../src/sim/team-ai.js';
import { allyBlocked, FORDING } from '../src/sim/units.js';
import { onBridgeWay } from '../src/sim/map-bridges.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => useMap(DEFAULT_MAP));

const seeAll = () => true;

function noCrew(): FightCrew {
  return { in: false, alive: false, x: 0, z: 0, heading: 0, speed: 0, turretYaw: 0, firedAgo: Infinity };
}

function ctxOf(crew: FightCrew = noCrew(), hold = false): FightContext {
  return { crew, clear: seeAll, hold };
}

/** A fight of `n` a side laid out as a skirmish on Two Farms, AI only. */
function fightOf(n: number, seed = 1, contact = false): AiFight {
  const f = new AiFight();
  f.start(skirmishSetup(TWO_FARMS, n, false, seed, contact));
  return f;
}

/** Step a fight `seconds`; every shot it fired. */
function run(f: AiFight, ctx: FightContext, seconds: number, dt = 0.1, each?: () => void): FightShot[] {
  const all: FightShot[] = [];
  const out: FightShot[] = [];
  for (let t = 0; t < seconds; t += dt) {
    f.step(dt, ctx, out);
    all.push(...out);
    each?.();
  }
  return all;
}

describe('the behaviour tree runtime (F5.20)', () => {
  interface C extends TreeContext {
    log: string[];
    a: boolean;
    b: boolean;
  }
  const leaf = (name: string, s: typeof SUCCESS | typeof FAILURE | typeof RUNNING) =>
    action<C>(name, (c) => {
      c.log.push(name);
      return s;
    });

  it("asks a selector's children until one doesn't fail, and a sequence's while they succeed", () => {
    const c: C = { branch: '', log: [], a: false, b: true };
    expect(selector<C>('s', leaf('x', FAILURE), leaf('y', RUNNING), leaf('z', SUCCESS)).tick(c)).toBe(RUNNING);
    expect(c.log).toEqual(['x', 'y']);
    expect(c.branch).toBe('y');
    c.log = [];
    expect(sequence<C>('q', leaf('x', SUCCESS), leaf('y', FAILURE), leaf('z', SUCCESS)).tick(c)).toBe(FAILURE);
    expect(c.log).toEqual(['x', 'y']);
    expect(selector<C>('s', leaf('x', FAILURE)).tick(c)).toBe(FAILURE);
    expect(sequence<C>('q').tick(c)).toBe(SUCCESS);
  });

  it('takes a branch only when its condition holds, and names the action that ran', () => {
    const tree = selector<C>(
      'root',
      when('a', (c) => c.a, leaf('do a', SUCCESS)),
      sequence(
        'b',
        condition('b', (c) => c.b),
        leaf('do b', RUNNING),
      ),
      leaf('idle', SUCCESS),
    );
    const c: C = { branch: '', log: [], a: false, b: true };
    expect(tree.tick(c)).toBe(RUNNING);
    expect(c.branch).toBe('do b');
    c.a = true;
    tree.tick(c);
    expect(c.branch).toBe('do a');
    c.a = c.b = false;
    tree.tick(c);
    expect(c.branch).toBe('idle');
  });
});

describe("the road graph's trips (F5.20, Two Farms' graph from F5.21)", () => {
  const planner = new RoadPlanner(TWO_FARMS_GRAPH);

  it('has every stretch of the graph drivable: on the map, clear of houses and walls, no deeper than a ford', () => {
    let fords = 0;
    for (const [a, b, kind] of TWO_FARMS_GRAPH.edges) {
      const [ax, az] = TWO_FARMS_GRAPH.points[a];
      const [bx, bz] = TWO_FARMS_GRAPH.points[b];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 4);
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n;
        const z = az + ((bz - az) * i) / n;
        const where = `${kind} ${a}-${b} at (${x.toFixed(0)}, ${z.toFixed(0)})`;
        if (kind === 'bridge') {
          expect(onBridgeWay(x, z, 2), where).toBe(true);
          continue;
        }
        expect(waterDepth(x, z), where).toBeLessThanOrEqual(FORDING);
        if (kind === 'ford') fords++;
        // Across a farm's yard the way is between its walls and buildings, nearer than the look-ahead's margin.
        if (kind !== 'open') expect(allyBlocked(x, z), where).toBe(false);
      }
    }
    expect(fords).toBeGreaterThan(0);
  });

  it('plans the long trips along the graph, the short ones straight there, and allocates nothing doing it', () => {
    const trip = createTrip();
    // Farm to farm: onto the road, over the bridge or a ford, to the other farm.
    const n = planner.plan(0, 730, 0, -730, trip);
    expect(n).toBeGreaterThan(5);
    expect(trip.x[n - 1]).toBe(0);
    expect(trip.z[n - 1]).toBe(-730);
    let length = Math.hypot(trip.x[0], trip.z[0] - 730);
    for (let i = 1; i < n; i++) length += Math.hypot(trip.x[i] - trip.x[i - 1], trip.z[i] - trip.z[i - 1]);
    expect(length).toBeLessThan(2.2 * 1460);
    // It crosses the river somewhere drivable: no point of it in deep water.
    for (let i = 0; i < n; i++) expect(waterDepth(trip.x[i], trip.z[i])).toBeLessThanOrEqual(FORDING);
    expect(planner.expanded).toBeLessThan(TWO_FARMS_GRAPH.points.length + 1);
    // Near: straight there.
    expect(planner.plan(0, 700, 60, 600, trip)).toBe(1);
    expect(Math.hypot(60, 100)).toBeLessThan(OFF_GRAPH);
    // A ford's stretch takes it slowly.
    expect(LEG_SPEED.ford).toBeLessThan(LEG_SPEED.track);
  });

  it('steers round known enemies: a watched bridge sends it by a ford, a far enemy changes nothing', () => {
    const trip = createTrip();
    const threats = createThreats();
    const widest = (n: number) => {
      let most = 0;
      for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(trip.x[i]));
      return most;
    };
    // Farm to farm with none: by the bridge (the road keeps within 50 m of the farms' line).
    expect(widest(planner.plan(0, 560, 0, -560, trip, threats))).toBeLessThan(100);
    // One enemy at the bridge: by a ford (440 m out).
    threats.count = 1;
    threats.x[0] = 0;
    threats.z[0] = 0;
    expect(widest(planner.plan(0, 560, 0, -560, trip, threats))).toBeGreaterThan(350);
    // One by the west ford, out of the bridge road's way: still the bridge.
    threats.x[0] = -440;
    expect(widest(planner.plan(0, 560, 0, -560, trip, threats))).toBeLessThan(100);
    // How watched a stretch is: nothing at the range or beyond, the most right beside it.
    threats.x[0] = 0;
    threats.z[0] = THREAT.range;
    expect(exposure(-100, 0, 100, 0, threats)).toBe(0);
    threats.z[0] = 0;
    expect(exposure(-100, 0, 100, 0, threats)).toBeCloseTo(THREAT.weight);
    expect(planner.expanded).toBeLessThan(TWO_FARMS_GRAPH.points.length + 1);
  });

  it('takes a ford or the bridge, never straight through the river where it is deep', () => {
    const trip = createTrip();
    for (const [fx, fz, tx, tz] of [
      [-440, 200, -440, -200],
      [440, 250, 440, -150],
      [300, 400, -300, -400],
    ]) {
      const n = planner.plan(fx, fz, tx, tz, trip);
      let x = fx;
      let z = fz;
      for (let i = 0; i < n; i++) {
        const steps = Math.ceil(Math.hypot(trip.x[i] - x, trip.z[i] - z) / 4);
        for (let s = 1; s <= steps; s++) {
          const px = x + ((trip.x[i] - x) * s) / steps;
          const pz = z + ((trip.z[i] - z) * s) / steps;
          if (!onBridgeWay(px, pz, 2))
            expect(waterDepth(px, pz), `(${px.toFixed(0)}, ${pz.toFixed(0)})`).toBeLessThanOrEqual(FORDING + 0.2);
        }
        x = trip.x[i];
        z = trip.z[i];
      }
    }
  });
});

describe('the team brain (F5.20)', () => {
  const homes: [[number, number], [number, number]] = homesOf(TWO_FARMS);
  function tank(team: 0 | 1, x: number, z: number, slot = 0, ai = true): BrainTank {
    return {
      team,
      ai,
      present: true,
      alive: true,
      immobile: false,
      x,
      z,
      heading: team === 0 ? 0 : Math.PI,
      speed: 0,
      tracking: false,
      job: noJob(),
      slot,
    };
  }

  it('holds at home: each tank its own position near its farm, facing out', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homes, MAX_SIDE);
    const tanks = [tank(0, 0, 730, 0), tank(0, -30, 730, 1), tank(0, 30, 730, 2)];
    b.think(tanks, 'hold', -1);
    const taken = new Set(tanks.map((t) => t.job.pos));
    expect(taken.size).toBe(3);
    for (const t of tanks) {
      expect(t.job.kind).toBe('hold');
      expect(Math.hypot(t.job.x - homes[0][0], t.job.z - homes[0][1])).toBeLessThanOrEqual(TEAM_AI.homeReach);
      expect(TWO_FARMS_POSITIONS[t.job.pos].team).toBe(0);
    }
  });

  it('meets the enemy at the forward positions, keeping one home in a team of four or more', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homes, MAX_SIDE);
    const three = [tank(0, 0, 500, 0), tank(0, -30, 500, 1), tank(0, 30, 500, 2)];
    b.think(three, 'meet', -1);
    for (const t of three) {
      expect(t.job.kind).toBe('advance');
      expect(along(t.job.x, t.job.z, homes[0], homes[1])).toBeGreaterThan(TEAM_AI.homeReach - 20);
    }
    const four = [tank(0, 0, 500, 0), tank(0, -30, 500, 1), tank(0, 30, 500, 2), tank(0, 0, 540, 3)];
    b.think(four, 'meet', -1);
    expect(four.filter((t) => t.job.kind === 'hold')).toHaveLength(1);
    expect(four.filter((t) => t.job.kind === 'advance')).toHaveLength(3);
  });

  it('attacks once the forward line has been quiet too long, and sends a tank to a friend fighting far off', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homes, MAX_SIDE);
    const tanks = [tank(0, 300, 240, 0), tank(0, -20, 420, 1)];
    for (let t = 0; t < TEAM_AI.meetFirst + 1; t += 1) b.watch(1, tanks, 'meet');
    expect(b.attacking).toBe(true);
    b.think(tanks, 'meet', -1);
    for (const t of tanks) {
      expect(t.job.kind).toBe('attack');
      expect(along(t.job.x, t.job.z, homes[0], homes[1])).toBeGreaterThan(800);
    }
    // A fight breaks out: the line isn't quiet, and the other goes to help.
    tanks[0].tracking = true;
    b.watch(1, tanks, 'meet');
    expect(b.quietFor).toBe(0);
    const c = new TeamBrain(0, TWO_FARMS_POSITIONS, homes, MAX_SIDE);
    c.think(tanks, 'meet', -1);
    expect(tanks[1].job.kind).toBe('support');
    expect(Math.hypot(tanks[1].job.x - tanks[0].x, tanks[1].job.z - tanks[0].z)).toBeLessThan(60);
  });

  it('sends an ally after the crew when it drives out far ahead, but never orders the crew', () => {
    const b = new TeamBrain(0, TWO_FARMS_POSITIONS, homes, MAX_SIDE);
    const crew = tank(0, 0, 100, 0, false);
    const tanks = [crew, tank(0, -30, 520, 0), tank(0, 30, 520, 1)];
    b.think(tanks, 'meet', 0);
    expect(crew.job.kind).toBe('none');
    expect(tanks.filter((t) => t.job.kind === 'follow')).toHaveLength(1);
    // Holding at home, nobody follows.
    const c = new TeamBrain(0, TWO_FARMS_POSITIONS, homes, MAX_SIDE);
    c.think(tanks, 'hold', 0);
    expect(tanks.filter((t) => t.job.kind === 'follow')).toHaveLength(0);
  });
});

describe("an AI tank's behaviour tree (F5.20)", () => {
  /** One tank of team 0 at (x, z), the rest out of the way. */
  function lone(x = 0, z = 400): AiFight {
    const f = new AiFight();
    f.start({
      sizes: [1, 1],
      crew: false,
      places: [[[x, z, 0]], [[0, -700, Math.PI]]],
      positions: TWO_FARMS_POSITIONS,
      homes: homesOf(TWO_FARMS),
      graph: TWO_FARMS_GRAPH,
      seed: 3,
    });
    return f;
  }

  it('does its job: drives there along its trip, and halts there facing the way it is given', () => {
    const f = lone(0, 700);
    run(f, ctxOf(), 3);
    const u = f.units[0];
    expect(u.branch).toBe('do its job');
    expect(u.job.kind).toBe('hold');
    run(f, ctxOf(), 120);
    expect(Math.hypot(u.job.x - u.x, u.job.z - u.z)).toBeLessThan(TANK_AI.arrive + 1);
    expect(Math.abs(u.speed)).toBeLessThan(0.3);
    expect(Math.abs(u.heading - u.job.heading)).toBeLessThan(0.1);
  });

  it('halts and fires on an enemy it has spotted, into cover first if a fighting position is near', () => {
    const f = lone(-30, 470);
    const u = f.units[0];
    const e = f.units[MAX_SIDE];
    f.place(e.id, -30, 170, Math.PI);
    f.spotNow(u.id, e.id);
    f.spotNow(e.id, u.id);
    // As it fires its first shot (its shell may well knock the enemy out, docs/tank-tactics.md).
    let at: { tracking: boolean; target: number; x: number; z: number; branch: string } | null = null;
    const shots = run(f, ctxOf(), 20, 0.1, () => {
      if (!at && u.shots > 0) at = { tracking: u.tracking, target: u.target, x: u.x, z: u.z, branch: u.branch };
    });
    expect(shots.some((s) => s.by === u.id)).toBe(true);
    const first = at as unknown as NonNullable<typeof at>;
    expect(first.tracking).toBe(true);
    expect(first.target).toBe(e.id);
    // Rise 2 is 13 m off: it got in.
    expect(Math.hypot(first.x - -30, first.z - 483)).toBeLessThan(TANK_AI.arrive + 1);
    expect(first.branch).toBe('halt and fire');
  });

  it("backs off from a shot it didn't see coming, its turret on the flash; fights where it stands with a track off; does nothing knocked out", () => {
    const f = lone(0, 300);
    const u = f.units[0];
    const e = f.units[MAX_SIDE];
    f.place(e.id, 300, 0, 0);
    f.spotNow(e.id, u.id);
    run(f, ctxOf(), 1);
    // Fired at until a shell lands near it.
    let landed = false;
    for (let n = 0; n < 30 && !landed; n++) {
      f.fire(e, u);
      run(f, ctxOf(), 1);
      landed = u.backing > 0 || u.immobile || !u.alive;
    }
    expect(landed).toBe(true);
    if (u.alive && !u.immobile) {
      run(f, ctxOf(), 0.5);
      expect(u.branch).toBe('back off from the flash');
      // Reversing: at once if it was halted, after braking if it was still rolling forward
      // when the shell landed (which it is depends on which team's turn came first).
      for (let n = 0; n < 15 && u.speed >= 0; n++) run(f, ctxOf(), 0.1);
      expect(u.branch).toBe('back off from the flash');
      expect(u.speed).toBeLessThan(0);
    }
    u.alive = true;
    u.immobile = true;
    u.backing = 0;
    run(f, ctxOf(), 1);
    expect(u.branch).toBe('fight where it stands');
    expect(u.speed).toBe(0);
    f.kill(u.id, e.id);
    run(f, ctxOf(), 1);
    expect(u.branch).toBe('knocked out');
    expect(u.by).toBe(e.id);
  });

  it("carries out an order before its job (F5.23's slot)", () => {
    const f = lone(0, 500);
    const u = f.units[0];
    run(f, ctxOf(), 1);
    u.order = { kind: 'hold', x: 100, z: 450, heading: 0, pos: -1, key: 999 };
    run(f, ctxOf(), 1);
    expect(u.branch).toBe('carry out the order');
    run(f, ctxOf(), 40);
    expect(Math.hypot(u.x - 100, u.z - 450)).toBeLessThan(TANK_AI.arrive + 1);
  });

  it('gets itself out when stuck: backs up and plans again', () => {
    const f = lone(0, 500);
    const u = f.units[0];
    run(f, ctxOf(), 1);
    // Held still against its will for longer than stuckAfter.
    const x = u.x;
    const z = u.z;
    let saw = false;
    run(f, ctxOf(), TANK_AI.stuckAfter + 1.5, 0.1, () => {
      if (u.unstick > 0) saw = true;
      else {
        u.x = x;
        u.z = z;
      }
    });
    expect(u.stuck).toBeGreaterThan(0);
    expect(saw).toBe(true);
  });
});

describe("an AI fight's work caps and the crew's place in it (F5.20)", () => {
  it('keeps every step within the caps in a full five-a-side fight', () => {
    const f = fightOf(5, 9, true);
    const most = { lines: 0, trees: 0, plans: 0, looks: 0, brains: 0 };
    run(f, ctxOf(), 120, 1 / 72, () => {
      for (const k of Object.keys(most) as (keyof typeof most)[]) most[k] = Math.max(most[k], f.work[k]);
    });
    expect(most.lines).toBeLessThanOrEqual(TANK_AI.lines);
    expect(most.trees).toBeLessThanOrEqual(TANK_AI.trees);
    expect(most.plans).toBeLessThanOrEqual(TANK_AI.plans);
    expect(most.looks).toBeLessThanOrEqual(TANK_AI.looks);
    expect(most.brains).toBeLessThanOrEqual(1);
    // It did work: looked, thought and planned.
    expect(most.lines).toBeGreaterThan(0);
    expect(most.trees).toBeGreaterThan(0);
    expect(most.plans).toBe(1);
  });

  it('stands a tank on the bridge on its deck, not on the river bed under it (John, 2026-12-12: an ally crossing dipped into the river)', () => {
    const f = new AiFight();
    f.start(skirmishSetup(TWO_FARMS, 2, false, 1, false));
    const u = f.units[0];
    const t = f.units[MAX_SIDE];
    // On the bridge's middle, the river 3 m below its deck, firing at a tank 200 m south.
    u.x = 0;
    u.z = 0;
    t.x = 0;
    t.z = 200;
    const shot = f.fire(u, t);
    expect(driveHeight(0, 0)).toBeCloseTo(TWO_FARMS_BRIDGE.y, 5);
    expect(groundHeight(0, 0)).toBeLessThan(-3);
    // Its gun fires from over the deck, and a shell at it is aimed at its hull over the deck.
    expect(shot.from[1]).toBeGreaterThan(TWO_FARMS_BRIDGE.y + 1);
    const back = f.fire(t, u);
    if (back.hit) expect(back.to[1]).toBeGreaterThan(TWO_FARMS_BRIDGE.y);
  });

  it("counts the crew's tank as team 0's first: the enemy spots it, fires on it and its hits come back as damage to take", () => {
    const f = new AiFight();
    f.start(skirmishSetup(TWO_FARMS, 2, true, 5, true));
    expect(f.units[0].ai).toBe(false);
    const crew: FightCrew = {
      in: true,
      alive: true,
      x: f.units[0].x,
      z: f.units[0].z,
      heading: 0,
      speed: 0,
      turretYaw: 0,
      firedAgo: Infinity,
    };
    // Their second, 60 m off the middle line: the church stands between the middle two (docs/two-farms-map.md, "The way to the bridge").
    const e = f.units[MAX_SIDE + 1];
    f.spotNow(e.id, 0);
    let hits = 0;
    for (let n = 0; n < 60 && hits === 0; n++) {
      f.fire(e, f.units[0]);
      run(f, ctxOf(crew), 1.2, 0.1, () => (hits += f.crewHits.length));
    }
    expect(hits).toBeGreaterThan(0);
    // The crew's tank isn't the AI's: no tree, no job.
    expect(f.units[0].branch).toBe('');
    // Knocked out, it is out of the fight; the crew's shell knocks an enemy out, credited to it.
    crew.alive = false;
    run(f, ctxOf(crew), 0.2);
    expect(f.units[0].alive).toBe(false);
    expect(f.kill(e.id, 0)).toBe(true);
    expect(f.units[0].kills).toBe(1);
  });

  it("has a shell face for each of team 1's tanks among the crew's targets, (F5.22) each of its guns, and each tank's wreck", () => {
    expect(AI_TANK_TARGETS).toBe(MAX_SIDE);
    expect(AI_TARGETS).toBe(MAX_SIDE + MAX_GUNS);
    expect(AI_WRECK_TARGETS).toBe(MAX_FIGHT);
  });

  it('shares its roster and its shots, and reads back what it sent', () => {
    const f = fightOf(3);
    const shared = fightShared(f);
    expect(shared.ids).toEqual([0, 1, 2, MAX_SIDE, MAX_SIDE + 1, MAX_SIDE + 2]);
    const back = parseFight(JSON.parse(JSON.stringify(shared)));
    expect(back).toEqual(shared);
    expect(parseFight({ on: true })).toBeNull();
    expect(parseFight({ on: true, ids: [99], v: 1 })?.ids).toEqual([]);
    const shot = f.fire(f.units[0], f.units[MAX_SIDE]);
    const event = JSON.parse(JSON.stringify({ t: 'unit-shot', side: 'fight', ...shot }));
    expect(parseFightShot(event)).toMatchObject({ by: 0, at: MAX_SIDE, hit: shot.hit, result: shot.result });
    expect(parseFightShot({ ...event, side: 'ally' })).toBeNull();
    expect(parseFightShot({ ...event, at: MAX_UNITS })).toBeNull();
  });
});

describe('Battle → Skirmish (F5.20)', () => {
  it('lays both teams out where a tank can stand, the same turned half round', () => {
    for (const n of SKIRMISH.sizes) {
      for (const places of [startPlaces(TWO_FARMS, n), contactPlaces(TWO_FARMS, n)]) {
        expect(places[0]).toHaveLength(n);
        expect(places[1]).toHaveLength(n);
        for (const team of places) for (const [x, z] of team) expect(allyBlocked(x, z), `(${x}, ${z})`).toBe(false);
        places[0].forEach(([x, z], k) => {
          expect(places[1][k][0]).toBeCloseTo(-x, 6);
          expect(places[1][k][1]).toBeCloseTo(-z, 6);
        });
      }
    }
  });

  it('holds, then meets, and ends when one side has no tank left, or at the limit as a draw', () => {
    const s = new Skirmish();
    s.start(TWO_FARMS, 2, { crew: false, seed: 4 });
    const out: FightShot[] = [];
    expect(s.phase).toBe('hold');
    for (let t = 0; t < SKIRMISH.holdFor + 0.5; t += 0.5) s.step(0.5, ctxOf(), out);
    expect(s.phase).toBe('meet');
    expect(s.fight.stance).toEqual(['meet', 'meet']);
    s.fight.kill(MAX_SIDE, 0);
    s.fight.kill(MAX_SIDE + 1, 0);
    s.step(0.1, ctxOf(), out);
    expect(s.phase).toBe('won');
    expect(skirmishLine(s.shared())).toMatch(/^Won in/);
    const d = new Skirmish();
    d.start(TWO_FARMS, 2, { crew: false, seed: 4 });
    d.time = SKIRMISH.limit;
    d.step(0.1, ctxOf(noCrew(), true), out);
    expect(d.phase).toBe('draw');
    expect(parseSkirmish(JSON.parse(JSON.stringify(d.shared())))).toEqual(d.shared());
    expect(parseSkirmish({ phase: 'nonsense' })).toBeNull();
    expect(skirmishLine(noSkirmish())).toMatch(/not running/i);
  });

  /**
   * The headless AI-against-AI simulation (docs/tank-ai.md): equal teams on
   * Two Farms, no crew, each size played AI_FIGHTS times (24 on CI; the
   * design note's numbers are from 200). Each side should win about half,
   * fights should end, and no tank with a job should sit stuck.
   */
  it('plays equal teams to a result, each side winning about as often, no tank stuck', () => {
    const fights = Number(process.env.AI_FIGHTS ?? 24);
    const lines: string[] = [];
    for (const size of SKIRMISH.sizes) {
      let south = 0;
      let north = 0;
      let draws = 0;
      let time = 0;
      let stalls = 0;
      for (let r = 0; r < fights; r++) {
        const s = new Skirmish();
        s.start(TWO_FARMS, size, { crew: false, seed: 1000 + r });
        const out: FightShot[] = [];
        // Each tank's place and job 30 s ago, to flag one that has had the same job far off all that
        // time, hasn't been fighting, and hasn't moved 10 m.
        const was = s.fight.units.map((u) => [u.x, u.z, u.job.key]);
        const busy = new Uint8Array(MAX_FIGHT);
        let check = 0;
        while (s.on) {
          s.step(0.1, ctxOf(), out);
          for (const u of s.fight.units) if (u.tracking || u.backing > 0) busy[u.id] = 1;
          check += 0.1;
          if (check >= 30) {
            check = 0;
            for (const u of s.fight.units) {
              const fought = busy[u.id] === 1;
              busy[u.id] = 0;
              const same = was[u.id][2] === u.job.key;
              const far = Math.hypot(u.job.x - u.x, u.job.z - u.z) > 30;
              if (
                u.present &&
                u.alive &&
                !u.immobile &&
                !fought &&
                same &&
                far &&
                u.job.kind !== 'none' &&
                Math.hypot(u.x - was[u.id][0], u.z - was[u.id][1]) < 10
              )
                stalls++;
              was[u.id][0] = u.x;
              was[u.id][1] = u.z;
              was[u.id][2] = u.job.key;
            }
          }
        }
        time += s.time;
        if (s.phase === 'won') south++;
        else if (s.phase === 'lost') north++;
        else draws++;
      }
      lines.push(`${size} a side: south ${south}, north ${north}, draws ${draws}, ${Math.round(time / fights)} s, stalls ${stalls}`);
      expect(south, lines.join('; ')).toBeGreaterThanOrEqual(fights * 0.25);
      expect(north, lines.join('; ')).toBeGreaterThanOrEqual(fights * 0.25);
      expect(draws, lines.join('; ')).toBeLessThanOrEqual(fights * 0.1);
      expect(time / fights, lines.join('; ')).toBeLessThan(9 * 60);
      expect(stalls, lines.join('; ')).toBeLessThanOrEqual(fights * 0.1);
    }
    console.info(`[AI] ${lines.join('; ')}`);
  }, 300_000);
});
