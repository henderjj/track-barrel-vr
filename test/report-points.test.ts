import { afterAll, describe, expect, it } from 'vitest';
import { AMBUSH_GROUND } from '../src/sim/maps/ambush.js';
import { AMBUSH } from '../src/sim/ambush.js';
import { FIELD_MAP } from '../src/sim/field-map.js';
import { HILL } from '../src/sim/hill.js';
import { activeMap, useMap } from '../src/sim/maps/active-map.js';
import { CONVOY, convoyPoint, ESCORT_MAP } from '../src/sim/maps/escort.js';
import { HILL_MAP } from '../src/sim/maps/hill.js';
import type { MapDef } from '../src/sim/maps/map-def.js';
import { DEFAULT_MAP } from '../src/sim/maps/map-list.js';
import { pathBlocked, pathLength, planPath } from '../src/sim/nav-path.js';
import {
  applyReport,
  catchUpReportRun,
  createReportRun,
  marchBriefing,
  POSITION_REACH,
  reportCall,
  reportDone,
  reportEvent,
  reportNextLine,
  reportTally,
  reportTasks,
  ROUTE_MISSIONS,
  ROUTES,
  type RouteMission,
  startReportRun,
  stepReportRun,
  stopReportRun,
} from '../src/sim/report-points.js';

/** Drive straight from (x, z) to (tx, tz) at 5 m/s in 0.1 s steps, stepping the run; the steps it returned. */
function driveTo(s: ReturnType<typeof createReportRun>, from: [number, number], tx: number, tz: number, out: string[]): [number, number] {
  let [x, z] = from;
  for (let i = 0; i < 100000; i++) {
    const dx = tx - x;
    const dz = tz - z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) break;
    const step = Math.min(d, 0.5);
    const nx = x + (dx / d) * step;
    const nz = z + (dz / d) * step;
    const r = stepReportRun(s, x, z, nx, nz, 0.1);
    if (r) out.push(r);
    x = nx;
    z = nz;
  }
  return [x, z];
}

afterAll(() => useMap(DEFAULT_MAP));

/** The map each mission marches on: Hold the hill on its own since F5.14, the ambush since F5.15, the escort since F5.16. */
function mapOf(m: RouteMission): MapDef {
  return m === 'hill' ? HILL_MAP : m === 'escort' ? ESCORT_MAP : AMBUSH_GROUND;
}

/** A mission's SP: its map's start. */
function spOf(m: RouteMission): [number, number] {
  const { x, z } = mapOf(m).start;
  return [x, z];
}

/** March a route from SP, straight from point to point. */
function march(m: RouteMission): { s: ReturnType<typeof createReportRun>; steps: string[] } {
  const s = createReportRun();
  startReportRun(s, m, true);
  const steps: string[] = [];
  let at: [number, number] = spOf(m);
  for (const p of ROUTES[m].points) at = driveTo(s, at, p.x, p.z, steps);
  return { s, steps };
}

