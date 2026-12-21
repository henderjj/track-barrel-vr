# A Sherman's interior

John's play-test note (2026-10-28): the gap between what you look through and the controls you hold is too big, and the inside should look and be lit more like a tank's. This reworks the driver's and the gunner's stations from the M4A4's layout and gives the cabin interior lighting. The numbers live in [`src/sim/cabin.ts`](../src/sim/cabin.ts) (the front, the seats), [`src/sim/driver-station.ts`](../src/sim/driver-station.ts), [`src/sim/periscope.ts`](../src/sim/periscope.ts), [`src/sim/turret.ts`](../src/sim/turret.ts) and, for the lighting, [`src/sim/interior.ts`](../src/sim/interior.ts).

## Where the layout comes from

The Medium Tank M4A4 manual, TM 9-754, has the two pictures John uploaded:

- **Figure 9, the driver's control group**: two steering levers standing up from the floor in front of the driver, the gear shift lever on the transmission to their right, the throttle control and the instrument box on their left, and the assistant driver's seat across the transmission. The driver looks out through the hood in the glacis, a hand's length from the face, with the hands on the levers.
- **Figure 13, the 75 mm gunner's controls**: the elevating hand wheel and the traverse hand wheel side by side directly under the gun's sight, the power traverse's switch box between them, the firing switches by the gunner's feet.

So a crewman's eyes and hands work together: the vision device is a short lean from the seat, and the controls are where the hands rest with the eyes at it. We had the driver's slit 80 cm ahead of the eyes (a 60 cm lean that left the tillers behind them) and the gunsight 28 cm ahead with the wheels 47 to 51 cm under the eyes. The dimensions below are taken from those pictures and a seated adult's proportions (shoulders about 20 cm under the eyes, a forearm about 35 cm), not from measured drawings.

## John's headset check (2026-10-30)

After the first pass John reported: it reads as a tank and nothing flickers, but the lighting was still bright, so the hatch and lamp light didn't show; the tillers were low and pushing them fully forwards needed a lean that put the head into the slit and pushed the view back, which made testing hard ("it might be better to fade out instead so the calibrated seating position stays fixed"); the instrument box would be handier in front (and where is a Sherman's?); the periscope works; the gunner's crank clashed with the turret ring and the controls were still a bit low; 85 fps in the gunner's seat and 90 in the driver's; the turret roof looked square and basic. The second pass:

- **Fade, don't push.** Leaning past the head box, or standing up over the roof stop, now fades the view to black over 8 cm, and leaning back clears it. The play space stays where calibration put it, so the seat never shifts under the player. A head more than 30 cm past the box's edge used to put the player back in the seat after a jump of over 20 cm or two seconds there; since John's play-test of 2026-11-15 it never does: the view stays black and a sign says how to get back ([cabin.md](cabin.md#out-of-the-seat-johns-play-test-2026-11-15)).
- **Darker.** Away from the pools the cabin now gets about 6% of the sky's light (26% before), so the daylight under each hatch, now a tighter pool, and the dome lamps, now brighter, stand out.
- **Tillers.** The handles stand 42 cm under the eyes (55 before) and 32 cm ahead, and swing 20° each way (25° before): full forwards is 45 cm ahead, within a seated arm's reach with no lean.
- **The instrument box** on a Sherman is at the driver's left front, by the steering levers (figure 9's "instrument box", top left), which is where ours was. It now stands in front instead, on the glacis between the tillers like a car's dashboard: a glance 37° down from the slit, 57 cm away.
- **Gunner.** The elevation wheel, the traverse crank and the power grip are 5 cm higher (their hubs 39 cm under the eyes), the crank 9 cm further in, and the race ring the turret turns on is narrower and out at the hole's edge (its inner edge 87 cm from the middle, 83 before), so the crank and the fist on it turn clear of it.
- **The turret's roof** reads as a cast turret's: its corners and the roof's edges are rounded (chamfered before the cast outside, [exterior.md](exterior.md)), the hatch is round with a collar under it and a round lid, and the roof has the ventilator's housing over the loader's side and a rib behind the lamp.

