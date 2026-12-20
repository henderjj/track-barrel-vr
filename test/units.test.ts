import { describe, expect, it } from 'vitest';
import { SCENARIO } from '../src/sim/combat.js';
import { applyHit, freshDamage, resolveDamage } from '../src/sim/damage.js';
import { ENEMY_GUNS, EnemyBattery, type EnemyShot, FIRST_TANK, type TankTarget } from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS } from '../src/sim/enemy-tanks.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';
import { PacketType } from '../src/net/pose-codec.js';
import { createUnitsFrame, decodeUnits, encodeUnits, UnitFlag, unitsKind, UNITS_MAX_BYTES } from '../src/net/units-codec.js';
import {
  ALLY,
  ALLY_NAMES,
  allyBlocked,
  type CrewTank,
  parseTroop,
  parseUnitShot,
  Troop,
  type TroopContext,
  troopLine,
  troopShared,
  UNIT_WORK,
  type UnitShot,
  WEDGE,
  wedgePlace,
} from '../src/sim/units.js';

const seeAll = () => true;

function crewAt(x: number, z: number, heading = 0, speed = 0): CrewTank {
  return { x, z, heading, speed };
}

function context(battery: EnemyBattery, crew: CrewTank, hold = false): TroopContext {
  return { battery, crew, clear: seeAll, hold };
}

/** Step a troop `seconds`, every shot it fired. */
function run(t: Troop, ctx: TroopContext, seconds: number, dt = 1 / 30, each?: () => void): UnitShot[] {
  const all: UnitShot[] = [];
  const out: UnitShot[] = [];
  for (let s = 0; s < seconds; s += dt) {
    t.step(dt, ctx, out);
    all.push(...out);
    each?.();
  }
  return all;
}

/** The nearest house, wall or rock to (x, z), m (negative inside). */
function clearance(x: number, z: number): number {
  const n: [number, number] = [0, 0];
  let d = Infinity;
  for (const o of OBSTACLES) d = Math.min(d, obstacleDistance(o, x, z, n));
  return d;
}

