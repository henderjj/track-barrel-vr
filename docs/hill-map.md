# Hold the hill on its own map (F5.14)

The third step of the [maps plan](maps-plan.md) (approved by John on 2026-11-28), the first of the three mission maps: "Hold the hill" ([hold-the-hill.md](hold-the-hill.md), F5.9) moved off the training area onto a map of its own, the **hill ridge**. The plan asked for "a real ridge line with a valley in front for the attackers to cross, dead ground they can use, and the reverse slope deep enough to retire to". The scenario's rules (the two waves, the commander's calls, won with all four out, lost knocked out or overrun) are as before. Only the ground, the attackers' ways and the numbers that follow the ground are new. It builds on the [map framework](map-framework.md) (F5.12) and [map switching](map-switching.md) (F5.13).

**Second layout (John, 2026-11-29).** John's first look at the layout asked for two changes: "the player tank needs to be able to get to the hill first, so it would be better to shift everything down the map and have the enemy tanks start further away", and "a more natural looking crest and valley/fold. Currently, everything is straight parallel lines." So the ridge, the valley, the fold and the far ridge moved 240 m south, the scenario now starts the tank 350 m back behind the ridge with a drive up to it, the attackers start nearly 800 m off, and every line on the ground winds and rises and falls along its length, with rounded ends. The numbers below are the second layout's.

![The hill ridge from above: the winding crest to hold below the middle with the hull-down band behind it, the valley north of it with the winding fold and the dry stream bed in its western half, the winding far ridge beyond, the four attackers' routes from the map's far side to the foot of the forward slope, the start of the scenario well back behind the ridge, SP behind that, and woods round the edge](images/world-map-hill.png)

## What a player experiences

