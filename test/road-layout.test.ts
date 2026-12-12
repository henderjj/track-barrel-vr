import { describe, expect, it } from 'vitest';
import { roadOffset } from '../src/sim/map-roads.js';
import { AMBUSH_ROADS, FARM_X, ROAD_Z } from '../src/sim/maps/ambush.js';
import type { MapRoad } from '../src/sim/maps/map-def.js';
import { MAPS } from '../src/sim/maps/map-list.js';
import { FILLET, roadChains, roadLayout } from '../src/sim/road-layout.js';

/**
 * How a map's own roads are drawn (src/sim/road-layout.ts; John 2026-12-12:
 * "the outer radius of road bends look messy, especially at junctions").
 */

const withRoads = MAPS.filter((m) => (m.roads?.length ?? 0) > 0);

describe('road layout', () => {
  it('has maps with roads to check', () => {
    expect(withRoads.map((m) => m.id).sort()).toEqual(['ambush', 'escort', 'two-farms']);
  });

  for (const map of withRoads) {
    const roads = map.roads as readonly MapRoad[];
    const { ribbons, fans } = roadLayout(roads);

    it(`${map.id}: draws each run of stretches as one ribbon`, () => {
      expect(ribbons.length).toBe(roadChains(roads).length);
      // A rounded road is many stretches but few ribbons.
      if (map.id !== 'ambush') expect(ribbons.length * 10).toBeLessThan(roads.length);
    });

    it(`${map.id}: keeps a bend's outside a smooth line, its edges never folding back`, () => {
      for (const r of ribbons) {
        for (let k = 1; k < r.mid.length; k++) {
          const mx = r.mid[k][0] - r.mid[k - 1][0];
          const mz = r.mid[k][1] - r.mid[k - 1][1];
          for (const edge of [r.left, r.right]) {
            const ex = edge[k][0] - edge[k - 1][0];
            const ez = edge[k][1] - edge[k - 1][1];
            expect(ex * mx + ez * mz, `${map.id} ribbon at ${r.mid[k].map((v) => v.toFixed(0))}`).toBeGreaterThan(0);
          }
        }
        // Each edge point stands the road's half from its middle line (a bend's mitre) or on another road (an end cut along it).
        for (let k = 0; k < r.mid.length; k++) {
          for (const p of [r.left[k], r.right[k]]) expect(roadOffset(roads, p[0], p[1])).toBeLessThanOrEqual(r.half + 1e-6);
        }
      }
    });

    it(`${map.id}: nothing drawn stands out past a road, but a junction's rounded corners`, () => {
      const most = Math.max(...roads.map((r) => r.half));
      for (const f of fans) {
        for (const p of [f.centre, ...f.rim]) {
          // A corner's fill reaches no further out than its curve: well within its radius of the roads' edges.
          expect(roadOffset(roads, p[0], p[1])).toBeLessThan(most + FILLET * 0.75);
        }
      }
    });
  }

  it('rounds both corners of the ambush farm road\'s T on the main road, and runs the farm road only to the main road\'s middle', () => {
    const { ribbons, fans } = roadLayout(AMBUSH_ROADS);
    expect(fans).toHaveLength(2);
    for (const f of fans) {
      // A square corner rounded to FILLET: the curve's middle is FILLET (1/sin 45° - 1) from the corner the edges make.
      const cx = f.centre[0] < FARM_X ? FARM_X - 3.5 : FARM_X + 3.5;
      const cz = ROAD_Z - 3.5;
      const mid = f.rim[f.rim.length >> 1];
      expect(Math.hypot(mid[0] - cx, mid[1] - cz)).toBeCloseTo(FILLET * (Math.SQRT2 - 1), 0);
    }
    const farmRoad = ribbons.find((r) => r.mid[0][0] === FARM_X);
    expect(farmRoad?.mid[0][1]).toBeCloseTo(ROAD_Z, 6);
  });
});