## John's second headset check (2026-10-30)

After the second pass John found all the controls in reach. In the gunner's seat he could see the world outside through gaps at the turret's front-left and rear-right corners, and with the hatches open it still looked bright. He asked for options to open and close the hatches and to adjust the light, to find what looks best. The third pass:

- **The gaps.** The turret is a 2.3 m square on a hull 2.36 m wide outside, so once it turns more than about 1.5° two opposite corners overhang the hull's sides, and its foot was open there: through it the gunner saw the ground past the hull roof's edge. A plate now closes the turret's foot from its walls in to the ring (`TURRET_FOOT`), 1 cm over the hull roof, so it turns with the turret. A test casts rays down inside the turret at seven angles and finds the floor every time; without the plate, the front-left corner at 17° saw the ground.
- **Settings → Sound and view** has three new rows, each player's own view and kept for next time:
  - **Open hatches**: Both (the default), Driver's, Gunner's or None (`?hatches=both`, `driver`, `gunner`, `none`). A shut hatch has its lid down in the hole, lets no daylight pool under it and takes 30% of the cabin's ambient with it (`HATCH_AMBIENT_SHARE`): with both shut the ambient is 40% of the open cabin's, the rest standing for the light through the slit, the periscopes and the sight, off the ivory paint.
    Since the hatch latches ([hatches.md](hatches.md), 2026-12-01) the hatches are the crew's, the host deciding for both pages, each opened and shut by a latch on the roof by its crewman's hatch; this row sets both and shows them as they stand.
  - **Cabin light**: the ambient times 0.5 (Darker), 1 (Normal, about 6% of the sky's), 2 (Lighter) or 4 (Bright, about the first pass's 26%) (`?cabin=`).
  - **Dome lamps**: Off, Dim (half), Normal or Bright (twice) (`?lamps=`).

## John's third headset check (2026-10-31)

John found the fade to black came in too early, and only the middle of the view went black. He wanted the whole view to fade just as the eyes meet something solid. Of the cabin looks, he liked the darkest cabin light best, with the lamps at Normal and both hatches shut, though the gunner's seat was then a bit dark. He asked whether the gunner should have a lamp, and what a real tank had. The fourth pass:

- **The whole view fades.** The black shell round the head was 10 cm out, and the headset's near clipping plane is 5 cm away. Towards the edge of each eye's view the shell came nearer than that plane and was cut away, so only the middle went black. The shell is now 50 cm out, drawn last over everything.
- **The fade starts at the walls.** Each seat's head box used to be a comfortable lean (the driver's eyes stopped 20 cm from the slit, the gunner's 4 cm short of the sight). Now each edge is where the eyes come within 9 cm of a wall, the hood or the roof (`EYE_CLEARANCE`), measured from the cabin's meshes. The fade is black 4 cm later (`HEAD_FADE_DEPTH`), 5 cm from the wall, just before the near plane would cut into it and show what is behind.
  - Driver: the left wall at 51 cm; the hood's brow pad at 20 cm forward; open (50 cm, `OPEN_LEAN`) to the right and behind; the roof 26 cm up (20 before).
  - Gunner: the turret's wall at 58 cm right; the gunsight's eyecup 16 cm forward, 2 cm short of it; open to the left over the breech and behind; the roof 41 cm up (35 before).
  - Leaving out the periscope's and the gunsight's eyepieces is deliberate: the eyes are meant to meet them, and their lenses handle the near plane themselves.
- **The default look** is now John's pick: both hatches shut, the cabin light at what was Darker (0.5) and the lamps at Normal. The Cabin light row is now Darker (0.25), Normal (0.5), Lighter (1) and Bright (2). A cabin light saved as 0.5 shows as Normal, with the same look.
- **A lamp for the gunner.** A Sherman's turret had one to three dome lights, depending on its build ([The Sherman Tank Site](https://www.theshermantank.com/?p=1821)), so a gunner's lamp is authentic. A third dome lamp hangs from the turret roof ahead of and to the right of the gunner's head, over the elevation wheel, crank and power grip, clear of the hatch. With the lamps on, the hubs get more than twice the light they get with them off.

