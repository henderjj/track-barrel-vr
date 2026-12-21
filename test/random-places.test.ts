import { afterEach, describe, expect, it } from 'vitest';
import { COLUMN, columnStart } from '../src/sim/column.js';
import {
  batteryLine,
  drawGunPlaces,
  ENEMY_GUN,
  ENEMY_GUNS,
  EnemyBattery,
  enemyGunFaces,
  FIRST_COLUMN,
  FIRST_TANK,
  GUN_SHIELD,
  groundBlocks,
  gunPlaceCount,
  gunPlacesNow,
  noEnemies,
  onGunsPlaced,
  parseShared,
  placeGuns,
  sharedOf,
  type EnemyGunSpot,
  type TankTarget,
} from '../src/sim/enemy-guns.js';
import { ENEMY_TANKS, HILL_TANKS, routeLength, routePose } from '../src/sim/enemy-tanks.js';
import { attackerSide, comingFrom, drawWaves, HILL, HillRun, noHill, parseHill, waveLine } from '../src/sim/hill.js';
import { activeMap, useMap } from '../src/sim/maps/active-map.js';
import { AMBUSH_GROUND } from '../src/sim/maps/ambush.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { HILL_MAP } from '../src/sim/maps/hill.js';
import { LANE_HALF, TRAINING } from '../src/sim/maps/training.js';
import { rng } from '../src/sim/random.js';
import { FOG } from '../src/sim/range.js';
import { groundHeight, OBSTACLES, wrapTile } from '../src/sim/terrain.js';

/** The tank on the lane at z, facing up it. */
function onLane(z: number): TankTarget {
  return { x: 0, ground: groundHeight(0, z), z, heading: 0, speed: 0 };
}

const seeAll = () => true;

/** Every place gun `i` may be dug in: its first, then its others. */
function placesOf(g: EnemyGunSpot): EnemyGunSpot[] {
  return [g, ...(g.alts ?? [])];
}

afterEach(() => {
  useMap(DEFAULT_MAP);
  placeGuns([]);
});

