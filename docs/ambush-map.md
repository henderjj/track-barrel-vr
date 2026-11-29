# Ambush a column on its own map (F5.15)

The fourth step of the [maps plan](maps-plan.md) (approved by John on 2026-11-28): **Ambush a column** ([ambush.md](ambush.md), F5.10) moves off the training area onto a finite map of its own, the **ambush ground**, as the biathlon did in F5.13 ([map-switching.md](map-switching.md)). The fight is the same, at the same ranges and with the same column, timings and tuning. What is new is the ground round it: the column's own road, a farm at a crossroads for it to turn away at, a line of field walls to wait behind, and a low spur that hides the column's approach.

![The ambush ground from above: the road across the north from woods to woods, the farm road turning north at the farm, the field wall line with the ambush spot behind its middle, the spur to its north-east, and the march from SP](images/world-map-ambush.png)

## What players experience

- **The mode picks its map.** Missions → Ambush a column → Start (or March) on the training area fades to black, says "Loading the ambush ground", builds it and starts the mission there, as Practice → Biathlon does for the biathlon ground. Practice → Map has a third button, **Ambush ground**, to drive it freely. Starting any training-area mode from it goes back.
- **The ground**: a 1.4 km square of rolling grass with woods round its edge. Unlike the biathlon ground's straight woods, these wind (John's ask): long bays and points up to 70 m deep, and the corners rounded off on 200 m curves. The tank stops against the first trees, 72 m in from the map's border at the woods' furthest out and further in elsewhere. Its own random rocks, walls and a few houses, kept off the road, the field and the march.
- **The road**: a dirt road across the north of the map, 7 m wide, running out of the woods in the east and into the woods in the west, with a farm road leaving it north at a **farm** (a farmhouse and a barn) 370 m west of the ambush and running 260 m up into the woods. The roads run on into the woods, the trees parted for them. It is drawn on the ground, dirt under the tracks, and on the commander's map.
- **The column** comes along the road from the east, the vehicles waiting behind its start further up the road (no longer appearing out of nothing), passes 240 m in front of the wall, and turns north up the farm road at the farm. Reaching the end of its way 240 m up the farm road, near the woods, is getting away: the escape road is longer than first drawn (John asked for the whole layout to move 160 m south for it), so the crew has longer to stop the lorries. The lorries run for it there once the ambush is sprung.
- **The wall line**: the ambush's 30 m dry stone wall is the middle of seven, a field boundary 230 m long with 4 m field gates between the stretches, so the crew can choose its spot along it. The line runs along a low rise 1.2 m above the road. The wall and the tank behind it stand at one height, and the field in front of it, down to the road, is flat and clear: nothing hides the road from the wall.
- **The spur**: a low spur 3 m high, 190 m east of the ambush, runs north towards the road and stops short of it. The column coming from the east is behind it until it comes round its end, about 300 m from the wall, and the crew is hidden from the column until then. Without it, on flat open ground, the column spotted the waiting tank 40 m before its lead drew level. Dips in the training area's rolling ground used to hide the column for about as long.
- **SP and the march**: the tank starts the map, and Missions → March starts, at SP, 600 m south of the wall facing north, out of the road's sight. The start line is 30 m north of SP; RP1 and RP2 lead to the wall, and RP3 is the ambush spot itself, where the mission begins with the tank as it came.
- **The commander's map** of the ambush ground shows the road, the farm, the wall line, the spur's contours, SP, the ambush spot and the column's expected way in red pencil, and the march's route in blue. The map course (Steer a course) has six places of its own here: the crossroads by the farm, the gates either side of the ambush wall, SP, the road north of the spur and the farm road by the northern woods.
- **The training area** no longer has the column or its pencil on the commander's map. Its old ambush wall stays as a plain wall (called "the field wall in the north-west" on its map course) until F5.17 tidies the training area. The battery there now numbers the hill's attackers straight after the patrolling tanks (indices 5 to 8).

## Numbers

