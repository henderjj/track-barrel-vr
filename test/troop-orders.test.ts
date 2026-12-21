/**
 * The commander's orders to the AI allies on the map case (F5.23,
 * docs/troop-orders.md): the order event, what each order sets on the tanks
 * it names, keeping a follower's place, the team brain honouring Attack and
 * Defend, the order strip's tabs, the map's report, rubbing out the
 * driver's goal; and, headless, allies on Two Farms driving to a spot
 * ordered and following the crew's tank.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS } from '../src/sim/maps/two-farms.js';
import { CaptureTheFlag, defaultCtfSettings, flagHomes } from '../src/sim/ctf.js';
import { AiFight, type FightCrew, type FightShot } from '../src/sim/tank-ai.js';
import {
  buildReport,
  followPlace,
  giveOrder,
  keepOrders,
  ORDER_WHATS,
  ORDERS,
  type Orderable,
  parseReport,
  parseTroopOrder,
  type ReportTank,
  STRIP,
  stripTab,
  tapTab,
  whoChoices,
} from '../src/sim/troop-orders.js';
import { rubsOutGoal } from '../src/sim/navigator.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => useMap(DEFAULT_MAP));

const [OUR_FLAG] = flagHomes(TWO_FARMS);
const POSITIONS = TWO_FARMS.positions ?? [];
const CREW = { x: 0, z: 0, heading: 0 };

function tank(id: number, over: Partial<Orderable> = {}): Orderable {
  return { id, team: 0, ai: true, present: true, alive: true, x: 0, z: 0, slot: id - 1, order: null, told: null, orderWhat: null, ...over };
}

function crewOf(x: number, z: number, heading: number, speed = 0): FightCrew {
  return { in: true, alive: true, x, z, heading, speed, turretYaw: 0, firedAgo: Infinity };
}

describe('the order event (troop-order)', () => {
  it('reads a good order and refuses a bad one', () => {
    expect(parseTroopOrder({ t: 'troop-order', who: -1, what: 'go', x: 100, z: -300 })).toEqual({ who: -1, what: 'go', x: 100, z: -300 });
    expect(parseTroopOrder({ who: 2, what: 'defend' })).toEqual({ who: 2, what: 'defend', x: 0, z: 0 });
    expect(parseTroopOrder({ who: 0, what: 'go', x: 0, z: 0 })).toBeNull();
    expect(parseTroopOrder({ who: 5, what: 'go', x: 0, z: 0 })).toBeNull();
    expect(parseTroopOrder({ who: 1, what: 'dance', x: 0, z: 0 })).toBeNull();
    expect(parseTroopOrder({ who: 1, what: 'go', x: 1e6, z: 0 })).toBeNull();
    expect(parseTroopOrder(null)).toBeNull();
  });
});

describe('giving an order', () => {
  it('goes only to the allies it names, alive and AI', () => {
    const tanks = [tank(0, { ai: false }), tank(1), tank(2, { alive: false }), tank(3), tank(5, { team: 1 })];
    expect(giveOrder(tanks, { who: -1, what: 'defend', x: 0, z: 0 }, POSITIONS, CREW, OUR_FLAG)).toEqual([1, 3]);
    expect(giveOrder(tanks, { who: 3, what: 'attack', x: 0, z: 0 }, POSITIONS, CREW, OUR_FLAG)).toEqual([3]);
    expect(tanks[1].told).toBe('defend');
    expect(tanks[3].told).toBe('attack');
    expect(tanks[0].told).toBeNull();
    expect(tanks[4].told).toBeNull();
    expect(giveOrder(tanks, { who: 2, what: 'go', x: 0, z: 0 }, POSITIONS, CREW, OUR_FLAG)).toEqual([]);
  });

  it('Go there: a hold job at the spot; each new order a new key', () => {
    const u = tank(1);
    giveOrder([u], { who: 1, what: 'go', x: 100, z: -300 }, POSITIONS, CREW, OUR_FLAG);
    expect(u.order).toMatchObject({ kind: 'hold', x: 100, z: -300 });
    expect(u.orderWhat).toBe('go');
    const key = u.order!.key;
    giveOrder([u], { who: 1, what: 'go', x: 120, z: -300 }, POSITIONS, CREW, OUR_FLAG);
    expect(u.order!.key).not.toBe(key);
  });

  it('Hold here: the map’s position nearest the spot within reach, facing its way; else the spot itself', () => {
    expect(POSITIONS.length).toBeGreaterThan(0);
    const p = POSITIONS[0];
    const u = tank(1);
    giveOrder([u], { who: 1, what: 'hold', x: p.x + 8, z: p.z - 6 }, POSITIONS, CREW, OUR_FLAG);
    expect(u.order).toMatchObject({ kind: 'hold', x: p.x, z: p.z, heading: p.heading, pos: 0 });
    // Far from every position: the spot, facing away from home.
    const far = { x: OUR_FLAG[0], z: OUR_FLAG[1] + 2000 };
    const nearest = Math.min(...POSITIONS.map((q) => Math.hypot(q.x - far.x, q.z - far.z)));
    expect(nearest).toBeGreaterThan(ORDERS.holdReach);
    giveOrder([u], { who: 1, what: 'hold', ...far }, POSITIONS, CREW, OUR_FLAG);
    expect(u.order).toMatchObject({ kind: 'hold', x: far.x, z: far.z, pos: -1 });
  });

  it('Follow me: a place behind the crew’s tank by slot; As you were clears every order', () => {
    const tanks = [tank(1), tank(2), tank(3)];
    giveOrder(tanks, { who: -1, what: 'follow', x: 0, z: 0 }, POSITIONS, CREW, OUR_FLAG);
    // Heading 0 is north (−z): behind is +z, the first two either side.
    expect(tanks[0].order).toMatchObject({ kind: 'follow', x: -ORDERS.followSide, z: ORDERS.followBack });
    expect(tanks[1].order).toMatchObject({ kind: 'follow', x: ORDERS.followSide, z: ORDERS.followBack });
    expect(tanks[2].order!.z).toBeCloseTo(ORDERS.followBack + ORDERS.followRow);
    giveOrder(tanks, { who: -1, what: 'free', x: 0, z: 0 }, POSITIONS, CREW, OUR_FLAG);
    for (const u of tanks) expect([u.order, u.told, u.orderWhat]).toEqual([null, null, null]);
  });
});

describe('keeping orders', () => {
  it('a follower’s place moves once the crew’s tank is well away; taking their flag or being knocked out ends an order', () => {
    const u = tank(1);
    giveOrder([u], { who: 1, what: 'follow', x: 0, z: 0 }, POSITIONS, CREW, OUR_FLAG);
    const key = u.order!.key;
    keepOrders([u], { x: 0, z: -10, heading: 0 });
    expect(u.order!.key).toBe(key);
    keepOrders([u], { x: 0, z: -50, heading: 0 });
    expect(u.order!.key).not.toBe(key);
    expect(u.order!.z).toBeCloseTo(-50 + ORDERS.followBack);
    u.carrying = true;
    keepOrders([u], CREW);
    expect(u.order).toBeNull();
    const v = tank(2);
    giveOrder([v], { who: 2, what: 'go', x: 50, z: 50 }, POSITIONS, CREW, OUR_FLAG);
    v.alive = false;
    keepOrders([v], CREW);
    expect([v.order, v.orderWhat]).toEqual([null, null]);
  });
});

describe('the team brain honours Attack and Defend (CTF on Two Farms)', () => {
  const start = () => {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 4 }, { crew: true, seed: 11 });
    return c;
  };
  const run = (c: CaptureTheFlag, s: number) => {
    const out: FightShot[] = [];
    const u = c.fight.units[0];
    const ctx = { crew: crewOf(u.x, u.z, u.heading), clear: () => true, hold: true };
    for (let t = 0; t < s; t += 0.1) c.step(0.1, ctx, out);
  };

  it('Defend: every ally told defends our flag', () => {
    const c = start();
    giveOrder(c.fight.units, { who: -1, what: 'defend', x: 0, z: 0 }, POSITIONS, c.fight.units[0], OUR_FLAG);
    run(c, 5);
    expect([1, 2, 3].map((i) => c.fight.units[i].job.kind)).toEqual(['defend', 'defend', 'defend']);
  });

  it('Attack: no ally told stays home to defend', () => {
    const c = start();
    giveOrder(c.fight.units, { who: -1, what: 'attack', x: 0, z: 0 }, POSITIONS, c.fight.units[0], OUR_FLAG);
    run(c, 5);
    for (const i of [1, 2, 3]) expect(c.fight.units[i].job.kind).not.toBe('defend');
  });

  it('an ordered ally keeps its order rather than a job, and is back on jobs after As you were', () => {
    const c = start();
    const u = c.fight.units[1];
    const p = POSITIONS.find((q) => Math.hypot(q.x - OUR_FLAG[0], q.z - OUR_FLAG[1]) < 400) ?? POSITIONS[0];
    giveOrder(c.fight.units, { who: 1, what: 'hold', x: p.x, z: p.z }, POSITIONS, c.fight.units[0], OUR_FLAG);
    run(c, 5);
    expect(u.order).not.toBeNull();
    giveOrder(c.fight.units, { who: 1, what: 'free', x: 0, z: 0 }, POSITIONS, c.fight.units[0], OUR_FLAG);
    run(c, 5);
    expect(u.order).toBeNull();
    expect(u.job.kind).not.toBe('none');
  });
});

describe('headless on Two Farms: allies carry out orders', () => {
  it('Go there: an ally drives to the spot and halts there', () => {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 3 }, { crew: true, seed: 5 });
    const u = c.fight.units[1];
    // A spot 250 m from where it starts, out towards the middle along our side.
    const spot = { x: u.x + (OUR_FLAG[0] > 0 ? -150 : 150), z: u.z + (OUR_FLAG[1] > 0 ? -200 : 200) };
    giveOrder(c.fight.units, { who: 1, what: 'go', ...spot }, POSITIONS, c.fight.units[0], OUR_FLAG);
    const out: FightShot[] = [];
    const crew = c.fight.units[0];
    const ctx = { crew: crewOf(crew.x, crew.z, crew.heading), clear: () => true, hold: true };
    let t = 0;
    for (; t < 180; t += 0.1) {
      c.step(0.1, ctx, out);
      if (Math.hypot(u.x - spot.x, u.z - spot.z) < 12 && u.speed < 0.5) break;
    }
    process.stderr.write(
      `[troop-orders] ally at the spot after ${t.toFixed(0)} s, ${Math.hypot(u.x - spot.x, u.z - spot.z).toFixed(0)} m off\n`,
    );
    expect(Math.hypot(u.x - spot.x, u.z - spot.z)).toBeLessThan(15);
  });

  it('Follow me: allies gather behind the crew’s tank where it halts', () => {
    const c = new CaptureTheFlag(new AiFight());
    c.start(TWO_FARMS, { ...defaultCtfSettings(), size: 3 }, { crew: true, seed: 5 });
    // The crew's tank on open ground on our side (a map position, facing out), as if it had driven there.
    const p =
      POSITIONS.filter((q) => q.team === 0 && q.kind !== 'hull-down').sort(
        (a, b) => Math.hypot(a.x - OUR_FLAG[0], a.z - OUR_FLAG[1]) - Math.hypot(b.x - OUR_FLAG[0], b.z - OUR_FLAG[1]),
      )[0] ?? POSITIONS[0];
    const pose = { x: p.x, z: p.z, heading: p.heading };
    const ctx = { crew: crewOf(pose.x, pose.z, pose.heading), clear: () => true, hold: true };
    const out: FightShot[] = [];
    c.step(0.1, ctx, out);
    giveOrder(c.fight.units, { who: -1, what: 'follow', x: 0, z: 0 }, POSITIONS, c.fight.units[0], OUR_FLAG);
    const place: [number, number] = [0, 0];
    const off = (i: number) => {
      const u = c.fight.units[i];
      followPlace(u.slot, pose, place);
      return Math.hypot(u.x - place[0], u.z - place[1]);
    };
    let t = 0;
    for (; t < 240; t += 0.1) {
      c.step(0.1, ctx, out);
      if (off(1) < 15 && off(2) < 15) break;
    }
    process.stderr.write(`[troop-orders] followers in place after ${t.toFixed(0)} s: ${off(1).toFixed(0)} m, ${off(2).toFixed(0)} m off\n`);
    expect(off(1)).toBeLessThan(15);
    expect(off(2)).toBeLessThan(15);
  });
});

describe('the order strip under the map case', () => {
  it('two rows of tabs: who above, what below', () => {
    const hw = STRIP.width / 2;
    expect(stripTab(-hw + 0.001, 0.01, 4)).toEqual({ row: 0, col: 0 });
    expect(stripTab(hw - 0.001, 0.01, 4)).toEqual({ row: 0, col: 3 });
    expect(stripTab(hw - 0.001, -0.01, 4)).toEqual({ row: 1, col: ORDER_WHATS.length - 1 });
    expect(stripTab(hw + 0.01, 0, 4)).toBeNull();
    expect(stripTab(0, STRIP.height, 4)).toBeNull();
    expect(whoChoices([{ id: 2, name: 'Baker' }]).map((c) => c.label)).toEqual(['Driver', 'All', 'Baker']);
  });

  it('a spot order waits for the map; one without a spot goes at once; the driver takes only Go, Hold and As you were', () => {
    let tabs = { who: 'driver' as const, what: 'go' as const } as Parameters<typeof tapTab>[0];
    let r = tapTab(tabs, 1, 'follow');
    expect(r.now).toBeNull();
    expect(r.tabs).toEqual(tabs);
    r = tapTab(tabs, 1, 'free');
    expect(r.now).toBe('free');
    r = tapTab(tabs, 0, 2);
    tabs = r.tabs;
    expect(tabs).toEqual({ who: 2, what: 'go' });
    r = tapTab(tabs, 1, 'hold');
    expect([r.tabs.what, r.now]).toEqual(['hold', null]);
    r = tapTab(r.tabs, 1, 'attack');
    expect([r.tabs.what, r.now]).toEqual(['hold', 'attack']);
  });
});

describe('the map’s report (troop-map)', () => {
  it('allies with their orders, the enemy known, rounded to 10 m, and back through the event', () => {
    const rt = (id: number, team: 0 | 1, over: Partial<ReportTank> = {}): ReportTank => ({
      ...tank(id, { team }),
      name: `T${id}`,
      ...over,
    });
    const a = rt(1, 0, { x: 103, z: -298 });
    giveOrder([a], { who: 1, what: 'go', x: 200, z: -404 }, POSITIONS, CREW, OUR_FLAG);
    const tanks = [
      rt(0, 0, { ai: false }),
      a,
      rt(2, 0, { alive: false }),
      rt(5, 1, { known: true, x: 51, z: 66 }),
      rt(6, 1, { known: false }),
    ];
    const r = buildReport(tanks);
    expect(r.allies).toEqual([{ id: 1, name: 'T1', x: 100, z: -300, what: 'go', ox: 200, oz: -400 }]);
    expect(r.enemies).toEqual([{ x: 50, z: 70 }]);
    expect(parseReport(JSON.parse(JSON.stringify({ t: 'troop-map', ...r })))).toEqual(r);
    expect(parseReport({ on: true })).toBeNull();
  });
});

describe('cancelling a direction: touching the goal again', () => {
  it('rubs out the goal within 15 m, unless a fix waits for its goal', () => {
    const goal = { x: 100, z: -300 };
    expect(rubsOutGoal({ fix: null }, goal, 110, -295)).toBe(true);
    expect(rubsOutGoal({ fix: null }, goal, 130, -300)).toBe(false);
    expect(rubsOutGoal({ fix: null }, null, 100, -300)).toBe(false);
    expect(rubsOutGoal({ fix: { x: 0, z: 0 } }, goal, 100, -300)).toBe(false);
  });
});