- **The mode picks its map.** Missions → Hold the hill → Start, March or Hull down on any other map goes to the hill ridge first: the view outside fades to black, "Loading the hill ridge", and it fades back in with the tank where that button puts it. Practice → Map → Hill drives it freely, the tank at SP. Any other mode's button on the hill ridge goes back to its own map.
- **The ridge** runs east and west a little south of the map's middle, its crest 510 m long. It isn't straight: its middle stands furthest forward and both ends curl back south, so from above it is a shallow crescent about 85 m deep, with smaller kinks along it. Its height rises and falls too: 8 m at the middle (two metres higher than the old hill), a saddle of 7.4 m west of it, and lower ends that round off over 96 m. The forward slope falls into the valley over 96 m (about 7° at its steepest). The reverse slope is long and gentle (128 m, about 5°). A tank 50 m or more behind the crest is out of sight of the whole valley, so the crew can back down off the crest, drive along behind it and come up somewhere else.
- **The hull-down band** is 28 to 36 m behind the crest all along it, and wider in places as the crest winds (24 to 38 m in the middle, out to 42 m behind the saddle). Nearer the crest the hull shows; further back the gun can't clear it. The commander's calls say where the tank is, so the driver doesn't need the numbers. Hull down parks the tank 32 m behind the crest's middle.
- **The valley** in front is about 150 m across between the two ridges' feet. Its floor is smoothed along its winding middle, wider round the fold in the west than in the east, so its edges wind too; beyond them the ground rolls as everywhere else.
- **The dead ground.** Across the valley's western half a low fold, about 4.5 m high, winds across the valley about 150 m in front of the crest, its east end curling towards the ridge, with a dry stream bed 1.5 m deep winding along its far foot. From the crest most of the ground behind the fold can't be seen (here and there, where the fold dips, a sight line gets through): a tank down there is out of sight until it tops the fold. The valley's eastern half is open.
- **The far ridge** is 5 to 7 m high and winds along about 400 m north of the crew's crest, everywhere more than 410 m from the hull-down band. That is beyond the 400 m at which an enemy tank spots, so an attacker coming over it hasn't seen the crew yet, while the crew sees it come over the skyline. The rolling waves run on over it, so it looks less tidy than the crew's ridge.
- **The start**: Start puts the tank 350 m behind the crest's middle, out of sight of the valley, facing north up towards it, so the crew drives up to take the hill.
- **The attackers** start out of sight, nearly 800 m from the hull-down spot (the second wave 980 m, at the valley's far corners), and drive to the foot of the forward slope, 110 m in front of the crest. The first wave sets off 40 s after the start, the second at 80 s or as soon as the first is all knocked out. A crew driving up at 15 km/h is hull down after about 85 s; the first attacker could see it from about 140 s. So a crew that drives straight up gets there first with most of a minute to spare, and one that dawdles meets the enemy on the slope.
  - first wave: **tank C** comes over the far ridge west of the middle, drops into the dead ground behind the fold, follows the stream bed east and tops the fold. **Tank D** comes straight across the open eastern half.
  - second wave: **tank E** comes down the valley's east side and turns in at the ridge's eastern end; **tank F** comes down the west side, through the dead ground and turns in at its western end.
- **The approach march** (Missions → Hold the hill → March) starts at SP, 480 m behind the crest at the map's start, crosses its start line 30 m ahead, passes RP1 and RP2 up between the hollows behind the ridge, and reaches RP3 on the reverse slope 100 m behind the crest's middle, where the hill begins (its attackers still nearly 800 m off).
- **The commander's map** of the hill ridge shows the ridge, the valley, the fold, the far ridge and the farm, with spot heights on the crest, the fold and the far ridge, SP, the crest pencilled HOLD and a dashed red arrow down the valley: "Enemy tanks expected".
- **Its edge** is the biathlon ground's: woods 72 m in from the map's border stop the tank, the ground rises behind them, and low hills roll away into the fog.
- **The farm** (two houses and a wall) stands west of the way up, and a barn in the valley's open east side.
- **The training area** loses the old hill: where it stood is rolling ground. Its random obstacles stay where they were (the ones taken out for the hill stayed out until F5.17 tidied the area, [training-area.md](training-area.md)). The map course's "hold hill crest" and "house behind the hold hill" places are gone from it.

## How it works

### The map (`src/sim/maps/hill.ts`)

`HILL_MAP`, id `hill`, a finite 1.6 km square built from the framework's pieces. For the second layout the framework's ridge, bump and groove reliefs gained three optional fields (`src/sim/maps/map-def.ts`, sums in `map-areas.ts`), used only here: `bends`, points [along, offset] joined by a smooth curve (`bendAt`, a Catmull-Rom cubic, level beyond its ends) that winds the relief's line; `swell`, the same for a share of its height or depth; and `round`, which rounds its ends off over `fade` m instead of fading the whole width at once. A relief without them is built exactly as before, so the training area and the biathlon ground are unchanged to the bit (`test/map-hash.test.ts`). Read a winding line with `crestAt`, `farCrestAt`, `foldAt`, `gullyAt` and `valleyAt`.

| Part | Numbers | As |
| --- | --- | --- |
| `RIDGE` | crest z 80 (−10 at the middle to +76 at the ends), x −256 to 256, rounded over 96, 8 m (×0.7 to 1), ahead 96, behind 128, blend 48 | a `ridge` relief (the waves smoothed round it) |
| `FAR_RIDGE` | crest z −320 (±40), x −480 to 480, rounded over 112, 6 m (×0.8 to 1.15), ahead 64, behind 144, no blend | a `ridge` relief (the waves roll on over it) |
| `FOLD` | z −80 (−64 to +64), ±48 m, 4.5 m (×0.75 to 1.2), x −400 to 64, rounded over 64 | a `bump` relief |
| `GULLY` | z −144 (−76 to +54), ±16 m, 1.5 m deep (×0.6 to 1.1), x −416 to 48, rounded over 48 | a `groove` relief |
| `VALLEY` | middle z −84 to −160 along x ±640; 88 m either side west of x 32, 60 m east of it; blend 40 | two `lines` flat areas, so the waves neither fill the dead ground nor open it |
| SP | (0, 560), facing north, on a flat field of 40 m; Hold the hill's start (0, 460) on one of 30 m | the map's `start` |
| Waves | the biathlon ground's | |
| Edge | the biathlon ground's (barrier 72, rim 9 m, hills beyond) | |
| Obstacles | seed 3117: 80 rocks, 14 walls, 4 houses, kept off the ridge and 12 m off every attacker's way, inside the woods; a farm by hand (two houses and a wall) at (−170, 300) and a barn at (330, −60) | |
| Enemies | `HILL_ATTACKERS` only: no guns, no patrols, no column, so the attackers are enemies 0 to 3 here | `enemies.hill` |
| Commander | field map x −660 to 660, z −720 to 600, grid origin (−700, 700), five places | |
| Crewmate | from behind the ridge up to hull down in the middle, back down, along behind the crest and up again 140 m east | `crewRoute` |

The drawn ground is 16 squares of 400 m plus the low hills beyond the edge, inside the 130,000-triangle budget (`test/maps.test.ts`).

### The mode

- `src/sim/hill.ts` reads the ridge from the map module: `HILL.startX/startZ` (0, 460: well back, with the drive up), `reverseZ` (the reverse slope 100 m behind the crest's middle, where the march ends), `hullDownZ` (32 m behind the crest's middle) and `lookFrom` (the valley 300 m north). The waves set off at 40 s and 80 s (`firstWave`, `secondWave`), and the briefing says "Get there first". `holdView` says `off` anywhere but on the hill ridge's ridge, so the commander never judges a hill on another map (`onHillMap()`).
- `src/systems/hill-system.ts`: Start and Hull down run through `needMap('hill', ...)`; nothing else changed. A switch away stops a run, as every mode's does (F5.13).
- `src/sim/report-points.ts`: the hill's route has its own start line, 30 m north of the hill ridge's SP, and its own RPs. `startMarch` picks the hill ridge for the hill's march and the training area for the others.
- `src/sim/field-map.ts` draws the hill ridge's names, spot heights and objectives on that map only, the HOLD line following the winding crest; the training area's map lost the old hill's spot height and HOLD line.
- The training area's `HOLD_HILL` was kept only as the place the obstacle filter kept clear (`outsideHoldHill`), until F5.17 took both out.

### Both players

Nothing new is sent. The `hill` and `hill-ask` events are already in `MAP_EVENTS`, so a late one from another map is dropped. A guest's Start, March or Hull down asks the host to switch (`map-ask`), and runs on the guest's page once its ground is built, as every mode's button does since F5.13.

## How it plays

The headless simulation in `test/hill.test.ts` ("how it plays") on the second layout: the battery and the damage model against a crude crew already halted at one spot when the run starts, firing every 9 s at the nearest attacker it can see over the crest within 400 m and knocking it out one shot in two. 200 runs each:

| Crew | Held | Knocked out | Overrun | Average time |
| --- | --- | --- | --- | --- |
| Hull down (32 m behind the crest), fighting back | 97.5% | 2.5% | 0% | 4:46 |
| Hull showing (14 m behind), fighting back | 81% | 19% | 0% | 4:35 |
| Hull down, one shot in three, every 12 s | 63.5% | 31% | 5.5% | 4:57 |
| Hull down, firing from 500 m | 99% | 1% | 0% | 4:44 |
| Below the crest (50 m), never firing | 0% | 0% | 100% | 3:26 |
| Hull down, never firing | 0% | 99% | 1% | 4:13 |

The first layout's crews held 97.5%, 82.5% and 68%, in about two and a half minutes. The fight itself plays the same; it is longer because the attackers now drive about 2 minutes before they come over the far ridge, which is the time the crew has to drive up and settle hull down (the crude crew doesn't drive, so in play the first two minutes are the race to the crest). Halting hull down still matters as much (97.5% against 81% held). A real gunner hits a moving tank at 400 m far less often than one shot in two, so treat the table as an upper bound, as before. If the headset check finds the wait too long or the race too easy, `firstWave` (40 s) is the number to turn; if the fight is too easy, `secondWave` (80 s).

