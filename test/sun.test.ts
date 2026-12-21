import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLOB, BLOB_FOOTPRINTS, type BlobKind, blobAway, blobScale, blobShape, SUMMER_SUN } from '../src/sim/sun.js';
import { MAPS } from '../src/sim/maps/map-list.js';

describe('the sun and the blob shadows (docs/sun.md)', () => {
  it('shines from above on every map, the sky turned down beside it', () => {
    for (const map of MAPS) {
      const sun = map.look.sun;
      expect(sun, map.id).toBeDefined();
      expect(sun.from[1], map.id).toBeGreaterThan(0);
      expect(sun.intensity, map.id).toBeGreaterThan(0);
      expect(sun.sky, map.id).toBeGreaterThan(0.5);
      expect(sun.sky, map.id).toBeLessThanOrEqual(1);
    }
    expect(SUMMER_SUN.color).toBe(0xfff0d8);
  });

  it('pushes each blob away from the sun along the ground', () => {
    const away = blobAway(SUMMER_SUN.from, [0, 0]);
    expect(Math.hypot(away[0], away[1])).toBeCloseTo(BLOB.away, 9);
    // The sun is to the west-south-west (-x, +z): the shadow falls east-north-east.
    expect(away[0]).toBeGreaterThan(0);
    expect(away[1]).toBeLessThan(0);
    expect(blobAway([0, 1, 0], [9, 9])).toEqual([0, 0]);
  });

  it('is a closed patch facing up, darkest in the middle and fading to nothing at its edge', () => {
    const { positions, alphas, indices } = blobShape();
    expect(indices.length % 3).toBe(0);
    expect(alphas[0]).toBe(BLOB.alphas[0]);
    let edge = 0;
    let maxReach = 0;
    for (let i = 0; i < alphas.length; i++) {
      expect(positions[i * 3 + 1]).toBe(0);
      // On the squircle |x|^n + |z|^n = r^n.
      const reach =
        (Math.abs(positions[i * 3]) ** BLOB.squareness + Math.abs(positions[i * 3 + 2]) ** BLOB.squareness) ** (1 / BLOB.squareness);
      maxReach = Math.max(maxReach, reach);
      if (alphas[i] === 0) {
        edge++;
        expect(reach).toBeCloseTo(1, 5);
      }
    }
    expect(edge).toBe(BLOB.segments);
    expect(maxReach).toBeCloseTo(1, 5);
    // Darker inwards.
    for (let r = 1; r < BLOB.alphas.length; r++) expect(BLOB.alphas[r]).toBeLessThan(BLOB.alphas[r - 1]);
    // Every triangle faces up (counter-clockwise seen from above: +y normal) and every point is used.
    const used = new Set<number>();
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
      used.add(a).add(b).add(c);
      const abx = positions[b * 3] - positions[a * 3];
      const abz = positions[b * 3 + 2] - positions[a * 3 + 2];
      const acx = positions[c * 3] - positions[a * 3];
      const acz = positions[c * 3 + 2] - positions[a * 3 + 2];
      // y of (b - a) x (c - a)
      expect(abz * acx - abx * acz).toBeGreaterThan(0);
    }
    expect(used.size).toBe(alphas.length);
  });

  it("covers each thing's footprint, the margin past it", () => {
    for (const kind of Object.keys(BLOB_FOOTPRINTS) as BlobKind[]) {
      const f = BLOB_FOOTPRINTS[kind];
      const [sx, sz] = blobScale(kind, [0, 0]);
      expect(sx).toBeCloseTo(f.halfX + BLOB.margin, 9);
      expect(sz).toBeCloseTo(f.halfZ + BLOB.margin, 9);
      // Longer than wide: every one of them is a vehicle or a gun on its trails.
      expect(f.halfZ).toBeGreaterThanOrEqual(f.halfX);
    }
  });

  it("matches the models' outlines (their bounds, less barrels, trails and wreck debris)", async () => {
    const { Box3 } = await import('@iwsdk/core');
    const { createAllyTank } = await import('../src/scene-assets/ally-tank.scene-asset.js');
    const { createEnemyTank } = await import('../src/scene-assets/enemy-tank.scene-asset.js');
    const { createTruck } = await import('../src/scene-assets/escort-truck.scene-asset.js');
    const { createHull } = await import('../src/scene-assets/cabin.scene-asset.js');
    const { HULL_OUTSIDE_NAME } = await import('../src/scene-assets/cabin.scene-asset.js');
    const bounds = (o: Parameters<Box3['setFromObject']>[0]) => new Box3().setFromObject(o);
    const outside = createHull().getObjectByName(HULL_OUTSIDE_NAME)!;
    const cases: [BlobKind, InstanceType<typeof Box3>][] = [
      ['ally', bounds(createAllyTank().hull)],
      ['enemyTank', bounds(createEnemyTank(0).hull)],
      ['truck', bounds(createTruck(0))],
      ['own', bounds(outside)],
    ];
    for (const [kind, box] of cases) {
      const f = BLOB_FOOTPRINTS[kind];
      // Within 30 cm of the model's half width and half length (the patch's margin hides the rest).
      expect(Math.abs(f.halfX - (box.max.x - box.min.x) / 2), kind).toBeLessThan(0.3);
      expect(Math.abs(f.halfZ - (box.max.z - box.min.z) / 2), kind).toBeLessThan(0.35);
      // On the ground under it.
      expect(Math.abs(f.y - box.min.y), kind).toBeLessThan(0.05);
    }
  });

  it("is pulled towards the eye by more than the depth buffer's step, so it never flickers against the ground", () => {
    const source = readFileSync(new URL('../src/scene-assets/blob-shadows.ts', import.meta.url), 'utf8');
    const near = Number(/const PULL_NEAR = ([\d.e-]+);/.exec(source)?.[1]);
    const square = Number(/const PULL_SQUARE = ([\d.e-]+);/.exec(source)?.[1]);
    expect(near).toBeGreaterThan(0);
    expect(square).toBeGreaterThan(0);
    // A 24-bit depth buffer with the 5 cm near plane: its step at distance d is about d² / (near · 2²⁴).
    const CAMERA_NEAR = 0.05;
    for (const d of [5, 50, 150, 300, 500, 780]) {
      const step = (d * d) / (CAMERA_NEAR * 2 ** 24);
      const pull = near + square * d * d;
      expect(pull, `${d} m`).toBeGreaterThan(2 * step);
      // Never so far it shows through a vehicle's lower edge near by: under 4 cm out to 50 m.
      if (d <= 50) expect(pull, `${d} m`).toBeLessThan(0.04);
    }
  });

  it("keeps the sun out of the cabin, whose own light doesn't dim with the sky beside it", () => {
    const source = readFileSync(new URL('../src/scene-assets/cabin-light.ts', import.meta.url), 'utf8');
    expect(source).toContain('reflectedLight.directDiffuse = vec3(0.0);');
    expect(source).toContain('reflectedLight.directSpecular = vec3(0.0);');
    expect(source).toContain('cabinLit /= max(envMapIntensity');
  });

  it('lays a blob under every kind of thing that stands on the ground', () => {
    const calls = (file: string) =>
      readFileSync(new URL(`../src/systems/${file}`, import.meta.url), 'utf8').match(/castsBlob\([^)]*\)/g) ?? [];
    expect(calls('units-system.ts').length).toBe(6);
    expect(calls('enemy-system.ts').length).toBe(6);
    expect(calls('escort-system.ts').length).toBe(2);
    expect(calls('ctf-system.ts').length).toBe(2);
  });
});
