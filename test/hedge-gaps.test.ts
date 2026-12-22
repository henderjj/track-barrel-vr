import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { hedgeParts } from '../src/scene-assets/scenery.scene-asset.js';
import { mergeParts, taggedRanges } from '../src/scene-assets/lowpoly.js';
import { obstaclesBlock } from '../src/sim/enemy-guns.js';
import { HEDGE_DRAG, HEDGE_PUSH_SPEED, HEDGE_WALL_SPEED, GEAR_PUSH, hedgeDrag } from '../src/sim/going.js';
import { GEARS } from '../src/sim/gearbox.js';
import {
  fallAway,
  GAP_REACH,
  gapsAt,
  gapsEvent,
  hedgeGaps,
  mendGaps,
  openGaps,
  plainHedges,
  practiceSpot,
  PRESS_REACH,
  pressedAt,
  pressSpot,
  readGapsEvent,
  softPieces,
  takeGaps,
} from '../src/sim/hedge-gaps.js';
import { useMap } from '../src/sim/maps/active-map.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';
import { block, type Obstacle } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP, MAPS } from '../src/sim/maps/map-list.js';
import { TRAINING } from '../src/sim/maps/training.js';
import { HEDGE_HALF, TRUNK } from '../src/sim/scenery.js';
import { createControls, createTankDrive, FOOTPRINT, stepDrive, TRUNK_GLANCE, type TankDrive } from '../src/sim/tank-drive.js';
import { groundHeight, obstacleDistance, OBSTACLES, SCENERY } from '../src/sim/terrain.js';

/**
 * Plain hedges a tank pushes through (docs/hedge-gaps.md): which maps have
 * them, the drive meeting one (a wall when fast, a drag in a low gear when
 * slow; bocage solid), the gaps the host opens and a guest takes, and the
 * model drawing each piece where a gap can be found.
 */

const DT = 1 / 45;

afterEach(() => mendGaps());
afterAll(() => useMap(DEFAULT_MAP));

/** A hedge piece 30 m long across the way 25 m ahead of a tank at the training area's start (flat ground), soft or bocage. */
function hedgeAhead(soft: boolean): Obstacle[] {
  const o = block('hedge', 0, -25, 15, HEDGE_HALF, 0, 2.4);
  if (soft) o.soft = true;
  return [o];
}

/** Where the hedge's near face is, z: the tank drives towards -z. */
const FACE = -25 + HEDGE_HALF;
const FAR = -25 - HEDGE_HALF;

interface Run {
  t: TankDrive;
  /** The speed as the hull's bow reached the face, m/s, the fastest while in the hedge, and the gear as the hull's middle crossed its line. */
  atFace: number;
  fastestIn: number;
  gearAcross: number;
  /** The seconds to get the hull's middle past the far face, or Infinity. */
  through: number;
}

/** A tank from (0, z0) driven north at `throttle` with the automatic box, or in stick gear `stick` from `switchAt` (z) on. */
function run(obstacles: Obstacle[], throttle: number, z0 = 0, seconds = 60, stick?: { gear: number; switchAt: number }): Run {
  useMap(TRAINING);
  const t = createTankDrive(0, z0, 0);
  const c = createControls();
  c.left = c.right = throttle;
  const out: Run = { t, atFace: Number.NaN, fastestIn: 0, gearAcross: -1, through: Infinity };
  for (let n = 0; n < seconds * 45; n++) {
    if (stick && c.mode === 'auto' && t.z < stick.switchAt && t.toGear === 0 && t.gear !== 0) {
      c.mode = 'stick';
      c.gear = stick.gear as typeof c.gear;
      c.accel = 1;
      c.left = c.right = 0;
    }
    const z = t.z;
    stepDrive(t, c, DT, obstacles);
    if (z >= -25 && t.z < -25) out.gearAcross = t.gear;
    // The hull's bow is about 3 m ahead of its middle.
    if (Number.isNaN(out.atFace) && t.z - 3 < FACE + 0.3) out.atFace = Math.abs(t.speed);
    if (t.hedge > 0) out.fastestIn = Math.max(out.fastestIn, Math.abs(t.speed));
    if (t.z < FAR) {
      out.through = (n + 1) * DT;
      break;
    }
  }
  return out;
}