## What players experience

- **The driver** sits under a sloped glacis, as in a Sherman: the front plate stands up from the floor to knee height, slopes back over the driver's legs at 57° from upright, and meets the hood's upright face, which holds the vision slit 30 cm ahead of the eyes. From the seat the slit shows about 60° of the world (24° before), so the driver can steer with both hands on the tillers and their eyes on the road; leaning 10 cm in to the brow pad opens it to 80°.
- The tillers' handles are where seated hands rest with the elbows bent, 42 cm under the eyes and 32 cm ahead, and full forwards is reached without leaning.
- **The instrument box** stands on the glacis between the tillers, tilted to face the eyes, a glance down from the slit: speed, engine and water on the top row, oil and fuel under them with the gear lever's plate. The hand throttle is on its quadrant on the left wall.
- **Leaning into things** (past the head box, or standing up into the roof) fades the view to black instead of moving the seat.
- **The periscope** is now right of the slit, its window 15 cm ahead of the eyes and 26 cm to the right: a lean right to look in, the yoke under it at chest height. (Since F1.19 it hangs overhead instead, 12 cm above the eyes behind the slit's brow pad, turned by a crank: [periscope.md](periscope.md).) Its head stands on the roof ahead of the driver's hatch, which now opens forwards so the turret's overhang can't sweep into its lid.
- **The gunner**'s sight is an 18 cm lean (28 cm before), and the elevation wheel, the traverse crank and the power grip sit close under it: with the eye at the eyepiece, the wheels' hubs are 39 cm under it and a forearm ahead, so both hands stay on them while aiming, as in figure 13.
- **The front compartment** has what a Sherman's has round the driver: the final drive's ribbed housing in the nose between the seats, the assistant driver's seat and the bow machine gun's ball in the glacis in front of it, two red fire extinguishers on the right, six 75 mm rounds in a rack on the left sponson behind the driver, and cable conduits along both walls. The turret's bustle has the radio set on its shelf, and its roof is rounded at the edges like a cast turret's, with a round hatch, the ventilator and a rib.
- **Lighting**: the inside is dark, with daylight falling in through the open hatches and a little through the slit, and a warm dome lamp glowing in the hull roof and in the turret's. The turret's daylight and lamp turn with it. Low down in the hull it is darkest. The outside of the tank and the world are lit as before. The plates stay ivory inside, as the real crew compartments were painted, so the dim inside still reads.

## Numbers

| What | Value | Why |
| --- | --- | --- |
| Nose plate | upright from the floor to 1.0 m at z −2.4 | The final drive's housing and the driver's feet fit behind it |
| Glacis | from 1.0 m at z −2.4 to 1.32 m at z −1.9, 57° from upright | The Sherman's is 56°; above the tillers and the driver's knees |
| Hood face | upright at z −1.9 from 1.32 m to the roof | The slit 30 cm ahead of the eyes |
| Vision slit | as before (34 × 10 cm at the driver's eye height, 1.27 m since [crew-heights.md](crew-heights.md)), in the hood face | About 60° across from the seat, 80° leant in |
| Driver's head box | 51 cm left, 50 cm right, 20 cm forward, 50 cm back; eyes up 26 cm (10 cm forward and 20 cm up before the fourth pass) | The eyes 9 cm from the left wall, the brow pad and the roof at its edges; open to the right and behind |
| Head fade | from 9 cm off a wall, the hood or the roof (`EYE_CLEARANCE`), black 4 cm later; more than 30 cm out, black stays and a sign says how to get back (never reseats) | Black before the near plane (5 cm) cuts into the wall; the seat stays where it was calibrated |
| Tiller pivots | 81 cm under the eyes, 32 cm ahead (94 and 42 before); ±20° (±25°) | Handles 42 cm under the eyes, 19 to 45 cm ahead |
| Hand throttle pivot | 0.66 m (0.8 m before) | On its quadrant by the left knee |
| Instrument box | face's middle (−0.5, 1.1, −2.06), 28 × 16 cm, facing the eyes 57 cm away, 37° down | Between the tillers with a fist's room either side, in front of the glacis |
| Periscope axis | 26 cm right of the eyes, 20 cm ahead (22 cm left, 37 cm ahead before) | Behind the hood face; its handles swing beside the chest when turned |
| Driver's hatch | 50 cm square, from 10 cm ahead of the eyes to 40 cm behind them; lid open forwards (swung aside on its left since F2.8, [convoy-seat.md](convoy-seat.md)) | The periscope's head stands on the roof in front of it |
| Gunsight eyepiece | turret (0.32, 2.25, −0.38), an 18 cm lean | The fade starts with the eyes 2 cm short of it |
| Gunner's head box | 50 cm left, 58 cm right, 16 cm forward, 50 cm back; eyes up 41 cm (22, 35, 14 and 45 cm, up 35, before the fourth pass) | The turret's wall and the roof 9 cm off at its edges; open to the left over the breech and behind |
| Elevation wheel, crank, power grip | turret (0.37, 1.86, −0.59), (0.52, 1.86, −0.52), (0.71, 1.63, −0.45) | Hubs 39 cm under the eyes; the crank's fist inside the ring; the elevation wheel faces sideways, its handle on the gun's side, and drives a toothed arc on the gun, all inside the ring ([turret.md](turret.md)) |
| Turret ring | race ring 91 cm out, 4 cm tube (90 cm, 7 cm before) | Its inner edge at 87 cm, clear of the crank |
| Turret roof | corners and roof edges rounded, 15 cm (12 cm chamfers before); round hatch 54 cm across; ventilator 24 cm across | A cast turret, not a box |
| Interior ambient | 6% of the sky's light, a little warm, 55% of that on the hull floor | Dark, as a closed steel box is (26% read as bright) |
| Hatch daylight | 1.2 of daylight from 45 cm above each open hatch, falling straight down (the cosine from straight down to the 12th power), half as bright 1.2 m away | A tight pool under each hatch |
| Slit daylight | 0.25 of daylight from just inside the slit, half as bright 35 cm away | Lights the hood's inside face a little |
| Dome lamps | warm, 0.5, half as bright 0.5 m away (the gunner's 0.6 m); hull roof over the transmission, turret roof behind the gun, and turret (0.72, 2.7, −0.62) over the gunner's controls | Glowing lenses, no real-time light |
| Default look | hatches shut, cabin light 0.5, lamps 1 | John's pick (2026-10-31) |

## How the lighting works

There are still no real-time lights (the building skill's budget allows one, and shadows are off). Every model inside the tank uses `MeshStandardMaterial` lit by the sky's image-based light; `litInside` ([`src/scene-assets/cabin-light.ts`](../src/scene-assets/cabin-light.ts)) patches those materials' shaders so that wherever a surface is inside the hull or the turret, the sky's light on it is multiplied by the interior's: the dim ambient plus a pool from each of five lights (two hatches, the slit, two lamps), each falling off with distance and wrapping a little round faces turned away. It is a few multiplies a pixel. Positions are world space, which is hull space because the tank stays at the origin. `CabinLightSystem` turns the turret's lights and its inside with the turret. The same sum is `interiorLight` in `src/sim/interior.ts`, which the tests check. The lamps' lenses are a small unlit mesh in the hull and one in the turret (two draw calls).

Since 2026-12-20 the hull's and the turret's insides also carry a bake of what stands in each light's way and how much of the sky's light each corner lets in ([cabin-bake.md](cabin-bake.md)): the same pools, multiplied by each vertex's visibility.

What it lights: the cabin, the driver's and gunner's controls, the periscope, the sight, the loading parts, the run clocks, both crew's hands and the crewmate's avatar. The terrain and the riding spike's blockout are not patched. The dial faces, the boards and the needles are unlit as before, so they read clearly in the dim cabin, like illuminated instruments.

## Sharing

Nothing new goes over the network: the layout is the same numbers on both pages, and each page lights its own cabin from the turret angle it draws. The hatch and light settings are each player's own view: a hatch one player shuts stays open on the crewmate's page. Once a look is chosen it can become the tank's, shared, if a hatch is to matter in play.

## Departures and what to watch

- **The instrument box is in front, not on the left** as on a Sherman: John found the left wall awkward. Between the tillers it leaves the fists 5 cm either side; whether the hands brush it at full travel is a headset question.
- **No push at the walls.** With the fade, nothing stops a head going through a plate; the view is black by then. A head kept far out stays black, with a sign saying how to get back ([cabin.md](cabin.md#out-of-the-seat-johns-play-test-2026-11-15)).
- **The periscope's yoke turned sideways** brings a handle within 8 cm of the eyes' plane (beside the right shoulder, 26 cm out); before it stayed 18 cm ahead. The unit test now asks for 7 cm. Check it doesn't knock the chest when turned.
- **The S3 lever-test rig** (Test rigs → Lever test) still stands where it did, in front of the station's tillers.
- **The run clock** in the driver's seat moved to the left of the slit (the periscope covers the right).

## Tests

- `test/interior.test.ts`: the glacis's slope and the hood; the slit 30 cm ahead and the tillers in easy reach from the seat at every angle; the gunner's wheels 35 to 45 cm under an eye at the eyepiece; outside the tank unlit, the armour's outer faces outside however the turret turns; the inside dark, darker low down, the pool under the hatch several times brighter; the turret's lights turning with it in the shader's uniforms; the lamps warm, the daylight cool.
- `test/driver-station.test.ts`: the instrument box in front, in front of the glacis and under the slit, clear of the tillers' fists, facing the eyes, the dials and the gear plate apart; the slit's field from the seat and leant in.
- `test/cabin.test.ts`: the fade's curve, black well before a head counts as a recentre. `test/turret.test.ts`: the crank's and the elevation wheel's fists inside the turret ring all the way round, and the elevating gear and its drive inside it at every elevation.
- `test/periscope.test.ts`, `test/turret.test.ts`, `test/sight.test.ts`, `test/cabin.test.ts`, `test/body-height.test.ts`: the moved controls in reach, clear of each other and of the head, inside the new front.
- `test/z-fighting.test.ts`: the new front, the details, the lamps and the instrument box, the turret at every tested angle.
- `npm run test:xr`: every seat, station and sight step, on the new layout; a lean past the head box fades the view with the seat left where it was, leaning back clears it, standing up fades it under the roof. Screenshots `artifacts/xr-driver-seat.png` and `artifacts/xr-gunner-seat.png` show the lighting.

- `test/interior.test.ts` (fourth pass): from every point along each head box's edges and its roof stop, rays in 200 directions find the hull, turret and gun no nearer than 9 cm (hatches shut; the eyepieces left out); straight out to the left wall, the hood, the gunner's wall and both roofs they are about 9 cm off, so the fade does not start early; the default look; the gunner's lamp clear of the hatch and above the eyes, more than doubling the light on the wheel hubs. `test/cabin.test.ts`: the boxes' edges at the walls and black before the near plane. `test/driver-station.test.ts`: the eyes 9 cm from the brow pad. `npm run test:xr`: the lean is now 26 cm to the hood, the stand 32 cm up, and the hatches start shut and open and shut from the menu.
- `test/interior.test.ts` (third pass): a shut hatch takes its pool and its share of the ambient away and leaves the other's; the cabin light scales the ambient and the lamps only their pools; the shader's uniforms follow and go back; each hatch's open lid shown and its shut one ready; the turret's foot closed at every angle. `test/z-fighting.test.ts`: the shut lids in their holes, the turret at four angles.

`window.__interior` gives `state()` (now with the look and which lids are drawn open), `setLighting(on)` (to compare with the sky's light everywhere, as before) and `light(point, normal)`.

## The fifth pass: the missing parts, shapes and finishes (2026-11-18)

John's note (2026-11-17): make sure every major part of the compartment is there, the gearbox and the loader's parts among them, and work on the shapes and materials of the interior and the controls. Taken from TM 9-754's figures 9 and 13 again. Nothing anyone holds moved: every handle, wheel, knob and lever is where it was. Sizes and places are in [`src/sim/interior-fittings.ts`](../src/sim/interior-fittings.ts); the model is [`src/scene-assets/interior-fittings.ts`](../src/scene-assets/interior-fittings.ts), merged into the hull's, turret's and gun's meshes, so there are no new draw calls.

What was added:

- **The drive train in the driver's compartment** (figure 9): the transmission's case under the gear lever is now a casting with chamfered shoulders, a bolted split flange behind the lever, cooling ribs and a filler cap, instead of a plain box; the differential's ribbed cover stands against the nose plate between the steering levers, as the ribbed casting in the photograph; a steering brake drum each side of it with its adjusting hole's cover; the final drive breathers rising from the drums to the pipe across the nose; and the propeller shaft's tunnel along the floor back under the basket to the engine's bulkhead. The old final drive box is gone.
- **The driver's pedals and foot plate**: the clutch under the left steering lever (a car's hanging pedal with its master cylinder on the nose plate), the accelerator under the right, on a diamond plate. Since John's note of 20 November 2026 their pads face the driver and they move with the game's clutch and accelerator (the triggers, [gearbox.md](gearbox.md)): see [pedals-and-latch.md](pedals-and-latch.md).
- **Ammunition in the hull** either side of the basket: on the right an open rack of 24 rounds lying across the hull, their brass bases and primers towards the basket; on the left an armoured bin with its lid, hinges, latch and handles. Both stay outside the basket's sweep (88.5 cm from the ring's middle).
- **The loader's side of the gun**: the two recoil cylinders over the breech, their pistons' rods on the breech running back into them as it recoils; the recoil guard, a cage of bars behind the breech on its left, clear of the breech lever and of the casings' fall into the bin; and the coaxial machine gun on the cradle's right with its back plate, spade grip, cocking handle and ammunition box, between the breech and the elevating arc.
- **The traverse gear** (figure 13): its gearbox behind the traverse crank and its motor lying along its right, below the gunner's line of sight to the crew board and above the turret's foot plate.
- **Smaller fittings**: the turret lock's red handwheel by the ring at the gunner's right knee, the basket's sheet skirt round its back half, the pistol port in the turret's left wall, the interphone box on the right wall, and the radio as an SCR-508's two cases with dial windows, knobs, switches, handles and a headset on a hook.

Shapes: all three seats have a rolled front edge on a steel pan and a backrest padded in two rolls on a steel back plate; the levers' rods taper into a ferrule under ridged rubber handles; the wheels' rims are rounder, their spokes flat, their hubs nutted and their knobs rounded at the end.

**Finishes.** Every part inside used to be the same flat matte. Now each colour has a finish ([`src/scene-assets/finish.ts`](../src/scene-assets/finish.ts)): paint a dull satin, cast housings a little duller, steel a metal sheen, the breech block and the pistons' rods bright steel, brass and copper shiny, rubber and leather a little glossy, wood matte. It is a per-vertex attribute (gloss and metalness) that `litInside(material, { finish: true })` reads in the shader, so it costs no draw calls or textures, and it takes the interior's light as everything else does. One finish per colour, so two faces that the z-fighting test lets share a plane (one colour) never shine differently.

Cost: the hull 13,064 → 17,916 triangles, the turret 6,298 → 8,134, the gun 868 → 1,480 (about 7,300 more in all, well inside the 300k budget), and no new meshes or draw calls.

Tests: `test/interior-fittings.test.ts` keeps each new part clear of the controls beside it (the steering levers, the gear lever, the crank's hand, the breech lever, the casings' fall, the elevating arc), the hull's racks outside the basket's sweep, the traverse motor out of the gunner's view of their board and over the foot plate, and the finishes in range. `test/z-fighting.test.ts` checks them in every pose as before; its "on the range" check (8 mm, for things seen from 5 m on) now leaves out faces inside the crew compartment, which are only seen from inside and keep the 3 mm cabin rule. `test/interior.test.ts`'s head boxes still clear everything by 9 cm (the interphone box was moved back for it).

## Headset check

On a Quest 3 after the deploy, with the cache cleared, seated.

The fifth pass (the missing parts, shapes and finishes):

1. You → Swap seats (to the driver's seat). Look down between the steering levers: the transmission's ribbed case under the gear lever, the differential's ribbed cover against the nose with a brake drum each side and the breather pipe across, the pedals under the levers. Work every lever, the gear lever through all its gears and the parking brake: nothing new is in a hand's way.
2. Look back over your right shoulder into the turret basket: the propeller shaft's tunnel along the floor, the rack of rounds by the right wall and the armoured bin by the left.
3. You → Swap seats (to the gunner's seat). The recoil cylinders over the breech and the cage on its left, the machine gun on its right, the traverse motor low on the crank's right. Read the crew board on the front wall: the motor must not cover any of it. Load and fire a few rounds: the rods slide into the cylinders, the casings still drop into the bin, and the breech lever and the crank turn clear of everything.
4. Look at the steel, brass and rubber under the dome lamp: say whether the metal's sheen reads as metal or looks wrong (too shiny, too dark), and whether anything flickers.
5. Perf HUD (X): the fps in both seats.

Steps 1 to 4 below are for the fourth pass; the third and second passes' follow.

1. Driver's seat: lean slowly forward into the slit, then left to the wall, then stand up. Nothing fades until your eyes are about to touch the brow pad, the wall or the roof, and then the whole view goes black, edges and all, within 4 cm.
2. Gunner's seat: lean right towards the turret's wall and forward to the gunsight. The wall fades the view just before you touch it; the sight opens as your eye reaches the eyecup and the fade starts only past it.
3. With the cache cleared, the cabin starts with both hatches shut, the cabin light at Normal (your old Darker) and the lamps at Normal. In the gunner's seat a dome lamp now glows ahead and to the right of your head and lights the elevation wheel, crank and power grip. Say whether the gunner's seat is now light enough, and whether the lamp's glow is in the way when you look ahead.
4. Perf HUD (X): the fps in both seats.

The third pass's:

1. You → Swap seats (to the gunner's seat), and turn the turret a little either way with the crank. Look down into the turret's front-left and rear-right corners: a floor at the foot of the walls, no ground showing through.
2. Settings → Sound and view → **Open hatches**: try Both, Driver's, Gunner's and None. A shut hatch has its lid down and the pool of daylight under it goes; with None the cabin is darkest. Do it in both seats.
3. **Cabin light** (Darker, Normal, Lighter, Bright) and **Dome lamps** (Off, Dim, Normal, Bright): try them with the hatches open and shut. Say which mix looks best; it can become the default.
4. Perf HUD (X): the fps in the gunner's seat with the hatches open and shut.

The second pass's:

1. Enter VR in the driver's seat (You → Swap seats). **Lighting**: away from the hatch the inside is dark, the daylight falls in a pool under your open hatch, and the dome lamp glows warm in the roof. Say whether it is now too dark to find the controls, or still too bright.
2. Lean forward into the slit until your head goes past it: the view fades to black instead of being pushed back. Sit back: it clears and your seat is where it was. Stand up: it fades under the roof. Say whether the fade is easier to test with than the push.
3. Hands on both tillers, push them fully forwards and pull them fully back without leaning. Say whether the handles are at a comfortable height now.
4. Glance down at the instrument box between the tillers. Say whether the gauges read easily and whether your hands brush it on the tillers.
5. You → Swap seats (to the gunner's seat). Wind the traverse crank and the elevation wheel all the way round: nothing catches on the turret ring. Say whether the controls are now at an easy height seated.
6. Look up at the turret roof: rounded edges and corners, the round hatch with its collar, the ventilator and the rib. Say whether it reads as a tank's turret.
7. Perf HUD (X): report the fps in both seats (85 in the gunner's seat and 90 in the driver's before).