describe("the troop's wedge (F5.19)", () => {
  it("puts Baker left and Charlie right behind the crew's tank, turning with it", () => {
    const at: [number, number] = [0, 0];
    expect(wedgePlace(0, crewAt(0, 0), at)).toEqual([-30, 25]);
    expect(wedgePlace(1, crewAt(0, 0), at)).toEqual([30, 25]);
    // Facing east (heading −π/2 faces +x): behind is −x, left is −z.
    const east = wedgePlace(0, crewAt(100, 50, -Math.PI / 2), at);
    expect(east[0]).toBeCloseTo(75, 6);
    expect(east[1]).toBeCloseTo(20, 6);
    expect(ALLY_NAMES.slice(0, 2)).toEqual(['Baker', 'Charlie']);
    // Places wider apart than the allies keep from each other and the crew.
    for (let a = 0; a < WEDGE.length; a++) {
      expect(Math.hypot(...WEDGE[a])).toBeGreaterThan(ALLY.keepApart);
      for (let b = a + 1; b < WEDGE.length; b++)
        expect(Math.hypot(WEDGE[a][0] - WEDGE[b][0], WEDGE[a][1] - WEDGE[b][1])).toBeGreaterThan(ALLY.keepApart);
    }
  });

  it("starts the troop on open ground behind the range's start, and at Contact", () => {
    const at: [number, number] = [0, 0];
    for (const crew of [crewAt(0, 0), crewAt(0, ENEMY_GUNS[0].meetZ)]) {
      for (let k = 0; k < 2; k++) {
        wedgePlace(k, crew, at);
        expect(allyBlocked(at[0], at[1]), `${ALLY_NAMES[k]} at ${at}`).toBe(false);
      }
    }
  });

  it('follows the crew up the lane in its wedge, round the walls, keeping apart and out of everything', () => {
    const b = new EnemyBattery(1);
    const t = new Troop(1);
    const crew = crewAt(0, 0);
    t.start(2, crew, 1);
    const ctx = context(b, crew);
    let nearest = Infinity;
    let apart = Infinity;
    // The crew drives up the lane at 5 m/s for 80 s (400 m), then halts for 20 s.
    run(t, ctx, 100, 1 / 20, () => {
      crew.speed = crew.z > -400 ? 5 : 0;
      crew.z -= crew.speed / 20;
      for (let k = 0; k < 2; k++) {
        const u = t.units[k];
        nearest = Math.min(nearest, clearance(u.x, u.z));
        apart = Math.min(apart, Math.hypot(u.x - crew.x, u.z - crew.z), Math.hypot(u.x - t.units[1 - k].x, u.z - t.units[1 - k].z));
      }
    });
    const at: [number, number] = [0, 0];
    for (let k = 0; k < 2; k++) {
      wedgePlace(k, crew, at);
      const u = t.units[k];
      expect(Math.hypot(u.x - at[0], u.z - at[1]), `${u.name} off its place`).toBeLessThan(12);
      expect(u.speed).toBeLessThan(0.5);
    }
    // Never inside a house, wall or rock (an ally's hull is 1.3 m from its middle to its side).
    expect(nearest).toBeGreaterThan(1.5);
    expect(apart).toBeGreaterThan(15);
  });

  it('swings round with the crew when it turns, and never gets stuck', () => {
    const b = new EnemyBattery(1);
    const t = new Troop(1);
    // 150 m up the lane, the crew turns east over 10 s and drives 200 m.
    const crew = crewAt(0, -150);
    t.start(2, crew, 1);
    let nearest = Infinity;
    run(t, context(b, crew), 90, 1 / 20, () => {
      crew.heading = Math.max(-Math.PI / 2, crew.heading - Math.PI / 2 / 10 / 20);
      crew.speed = crew.x < 200 ? 4 : 0;
      crew.x -= (Math.sin(crew.heading) * crew.speed) / 20;
      crew.z -= (Math.cos(crew.heading) * crew.speed) / 20;
      for (let k = 0; k < 2; k++) nearest = Math.min(nearest, clearance(t.units[k].x, t.units[k].z));
    });
    const at: [number, number] = [0, 0];
    for (let k = 0; k < 2; k++) {
      wedgePlace(k, crew, at);
      expect(Math.hypot(t.units[k].x - at[0], t.units[k].z - at[1]), `${t.units[k].name} off its place`).toBeLessThan(15);
    }
    expect(nearest).toBeGreaterThan(1.5);
  });
});

