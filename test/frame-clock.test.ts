import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { FrameClock, IWSDK_DELTA_CAP } from '../src/sim/frame-clock.js';

describe('frame clock', () => {
  let clock: FrameClock;
  beforeEach(() => {
    clock = new FrameClock();
  });

  it("takes IWSDK's delta on the first frame", () => {
    expect(clock.frameDelta(0.1, 5)).toBe(0.1);
    expect(new FrameClock().frameDelta(0.011, 5)).toBe(0.011);
  });

  it("trusts a delta below IWSDK's cap (a headset frame)", () => {
    clock.frameDelta(0.011, 1);
    expect(clock.frameDelta(0.0111, 1.0111)).toBe(0.0111);
  });

  it('gives back the real step when IWSDK capped the delta (a slow CI frame)', () => {
    clock.frameDelta(0.011, 1);
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 1.4)).toBeCloseTo(0.4, 9);
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 1.55)).toBeCloseTo(0.15, 9);
  });

  it("keeps a capped delta when the gap isn't longer", () => {
    clock.frameDelta(0.011, 1);
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 1.05)).toBe(IWSDK_DELTA_CAP);
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 0.5)).toBe(IWSDK_DELTA_CAP);
  });

  it("keeps ecs_step's chosen delta though its time goes by the wall clock", () => {
    clock.frameDelta(0.011, 1);
    expect(clock.frameDelta(1 / 72, 4)).toBe(1 / 72);
    expect(clock.frameDelta(1 / 72, 9)).toBe(1 / 72);
  });

  it('hands every system the same step in one frame, whichever runs first', () => {
    clock.frameDelta(0.011, 1);
    const first = clock.frameDelta(IWSDK_DELTA_CAP, 1.3);
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 1.3)).toBe(first);
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 1.3)).toBeCloseTo(0.3, 9);
  });

  it('starts again after a reset', () => {
    clock.frameDelta(0.011, 1);
    clock.reset();
    expect(clock.frameDelta(IWSDK_DELTA_CAP, 9)).toBe(IWSDK_DELTA_CAP);
  });

  it("is used by every system that reads IWSDK's delta", () => {
    const root = new URL('../src/', import.meta.url);
    const offenders: string[] = [];
    let systems = 0;
    const walk = (dir: URL): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir));
        else if (entry.name.endsWith('.ts')) {
          const source = readFileSync(new URL(entry.name, dir), 'utf8');
          if (!source.includes('createSystem(')) continue;
          // A system's update(delta, time) that uses its first argument.
          for (const m of source.matchAll(/^ {2}update\(([A-Za-z]\w*): number(?:, (\w+): number)?\): void \{\n(.*)$/gm)) {
            systems++;
            const [, delta, time, next] = m;
            if (next.trim() !== `const delta = frameDelta(${delta}, ${time});`)
              offenders.push(`${entry.name}: update(${delta}${time ? `, ${time}` : ''})`);
          }
        }
      }
    };
    walk(root);
    expect(systems).toBeGreaterThan(40);
    expect(offenders, 'start update() with `const delta = frameDelta(iwsdkDelta, time);` (src/sim/frame-clock.ts)').toEqual([]);
  });
});
