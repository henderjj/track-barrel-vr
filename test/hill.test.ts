import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_TARGETS, AI_WRECK_TARGETS, armouredTargets, ENEMY_TARGET_FIRST, TARGET_NAMES, targetFaces } from '../src/sim/ballistics.js';
import { INSTANT_SPOTTING } from '../src/sim/combat.js';
import { resolveDamage } from '../src/sim/damage.js';
import {
  ENEMY_COUNT,
  EnemyBattery,
  type EnemyShot,
  enemyName,
  FIRST_HILL,
  groundBlocks,
  groupOf,
  routeOf,
  type TankTarget,
} from '../src/sim/enemy-guns.js';
import { ENEMY_TANK, HILL_TANKS, routeLength, routePose, wrapRoute } from '../src/sim/enemy-tanks.js';
import {
  GUN_MUZZLE,
  HILL,
  hillDebrief,
  hillEnemy,
  type HillInput,
  hillLine,
  HillRun,
  hillTasks,
  holdView,
  hullDownShare,
  noHill,
  onHillMap,
  parseHill,
  wavesDue,
} from '../src/sim/hill.js';
import { rng } from '../src/sim/random.js';
import { groundHeight, obstacleDistance, OBSTACLES } from '../src/sim/terrain.js';
import { activeMap, useMap } from '../src/sim/maps/active-map.js';
import {
  crestAt,
  FAR_RIDGE,
  farCrestAt,
  FOLD,
  foldAt,
  GULLY,
  gullyAt,
  HILL_MAP,
  outsideRidgeFootprint,
  RIDGE,
  valleyAt,
} from '../src/sim/maps/hill.js';
import { bendAt } from '../src/sim/maps/map-areas.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { TRAINING } from '../src/sim/maps/training.js';

// Hold the hill is fought on its own map since F5.14 (src/sim/maps/hill.ts, docs/hill-map.md).
beforeAll(() => useMap(HILL_MAP));
afterAll(() => useMap(DEFAULT_MAP));

const pose = { x: 0, z: 0, heading: 0 };
const normal: [number, number] = [0, 0];

/** The tank halted at (x, z) facing north. */
function tankAt(x: number, z: number): TankTarget {
  return { x, ground: groundHeight(x, z), z, heading: 0, speed: 0 };
}

/** Every point along attacker `k`'s route, `step` m apart. */
function routePoints(k: number, step = 10): [number, number][] {
  const r = HILL_TANKS[k];
  const out: [number, number][] = [];
  for (let d = 0; d <= routeLength(r); d += step) {
    routePose(r, d, pose);
    out.push([pose.x, pose.z]);
  }
  return out;
}

const eye: [number, number, number] = [0, 0, 0];
const at: [number, number, number] = [0, 0, 0];

/** Whether the crew's gun, at the hull-down spot `x` m along the crest, sees any of an enemy tank at (tx, tz) over the ground. */
function crewSees(x: number, tx: number, tz: number): boolean {
  eye[0] = x;
  eye[2] = HILL.hullDownZ - GUN_MUZZLE.ahead;
  eye[1] = groundHeight(eye[0], eye[2]) + GUN_MUZZLE.height;
  at[0] = tx;
  at[2] = tz;
  at[1] = groundHeight(tx, tz) + ENEMY_TANK.height - 0.3;
  return !groundBlocks(eye, at);
}

