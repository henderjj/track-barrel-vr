# The convoy road: escort a convoy on its own map (F5.16)

The fourth step of the [maps plan](maps-plan.md): the escort ([escort.md](escort.md), F5.8) leaves the training area's range road for a map of its own, the **convoy road**. The plan asked for "a road several kilometres long through a village, a bridge and woods, so the convoy's danger comes from more than one place and the trucks have somewhere to get to". The convoy road is 2 km of dirt road (the map is 1.9 km square, so the road bends across it) from a wood where the convoy forms up, through a village, over a river with one stone bridge, to a farm. A gun covers each of the three places.

![Top-down map of the convoy road: the road from Long Wood at the bottom left, north-east through the village, north over the river's one bridge, and north-east to the farm; three guns, two tank routes, woods](images/world-map-escort.png)

The picture is drawn from the game's own numbers (`node scripts/draw-map.mjs`, [world-map.md](world-map.md)).

## What players experience

- **Missions → Escort a convoy → Start** (or Ambush) on any other map fades to black, builds the convoy road and starts the convoy there, as each mode does since F5.13 ([map-switching.md](map-switching.md)). **Practice → Map → Convoy** drives it freely.
- **Long Wood.** The tank starts on the road inside a long belt of conifers, facing north, with the four trucks waiting behind it under the trees. Nothing outside the wood can see into it, so the convoy forms up in cover. The road leaves the wood about 280 m up.
- **The open stretch and gun A.** Out of the wood the road bends north-east across open, rolling fields. Gun A is dug in 260 m to the west and sees the road from about 270 m to 670 m up it, but for a few stretches where the copse and the ground's roll hide it: the first danger, from the flank, the moment the convoy leaves cover. Ambush puts the tank here, 400 m up.
- **The village** (about 820 m up): nine houses with garden walls either side of the road. Gun B stands just east of the village, laid back down the road, and sees the road on the approach (350 to 660 m) and through and past the village (850 m to the bridge). The houses hide it from the road until the convoy is close, and give a tank cover to fight from.
- **The enemy tanks** come up once the lead truck is 120 m past the village (about 940 m): tank A from the east towards the bridge, tank B from the west on the far side of the river.
- **The river and the bridge** (about 1360 m up). The river runs right across the map, 35 m of water too deep to ford: the tank stops at its banks. It winds north and south in gentle bends up- and downstream (up to about 60 m off its line), and runs straight and square across the road for 45 m either side of the bridge, easing into its bends over the next 260 m. The stone bridge, 64 m long and 8 m wide between its parapets, is the only way over. On the bridge there is no verge, so a truck knocked out there is a wreck in the road: the trucks behind wait until the tank has dealt with it (they still drive round it, as everywhere). Gun C stands on the far side by a wood, laid on the bridge, and sees the road from the village to well past the bridge (940 to 1770 m).
- **The farm** (2035 m up): a farmhouse, a barn and yard walls. When the tank gets there the trucks drive past it into the farmyard, and the convoy is through.
- **The woods** have natural outlines: rounded, bulging and dipping irregularly, no two alike. Long Wood's two halves are cut straight along the road where it runs through them, 30 m apart.
- **The edge**, as on the biathlon ground: woods all round about 70 m in from the border, which stop the tank, and low hills beyond. The road runs into the edge's woods at both ends.
- **The commander's map** shows the road, the river, the bridge, the village, the farm and the woods (a green fill with tree rings and an inked edge), with their names. Hold the hill and Ambush a column's March keep their routes; the escort's own March route is SL across the road at the start, RP1 out of Long Wood, RP2 in the village, RP3 just over the bridge.

## How it works

| File | What |
| --- | --- |
| `src/sim/maps/escort.ts` | The map: its road's line, the river, bridge, village, farm, woods, guns, tank routes, edge, the commander's numbers, and `CONVOY` (the places along the road the escort uses) |
| `src/sim/road-path.ts` | `RoadPath`: a road as a line through waypoints, each corner rounded into an arc, measured along. The trucks drive along it, the escort's distances are along it, the ground draws it |
| `src/sim/map-woods.ts` | A map's own woods (`MapDef.woods`): natural outlines (`naturalWood`), the 'wood' strips across them the tank stops against, and whether a point is in or near one |
| `src/sim/map-bridges.ts` | A map's own bridges (`MapDef.bridges`) and still water (`MapDef.waters`): the deck's height, the parapets as obstacles, where the water is |
| `src/scene-assets/map-bridge.scene-asset.ts` | The bridge (deck, parapets, pier) and the water drawn |
| `src/scene-assets/terrain.scene-asset.ts` | Woods drawn from their outlines: a row of trees round the edge, a canopy over the rest |

- **The road.** `CONVOY_ROAD` is a `RoadPath` through seven waypoints with 60 m corners. The escort measures everything along it from the tank's start: a truck's place (`truckPlace`, 1.6 m right of the middle, or 5.6 m on the verge as a wreck), where the tank is (`convoyD`), the ambush and the farm. It is also a map road (`MapDef.roads`, from the F5.15 groundwork), so the ground under it is flat across, dirt underfoot, and kept clear of the random rocks, walls and houses.
- **The river** follows `riverZ(x)`: its line at RIVER.z for 45 m either side of the bridge, and beyond that three waves of 760, 360 and 180 m (55, 22 and 5 m high) eased in over 260 m, so it never bends tighter than a 75 m radius. Its bed is a V in the ground along that line (a new `'channel'` relief, 3.2 m deep and 28 m either side, sampled every 16 m) with the ground's waves stilled 36 m either side of it, so the water is as wide all along. The water is a row of sheets, one over each 16 m stretch, under the flat ground but in the bed. Its banks are invisible boxes along each stretch, as wide as the water, with a gap at the bridge, low enough that they block no sight line across the river. The ground is drawn on a 16 m grid, so the V is wide enough that every cross-section of the water holds a row of the grid's corners and it never breaks up.
- `linesOffset` (src/sim/maps/map-areas.ts) now answers quickly for a point far outside the box round a set of lines, on a finite map: the river's 150 stretches made the hills beyond the edge, worked out in one build step, take 80 ms; now about 10.
- **The bridge's deck** carries the tank, and the AI tanks and their sight lines and shots: `driveHeight` (src/sim/course.ts) takes the deck's height where there is one, eased up to over `DECK_APPROACH` m off each end so there is no step, and the deck is gravel underfoot. The deck stands `DECK_Y` (3 cm) over the ground at its ends, a centimetre under the road's drawn surface. Its parapets are obstacles. The crewmate's path finder (`nav-path.ts`) opens the deck and the way onto it past the parapets' ends.
- **Woods** (`MapDef.woods`, src/sim/map-woods.ts) are outlines: an ellipse wobbled in and out by four waves of 2, 3, 5 and 8 bumps round it (each wood its own), cut along a road where one passes, every point of it seen from its middle. For the tank and for sight each is a stack of 6 m east-west strips ('wood' obstacles, 12 m high), each as wide as the outline at its middle, so they follow the trees to within a few metres. Each wood is drawn as one row of conifers 1.5 m inside its outline and, behind them, a canopy of crowns in rings shrinking to its middle, 7 m up at the rim and 8 to 12 m inside, dropping to the ground all round, so they cost few triangles: the whole map is about 116,000, under the ground's budget of 130,000. The map case and the world map draw the outlines.
- **The enemy** uses the battery as before; only the places are the map's. Each gun's field of view was checked against the road (`test/escort.test.ts`): gun A first sees the road just after Long Wood, gun B before the village, gun C after it.
- **The edge woods' crowns** (all finite maps): each 10 m step of the dark mass behind the edge's trees now shares its heights with the next, so no sky shows between them. This shows on the biathlon ground too.
- **No new events or packets.** The escort's `escort` event is as before; the map is the F5.13 switch. `__escort.road(d)` gives tests a place along the road.

## Numbers

| What | Value | Why |
| --- | --- | --- |
| Map | 1920 m square, finite | Big enough for a 2 km road with bends; a whole number of the ground's 16 m cells and of its 384 m chunks |
| Road | 2035 m from the start to the farm, 7 m wide, 60 m corners | "Several kilometres" was the ask; at the trucks' 22 km/h that is about 6 minutes of driving, with three fights on the way |
| Long Wood | about 280 m of road inside it | The convoy forms up unseen |
| Village | 820 m up, 9 houses | The second danger, close quarters |
| Bridge | 1360 m up, 64 × 8 m | The third, a choke point |
| River | 35 m of water, too deep to ford | The bridge is the only way |
| Tanks come up | lead truck 940 m up | Between the village and the bridge |
| Ambush | tank 400 m up | Just out of Long Wood, in gun A's sight |
| River | straight 45 m either side of the bridge, bends up to about 60 m off its line beyond, never tighter than 75 m radius | Natural, and square to the road where it is crossed |
| Gun A / B / C see the road | 270 to 670 m (with gaps) / 350 to 660 and 850 to 1570 m / 940 to 1780 m | One danger after another, overlapping a little |

## Tests

- `test/escort-map.test.ts`: the road path's arcs and lengths; the map's facts; the road always running north and never doubling back near itself; the start in Long Wood with the trucks in the wood; the road clear, flat and dirt (gravel on the bridge); the bridge's deck, parapets and banks and sight over them; the river straight at the bridge and winding elsewhere, gently, its water in its bed all along and nowhere outside it, clear of the road and the village; the crewmate's way over the bridge; woods with natural outlines, their strips where their trees are, blocking sight, Long Wood clear along the road; the village's houses off the road; guns and tank routes clear of obstacles; switching back to the training area.
- `test/escort.test.ts`: the escort's rules on the new road, and each gun's first sight of it.
- `test/report-points.test.ts`: the escort's March route on the convoy road.
- `npm run test:xr` step 6zb and `npm run test:net`'s escort checks go to the convoy road first.

## Headset check

After the deploy (Ctrl+Shift+R to clear the cache), solo first:

1. Missions → Escort a convoy → Start. The view goes black, "Loading the convoy road", and comes back with the tank on a dirt road between two rows of conifers, the four trucks behind you under the trees. Say how long the black lasted.
2. Look round from the hatch: trees close either side, the road straight ahead out of the wood. Say whether the woods look like woods, from inside Long Wood and from the open fields (their outlines should look irregular, not boxes).
3. Drive up the road. Out of the wood the trucks follow; gun A, off to the left (west), should open up on the trucks if you stop in the open. Knock it out or press on.
4. The village: houses close either side of the road. Gun B is beyond it on the right. Say whether the village feels like a place to fight from.
5. The bridge: the river crosses the whole map, winding away either side of the bridge, and the tank should stop at its bank if you leave the road. Say if the bends look natural, and if the water's edge looks ragged anywhere. Drive over the bridge: the tracks ride the deck, the parapets stop the tank, and gravel sounds underfoot. Gun C is on the far side by a wood on the right.
6. Keep going to the farm: the trucks drive past you into the farmyard and the convoy is through.
7. Practice → Map → Convoy: drive to an edge, and look at the woods there. Say if any sky shows through their crowns (it shouldn't now, on the biathlon ground either).
8. Open the map case (Practice → Commander → Read the map): the road, river, bridge, village, farm and woods are drawn and named.
9. In a crew: the guest presses Missions → Escort a convoy → Start; both go to the convoy road, and the trucks follow on both headsets.
10. The perf HUD's frame time on the convoy road, in the village and looking along the river, is no worse than on the biathlon ground.
