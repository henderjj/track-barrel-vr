/**
 * The map the crew is on (F5.12, docs/map-framework.md). One map is active
 * at a time, at module level, so the ground's 58 callers of groundHeight
 * and the modes' tables keep their plain names: each module that holds
 * something a map decides registers here with onMapChange and rebuilds it
 * when useMap switches. Both pages switch together (F5.13's `map` event);
 * a test sets its map at the top of the file.
 *
 * Listeners run in the order their modules registered, which is the order
 * the modules were loaded: a module's imports load first, so the ground
 * (src/sim/terrain.ts) is rebuilt before the targets and enemies that stand
 * on it.
 *
 * Engine-free.
 */

import type { MapDef } from './map-def.js';
import { TRAINING } from './training.js';

let active: MapDef = TRAINING;
const listeners: ((map: MapDef) => void)[] = [];

/** The map the crew is on: the training area until something switches. */
export function activeMap(): MapDef {
  return active;
}

/**
 * Call `rebuild` with the new map whenever the map changes. Returns the
 * function that takes it off again, for a system to put in its
 * cleanupFuncs; a module-level table never takes it off.
 */
export function onMapChange(rebuild: (map: MapDef) => void): () => void {
  listeners.push(rebuild);
  return () => {
    const i = listeners.indexOf(rebuild);
    if (i >= 0) listeners.splice(i, 1);
  };
}

/** Make `map` the active map, rebuilding everything that depends on it. Nothing happens if it already is. */
export function useMap(map: MapDef): void {
  if (map === active) return;
  active = map;
  // A copy, so a listener may unsubscribe while it runs.
  // oxlint-disable-next-line unicorn/no-useless-spread
  for (const rebuild of [...listeners]) rebuild(map);
}