/** s as the debrief and the board write it, m:ss. */
function clockOf(s: number): string {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

function input(patch: Partial<HillInput> = {}): HillInput {
  return {
    out: false,
    spotted: false,
    killed: 0,
    arrived: false,
    seen: 'none',
    shots: 0,
    hits: 0,
    through: 0,
    view: 'off',
    halted: false,
    ...patch,
  };
}

describe('hold the hill (F5.14): its own map', () => {
  it('is the hill ridge, a finite map in the list, and the hold check works only there', () => {
    expect(HILL_MAP.repeats).toBe(false);
    expect(HILL_MAP.enemies.hill).toHaveLength(4);
    expect(TRAINING.enemies.hill).toHaveLength(0);
    expect(onHillMap()).toBe(true);
    expect(holdView({ x: 0, z: HILL.hullDownZ, heading: 0 }, ...HILL.lookFrom)).toBe('hull-down');
    useMap(TRAINING);
    expect(onHillMap()).toBe(false);
    expect(holdView({ x: 0, z: HILL.hullDownZ, heading: 0 }, ...HILL.lookFrom)).toBe('off');
    useMap(HILL_MAP);
    expect(activeMap()).toBe(HILL_MAP);
  });
});

describe('hold the hill (F5.9, F5.14): the ridge', () => {
  it('rises 8 m to a crest running east and west, winding, highest in the middle with a saddle west of it, gentle and deep behind and steeper in front', () => {
    const h = RIDGE;
    // (Its winding line lies across the ground's 16 m grid, which cuts its very top off by up to 0.3 m.)
    expect(Math.abs(groundHeight(0, crestAt(0)) - h.height)).toBeLessThan(0.3);
    for (const x of [h.west, -176, 16, h.east])
      expect(Math.abs(groundHeight(x, crestAt(x)) - h.height * bendAt(h.swell, x))).toBeLessThan(0.3);
    // Not a straight line, nor even: it winds 20 m or more, and its knoll stands over 1 m above its saddle.
    let north = Infinity;
    let south = -Infinity;
    for (let x = h.west; x <= h.east; x += 8) {
      north = Math.min(north, crestAt(x));
      south = Math.max(south, crestAt(x));
      // The crest is the top: the ground falls away either side of it.
      expect(groundHeight(x, crestAt(x) - 16)).toBeLessThan(groundHeight(x, crestAt(x)));
      expect(groundHeight(x, crestAt(x) + 16)).toBeLessThan(groundHeight(x, crestAt(x)));
    }
    expect(south - north).toBeGreaterThan(20);
    expect(groundHeight(16, crestAt(16)) - groundHeight(-176, crestAt(-176))).toBeGreaterThan(0.3);
    // Its feet are back on the level, and a rounded end is lower.
    expect(Math.abs(groundHeight(0, crestAt(0) + h.behind + 8))).toBeLessThan(0.8);
    expect(Math.abs(groundHeight(0, crestAt(0) - h.ahead - 8))).toBeLessThan(0.8);
    expect(groundHeight(h.west - h.fade / 2, crestAt(h.west - h.fade / 2))).toBeLessThan(h.height * 0.6);
    // The reverse slope where a tank halts hull down is gentle: under 6°; the forward slope at its steepest under 8°.
    const slope = (groundHeight(0, HILL.hullDownZ - 3) - groundHeight(0, HILL.hullDownZ + 3)) / 6;
    expect(Math.atan(slope)).toBeGreaterThan(0);
    expect(Math.atan(slope)).toBeLessThan((6 * Math.PI) / 180);
    const front = (groundHeight(0, crestAt(0) - h.ahead / 2 + 3) - groundHeight(0, crestAt(0) - h.ahead / 2 - 3)) / 6;
    expect(Math.atan(front)).toBeLessThan((8 * Math.PI) / 180);
    // The reverse slope is deep: 60 m behind the crest a tank is out of sight of the whole valley.
    for (let x = h.west; x <= h.east; x += 40) expect(holdView({ x, z: crestAt(x) + 60, heading: 0 }, ...HILL.lookFrom)).toBe('masked');
  });

  it('looks over a valley to a lower far ridge, beyond the 400 m an enemy tank spots at', () => {
    // The waves roll on over it: its crest stands its own height give or take theirs (2 m at most).
    expect(Math.abs(groundHeight(0, farCrestAt(0)) - FAR_RIDGE.height * bendAt(FAR_RIDGE.swell, 0))).toBeLessThan(2.1);
    expect(FAR_RIDGE.height).toBeLessThan(RIDGE.height);
    // Every point of its crest is beyond an enemy tank's spot range of every point of the hull-down band.
    for (let x = RIDGE.west; x <= RIDGE.east; x += 16) {
      for (let fx = FAR_RIDGE.west; fx <= FAR_RIDGE.east; fx += 16)
        expect(Math.hypot(fx - x, farCrestAt(fx) - crestAt(x) - 26)).toBeGreaterThan(ENEMY_TANK.spotRange + 10);
    }
    // The valley's floor is level where the fold doesn't stand: the waves smoothed away along its winding middle.
    for (let x = 160; x <= 480; x += 16) expect(Math.abs(groundHeight(x, valleyAt(x)))).toBeLessThan(0.3);
    // The far ridge's crest shows from the hull-down band all along the crest.
    for (let x = RIDGE.west; x <= RIDGE.east; x += 40) expect(crewSees(x, x, farCrestAt(x))).toBe(true);
  });

  it('has dead ground behind the fold: a tank in the dry stream bed is hidden from the crest, one on the open side of the valley is not', () => {
    // The fold winds and rises and falls, so here and there it lets a sight line through: along the stretch the attackers use (its west end to x -96) most of the stream bed is hidden from each spot, and none of it from all of them. Its east end, where the fold dies away, is open to the band's east.
    const seenFromAll = new Map<number, number>();
    for (let x = -100; x <= 100; x += 50) {
      let hidden = 0;
      let all = 0;
      for (let tx = GULLY.from + 40; tx <= -96; tx += 8) {
        all++;
        if (crewSees(x, tx, gullyAt(tx))) seenFromAll.set(tx, (seenFromAll.get(tx) ?? 0) + 1);
        else hidden++;
      }
      expect(hidden / all, `from ${x}`).toBeGreaterThan(0.85);
      // On the fold's top, and the valley floor east of it, in sight.
      const mid = (FOLD.from + FOLD.to) / 2;
      expect(crewSees(x, mid, foldAt(mid))).toBe(true);
      expect(crewSees(x, 300, GULLY.at)).toBe(true);
    }
    for (const [tx, n] of seenFromAll) expect(n, `the stream bed at ${tx}`).toBeLessThan(5);
  });

  it("nothing stands on the ridge or in an attacker's way", () => {
    for (const o of OBSTACLES) {
      if (o.kind === 'edge') continue;
      expect(outsideRidgeFootprint(o.x, o.z), `the ${o.kind} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`).toBeGreaterThan(o.r);
    }
  });
});

describe('hold the hill (F5.9, F5.14): hull down', () => {
  it('a band 28 to 36 m behind the winding crest shows only the turret to the valley, the gun clearing the crest, all along it', () => {
    const [fx, fz] = HILL.lookFrom;
    for (let x = RIDGE.west; x <= RIDGE.east; x += 8) {
      for (const b of [28, 30, 32, 34, 36])
        expect(holdView({ x, z: crestAt(x) + b, heading: 0 }, fx, fz), `${b} m behind at ${x}`).toBe('hull-down');
      // Nearer the crest the hull shows; further back the tank is below it.
      expect(holdView({ x, z: crestAt(x) + 14, heading: 0 }, fx, fz)).toBe('exposed');
      expect(holdView({ x, z: crestAt(x) + 50, heading: 0 }, fx, fz)).toBe('masked');
    }
    expect(HILL.hullDownZ - crestAt(0)).toBe(32);
    expect(holdView({ x: 0, z: 300, heading: 0 }, fx, fz)).toBe('off');
    // The march ends on the reverse slope, out of sight; the run starts further back, off the hill.
    expect(holdView({ x: HILL.startX, z: HILL.reverseZ, heading: 0 }, fx, fz)).toBe('masked');
    expect(holdView({ x: HILL.startX, z: HILL.startZ, heading: 0 }, fx, fz)).toBe('off');
  });

  it('at the hull-down spot, never shows the hull to an attacker anywhere on its route, and is hull down to most of those that see it within 500 m', () => {
    const t = { x: HILL.startX, z: HILL.hullDownZ, heading: 0 };
    let seen = 0;
    let hullDown = 0;
    HILL_TANKS.forEach((_, k) => {
      for (const [x, z] of routePoints(k)) {
        const v = holdView(t, x, z);
        expect(v, `${HILL_TANKS[k].name} at (${x.toFixed(0)}, ${z.toFixed(0)})`).not.toBe('exposed');
        // Far off, beyond the far ridge, the turret only just shows and the gun's laid level, not at them: the fight is within 500 m.
        if (v === 'masked' || Math.hypot(x - t.x, z - t.z) > 500) continue;
        seen++;
        if (v === 'hull-down') hullDown++;
      }
    });
    expect(hullDown / seen).toBeGreaterThan(0.85);
  });

  it('the battery sees only the turret there: slower to spot, and its shots aimed at the turret', () => {
    const b = new EnemyBattery(3, INSTANT_SPOTTING);
    b.begin(3);
    b.enter(hillEnemy(1));
    b.placeTank(hillEnemy(1), 480);
    const there = tankAt(HILL.startX, HILL.hullDownZ);
    expect(b.viewOf(hillEnemy(1), there, () => true)).toBe('turret');
    // Tank C over the fold, out of the dead ground (where the XR test puts it).
    b.enter(hillEnemy(0));
    b.placeTank(hillEnemy(0), 720);
    expect(b.viewOf(hillEnemy(0), there, () => true)).toBe('turret');
    expect(b.viewOf(hillEnemy(1), tankAt(HILL.startX, crestAt(0) + 12), () => true)).toBe('full');
    expect(b.viewOf(hillEnemy(1), tankAt(HILL.startX, crestAt(0) + 50), () => true)).toBe('none');
  });
});

describe('hold the hill (F5.9, F5.14): the attackers', () => {
  it("are the map's only enemies, four tanks, armoured targets for the shells", () => {
    // No guns, patrols or column on the hill ridge: the attackers come first.
    expect(FIRST_HILL).toBe(0);
    expect(ENEMY_COUNT).toBe(FIRST_HILL + HILL_TANKS.length);
    expect(HILL_TANKS).toHaveLength(4);
    const armoured = armouredTargets();
    for (let k = 0; k < HILL_TANKS.length; k++) {
      const i = hillEnemy(k);
      expect(groupOf(i)).toBe('hill');
      expect(routeOf(i)).toBe(HILL_TANKS[k]);
      expect(enemyName(i)).toBe(HILL_TANKS[k].name);
      expect(armoured[ENEMY_TARGET_FIRST + i]).toBe(true);
      expect(TARGET_NAMES[ENEMY_TARGET_FIRST + i]).toBe(HILL_TANKS[k].name.replace(/^T/, 't'));
    }
    expect(targetFaces()).toHaveLength(ENEMY_TARGET_FIRST + ENEMY_COUNT + AI_TARGETS + AI_WRECK_TARGETS);
    expect(new Set(HILL_TANKS.map((t) => t.name)).size).toBe(4);
  });

  it("drive once from beyond the far ridge or the valley's ends to the foot of the forward slope, clear of every obstacle", () => {
    for (let k = 0; k < HILL_TANKS.length; k++) {
      const r = HILL_TANKS[k];
      expect(r.oneWay).toBe(true);
      const start = r.points[0];
      const end = r.points[r.points.length - 1];
      // They start out of a tank's spot range of the whole hull-down band.
      for (let x = RIDGE.west; x <= RIDGE.east; x += 20)
        expect(Math.hypot(start[0] - x, start[1] - HILL.hullDownZ)).toBeGreaterThan(ENEMY_TANK.spotRange + 30);
      // They end at the forward slope's foot, in front of the crest, on the ridge's length.
      expect(crestAt(end[0]) - end[1]).toBeGreaterThan(RIDGE.ahead);
      expect(crestAt(end[0]) - end[1]).toBeLessThan(RIDGE.ahead + 30);
      expect(end[0]).toBeGreaterThan(RIDGE.west);
      expect(end[0]).toBeLessThan(RIDGE.east);
      for (const [x, z] of routePoints(k, 2)) {
        for (const o of OBSTACLES)
          expect(obstacleDistance(o, x, z, normal), `${r.name} by the ${o.kind} at (${o.x.toFixed(0)}, ${o.z.toFixed(0)})`).toBeGreaterThan(
            5,
          );
      }
      // Driven once: held at the end, not turned back.
      const length = routeLength(r);
      expect(wrapRoute(r, length + 50)).toBe(length);
      routePose(r, length + 50, pose);
      expect(pose.x).toBeCloseTo(end[0], 6);
      expect(pose.z).toBeCloseTo(end[1], 6);
    }
  });

  it('start far enough off that a crew driving up from the start gets hull down first, with most of a minute to spare', () => {
    // A crew at 15 km/h across country, straight from the start to the hull-down spot.
    const drive = Math.hypot(HILL.startX, HILL.startZ - HILL.hullDownZ) / (15 / 3.6);
    const there = { x: HILL.startX, z: HILL.hullDownZ, heading: 0 };
    let soonest = Infinity;
    // Any of them may come in the first wave (F5.7b deals them at random): each is timed as if it did.
    HILL.waves.forEach((wave) => {
      for (const k of wave) {
        // When it could first see the turret there, within its spot range: its wave's time and its drive so far.
        const pts = routePoints(k, 2);
        const at = pts.findIndex(
          ([x, z]) => Math.hypot(x - there.x, z - there.z) <= ENEMY_TANK.spotRange && holdView(there, x, z) !== 'masked',
        );
        expect(at, HILL_TANKS[k].name).toBeGreaterThan(0);
        soonest = Math.min(soonest, HILL.firstWave + (at * 2) / ENEMY_TANK.speed);
      }
    });
    if (process.env.HILL_SEEDS) console.log(`crew there at ${drive.toFixed(0)} s; first attacker could see it at ${soonest.toFixed(0)} s`);
    expect(soonest - drive).toBeGreaterThan(45);
  });

  it('come over the far ridge in sight, and two of them use the dead ground: out of sight of the crest for a stretch before they top the fold', () => {
    const hiddenFor = (k: number): number => {
      let seenOnce = false;
      let hidden = 0;
      for (const [x, z] of routePoints(k, 5)) {
        if (z > foldAt(x)) break;
        const sees = crewSees(0, x, z);
        if (sees) seenOnce = true;
        else if (seenOnce) hidden += 5;
      }
      return hidden;
    };
    // Tank C and tank F go through the dead ground for 50 m or more; tank D crosses in the open.
    expect(hiddenFor(0)).toBeGreaterThan(50);
    expect(hiddenFor(3)).toBeGreaterThan(50);
    expect(hiddenFor(1)).toBe(0);
  });

  it('come in one by one, drive on, halt for good at the end, and have then reached the hill', () => {
    const b = new EnemyBattery(9);
    b.start();
    b.hits = 2;
    b.begin(9);
    expect(b.on).toBe(false);
    expect(b.hits).toBe(0);
    const i = hillEnemy(0);
    b.enter(i);
    expect(b.groupOn('hill')).toBe(true);
    expect(b.alive('hill')).toBe(1);
    // The tank far away behind the ridge, out of their sight: they drive the whole way.
    const hidden = tankAt(HILL.startX, crestAt(0) + 70);
    const out: EnemyShot[] = [];
    const length = routeLength(HILL_TANKS[0]);
    for (let t = 0; t < length / 4 - 1; t += 0.1) b.step(0.1, hidden, () => true, out);
    expect(b.arrived(i)).toBe(false);
    expect(b.guns[i].moving).toBe(true);
    for (let t = 0; t < 5; t += 0.1) b.step(0.1, hidden, () => true, out);
    expect(b.arrived(i)).toBe(true);
    expect(b.guns[i].moving).toBe(false);
    expect(b.guns[i].d).toBeCloseTo(length, 6);
    b.kill(i);
    expect(b.arrived(i)).toBe(false);
  });

  it('halt to fire once they spot the tank on the crest, and drive on when it drops out of sight', () => {
    const b = new EnemyBattery(4, INSTANT_SPOTTING);
    b.begin(4);
    const i = hillEnemy(1);
    b.enter(i);
    const exposed = tankAt(HILL.startX, crestAt(0) + 12);
    const out: EnemyShot[] = [];
    const shots: EnemyShot[] = [];
    for (let t = 0; t < 200; t += 0.1) {
      b.step(0.1, exposed, () => true, out);
      shots.push(...out);
    }
    expect(b.guns[i].tracking).toBe(true);
    expect(b.guns[i].moving).toBe(false);
    expect(shots.length).toBeGreaterThan(0);
    const d = b.guns[i].d;
    const below = tankAt(HILL.startX, crestAt(0) + 70);
    for (let t = 0; t < 10; t += 0.1) b.step(0.1, below, () => true, out);
    expect(b.guns[i].tracking).toBe(false);
    expect(b.guns[i].d).toBeGreaterThan(d);
  });
});

describe('hold the hill (F5.9): the run', () => {
  it('brings the first wave after a quiet start and the second at its time, or once the first is out', () => {
    expect(wavesDue(0, 0, 0, 0)).toBe(0);
    expect(wavesDue(HILL.firstWave, 0, 0, 0)).toBe(1);
    expect(wavesDue(HILL.firstWave + 10, 1, 2, 1)).toBe(1);
    expect(wavesDue(HILL.firstWave + 10, 2, 2, 1)).toBe(2);
    expect(wavesDue(HILL.secondWave, 0, 2, 1)).toBe(2);
    expect(wavesDue(HILL.secondWave + 100, 4, 4, 2)).toBe(2);
    const run = new HillRun();
    run.start();
    let came = 0;
    for (let t = 0; t < HILL.firstWave + 1; t += 0.5) came += run.step(0.5, input()).wave;
    expect(came).toBe(1);
    expect(run.snap.came).toBe(2);
    expect(run.step(0.5, input({ killed: 2 })).wave).toBe(2);
    expect(run.snap.came).toBe(4);
  });

  it('is won when all four are knocked out, and lost when the tank is or an attacker reaches the hill', () => {
    const won = new HillRun();
    won.start();
    won.step(HILL.secondWave, input());
    won.step(1, input());
    expect(won.snap.wave).toBe(2);
    expect(won.step(1, input({ killed: 3 })).ended).toBe(false);
    expect(won.step(1, input({ killed: 4 })).ended).toBe(true);
    expect(won.snap.phase).toBe('won');
    expect(hillDebrief(won.snap)[0]).toBe(`Hill held: all 4 tanks knocked out in ${clockOf(HILL.secondWave + 3)}`);
    // All four out of the first two waves... only once both waves have come.
    const early = new HillRun();
    early.start();
    early.step(HILL.firstWave, input());
    expect(early.step(1, input({ killed: 2 })).ended).toBe(false);

    const out = new HillRun();
    out.start();
    out.step(40, input());
    expect(out.step(1, input({ out: true, hits: 4, through: 3, shots: 9 })).ended).toBe(true);
    expect(out.snap.phase).toBe('lost');
    expect(out.snap.loss).toBe('out');
    expect(hillDebrief(out.snap)[0]).toBe('Knocked out after 0:41');

    const overrun = new HillRun();
    overrun.start();
    overrun.step(70, input());
    overrun.step(1, input({ arrived: true }));
    expect(overrun.snap.loss).toBe('overrun');
    expect(hillDebrief(overrun.snap)[0]).toBe('The enemy took the hill after 1:11');
    // Over, it no longer steps.
    expect(overrun.step(10, input()).ended).toBe(false);
    expect(overrun.snap.time).toBe(71);
  });

  it('counts the time the enemy saw the hull and only the turret, and tells the driver where the tank stands once it halts', () => {
    const run = new HillRun();
    run.start();
    run.step(10, input({ seen: 'full' }));
    run.step(30, input({ seen: 'turret', spotted: true }));
    run.step(5, input());
    expect(run.snap.seenFull).toBe(10);
    expect(run.snap.seenTurret).toBe(30);
    expect(hullDownShare(run.snap)).toBe(75);
    expect(run.snap.spottedAt).toBe(40);
    expect(hillDebrief(run.snap)[1]).toBe(
      '0 of 4 tanks out, spotted at 0:40, 0 hits taken of 0 shots, 0 through, hull down 75% of the time in their sight',
    );
    // On the move the last call stands; halted, the new one is made; off the hill at once.
    run.step(1, input({ view: 'exposed', halted: false }));
    expect(run.snap.view).toBe('off');
    run.step(1, input({ view: 'exposed', halted: true }));
    expect(run.snap.view).toBe('exposed');
    run.step(1, input({ view: 'hull-down', halted: false }));
    expect(run.snap.view).toBe('exposed');
    run.step(1, input({ view: 'hull-down', halted: true }));
    expect(run.snap.view).toBe('hull-down');
    expect(hillTasks(run.snap)).toEqual(['Hull down: only the turret shows', '0 of 4 tanks knocked out']);
    run.step(1, input({ view: 'off', halted: false }));
    expect(run.snap.view).toBe('off');
    expect(hillDebrief(noHill())[1]).toContain('never spotted');
    expect(hillDebrief(noHill())[1]).not.toContain('hull down');
  });

  it('is shared as the hill event, reading what an older message leaves out', () => {
    const run = new HillRun();
    expect(hillLine(run.snap)).toBe('Hold the hill: off');
    run.start();
    run.step(HILL.firstWave + 2, input({ seen: 'turret', view: 'hull-down', halted: true, shots: 3, hits: 1 }));
    const sent = JSON.parse(JSON.stringify({ t: 'hill', ...run.snap }));
    expect(parseHill(sent)).toEqual(run.snap);
    expect(parseHill({ phase: 'on', time: 3, v: 2 })).toEqual({ ...noHill(), phase: 'on', time: 3, v: 2 });
    expect(parseHill({ phase: 'maybe', time: 3, v: 2 })).toBeNull();
    expect(parseHill({ ...sent, view: 'sideways', loss: 'never' })?.view).toBe('off');
    expect(hillLine(run.snap)).toMatch(new RegExp(`^Holding the hill, ${clockOf(HILL.firstWave + 2)}\\. 0 of 4 tanks out`));
    run.stop();
    expect(run.snap.phase).toBe('off');
    expect(hillLine(run.snap)).toMatch(/^Hold the hill: off\. /);
  });
});

describe('hold the hill (F5.9): how it plays', () => {
  /**
   * The battery and the damage model run headless against a crude crew
   * halted at `b` m behind the crest, firing every `every` s at the nearest
   * attacker it can see over the crest within `reach` m and knocking it out
   * one shot in `odds` (docs/hold-the-hill.md, "How it plays"; on the hill
   * ridge, docs/hill-map.md).
   */
  function play(seed: number, b: number, every: number, odds: number, reach = REACH): ReturnType<HillRun['step']> & { run: HillRun } {
    const battery = new EnemyBattery(seed);
    battery.begin(seed);
    const run = new HillRun();
    run.start();
    const tank = tankAt(HILL.startX, crestAt(HILL.startX) + b);
    const dice = rng(seed * 7 + 1);
    const damageDice = rng(seed + 99);
    const out: EnemyShot[] = [];
    let hits = 0;
    let through = 0;
    let next = 20;
    const dt = 0.25;
    for (let t = 0; t < 600; t += dt) {
      battery.step(dt, tank, () => true, out);
      for (const s of out) {
        if (!s.hit) continue;
        hits++;
        if (
          resolveDamage(s.from, s.to, s.range, { x: tank.x, z: tank.z, ground: tank.ground, heading: 0, turretYaw: 0 }, damageDice, 1)
            .through
        )
          through++;
      }
      if (t >= next) {
        let target = -1;
        let nearest = Infinity;
        for (let k = 0; k < HILL_TANKS.length; k++) {
          const i = hillEnemy(k);
          const g = battery.guns[i];
          if (!g.present || !g.alive) continue;
          routePose(HILL_TANKS[k], g.d, pose);
          const v = holdView(tank, pose.x, pose.z);
          const d = Math.hypot(pose.x - tank.x, pose.z - tank.z);
          if ((v === 'hull-down' || v === 'exposed') && d < nearest && d <= reach) {
            nearest = d;
            target = i;
          }
        }
        if (target >= 0) {
          next = t + every;
          battery.crewFired();
          if (dice() < odds) battery.kill(target);
        }
      }
      const f = input({ out: through >= 3, spotted: battery.spotted(), shots: battery.shotsFired, hits, through });
      for (let k = 0; k < HILL_TANKS.length; k++) {
        const i = hillEnemy(k);
        const g = battery.guns[i];
        if (!g.present) continue;
        if (!g.alive) f.killed++;
        else if (battery.arrived(i)) f.arrived = true;
        if (g.view === 'full') f.seen = 'full';
        else if (g.view === 'turret' && f.seen === 'none') f.seen = 'turret';
      }
      const step = run.step(dt, f);
      if (step.wave > 0) for (const k of HILL.waves[step.wave - 1]) battery.enter(hillEnemy(k));
      if (step.ended) return { ...step, run };
    }
    return { wave: 0, ended: false, run };
  }

  const SEEDS = Number(process.env.HILL_SEEDS ?? 25);
  /** The crude crew opens fire within this, m: the enemy's own spotting range, and about where a gunner starts hitting a moving tank one shot in two. */
  const REACH = 400;

  function tally(b: number, every: number, odds: number, reach = REACH): { won: number; overrun: number; out: number; time: number } {
    const n = { won: 0, overrun: 0, out: 0, time: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { run } = play(seed, b, every, odds, reach);
      n.time += run.snap.time / SEEDS;
      if (run.snap.phase === 'won') n.won++;
      else if (run.snap.loss === 'overrun') n.overrun++;
      else n.out++;
    }
    return n;
  }

  it('hull down a crew that fights back mostly holds; showing the hull it loses more; hiding below the crest it is overrun', () => {
    const hullDown = tally(32, 9, 0.5);
    const exposed = tally(14, 9, 0.5);
    const hiding = tally(50, 1e9, 0);
    expect(hullDown.won).toBeGreaterThan(SEEDS * 0.75);
    expect(exposed.won).toBeLessThan(hullDown.won);
    expect(hiding.overrun).toBe(SEEDS);
    if (process.env.HILL_SEEDS) {
      const rows: [string, ReturnType<typeof tally>][] = [
        ['hull down 32, fighting', hullDown],
        ['hull showing 14, fighting', exposed],
        ['hull down, 1 in 3 every 12 s', tally(32, 12, 1 / 3)],
        ['hull down, from 500 m', tally(32, 9, 0.5, 500)],
        ['below the crest 50, never firing', hiding],
        ['hull down, never firing', tally(32, 1e9, 0)],
      ];
      for (const [name, n] of rows) console.log(`${name}: won ${n.won}, out ${n.out}, overrun ${n.overrun}, ${n.time.toFixed(0)} s`);
    }
  }, 120000);
});