describe('which hedges a tank pushes through', () => {
  it('plain on the training area and the biathlon, bocage everywhere else', () => {
    for (const map of MAPS) {
      useMap(map);
      const plain = map === TRAINING || map === BIATHLON;
      expect(plainHedges(), map.id).toBe(plain);
      const hedges = SCENERY.obstacles.filter((o) => o.kind === 'hedge');
      expect(hedges.length, map.id).toBeGreaterThan(0);
      expect(softPieces(), map.id).toBe(plain ? hedges.length : 0);
      // Only hedges are ever soft.
      expect(
        OBSTACLES.filter((o) => o.soft && o.kind !== 'hedge'),
        map.id,
      ).toEqual([]);
    }
  });

  it("draws a plain hedge's trees as trunks of the layout, and tags each step of a run with its piece", () => {
    for (const map of [TRAINING, BIATHLON]) {
      useMap(map);
      const hedgerow = SCENERY.trees.filter((t) => t.hedgerow);
      expect(hedgerow.length, map.id).toBeGreaterThan(2);
      for (const tree of hedgerow) {
        // A trunk the tank stops against, in a hedge piece.
        const trunk = SCENERY.obstacles.find((o) => o.kind === 'tree' && o.x === tree.x && o.z === tree.z);
        expect(trunk, map.id).toBeDefined();
        const n: [number, number] = [0, 0];
        expect(Math.min(...SCENERY.obstacles.filter((o) => o.soft).map((o) => obstacleDistance(o, tree.x, tree.z, n)))).toBeLessThan(0);
      }
      for (const run of SCENERY.hedges) {
        expect(run.trees).toBe(0);
        expect(run.pieces?.length).toBe(run.points.length - 1);
        for (const k of run.pieces ?? []) expect(SCENERY.obstacles[k].soft).toBe(true);
      }
    }
  });

  it('keeps bocage hedge runs drawn whole, as before', () => {
    for (const map of MAPS.filter((m) => m !== TRAINING && m !== BIATHLON)) {
      useMap(map);
      for (const run of SCENERY.hedges) expect(run.pieces, map.id).toBeUndefined();
      expect(
        SCENERY.trees.some((t) => t.hedgerow),
        map.id,
      ).toBe(false);
    }
  });
});

