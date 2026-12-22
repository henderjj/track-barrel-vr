# Scenery for each map (F6.6)

Each map gets its own look and the country round it: a patchwork of fields in their crops' colours, hedgerows with oaks in them, orchards, stands of trees, poplar and willow lines, and a farm, hamlet or village with a church tower to steer by; and its own sky, fog and sun. It is the variety John asked for when the maps were planned ([maps-plan.md](maps-plan.md), "F6.6").

The design choice (2026-12-22): **solid scenery, kept off the mission ways.** Hedges, trees and buildings stop the tank like the walls and houses, and hedges and buildings hide what is behind them, but every piece stands only where the map lets an obstacle stand and clear of its roads, routes, positions, guns, flags, spawns, the crewmate's route and the march's report points. The other options were scenery drawn only (nothing solid), or solid with no rules. This was picked for John by the project's coordinator as the recommended option and can be changed.

![Top-down map of the hill ridge with its fields, hedgerows, orchards, poplars and village](images/world-map-hill.png)

## What the players see

| Map | Look | The country |
| --- | --- | --- |
| Training area | Summer day (as before) | Downland: fields beyond the start's 150 m, a few hedges, an orchard and a farm (barn and cottage) east of the lane, oak stands. Kept off the range, the firing lanes, the guns' lines to the lane and Battle's walls. |
| Biathlon ground | Crisp autumn day: deep blue sky, cool haze, a lower golden sun | Northern autumn: stubble, plough and heath, low hedges (1.8 m) with birches in them, birch and spruce stands, a farm by the lanes' far end and a church to the west. Nothing within 40 m of the course or the lanes. |
| Hill ridge | Late summer afternoon: warm haze, the sun low in the west | Normandy bocage: small fields with hedges round most of them, orchards, oaks, a poplar line, willows, a village with a church in the north-east and a barn by the farm. The valley in front of the crest keeps only crops and the odd tree, so the attackers are still seen. |
| Convoy road | Summer morning: blue-grey mist over the river, the sun low in the east | Larger fields, fewer hedges, poplar avenues along the road (gapped at the bend before the bridge), orchards, willows by the river, the village's church beside the road with a barn and cottages. Each gun's line of fire to the road is kept clear of anything that hides. |
| Ambush ground | Hot midsummer noon: high white sun, pale bright haze | Wheat and barley over the killing ground (driven over, hides nothing), poplars 24 m north of the road, orchards by the farm, oaks on the spur, willows, a hamlet with a church south of the road. |
| Two Farms | Summer day: high sun so neither team fights into it, a soft green haze | Summer farmland the same turned half round: pasture, wheat, hay and barley, a few hedges (15% of field sides), an orchard either side of each farm and oak stands. |

- **Fields** are driven over; they only colour the ground (wheat gold, barley pale, hay and pasture greens, plough brown in furrows, stubble, heath, beet). Their edges follow the ground's 16 m triangles, so a field's edge is straight. Inside a map's woods the ground stays grass.
- **Hedgerows** are 2.4 m high (1.8 m on the biathlon ground), about 2.2 m thick, a rounded green bank with a ridge, cut into 10 m pieces for the tank; about half of them have an 8 m gateway. A hedge stops the tank and hides a hull; a sight line 1 m up through one is blocked. Since F6.6b the training area's and the biathlon's plain hedges can be pushed through slowly, leaving a gap, and their trees are trunks of their own; Normandy bocage stays solid ([hedge-gaps.md](hedge-gaps.md)).
- **Trees** stop the tank at their trunk (0.3 to 0.55 m) but hide nothing: the AI and the guns see through them as through a fence.
- **Buildings**: a church (nave and a square tower with a belfry and a slate spire, the tallest thing on the map, to navigate by), barns and cottages. They stop the tank and hide like the map's own houses.
- The **commander's map case** draws hedges as a row of small green circles and trees as small rings; the **world maps** in `docs/images/` show fields, hedges and trees.

## How it is built

