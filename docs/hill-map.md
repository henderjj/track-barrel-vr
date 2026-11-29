# Hold the hill on its own map (F5.14)

The third step of the [maps plan](maps-plan.md) (approved by John on 2026-11-28), the first of the three mission maps: "Hold the hill" ([hold-the-hill.md](hold-the-hill.md), F5.9) moved off the training area onto a map of its own, the **hill ridge**. The plan asked for "a real ridge line with a valley in front for the attackers to cross, dead ground they can use, and the reverse slope deep enough to retire to". The scenario's rules (the two waves, the commander's calls, won with all four out, lost knocked out or overrun) are as before. Only the ground, the attackers' ways and the numbers that follow the ground are new. It builds on the [map framework](map-framework.md) (F5.12) and [map switching](map-switching.md) (F5.13).

![The hill ridge from above: the crest to hold across the middle with the hull-down band behind it, the valley north of it with the fold and the dry stream bed in its western half, the far ridge beyond, the four attackers' routes from behind the far ridge and the valley's ends to the foot of the forward slope, the start of the scenario on the reverse slope, SP far behind it, and woods round the edge](images/world-map-hill.png)

## What a player experiences

- **The mode picks its map.** Missions → Hold the hill → Start, March or Hull down on any other map goes to the hill ridge first: the view outside fades to black, "Loading the hill ridge", and it fades back in with the tank where that button puts it. Practice → Map → Hill ridge drives it freely, the tank at SP. Any other mode's button on the hill ridge goes back to its own map.
- **The ridge** runs east and west across the map, its crest 480 m long and 8 m high (two metres higher than the old hill), fading away 64 m beyond each end. The forward slope falls into the valley over 96 m (about 7° at its steepest). The reverse slope is long and gentle (128 m, about 5°). A tank 50 m or more behind the crest is out of sight of the whole valley, so the crew can back down off the crest, drive along behind it and come up somewhere else.
- **The hull-down band** is 26 to 38 m behind the crest, all along it (it was 22 to 30 m on the old hill: the ridge is higher and its top broader, so the band is wider and a little further back). Nearer the crest the hull shows; further back the gun can't clear it. The commander's calls are unchanged. Hull down parks the tank 32 m behind the crest's middle.
- **The valley** in front is about 160 m across between the two ridges' slopes, its floor smoothed flat.
- **The dead ground.** Across the valley's western half a low fold, 4 m high, runs east and west 160 m in front of the crest, with a dry stream bed 1.5 m deep along its far foot. From the crest the ground just behind the fold can't be seen: a tank down there is out of sight until it tops the fold about 190 m away. The valley's eastern half is open all the way across.
- **The far ridge** is 6 m high and 400 m north of the crew's crest, 430 m from the hull-down band. That is beyond the 400 m at which an enemy tank spots, so an attacker coming over it hasn't seen the crew yet, while the crew sees it come over the skyline.
- **The attackers** start out of sight, 490 to 640 m from the hull-down spot, and drive to the foot of the forward slope, 100 m in front of the crest:
  - first wave: **tank C** comes over the far ridge west of the middle, drops into the dead ground behind the fold, follows the stream bed east and tops the fold 190 m out. **Tank D** comes straight across the open eastern half.
  - second wave: **tank E** comes along the valley from the east and turns in at the ridge's eastern end; **tank F** comes from the west through the dead ground and turns in at its western end.
- **The start**: Start puts the tank on the reverse slope 100 m behind the crest's middle, out of sight, facing north, as before.
- **The approach march** (Missions → Hold the hill → March) starts at SP, 500 m behind the crest at the map's start, crosses its start line 30 m ahead, passes RP1 and RP2 by the farm on the reverse slope's foot, and reaches RP3, the scenario's start, where the hill begins.
- **The commander's map** of the hill ridge shows the ridge, the valley, the fold, the far ridge and the farm, with spot heights on the crest, the fold and the far ridge, SP, the crest pencilled HOLD and a dashed red arrow down the valley: "Enemy tanks expected".
- **Its edge** is the biathlon ground's: woods 72 m in from the map's border stop the tank, the ground rises behind them, and low hills roll away into the fog.
- **The training area** loses the old hill: where it stood is rolling ground. Its random obstacles stay where they were (the ones taken out for the hill stay out until F5.17 tidies the area). The map course's "hold hill crest" and "house behind the hold hill" places are gone from it.

## How it works