describe('the drive against a plain hedge (src/sim/tank-drive.ts, src/sim/going.ts)', () => {
  it('wants a low gear: 2nd carries the drag, 3rd does not, and past walking pace it pushes back hard', () => {
    expect(GEAR_PUSH[2]).toBeGreaterThan(HEDGE_DRAG);
    expect(GEAR_PUSH[3]).toBeLessThan(HEDGE_DRAG);
    expect(HEDGE_PUSH_SPEED * 3.6).toBeCloseTo(GEARS[2].top * 3.6, 0);
    expect(hedgeDrag(0, 2)).toBe(0);
    expect(hedgeDrag(1, 1)).toBe(HEDGE_DRAG);
    expect(hedgeDrag(1, HEDGE_PUSH_SPEED + 1)).toBeGreaterThan(GEAR_PUSH[1]);
    expect(hedgeDrag(1, -3)).toBeCloseTo(hedgeDrag(1, 3), 9);
  });

  it('pushes through at walking pace in a low gear, with the automatic box', () => {
    const r = run(hedgeAhead(true), 1);
    expect(r.through).toBeLessThan(40);
    expect(r.atFace).toBeLessThanOrEqual(HEDGE_WALL_SPEED + 0.2);
    // Walking pace, 2nd at most.
    expect(r.fastestIn * 3.6).toBeLessThan(10);
    expect([1, 2]).toContain(r.gearAcross);
  });

  it('meets it as a wall when fast: slowed to 9 km/h at its face, then in', () => {
    const r = run(hedgeAhead(true), 1, 120);
    expect(r.through).toBeLessThan(60);
    expect(r.atFace).toBeLessThanOrEqual(HEDGE_WALL_SPEED + 0.2);
  });

  it('stalls or stops in 4th: it takes a low gear', () => {
    const r = run(hedgeAhead(true), 1, 120, 40, { gear: 4, switchAt: 40 });
    expect(r.through).toBe(Infinity);
    // In it, not through it.
    expect(r.t.z - 3).toBeLessThan(FACE);
  });

  it("scrapes past a hedgerow tree's trunk beside its way, and stops at one across its middle", () => {
    const tree = (x: number, hedgerow: boolean): Obstacle => ({
      ...block('tree', x, -25, TRUNK.oak, TRUNK.oak, 0, 12),
      ...(hedgerow ? { hedgerow } : {}),
    });
    // Its middle 1.6 m off the hull's: the trunk overlaps the hull's side by more than half a metre.
    const beside = 1.6;
    expect(beside - TRUNK.oak).toBeLessThan(FOOTPRINT.halfWidth - 0.5);
    expect(beside).toBeGreaterThan(TRUNK_GLANCE * FOOTPRINT.halfWidth);
    const scraped = run([...hedgeAhead(true), tree(beside, true)], 1);
    expect(scraped.through).toBeLessThan(40);
    // Pushed aside round it, a little.
    expect(Math.abs(scraped.t.x)).toBeGreaterThan(0.3);
    expect(Math.abs(scraped.t.x)).toBeLessThan(1.5);
    // Any other tree stops it there; a hedgerow one across the middle of its way does too.
    expect(run([...hedgeAhead(true), tree(beside, false)], 1, 0, 30).through).toBe(Infinity);
    expect(run([...hedgeAhead(true), tree(0.3, true)], 1, 0, 30).through).toBe(Infinity);
  });

  it("goes through the training area's hedges at a slant, though not always nearly along one", () => {
    useMap(TRAINING);
    const n: [number, number] = [0, 0];
    const soft = SCENERY.obstacles.filter((o) => o.soft);
    const through = (deg: number): number => {
      let ok = 0;
      let tries = 0;
      for (let p = 0; p < soft.length; p += Math.max(1, Math.floor(soft.length / 30))) {
        const piece = soft[p];
        for (const turn of [deg, -deg]) {
          mendGaps();
          const h = piece.yaw + (turn * Math.PI) / 180;
          const x0 = piece.x + Math.sin(h) * 12;
          const z0 = piece.z + Math.cos(h) * 12;
          if (OBSTACLES.some((o) => obstacleDistance(o, x0, z0, n) < 4)) continue;
          tries++;
          const t = createTankDrive(x0, z0, h);
          const c = createControls();
          c.left = c.right = 1;
          const found: number[] = [];
          for (let i = 0; i < 45 * 30; i++) {
            stepDrive(t, c, DT);
            const k = gapsAt(t.x, t.z, found);
            if (k) openGaps(found, k);
            if (Math.hypot(t.x - x0, t.z - z0) > 24) {
              ok++;
              break;
            }
          }
        }
      }
      mendGaps();
      return ok / tries;
    };
    // Square on, nearly all (a trunk dead ahead, or a wall beyond); up to 60° off, all of these (before, 71% at 60°: the
    // bow's corner met a hedgerow oak); nearly along it, often not.
    expect(through(0)).toBeGreaterThan(0.9);
    expect(through(35)).toBeGreaterThan(0.95);
    expect(through(60)).toBeGreaterThan(0.95);
    expect(through(80)).toBeLessThan(0.8);
  });

  it('stops at a bocage bank as at a wall', () => {
    const r = run(hedgeAhead(false), 1, 0, 30);
    expect(r.through).toBe(Infinity);
    expect(r.t.hedge).toBe(0);
    // The bow at the face, not in it.
    const n: [number, number] = [0, 0];
    expect(obstacleDistance(hedgeAhead(false)[0], r.t.x, r.t.z, n)).toBeGreaterThan(2.5);
  });
});

