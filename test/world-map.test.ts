import { describe, expect, it } from 'vitest';
import { MAP_WINDOW, mapSize, mapWindow, worldMapPage } from '../scripts/world-map.js';
import { activeMap } from '../src/sim/maps/active-map.js';
import { BIATHLON } from '../src/sim/maps/biathlon.js';
import { HILL_MAP } from '../src/sim/maps/hill.js';
import { TRAINING } from '../src/sim/maps/training.js';

// The docs' maps (docs/world-map.md) are drawn from the game's own numbers by scripts/draw-map.mjs: this keeps their pages building as they change.
describe('world map', () => {
  it("builds the training area's page: the range and the enemies over a little more than one tile", () => {
    const page = worldMapPage(TRAINING);
    for (const words of ['Start', '100 m tank', '500 m tank', 'Gun A', "Tank B's route", 'Battle objective', 'One 800 m tile']) {
      expect(page).toContain(words);
    }
    // The biathlon (F5.13) and the hold hill (F5.14) are on their own maps.
    for (const words of ['Biathlon course', 'Penalty loop', 'Line 1 boards', 'Crest to hold']) expect(page).not.toContain(words);
    expect(MAP_WINDOW.east - MAP_WINDOW.west).toBeGreaterThan(TRAINING.size);
    expect(MAP_WINDOW.south - MAP_WINDOW.north).toBeGreaterThan(TRAINING.size);
    expect(mapSize(TRAINING).width).toBeGreaterThan(MAP_WINDOW.east - MAP_WINDOW.west);
  });

  it("builds the biathlon ground's page whole: the course, its lanes and boards and the woods at its edge, and no range", () => {
    const page = worldMapPage(BIATHLON);
    for (const words of [
      'Start',
      'Biathlon course',
      'Penalty loop',
      'Line 1 boards, 350–450 m',
      'Line 2 boards, 450–550 m',
      'Woods at the edge',
    ]) {
      expect(page).toContain(words);
    }
    for (const words of ['100 m tank', 'Gun A', 'Battle objective', 'One 800 m tile']) expect(page).not.toContain(words);
    const w = mapWindow(BIATHLON);
    expect(w.east - w.west).toBeGreaterThan(BIATHLON.size);
    // It leaves the active map as it was.
    expect(activeMap()).toBe(TRAINING);
  });

  it("builds the hill ridge's page whole: the crest, the far ridge, the fold, the attackers and the woods at its edge, and no range", () => {
    const page = worldMapPage(HILL_MAP);
    for (const words of [
      'Start',
      'Crest to hold',
      'Hull-down band',
      'Far ridge',
      'Fold',
      'Dry stream bed',
      'Tank C',
      'Tank F',
      'Hold the hill starts here',
      'Woods at the edge',
    ]) {
      expect(page).toContain(words);
    }
    for (const words of ['100 m tank', 'Gun A', 'Battle objective', 'Biathlon course', 'One 800 m tile']) expect(page).not.toContain(words);
    expect(activeMap()).toBe(TRAINING);
  });
});
