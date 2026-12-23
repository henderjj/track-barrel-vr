/**
 * AI tank tactics (docs/tank-tactics.md): the sums an AI tank sizes up a
 * fight by (how much of a tank a gun sees, the chance a hit gets through),
 * nerve, and each tactic in a small fight on open ground on Two Farms:
 * front to the worst threat, pulling back under smoke when hit, a bold tank
 * standing, bait and flank, shoot and move, and better cover.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { smokeBlocks } from '../src/sim/ammo.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TWO_FARMS, TWO_FARMS_POSITIONS } from '../src/sim/maps/two-farms.js';
import type { MapPosition } from '../src/sim/maps/map-def.js';
import { skirmishBrief, skirmishSetup } from '../src/sim/skirmish.js';
import { AiFight, type FightContext, type FightShot, MAX_SIDE, parseFightShot, TANK_AI } from '../src/sim/tank-ai.js';
import {
  aspectOf,
  byNerve,
  killChance,
  nerveSpread,
  nerveWord,
  plateThrough,
  shownArea,
  TACTICS,
  tacticsSwitch,
  throughShare,
} from '../src/sim/tank-tactics.js';
import { headingTo } from '../src/sim/team-ai.js';
import { wrapAngle } from '../src/sim/turret.js';
import { allyBlocked } from '../src/sim/units.js';

beforeAll(() => useMap(TWO_FARMS));
afterAll(() => {
  useMap(DEFAULT_MAP);
  tacticsSwitch.on = true;
});

const DEG = Math.PI / 180;
const ctx: FightContext = {
  crew: { in: false, alive: false, x: 0, z: 0, heading: 0, speed: 0, turretYaw: 0, firedAgo: Infinity },
  clear: () => true,
  hold: false,
};

function run(f: AiFight, seconds: number, each?: () => void, c: FightContext = ctx): FightShot[] {
  const all: FightShot[] = [];
  const out: FightShot[] = [];
  for (let t = 0; t < seconds; t += 0.1) {
    f.step(0.1, c, out);
    all.push(...out);
    each?.();
  }
  return all;
}

/**
 * Open ground on Two Farms west of the village: nothing to drive into
 * within 50 m either side of x = -400 from z = -30 to 250, and under 8 m of
 * rise, so tanks there see each other whole at 200 m.
 */
const OPEN = { x: -400, z: 200 } as const;

/** A fight laid out by hand: team 0's and team 1's places (x, z, heading), nerves, no jobs (each team's home is where it stands, no positions). */
function laid(
  ours: (readonly [number, number, number])[],
  theirs: (readonly [number, number, number])[],
  nerves: [number[], number[]],
  positions: readonly MapPosition[] = [],
): AiFight {
  const f = new AiFight();
  f.start({
    sizes: [ours.length, theirs.length],
    crew: false,
    places: [ours, theirs],
    positions,
    homes: [
      [ours[0][0], ours[0][1]],
      [theirs[0][0], theirs[0][1]],
    ],
    seed: 5,
    nerves,
    // Nobody hits anybody: the tests watch what they do, not who wins.
    tuning: { skill: 'regular', spot: 1, aim: 1000, react: 1, box: 1, armour: 1 },
  });
  return f;
}

/** Everyone has spotted everyone. */
function spotAll(f: AiFight): void {
  for (const a of f.tanks) for (const b of f.tanks) if (a.present && b.present && a.team !== b.team) f.spotNow(a.id, b.id);
}

