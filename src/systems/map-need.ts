/**
 * The mode picks its map (F5.13, John's decision 2 in docs/maps-plan.md):
 * each mode's start and Practice shortcut runs through needMap with its
 * map's id. On that map already, it happens at once; otherwise MapSystem
 * switches (a guest asks the host) and it happens once the map is built, on
 * the page it was chosen on. Kept apart from MapSystem so the modes'
 * systems need not import it (MapSystem imports them to stop them).
 */
export const mapNeed = {
  /** Set by MapSystem; before it runs (or without it), everything happens at once. */
  need: (_id: string, action: () => void): void => action(),
};

/** Run `action` on map `id`, switching there first if the crew is on another. */
export function needMap(id: string, action: () => void): void {
  mapNeed.need(id, action);
}
