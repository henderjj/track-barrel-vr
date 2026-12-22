# Maps plan: a map for each game mode

John's ask (2026-11-28): give the game modes and missions their own maps, for more freedom to design courses, more variety in the surroundings and more complex missions. This note is the plan to get there: how a map is described and loaded, how a mode picks one, how both pages stay on the same map, what moves out of the shared world, the order of work, and the risks. Feature status lives in [roadmap.md](roadmap.md) (rows F5.12 to F5.18 and F6.6); each feature's design note may refine the numbers here.

**Status: approved by John on 2026-11-28.** He answered the three choices in [Decisions for John](#decisions-for-john) on 2026-11-28, each as recommended: finite maps with a natural edge, the mode picks its map, and the biathlon moves first. The rest of the plan is written to those answers.

## Where we are

Every mode plays on one world: an 800 m square of ground (a "tile") that repeats in every direction, so a drive of any length never reaches an edge. The [world map](world-map.md) shows it.

![The world today: the range up the middle, the biathlon course to the east, its firing lanes into the next tile, the hold hill to the north, the enemy guns to the west](images/world-map.png)

Everything is drawn into that one tile and shares it:

| Mode | Where it is in the tile | Its own ground |
| --- | --- | --- |
| Free drive, range, range run (F1.7, F1.11) | the start, the road up the middle, targets at 100, 250, 500 m | flat start field, lane and cross road |
| Battle: Advance to contact (F3.10), enemy Meets, damage practice | up the range lane, guns to its west, two tank routes | cover walls along the lane |
| Biathlon course and race (F5.3a to F5.3d) | east of the range | the course field, hill, ditch, stream, mud, bypass walls, two firing lanes running 580 m north-east into the next tile |
| Escort a convoy (F5.8) | up the range road to the 600 m marker | none (shares the range) |
| Hold the hill (F5.9) | north-east, past the 500 m board | the 6 m ridge |
| Ambush a column (F5.10) | north-west, past the 500 m board; the column drives the cross road's copy a tile north | the ambush wall |
| Map course and report points (F2.12, F2.12b) | all over the tile | none (uses what the map shows) |

How it is built:

- **The ground's shape** is `src/sim/terrain.ts`: three sine waves of rolling ground, with flat areas multiplied in for each mode (start field, lane, cross road, course field, firing lanes, hold hill), the course's hill, ditch and stream added on, and the obstacles (40 rocks, 10 walls, 8 houses a tile from a fixed seed, then the near-start set, the lane walls, the bypass walls and the ambush wall). Random obstacles that would land on a later mode's ground are taken out *after* placing, so the earlier modes' obstacles never moved.
- **The drawn ground** is `src/scene-assets/terrain.scene-asset.ts`: the height field three tiles across, with the range's roads, targets and markers and the biathlon course's track, fixtures and signs merged into 36 chunk meshes of 400 m square. It is the `ground` asset in `src/assets.ts`, built when the page loads (and again in the editor's realm), and the scene's `ground` node. Today it is 126,000 triangles across the nine tile copies and took 0.34 s to build on the cloud container's CPU (measured for this plan); Quest 3 will be slower, but by how much hasn't been measured.
- **What moves**: the drive system moves the ground by the inverse of the tank's pose, less whole tiles (`wrapTile`), so the tank stays at the origin. Enemies, trucks, smoke and shot marks are parented to the ground.
- **What uses it**: 58 calls to `groundHeight` across the sim and systems, and 31 source files import `terrain.ts`. Fixed tables also assume the one world: the ballistics' target list (range 0 to 2, course boards 3 to 8, enemies from 9), the enemy battery's indices (guns, tanks, column, hill tanks), the commander's field map's extent and grid origin, the map course's places, the report points' routes, the crewmate's routes, and the ground surfaces (`src/sim/ground-surface.ts`).
- **Shared between pages**: nothing about the ground is sent. Both pages build the same tile from the same code. Each mode's progress is its own reliable event (`course`, `run`, `escort`, `hill`, `ambush`, `nav`...) and the tank's pose is in world metres.

Sharing has started to cost. The firing lanes couldn't go to 3 o'clock because 550 m east wraps onto the range's own lane. Their flattening had to keep clear of the enemy tanks' routes. A steeper blend broke the parking brake test's slope. The column's road is the cross road's copy a tile away. The escort's whole route is the range road's first 600 m, because the road is all the convoy has. Each new mode has to fit round all the others.

## What a map is

A map is one engine-free TypeScript module, `src/sim/maps/<id>.ts`, exporting a `MapDef` that holds everything that is true only on that map:

| Part | What it holds | Today it is in |
| --- | --- | --- |
| Name and size | id, the name the menu shows, its extent (or tile size if it repeats), its edge | `TILE` |
| Ground | the rolling waves, the flat areas, the reliefs (hills, ditches, streams), the cell size | `terrain.ts` |
| Obstacles | the random seed and counts, the fixed walls and houses, where random ones keep off | `terrain.ts` |
| Surfaces | its roads, tracks, mud, water and steel, as rules `surfaceAt` asks | `range.ts`, `course.ts`, `ground-surface.ts` |
| Fixtures | what is drawn on it: roads, targets, markers, the course's track, gates, signs | `range.ts`, `course.ts`, `course-signs.ts` and their scene assets |
| Targets | its target list, in the ballistics' order | `ballistics.ts` |
| Enemies | its guns' spots, its tanks' routes, its column's road | `enemy-guns.ts`, `enemy-tanks.ts`, `column.ts` |
| Places | where the tank starts and where each Practice shortcut parks it | `range.ts`, `course.ts`, `hill.ts`, `ambush.ts` |
| Commander | the field map's extent, grid origin and labels; the map course's places; the report points' routes | `field-map.ts`, `nav-course.ts`, `report-points.ts` |
| Crewmate | the routes it drives on this map | `crew-bot.ts` |
| Look | sky and ground colours, fog distances, the sun's direction, grass colour | the scene JSON, `range.ts` (FOG) |

Maps stay **code, not files**, as the ground is today. The sim, the tests, both pages and the editor read the same numbers with no loading to wait for, a map is checked by the type checker, and the world map script can draw every map. A map that wants hand-made hills can later add a small heightmap image as one more ground layer (see [Later](#later)).

The **modes keep their logic** where it is (`range-run.ts`, `biathlon.ts`, `escort.ts`, `hill.ts`, `ambush.ts`, `combat.ts`). What moves into the map module is only the "where": their positions, routes and ground. A mode names the map it plays on.

### The generic ground

`terrain.ts` becomes a builder that knows no mode: given a `MapDef`, it gives `groundHeight`, `obstacleDistance`, `OBSTACLES` and the roughness from the map's own flat areas and reliefs. The flat areas become a list (circles, strips, rectangles, lanes at a bearing), each with its half-width and blend, so a new course or hill is data, not a new function multiplied into `roughness`.

To keep the 58 call sites unchanged, the builder keeps one **active map** at module level (`useMap(def)`), and `groundHeight(x, z)` and the rest read it. Both pages switch it together (below), and the tests set it at the top of a file. Passing the map to every call would be cleaner but touches every system for no gain to the player; it can come later if a page ever needs two maps at once.

### Edges

A repeating tile is what made the modes collide. With a map per mode, a map can be **finite**: an area sized for its mode (about 1.2 to 2 km across) with an edge the tank can't drive past, and scenery beyond it so the edge doesn't show (see [decision 1](#1-what-is-at-a-maps-edge)). A finite map is drawn once, not as nine copies, so the same triangle budget buys about nine times the detail: today's ground spends 126,000 triangles on nine copies of one tile.

The edge is a band of steep ground and woods the drive treats as an obstacle (the tank stops against it as it does against a house), then low hills drawn out to the far plane (1.2 km beyond the edge), in the fog. The fog already ends the view at 780 m, so the hills are only a darker band on the horizon. The drive system stops subtracting whole tiles (`wrapTile` becomes "no wrap" when the map has no tile).

The training area can keep repeating: its free drive and the map course like ground that never ends.

### Map sizes

Each map sets its own size in its `MapDef` (John asked, 2026-11-28), so a scenario gets the room it needs: a biathlon ground of about 1.5 km, an escort road several kilometres long. What grows with a map's size, and where it stops:

- **What is drawn each frame doesn't grow.** The fog ends the view at 780 m and the far plane at 1.2 km, and the ground is drawn in 400 m squares the renderer skips when out of view or out of range. However big the map, the headset draws only what is near the tank, so the frame rate depends on how *dense* a map is (scenery, fixtures, triangles a square), not how big.
- **Building time and memory grow with area.** Bare ground is cheap (a 16 m grid is about 8,000 triangles a square kilometre), but every square is built when the map loads and kept in memory. Today's 2.4 km square of drawn ground (nine copies of the tile) builds in 0.34 s on the cloud's CPU; a 4 km square map would take about three times that, and Quest 3 will be slower. Up to about 4 km across is comfortable; beyond that, the far squares should be built after the map opens, or a few at a time as the tank nears them.
- **Lookups that walk every obstacle grow with what stands on the map.** The drive, the enemies' sight lines and the crewmate's paths look at every rock, wall and house; today there are about 70. A map with woods or a village has hundreds, so F5.12 puts obstacles in a grid of squares and each lookup only checks the squares near it.
- **No limit from the network or precision.** The tank's position is sent as 32-bit floats in metres, accurate to a millimetre or better out to 10 km.

So sizes are free up to about 4 km across, need the build spread over time beyond that, and the scenery's density, not the size, is what the frame budget (about 130,000 ground triangles in view) limits.

## How a mode picks its map

Each mode names its map: starting the biathlon race goes to the biathlon ground, Hold the hill to the hill's map, and so on (see [decision 2](#2-how-the-crew-picks-a-map)). If the crew is already on that map nothing loads. Practice shortcuts work the same way (Practice → Biathlon → Line 1 goes to the biathlon ground, then parks in box 1). The menu shows which map the crew is on, and a new **Maps** row on the Practice tab drives any map freely.

Each mode's start already resets or places the tank; after a map change the tank starts at the map's start, engine running, damage repaired, the rack refilled, as a mode's Start does today.

## Loading and switching

1. **Build only the active map.** `src/assets.ts` keeps a `ground` asset, but it becomes the default map's ground (the training area), so the editor and a page's first frame still have ground. Other maps' ground is built by a new `MapSystem` when it is needed; no map is built twice.
2. **Fade, build, fade.** The view fades to black over 0.3 s (as it already goes black when a player leans out of the seat), the old ground's meshes are disposed (`entity.dispose()`, so the GPU memory goes), the new map is built **a few chunks a frame** so no frame runs long in the headset, its fixtures and enemies are made, the tank is placed, and the view fades back. The cabin and the crew stay lit and drawn throughout, so the players never lose their own hands. A target: under 2 s on Quest 3 for a map the size of today's; the first feature measures it.
3. **Per-map sky and fog.** The level root's `DomeGradient` and `IBLGradient` are set from the map's look, with `_needsUpdate` (the trap in `AGENTS.md`), and `scene.fog` from its fog.
4. **A URL switch.** `?map=<id>` starts on that map, for development and for the browser tests, so a test only pays for a switch where it checks one. `?ground=0` still hides the ground for the network test.

## Both pages on the same map

The host decides the map, as it decides every mode.

- **`map` event, host to guest, reliable:** the map's id, a generation number (one more each switch) and the map's version (a hash of its `MapDef`, so two builds with different maps refuse to play together rather than drive on different ground). Sent on every switch and when a guest joins, as `course` is today.
- **`map-ready`, guest to host:** sent when the guest has built that generation. The host doesn't start the mode (count-in, enemies, convoy) until both pages are ready, or 10 s pass; the guest's black view says "Loading the map".
- **`map-ask`, guest to host:** a guest's menu choice that needs a different map asks the host, as `escort-ask` and the other asks do. The host switches, and the mode starts once both are ready.
- **Events from an older generation are dropped**, so a late `escort` or `enemy-shot` from the old map can't land on the new one. Each mode's event already says which mode it is; the generation is checked once in `NetSystem`.
- **No new packet.** The tank packet already carries world metres; on a finite map they are simply never wrapped. PacketType 11 stays free.

The practice crewmate is a page like any other: it builds the map, sends `map-ready`, and takes its routes from the map it is on.

## What moves out of shared code

| From | To | Note |
| --- | --- | --- |
| `terrain.ts`: `COURSE_FIELD`, `FIRING_LANES`, `HILL`, `DITCH`, `STREAM`, `HOLD_HILL`, `LANE_WALLS`, `AMBUSH_WALL`, the wave table, the obstacle seed and counts | each map's module | `terrain.ts` keeps the builder, `wrapTile`, `obstacleDistance` |
| `range.ts` targets, markers, roads, fog | the training area's module | `onRoad` asks the active map's roads |
| `course.ts`, `course-signs.ts`, `mud-bypass.ts` positions | the biathlon ground's module | the course's shape stays in `course.ts` as a builder the map calls |
| `enemy-guns.ts` spots, `enemy-tanks.ts` routes, `column.ts` road, the hill's attackers | each mission map's module | the battery keeps its logic; its list comes from the active map |
| `ballistics.ts` `targetFaces()` and the index constants | built from the active map's targets | `COURSE_TARGET_FIRST` and `ENEMY_TARGET_FIRST` become per map |
| `field-map.ts` `FIELD_MAP`, `GRID_ORIGIN` | each map | each map gets its own commander's map |
| `nav-course.ts` places, `report-points.ts` routes | each map | |
| `crew-bot.ts` routes | each map | |
| `terrain.scene-asset.ts` | draws whatever the map's fixtures list | `range.scene-asset.ts` and `course.scene-asset.ts` become fixture builders the map names |
| `scripts/world-map.ts` | draws every map | `docs/world-map.md` becomes one picture per map |

## Order of work

Each feature is one thread and one pull request, built the usual way (the `build-coop-vr-feature` skill). Sizes are relative: S is a day's thread, L is F1.11-sized.

| Wave | Feature | Size | Starts when |
| --- | --- | --- | --- |
| 1 | F5.12 Map framework | L | John approves this plan |
| 2 | F5.13 Switching maps, with the biathlon ground as the first second map | L | F5.12 merges |
| 3 | F5.14 Hold the hill on its own map | M | F5.13 merges |
| 3 | F5.15 Ambush a column on its own map | M | F5.13 merges |
| 3 | F5.16 Escort a convoy on its own map | M | F5.13 merges |
| 4 | F5.17 Tidy the training area | S | F5.14 to F5.16 merge |
| any | F6.6 Scenery for each map | M a map | F5.13 merges |
| later | F5.18 Biathlon redesign on its new ground | M | F5.13 merges, and John's ideas |

### F5.12 Map framework (L)

- `MapDef`, `src/sim/maps/`, the active map, the generic ground builder, and **one map, `training`, that is today's world exactly**. No player sees a change.
- A test proves it: the heights at every grid corner, every obstacle, every target face and every enemy spot hash the same before and after. All existing unit and browser tests pass unchanged.
- The ballistics' targets, the enemy battery's list, the field map and the crewmate's routes read the active map.
- `?map=` switch (only `training` for now).
- The riskiest feature: it touches the most files, but it changes no behaviour, and the hash test says whether it did.

### F5.13 Switching maps, and the biathlon ground (L)

Built: [map-switching.md](map-switching.md).


- `MapSystem`: fade, dispose, build a few chunks a frame, place the tank, fade back; per-map sky and fog; the `map`, `map-ready` and `map-ask` events and the generation check; the finite edge.
- The biathlon moves to `biathlon`, its own finite map, **unchanged**: the course, the firing lanes, boxes, boards, signs and penalty loop keep their coordinates relative to the course, so the race's medal times, the crewmate's runs and the course tests still hold. Only the world round it is new: no range, no enemy routes, nothing to dodge.
- The training area loses the course field, the firing lanes and the course's reliefs.
- Measures the switch time on Quest 3 (headset check) and in the XR test.
- Proves switching on its smallest useful case, and frees the most constrained mode first.

### F5.14 to F5.16 Mission maps (M each)

Built: Hold the hill, [hill-map.md](hill-map.md) (F5.14); Ambush a column, [ambush-map.md](ambush-map.md) (F5.15).

Each mission moves to its own map, as the biathlon did: its ground, its enemies, its commander's map, its report points and the crewmate's routes. With the room a map of its own gives:

- **Hold the hill**: a real ridge line with a valley in front for the attackers to cross, dead ground they can use, and the reverse slope deep enough to retire to.
- **Ambush a column**: the column on a road of its own (no longer the cross road's copy a tile away), a hedge or wall line to wait behind, and lorries with somewhere to run.
- **Escort a convoy**: a road several kilometres long through a village, a bridge and woods, so the convoy's danger comes from more than one place and the trucks have somewhere to get to.

The three can run as three threads at once: each owns its map module and its mission's files. Each design note proposes the new layout (a picture from the world map script) for John to approve before it is built.

### F5.17 Tidy the training area (S)

Built: [training-area.md](training-area.md).

With the missions gone, the training area holds the range, the range run, free drive, Battle (Advance to contact), the enemy Meets, damage practice and the map course. Taking out the hill and the ambush wall puts back the random obstacles their filters took out. The map course's places and the commander's map are checked against what is left.

### F6.6 Scenery for each map (M a map)

The variety John asked for: each map's own look (grass and earth colours, sky, fog, the sun), and scenery standing on it: woods, hedgerows, orchards, villages, a church tower to navigate by. Low-poly and merged into the ground's chunks like the houses, inside each map's budget. Done map by map, whenever wanted.

Built (2026-12-22) for every map at once, solid but kept off the mission ways, with the ground's budget raised to 150,000 triangles: [scenery.md](scenery.md).

### F5.18 Biathlon redesign (M, later)

Free of the range, the course can grow: firing lanes at 3 o'clock, a longer loop, terrain chosen for the driving challenge. Only once John has played the moved course and says what he wants.

Built (2026-12-21) after John picked layout A of three, one country loop: [biathlon-ground.md](biathlon-ground.md).

## Avoiding clashes

**Numbers.** No new PacketType or HoldKind. New events: `map`, `map-ready`, `map-ask` (F5.13). Mode events gain nothing; the generation is checked in one place.

**Hot files.** Each thread merges main before enabling auto-merge.

| File | Touched by |
| --- | --- |
| `src/sim/terrain.ts`, `terrain.scene-asset.ts` | F5.12, F5.13 (then only map modules change) |
| `src/sim/maps/index.ts` (the list of maps) | every map feature: one line each |
| `src/sim/ballistics.ts`, `enemy-guns.ts` | F5.12, then F5.14 to F5.16 only through their map modules |
| `field-map.ts`, `report-points.ts`, `crew-bot.ts` | F5.12, then each mission's map |
| `scripts/xr-smoke-test.mjs`, `scripts/net-test.mjs` | all |
| `test/z-fighting.test.ts` | F5.12 (loop over every map), then nothing per map |
| `public/ui/menu.uikitml`, `game-menu-system.ts` | F5.13 (Maps row, map line) |
| `docs/world-map.md`, `docs/images/` | every map feature |
| `docs/roadmap.md`, `docs/progress.md` | all |

## Risks

- **The framework's reach.** F5.12 touches 31 importers of `terrain.ts` and the fixed index tables. Mitigation: no behaviour changes in it, and the hash test above; the move of each mode comes after, one at a time.
- **Both pages building the same ground.** The map's version goes in the `map` event; a mismatch stops the session with a message rather than drifting. The hash test keeps a map from changing by accident.
- **A long frame or a hitch on Quest 3** while the ground builds or old meshes are freed. Mitigation: build a few chunks a frame behind the fade, dispose rather than leave it to garbage collection, and measure in F5.13's headset check. A switch only happens between modes, never mid-fight.
- **Frame rate on Quest 3.** Each map gets the same budget as today's whole world (about 130,000 ground triangles, 36 chunks, the frustum culling most of them; the sights draw the scene a second time while shown). A finite map drawn once has far more to spend; F6.6's scenery must still fit (F6.6 raised the budget to 150,000 on John's Quest 3 benchmarks, [scenery.md](scenery.md#numbers)). The world map script reports each map's triangles, and a unit test fails a map over budget.
- **Load time at start.** Only the default map is built at page load, so the start is no slower than today. A cold switch costs the build (to be measured).
- **CI time.** The XR test already runs in six parts of 10 to 15 minutes. Tests start on the map they need with `?map=` and only F5.13's own steps switch; each map's steps go in the shortest part. Unit tests loop over every map (seconds). Every map is added to the z-fighting test by the loop, not by hand.
- **Tests that park on fixed spots.** Parking brake slopes, Up the range, the Meets and the Practice shortcuts use today's coordinates. They stay on `training` (F5.12 changes nothing) and each mode's move takes its tests with it.
- **The crewmate.** Its routes are per map and it must wait for `map-ready` like a player. The network test's crewmate checks cover a switch.
- **Stats and medals.** The biathlon moves unchanged so its medal times hold; the stats CSV gains a map column.

## Later

- **Randomised targets, routes and weather (F5.7)** and **night and fog (F5.11)** become per map: a map can carry its own weather choices.
- **Painted heightmaps**: a map can take a small greyscale image as one more ground layer, for hills shaped by hand, turned into a table of numbers by a script so the sim and tests still need no image loading. Only if code-shaped hills prove limiting.
- **More maps for the same mode** (a second biathlon course, a desert ambush) cost one map module each once the framework is in.

## Decisions for John

### 1. What is at a map's edge

**John chose a natural edge, finite map (2026-11-28).**

- **A natural edge (recommended):** each mode's map is finite, ringed by steep ground and woods the tank can't pass, with hills drawn beyond it in the fog. A map is sized for its mode and drawn once, so it can carry far more detail.
- **Repeat like today:** each map is its own tile repeating forever. No edge, but every map keeps today's wrap-around limits (a course or lane can't be longer than about half a tile) and nine copies' cost.

### 2. How the crew picks a map

**John chose the mode picks its map (2026-11-28).**

- **The mode picks it (recommended):** starting a mode or one of its Practice shortcuts goes to its map; a Maps row on the Practice tab drives any map freely.
- **Map first:** the crew picks a map from a Maps tab, and the menu then offers only the modes that map has.

### 3. Which mode moves first

**John chose the biathlon (2026-11-28).**

- **The biathlon (recommended):** it is the most boxed in today (the lanes, the wrap, the enemy routes) and has no enemies, so it proves switching on the simplest case, moved unchanged.
- **A mission first:** Hold the hill, Ambush or Escort gets its new layout first; switching is proved on a map with enemies, and the biathlon stays in the training area until later.

## Decisions taken

1. Maps are TypeScript modules, not files: the sim, tests, both pages and the editor share them with nothing to load.
2. Each mode moves to its map unchanged first, and is redesigned after, so its tests, medal times and the crewmate's routes carry over and a move is easy to check.
3. One active map at a time, built when needed and disposed when left.
4. The host picks the map; the guest follows by the `map` event and starts the mode when both are ready.
5. The training area stays a repeating tile and keeps free drive, the range, Battle, the Meets, damage practice and the map course.
