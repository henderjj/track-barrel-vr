# Pushing through plain hedges

John asked (2026-12-22) whether a tank should be able to drive through a hedge. There are two kinds on the maps, and a Sherman of 1944 met them differently:

- **Normandy bocage** (the hill ridge, the convoy road, the ambush ground, Two Farms): a hedge on an earth bank a metre or more high, with centuries of roots through it. A Sherman driven at one rode up the bank, showed its thin belly and stuck; from July 1944 some were fitted with hedge cutters ("Rhinos") to get through. These stay **solid**, as they were.
- **Plain field hedges** (the training area's downland and the biathlon's low hedges): bushes on flat ground. A tank pushes through at a crawl and leaves a gap.

John picked option 2 of three: **plain hedges can be pushed through slowly, in a low gear at walking pace, leaving a gap both players see; bocage stays solid.** (Option 3, a Rhino cutter, is left for later.)

## What the players experience

- Driving at a plain hedge faster than about **9 km/h**, the tank meets it as a wall: the usual soft stop slows it to that at the hedge's face.
- Slower, it **pushes in**. The hedge drags at the hull about as hard as a steep hill (2 m/s²): **2nd gear carries it, 3rd and above don't**, so in 3rd or 4th the tank stops half in it until the driver changes down (the automatic box changes down itself). Past 8 km/h (2nd gear's top) it pushes back harder still, so the tank goes through at a brisk walking pace, about 8 km/h.
- Once the hull's middle is through the hedge's line (within 1 m of it), **that 10 m piece breaks**: it is drawn flattened to a low trampled mound, and it no longer stops a tank or hides one. A tank crossing near a piece's end can break both pieces.
- Nosing in and backing out leaves the hedge standing.
- The trees standing in a plain hedge are **trunks** the tank stops against when it meets one with the middle of its bow (a Sherman doesn't push over a grown oak). One the hull meets towards a side it **scrapes past**: the bow slides aside round it, as if its corners were cut back at 45° (`TRUNK_GLANCE`, `scrapePast` in `src/sim/tank-drive.ts`). John found going in at an angle got the tank stuck (2026-12-22); every time it was a hedgerow oak caught by a front corner, often after the piece itself had broken. Driving flat out at the training area's hedges, 71% went through at 60° off square before, and all of them now; nearly along a hedge (80°) half still stick.
- The gaps last until the map changes (or the page reloads). Both players see the same gaps.
- AI tanks still go round hedges, as before; once a gap is open their way-finding sees it as open ground.

## Numbers

| | |
| --- | --- |
| Met as a wall above | 2.5 m/s (9 km/h): `HEDGE_WALL_SPEED`, `src/sim/going.ts` |
| Drag while in it | 2 m/s² (`HEDGE_DRAG`): 2nd gear pushes 2.54, 3rd 1.53 |
| Pushes back harder past | 2.3 m/s (8.3 km/h, 2nd's top): `HEDGE_PUSH_SPEED`, plus 4 × the excess² (`HEDGE_PLOUGH`) |
| Slowing while in it, at most | 3 m/s², as in mud (`MUD_DECEL`) |
| Fully in it | 4 of the hull's outline points (0.6 m apart) inside a piece (`HEDGE_POINTS`) |
| A piece breaks | hull's middle within 1 m of it (`GAP_REACH`, `src/sim/hedge-gaps.ts`) |
| Flattened piece | 0.1 m over the ground plus 8% of the height it stood at |
| Plain hedge pieces | training area 18 (5 hedgerow trees), biathlon 639 (150 hedgerow trees) |
| Ground triangles | training 92,818 → 93,574; biathlon 102,768 → 105,224 (each piece is closed at both ends) |

Measured with the drive model (`test/hedge-gaps.test.ts`): flat out with the automatic box from a standstill 25 m short, the tank reaches the face at 8.6 km/h, goes through in 2nd at no more than 9 km/h, its middle past the far side 12 s after starting; in 3rd or 4th it stops in the hedge.

## How it works

- **Which hedges**: a map's scenery says `plainHedges: true` (training, biathlon). `sceneryLayout` (`src/sim/scenery.ts`) then marks each of its hedge pieces `soft`, tags each step of a hedge run with its piece's index (`HedgeRun.pieces`), and makes the run's trees the layout's own trees with trunks, added after every other obstacle.
- **The drive** (`src/sim/tank-drive.ts`): `obstacleFactor` skips a soft piece while the tank goes no faster than 9 km/h or is already in one, `pushOut` never pushes the tank out of one, and each step `hedgeShare` counts the hull's outline points inside soft pieces into `TankDrive.hedge` (0 to 1), which `hedgeDrag` (`src/sim/going.ts`) turns into drag as `mudDrag` does for mud. Engine-free, as the rest of the drive. Bocage pieces aren't soft, so nothing changes for them. AI tanks don't use this drive and treat every hedge as solid.
- **The gaps** (`src/sim/hedge-gaps.ts`, engine-free): `gapsAt` finds the soft pieces within 1 m of the hull's middle, `openGaps` breaks them, and `leaveOut` (`src/sim/terrain.ts`) rebuilds `OBSTACLES` without them (the obstacle grid indexes the new list afresh), so sight lines (`obstaclesBlock`), the drive and the AI's planner all see the gap. A map change puts every piece back.
- **The host decides** (`HedgeGapSystem`, `src/systems/hedge-gap-system.ts`): each frame on a map of plain hedges it asks `gapsAt` where the crew's tank is, and on a new gap sends a reliable `hedge-gaps` event with the map's id and every broken piece (also when a crewmate joins). A guest makes its gaps the same; one still on another map keeps them till it gets there. `hedge-gaps` is in `MAP_EVENTS`.
- **Falling over in front** (John: "the hedge appears to pass through the tank. Can it fall down in front of us?", 2026-12-22): as soon as a point of the hull's outline comes within 30 cm of a standing piece (`pressedAt`, `PRESS_REACH`), the piece starts to fall over, away from the tank (`fallAway`), and is down in 0.45 s, its leaves landing up to 90% of their height further on. Each page works it out from the tank it draws, so nothing new is sent. If the tank backs off before its middle breaks the piece, the piece stands up again over 1.2 s; once broken it stays down. Only the drawing: the piece still drags at the tank, stops a fast one, and breaks as before.
- **The drawing**: a plain hedge is drawn a piece at a time, each closed at both ends (a piece's end is hidden inside its neighbour until that one breaks), and each piece's part is tagged (`Part.tag`). The ground's chunk meshes keep where each tagged piece's vertices lie (`taggedRanges`, `mesh.userData.hedgePieces`). `HedgeGapSystem` moves those vertices from where they stood towards a mound just over the ground beyond the piece, normals turning up, and uploads only that range while it moves; a piece standing again, or mended, is put back from the copy it kept. No new meshes or draw calls.

## Practice and tests

- **Practice → Tank → Push a hedge**: on the training area, the tank parked 14 m short of the plain hedge piece nearest the start, square to it, no tree in the way, the engine running (`practiceSpot`).
- `window.__hedges`: `state()` (map, whether plain, pieces, gaps, how many drawn flattened, obstacles, events sent and received), `falls()` (the pieces going over or down, 0 to 1), `place()`, `spot()`, and host-only `open(piece)`, `mend()` and `press()` (the tank's nose just into the Practice piece).
- Unit tests: `test/hedge-gaps.test.ts` (which maps, the drive in each gear and at speed, bocage solid, gaps opened, hidden and mended, a piece pressed into falling away from the tank, a guest taking the host's, the event, the model's tags); `test/map-hash.test.ts` (training's OBSTACLES, FIELD_MAP and DRAWN changed on purpose).
- XR step 6x' (part 4): Push a hedge, flat out through it, the piece seen going over before it breaks, then broken, out of the obstacles and drawn flattened, then mended (screenshot `xr-hedge-gap.png`).
- Net check (`hedgeChecks`, clean link and 150 ms; `ONLY_HEDGES=1` or `=lag`): a piece the host breaks is a gap on the guest's page, the guest can't break one, and mending reaches both; a piece the host's tank noses into goes down on both pages unbroken, and stands again on both once the tank backs off.

## Headset check

After the deploy, clear the cache (Ctrl+Shift+R).

1. Dev menu → Practice → Tank → **Push a hedge**. You are in the driver's seat on the training area, the engine running, a green hedge about 14 m ahead.
2. Drive at it in **4th** (or 3rd) on Stick shift. The tank slows to about 9 km/h at the hedge, goes in, and stops half in it with the engine labouring. It should feel like a hill too steep for the gear, not a wall.
3. Change down to **2nd** (or 1st). The tank pushes through at a walking pace (the speedometer under 10 km/h).
4. As the nose meets the hedge, the piece in front **falls over away from you**, down in half a second, rather than passing through the hull. Back off before you are through and it stands up again.
5. Once you are through, look back (or reverse): the piece you went through is now a **low flattened mound**, and the pieces either side still stand. Report whether the gap looks right, and whether any odd faces show at the cut ends of the standing pieces.
6. With a crewmate: the gunner sees the same gap at the same place.
7. Drive at a hedge flat out on the automatic box: it slows to a crawl at the face and goes through, changing down by itself.
8. Try to push through right at one of the hedge's trees: the trunk stops you. Then go in so it passes your bow's left or right corner: the tank slides aside round it and goes on. Go in at about 45° to a hedge: you get through, trees or not. Nearly along it, you may still stick.
9. Practice → Map → **Farms** (bocage): drive slowly at a hedge there. It stops you like a wall and you can't push in.
