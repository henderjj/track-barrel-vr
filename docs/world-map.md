# World map

The game has six maps: the training area, the biathlon ground (F5.13, [map-switching.md](map-switching.md)), the hill ridge (F5.14, [hill-map.md](hill-map.md)), the convoy road (F5.16, [escort-map.md](escort-map.md)), the ambush ground (F5.15, [ambush-map.md](ambush-map.md)) and Two Farms (F5.21, [two-farms-map.md](two-farms-map.md)). Each is drawn here from above, north up, one map pixel a metre, from the game's own numbers (each map's module in `src/sim/maps/`, built by `src/sim/terrain.ts`, `range.ts`, `course.ts`, `course-signs.ts`, `enemy-guns.ts`, `enemy-tanks.ts`, `combat.ts`), so it shows what the game builds, not a sketch of it.

Since F6.6 ([scenery.md](scenery.md)) each map also shows its scenery: fields tinted by crop, hedgerows as dark green lines and trees as dots (both stop the tank; a hedge hides a hull, a tree hides nothing), and its farms' and villages' buildings with the houses.

## The training area

![Top-down map of the training area: the range road and its targets up the middle, the cross road at the start, the enemy guns and tank routes, and the obstacles](images/world-map.png)

**The training area repeats.** The ground is one 800 m square tile (dashed) repeated in every direction, so a drive of any length stays on it. The map shows a little more than one tile so the range reads whole; things beyond the tile's edge are its copies, drawn faded. That is why tank B's route and gun A appear on both sides.

What it shows:

