import { Box3 } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { createAllyTank } from '../src/scene-assets/ally-tank.scene-asset.js';
import { triangleCount } from '../src/scene-assets/lowpoly.js';
import { createTankRemains, createTankRemainsMeshes, REMAINS_HEIGHT, REMAINS_REACH } from '../src/scene-assets/tank-remains.scene-asset.js';
import { CTF } from '../src/sim/ctf.js';

// What a replaced tank leaves in capture the flag (docs/ctf.md, "Wrecks"): low enough to hide nothing, cheap to draw.
describe("a replaced tank's remains", () => {
  it('lie low on the ground within the burnt patch, well under a tank', () => {
    const hullTop = new Box3().setFromObject(createAllyTank().hull).max.y;
    for (const team of [0, 1] as const) {
      const box = new Box3().setFromObject(createTankRemains(team));
      expect(box.max.y).toBeLessThanOrEqual(REMAINS_HEIGHT);
      expect(box.max.y).toBeLessThan(hullTop / 2);
      expect(box.min.y).toBeGreaterThan(-0.2);
      for (const v of [box.min.x, box.max.x, box.min.z, box.max.z]) expect(Math.abs(v)).toBeLessThanOrEqual(REMAINS_REACH);
    }
  });

  it('cost little: a few hundred triangles, one instanced mesh a side with room for every remains kept', () => {
    for (const team of [0, 1] as const) expect(triangleCount(createTankRemains(team).geometry)).toBeLessThan(600);
    const { ally, enemy } = createTankRemainsMeshes(CTF.wrecks);
    expect(ally.instanceMatrix.count).toBe(CTF.wrecks);
    expect(enemy.instanceMatrix.count).toBe(CTF.wrecks);
    expect(ally.count + enemy.count).toBe(0);
  });
});
