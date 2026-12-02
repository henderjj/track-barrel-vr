/**
 * Every map in the game (F5.12, docs/maps-plan.md): a new map is one module
 * in src/sim/maps/ and one line here. Engine-free.
 */

import { AMBUSH_GROUND } from './ambush.js';
import { BIATHLON } from './biathlon.js';
import { ESCORT_MAP } from './escort.js';
import { HILL_MAP } from './hill.js';
import type { MapDef } from './map-def.js';
import { TRAINING } from './training.js';
import { TWO_FARMS } from './two-farms.js';

export const MAPS: readonly MapDef[] = [TRAINING, BIATHLON, HILL_MAP, ESCORT_MAP, AMBUSH_GROUND, TWO_FARMS];

/** The map a page starts on, and the one the editor and a page's first frame draw. */
export const DEFAULT_MAP: MapDef = TRAINING;

/** The map with id `id`, or null if there is none. */
export function mapById(id: string): MapDef | null {
  return MAPS.find((m) => m.id === id) ?? null;
}