| | Value | Why |
| --- | --- | --- |
| Map | 1,408 m square, finite | the road, the field and a 600 m march with room round them; half a whole number of 16 m cells |
| Woods | first trees 72 m in at their furthest out, winding in by up to 70 m more (waves of about 530, 270, 130 and 60 m), corners rounded on 200 m curves; 60 m deep, hills beyond | John's ask for a curvier, more natural line; the ground's rise and the tank's stop line follow it |
| Road | z −336, x from woods to woods; farm road at x −368 north to the woods; 3.5 m half-width, flat 17 m either side | on grid lines, so every cell it crosses is flat (the training area's cross road's corridor) |
| Column's way | from x 400 west to the farm, then 240 m north | its start 466 m from the ambush, as on the training area (in the fog), its end 600 m off; the escape road 110 m longer than first drawn |
| Ambush spot | (0, −96), facing north | 240 m south of the road, 9 m behind the wall's middle |
| Wall line | 7 stretches of 30 m, 1.5 m high, 4 m gates, z −105 | the middle one is F5.10's wall |
| Rise | 1.2 m at the wall line, falling to the road over 200 m and behind over 160 m | on the training area the ambush spot stood 0.56 m above the road; the wall and the tank stand within 1 cm of one height |
| Spur | a raised cosine 3 m high across x 192, ±48 m, full from z −300 to −200, gone by −316 | hides the column east of x ≈ 200; it stops before the road's flat corridor |
| SP | (0, 504), facing north | 600 m south of the ambush spot |
| March | SL 30 m north of SP; RP1 (−40, 254), RP2 (−50, 34), RP3 the ambush spot | 600 m, as the training area's march; RP1 on a low rise, out of a dip |
| Random obstacles | seed 5151: 70 rocks, 14 walls, 6 houses | kept off the roads' corridors, the field, the march, the farm and SP |
| Ground drawn | 16 squares of 352 m and 12 hill meshes, under the 130,000 triangle budget | `test/maps.test.ts` |

## How it works