describe('mission report points (F2.12b)', () => {
  it('puts every route on the map, on clear ground, with a way from SP through each point', () => {
    for (const m of ROUTE_MISSIONS) {
      // Each on its mission's map: the escort's on the convoy road (F5.16).
      useMap(mapOf(m));
      const route = ROUTES[m];
      let [fx, fz] = spOf(m);
      for (const p of route.points) {
        expect(p.x).toBeGreaterThan(FIELD_MAP.west);
        expect(p.x).toBeLessThan(FIELD_MAP.east);
        expect(p.z).toBeGreaterThan(FIELD_MAP.north);
        expect(p.z).toBeLessThan(FIELD_MAP.south);
        expect(pathBlocked(p.x, p.z), `${m} ${p.label}`).toBe(false);
        const path = planPath(fx, fz, p.x, p.z);
        expect(path.length, `${m} way to ${p.label}`).toBeGreaterThan(0);
        // The way round isn't much longer than the straight line: the points sit on open going.
        expect(pathLength(fx, fz, path)).toBeLessThan(Math.hypot(p.x - fx, p.z - fz) * 1.5 + 30);
        fx = p.x;
        fz = p.z;
      }
      for (const x of [route.start.a[0], (route.start.a[0] + route.start.b[0]) / 2, route.start.b[0]]) expect(pathBlocked(x, route.start.a[1])).toBe(false);
      // The start line lies across the way north from SP, 30 m ahead.
      expect(route.start.a[1] - spOf(m)[1]).toBe(-30);
    }
    useMap(DEFAULT_MAP);
  });

  it('ends the marches on the missions\' own start points', () => {
    const hill = ROUTES.hill.points[ROUTES.hill.points.length - 1];
    expect([hill.x, hill.z]).toEqual([HILL.startX, HILL.reverseZ]);
    expect(hill.r).toBe(POSITION_REACH);
    const ambush = ROUTES.ambush.points[ROUTES.ambush.points.length - 1];
    expect([ambush.x, ambush.z]).toEqual([AMBUSH.x, AMBUSH.z]);
    expect(ROUTES.escort.position).toBe(false);
  });

  it('counts the start line crossed going north only', () => {
    const s = createReportRun();
    startReportRun(s, 'hill', true);
    // Relative to the hill's SP (its own map since F5.14).
    const [ox, oz] = spOf('hill');
    // Southward across it: nothing.
    expect(stepReportRun(s, ox, oz - 40, ox, oz - 20, 0.1)).toBeNull();
    // Beside it, past its end: nothing.
    expect(stepReportRun(s, ox + 30, oz - 20, ox + 30, oz - 40, 0.1)).toBeNull();
    expect(s.slAt).toBe(-1);
    // An RP reached before the line doesn't count.
    const rp1 = ROUTES.hill.points[0];
    expect(stepReportRun(s, rp1.x, rp1.z + 5, rp1.x, rp1.z - 5, 0.1)).toBeNull();
    expect(s.next).toBe(0);
    expect(stepReportRun(s, ox + 5, oz - 25, ox + 5, oz - 35, 0.1)).toBe('sl');
    expect(s.slAt).toBeCloseTo(0.4);
    expect(reportCall(s, 'sl')).toBe('Crossed the start line, 0:00');
  });

  it('passes the points in order, and the last on a march is the position', () => {
    for (const m of ['hill', 'ambush'] as const) {
      const { s, steps } = march(m);
      expect(steps).toEqual(['sl', 'rp', 'rp', 'position']);
      expect(reportDone(s)).toBe(true);
      expect(s.march).toBe(false);
      expect(s.times).toHaveLength(3);
      expect(s.times[0]).toBeLessThan(s.times[1]);
      expect(reportCall(s, 'position')).toMatch(/^RP3: in position, \d+:\d\d$/);
      expect(reportTally(s)).toBe('Reports: SL, 3 of 3 RPs');
      // Nothing more once done.
      expect(stepReportRun(s, 0, 0, 0, -50, 0.1)).toBeNull();
    }
    // Skipping RP1 for RP2 doesn't count RP2.
    const s = createReportRun();
    startReportRun(s, 'ambush', true);
    const [spx, spz] = spOf('ambush');
    stepReportRun(s, spx, spz - 20, spx, spz - 40, 0.1);
    expect(s.slAt).toBeGreaterThanOrEqual(0);
    const rp2 = ROUTES.ambush.points[1];
    expect(stepReportRun(s, rp2.x, rp2.z + 10, rp2.x, rp2.z, 0.1)).toBeNull();
    expect(s.next).toBe(0);
  });

  it('runs the convoy\'s route along its road without a position (F5.16: out of Long Wood, the village, the bridge)', () => {
    const s = createReportRun();
    startReportRun(s, 'escort', true);
    expect(s.march).toBe(false);
    const steps: string[] = [];
    let at: [number, number] = [ESCORT_MAP.start.x, ESCORT_MAP.start.z];
    // Up the road in 20 m steps.
    for (let d = 20; d <= CONVOY.bridgeD + 80; d += 20) {
      const p = convoyPoint(d);
      at = driveTo(s, at, p.x, p.z, steps);
    }
    expect(steps).toEqual(['sl', 'rp', 'rp', 'rp']);
    expect(reportNextLine(s)).toBe('');
    expect(reportCall(s, 'rp')).toMatch(/^Passing RP3, /);
  });

  it('credits what a route began past (Escort → Ambush, out of Long Wood)', () => {
    const s = createReportRun();
    startReportRun(s, 'escort', false);
    const near = convoyPoint(CONVOY.woodEndD + 10);
    catchUpReportRun(s, near.z);
    expect(s.slAt).toBe(0);
    // RP1 (the end of Long Wood) is within reach there: passed, and called, on the first step.
    expect(s.next).toBe(0);
    expect(stepReportRun(s, near.x, near.z, near.x, near.z, 0.1)).toBe('rp');
    expect(reportNextLine(s)).toMatch(/^Report: RP2 at \d{6}$/);
    const past = createReportRun();
    startReportRun(past, 'escort', false);
    catchUpReportRun(past, convoyPoint(CONVOY.ambushD).z);
    expect(past.next).toBe(1);
    const fresh = createReportRun();
    startReportRun(fresh, 'escort', false);
    catchUpReportRun(fresh, ESCORT_MAP.start.z);
    expect(fresh.slAt).toBe(-1);
    expect(reportNextLine(fresh)).toBe('Report: cross the SL');
  });

  it('gives the board its lines and the sign its briefing', () => {
    const s = createReportRun();
    expect(reportTasks(s)).toEqual([]);
    // Grid references are read on each mission's own map.
    useMap(mapOf('hill'));
    startReportRun(s, 'hill', true);
    const lines = reportTasks(s);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('Next: cross the SL');
    expect(lines[1]).toMatch(/^Then: RP1 at \d{6}$/);
    expect(lines[2]).toBe('Reports: SL not crossed, 0 of 3 RPs');
    const [ox, oz] = spOf('hill');
    stepReportRun(s, ox, oz - 20, ox, oz - 40, 0.1);
    for (const p of ROUTES.hill.points.slice(0, 2)) stepReportRun(s, p.x, p.z + 5, p.x, p.z - 5, 0.1);
    expect(reportTasks(s)[0]).toMatch(/^Next: RP3 \(position\) at \d{6}$/);
    useMap(mapOf('ambush'));
    const [title, line] = marchBriefing('ambush');
    expect(title).toBe('Approach march: Ambush a column');
    expect(line).toMatch(/^Cross the SL, report RP1, RP2, take up position at RP3 \(\d{6}\)$/);
    useMap(DEFAULT_MAP);
  });

  it('sends the run whole, and a guest takes only newer ones', () => {
    const { s } = march('hill');
    const guest = createReportRun();
    expect(applyReport(guest, JSON.parse(JSON.stringify(reportEvent(s))))).toBe(true);
    expect(guest).toEqual(s);
    expect(applyReport(guest, reportEvent(s))).toBe(false);
    expect(applyReport(guest, { ...reportEvent(s), v: s.v + 1, m: 'tank' })).toBe(false);
    expect(applyReport(guest, { ...reportEvent(s), v: s.v + 1, times: ['x'] })).toBe(false);
    expect(applyReport(guest, { ...reportEvent(s), v: s.v + 1, next: 99 })).toBe(true);
    expect(guest.next).toBe(3);
    stopReportRun(s);
    expect(s.mission).toBe('');
    expect(applyReport(guest, reportEvent(s))).toBe(false);
    s.v = guest.v + 1;
    expect(applyReport(guest, reportEvent(s))).toBe(true);
    expect(guest.mission).toBe('');
  });
});