describe('sizing up: the sums (docs/tank-tactics.md)', () => {
  it('sees less of a hull-down tank, and more of one side on', () => {
    expect(shownArea('none', 0)).toBe(0);
    expect(shownArea('turret', 0)).toBeLessThan(shownArea('full', 0) / 3);
    expect(shownArea('full', 90 * DEG)).toBeGreaterThan(1.6 * shownArea('full', 0));
  });

  it('gets through a side at any fighting range, seldom through the glacis far off, never off a glancing plate', () => {
    expect(plateThrough('hull-side', 90 * DEG, 800)).toBeGreaterThan(0.99);
    expect(plateThrough('hull-front', 0, 1000)).toBeLessThan(0.4);
    expect(plateThrough('hull-front', 0, 200)).toBeGreaterThan(0.5);
    // The glacis angled 44° to the shot glances off.
    expect(plateThrough('hull-front', 44 * DEG, 100)).toBe(0);
    // A turret's front holds better than its side far off; a hull-down tank's protection is mostly how little shows.
    expect(throughShare('turret', 0, 0, 1000)).toBeLessThan(throughShare('turret', 0, 90 * DEG, 1000));
  });

  it("rates a tank's side at 500 m a far better shot than its front hull-down", () => {
    const side = killChance('full', 90 * DEG, 90 * DEG, 500);
    const front = killChance('full', 0, 0, 500);
    const hullDown = killChance('turret', 0, 0, 500);
    expect(side).toBeGreaterThan(front);
    expect(front).toBeGreaterThan(hullDown);
    expect(side / hullDown).toBeGreaterThan(4);
    // Further is worse.
    expect(killChance('full', 0, 0, 1000)).toBeLessThan(front);
  });

  it("reads aspect off a tank's nose: 0 ahead, π behind", () => {
    // Heading 0 faces −z.
    expect(aspectOf(0, 0, 0, 0, -100)).toBeCloseTo(0, 5);
    expect(aspectOf(0, 0, 0, 100, 0)).toBeCloseTo(Math.PI / 2, 5);
    expect(aspectOf(0, 0, 0, 0, 100)).toBeCloseTo(Math.PI, 5);
  });
});

describe('nerve (docs/tank-tactics.md)', () => {
  it('spreads a team evenly from wary to bold, in a drawn order', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const four = nerveSpread(4, random);
    expect([...four].sort((a, b) => a - b)).toEqual([0.125, 0.375, 0.625, 0.875]);
    expect(nerveSpread(1, random)).toEqual([0.5]);
    expect(nerveWord(0.1)).toBe('wary');
    expect(nerveWord(0.5)).toBe('steady');
    expect(nerveWord(0.9)).toBe('bold');
    expect(byNerve([10, 20], 0)).toBe(10);
    expect(byNerve([10, 20], 1)).toBe(20);
    expect(byNerve([10, 20], 2)).toBe(20);
  });

  it('gives both teams of a skirmish the same nerves, its tanks different ones; the brief names the allies by theirs', () => {
    const f = new AiFight();
    f.start(skirmishSetup(TWO_FARMS, 4, false, 7, false));
    const team = (t: number) =>
      f.tanks
        .filter((u) => u.present && u.team === t)
        .map((u) => u.nerve)
        .sort((a, b) => a - b);
    expect(team(0)).toEqual(team(1));
    expect(new Set(team(0)).size).toBe(4);
    expect(skirmishBrief(3, [0.1, 0.9])).toContain('Baker (wary) and Charlie (bold) are with you');
    expect(skirmishBrief(3)).toContain('Baker and Charlie are with you');
  });
});