### The map (`src/sim/maps/hill.ts`)

`HILL_MAP`, id `hill`, a finite 1.6 km square built from the framework's pieces, so the ground builder, the drawn ground and the switch needed nothing new:

| Part | Numbers | As |
| --- | --- | --- |
| `RIDGE` | crest z −160, x −240 to 240, fade 64, 8 m, ahead 96, behind 128, blend 32 | a `ridge` relief (the waves smoothed round it) |
| `FAR_RIDGE` | crest z −560, x −480 to 480, fade 112, 6 m, ahead 64, behind 144 | a `ridge` relief |
| `FOLD` | z −320, ±48 m, 4 m, x −400 to 64, fade 64 | a `bump` relief |
| `GULLY` | z −384, ±16 m, 1.5 m deep, x −416 to 48, fade 48 | a `groove` relief |
| `VALLEY` | x ±640, z −432 to −256, blend 32 | a flat area, so the waves neither fill the dead ground nor open it |
| SP | (0, 340), facing north, on a flat field of 40 m | the map's `start` |
| Waves | the biathlon ground's | |
| Edge | the biathlon ground's (barrier 72, rim 9 m, hills beyond) | |
| Obstacles | seed 3117: 80 rocks, 14 walls, 4 houses, kept off the ridge and 12 m off every attacker's way, inside the woods; a farm by hand (two houses and a wall) at (−150, 40) and a barn at (300, −250) | |
| Enemies | `HILL_ATTACKERS` only: no guns, no patrols, no column, so the attackers are enemies 0 to 3 here | `enemies.hill` |
| Commander | field map x −560 to 560, z −700 to 400, grid origin (−600, 500), five places | |
| Crewmate | from SP's side up to hull down in the middle, back down, along behind the crest and up again 140 m east | `crewRoute` |

The drawn ground is 16 squares of 400 m plus the low hills beyond the edge, inside the 130,000-triangle budget (`test/maps.test.ts`).

### The mode

- `src/sim/hill.ts` reads the ridge from the map module: `HILL.startX/startZ` (0, −60), `hullDownZ` (−128) and `lookFrom` (the valley 300 m north). `holdView` says `off` anywhere but on the hill ridge's ridge, so the commander never judges a hill on another map (`onHillMap()`).
- `src/systems/hill-system.ts`: Start and Hull down run through `needMap('hill', ...)`; nothing else changed. A switch away stops a run, as every mode's does (F5.13).
- `src/sim/report-points.ts`: the hill's route has its own start line, 30 m north of the hill ridge's SP, and its own RPs. `startMarch` picks the hill ridge for the hill's march and the training area for the others.
- `src/sim/field-map.ts` draws the hill ridge's names, spot heights and objectives on that map only; the training area's map lost the old hill's spot height and HOLD line.
- The training area's `HOLD_HILL` is kept only as the place the obstacle filter still keeps clear (`outsideHoldHill`), until F5.17.

### Both players

Nothing new is sent. The `hill` and `hill-ask` events are already in `MAP_EVENTS`, so a late one from another map is dropped. A guest's Start, March or Hull down asks the host to switch (`map-ask`), and runs on the guest's page once its ground is built, as every mode's button does since F5.13.

## How it plays

The headless simulation in `test/hill.test.ts` ("how it plays") on the new map: the battery and the damage model against a crude crew halted at one spot, firing every 9 s at the nearest attacker it can see over the crest within 400 m and knocking it out one shot in two. 200 runs each:

| Crew | Held | Knocked out | Overrun | Average time |
| --- | --- | --- | --- | --- |
| Hull down (32 m behind the crest), fighting back | 97.5% | 2.5% | 0% | 2:29 |
| Hull showing (14 m behind), fighting back | 82.5% | 17.5% | 0% | 2:14 |
| Hull down, one shot in three, every 12 s | 68% | 32% | 0% | 3:01 |
| Hull down, firing from 500 m | 99% | 1% | 0% | 1:59 |
| Below the crest (50 m), never firing | 0% | 0% | 100% | 1:47 |
| Hull down, never firing | 0% | 95% | 5% | 2:23 |