describe("the troop's fight (F5.19)", () => {
  /** The Contact shortcut: the guns in, the crew where gun A first sees the lane, the troop behind it with gun A spotted. */
  function contact(seed = 3): { b: EnemyBattery; t: Troop; crew: CrewTank } {
    const b = new EnemyBattery(seed);
    b.start(seed, 'guns');
    const crew = crewAt(0, ENEMY_GUNS[0].meetZ);
    const t = new Troop(seed);
    t.start(2, crew, seed);
    t.spotNow(0);
    return { b, t, crew };
  }

  it('lays on and fires at gun A from Contact within a few seconds of seeing it, and never spends more than its sight lines a step', () => {
    const { b, t, crew } = contact();
    let most = 0;
    const shots = run(t, context(b, crew), 20, 1 / 30, () => {
      most = Math.max(most, t.linesLast);
    });
    const atA = shots.filter((s) => s.side === 'ally' && s.at === 0);
    expect(atA.length).toBeGreaterThan(0);
    expect(atA[0].range).toBeGreaterThan(150);
    expect(most).toBeLessThanOrEqual(UNIT_WORK.lines);
    // A shot halts the ally that fired it, turret on the gun.
    const u = t.units[atA[0].by];
    expect(Math.abs(u.speed)).toBeLessThan(0.5);
  });

  it('holds its fire while told to', () => {
    const { b, t, crew } = contact();
    const shots = run(t, context(b, crew, true), 20);
    expect(shots.length).toBe(0);
  });

  it('knocks guns out over a fight, crediting the ally that fired', () => {
    let kills = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { b, t, crew } = contact(seed);
      run(t, context(b, crew), 90, 1 / 10);
      kills += t.kills();
      const credited = t.units.reduce((n, u) => n + u.kills, 0);
      expect(credited).toBe(t.kills());
      expect(b.alive('guns')).toBe(3 - t.kills());
    }
    expect(kills).toBeGreaterThan(3);
  });

  it('is fought back: a gun with only an ally in sight lays on it, fires and can knock it out; a tank halts for it', () => {
    // The crew's tank at the start, where no gun sees it; Baker alone up the lane in gun A's sight.
    let foeShots = 0;
    let lost = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const b = new EnemyBattery(seed);
      b.start(seed, 'guns');
      const crew = crewAt(0, 0);
      const t = new Troop(seed);
      t.start(1, crew, seed);
      const u = t.units[0];
      u.x = 0;
      u.z = -150;
      // Held in place: not following the crew back.
      u.immobile = true;
      const shots = run(t, context(b, crew), 120, 1 / 10);
      foeShots += shots.filter((s) => s.side === 'enemy').length;
      if (!u.alive) lost++;
      expect(b.shotsFired).toBe(0);
    }
    expect(foeShots).toBeGreaterThan(10);
    expect(lost).toBeGreaterThan(0);

    // Tank A halts while it has Baker, and drives on once it is lost.
    const b = new EnemyBattery(5);
    b.start(5, 'tanks');
    const route = ENEMY_TANKS[0];
    b.placeTank(FIRST_TANK, route.meetD);
    const crew = crewAt(0, 0);
    const t = new Troop(5);
    t.start(1, crew, 5);
    const u = t.units[0];
    u.x = 0;
    u.z = route.meetZ;
    u.immobile = true;
    const tank: TankTarget = { x: 0, ground: groundHeight(0, 0), z: 0, heading: 0, speed: 0 };
    const out: EnemyShot[] = [];
    const unitOut: UnitShot[] = [];
    let halted = false;
    for (let s = 0; s < 40 && !halted; s += 0.1) {
      b.step(0.1, tank, seeAll, out);
      t.step(0.1, context(b, crew), unitOut);
      halted = b.guns[FIRST_TANK].engaged && !b.guns[FIRST_TANK].moving;
    }
    expect(halted).toBe(true);
    t.stop();
    expect(b.guns[FIRST_TANK].engaged).toBe(false);
  });

  it("rolls an ally's shot as the battery's spread: better aimed with each shot, a far tank's front sometimes turning it", () => {
    const { b, t } = contact(11);
    const firsts: UnitShot[] = [];
    const laters: UnitShot[] = [];
    for (let n = 0; n < 400; n++) {
      t.units[0].shots = 0;
      firsts.push(t.allyFire(0, 0, b));
      t.units[0].shots = 5;
      laters.push(t.allyFire(0, 0, b));
    }
    const rate = (list: UnitShot[]) => list.filter((s) => s.hit).length / list.length;
    expect(rate(laters)).toBeGreaterThan(rate(firsts));
    expect(rate(firsts)).toBeGreaterThan(0.02);
    for (const s of [...firsts, ...laters]) expect(s.hit ? s.result === 'out' : s.result === 'miss').toBe(true);

    // Tank A head-on at 500 m+: some hits bounce off its front.
    const b2 = new EnemyBattery(2);
    b2.start(2, 'tanks');
    const t2 = new Troop(2);
    const crew = crewAt(0, 0);
    t2.start(1, crew, 2);
    // Tank A on its way back east along z −380 (heading −π/2 faces +x), at x 150: an ally 430 m off ahead of it sees its front.
    b2.placeTank(FIRST_TANK, 200);
    const u = t2.units[0];
    u.x = 530;
    u.z = -180;
    let bounced = 0;
    let out = 0;
    for (let n = 0; n < 600; n++) {
      u.shots = 9;
      const s = t2.allyFire(0, FIRST_TANK, b2);
      if (s.result === 'bounce') bounced++;
      if (s.result === 'out') out++;
    }
    expect(bounced).toBeGreaterThan(0);
    expect(out).toBeGreaterThan(0);
  });

  it("takes an enemy's hit through the crew's damage model: through the armour knocks it out, the running gear breaks a track", () => {
    const results = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const b = new EnemyBattery(seed);
      b.start(seed, 'guns');
      const t = new Troop(seed);
      t.start(1, crewAt(0, 0), seed);
      t.units[0].x = 0;
      t.units[0].z = -150;
      for (let n = 0; n < 6; n++) results.add(t.foeFire(0, 0, b).result);
    }
    expect([...results].sort()).toEqual(['bounce', 'miss', 'out', 'tracked']);
  });

  it('stops cleanly: nothing out, every enemy let go', () => {
    const { b, t, crew } = contact();
    run(t, context(b, crew), 5);
    t.stop();
    expect(t.on).toBe(false);
    expect(b.guns.every((g) => !g.engaged)).toBe(true);
    expect(run(t, context(b, crew), 1).length).toBe(0);
  });
});