describe('the tactics in a fight (docs/tank-tactics.md)', () => {
  it('the open ground the tests use is clear', () => {
    for (let dx = -50; dx <= 50; dx += 5) for (let dz = -230; dz <= 50; dz += 5) expect(allyBlocked(OPEN.x + dx, OPEN.z + dz)).toBe(false);
  });

  it('halts front to the enemy laid on it rather than the one it fires at', () => {
    // Ours at OPEN; enemy A ahead (north), B off to the east, side on to us, B laid on us.
    const f = laid(
      [[OPEN.x, OPEN.z, 0]],
      [
        [OPEN.x, OPEN.z - 220, Math.PI],
        [OPEN.x + 45, OPEN.z - 40, Math.PI / 2],
      ],
      [[0.9], [0.5, 0.5]],
    );
    tacticsSwitch.shift = false;
    try {
      const u = f.units[0];
      const a = f.units[MAX_SIDE];
      const b = f.units[MAX_SIDE + 1];
      spotAll(f);
      // A watches the other way: only B has its gun on us.
      a.heading = 0;
      run(f, 0.5);
      a.target = -1;
      a.tracking = false;
      f.spotNow(a.id, u.id);
      run(f, 8, () => {
        a.target = -1;
        a.tracking = false;
      });
      expect(b.target).toBe(u.id);
      expect(u.threat).toBe(b.id);
      expect(Math.abs(wrapAngle(u.heading - headingTo(u.x, u.z, b.x, b.z)))).toBeLessThan(0.2);
    } finally {
      tacticsSwitch.shift = true;
    }
  });

  it('a wary tank hit and outgunned pulls back, front first, under its own smoke', () => {
    const f = laid(
      [[OPEN.x, OPEN.z, 0]],
      [
        [OPEN.x - 20, OPEN.z - 200, Math.PI],
        [OPEN.x + 20, OPEN.z - 200, Math.PI],
      ],
      [[0], [0.5, 0.5]],
    );
    tacticsSwitch.shift = false;
    try {
      const u = f.units[0];
      spotAll(f);
      // A shell has just bounced off it.
      u.hitAgo = 0;
      let backed = false;
      let faced = true;
      let laid = false;
      const shots = run(f, 25, () => {
        if (f.units[MAX_SIDE].target === u.id && f.units[MAX_SIDE + 1].target === u.id) laid = true;
        if (u.branch === 'pull back' && u.speed < -0.5) {
          backed = true;
          const t = f.units[u.threat >= 0 ? u.threat : MAX_SIDE];
          if (Math.abs(wrapAngle(u.heading - headingTo(u.x, u.z, t.x, t.z))) > 0.8) faced = false;
        }
      });
      // Both had their guns on it (before its smoke hid it).
      expect(laid).toBe(true);
      expect(backed).toBe(true);
      expect(faced).toBe(true);
      // Done backing: not again for a while (still in sight on open ground, it fights from there).
      expect(u.pullFor).toBe(0);
      expect(u.pullRest).toBeGreaterThan(0);
      expect(u.z).toBeGreaterThan(OPEN.z + 10);
      const smoke = shots.filter((s) => s.result === 'smoke' && s.by === u.id);
      expect(smoke.length).toBe(1);
      expect(u.smokeLeft).toBe(TACTICS.smokeBombs - 1);
      // The cloud between it and the enemy blocks their sight of it, once it has landed and grown.
      const c = f.smoke[0];
      expect(c.z).toBeLessThan(OPEN.z);
      expect(smokeBlocks(f.smoke, c.laidAt + 5, [c.x, c.y + 2, c.z + 20], [c.x, c.y + 2, c.z - 40])).toBe(true);
      // Both pages can read the bomb.
      expect(parseFightShot({ side: 'fight', ...smoke[0] })?.result).toBe('smoke');
    } finally {
      tacticsSwitch.shift = true;
    }
  });

  it('a bold tank in the same spot, not hit, stands and fires', () => {
    const f = laid(
      [[OPEN.x, OPEN.z, 0]],
      [
        [OPEN.x - 20, OPEN.z - 200, Math.PI],
        [OPEN.x + 20, OPEN.z - 200, Math.PI],
      ],
      [[1], [0.5, 0.5]],
    );
    tacticsSwitch.shift = false;
    try {
      const u = f.units[0];
      spotAll(f);
      const branches = new Set<string>();
      const shots = run(f, 20, () => branches.add(u.branch));
      expect(branches.has('pull back')).toBe(false);
      expect(u.branch).toBe('halt and fire');
      expect(shots.some((s) => s.by === u.id && s.result !== 'smoke')).toBe(true);
    } finally {
      tacticsSwitch.shift = true;
    }
  });

  it("bait and flank: with the enemy's gun on a friend, a bold tank goes round its side and halts once it sees it", () => {
    // Able and Baker side by side; Tank A ahead facing them, laid on Able.
    const f = laid(
      [
        [OPEN.x - 30, OPEN.z, 0],
        [OPEN.x + 30, OPEN.z, 0],
      ],
      [[OPEN.x, OPEN.z - 200, Math.PI]],
      [[0.5, 1], [0.5]],
    );
    tacticsSwitch.shift = false;
    try {
      const able = f.units[0];
      const baker = f.units[1];
      const e = f.units[MAX_SIDE];
      f.spotNow(able.id, e.id);
      f.spotNow(baker.id, e.id);
      f.spotNow(e.id, able.id);
      run(f, 1);
      expect(e.target).toBe(able.id);
      let went = false;
      let best = 0;
      run(f, 40, () => {
        // Tank A stays laid on Able, facing it (as a busy gunner would).
        e.target = able.id;
        e.tracking = true;
        e.heading = headingTo(e.x, e.z, able.x, able.z);
        if (baker.branch === 'go round its side') went = true;
        best = Math.max(best, aspectOf(e.x, e.z, e.heading, baker.x, baker.z));
      });
      expect(went).toBe(true);
      // Able held the enemy's eye rather than going round too.
      expect(able.flankOn).toBe(-1);
      expect(best).toBeGreaterThan(40 * DEG);
    } finally {
      tacticsSwitch.shift = true;
    }
  });

  it('shoot and move: after its shots from one spot under fire, it drops back out of sight and comes up along, still laid on its target', () => {
    const f = laid([[OPEN.x, OPEN.z, 0]], [[OPEN.x, OPEN.z - 200, Math.PI]], [[0.5], [0.5]]);
    const u = f.units[0];
    const e = f.units[MAX_SIDE];
    spotAll(f);
    run(f, 2);
    expect(e.target).toBe(u.id);
    const x0 = u.x;
    const z0 = u.z;
    // It has fired from here as often as its nerve allows.
    u.spotX = u.x;
    u.spotZ = u.z;
    u.shotsHere = Math.round(byNerve(TACTICS.shotsHere, u.nerve));
    u.treeIn = 0;
    let backed = false;
    let shifted = false;
    let tracked = true;
    run(f, TACTICS.shiftFor + 2, () => {
      if (u.branch === 'drop back and come up along') {
        shifted = true;
        if (u.speed < -0.5) backed = true;
        if (!u.tracking) tracked = false;
      }
    });
    expect(shifted).toBe(true);
    expect(backed).toBe(true);
    expect(tracked).toBe(true);
    // Somewhere else, about as far from the enemy.
    expect(Math.hypot(u.x - x0, u.z - z0)).toBeGreaterThan(TACTICS.shiftSide * 0.6);
    expect(Math.abs(u.z - z0)).toBeLessThan(TACTICS.shiftBack);
    expect(u.shiftRest).toBeGreaterThan(0);
  });

  it('outgunned in the open, takes a fighting position facing the enemy within its reach', () => {
    const pos: MapPosition = { name: 'test', x: OPEN.x + 40, z: OPEN.z + 10, heading: 0, kind: 'hull-down' };
    const f = laid(
      [[OPEN.x, OPEN.z, 0]],
      [
        [OPEN.x - 20, OPEN.z - 200, Math.PI],
        [OPEN.x + 20, OPEN.z - 200, Math.PI],
      ],
      [[0.5], [0.5, 0.5]],
      [pos],
    );
    tacticsSwitch.shift = false;
    try {
      const u = f.units[0];
      spotAll(f);
      let cover = false;
      run(f, 25, () => {
        if (u.branch === 'into better cover') cover = true;
      });
      expect(cover).toBe(true);
      expect(Math.hypot(u.x - pos.x, u.z - pos.z)).toBeLessThan(TANK_AI.arrive + 1);
    } finally {
      tacticsSwitch.shift = true;
    }
  });

  it('with tactics off, nobody pulls back, goes round or drops back', () => {
    tacticsSwitch.on = false;
    try {
      const f = new AiFight();
      f.start({ ...skirmishSetup(TWO_FARMS, 4, false, 11, true), positions: TWO_FARMS_POSITIONS });
      const seen = new Set<string>();
      run(f, 120, () => {
        for (const u of f.tanks) if (u.present) seen.add(u.branch);
      });
      for (const b of ['pull back', 'go round its side', 'drop back and come up along', 'into better cover', 'lie low'])
        expect(seen.has(b)).toBe(false);
    } finally {
      tacticsSwitch.on = true;
    }
  });
});
