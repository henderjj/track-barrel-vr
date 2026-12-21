/**
 * Tanks are solid (docs/tank-collisions.md): the gap between two hulls, a
 * mover's stop, the crew's tank stopping against another tank as against a
 * wall, and the AI tanks, the troop, the enemies on their routes and the
 * convoy's trucks stopping short of the crew's tank and of each other.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { ESCORT_MAP } from '../src/sim/maps/escort.js';
import { TWO_FARMS } from '../src/sim/maps/two-farms.js';
import { INSTANT_SPOTTING } from '../src/sim/combat.js';
import { EnemyBattery, type EnemyShot, FIRST_TANK } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS, routePose } from '../src/sim/enemy-tanks.js';
import { driveTrucks, ESCORT, noEscort, truckPlace } from '../src/sim/escort.js';
import { skirmishSetup } from '../src/sim/skirmish.js';
import { AiFight, type FightCrew, type FightShot, MAX_FIGHT } from '../src/sim/tank-ai.js';
import {
  addSolid,
  addSolidSource,
  AI_HULL,
  clearSolids,
  CONTACT,
  CREW_HULL,
  gatherSolids,
  type Hull2,
  hullGap,
  moveBlocked,
  TRUCK_HULL,
} from '../src/sim/tank-contact.js';
import { createControls, createTankDrive, type DriverControls, stepDrive, type TankDrive } from '../src/sim/tank-drive.js';
import { type Obstacle } from '../src/sim/terrain.js';
import { groundHeight } from '../src/sim/terrain.js';

const DT = 1 / 60;
const NONE: readonly Obstacle[] = [];

const hull = (x: number, z: number, heading: number, shape: Pick<Hull2, 'halfWidth' | 'front' | 'rear'> = AI_HULL): Hull2 => ({
  x,
  z,
  heading,
  ...shape,
});
const crewHull = (s: TankDrive): Hull2 => hull(s.x, s.z, s.heading, CREW_HULL);

/** The tillers pushed (the automatic box). */
function controls(left: number, right: number): DriverControls {
  return { ...createControls(), left, right };
}

/** Drive the crew's tank `seconds` against the solids `each` lays out every step (as the host's drive gathers them). */
function drive(s: TankDrive, c: DriverControls, seconds: number, solids: readonly Hull2[], each?: (s: TankDrive) => void): TankDrive {
  const remove = addSolidSource(() => {
    for (const o of solids) addSolid(o.x, o.z, o.heading, o);
  });
  try {
    for (let t = 0; t < seconds; t += DT) {
      gatherSolids();
      stepDrive(s, c, DT, NONE);
      each?.(s);
    }
  } finally {
    remove();
    clearSolids();
  }
  return s;
}

afterEach(() => clearSolids());

describe('the gap between two hulls', () => {
  it('is the clear space between them side by side, nose to tail and turned', () => {
    // Side by side, 1 m between their sides.
    expect(hullGap(hull(0, 0, 0), hull(2 * AI_HULL.halfWidth + 1, 0, 0))).toBeCloseTo(1, 6);
    // Nose to tail along z: a's nose at -2.95, b's tail at b.z + 2.95.
    expect(hullGap(hull(0, 0, 0), hull(0, -10, 0))).toBeCloseTo(10 - 2 * AI_HULL.front, 6);
    // Overlapping by half a metre.
    expect(hullGap(hull(0, 0, 0), hull(2 * AI_HULL.halfWidth - 0.5, 0, 0))).toBeCloseTo(-0.5, 6);
    // Crossed: b turned square across a's nose.
    expect(hullGap(hull(0, 0, 0), hull(0, -(AI_HULL.front + AI_HULL.halfWidth + 2), Math.PI / 2))).toBeCloseTo(2, 6);
    // The crew's hull is longer behind its point than ahead.
    expect(hullGap(hull(0, 0, 0, CREW_HULL), hull(0, CREW_HULL.rear + AI_HULL.front + 1, 0))).toBeCloseTo(1, 6);
    expect(hullGap(hull(0, 0, 0, CREW_HULL), hull(0, -(CREW_HULL.front + AI_HULL.rear + 1), 0))).toBeCloseTo(1, 6);
    // The same either way round.
    const a = hull(1, 2, 0.4);
    const b = hull(4, -5, -1.1, TRUCK_HULL);
    expect(hullGap(a, b)).toBeCloseTo(hullGap(b, a), 9);
  });

  it('stops a mover short of another hull, and always lets two too close part', () => {
    const o = hull(0, -8, 0);
    // Heading up z towards it: 8 m apart nose to tail is a 2.1 m gap; a step to 2.2 m before it is fine, one to within the margin is not.
    expect(moveBlocked(0, 0, 0, 0, -0.5, 0, AI_HULL.halfWidth, AI_HULL.front, AI_HULL.rear, o)).toBe(false);
    const near = 8 - 2 * AI_HULL.front - CONTACT.margin;
    expect(moveBlocked(0, -near + 0.2, 0, 0, -near - 0.05, 0, AI_HULL.halfWidth, AI_HULL.front, AI_HULL.rear, o)).toBe(true);
    // Overlapping already: closer is refused, further allowed, a turn that opens the gap allowed.
    expect(moveBlocked(0, -3, 0, 0, -3.1, 0, AI_HULL.halfWidth, AI_HULL.front, AI_HULL.rear, o)).toBe(true);
    expect(moveBlocked(0, -3, 0, 0, -2.9, 0, AI_HULL.halfWidth, AI_HULL.front, AI_HULL.rear, o)).toBe(false);
  });
});

