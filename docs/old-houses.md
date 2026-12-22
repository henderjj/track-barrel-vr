# The maps' old houses in the scenery's style (F6.6c)

John's ask (2026-12-22): "Bring the old houses up to the new style." The houses each map placed by hand or at random before the scenery (F6.6) were plain boxes with a low red hipped roof and no windows or doors, and looked unfinished beside the scenery's cottages, churches and barns. They are now drawn in the same style. Only their look changes: every house stands where it stood, the same size, and stops and hides a tank as before.

## What the players see

- **Houses** (every map's own, at random or by hand: the training area's, the hill's and the ambush's farms, the convoy road's village and farmhouse, Two Farms' farmhouses and roadside cottages): plastered or (one in four) stone walls; a gabled roof along the long side, overhanging the walls, tiled or (three in ten) slate; a chimney through the ridge; windows down both long sides, one floor or two (walls 4.4 m and higher); a door in each long side, the back one to one end; a window in each end when it is 5 m wide or more. Most have shutters in one of four colours (green, blue-grey, brown, pale grey); fewer stone houses do.
- **Barns** (Two Farms' two farmyards and the convoy road's farm): dark timber walls, a red-brown roof, big doors in both long sides and a loft door high in one end.
- **The church** in Two Farms' village (each side's): stone walls, a slate roof, tall windows down both sides, the door and a window above it in the east end, and a bellcote with a small spire on the west end of the ridge.
- **The mill** on each Two Farms ridge: a stone tower with a slate cap, a small window on each floor turning round it, a door, and four sails on a hub on its north face.

Each house keeps its look in every copy (the training area repeats) and on every page: the look is chosen from where it stands, not from the ground's shared random numbers, so nothing else on the map is drawn differently.

## How it works

- `houseParts` (`src/scene-assets/scenery.scene-asset.ts`) draws a house from its obstacle with the scenery's own pieces (`walls`, `gableRoof`, `gableEnds`) and a `plate` for each door, window and shutter (a face, top and sides, no back or underside: 8 triangles). A house wider than it is long is turned a quarter round so the ridge runs along its long side. Doors stand on the ground where they are, so a slope neither floats nor buries them.
- `obstacleParts` (`src/scene-assets/terrain.scene-asset.ts`) calls it for every house that isn't the scenery's own; walls are unchanged.
- `Obstacle.building` (`src/sim/maps/map-def.ts`) is `'barn'`, `'church'` or `'mill'` for the few that aren't dwellings, set in `two-farms.ts` and `escort.ts`; the half-turned copy on Two Farms keeps it. Nothing but the drawing reads it.
- Shutters stand 4 cm proud behind windows 8 cm proud, 5 cm taller and lower, and the sails' crossing pairs are 12 mm apart, so no two faces of different colours share a plane (`test/z-fighting.test.ts` checks every map's ground).

## Cost

All of it is merged into the ground's chunk meshes: no new meshes, draw calls or materials. Ground triangles (`test/maps.test.ts`, budget 150,000): training 93,574 to 102,610 (its 9 houses are drawn in 9 tile copies), biathlon 105,224 to 105,748, hill 90,668 to 91,552, convoy 145,723 to 147,477 (the closest), ambush 80,212 to 81,196, Two Farms 135,832 to 139,268. The performance budget's scenes (`npm run test:budget`) stay within their budgets; Two Farms' flag scene draws 209,737 triangles against 217,894.

## Tests

- `test/z-fighting.test.ts`: every map's ground with its houses.
- `test/maps.test.ts`: every map's ground within the triangle budget.
- `test/map-hash.test.ts`: training's DRAWN changed on purpose; its obstacles didn't.

No new hook or browser step: nothing moves or is shared, and the ground's drawing is covered by the tests above.

## Headset check

After the deploy, clear the cache (Ctrl+Shift+R). Use Dev menu → Practice → Map to go to each map, with the weather Clear.

1. **Training.** Drive east of the range to the farm and the houses beyond it: gabled roofs, windows with shutters, a door, a chimney. Say whether they now sit well beside the scenery's cottages.
2. **Convoy.** Drive the road to the village: the houses either side have their doors and windows facing the road and behind; the farm beyond has a farmhouse and a dark timber barn.
3. **Farms.** From the start, the farmhouse and the barn by the yard; drive to the village by the bridge and look at the church (bellcote on its roof) and the cottages; look up at the mill on the ridge to the east (its sails).
4. **Close up.** Stop beside a house and look for any flicker on its windows and shutters, on its doors, or where its roof meets its end walls.
5. **Frame rate.** On the convoy road in the village and on Two Farms by the bridge, press X for the perf HUD: say the fps and the triangles it shows.
