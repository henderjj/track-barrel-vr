import { describe, expect, it } from 'vitest';
import { HULL, TURRET } from '../src/sim/cabin.js';
import { insideHull, insideTurret, outsideTriangles } from '../src/sim/lens-cull.js';

describe('the cabin insides the lenses leave out', () => {
  it('counts the walls’ inner faces as inside the hull, and their outer faces and the roof’s top as outside', () => {
    expect(insideHull(0, 1, 0)).toBe(true);
    expect(insideHull(HULL.halfWidth, 1, 0)).toBe(true);
    expect(insideHull(HULL.halfWidth + HULL.wall, 1, 0)).toBe(false);
    expect(insideHull(0, HULL.roof, 0)).toBe(true);
    expect(insideHull(0, HULL.roof + HULL.wall, 0)).toBe(false);
    expect(insideHull(0, 1, HULL.rear + HULL.wall)).toBe(false);
    // Ahead of the driver's hood face, on the glacis, is outside.
    expect(insideHull(0, 1.3, -2.2)).toBe(false);
  });

  it('counts the basket inside the turret whichever way it faces, and the turret’s rounded foot as outside', () => {
    expect(insideTurret(0, 1, TURRET.ringRadius - 0.01)).toBe(true);
    expect(insideTurret(0.7, 1, 0.7)).toBe(false);
    expect(insideTurret(0, 2, 0.5)).toBe(true);
    // The cast turret's outside just over the hull roof, 92 cm out (seen headless from the driver's periscope).
    expect(insideTurret(-0.91, 1.55, 0.12)).toBe(false);
    expect(insideTurret(0, TURRET.roof + HULL.wall, 0)).toBe(false);
  });

  it('keeps every triangle with a corner outside, indexed or not', () => {
    const inside = (x: number) => x < 1;
    // Vertices: 0-2 inside, 3 outside.
    const position = [0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 2, 0, 0];
    expect([...outsideTriangles(position, [0, 1, 2, 0, 1, 3], inside)]).toEqual([0, 1, 3]);
    const soup = [0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0, 2, 0, 0];
    expect([...outsideTriangles(soup, null, inside)]).toEqual([3, 4, 5]);
  });
});