describe("the guns' other places (F5.7b)", () => {
  it('gives each of the training ground guns two other places', () => {
    expect(TRAINING.enemies.guns.map((g) => g.alts?.length ?? 0)).toEqual([2, 2, 2]);
    TRAINING.enemies.guns.forEach((g, i) => {
      expect(gunPlaceCount(i)).toBe(3);
      for (const p of placesOf(g)) expect(p.name).toBe(g.name);
    });
  });

  it('stands every place on open ground off the lane, clear of the obstacles and the tanks, and well apart from every other gun', () => {
    const guns = TRAINING.enemies.guns;
    guns.forEach((g, i) => {
      for (const p of placesOf(g)) {
        const where = `${p.name} at ${p.x}, ${p.z}`;
        expect(Math.abs(p.x), where).toBeGreaterThan(LANE_HALF + 20);
        for (const o of OBSTACLES)
          expect(Math.hypot(wrapTile(o.x - p.x), wrapTile(o.z - p.z)) - o.r, `${where} by an obstacle`).toBeGreaterThan(10);
        for (const r of ENEMY_TANKS)
          for (let d = 0; d <= routeLength(r); d += 5) {
            const at = routePose(r, d, { x: 0, z: 0, heading: 0 });
            expect(Math.hypot(at.x - p.x, at.z - p.z), `${where} by ${r.name}`).toBeGreaterThan(60);
          }
        // Whatever places the others draw, no two guns stand together.
        for (let j = i + 1; j < guns.length; j++)
          for (const q of placesOf(guns[j]))
            expect(Math.hypot(q.x - p.x, q.z - p.z), `${where} and ${q.name} at ${q.x}, ${q.z}`).toBeGreaterThan(60);
      }
    });
  });

  it("from every place, can't see the tank at its start, sees it where Meet parks it, and shows the crew its whole shield there", () => {
    const b = new EnemyBattery();
    TRAINING.enemies.guns.forEach((g, i) => {
      placesOf(g).forEach((p, k) => {
        const places = [0, 0, 0];
        places[i] = k;
        placeGuns(places);
        expect(ENEMY_GUNS[i]).toBe(p);
        const where = `${p.name} at ${p.x}, ${p.z}`;
        expect(b.canSee(i, onLane(0), seeAll), `${where} at the start`).toBe(false);
        expect(b.canSee(i, onLane(p.meetZ), seeAll), `${where} at its meeting place`).toBe(true);
        // An other place's meeting place is about where it first sees the tank: just short of it, it can't yet.
        if (k > 0) expect(b.canSee(i, onLane(p.meetZ + 15), seeAll), `${where} short of its meeting place`).toBe(false);
        const shield: [number, number, number] = [p.x, groundHeight(p.x, p.z) + GUN_SHIELD.middle, p.z];
        expect(groundBlocks([0, groundHeight(0, p.meetZ) + 2.2, p.meetZ], shield), `${where}'s shield`).toBe(false);
        // Laid on the lane beyond its meeting place.
        const lay = Math.atan2(0 - p.x, p.meetZ - 50 - p.z);
        if (k > 0) expect(p.yaw).toBeCloseTo(lay, 6);
      });
    });
    expect(ENEMY_GUN.spotRange).toBeLessThan(FOG.far);
  });

  it('moves the guns, their shields and the listeners with placeGuns, and back to their first places on a map change', () => {
    const told: number[] = [];
    const off = onGunsPlaced(() => told.push(gunPlacesNow()[0]));
    expect(placeGuns([])).toBe(false);
    expect(placeGuns([2, 1, 0])).toBe(true);
    expect(told).toEqual([2]);
    expect(gunPlacesNow()).toEqual([2, 1, 0]);
    expect(ENEMY_GUNS[0]).toBe(TRAINING.enemies.guns[0].alts?.[1]);
    expect(ENEMY_GUNS[2]).toBe(TRAINING.enemies.guns[2]);
    const face = enemyGunFaces()[0];
    expect([face.x, face.z, face.yaw]).toEqual([ENEMY_GUNS[0].x, ENEMY_GUNS[0].z, ENEMY_GUNS[0].yaw]);
    // The same places again: nothing moves, no one is told.
    expect(placeGuns([2, 1, 0])).toBe(false);
    expect(told).toHaveLength(1);
    // A place it doesn't have counts as its first.
    placeGuns([7, -1, 1.5]);
    expect(gunPlacesNow()).toEqual([0, 0, 0]);
    placeGuns([1, 1, 1]);
    useMap(HILL_MAP);
    useMap(TRAINING);
    expect(gunPlacesNow()).toEqual([0, 0, 0]);
    expect(ENEMY_GUNS).toBe(TRAINING.enemies.guns);
    off();
  });

  it('draws each place about as often', () => {
    const random = rng(11);
    const counts = [0, 0, 0];
    for (let n = 0; n < 600; n++) counts[drawGunPlaces(random)[1]]++;
    for (const c of counts) expect(c).toBeGreaterThan(150);
  });
});