## Departures from the building skill

- No new model, packet, HoldKind or event: the map is built from the framework's reliefs, and the attackers reuse the enemy tank.
- The farm and the barn are the game's houses and walls placed by hand; scenery to make the map look like Normandy waits for F6.6.
- The balance numbers come from the crude scripted crew, not play.

## Tests

- `test/hill.test.ts` runs on the hill ridge: the map in the list and the hold check only there; the ridge's height and slopes and its deep reverse slope; that it winds over 20 m and is highest in the middle; the far ridge beyond the enemy's spotting range everywhere, the valley's floor level along its middle; the dead ground behind the fold (from each spot along the band more than 85% of the stream bed's stretch the attackers use hidden, and none of it seen from all of them; the fold's top and the open valley in sight); nothing on the ridge; the hull-down band 28 to 36 m all along the winding crest; the hull-down spot never showing the hull to any point of any route and hull down to 85%+ of those within 500 m that see it; a crew driving up from the start at 15 km/h hull down more than 45 s before any attacker could see it; the attackers as the map's only enemies, their routes from out of spotting range to the foot, clear of obstacles; tanks C and F out of sight in the dead ground for 50 m or more of their way, tank D never; and the run and the simulation above.
- `test/map-hash.test.ts`: the reliefs' new fields change nothing on maps that don't use them. The training area's heights, targets, enemies, sight lines, field map, commander's places, paths and drawn ground hashed afresh, saying so. Its obstacles, range, crewmate's route and surfaces are unchanged.
- `test/report-points.test.ts`: each route checked on its own map from its own SP; `test/field-map.test.ts`: the hill ridge's map shows the ridge's spot heights, names and objectives, and the training area's no longer the old hill; `test/world-map.test.ts`: the hill ridge's page.
- `test/maps.test.ts`, `test/map-switch.test.ts` and `test/z-fighting.test.ts` take the new map by looping over every map: its triangles, its version hash and its obstacles' faces.
- XR smoke test, step 6zd (part six): Missions → Hold the hill → Start goes to the hill ridge (its four attackers and nothing else, the tank well back behind the ridge), then the scenario's checks as before, the first wave placed where it sees the crest, and back to the training area. Step 6zj (part three): March goes to the hill ridge, the tank at its SP, the route as before, and back.
- Network test (`ONLY_FIRING=1`): the guest's Start takes both pages to the hill ridge and runs it on both, the tank at the start behind the ridge; then the waves, the win and the Stop as before, and both back to the training area.