On the old hill the same crews held 93%, 77% and 57%, a hiding crew was overrun in about 70 s, and a hull-down crew that never fired was knocked out after about 90 s. The new ground gives the crew a little more: the attackers come from further and can be engaged over the far ridge before they can spot the crew, and a fight lasts about two and a half minutes instead of one and a quarter. Halting hull down still matters as much (97.5% against 82.5% held). The crude crew's 400 m limit matters: allowed to fire from 500 m it holds 99% and ends the fight 30 s sooner. A real gunner hits a moving tank at 450 m far less often than one shot in two, so treat the table as an upper bound, as before. If the headset check finds it too easy, the second wave's time (100 s) or the far ridge's distance are the numbers to turn.

## Departures from the building skill

- No new model, packet, HoldKind or event: the map is built from the framework's reliefs, and the attackers reuse the enemy tank.
- The farm and the barn are the game's houses and walls placed by hand; scenery to make the map look like Normandy waits for F6.6.
- The balance numbers come from the crude scripted crew, not play.

## Tests

- `test/hill.test.ts` runs on the hill ridge: the map in the list and the hold check only there; the ridge's height and slopes and its deep reverse slope; the far ridge beyond the enemy's spotting range, the valley's floor level; the dead ground behind the fold (a tank in the stream bed hidden from the hull-down band, the fold's top and the open valley in sight); nothing on the ridge; the hull-down band 26 to 38 m all along the crest; the hull-down spot never showing the hull to any point of any route and hull down to 85%+ of those that see it; the attackers as the map's only enemies, their routes from out of spotting range to the foot, clear of obstacles; tanks C and F out of sight in the dead ground for 50 m or more of their way, tank D never; and the run and the simulation above.
- `test/map-hash.test.ts`: the training area's heights, targets, enemies, sight lines, field map, commander's places, paths and drawn ground hashed afresh, saying so. Its obstacles, range, crewmate's route and surfaces are unchanged.
- `test/report-points.test.ts`: each route checked on its own map from its own SP; `test/field-map.test.ts`: the hill ridge's map shows the ridge's spot heights, names and objectives, and the training area's no longer the old hill; `test/world-map.test.ts`: the hill ridge's page.
- `test/maps.test.ts`, `test/map-switch.test.ts` and `test/z-fighting.test.ts` take the new map by looping over every map: its triangles, its version hash and its obstacles' faces.
- XR smoke test, step 6zd (part six): Missions → Hold the hill → Start goes to the hill ridge (its four attackers and nothing else), then the scenario's checks as before, the first wave placed where it sees the crest, and back to the training area. Step 6zj (part three): March goes to the hill ridge, the tank at its SP, the route as before, and back.
- Network test (`ONLY_FIRING=1`): the guest's Start takes both pages to the hill ridge and runs it on both, the tank on the ridge; then the waves, the win and the Stop as before, and both back to the training area.

## Headset check

On a Quest 3 after the deploy (Ctrl+Shift+R to clear the cache), seated. Stop at once if you feel unwell.

1. Enter VR alone, gunner's seat. Game menu (Y) → Missions → **Hold the hill → Hull down**. The view goes black, "Loading the hill ridge", and comes back with the tank behind the crest (say roughly how long it took). Look through the gunsight and the periscope: the crest just below the view, the valley beyond it, the fold on the left and the far ridge on the skyline. Say whether it reads as a ridge over a valley.
2. **Start**, driver's seat. Drive up to the crest, halt hull down by the board's calls, then back down out of sight, drive along behind the crest and come up again 100 m along. Say whether the reverse slope felt deep enough to hide in, and how easy the band was to find.
3. Fight it from the gunner's seat (or `?bot=1`). Watch tank C: it should drop out of sight behind the fold after coming over the far ridge and reappear over the fold much closer. Say whether that surprised you, and whether you fired at the attackers on the far ridge before they fired at you.
4. Play it to the end at least twice and read out each debrief (the time, tanks out, first spotted, hits taken of shots, hits through, the hull-down share). Say whether it felt easier or harder than the old hill, and whether the second wave from the ends of the ridge made you move along it.
5. **March**: from SP, over the start line, RP1, RP2 by the farm, and RP3 begins the hill. Read the map case on the way: the ridge, the fold, the far ridge and the red arrow.
6. Drive to the map's edge behind the ridge: the woods stop the tank as on the biathlon ground.
7. Practice → Range run → Start from the hill ridge goes back to the training area, and where the old hill stood is now rolling ground.
8. With two players: the guest presses Hold the hill → Start; both pages go to the hill ridge, both see the briefing, the waves and the debrief.
9. Press **X** for the perf HUD on the crest with all four attackers in view: report the frame time.
