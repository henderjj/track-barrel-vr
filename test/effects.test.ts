import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createDustTrail,
  DUST_OF,
  dustRate,
  EFFECTS_WIND,
  gunBlast,
  PUFF_KINDS,
  PUFF_MAX,
  PUFFS,
  Puffs,
  shellStrike,
  srgbToLinear,
  trackDust,
  TRACK_DUST,
} from '../src/sim/effects.js';
import { SURFACES } from '../src/sim/ground-surface.js';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings.js';
import { LIVE_ITEMS } from '../src/live-settings.js';
import { DEFAULT_TONE, neutralTone, parseTone, TONE_EXPOSURE, TONES } from '../src/sim/tone.js';

const FOOT = { gauge: 1.41, rear: 3.1, front: 2.75 };

describe('battle effects (F6.2, docs/effects.md)', () => {
  it('has a look for every kind of puff, each short-lived and growing or shrinking within reason', () => {
    expect(PUFF_KINDS.length).toBe(Object.keys(PUFFS).length);
    for (const kind of PUFF_KINDS) {
      const spec = PUFFS[kind];
      expect(spec.life, kind).toBeGreaterThan(0.1);
      expect(spec.life, kind).toBeLessThanOrEqual(8);
      expect(spec.size[1], kind).toBeLessThan(5);
      expect(spec.density, kind).toBeGreaterThan(0);
      expect(spec.density, kind).toBeLessThanOrEqual(1);
    }
    // Only fire and sparks glow by their own light.
    expect(PUFF_KINDS.filter((k) => PUFFS[k].glow > 0).sort()).toEqual(['fire', 'spark']);
  });

  it('lays puffs in a ring of slots, the oldest giving way', () => {
    const p = new Puffs(7);
    for (let i = 0; i < PUFF_MAX + 10; i++) p.lay('dust', i, 0, 0, 0, 0, 0);
    expect(p.count()).toBe(PUFF_MAX);
    // The first ten slots hold the newest.
    expect(p.x[0]).toBe(PUFF_MAX);
    expect(p.x[9]).toBe(PUFF_MAX + 9);
    expect(p.laid.dust).toBe(PUFF_MAX + 10);
  });

  it('grows, drifts on the wind, thins away and empties its slot at the end of its life', () => {
    const p = new Puffs(3);
    const i = p.lay('dust', 0, 1, 0, 0, 0, 0);
    const r0 = p.radius(i);
    expect(p.fade(i)).toBe(0);
    p.step(0.3);
    expect(p.fade(i)).toBeGreaterThan(0.3);
    expect(p.radius(i)).toBeGreaterThan(r0);
    expect(p.x[i]).toBeGreaterThan(0);
    expect(Math.sign(p.x[i])).toBe(Math.sign(EFFECTS_WIND[0]));
    expect(p.y[i]).toBeGreaterThan(1);
    const middle = p.fade(i);
    for (let t = 0; t < 30 && p.alive(i); t++) p.step(0.1);
    expect(middle).toBeGreaterThan(0);
    expect(p.alive(i)).toBe(false);
    expect(p.fade(i)).toBe(0);
  });

  it('throws clods up and lets them fall back', () => {
    const p = new Puffs(5);
    const i = p.lay('clod', 0, 0, 0, 0, 8, 0);
    let top = 0;
    for (let t = 0; t < 10; t++) {
      p.step(0.1);
      top = Math.max(top, p.y[i]);
    }
    expect(top).toBeGreaterThan(2);
    expect(p.y[i]).toBeLessThan(top);
  });

  it("fires a gun's smoke round the bore, a flash only if asked, and blast dust only off dry ground near it", () => {
    const p = new Puffs(11);
    gunBlast(p, [0, 2.4, -5], [0, 0, -1], 0, 'dirt', 'tank', true);
    expect(p.laid.muzzle).toBe(7);
    expect(p.laid.fire).toBe(1);
    expect(p.laid.blast).toBe(5);
    // Every smoke puff starts off the bore's line, ahead of the muzzle, moving on along it.
    for (let i = 0; i < PUFF_MAX; i++) {
      if (!p.alive(i) || PUFF_KINDS[p.kind[i]] !== 'muzzle') continue;
      expect(Math.hypot(p.x[i], p.y[i] - 2.4)).toBeGreaterThan(0.2);
      expect(p.z[i]).toBeLessThan(-5);
      expect(p.vz[i]).toBeLessThan(0);
    }
    const q = new Puffs(11);
    gunBlast(q, [0, 2.4, -5], [0, 0, -1], 0, 'mud', 'gun');
    expect(q.laid.fire).toBe(0);
    expect(q.laid.blast).toBe(0);
    const high = new Puffs(11);
    gunBlast(high, [0, 9, -5], [0, 0, -1], 0, 'dirt');
    expect(high.laid.blast).toBe(0);
  });

  it('throws up what each strike would: dirt and clods, sparks and smoke off armour, fire and black smoke from HE, spray off water', () => {
    const ground = new Puffs(1);
    shellStrike(ground, [0, 0, 0], 'ground', 'grass');
    expect(ground.laid.dirt).toBeGreaterThan(4);
    expect(ground.laid.clod).toBeGreaterThan(4);
    expect(ground.laid.spark).toBe(0);
    const armour = new Puffs(1);
    shellStrike(armour, [0, 1, 0], 'armour', 'grass');
    expect(armour.laid.spark).toBeGreaterThan(4);
    expect(armour.laid.smoke).toBeGreaterThan(0);
    expect(armour.laid.dirt).toBe(0);
    const he = new Puffs(1);
    shellStrike(he, [0, 0, 0], 'he', 'dirt');
    expect(he.laid.fire).toBeGreaterThan(0);
    expect(he.laid.black).toBeGreaterThan(4);
    expect(he.laid.dirt).toBeGreaterThan(4);
    const water = new Puffs(1);
    shellStrike(water, [0, 0, 0], 'ground', 'water');
    expect(water.laid.spray).toBeGreaterThan(4);
    expect(water.laid.dirt).toBe(0);
  });

  it('raises dust by track speed and surface: none standing still, off mud, water or steel', () => {
    expect(dustRate(0, 'dirt')).toBe(0);
    expect(dustRate(TRACK_DUST.min, 'dirt')).toBe(0);
    expect(dustRate(5, 'dirt')).toBeGreaterThan(dustRate(2, 'dirt'));
    expect(dustRate(5, 'dirt')).toBeGreaterThan(dustRate(5, 'grass'));
    expect(dustRate(-5, 'dirt')).toBe(dustRate(5, 'dirt'));
    expect(dustRate(30, 'dirt')).toBe(TRACK_DUST.most);
    for (const s of ['mud', 'water', 'steel'] as const) expect(dustRate(6, s)).toBe(0);
    for (const s of SURFACES) expect(DUST_OF[s]).toBeGreaterThanOrEqual(0);
  });

  it("lays a tank's dust behind its tracks, more the faster it goes, and from both tracks turning on the spot", () => {
    const count = (speed: number, yawRate: number) => {
      const p = new Puffs(9);
      const trail = createDustTrail();
      trail.surface[0] = trail.surface[1] = 'dirt';
      for (let t = 0; t < 100; t++) trackDust(p, trail, FOOT, 0, 0, 0, 0, speed, yawRate, 0.02);
      return p;
    };
    expect(count(0, 0).laid.dust).toBe(0);
    const slow = count(2, 0);
    const fast = count(6, 0);
    expect(fast.laid.dust).toBeGreaterThan(slow.laid.dust);
    // Forward is −z: the dust is laid behind, at +z.
    for (let i = 0; i < PUFF_MAX; i++) if (fast.alive(i)) expect(fast.z[i]).toBeGreaterThan(2.5);
    const pivot = count(0, 1.2);
    expect(pivot.laid.dust).toBeGreaterThan(0);
  });

  it('turns sRGB colours into the linear ones the renderer works in', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(1)).toBeCloseTo(1, 9);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
  });

  it('is a setting, on by default, in the Dev menu with the tone mapping', () => {
    expect(DEFAULT_SETTINGS.effects).toBe(true);
    expect(parseSettings('?effects=0').effects).toBe(false);
    expect(LIVE_ITEMS.find((i) => i.key === 'effects')).toBeDefined();
    const menu = readFileSync(new URL('../public/ui/menu.uikitml', import.meta.url), 'utf8');
    expect(menu).toContain('id="row-effects"');
    expect(menu).toContain('id="row-tone"');
  });

  it('keeps the puffs out of the cabin and never as sprites', () => {
    const source = readFileSync(new URL('../src/systems/effects-system.ts', import.meta.url), 'utf8');
    expect(source).toContain('hideInsideHull(this.mesh)');
    const asset = readFileSync(new URL('../src/scene-assets/puff.scene-asset.ts', import.meta.url), 'utf8');
    expect(asset).not.toMatch(/Sprite|Points/);
  });
});

