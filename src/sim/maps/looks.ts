/**
 * How the maps look (F5.13, docs/map-switching.md): each map names one of
 * these for its sky, the light the sky casts and its fog. Today's is the
 * training area's summer day, the scene's own (public/scenes/main.iwsdk.scene.json)
 * and the range's fog (src/sim/range.ts); each map gets its own look in
 * F6.6 (below). Engine-free.
 */

import { SUMMER_SUN } from '../sun.js';
import type { MapLook } from './map-def.js';

/** A clear summer day, a little hazy: the training area's, and for now every map's. */
export const SUMMER_DAY: MapLook = {
  dome: { sky: [0.42, 0.62, 0.86, 1], equator: [0.85, 0.88, 0.9, 1], ground: [0.42, 0.55, 0.32, 1] },
  light: { sky: [0.6902, 0.749, 0.7843, 1], equator: [0.9, 0.86, 0.78, 1], ground: [0.42, 0.55, 0.32, 1] },
  fog: { color: 0xd9e0e6, near: 450, far: 780 },
  sun: SUMMER_SUN,
};

/*
 * Each map's own clear day (F6.6, docs/scenery.md): the sky dome, the fog's
 * colour and the sun differ; the sky's light (`light`) and the fog's
 * distances are the summer day's on every map, so the cabin looks the same
 * on each (the cabin's light is drawn through the sky's) and so does how
 * far anyone sees (src/sim/range.ts sightLimit).
 */

/** The biathlon ground's crisp autumn day: a deep blue sky, cool haze and a lower, golden sun from the south-west. */
export const AUTUMN_DAY: MapLook = {
  dome: { sky: [0.33, 0.55, 0.86, 1], equator: [0.84, 0.86, 0.87, 1], ground: [0.5, 0.46, 0.3, 1] },
  light: SUMMER_DAY.light,
  fog: { color: 0xd6dbe0, near: 450, far: 780 },
  sun: { color: 0xffe2b4, intensity: 1.9, from: [-60, 48, 52], sky: 0.75 },
};

/** The hill ridge's late summer afternoon: a warm haze and the sun lower in the west. */
export const LATE_AFTERNOON: MapLook = {
  dome: { sky: [0.4, 0.6, 0.85, 1], equator: [0.92, 0.87, 0.78, 1], ground: [0.45, 0.52, 0.3, 1] },
  light: SUMMER_DAY.light,
  fog: { color: 0xe6e0d2, near: 450, far: 780 },
  sun: { color: 0xffdcae, intensity: 2.0, from: [-80, 46, 12], sky: 0.75 },
};

/** The ambush ground's hot midsummer noon: a high, white sun and a pale, bright haze. */
export const HIGH_SUMMER: MapLook = {
  dome: { sky: [0.34, 0.58, 0.9, 1], equator: [0.9, 0.91, 0.88, 1], ground: [0.55, 0.52, 0.32, 1] },
  light: SUMMER_DAY.light,
  fog: { color: 0xe3e5df, near: 450, far: 780 },
  sun: { color: 0xfff6e6, intensity: 2.2, from: [-25, 95, 35], sky: 0.75 },
};

/** The convoy road's summer morning: soft blue-grey mist over the river valley and the sun low in the east. */
export const MORNING_MIST: MapLook = {
  dome: { sky: [0.5, 0.66, 0.84, 1], equator: [0.87, 0.9, 0.92, 1], ground: [0.42, 0.52, 0.36, 1] },
  light: SUMMER_DAY.light,
  fog: { color: 0xdbe2e8, near: 450, far: 780 },
  sun: { color: 0xfff0d6, intensity: 1.8, from: [70, 40, 30], sky: 0.75 },
};

/** Two Farms' summer day: the sun high and nearly overhead, so neither team fights into it. */
export const FARM_SUMMER: MapLook = {
  dome: { sky: [0.42, 0.62, 0.88, 1], equator: [0.87, 0.89, 0.87, 1], ground: [0.44, 0.55, 0.32, 1] },
  light: SUMMER_DAY.light,
  fog: { color: 0xdee3dd, near: 450, far: 780 },
  sun: { color: 0xfff2da, intensity: 2.0, from: [-35, 100, 4], sky: 0.75 },
};