describe('sharing the troop (F5.19)', () => {
  it('round-trips the units packet: places in tenths of a metre, angles, flags; a short packet is refused', () => {
    const f = createUnitsFrame();
    f.count = 3;
    const places = [
      [-399.94, 12.3, 3.1, -0.4],
      [250.06, -3270.1, -3.1, 1.2],
      [0, 0, 0, 0],
    ];
    places.forEach(([x, z, h, tu], k) => {
      f.id[k] = k;
      f.flags[k] = k === 1 ? UnitFlag.Alive | UnitFlag.Moving : UnitFlag.Immobile;
      f.x[k] = x;
      f.z[k] = z;
      f.heading[k] = h;
      f.turret[k] = tu;
    });
    const buffer = new ArrayBuffer(UNITS_MAX_BYTES);
    const length = encodeUnits(buffer, 513, 123456, f);
    expect(length).toBe(8 + 3 * 10);
    const view = new DataView(buffer, 0, length);
    expect(view.getUint8(0)).toBe(PacketType.Units);
    const back = createUnitsFrame();
    const header = { seq: 0, timeMs: 0 };
    expect(decodeUnits(view, header, back)).toBe(true);
    expect(header).toEqual({ seq: 513, timeMs: 123456 });
    expect(back.count).toBe(3);
    for (let k = 0; k < 3; k++) {
      expect(back.id[k]).toBe(k);
      expect(back.flags[k]).toBe(f.flags[k]);
      expect(Math.abs(back.x[k] - f.x[k])).toBeLessThan(0.051);
      expect(Math.abs(back.z[k] - f.z[k])).toBeLessThan(0.051);
      expect(Math.abs(back.heading[k] - f.heading[k])).toBeLessThan(1e-3);
      expect(Math.abs(back.turret[k] - f.turret[k])).toBeLessThan(1e-3);
    }
    expect(decodeUnits(new DataView(buffer, 0, length - 1), header, back)).toBe(false);
    expect(decodeUnits(new DataView(new ArrayBuffer(4)), header, back)).toBe(false);
  });

  it('blends two packets for the guest, the short way round for angles, and jumps across a wrap', () => {
    const a = createUnitsFrame();
    const b = createUnitsFrame();
    a.count = b.count = 2;
    a.id[0] = b.id[0] = 0;
    a.id[1] = b.id[1] = 1;
    a.x[0] = 10;
    b.x[0] = 12;
    a.heading[0] = 3.1;
    b.heading[0] = -3.1;
    a.x[1] = 399;
    b.x[1] = -399;
    const out = unitsKind.lerp(a, b, 0.5, createUnitsFrame());
    expect(out.x[0]).toBeCloseTo(11, 5);
    expect(Math.abs(Math.abs(out.heading[0]) - Math.PI)).toBeLessThan(0.01);
    expect(out.x[1]).toBe(-399);
  });

  it('reads the roster and the shots back, a broken message as nothing', () => {
    const b = new EnemyBattery(1);
    b.start(1);
    const t = new Troop(1);
    t.start(2, crewAt(0, 0), 1, 'veteran');
    const s = troopShared(t);
    expect(parseTroop(JSON.parse(JSON.stringify({ t: 'units', ...s })))).toEqual(s);
    expect(parseTroop({ t: 'units' })).toBeNull();
    expect(troopLine(s)).toBe('Baker, Charlie. 2 of 2 in action, 0 enemies knocked out by the troop. Veteran crews');
    const shot = t.allyFire(0, 0, b);
    expect(parseUnitShot(JSON.parse(JSON.stringify({ t: 'unit-shot', ...shot })))).toEqual(shot);
    expect(parseUnitShot({ ...shot, side: 'ally', by: 7 })).toBeNull();
    expect(parseUnitShot({ ...shot, result: 'boom' })).toBeNull();
  });
});

