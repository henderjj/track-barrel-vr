# Two Farms: the capture the flag map (F5.21)

The map capture the flag (F5.22) is played on, from [ctf-plan.md](ctf-plan.md). Before anything was built, John asked (2026-12-02) for the design to follow the practice of good capture the flag maps and to see it first. The layout below was drawn, checked against that practice, and approved by John ("Build as drawn", 2026-12-02); the map in `src/sim/maps/two-farms.ts` is built to it.

![The approved layout: two farms north and south, a winding river across the middle with a bridge in a village and a ford on each flank, a wood on each team's left and a ridge on its right](images/two-farms-layout.png)

What the game builds, drawn from its own numbers by the world map script:

![Top-down map of Two Farms as built](images/world-map-two-farms.png)

## What players experience

Practice → Map → Farms puts the tank on the south team's start line, in a wood 170 m behind its farm, facing north. Nothing fights on the map yet: capture the flag arrives in F5.22, and the AI tanks that use its fighting positions and road graph in F5.20. Until then it is free driving: the farm, the rise in front of it, the three lanes, the bridge and the fords can all be tried.

## The layout and why

How good capture the flag maps are made, from the [Unreal wiki's CTF](https://unrealarchive.org/wikis/unreal-wiki/Legacy:Mapping_For_CTF.html) and [vehicle CTF](https://unrealarchive.org/wikis/unreal-wiki/Legacy:Mapping_For_VCTF.html) guides, [TF2's design theory](https://developer.valvesoftware.com/wiki/Team_Fortress_2_level_design/Design_Theory), and Call of Duty designers on [three lanes](https://www.gamesradar.com/how-to-build-a-great-call-of-duty-multiplayer-map-according-to-the-players-that-know-the-game-best), and how Two Farms follows it:

| Practice | Two Farms |
| --- | --- |
| Symmetric, so neither side starts ahead | The north half is the south half turned half round the middle: every height, wood, wall, rock, track, position and gun. Each team has a wood on its left and open ground with a ridge on its right. |
| Three lanes between the bases | The road over the bridge in the middle, a ford on each flank. Close fighting in the woods, medium through the village, long over the open ground. |
| Lanes cross-linked, a braid not a corridor | Farm tracks on each bank join the road to both flanks, so a tank can switch lanes before it commits to a crossing. Since 2026-12-16 they meet the road at its bends, behind the fences (below). |
| A few natural choke points | The three river crossings. |
| The base obvious and team coloured | A walled farm with the flag on a 6 m mast (mast and team colours come with F5.22). |
| Defensible but never a dead end | Four 12 m gateways; a low rise in front with four hull-down spots; two guns covering the flanks. |
| Spawn near the base, not nearer the middle | Three spawns a side, all behind the flag: the back spawn 170 m behind it, and the west and east spawns 330 m either side of that, each with its own track out to its flank lane ([ctf-spawns.md](ctf-spawns.md), 2026-12-12). A replacement appears at one no enemy tank is near. |
| Getting out with the flag easier than getting in | Each team's ridge overlooks the ford its own carriers come home by. |
| Break up long sight lines | Hedgerows, copses and the ridges along the open lanes; the village and woods close the others. |

## The way to the bridge (2026-12-16)

John (thread "Route Two Farms traffic via the bridge"): until now a tank could drive dead straight from farm to farm over the bridge, 1,104 m, across the fields. He asked for houses and walls that make the road the way to the bridge while still looking natural, and to see layouts first. Of three drawn (a walled village, a walled lane, a churchyard and a farmstead), he chose the churchyard and farmstead and asked for it redrawn: no wall that looks as if it crosses a road, fences with open gates that stop a tank but give no cover, walls fanning out from the bridge, and village walls that make sense. This is that redrawing, on each bank (the north's is the south's turned half round):

![The middle of Two Farms with the churchyard, the farmstead and their fences](images/two-farms-bridge-road.png)

- **The road** runs straight on 30 m past the bridge's end (62 m from its middle), then west round the **churchyard**, back east past the **farmstead**, and north into the farm (`ROAD_CORNERS`). The straight run off the deck is long enough that a tank following the road a metre and a half off its middle meets the deck square (`test/bridge-drive.test.ts`); a bend nearer the deck sent tanks into the parapets' ends.
- **Wing walls** fan out from the bridge's end, 1.1 to 1.2 m high: the east one runs to the churchyard's corner, the west one stops short of the first cottage's garden.
- **The village:** five cottages either side of the road off the bridge, each with a walled back garden (`cottage` in `src/sim/maps/walls.ts`).
- **The churchyard** stands on the inside of the western bend, its west wall along the road's verge 9 m from its middle, the church in it.
- **The farmstead** stands on the inside of the eastern bend: a walled yard with a gateway onto the road, the farmhouse along its north wall and the barn along its west.
- **Fences** (a new obstacle kind, `fence`): post-and-rail, 1.3 m, with 8 m open gates far out. One pair runs from the churchyard to the river (a gate onto the river meadow in each), one from the farmstead west to the south-west wood (its gate by the wood). A fence stops a tank as a wall does, but hides nothing: sight lines (`obstaclesBlock`) pass through it, so it is never cover. A real Sherman would flatten one; here it keeps tanks to the gates and the road.
- **The farm tracks** across each bank meet the road at its bends instead of crossing straight over, so neither is a way round the road: the west one from the west track to the western bend, the east one from the eastern bend to the east track. Two hedgerows that stood across the new tracks went.
- **Nothing on a road:** no wall, fence or house stands within the road's half-width and 1.5 m of any road or track's middle.

What it does, measured headless (grid path finder, 1.6 m clearance; 100 AI matches a size):

- The shortest way from flag to flag is now about 1,230 m against the road's 1,249 m (it was 1,104 m against 1,134 m), three-quarters of it within 15 m of the road and never more than 30 m off it (`test/two-farms-map.test.ts`).
- Capture the flag, AI against AI on the same seeds: 1.67, 1.35 and 1.09 captures a match at 3, 4 and 5 a side (1.83, 1.32 and 1.27 before), and 69% of flags taken from a farm get home (77% before). The way home is longer, and most carriers still go by the bridge.
- In a Battle → Skirmish, a tank holding home now counts 100 m nearer home when the team picks who stays (`TEAM_AI.keepHold`): with the new tracks two tanks by the farm swapped the job every think and turned about in a side gateway.

Walls are laid by `stoneWall`: each line cut into pieces of 15 to 20 m with small kinks, every piece a step of 5 cm higher or lower than the next, and each joint mitred so the outside of a bend is closed, so no two pieces' faces flicker where they meet (`test/z-fighting.test.ts`). To stay in the ground's triangle budget, walls and houses no longer draw their bottom faces (in the ground), nor fence rails their ends and undersides.

Considered and set aside: mirror symmetry (it needs a dead straight river), farms in opposite corners (the flanks come out far longer than the middle), and more than three crossings (they dilute the choke points).

## The numbers

- **Size:** 1,920 m square, a 16 m height grid, woods 72 m in from the border winding in and out by up to 44 m (`EdgeWiggle.halfTurn`: the north side winds as the south side turned half round).
- **Flags:** (0, ±552), 1,104 m apart, each in the open north half of a walled yard 70 × 54 m round (0, ±560), walls 1.4 m high (lower than a Sherman's hull top), a 12 m gateway in the middle of each side, a farmhouse and a barn along the far wall. The flag's 25 m ring is clear of walls and buildings.
- **Starts:** (0, 730) facing north and (0, −730) facing south, between two woods on the back track.
- **River:** its middle at z = riverZ(x) = 70 sin(2πx/1400) + 18 sin(2πx/430), eased to straight within 45 m of the bridge; a V bed 28 m either side, 3.2 m deep, water at −1.2 m; banks a tank stops at, as on the convoy road.
- **Bridge:** stone, at the middle, 64 m long, its deck the road, 3 cm over the ground at its ends (a centimetre under the road's drawn surface) and eased up to over 2 m off each end.
- **Fords:** at x = ±440 (z ≈ ∓67): the bed shoals to 0.68 of its depth over 22 m either side, deepening again over 45 m. On the 16 m grid the crossing is 0.4 to 0.8 m deep, so a tank wades it, slowed by the water's drag, and drowns its engine faster than 8 km/h, as at the course's ford. Banks are open 40 m either side.
- **Lanes:** the road 1,249 m from gate to gate (1,134 m before 2026-12-16); each flank 1,550 m, about a quarter longer and slower through the ford, the price of its cover.
- **Ridges:** each team's on its open right: crest about 215 m from the middle, x 280 to 600, 6 m high, with a saddle where the east track crosses, and a mill tower behind its crest as a landmark. Its four hull-down spots are 21 m behind the crest.
- **The rise:** 3.5 m, 90 m in front of the yard, x −120 to 120; four hull-down spots 18 m behind its crest.
- **Guns:** two at each farm, (−205, 565) laid on the wood's edge and (205, 555) laid on the open ground, turned half round for the north.
- **Ground triangles:** 129,900 of the 130,000 budget (2026-12-16, with the fences), so the scatter of small stones is 450 (the convoy road has 1,000).

## For the AI and the mode

- `MapDef.teams` (new): each team's name, flag, start and guns, and (2026-12-12) its spawns.
- `MapDef.positions` (new): 22 fighting positions, each with its heading and kind: 16 hull-down (rise and ridge), 2 at a wood's edge watching a ford, 4 watch spots (village, farm gate; the village one west of the road's western bend since 2026-12-16). The hull-down test checks from open ground 150 to 600 m ahead within 35° of the facing: the hull never shows, and the gun clears the crest to over three-quarters of the places that see the turret.
- `MapDef.roadGraph` (new): every road and track as points at most 60 m apart, one bridge edge, a ford edge at each ford, and each yard's gateways joined to its flag. Tested connected, clear of obstacles by 3 m, dry but at the fords, and on firm ground.
- A map's own water can now be a ford (`mapWaterDepth` in `src/sim/course.ts`): where its bed is shallow enough, the tank's going, its sounds and the drowning rule use the depth; elsewhere banks keep a tank out, so the convoy road is unchanged.

## Framework changes

- `Wave` takes an optional phase (π/2 makes it a cosine, the same turned half round); a map without phases is unchanged bit for bit.
- A `channel` relief takes a `swell` along its length, so a river can shoal at a ford.
- `EdgeWiggle.halfTurn` winds opposite sides alike.
- `src/sim/maps/half-turn.ts` turns points, obstacles, woods, ridges and positions half round.
- `MapDef.short` names a map's Practice → Map button (Two Farms' is "Farms"). The row has six buttons, three to a line.
- `crestView` in `src/sim/hill.ts` is the hill's hull-down judgement without its ridge, for any map.

## Tests

`test/two-farms-map.test.ts`: the half-turn symmetry (heights at 4,000 random points and on the grid, every obstacle, wood, water sheet, road, position, graph point and team), the river and its banks, the fords' depth and going, the yards' gateways and flag ring, the hull-down positions, the road graph, and the lanes' lengths. `test/maps.test.ts` keeps it under the triangle budget; `test/z-fighting.test.ts` checks its yard walls, and since 2026-12-16 its churchyard, farmstead, garden and wing walls. The way to the bridge (2026-12-16): the shortest way a tank can drive from flag to flag keeps to the road, nothing stands on a road or track (`test/two-farms-map.test.ts`); walls, gateways, fences and cottages in `test/walls.test.ts`; a tank following the road onto the bridge off its middle in `test/bridge-drive.test.ts`. XR step 6zl (part four) chooses Practice → Map → Farms, checks the start, and parks the tank in the east ford.

## Headset check

After the deploy (Ctrl+Shift+R to clear the cache), solo:

1. Practice → Map → Farms. The view goes black, "Loading the two farms", and comes back with the tank between two woods on a track, facing north. Say how long the black lasted.
2. Drive up the track to the farm and through its south gateway into the yard: walls lower than the hull, a farmhouse and a barn behind you, gateways ahead and to each side. Say whether the yard reads as a farm and whether the gateways are easy to drive through.
3. Out of the north gateway, up onto the low rise. Stop just behind its crest: only the turret should show from the road ahead. Say whether the road to the village is in view over the crest.
4. Take the road north to the village and over the bridge at full speed, then come back: the tank keeps its speed onto, across and off the deck, and the engine keeps running (until 2026-12-10 it slowed right down on the deck and the engine drowned). Follow the road round its last bend onto the bridge a little left or right of its middle too: no slowing (until 2026-12-12 the parapet's end slowed a tank coming on a little aslant). The road runs onto the deck with no step to see or feel (until 2026-12-12 the deck stood 8 cm proud). In a skirmish or capture the flag, watch an AI tank cross the bridge: it stays on the deck (until 2026-12-12 it was drawn dipping into the river under it, and its gun fired from there).
5. Take the west track: through the south-west wood (trees close either side), out to the west ford. Drive into the water slowly (under 8 km/h): the tracks splash and drag, and the tank comes out on the far bank. Then try it faster: the engine drowns.
6. Look across the river to the north-west: the north team's ridge looks down on the ford. Say whether it feels exposed coming out of the water.
7. Come back over the ford and along the farm track east to the road's western bend, down the road to the farmstead, and out along the east farm track to the east ridge and the mill tower. From behind the crest, look down on the east ford.
8. Look round from anywhere in the middle: say if the woods, hedgerows and the river's bends look natural, and whether you can tell which farm is which.
9. Read the frame time (X on the left controller) looking across the river from the village.
10. The way to the bridge (2026-12-16). From the farm's north gateway, try to drive straight for the bridge across the fields: the farmstead's fence stops you, and its only gate is out by the south-west wood. Take the road instead: past the farmstead's gateway, round the churchyard's wall, between the cottages and onto the bridge. Say whether the churchyard, the farmstead, the cottages' gardens and the wing walls look natural, and whether any wall or fence seems to cross a road.
11. Stop beside a fence and look through it at the far field: you see straight through between its rails (a fence hides nothing). Drive at it: the tank stops against it as against a wall. Say how it looks (posts, two rails) and whether its gates are easy to find and drive through.
12. In a capture the flag match, watch an AI carrier come home over the bridge: it follows the road round the churchyard and past the farmstead, and leaves the deck straight without catching the parapets.