describe('a battery started at random (F5.7b)', () => {
  it('digs its guns in at drawn places, or with no dice at their first places', () => {
    const b = new EnemyBattery();
    b.places = rng(5);
    const seen = new Set<string>();
    for (let n = 0; n < 40; n++) {
      b.start(undefined, 'guns');
      seen.add(gunPlacesNow().join());
    }
    expect(seen.size).toBeGreaterThan(10);
    b.places = null;
    b.start(undefined, 'guns');
    expect(gunPlacesNow()).toEqual([0, 0, 0]);
    expect(ENEMY_GUNS).toBe(TRAINING.enemies.guns);
  });

  it('starts each patrolling tank anywhere on its round, out or back, or with no dice at its start', () => {
    const b = new EnemyBattery();
    b.places = rng(9);
    const out = [false, false];
    const back = [false, false];
    for (let n = 0; n < 40; n++) {
      b.start(undefined, 'tanks');
      ENEMY_TANKS.forEach((r, j) => {
        const d = b.guns[FIRST_TANK + j].d;
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThan(2 * routeLength(r));
        if (d < routeLength(r)) out[j] = true;
        else back[j] = true;
      });
    }
    expect([...out, ...back].every(Boolean)).toBe(true);
    b.places = null;
    b.start(undefined, 'tanks');
    ENEMY_TANKS.forEach((_, j) => expect(b.guns[FIRST_TANK + j].d).toBe(0));
  });

  it('brings the column up to half a minute late, every vehicle its gap behind the one ahead, or with no dice on time', () => {
    useMap(AMBUSH_GROUND);
    const b = new EnemyBattery();
    b.places = rng(3);
    let latest = 0;
    for (let n = 0; n < 40; n++) {
      b.start(undefined, 'column');
      const late = columnStart(0) - b.guns[FIRST_COLUMN].d;
      expect(late).toBeGreaterThanOrEqual(0);
      expect(late).toBeLessThanOrEqual(COLUMN.late);
      for (let k = 1; k < 4; k++) expect(b.guns[FIRST_COLUMN + k].d).toBeCloseTo(columnStart(k) - late, 6);
      latest = Math.max(latest, late);
    }
    expect(latest).toBeGreaterThan(COLUMN.late / 2);
    expect(COLUMN.late / COLUMN.speed).toBe(30);
    b.places = null;
    b.start(undefined, 'column');
    for (let k = 0; k < 4; k++) expect(b.guns[FIRST_COLUMN + k].d).toBe(columnStart(k));
  });

  it("shares where its guns are, reading an older message's as their first places", () => {
    const b = new EnemyBattery();
    b.places = rng(21);
    b.start(undefined, 'guns');
    placeGuns([1, 2, 1]);
    const shared = sharedOf(b, noEnemies());
    expect(shared.places).toEqual([1, 2, 1]);
    expect(parseShared(JSON.parse(JSON.stringify(shared)))?.places).toEqual([1, 2, 1]);
    const { places: _, ...old } = shared;
    expect(parseShared(old)?.places).toEqual([0, 0, 0]);
    expect(parseShared({ ...shared, places: [3, 'x', -1] })?.places).toEqual([0, 0, 0]);
    // The menu's line says where they are, once any is elsewhere.
    expect(batteryLine(shared, 'guns')).toMatch(/hits taken 0 of 0 shots\. Guns at places 2, 3, 2$/i);
    expect(batteryLine(noEnemies(), 'guns')).toBe('Enemy guns off');
  });
});

describe("the hill's waves dealt at random (F5.7b)", () => {
  it('deals every attacker once, two a wave, each of them sometimes first', () => {
    useMap(HILL_MAP);
    const random = rng(17);
    const first = new Set<number>();
    for (let n = 0; n < 200; n++) {
      const waves = drawWaves(random);
      expect(waves.map((w) => w.length)).toEqual(HILL.waves.map((w) => w.length));
      expect(waves.flat().sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
      for (const k of waves[0]) first.add(k);
    }
    expect(first.size).toBe(HILL_TANKS.length);
  });

  it('runs the waves it was dealt, and shares them', () => {
    useMap(HILL_MAP);
    const run = new HillRun();
    run.start([
      [2, 0],
      [3, 1],
    ]);
    expect(run.snap.waves).toEqual([
      [2, 0],
      [3, 1],
    ]);
    const parsed = parseHill(JSON.parse(JSON.stringify(run.snap)));
    expect(parsed?.waves).toEqual([
      [2, 0],
      [3, 1],
    ]);
    // Older messages, and broken ones, have the usual waves.
    const { waves: _, ...old } = run.snap;
    expect(parseHill(old)?.waves).toEqual(HILL.waves);
    expect(
      parseHill({
        ...run.snap,
        waves: [
          [0, 0],
          [1, 2],
        ],
      })?.waves,
    ).toEqual(HILL.waves);
    expect(parseHill({ ...run.snap, waves: [[0, 1, 2], [3]] })?.waves).toEqual(HILL.waves);
    expect(noHill().waves).toEqual(HILL.waves);
    run.start();
    expect(run.snap.waves).toEqual(HILL.waves);
  });

  it('says where each wave comes from', () => {
    useMap(HILL_MAP);
    expect(HILL_TANKS.map((_, k) => attackerSide(k))).toEqual(['north', 'north', 'east', 'west']);
    expect(comingFrom([0, 1])).toBe('the north');
    expect(comingFrom([2, 3])).toBe('the east and the west');
    expect(waveLine([2, 3])).toBe('From the east and the west, turning in at the ends of the hill');
    expect(waveLine([1, 0])).toBe('From the north, across the valley');
    expect(waveLine([0, 2])).toBe('From the north and the east');
    expect(waveLine([3])).toBe('From the west, turning in at the end of the hill');
    expect(activeMap().id).toBe(HILL_MAP.id);
  });
});