- **`src/sim/maps/ambush.ts`** is the map: `AMBUSH_GROUND`, with the road (`AMBUSH_ROADS`, `ROAD_Z`, `FARM_X`), the wall (`AMBUSH_WALL`, which `src/sim/ambush.ts` places the tank behind), the rise and the spur (`SPUR`), the column's way (`enemies.column`), SP (`AMBUSH_SP`, the map's start) and the march (`AMBUSH_MARCH`, read by `src/sim/report-points.ts`), the commander's field map and places, and the crewmate's own drive (SP to the wall and back). It is in `MAPS` (`src/sim/maps/map-list.ts`) and the training area's `enemies` no longer has a `column`.
- **Roads of a map's own** (new, for the escort's map too): `MapDef.roads` is a list of straight stretches (`MapRoad`: from, to, half-width). `src/sim/map-roads.ts` gives `onMapRoad` (dirt in `ground-surface.ts`, no scatter on it), `roadFlat` (the flat corridor as a map's flat area) and `roadOffset` (for a map's obstacle rules). `src/scene-assets/map-road.scene-asset.ts` draws each stretch as a ribbon laid 4 cm proud of the ground, sampled every 4 m and at every grid line, filed into the ground's squares. The field map draws them, cut at its edge.
- **A winding edge** (new, any finite map can have one): `MapEdge.wiggle` (`EdgeWiggle`: amplitude, seed, corner radius) and the same on the map's `rim` relief. `edgeInset` in `src/sim/maps/map-areas.ts` gives how far in the line stands at each point along each side; `pastEdgeLine` is the line's test (the crewmate's paths, the random obstacles' rule), `windingEdgeLine` the invisible edge obstacles along it in 8 m pieces, `rimRise` the ground's rise behind it, and the woods' trees and crowns (`terrain.scene-asset.ts`) follow it. A map without a wiggle (the biathlon ground) is drawn and built exactly as before. `edgeLine(size, barrier)` in `map-def.ts` still makes a straight one.
- **The mode picks its map**: `startMissionRun` (`missions-system.ts`) needs the ambush ground, and `startMarch` (`report-points-system.ts`) the ambush ground for the ambush (Hold the hill's march stays on the training area). The `__report.march` hook goes through `startMarch` too, so a test's march switches map as the menu's does.
- **Nothing new on the network**: the switch is F5.13's `map` event; the ambush's own events (`ambush`, `ambush-ask`, the battery's `enemy`) are unchanged. On the ambush ground the battery is the column alone, at indices 0 to 3, and its shells' targets start at 0 (no range targets), which `window.__firing.enemyFirst` reports.
- **The crewmate** holds fire as before (until the lead is within 300 m or the ambush is sprung), and drives SP → wall → SP when it drives on its own.

## Tests

- **`test/ambush-map.test.ts`**: the map in the list, finite, the column its only enemy (and gone from the training area); the roads flat, dirt and drawn 4 cm proud at every vertex, the corner filled; nothing but the wall line between the walls and the road; the wall line's seven stretches and gates; the wall and the tank at one height above the road; the spur's height and its end short of the road; passing room past every obstacle; SP clear, the march's way open; the crewmate's legs and the map course's places clear and on the field map; the woods' edge winding within its bounds and rounded at the corners, the ground rising behind it and an edge obstacle all along it, random obstacles 30 m inside it, and the biathlon ground's edge still straight.
- **`test/ambush.test.ts`** now runs on the ambush ground: the column the battery's only group; its way along the drawn road, ends in the fog and inside the woods; hull down behind the wall (only the turret seen, the crew seeing the road once the column is round the spur, both hidden behind it); a still tank not spotted before the lead is level with it.
- **`test/field-map.test.ts`** draws the ambush ground's map (the road cut at the sheet's edge, red pencil for SP, the ambush and the column); **`test/report-points.test.ts`** marches the ambush's route from its own SP on its map; **`test/map-hash.test.ts`** takes the training area's targets, enemies, field map and commander afresh, saying why. `test/maps.test.ts`, `test/map-switch.test.ts` and `test/z-fighting.test.ts` check every map in `MAPS`, this one included (budget, version, z-fighting).
- **XR smoke test** (part six, step 6zc): Missions → Ambush a column → Start on the training area goes to the ambush ground (the switch's time printed), the column its four enemies from index 0, the tank behind the wall; the column drawn on the road seeing only the turret; won with three out; Stop; then back to the training area.
- **Network test** (`ONLY_MISSION=1`): the guest's Start takes both pages to the ambush ground and runs it on the host; the column drawn within a few metres on the guest's page; a lorry knocked out on both; the guest's Stop; the guest's March on the ambush ground, its SL, RPs and position on both pages.

## Departures

- **The field before the wall is flat.** A real ambush field would roll a little; here it is flat so no fold hides the road from the wall, and the spur does the hiding where it is wanted. F6.6 can add hedgerows and texture.
- **No hedge yet**: the plan offered "a hedge or wall line"; it is a wall line, since a wall's height is what the hull-down tests and the sight lines already know. Hedges come with F6.6's scenery.

## Headset check

After the deploy (Ctrl+Shift+R to clear the cache), solo first:

1. On the training area, Missions → Ambush a column → Start. The view goes black, "Loading the ambush ground" shows, and it comes back with the tank behind the wall, the briefing on the sign. Please say roughly how long the switch took.
2. Look north over the wall: a dirt road across your front about 240 m off, a farm to the left where a road turns north into the woods, a low spur off to the right. The field in front is open grass.
3. Wait: the column comes out from behind the spur on the right (it can't be seen before), drives past and turns up the farm road. Spring it and fight as before. Say whether the spur's reveal at about 300 m feels right.
4. Practice → Map → Ambush ground, then drive along the wall line through a gate and down to the road: the road is dirt under the tracks (the track sound changes), the farm stands back from it, and the woods stop the tank at each end. Then drive along the woods' edge for a stretch and round a corner: it should wind in bays and points and curve round the corner, look natural, and stop the tank against its trees everywhere (no gap to slip through).
5. Missions → Ambush a column → March: the tank at SP facing north, the briefing names the SL's grid reference; the commander's map shows the route in blue and the road, farm and wall line. Drive the march and the ambush begins at RP3.
6. Practice → Range run → Start goes back to the training area. Missions on it: Hold the hill still runs there.
7. In a crew: the guest presses Missions → Ambush a column → Start; both go to the ambush ground and the ambush runs on both.
8. The perf HUD's frame time on the ambush ground is no worse than on the training area.