- **`src/sim/scenery.ts`** (engine-free): the types a map's `scenery` uses (`MapScenery`: palette, fields, hedges, trees, buildings, extra clear zones, an optional `stands` rule and `halfTurn`), helpers to lay them out (`patchwork` for grid-snapped fields with hedges on their north and east sides, `treeLine`, `orchard`, `stand`), the palettes (`NORMANDY`, `DOWNLAND`, `NORTHERN_AUTUMN`), and `sceneryLayout(map, taken)`, which decides what stands: buildings first (all of a building's parts or none), then each hedge cut into 10 m pieces (the survivors joined back into runs for drawing), then trees. A piece stands only if the map's `stands` rule allows it (by default where a random rock may), it is a metre clear of everything placed before it, and it is clear of the ways.
- **The ways** (`wayZones`): every road (6 m past its edge), road-graph edge (9 m), position, gun, team flag, spawn and start (25 to 45 m round), tank, hill and column route (15 m; 8 m for a tree), the crewmate's route (12 m), plus each map's own `clear` lines (the hill's march, the training guns' lines to the lane, the escort guns' lines to the road, which keep off only what hides). A map that repeats checks every copy near the piece; Two Farms checks its zones turned half round too, so its north half is the south's turned.
- **`src/sim/terrain.ts`** adds the layout's obstacles after the map's own (`SCENERY`), so the tank, the guns' sight, the AI's planner, the commander's map and the crewmate's way-finding all use them with no other change. `obstaclesBlock` skips trees as it skips fences.
- **`src/scene-assets/scenery.scene-asset.ts`** models a hedge run, each tree kind, and each building, low-poly and vertex-coloured; **`terrain.scene-asset.ts`** colours the ground by field and merges the scenery into the ground's 400 m chunks (one draw call each, as before). Hedge runs are cut where they cross a chunk's side so each chunk holds only its own.
- **Looks**: `src/sim/maps/looks.ts` has a look per map (dome, fog colour, sun). Every look keeps the summer day's sky light, through which the cabin is lit, and fog at 450 to 780 m, so what the crew can see doesn't change between maps. Weather other than Clear replaces the look as before ([weather.md](weather.md)).

## After the first headset look

- **Floating tree tops** (John, convoy road, 2026-12-22): a crown's corners are moved up to a fifth of its size at random, which can lift its underside 1 to 3 m above where a wood's tree's trunk used to end (and up to a metre on poplars, oaks and apple trees), so the crown seemed to float. Every trunk now runs up into its crown's middle, hidden inside it. It costs no extra triangles. Renders before and after: the project thread.

## Numbers

| Map | Fields | Hedges | Trees | Buildings | Ground triangles |
| --- | --- | --- | --- | --- | --- |
| Training area (×9 tiles drawn) | 22 | 4 runs, 0.2 km | 39 | 2 | 92,818 |
| Biathlon ground | 81 | 85 runs, 6.4 km | 74 | 4 | 102,768 |
| Hill ridge | 120 | 129 runs, 9.2 km | 64 | 6 | 90,668 |
| Convoy road | 208 | 177 runs, 11.6 km | 161 | 4 | 145,723 |
| Ambush ground | 98 | 125 runs, 8.3 km | 123 | 5 | 80,212 |
| Two Farms | 150 | 56 runs, 3.0 km | 96 | 0 | 135,832 |

- **The ground's triangle budget is now 150,000** (`GROUND_TRIANGLE_BUDGET`, was 130,000). John's Quest 3 benchmarks (2026-12-20) drew 169,000 triangles in Flag at 88.5 fps with no more dropped frames than Battle's 73,000, so triangles are not what costs frames there; most of each map is outside the view and culled by chunk. The convoy road and Two Farms are nearest it. No new draw calls: the scenery is in the ground's chunks.
- Laying a map's scenery out takes 1 to 6 ms (spatial buckets of 50 m), once per map switch.
- Building a map's ground with its scenery takes longer during the switch's black: headless, Two Farms 0.29 s → 0.45 s and the convoy road 0.23 s → 0.46 s (the first try took 1.1 s and 0.77 s until the ground's colour stopped testing every vertex against every wood's outline and every field; woods now skip by their box first and fields are filed in 64 m squares).
- **Two Farms' hedges are sparse (15% of field sides)**: at 30% the AI-against-AI fights stalled more often (CTF 5 a side reached 13 stalls in 24 matches against a limit of 12). The stalls that remain are tanks queued at the bridge, as on main.

## Tests

- `test/scenery.test.ts`: every map has scenery and a look; the layout is the same every time; every solid piece is clear of the map's ways and stands where the map allows; a metre from the map's own obstacles; a hedge hides, a tree doesn't; fields lie on the ground grid without overlapping; `fieldAt` finds the crop.
- `test/maps.test.ts`: each map's ground within the triangle budget, and each 400 m chunk holding only its own square's scenery.
- `test/z-fighting.test.ts` checks every map's ground with its scenery on it.
- `test/map-hash.test.ts`: the training area's obstacles, sight lines, commander's map, paths and drawn ground changed on purpose (its heights, targets, enemies, range and routes did not).
- `test/report-points.test.ts`, `test/two-farms-map.test.ts`, `test/escort-map.test.ts`, `test/ambush-map.test.ts`, `test/bridge-drive.test.ts`, `test/ctf.test.ts` and `test/tank-ai.test.ts` still pass with the scenery standing: marches find their way, the maps stay symmetric, the bridges drive, and the AI fights end.
- **XR smoke test** (step 6zl, Two Farms): `window.__map.state()` now reports `scenery` (hedge runs, trees, buildings) and the look's `fog` colour; Two Farms has hedges and trees and its own fog colour.

## Headset check

Use Dev menu → Practice → Map to go to each map, with the weather Clear (Dev menu → Practice → Weather → Clear).

1. **Training.** From the start, look round through the slit and the sights: the range and the lane are as before, with fields, a few hedges, an orchard and a farm out beyond 150 m to the east. Drive Battle's advance once: the guns are still seen from the lane.
2. **Biathlon.** The sky is a deeper blue and the haze cooler than the training area's. Drive a lap: nothing new on the course or in the firing lanes; birches and spruces, stubble and plough round it, the church to the west.
3. **Hill.** A warm late-afternoon light. Drive from the start up to the crest (or Dev menu → Missions → March): the way to RP1, RP2 and the crest is clear. From the crest, the valley is open fields; hedges and orchards behind you and on the far side; the church tower in the north-east.
4. **Convoy.** The morning mist. Drive the road from the start to the bridge: poplar avenues along the road, gapped on the bend before the bridge; the church beside the road in the village. Check the bridge still drives at speed.
5. **Ambush.** The bright noon. From the ambush spot, the killing ground is wheat and barley and the road is in clear sight; poplars beyond the road.
6. **Farms.** A soft green haze. A few hedges and orchards round each farm, the same on both sides. Play a capture the flag match: the AI tanks get round the hedges.
7. **Close up.** Drive up to a hedge and stop against it: the tank stops; from behind it an AI tank or gun can't see your hull. Drive into a lone tree: it stops the tank. Look for any flicker where a hedge meets the ground, on a church's windows and door, or where a hedge crosses between fields.
8. **Frame rate.** On the convoy road and on Two Farms, press X for the perf HUD while looking along the road and across the fields: say the fps and the triangles it shows.
