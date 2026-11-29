# Map framework (F5.12)

The first step of the [maps plan](maps-plan.md), approved by John on 2026-11-28: everything a map decides moved out of the shared world code into one map module, so later features can give each mode its own map. **No player sees a change.** The game still plays on one world, now called the training area, and a test proves every height, obstacle, target, enemy and route is where it was.

## What a player experiences

Nothing new. The ground, the range, the biathlon course, the hills, every rock, wall and house, the enemies and the crewmate's routes are all exactly where they were, and the ground takes as long to build. The only visible addition is for development: `?map=training` on the URL names the map to start on. It is the only map so far, and an id no map has also starts there.

## How it works

### A map

A map is a TypeScript value, a `MapDef` (`src/sim/maps/map-def.ts`), holding everything that is true only on that map:

| Part | What it holds |
| --- | --- |
| `id`, `name` | as the URL and the network name it, and as the menu will show it |
| `size`, `repeats` | the side of its square, m, and whether it repeats every `size` (the training area does; F5.13's maps will be finite) |
| `ground` | its cell size, its rolling waves, its flat areas and its reliefs, all as data (below) |
| `obstacles` | its seed and how many random rocks, walls and houses, where they may land and which are taken out afterwards, and its hand-placed ones |
| `scatter` | the small stones and bushes on the drawn ground: their seed and how many a tile |
| `fixtures` | what is drawn on its ground beside the obstacles: `range` (roads, targets, markers) and `course` (the biathlon course) |
| `targets` | the range's static targets, first in the shells' target list |
| `enemies` | its guns' spots, its tanks' routes, the column's road and the hill's attackers |
| `commander` | the field map's area and grid origin, and the map course's places |
| `crewRoute` | the practice crewmate's route when it drives on its own |

It imports nothing at run time, so a map module, the ground builder and every mode can use it without an import cycle.

The ground is data, not code. Flat areas are circles, strips (a lane up the map), rectangles (the course's field) and groups of straight lines (the firing lanes), each flat inside and rolling fully its `blend` m outside. Reliefs are bumps (a raised cosine: the course's hill), grooves (a ditch or a stream's bed) and ridges (the hold hill, with the waves smoothed round it). A new course or hill is a line in a map's list, not a new function in the builder. The sums behind them are in `src/sim/maps/map-areas.ts`, written exactly as the ground was built before, so the training area's heights come out bit for bit the same.

### The training area

`src/sim/maps/training.ts` is today's world, moved unchanged: the numbers and their notes that were in `terrain.ts` (the start field, the lane and cross corridors, the course's field, its hill, ditch and stream, the firing lanes, the hold hill, the lane walls, the ambush wall), the range's three targets (from `range.ts`), the guns, tank routes, column road and hill attackers (from `enemy-guns.ts`, `enemy-tanks.ts` and `column.ts`), the field map's area and grid origin (from `field-map.ts`), the map course's places (from `nav-course.ts`) and the crewmate's range route (from `crew-bot.ts`). The modes that use the training area's own shapes, such as the course (`COURSE_FIELD`, `HILL`) and the hill (`HOLD_HILL`), import them from there; each mode's move to its own map (F5.13 onwards) takes them with it.

`src/sim/maps/map-list.ts` lists every map (`MAPS`, `DEFAULT_MAP`, `mapById`). The plan called it `maps/index.ts`; `AGENTS.md` asks for no `index.ts` files.

### The active map

One map is active at a time (`src/sim/maps/active-map.ts`: `activeMap()`, `useMap(map)`), so the 58 callers of `groundHeight` and every table a map decides keep their plain names. A module that holds something a map decides reads it from the active map at load and registers with `onMapChange` to rebuild it when the map changes. Those tables are now live exports (`export let`), so an importer always reads the active map's:

- `terrain.ts`: `TILE`, `CELL`, `OBSTACLES` and the ground's shape (`roughness`, `cornerHeight`, `groundHeight`); `wrapTile` changes nothing on a finite map.
- `range.ts`: `RANGE_TARGETS`.
- `enemy-guns.ts`, `enemy-tanks.ts`, `column.ts`: `ENEMY_GUNS`, `ENEMY_TANKS`, `HILL_TANKS`, `COLUMN_ROUTE` and `COLUMN_LENGTH`, and the battery's numbering (`FIRST_TANK`, `FIRST_COLUMN`, `FIRST_HILL`, `ENEMY_COUNT`).
- `ballistics.ts`: the target list's numbering and names (`COURSE_TARGET_FIRST`, `ENEMY_TARGET_FIRST`, `TARGET_NAMES`); `targetFaces()` leaves out the course's boards on a map without the course.
- `field-map.ts`: `FIELD_MAP`, `MAP_WIDTH`, `MAP_HEIGHT`, `GRID_ORIGIN`; `nav-course.ts`: `NAV_PLACES`; `crew-bot.ts`: `ROUTE`.
- `ground-surface.ts`: the roads' dirt and the course's surfaces only on a map that has them.
- `nav-path.ts`: the crewmate's path grid is built afresh for a new map.

Listeners run in the order their modules loaded, and a module's imports load first, so the ground is rebuilt before the targets and enemies standing on it.

The drawn ground (`createTerrain` in `src/scene-assets/terrain.scene-asset.ts`) builds the active map: three tiles across on a map that repeats, its own square once on a finite one, with only the fixtures it has. The `ground` asset in `src/assets.ts` is still built at load, from the default map, so the editor and a page's first frame have ground.

### Obstacles in a grid

`src/sim/obstacle-grid.ts` buckets a list's obstacles into 20 m squares (the drive's own index, moved out of `tank-drive.ts` and made map-aware), so a lookup only checks the squares near it rather than every rock, wall and house. Each obstacle goes in every square its circle reaches into, so a lookup gathers every obstacle that could touch it and the caller still measures each one: the answers are exactly those of walking the whole list. The drive (`obstaclesNear`), the enemies' and crew's sight lines (`obstaclesAlong`, in `obstaclesBlock`) and the crewmate's paths (`pathBlocked`) use it. The training area has 223 obstacles (the mud bypass's walls are many short stretches), so a lookup now checks a handful of them rather than all 223, and a map with woods or a village can have many more.

