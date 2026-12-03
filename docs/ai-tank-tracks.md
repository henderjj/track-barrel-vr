# The AI tanks' tracks and bodies

John's notes (2026-12-02): the allied and enemy tanks looked as if they ran on rectangular tracks, and their bodies were blocky. They were: each side's track was one box with the road wheels stuck on the outside of it, and the hulls and turrets were boxes and an octagon. Now each side's track is a loop of links round a drive sprocket, road wheels, return rollers and an idler, as on the crew's own tank, at about a sixth of its triangles; the hulls have sloped plates and bevelled edges, the Sherman a rounded cast turret, and the enemy a welded turret whose faces slope in.

![Before and after, both tanks](images/ai-tank-tracks/both-tanks.png)

## What the players see

- **The track** runs round its wheels as a real one does: a flat bottom run on the ground, rising round the toothed sprocket at the front, along the top over the return rollers and down round the idler at the back. Each link is a steel plate with a raised shoe across it, a V-shaped groove between one shoe and the next, so the track reads as linked steel from the side and its outline is knobbly where it curves. The shoes' tops are a little brighter, worn by the ground. Links are 27 cm long (a real Sherman's are 15 cm; at 25 m and beyond the difference doesn't show and the longer link halves the triangles).
- **The allied Sherman** has three tall bogies a side, each a pair of road wheels under a housing with a return roller on its top, the sprocket high at the front and the idler at the back, as an M4A4's. Its upper hull is one piece: the glacis sloping up from over the rounded transmission nose (now between the tracks, the sprockets either side) to the deck, the sponsons, the deck and the engine deck sloping down to the rear, all with bevelled top edges. The turret is cast: a rounded oblong, tucked in at its foot, upright where the stars are, then rounding over to the roof, with a rounded mantlet across its front and a rounder cupola.
- **The enemy tank** has a sloped nose between its tracks (an upper and a lower plate), a superstructure with bevelled edges and a sloped rear over them, and a welded turret narrower at the front, its faces sloping in to the roof, with a bevelled mantlet.
- **The enemy's running gear** is four small bogies a side, each a pair of small road wheels, with four small return rollers above, so the two are told apart by their running gear as well as their paint and turrets.
- **The wheels** are a rubber tyre, a disc standing 12 mm proud of it and a hub 12 mm proud of that (more than the 8 mm two faces need out in the world).
- Wrecks have the same running gear and bodies, scorched.

![Allied tank from the front](images/ai-tank-tracks/ally-34.png)
![Enemy tank from the front](images/ai-tank-tracks/enemy-34.png)

![Allied tank, side](images/ai-tank-tracks/ally-side.png)
![Enemy tank, side](images/ai-tank-tracks/enemy-side.png)

The tracks don't move as the tanks drive, and the tanks' sizes, turret rings and muzzles are where they were, so aiming at them and being hit by them is unchanged; nothing about the tanks' driving, fighting or networking changed.

## Where it lives

- `src/sim/running-gear.ts` (engine-free): each tank's running gear as numbers (`ALLY_GEAR`, `ENEMY_GEAR`: track width, plate and shoe, pitch, the wheels' places and radii, bogies and housings), the loop round the wheels (`trackInside`, the convex hull of their circles 5 mm off each rim, sharing `convexHull` with `src/sim/exterior.ts`) and its even sampling into whole links (`sampleTrack`, `linkCount`).
- `src/scene-assets/running-gear.ts`: the parts (`runningGearParts(gear, colours)`), merged into each hull's one mesh. Faces nobody sees, the wheels' inner sides, are left out.
- `src/scene-assets/hull-shapes.ts`: `loft(sections)` joins bevelled cross-sections along a hull (a lower or narrower section ahead of a taller one makes a sloped plate), `shell(plan, rings)` raises a turret's sides from its plan outline through rings set in from it, under a flat roof, and `roundedPlan` gives a rounded oblong outline.
- `src/scene-assets/ally-tank.scene-asset.ts` and `enemy-tank.scene-asset.ts` use them in place of the boxes.

## What it costs

| | Before | After |
| --- | --- | --- |
| Allied tank (hull and turret) | 652 triangles | 3,352 |
| Enemy tank (hull and turret) | 452 triangles | 3,600 |
| Draw calls | unchanged | unchanged |

The running gear is merged into each hull's mesh, so there are no more draw calls: the allies stay three instanced draw calls for the whole troop, the enemy tanks two each. The bodies cost almost nothing (a few hundred triangles a tank); the running gear is most of it. Eight tanks (capture the flag) add about 24,000 triangles, under a tenth of the 300,000 budget; while the gunsight or a periscope is open it draws them again. If the headset's frame time shows it, a plainer far version for tanks past about 150 m (a smooth loop and fewer wheel sides, about 1,000 triangles) is the next step.

## Tests

- `test/running-gear.test.ts`: the loop runs round every wheel and touches the sprocket, idler and end road wheels; the bottom run's shoes sit on the ground; the loop is cut into whole links within 2 cm of the pitch, each sample's way out pointing away from the loop; the wheels fit inside the track's width and the track clears the hull's side; the track's outer sides and the shoes' tops face outwards; the running gear stays under 3,500 triangles and each whole tank under 3,700. A loft (both ways along z) and a turret shell face out all round.
- `test/z-fighting.test.ts` already checks both tanks, their turrets and their wrecks.

## Headset check

On a Quest 3 after the deploy, with the cache cleared, seated.

1. Enter VR alone, gunner's seat. Game menu (Y) → **Battle → Advance with a troop → Contact**. Look back at Baker and Charlie through the periscope: say whether their tracks read as tracks round wheels and their bodies as Shermans, and whether anything flickers where the wheels sit in the tracks.
2. Lay the gunsight on an enemy tank (**Combat → Enemy tanks → Meet A**) and look at its running gear and turret at 3×: say whether the links and wheels look right or busy at that range, and whether its shape still reads as an enemy at a glance.
3. **Battle → Advance with a troop → Start**, and before driving off, raise the driver's seat to go head out and look back at Baker and Charlie with your own eyes, about 30 m off.
4. Press **X** for the perf HUD with both allies and an enemy tank in view: report the frame time and triangles, and the same with the gunsight open.