describe('tone mapping (F6.2, docs/effects.md#tone-mapping)', () => {
  it('draws with Filmic unless the player picks another, from the URL or the Dev menu', () => {
    expect(DEFAULT_TONE).toBe('filmic');
    expect(DEFAULT_SETTINGS.tone).toBe('filmic');
    expect(parseSettings('?tone=off').tone).toBe('off');
    expect(parseSettings('?tone=agx').tone).toBe('agx');
    expect(parseSettings('?tone=nonsense').tone).toBe(DEFAULT_TONE);
    expect(parseTone(null, 'neutral')).toBe('neutral');
    const item = LIVE_ITEMS.find((i) => i.key === 'tone');
    expect(item?.options.map((o) => o[0])).toEqual([...TONES]);
    for (const tone of TONES) expect(TONE_EXPOSURE[tone]).toBeGreaterThan(0.5);
    expect(TONE_EXPOSURE.off).toBe(1);
  });

  it('leaves mid colours nearly as they were and rolls highlights off instead of cutting them', () => {
    const grass = neutralTone([0.2, 0.35, 0.1]);
    expect(grass[1]).toBeCloseTo(0.35 - 0.04, 2);
    // Past white, still below white and still brighter the brighter it was.
    const bright = neutralTone([1.5, 1.5, 1.5])[0];
    const brighter = neutralTone([3, 3, 3])[0];
    expect(bright).toBeLessThan(1);
    expect(brighter).toBeGreaterThan(bright);
    // A fire's orange keeps its red ahead of its blue.
    const fire = neutralTone([3, 1.2, 0.3]);
    expect(fire[0]).toBeGreaterThan(fire[2]);
  });

  it('keeps the cabin out of the tone mapping', () => {
    const source = readFileSync(new URL('../src/scene-assets/cabin-light.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/replace\('#include <tonemapping_fragment>', TONE\)/);
    expect(source).toMatch(/cabinInside\(vCabinWorld\)\)\) gl_FragColor\.rgb = toneMapping/);
  });
});