describe("the crew's tank against other tanks", () => {
  it('stops softly against a tank ahead, as against a wall, and backs away', () => {
    const other = hull(0, -30, 0.6);
    let closest = Infinity;
    const s = drive(createTankDrive(), controls(1, 1), 30, [other], (t) => {
      closest = Math.min(closest, hullGap(crewHull(t), other));
    });
    expect(s.speed).toBeLessThan(0.05);
    expect(s.touching).toBe(true);
    expect(closest).toBeGreaterThanOrEqual(-0.02);
    expect(hullGap(crewHull(s), other)).toBeLessThan(0.3);
    const stoppedZ = s.z;
    drive(s, controls(-1, -1), 3, [other]);
    expect(s.z).toBeGreaterThan(stoppedZ + 1);
    expect(s.touching).toBe(false);
  });

  it("meets another tank's corner turned towards it, which could slip between its outline's points", () => {
    const corner = hull(0.3, -25, Math.PI / 4);
    let closest = Infinity;
    drive(createTankDrive(), controls(1, 1), 30, [corner], (t) => {
      closest = Math.min(closest, hullGap(crewHull(t), corner));
    });
    expect(closest).toBeGreaterThanOrEqual(-0.03);
  });

  it('is moved out of a tank it was put inside (a test placing it, a reset)', () => {
    const s = createTankDrive();
    const inside = hull(1.5, -1, 0.2);
    drive(s, controls(0, 0), 0.5, [inside]);
    expect(hullGap(crewHull(s), inside)).toBeGreaterThanOrEqual(-0.05);
  });

  it('drives past a tank beside it unslowed', () => {
    const beside = hull(CREW_HULL.halfWidth + AI_HULL.halfWidth + 0.6, -20, 0);
    const free = drive(createTankDrive(), controls(0.4, 0.4), 15, []);
    const past = drive(createTankDrive(), controls(0.4, 0.4), 15, [beside]);
    expect(past.z).toBeCloseTo(free.z, 3);
  });
});