describe('gaps (src/sim/hedge-gaps.ts)', () => {
  it('opens the pieces the hull goes through, which then neither stop nor hide a tank', () => {
    useMap(TRAINING);
    const spot = practiceSpot(TRAINING.start.x, TRAINING.start.z)!;
    expect(spot).not.toBeNull();
    const piece = SCENERY.obstacles[spot.piece];
    expect(piece.soft).toBe(true);
    // Not yet: the hull's middle at the spot is well short of it.
    const found: number[] = [];
    expect(gapsAt(spot.x, spot.z, found)).toBe(0);
    // A sight line across the piece, a metre up, is hidden by it.
    const ax = Math.sin(piece.yaw);
    const az = Math.cos(piece.yaw);
    const a = [piece.x + ax * 20, groundHeight(piece.x + ax * 20, piece.z + az * 20) + 1, piece.z + az * 20] as const;
    const b = [piece.x - ax * 20, groundHeight(piece.x - ax * 20, piece.z - az * 20) + 1, piece.z - az * 20] as const;
    expect(obstaclesBlock(a, b)).toBe(true);
    // Drive in from the spot (the automatic box, flat out) until the middle is in reach.
    const t = createTankDrive(spot.x, spot.z, spot.heading);
    const c = createControls();
    c.left = c.right = 1;
    let n = 0;
    for (let i = 0; i < 45 * 40 && n === 0; i++) {
      stepDrive(t, c, DT);
      n = gapsAt(t.x, t.z, found);
    }
    expect(found.slice(0, n)).toContain(spot.piece);
    const before = OBSTACLES.length;
    expect(openGaps(found, n)).toBe(true);
    expect(openGaps(found, n)).toBe(false);
    expect(OBSTACLES.length).toBe(before - n);
    expect(OBSTACLES.includes(piece)).toBe(false);
    expect(obstaclesBlock(a, b)).toBe(false);
    expect(gapsAt(t.x, t.z, found)).toBe(0);
    // It drives on through.
    for (let i = 0; i < 45 * 20; i++) stepDrive(t, c, DT);
    expect(Math.hypot(t.x - spot.x, t.z - spot.z)).toBeGreaterThan(2 * 14);
    mendGaps();
    expect(OBSTACLES.length).toBe(before);
    expect(obstaclesBlock(a, b)).toBe(true);
  });

  it('breaks a piece only once the hull is well into it', () => {
    useMap(TRAINING);
    const k = SCENERY.obstacles.findIndex((o) => o.soft);
    const o = SCENERY.obstacles[k];
    const found: number[] = [];
    const ax = Math.sin(o.yaw);
    const az = Math.cos(o.yaw);
    // The hull's middle 3 m off the middle of its face: the bow touching, not through.
    expect(gapsAt(o.x + ax * (HEDGE_HALF + 3), o.z + az * (HEDGE_HALF + 3), found)).toBe(0);
    expect(gapsAt(o.x + ax * (HEDGE_HALF + GAP_REACH - 0.1), o.z + az * (HEDGE_HALF + GAP_REACH - 0.1), found)).toBe(1);
    expect(found[0]).toBe(k);
  });

  it('starts a piece falling as the nose meets it, away from the tank, before it breaks', () => {
    useMap(TRAINING);
    const k = SCENERY.obstacles.findIndex((o) => o.soft);
    const o = SCENERY.obstacles[k];
    const found: number[] = [];
    const ax = Math.sin(o.yaw);
    const az = Math.cos(o.yaw);
    // Square to it, facing it (forward is -Z turned by the heading), the bow `gap` m short of its face.
    const nose = Math.abs(FOOTPRINT.front);
    const at = (gap: number) => [o.x + ax * (HEDGE_HALF + nose + gap), o.z + az * (HEDGE_HALF + nose + gap)] as const;
    const heading = Math.atan2(ax, az);
    expect(pressedAt(...at(1), heading, found)).toBe(0);
    expect(pressedAt(...at(PRESS_REACH - 0.1), heading, found)).toBe(1);
    expect(found[0]).toBe(k);
    // Pressed, not yet broken: the hull's middle is still well short.
    expect(gapsAt(...at(PRESS_REACH - 0.1), [])).toBe(0);
    // Alongside it, 2 m off its face, nothing.
    const [sx, sz] = [o.x + ax * (HEDGE_HALF + FOOTPRINT.halfWidth + 2), o.z + az * (HEDGE_HALF + FOOTPRINT.halfWidth + 2)];
    expect(pressedAt(sx, sz, heading + Math.PI / 2, found)).toBe(0);
    // It falls across, away from the tank, whichever side the tank comes from.
    const [nx, nz] = at(0);
    const away = fallAway(k, nx, nz, [0, 0]);
    expect(away[0] * ax + away[1] * az).toBeCloseTo(-1, 9);
    const back = fallAway(k, o.x - (nx - o.x), o.z - (nz - o.z), [0, 0]);
    expect(back[0] * ax + back[1] * az).toBeCloseTo(1, 9);
    // The test hooks' spot: pressing, facing it, not breaking it.
    const p = pressSpot(k, nx, nz);
    expect(pressedAt(p.x, p.z, p.heading, found)).toBe(1);
    expect(gapsAt(p.x, p.z, [])).toBe(0);
    expect(Math.abs(Math.atan2(Math.sin(p.heading - heading), Math.cos(p.heading - heading)))).toBeLessThan(1e-9);
  });

  it("makes a guest's gaps the host's, and waits for the host's map", () => {
    useMap(TRAINING);
    const soft = SCENERY.obstacles.flatMap((o, i) => (o.soft ? [i] : []));
    takeGaps(TRAINING.id, [soft[0], soft[1], 0]);
    // A piece that isn't a plain hedge's is no gap.
    expect(gapsEvent()).toEqual({ t: 'hedge-gaps', map: TRAINING.id, pieces: [soft[0], soft[1]] });
    const version = hedgeGaps.version;
    takeGaps(TRAINING.id, [soft[1], soft[0]]);
    expect(hedgeGaps.version).toBe(version);
    takeGaps(TRAINING.id, []);
    expect(gapsEvent().pieces).toEqual([]);
    // For the biathlon while still on the training area: taken on getting there.
    useMap(TRAINING);
    useMap(BIATHLON);
    const there = SCENERY.obstacles.flatMap((o, i) => (o.soft ? [i] : []));
    useMap(TRAINING);
    takeGaps(BIATHLON.id, [there[2]]);
    expect(gapsEvent().pieces).toEqual([]);
    useMap(BIATHLON);
    expect(gapsEvent()).toEqual({ t: 'hedge-gaps', map: BIATHLON.id, pieces: [there[2]] });
    expect(OBSTACLES.includes(SCENERY.obstacles[there[2]])).toBe(false);
    // A new map: every hedge stands.
    useMap(TRAINING);
    expect(gapsEvent().pieces).toEqual([]);
    useMap(BIATHLON);
    expect(gapsEvent().pieces).toEqual([]);
    expect(OBSTACLES.includes(SCENERY.obstacles[there[2]])).toBe(true);
  });

  it('reads only a well-formed event', () => {
    expect(readGapsEvent({ t: 'hedge-gaps', map: 'training', pieces: [3, 9] })).toEqual({ map: 'training', pieces: [3, 9] });
    expect(readGapsEvent({ t: 'hedge-gaps', map: 'training', pieces: [3, -1] })).toBeNull();
    expect(readGapsEvent({ t: 'hedge-gaps', map: 'training', pieces: [1.5] })).toBeNull();
    expect(readGapsEvent({ t: 'hedge-gaps', pieces: [] })).toBeNull();
    expect(readGapsEvent({ t: 'hedge-gaps', map: 'training' })).toBeNull();
  });
});

describe("the hedges' model (src/scene-assets/scenery.scene-asset.ts)", () => {
  it('draws a plain hedge a piece at a time, each tagged, where the merged ground finds it', () => {
    useMap(TRAINING);
    const run = SCENERY.hedges.find((r) => (r.pieces?.length ?? 0) >= 3)!;
    const parts = hedgeParts(run, TRAINING.scenery!.palette);
    expect(parts.map((p) => p.tag)).toEqual(run.pieces);
    const ranges = taggedRanges(parts);
    const merged = mergeParts(parts);
    const position = merged.getAttribute('position');
    let start = 0;
    for (let i = 0; i < ranges.length; i += 3) {
      expect(ranges[i + 1]).toBe(start);
      start += ranges[i + 2];
      // Every vertex of the piece's range lies along its own piece.
      const o = SCENERY.obstacles[ranges[i]];
      const n: [number, number] = [0, 0];
      for (let v = ranges[i + 1]; v < start; v++) expect(obstacleDistance(o, position.getX(v), position.getZ(v), n)).toBeLessThan(0.5);
    }
    expect(start).toBe(position.count);
  });
});