describe('Advance to contact with and without a troop: the headless simulation (F5.19)', () => {
  /**
   * The crew drives straight up the lane at 3 m/s and never fires: what the
   * allies change. The guns, then the tanks past halfway (as the scenario);
   * won at the 500 m board, lost knocked out (3 through).
   */
  function advance(seed: number, allies: number): { won: boolean; time: number; troopKills: number; lost: number } {
    const b = new EnemyBattery(seed);
    b.start(seed, 'guns');
    const crew = crewAt(0, 0);
    const t = new Troop(seed + 1);
    if (allies > 0) t.start(allies, crew, seed + 1);
    const damage = freshDamage();
    const random = (() => {
      let a = seed * 7 + 3;
      return () => (a = (a * 16807) % 2147483647) / 2147483647;
    })();
    const tank: TankTarget = { x: 0, ground: 0, z: 0, heading: 0, speed: 3 };
    const out: EnemyShot[] = [];
    const unitOut: UnitShot[] = [];
    let tanksIn = false;
    const dt = 0.1;
    let time = 0;
    for (; time < 400; time += dt) {
      crew.speed = 3;
      crew.z -= 3 * dt;
      tank.z = crew.z;
      tank.ground = groundHeight(0, crew.z);
      b.step(dt, tank, seeAll, out);
      for (const shot of out) {
        t.enemyFired(shot.gun, 9);
        if (shot.hit)
          applyHit(
            damage,
            resolveDamage(shot.from, shot.to, shot.range, { x: 0, z: crew.z, ground: tank.ground, heading: 0, turretYaw: 0 }, random),
          );
      }
      if (allies > 0) t.step(dt, context(b, crew), unitOut);
      const gunsOut = 3 - b.alive('guns');
      if (!tanksIn && (crew.z <= SCENARIO.tanksAtZ || gunsOut >= SCENARIO.tanksAfterGuns)) {
        tanksIn = true;
        b.start(undefined, 'tanks');
      }
      if (damage.out) return { won: false, time, troopKills: t.kills(), lost: t.lost() };
      if (crew.z <= SCENARIO.objectiveZ) return { won: true, time, troopKills: t.kills(), lost: t.lost() };
    }
    return { won: false, time, troopKills: t.kills(), lost: t.lost() };
  }

  it('helps: the troop knocks enemies out and the crew gets through more often', () => {
    const seeds = 16;
    let aloneWins = 0;
    let troopWins = 0;
    let kills = 0;
    let lost = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      if (advance(seed, 0).won) aloneWins++;
      const r = advance(seed, 2);
      if (r.won) troopWins++;
      kills += r.troopKills;
      lost += r.lost;
    }
    console.info(
      `[units sim] ${seeds} runs straight up the lane, never firing: alone won ${aloneWins}; with two allies won ${troopWins}, the troop knocked out ${(kills / seeds).toFixed(1)} enemies a run and lost ${(lost / seeds).toFixed(1)} of 2`,
    );
    expect(kills / seeds).toBeGreaterThan(0.5);
    expect(troopWins).toBeGreaterThanOrEqual(aloneWins);
  });
});
