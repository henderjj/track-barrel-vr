/**
 * How the maps look (F5.13, docs/map-switching.md): each map names one of
 * these for its sky, the light the sky casts and its fog. Today's is the
 * training area's summer day, the scene's own (public/scenes/main.iwsdk.scene.json)
 * and the range's fog (src/sim/range.ts); each map gets its own look in
 * F6.6. Engine-free.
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