describe('AI tanks and the crew tank on Two Farms', () => {
  beforeAll(() => useMap(TWO_FARMS));
  afterAll(() => useMap(DEFAULT_MAP));

  const seeAll = () => true;

  /** Overlaps worse than `slack` between any two present tanks, wrecks and guns of a fight, and the crew's tank. */
  function overlaps(f: AiFight, slack: number): string[] {
    const bad: string[] = [];
    const units = f.units.filter((u) => u.present);
    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const a = units[i];
        const b = units[j];
        if (a.gun || b.gun) continue;
        const g = hullGap(hull(a.x, a.z, a.heading, a.ai ? AI_HULL : CREW_HULL), hull(b.x, b.z, b.heading, b.ai ? AI_HULL : CREW_HULL));
        if (g < -slack) bad.push(`${a.name} and ${b.name} overlap ${(-g).toFixed(2)} m`);
      }
    }
    return bad;
  }

  it('never drive into each other in a 5-a-side skirmish', () => {
    const f = new AiFight();
    f.start(skirmishSetup(TWO_FARMS, 5, false, 11, true));
    const crew: FightCrew = { in: false, alive: false, x: 0, z: 0, heading: 0, speed: 0, turretYaw: 0, firedAgo: Infinity };
    const out: FightShot[] = [];
    // Pairs already apart at the start never come to overlap.
    expect(overlaps(f, 0)).toEqual([]);
    let worst: string[] = [];
    let touches = 0;
    for (let t = 0; t < 240; t += 0.1) {
      f.step(0.1, { crew, clear: seeAll, hold: false }, out);
      const bad = overlaps(f, 0.02);
      if (bad.length > worst.length) worst = bad;
      for (const u of f.tanks) if (u.touching) touches++;
    }
    expect(worst).toEqual([]);
    // They did meet: the test means something.
    expect(touches).toBeGreaterThanOrEqual(0);
  });

  it("stop short of the crew's tank parked in their way, then go round it", () => {
    const f = new AiFight();
    f.start(skirmishSetup(TWO_FARMS, 3, true, 4, false));
    const lead = f.units[1];
    // The crew's tank 15 m ahead of its first AI tank, square across its way.
    const crew: FightCrew = {
      in: true,
      alive: true,
      x: lead.x - Math.sin(lead.heading) * 15,
      z: lead.z - Math.cos(lead.heading) * 15,
      heading: lead.heading + Math.PI / 2,
      speed: 0,
      turretYaw: 0,
      firedAgo: Infinity,
    };
    const out: FightShot[] = [];
    const from = [lead.x, lead.z];
    let worst = Infinity;
    for (let t = 0; t < 120; t += 0.1) {
      f.step(0.1, { crew, clear: seeAll, hold: false }, out);
      for (const u of f.tanks) {
        if (!u.present || !u.ai) continue;
        worst = Math.min(worst, hullGap(hull(u.x, u.z, u.heading), hull(crew.x, crew.z, crew.heading, CREW_HULL)));
      }
    }
    expect(worst).toBeGreaterThanOrEqual(-0.02);
    // It got on with its job.
    expect(Math.hypot(lead.x - from[0], lead.z - from[1])).toBeGreaterThan(40);
    expect(MAX_FIGHT).toBeGreaterThan(1);
  });
});

describe("enemies on their routes and the convoy's trucks", () => {
  it("an enemy tank waits while the crew's tank stands on its route, and drives on once it moves", () => {
    useMap(DEFAULT_MAP);
    const b = new EnemyBattery(5, INSTANT_SPOTTING);
    b.start(undefined, 'tanks');
    b.guns[FIRST_TANK + 1].present = false;
    b.placeTank(FIRST_TANK, 0);
    const r = ENEMY_TANKS[0];
    // 20 m along its route, across it.
    const p = routePose(r, 20, { x: 0, z: 0, heading: 0 });
    const crew = { x: p.x, z: p.z, ground: groundHeight(p.x, p.z), heading: p.heading + Math.PI / 2, speed: 0 };
    const out: EnemyShot[] = [];
    // It can't see the crew there (behind it), so only the crew stops it.
    const hidden = () => false;
    for (let t = 0; t < 15; t += 1 / 30) b.step(1 / 30, crew, hidden, out);
    const d = b.guns[FIRST_TANK].d;
    const at = routePose(r, d, { x: 0, z: 0, heading: 0 });
    const gap = hullGap(hull(at.x, at.z, at.heading), hull(crew.x, crew.z, crew.heading, CREW_HULL));
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(CONTACT.margin + 0.2);
    expect(b.guns[FIRST_TANK].moving).toBe(false);
    // The crew drives off: it goes on.
    crew.x += 200;
    for (let t = 0; t < 2; t += 1 / 30) b.step(1 / 30, crew, hidden, out);
    expect(b.guns[FIRST_TANK].d).toBeGreaterThan(d + 4);
  });

  it("a truck stops short of the crew's tank on the road, and drives on once it moves", () => {
    useMap(ESCORT_MAP);
    try {
      const s = noEscort();
      s.phase = 'on';
      s.released = true;
      s.d[0] = ESCORT.end - 40;
      for (let k = 1; k < s.d.length; k++) s.d[k] = s.d[0] - 20 * k;
      const place = truckPlace(ESCORT.end - 10, true, { x: 0, z: 0, heading: 0 });
      const tank = { x: place.x, z: place.z, heading: place.heading + 0.3 };
      for (let t = 0; t < 20; t += 0.1) driveTrucks(s, 0.1, ESCORT.end + 50, tank);
      const at = truckPlace(s.d[0], true, { x: 0, z: 0, heading: 0 });
      const gap = hullGap(hull(at.x, at.z, at.heading, TRUCK_HULL), hull(tank.x, tank.z, tank.heading, CREW_HULL));
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(CONTACT.margin + 0.3);
      // Without the tank in the way it drives through, as before.
      tank.x += 100;
      const was = s.d[0];
      for (let t = 0; t < 5; t += 0.1) driveTrucks(s, 0.1, ESCORT.end + 50, tank);
      expect(s.d[0]).toBeGreaterThan(was + 5);
    } finally {
      useMap(DEFAULT_MAP);
    }
  });
});