## Headset check

On a Quest 3 after the deploy (Ctrl+Shift+R to clear the cache), seated. Stop at once if you feel unwell.

1. Enter VR alone, gunner's seat. Game menu (Y) → Missions → **Hold the hill → Hull down**. The view goes black, "Loading the hill ridge", and comes back with the tank behind the crest (say roughly how long it took). Look through the gunsight and the periscope: the crest just below the view, the valley beyond it, the fold on the left and the far ridge on the skyline. Say whether it reads as a ridge over a valley, and whether the crest, the fold and the far ridge look natural now rather than ruled lines.
2. **Start**, driver's seat. The tank starts well back behind the ridge: drive up to the crest (say how long it took, and whether you were settled before the first enemy came over the far ridge), halt hull down by the board's calls, then back down out of sight, drive along behind the crest and come up again 100 m along. Say whether the reverse slope felt deep enough to hide in, and how easy the band was to find.
3. Fight it from the gunner's seat (or `?bot=1`). Watch tank C: it should drop out of sight behind the fold after coming over the far ridge and reappear over the fold much closer. Say whether that surprised you, and whether you fired at the attackers on the far ridge before they fired at you.
4. Play it to the end at least twice and read out each debrief (the time, tanks out, first spotted, hits taken of shots, hits through, the hull-down share). Say whether it felt easier or harder than the old hill, and whether the second wave from the ends of the ridge made you move along it.
5. **March**: from SP, over the start line, RP1, RP2 up between the hollows, and RP3 on the reverse slope begins the hill. Read the map case on the way: the ridge, the fold, the far ridge and the red arrow.
6. Drive to the map's edge behind the ridge: the woods stop the tank as on the biathlon ground.
7. Practice → Range run → Start from the hill ridge goes back to the training area, and where the old hill stood is now rolling ground.
8. With two players: the guest presses Hold the hill → Start; both pages go to the hill ridge, both see the briefing, the waves and the debrief.
9. Press **X** for the perf HUD on the crest with all four attackers in view: report the frame time.