### `?map=`

`settings.map` reads `?map=<id>`; `src/index.ts` makes that map active before the world starts and sets the hook `window.__map.state()` (id, name, size, whether it repeats, fixtures, how many obstacles, every map's id). It isn't saved between visits. Only the training area exists, and its ground is already the `ground` asset; F5.13's map system will build another map's ground when it is chosen.

## Both players

Nothing changes on the network. Both pages build the same map from the same code, as they built the one world. F5.13 adds the `map`, `map-ready` and `map-ask` events, with the map's version, when there is more than one map to agree on.

## Tests

- **`test/map-hash.test.ts`** proves the training area is the world as it was. Each part was hashed on main before the framework (1a01527, in its own commit) and checked after: the height field's corners over three tiles and 4,000 heights between them, every obstacle and the nearest one to 3,000 points, every target face, its kind and name, the range and the course's fixed spots, every enemy spot and route, 1,500 lines of sight through obstacles and over the ground, the field map and its features, the map course's places and the report points' routes, the crewmate's three routes, the crewmate's path grid, the surface under 6,000 points, and every vertex, colour and index of the drawn ground. A change meant to move something on the training area (F5.13 takes the course off it) updates that part's hash and says so.
- **`test/maps.test.ts`**: every map has its own id and a size the drawn ground can cut into chunks; `?map=` falls back to the training area; each map's drawn ground stays within `GROUND_TRIANGLE_BUDGET` (130,000 triangles; the training area's nine copies hold 125,898 in 36 meshes) and 40 meshes; the grid finds every obstacle near a point and along a line that walking the list finds, on the training area and on a finite map; and switching to a small finite test map carries the ground (its size, waves, flat area and bump, no wrapping), its obstacles, its targets and enemies (no course boards), its commander's map and its crewmate's route with it, draws only its square, and switching back puts everything back.
- **`test/z-fighting.test.ts`** checks every map's ground in `MAPS`, so a new map is checked by being listed.
- **XR smoke test** (part five, The test range): the page starts on the training area, repeating, 800 m, with the range and the course.

## For F5.13

Some tables are copied at load into other modules or a system's fields and don't follow a switch yet; F5.13's map system rebuilds or re-reads them: `sign-labels.ts` (`COPIES`, from `TILE`), `biathlon.ts` (`BOARD_FIRST`, from the range's target count), the drawn ground and its scene entity, and systems that size arrays by `ENEMY_COUNT` or hold `targetFaces()` from their `init()`. `MapEnemies.column` is required; a map without the ambush will need it optional. The crewmate's path grid still wraps as on a repeating map.

## Headset check

Nothing should look, sound or feel different. After the deploy (Ctrl+Shift+R to clear the cache):

1. Start solo. The ground, the range road, its targets and markers look as before, and the perf HUD's frame time is what it was (about the same ground triangles).
2. Drive up the range into the near-start boulder and the wall right of the lane: the tank stops against each as before.
3. Practice → Biathlon → Line 1: the course, the boxes and the boards are where they were.
4. Battle → Advance to contact: the guns fire from where they did, and hide behind the lane walls as before.
5. Practice → Commander → Read the map: the map, its grid numbers and SP's reference 0402 are as before.