- **The range** ([range.md](range.md)): the start at the crossing of the two dirt roads, the road up the range (north) with its markers every 100 m, and the three targets at 100, 250 and 500 m. The darker walls either side of the road are the Battle scenario's cover ([combat-scenario.md](combat-scenario.md)), and the purple line its objective.
- **The enemies** ([enemy-guns.md](enemy-guns.md), [enemy-tanks.md](enemy-tanks.md)): the three anti-tank guns left of the range, each with its barrel's direction, and the two enemy tanks' routes.
- **The ground**: lighter slopes face north-west; the flat fields (the start and the roads' corridors) are smooth. Rocks, walls and houses are the random obstacles, the same on every page.

## The biathlon ground

![Top-down map of the biathlon ground: a 1.6 km square with woods round its edge, the biathlon course's loop north of a stadium straight with its firing boxes, the firing lanes running south to the boards, a winding brook to the west, and scattered obstacles](images/world-map-biathlon.png)

**The biathlon ground is finite**: a 1.6 km square (dashed) with woods round its edge; the tank stops at the solid line inside them. Since F5.18 the course is laid out for this ground ([biathlon-ground.md](biathlon-ground.md)): one country loop north of a stadium straight, the lanes running south from it.

- **The biathlon course** ([biathlon-course.md](biathlon-course.md), [biathlon-driving.md](biathlon-driving.md)): the loop driven anticlockwise: from the stadium straight on the south side (mud and bypass, firing boxes, penalty loop, finish) up Long Hill on the east side, west through the woods lane and the slalom, and south over the ford and the bridge. The brook winds away west from the ford, a copse on its bank; the long walls from the mud stop a tank cutting round it. Small squares are its road signs ([biathlon-signs.md](biathlon-signs.md)).
- **The firing lanes** ([biathlon-race.md](biathlon-race.md#lanes-at-1-oclock), [biathlon-ground.md](biathlon-ground.md)): from each firing box to the right at 3 o'clock, south, flat and kept clear of obstacles, with the stretch where a race stands that line's boards and the boards where they stand before any race (400 and 500 m). The dashed line is the line of fire out to 700 m, where a shell over the boards goes.
- **No range and no enemies**: only the course, the rolling ground and its scattered rocks, walls and houses.

## The hill ridge

![Top-down map of the hill ridge: the winding crest to hold below the middle with the hull-down band behind it, the valley with the winding fold and dry stream bed in its western half, the winding far ridge, the four attackers' routes from the map's far side, and woods round the edge](images/world-map-hill.png)

**The hill ridge is finite** too, with the biathlon ground's edge. It is "Hold the hill"'s own ground ([hill-map.md](hill-map.md), [hold-the-hill.md](hold-the-hill.md)).

- **The crest to hold**, winding across a little south of the middle, with the hull-down band 28 to 36 m behind it, and the scenario's start well back behind that, so the crew drives up to take it. SP, where the approach march starts, is behind that near the map's start; the farm stands west of the way up.
- **The valley** in front: the fold and the dry stream bed behind it winding across its western half (the dead ground), the far ridge's crest beyond it, and the four attackers' routes from the map's far side, nearly 800 m off, to the foot of the forward slope.

## The convoy road

![Top-down map of the convoy road: the road from Long Wood at the bottom left, north-east through the village, north over the river's one bridge, and north-east to the farm; three guns, two tank routes, woods](images/world-map-escort.png)

**The convoy road is finite** ([escort-map.md](escort-map.md), F5.16): a 1.9 km square with woods round its edge, and the escort's own map.

- **The road**: 2 km of dirt from the start in Long Wood (bottom left) north-east through the village, north over the river by the one stone bridge, and north-east to the farm, the convoy's destination. The white bar behind the start is where the trucks form up.
- **The river**: across the whole map, winding either side of the bridge, too deep to ford.
- **Woods**: Long Wood round the start, and five more, each with its own natural outline; the tank stops at their trees and no one sees through them.
- **The enemies**: gun A west of the road out of Long Wood, gun B by the village, gun C beyond the bridge, each with its barrel's direction, and the two tanks' routes. The red tick on the road is where the lead truck brings the tanks up.

## The ambush ground

![Top-down map of the ambush ground: a 1.4 km square with winding woods round its edge, the road across the north with the farm road turning north at the farm, the field wall line with the ambush spot behind its middle, the spur to the north-east, and the march from the start in the south](images/world-map-ambush.png)

**The ambush ground is finite** ([ambush-map.md](ambush-map.md)): a 1.4 km square with woods round its edge. Its woods wind in bays and points and round the corners off; the dark line is where they stop the tank.

- **The road**: across the north from woods to woods, and the farm road north from the farm into the woods. The red dashes are the column's way: in from the east, past the ambush, up the farm road to get away.
- **The ambush** ([ambush.md](ambush.md)): the field wall line, its middle stretch the ambush wall with the spot behind it (purple), on a low rise; the flat, clear field in front of it down to the road; the spur to the north-east that hides the column until it is about 300 m off.
- **The march** ([report-points.md](report-points.md)): blue dashes from the start (SP) through RP1 and RP2 to the ambush spot.

## Two Farms

![Top-down map of Two Farms: a walled farm with its flag at the top and the bottom, a winding river across the middle with a bridge in a village and a ford on each flank, woods on each team's left and a ridge on its right](images/world-map-two-farms.png)

**Two Farms is finite** ([two-farms-map.md](two-farms-map.md), F5.21): the capture the flag map, a 1.9 km square that is the same turned half round its middle. Blue is the south team's (the crew's start), red the north's: each flag in its walled yard with the 25 m ring it is taken in, the start line behind it, its two guns, and the fighting positions as chevrons pointing the way they face (on the rise in front of each farm and the ridge on each team's right).

## Redrawing it

After moving anything on the ground, run

```
node scripts/draw-map.mjs
```

and commit the new pictures in `docs/images/` with the change: `world-map.png` for the training area and `world-map-<id>.png` for each other map (`world-map-biathlon.png`, `world-map-escort.png`). It bundles `scripts/world-map.ts` (which builds each map's page from the simulation) and renders it in headless Chromium: the training area at twice the size, 2,740 × 1,680 px, a finite map whole at one pixel a metre. If Playwright's own Chromium isn't installed, `CHROMIUM_PATH=/path/to/chromium` uses another. `test/world-map.test.ts` keeps the page building as the game's numbers change.
