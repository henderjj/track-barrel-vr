# Switching maps, and the biathlon ground (F5.13)

The second step of the [maps plan](maps-plan.md), approved by John on 2026-11-28: the game can now change map while it runs, and the biathlon has moved onto a map of its own, the **biathlon ground**, with a natural edge. The course, its firing lanes, boxes, boards, signs, mud, ford, bridge and penalty loop are exactly where they were relative to each other, so the race's medal times, the crewmate's runs and the course's tests still hold. Only the world round the course is new. The [framework](map-framework.md) (F5.12) is what this builds on.

## What a player experiences

- **The mode picks its map** (John's decision 2). Pressing any of the biathlon's buttons (Practice → Biathlon → Course, Line 1 or 2, any of the Obstacles, Race → Start or Ready at a line) on the training area takes the crew to the biathlon ground first. Pressing a button of the training area's modes (Up the range, Range run, Ready to fire, the firing lamp, Battle, the Meets on the Combat tab, Missions, Spot on the map) on the biathlon ground takes them back. Free drive, loading, the sights, the periscopes, damage practice, Engine heat, Read the map, Steer a course and the map course work on either map.
- **Practice → Map** (a new row at the top of the Practice tab) drives either map freely: Training area or Biathlon ground, the one the crew is on highlighted, and a line under it saying which ("On the biathlon ground", or "Going to the training area" while it loads).
- **A switch**: the whole view fades to black over 0.3 s, the cabin, the player's hands and the crewmate too, as it does when a head leaves the seat (John, 2026-12-12: no pop-up while a map loads). The words "Loading the biathlon ground" fade in with the black, light lettering in the dark with no board round them, 1.6 m ahead and a little below eye level, easing round after the head; three dots under them light in turn while the new ground is built, a few pieces a frame, so a long build never looks like a hang. Whatever mode was on stops, as its Stop would. The tank is put at the new map's start, mended, its engine running warm and the rack full, as a mode's Start does. The view fades back in. In a crew, the guest's view goes black with the same words; the host's words say "Waiting for your crewmate" until the guest has built the map too, for at most 10 s, and then fade with the black.
- **The biathlon ground** is a 1.6 km square, drawn once, not repeating. The course sits north-east of its middle and its two firing lanes run 580 m north-east to the boards; nothing else stands on it but the random rocks, walls and houses of open country, kept off the course and the lanes. No range, no enemy routes, nothing to dodge. The tank starts where the race does, short of the course's start line, facing up it.
- **Its edge**: about 70 m in from the map's border the tank meets two rows of conifers and stops against them as it would against a house. Behind them the woods are a dark mass of crowns out to the border, the ground there rising into a low wall, and beyond the border low hills roll away into the fog.
- **The training area** is the range, the battle, the missions and free drive as before, without the course: its field, hill, ditch, stream, lanes, bypass walls and boards are gone, so the ground there rolls like the rest. Every other rock, wall and house stays where it was (F5.17 tidied the area once the missions had moved too: [training-area.md](training-area.md)).
- The page opens on the training area as before. `?map=biathlon` opens it on the biathlon ground (for development and the browser tests): the first view is black for a moment while its ground builds.

## How it works

### The switch (`src/sim/map-switch.ts`, `src/systems/map-system.ts`)

`MapSwitch` is the switch as a small state machine, engine-free so the tests can step it: `out` (the fade to black, `FADE_SECONDS` 0.3 s), `build` (the new map active, its ground building), `wait` (the host's ground built: it waits for the guest's word, at most `GUEST_WAIT_SECONDS`, 10 s), `in` (the fade back) and `shown`. A new choice while one is under way turns it: still black, it builds the new map instead; fading in, it fades out again from where it is.

`MapSystem` runs right after `NetSystem`:

1. **Black.** `MapSystem` sets `seating.mapDark` from its fade, and `SeatSystem` darkens the whole view at least that much with the seat's own Head Fade (the black shell round the eyes, drawn last without the depth test), on the flat page too, as it does for a fall off the bridge. The loading words are a `FloatingSign` drawn over it (renderOrder 1001, the out-of-seat sign's place; that sign waits while a map loads), its opacity following the fade. Once it is fully black the ground is hidden too. Until 2026-12-12 a black sphere 7 m round the tank darkened only the outside and the words were on a wooden board, which read as a pop-up.
2. **Stop.** The host stops whatever mode is on (a range run or race, the battle, the escort, the hill, the ambush, the map course, a march, a ride), as each Stop does, so each mode's own event tells the guest.
3. **The map active.** `useMap` makes the new map active: every table a map decides rebuilds itself (F5.12's listeners), and every system that holds something of the map rebuilds that (below).
4. **Build.** The ground's builder, `terrainSteps` in `terrain.scene-asset.ts`, is a generator that yields after each square of bare ground, every 16 obstacles, every 64 scattered stones, the course's track and its fixtures, every 40 trees of the edge's woods, and every 4,000 vertices of each square it merges (`mergePartsSteps` in `lowpoly.ts`, which `mergeParts` now runs to the end). Each frame takes steps for 4 ms (`BUILD_BUDGET_MS`); on a page already under ten frames a second (the browser tests' software rendering, never a headset) it takes half its frame, so a switch there takes a few frames rather than hundreds. The longest step on the cloud container's CPU is about 8 ms (it was 42 ms before the merges were split).
5. **Swap.** The old map's chunk meshes come out of the ground's group and their geometry is disposed (the material is shared by every map's chunks); the new ones go in, in the same group, so everything systems hang on the ground (enemies, flags, smoke, shells) stays put. Then the map's sky and the light it casts (the level root's `DomeGradient` and `IBLGradient`, with `_needsUpdate`, as `AGENTS.md` asks) and its fog. Both maps have the summer day's look (`src/sim/maps/looks.ts`), the scene's own, so nothing changes yet; F6.6 gives each map its own.
6. **Start.** The host puts the tank at the map's start (`MapDef.start`, which Back to start now uses too), mends it (Repair) and starts the engine warm; both pages fill the rack. The host waits for the guest, then does the choice that asked for the map (below), then fades in.

A page opened on another map than the default (`?map=`) starts black and builds its map before its first view: the `ground` asset in `src/assets.ts` is always the default map's, since the editor evaluates it too.

### The mode picks its map (`src/systems/map-need.ts`)

Each mode's start and Practice shortcut runs through `needMap(id, action)`: on that map already, `action` runs at once; otherwise the map is switched to and `action` runs once it is built, on the page it was chosen on. On the host that is just before the fade back in, so the tank is already parked where the mode wants it when the view clears; on a guest it is once its own ground is built, and the action asks the host as it always did. `needMap` lives in its own small module so the modes need not import `MapSystem`, which imports them to stop them. The functions wrapped are `goToCourse`, `goToFiringLine`, `goToObstacle`, `startRace`, `readyAtLine` and `practiseLine` (the biathlon ground), and `goUpTheRange`, `startRun`, `readyToFire`, `meetGun`, `meetTank`, `startScenario`, `startEscort`, `escortAmbush`, `startHill`, `hullDownPractice`, `startMissionRun`, `startMarch` and `spotOnTheMap` (the training area).

### What follows a switch

Each of these rebuilds on `onMapChange` (taking the listener off in its `cleanupFuncs`):

| System or module | What it rebuilds |
| --- | --- |
| `DriveSystem` | nothing at once; Back to start and a switch's start use the active map's start |
| `RangeSystem` | its fog's colour and distances from the map's `look.fog` |
| `FiringSystem` | the target faces, hits, soft and armoured lists; shells in flight put away |
| `RangeRunSystem` | the faces, a hit flag for each of the map's range targets (the old ones disposed), and the course's boards shown only on a map with the course |
| `CourseSystem` | the slalom posts and the signs' words shown only on a map with the course, the words laid on each copy of a repeating map's ground (`labelCopies`) or once on a finite one; the host follows the tank round the course only there |
| `EnemySystem` | every enemy's meshes (the old disposed with `entity.dispose()`), the battery, and every per-enemy list, for the map's own enemies (none on the biathlon ground) |
| `CrewBotSystem` | the gunner's faces and lists; its driver halts, off any route of the old map |
| `MapMarksSystem` | its seeing clocks and what it last saw (the book rubs out marks of enemies no longer there) |
| `MapCaseSystem` | the field map painted afresh; `MAP_SCALE` (`src/sim/map-case.ts`) follows each map's field map |
| `SmokeSystem` | the old map's clouds gone |
| `course.ts`, `ground-surface.ts` | the course's going (its mud, the ford's water, the ditch, the bridge deck and the gravel) is underfoot only on a map with the course, so none is left unseen on the training area |
| `nav-path.ts` | on a finite map, nothing past its barrier's line is open, so no way leads round the edge |
| `PlayStatsSystem` | each row of the stats CSV says which map it was on (a `map` column, last) |

`rangeStatus` and `__range.tank()` say nothing of a nearest target on a map with none.

### The biathlon ground (`src/sim/maps/biathlon.ts`)

The course's shapes moved here from the training area unchanged: `COURSE_FIELD`, `FIRING_LANES`, `HILL`, `DITCH`, `STREAM`, the bypass walls. The ground's waves are the training area's with each wavenumber doubled (the same rolling country, but no longer a whole number of waves across an 800 m tile, which only a repeating map needs), and the course's field and lanes flatten it exactly as before. **`test/biathlon-map.test.ts` proves it**: ten fingerprints of the course, taken on main before the move (every 4 m along each lane, across ±52 m; the field from x 48 to 395 and z −320 to −70), are the same on the new map: the heights, the deck under the tank, the going (mud, water, surfaces: PR #150's mud included), the layout, the boards' faces, the walls, the crewmate's routes, the sight lines, the track and the fixtures.

Its edge (`MapEdge`): a `rim` relief raises the ground from 64 m inside the border by 9 m and stills the waves there, and goes on rising into hills beyond it (`hills` 16 m over `hillsOver` 400 m); a line of invisible `edge` obstacles 40 m long stands 72 m in from the border (the drive, the sight lines and the crewmate's paths all treat them as walls; the field map leaves them off); the woods are two rows of trees just behind that line and a ribbon of crowns from 12 m behind it to the border, merged into the ground's squares; and twelve meshes of low hills reach 900 m beyond the border on a 50 m grid. The map is drawn as 16 squares of 400 m plus the 12 hill meshes, 80,000 triangles in all (the training area's nine copies hold 71,000 as the page counts them).

Its random obstacles (seed 2613: 90 rocks, 16 walls, 6 houses) keep 4 m off the course's field and 14 m off the lanes, and inside the woods. The commander's field map covers the course and the lanes (x −40 to 660, z −720 to −60), and the map course's places are the course's own (the bridge, the hill's top, the firing boxes, the ford). The crewmate's route is the course (`crewRoute: 'course'`). The [world map](world-map.md) script draws it.

### Both players

The host decides the map, as it decides every mode. No new packet: PacketType 11 stays free.

- **`map`** (host to guest, reliable): `{ id, gen, v }`, the map's id, the switch's generation (one more each switch) and the map's version (`mapVersion`, a hash of everything its `MapDef` holds). Sent on every switch and when a guest joins (MapSystem runs before every mode's system, so a joining guest hears the map before any mode's word). A guest whose build has no such map, or a different version of it, leaves the crew with a sign saying the games differ, rather than drive on different ground.
- **`map-ready`** (guest to host): `{ gen }`, sent once the guest has built that generation (at once if it is on that map already). The host fades in once it has it, or after 10 s.
- **`map-ask`** (guest to host): `{ id }`, a guest's choice on another map. The host switches; the guest's own choice then runs on its page once built.
- **Old maps' events are dropped.** Every event goes out stamped with its page's generation (`g`, added by `NetSystem`). An event about what happens on a map (`MAP_EVENTS`: each mode's word and asks, the shots, the tank's placing) from an older generation than the receiving page's is dropped, so a late `escort` or `enemy-shot` from the old map can't land on the new one. The crew's own events (seats, looks, presence, comfort, the driver's head-out seat, the map's three) never are. A guest takes the host's generation from its `map` event, which the host sends whenever a guest joins, and the guest accepts it even in the moment before its own page has marked the connection open. A unit test reads every `events.set` in `src/` and fails if a new event is in neither list.

The practice crewmate is a page like any other: it builds the map, says it is ready, and drives the new map's route.

## Tests

- **`test/map-switch.test.ts`**: the switch's phases and timing (the fade, the build's start on the one frame the view is black, the wait for the guest and its 10 s limit, turning to another map part-way, a page opened on another map); the events read back from JSON, another build's map refused; each map's version its own and stable; old maps' mode events dropped and the crew's kept; every event named in one list or the other; the scene's sky the summer day's; the build's budget in a headset and on a slow page; `needMap` doing a choice at once with no map system; the crewmate's ways kept inside the edge; the commander's map scaled to each map.
- **`test/biathlon-map.test.ts`** (above) proves the course unchanged on its new map; **`test/map-hash.test.ts`** takes the training area's parts that lost the course afresh, saying so (heights, obstacles, targets, sight lines, the field map, the commander's places, paths, surfaces and the drawn ground; the range, the course's own numbers, the enemies and the crewmate's routes are still the hashes from before the framework).
- **`test/maps.test.ts`**, **`test/world-map.test.ts`**, **`test/z-fighting.test.ts`** and the course, biathlon, going, navigator and field-map tests run on the biathlon ground where they test the course; `test/play-stats.test.ts` checks the map column.
- **XR smoke test** (part five, step 6zf "Switching maps"): Practice → Map → Biathlon turns the whole view black (`__seats.fade`), says it is loading in the black with no board (`__map.state().signOnBlack`), clears again, builds the finite square (no range, no enemies), puts the tank at its start (the time it took and its longest build frame are printed); the tank driven north stops against the edge's woods; Practice → Range run → Start from there goes back to the training area and then starts the run. The biathlon's own steps (the race in part one, the driving challenge in part four, the course in part six) go to its map first and back after.
- **Network test**: the guest's whole view goes black with "Loading the biathlon ground" in it and no board (sampled in its page), and clears; the host's switch takes the guest with it (the same generation, the guest ready, the tank at the start on both pages, the same version), and the guest's Maps choice asks the host and both go back; the course and race checks run on the biathlon ground; the practice crewmate follows a switch and back.

## Headset check

After the deploy (Ctrl+Shift+R to clear the cache), solo first:

1. Start solo. The training area looks as before, without the biathlon course: where the course was, east of the range, is rolling ground with its rocks and houses. The range, the guns and the missions are where they were.
2. Practice → Map → Biathlon. Everything goes black quickly, the cabin and your hands too; "Loading the biathlon ground" fades in as plain light words in the black, no board, with three dots lighting in turn under it. Turn your head: the words ease round to stay ahead, without swimming. Say whether they are comfortable to read and at a good distance. The view comes back within about two seconds (please say roughly how long it took, and whether any frame stuttered while it was black). The tank stands short of the course's start line, engine running.
3. Drive the course as before: the gates, the boxes, the hill, the ditch, the mud of #150 (bogging over 14 km/h, the ways out), the ford, the bridge and the slalom are all where they were. Practice → Biathlon → Race → Start: a race runs as it did, with the boards at their lanes' ends.
4. Drive away from the course to an edge of the map: the woods come up, the tank stops against the first trees, and beyond them the ground rises and low hills fade into the fog. Say if the edge looks like an edge.
5. Look round from the hatch or the periscopes: no range road, no targets, no enemy guns, no copy of the course repeating in the distance.
6. Practice → Range run → Start: black, "Loading the training area", and the run starts at the range's start when the view clears.
7. In a crew: the host picks Practice → Map → Biathlon; the guest's whole view goes black too, with "Loading the biathlon ground" in it, and comes back on the biathlon ground; the host's words say "Waiting for your crewmate" only briefly. The guest presses Practice → Biathlon → Line 1: both go there.
8. The perf HUD's frame time on the biathlon ground is no worse than on the training area.
