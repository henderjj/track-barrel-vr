# Gunsight (F1.9)

The gunner looks through a magnified sight on the gun and lays the reticle's range marks on the range's targets. It is spike S1's renderer ([s1-sight-render.md](spikes/s1-sight-render.md)) moved onto the gun, built as an **articulated sight**, as the Tiger's was: the objective rides on the gun beside the bore, so the sight looks wherever the gun points, while the eyepiece stays fixed in the turret, so the gunner's eye stays at it as the gun elevates. The numbers are in [`src/sim/gunsight.ts`](../src/sim/gunsight.ts) (the lens and reticle maths stay in [`src/sim/sight.ts`](../src/sim/sight.ts)); the model is [`src/scene-assets/sight.scene-asset.ts`](../src/scene-assets/sight.scene-asset.ts) and the system [`src/systems/sight-system.ts`](../src/systems/sight-system.ts).

## What players experience

- In the gunner's seat, the **eyepiece** is 18 cm ahead of the eyes (28 cm until [interior.md](interior.md)), a short lean forward, with a rubber eyecup. Its arm runs forward at eye height, right of the breech and above the elevation wheel, to a **knuckle** by the turret's front plate on the trunnions' line, and a bracket holds it up from the roof.
- **Lean in** to within about 13 cm, looking into it, and the lens lights up (9 cm whichever way you look) with the view along the gun at 3×, with the reticle over it: an aiming chevron on the gun's line, lead chevrons every 4 mils either side, and range marks below it every 100 m to 1000 m, numbered every 200 m. Lean back past 16 cm, or past 12 cm looking away, and it goes dark (and stops drawing). Both eyes see the picture, at infinity, as in the spike.
- **The view follows the gun.** Traverse and the picture swings; wind the elevation wheel and it tilts up or down, but the eyepiece doesn't move, so the eye never has to chase it. As the tank drives and pitches, the picture moves with the hull.
- **Laying on a target**: put the range mark for the target's distance on it (the 300 m mark on a target 300 m away) and the gun points high by just the drop of an armour-piercing shell at 600 m/s over that distance. The bore is parallel to the sight and 32 cm to its left; F1.10 fires along it.
- From outside, a small hood with the objective's glass sits on the mantlet's face right of the barrel and rises and falls with the gun.
- The **driver** sees the sight and the gun move as the gunner lays it, from the turret's packets.
- Game menu, Sights:
  - **Gunsight → Go to it** puts the player in the gunner's seat with their head 15 cm behind the eyepiece, looking along the sight.
  - **Lay on → Ahead / 100 m / 250 m / 500 m** lays the gun at once so that target sits on the reticle's mark for its distance from wherever the tank stands (parked at the start, up the range, turned away, on a slope), and closes the menu so you can look. The line under it says which target was laid on, how far off it is and which mark to read, or that the gun can't reach it. Either player can press it: the gunner's page lays the gun.
  - **Sight render** keeps the spike's draw, size and eye choices for the frame-rate comparison.

## Numbers

| What | Value | Why |
| --- | --- | --- |
| Magnification, field | 3×, ±6° true (±18° to the eye) | Spike S1 |
| Opens / closes | eye behind the lens and within 13 cm looking into it (within 25° of the line to its middle), or within 9 cm looking anywhere / beyond 16 cm, or beyond 12 cm looking more than 35° off | Spike S1 (the plan's "about 8 cm"); 4 cm sooner looking into it since John's note (2026-12-21), see [Sharper and sooner](#sharper-and-sooner-2026-12-21) |
| Picture | 1024² with 4× multisampling, only while open; reticle 1024² | About 28 texels a degree to the eye, finer than the Quest 3's display; 512² until 2026-12-21 |
| Eyepiece | turret (0.32, 2.25, −0.38) | 18 cm ahead of a seated gunner's eyes, over the wheels ([interior.md](interior.md)); the view starts to fade with the eyes 2 cm short of it |
| Arm | 4 cm round at eye height, x 0.28 to 0.36, forward to the knuckle | 14 cm right of the breech, 33 cm above the elevation wheel's rim; F1.10's breech lever is on the breech's far side |
| Knuckle | turret (0.32, 2.05, −1.04), on the trunnions' line | Its drum ends inside the front plate; the objective half turns about the same line as the gun |
| Objective | gun space (0.32, 0, −0.155): beside the bore at its height, 1 cm proud of a hood on the mantlet | Rides on the gun (the Gun mesh, which F1.10's recoiling parts are children of) |
| Sight camera's near plane | 0.5 m | The gun (barrel, brake) is hidden while the sight renders, so the barrel 32 cm to the left never shows in the picture |
| Range marks | every 100 m to 1000 m for 600 m/s, no drag | Spike S1; at 600 m/s about 1.4 mils per 100 m |
| Which target copy | the range the tank is on: the one whose start line it has passed (or is within 100 m behind) | The range repeats every 800 m tile up the lane, so the 500 m target has a copy only 300 m behind the start |

## Sharing

Nothing about the sight goes over the network: each page draws its own view, and the gun it follows is the turret's (F1.8: the gunner's page owns it and sends it in packet 7).

- **`sight-lay`**, reliable event `{ aim: 'ahead' | target index }`, to the gunner's page: the Practice lay pressed on the other page. The gunner's page works out the lay from its own copy of the tank's pose and lays the gun, which then reaches the other page in the turret's packets.
- Alone, this page owns the turret whichever seat it sits in, so Lay on works from either seat.

## What the gunner can do alone

Everything: the sight is the gunner's own. With the practice crewmate driving, the picture moves with the tank.

## Departures from the building skill

- **No practice crewmate part.** F1.13 teaches the crewmate to aim and fire through the same mechanisms; until then the crewmate in the gunner's seat doesn't look through the sight.
- **No new HoldKind or packet**: nothing is held and nothing new streams.
- **Both eyes** see the picture by default, as in the spike, not one eye as the plan first proposed; the eye choice stays in Sights → Sight render for the comparison.
- The plan put the whole sight "on the gun". An eyepiece on the gun 67 cm behind the trunnions would rise 23 cm at full elevation and drop 12 cm at full depression, far outside the gunner's head box; the articulated sight keeps it still, as real ones did.

## Tests

- `test/gunsight.test.ts`: world points into hull space match the drive's placing of the ground; the objective matches the turret and gun as Three.js draws them; the knuckle on the trunnions' line inside the front plate; the arm clear of the breech, the wheel and the gunner's head; each target laid on its mark from the start, within the gun's reach; laid from up the range (the far target for 300 m), from past the near target (the turret turned right round) and on a slope; the gun's limits reported; the error in mils right and up; the copy of a target on the range ahead.
- `test/sight.test.ts` (spike S1) still covers the lens, the field, the opening and the marks.
- `test/z-fighting.test.ts`: both halves of the sight in every turret pose already tested, and through the gun's whole elevation.
- `npm run test:xr` step 2c: leaning in opens the sight and renders the range, leaning back closes it. Step 6i: up the range, Sights → Gunsight → Go to it, then Lay on → 500 m lays the far target on its mark 300 m off, by the sums and as the sight camera and the ground are drawn; raising the gun 10° tilts the view 10° and leaves the eyepiece still; leaning in renders the target (`artifacts/xr-gunsight-500m.png`); Ahead turns the turret back.
- `npm run test:net` (in the turret checks, `ONLY_TURRET=1`): the driver's Practice lay on the 250 m target lays the gunner's gun on its mark on both pages, on a clean link and at 150 ms RTT.

`window.__sight` gives `state()` (the spike's stats, the last aim and the menu line), `goTo()`, `lay('ahead' | i)`, `error(i)` and `drawnError(i)` (target `i` from its mark, mils right and up, and its range: by the sums, and from the sight camera and the ground as drawn), `lens()`, `view()`, `pictureSpread()`, and the spike's `setMode`, `setSize` and `setEye`.

## Reading the reticle

![The reticle enlarged, and a 500 m target laid on its mark](images/reticle-guide.png)

The point of the big chevron is where the gun points. The numbered marks below it are hundreds of metres (2, 4, 6, 8, 10) and the short marks between them the odd hundreds. Put the mark for the target's range on the target's middle; the gun then points high by the shell's drop. The small chevrons, every 4 mils, are for aiming ahead of a target moving across the view.

Real WWII sights worked the same way for direct fire: the sight is linked to the gun, so the reticle itself shows where the barrel points and there was no separate elevation readout to aim with. British and American telescopes had fixed range lines like these; German ones had a range drum, where the gunner dialled in the range and aimed with the main chevron. Separate indicators were for other jobs: a turret position dial (often a 12-hour clock) so the commander could call "target, two o'clock", which is F2.3 for the driver here, and a gunner's quadrant or elevation scale for indirect fire. Both are on the roadmap ([Ideas](roadmap.md#ideas-no-phase-yet) has the elevation scale and the range drum).

## Sharper and sooner (2026-12-21)

John's note: raise the resolution of the sights and periscopes, and have them switch on a little earlier as the head comes up to them.

- **Sharper.** The sight's picture was 512², and the eye sees it across ±18°, so about 14 texels a degree: half what the Quest 3's display shows (about 25), so it looked soft. It is now **1024²**, about 28 a degree. The periscopes' pictures went from 1024 to **1536** across their 40° (about 38 a degree, [periscope.md](periscope.md#power)). Each costs about the same to draw (a million texels with 4× multisampling) and only one lens draws at a time on each headset. Sights → Sight render's size button now steps through 512², 1024² and 1536² to compare on the headset.
- **Sooner.** A lens used to light only once an eye was within 9 cm, almost at the eyecup. It now lights from **13 cm** for an eye looking into it (within 25° of the line to the lens's middle), and stays lit out to 16 cm while you keep looking (35°). Looking elsewhere it keeps the old 9 and 12 cm. Only when looking at it, so that leaning in to the driver's slit under the driver's periscope, or into the gunsight under the gunner's periscope, doesn't light the one overhead (tested in `test/periscope.test.ts`). The same holds for the eye-at-the-sight that the gun cranks' blind grab and the gunner's training course use. Sat back, the gunner's eyes are 19 cm from the sight, so it still takes a lean.
- Over the gunsight, the gunner's periscope only takes the eyes from the sight when it would open for them itself; eyes nearer its window but looking down into the sight leave them to the sight.

### Headset check (sharper and sooner)

On a Quest 3 after the deploy, with the cache cleared, seated. Turn the perf HUD on with X.

1. **Sights → Gunsight → Go to it**, then lean slowly towards the eyepiece looking into it. The picture should come on about a hand's width sooner than before, with the lens still small in view, and grow as you come in. Say whether it now comes on early enough, or too early.
2. Lay on 500 m and read the marks and the target: say whether the picture looks sharper than before. With the HUD on, read the `sight` line and the fps with it open at **1024²**. Then Sights → Sight render → size to **1536²** and back: say whether 1536² looks any sharper, and its fps.
3. Sit back and look ahead from the gunner's seat: the sight stays dark. Lean in to it: the periscope over it stays dark.
4. **Sights → Periscopes → Driver's**: lean in to the slit looking ahead: the periscope stays dark. Sit up into the window: it comes on sooner, as the sight does, and looks sharper. Report the `periscope` line and the fps with it open in Battle or Flag.

## Cheaper to draw (2026-12-22)

John's note on the convoy road: the frame rate drops while looking through the gunsight or a periscope, and turning the sun or tone mapping off makes no difference. Profiling a lens picture's render call on the convoy road (headless, 2.2 ms of main-thread time for 18 draw calls, against 4.6 ms for the whole headset view's 103) showed where the time went, and neither part was drawing:

- **A third was three.js swapping shaders.** three.js keeps one compiled shader per material at a time. A lens picture needs other shaders than the headset's view (no multiview, no tone mapping, a linear colour space), so every material in both switched shader twice a frame, each time working out all its settings, building its cache key and re-sending its uniforms. Now the lens pictures draw with copies of the materials (`twinOf` in `src/systems/scope-lens.ts`): a JavaScript Proxy of each, so it reads everything from the material and always matches it, but three.js files it as a material of its own whose shader stays put.
- **A third was working out every object's place again.** Each render call updates the whole scene's matrices (2,381 objects), and the lens's render came in the systems' update, before the frame's own render did the same again. Now the lens systems ask for their picture (`drawWithFrame`), and it is drawn at the start of the frame's own render, just after three.js has updated everything once, with that update turned off for the lens's render. The picture also shows everything where this frame puts it. (IWSDK's on-demand render mode, which the headless tests run in, updates systems without drawing; a picture no frame has drawn since the last update is drawn there and then, as before.)

The picture is pixel for pixel the same (compared on the convoy road at 1024²), and the sight's render call takes 1.1 ms instead of 2.2 ms there. The resolution, the 4× multisampling and the earlier switch-on are unchanged. What it saves on the Quest is the main-thread share; the HUD's `sight` and `periscope` lines show it (`cpu`), and the fps with a lens open is the real test.

**No wait the first time (John, 2026-12-22, after the above).** Looking through the periscope the first time, the picture came after a pause: three.js compiled the lens's shaders for the materials it saw then (8 of them for the gunsight on the training area). `warmLensShaders` now compiles them for everything shown when the ground is swapped in, behind the map switch's black view (and on the first frame), so opening a lens compiles almost nothing (checked headless: 2 new programs on opening the sight, against 8 before, and none on a map switched to). It takes only what is shown: `renderer.compile` alone takes hidden meshes too (menus, test rigs) and made 33. The lens's programs now count from the start in the performance budget (`programs` 19 → 34 on the range, budgets raised to match).

### Less for the GPU (2026-12-22)

John's HUD with the driver's periscope open on the convoy road read `cpu 0.97`, 21 calls and 121k triangles, and the fps still dipped to 85. Under 1 ms of main-thread time leaves the GPU (the Quest gives no GPU time: `gpu -`). Two cuts, for the periscopes only:

- **2× multisampling instead of 4×** (`PICTURE_SAMPLES`, src/sim/periscope.ts). The picture's texels are already half as fine again as the display's, which smooths most edges by itself: headless, the picture with no multisampling at all differed from 8× in 0.3 % of its pixels once brought to the display's fineness. The gunsight keeps 4×: its picture is magnified 3×.
- **Drawn to 1200 m, not 1500**, as far as the headset's own view draws (`far` in iwsdk.config.json). Everything past 780 m is fog already. On the convoy road that leaves out up to 21k triangles (144k to 123k looking one way), and nothing in most directions.

The HUD's `periscope` line now shows the multisampling (`1536×593 2×`).

John then saw the triangles were the cost: driving where there is less scenery, the line read 50k and the fps stayed at 90. A third cut, for every lens:

- **The cabin's insides are left out of the lens pictures** (src/sim/lens-cull.ts, `drawOutsideOnly` in scope-lens.ts). The hull's and turret's meshes hold the whole cabin, and every lens camera looks out from above the hull roof or past the mantlet, so the walls hide it all; but the GPU still shaded every one of its vertices before the depth test threw the pixels away. Each lens now draws those two meshes with only their triangles not wholly inside (hull 9.7k of 35.8k, turret 13.7k of 19.9k), through a second index over the same buffers. On the convoy road that is 26k to 33k fewer triangles in every view (the gunner's periscope 143k to 111k, the driver's 122k to 95k), and the pictures are pixel for pixel the same, checked headless from both periscopes at six bearings and the sight at four turret bearings. The turret's insides are a cylinder 85 cm round, not a box, as the cast turret narrows to the ring at its foot. While a hatch's lid is open its mesh is drawn whole: the driver's periscope looking back sees down through the open hatch into the hull. The test hook `__sight.lensCull()` gives the counts.

### Headset check (cheaper to draw)

On a Quest 3 after the deploy, with the cache cleared, seated. Turn the perf HUD on with X.

1. **Missions → Escort a convoy**, then **Sights → Gunsight → Go to it** and lean in. Read the fps and the HUD's `sight` line (its `cpu`). Compare the fps with the sight open and shut, looking the same way.
2. Do the same with **Sights → Periscopes → Driver's** and the `periscope` line.
3. Look through the sight while the turret traverses and while the tank drives: the picture moves smoothly with no lag or jump against the reticle.
4. After a map change (or a reload), look through the driver's periscope for the first time: the picture is there at once, with no pause.
5. On the convoy road, with the hatches shut, look through the driver's periscope and turn it slowly round with its crank. The fps stays at 90 (it dipped to 85 before) and the line's triangles are about a quarter fewer (121k before). Hedges, trees and the road's edges look as smooth as before, with no new shimmer as the view turns. The `periscope` line reads `1536×593 2×`.

## Headset check

On a Quest 3 after the deploy, with the cache cleared, seated (menu → You → Seated). Turn the perf HUD on with X.

1. Game menu (Y) → **Sights → Gunsight → Go to it**. You are in the gunner's seat looking at the eyepiece's rubber cup a short lean ahead. Look round it: the arm runs forward to a knuckle at the front plate, right of the breech and well above the elevation wheel. Nothing flickers, and your hands on the wheel and crank don't hit it.
2. Lean in until the lens lights up. You should see the range at 3× with the reticle: three targets (one, two and five orange blocks). Say whether it is comfortable with both eyes open and steady as you move your head a little.
3. **Sights → Lay on → 500 m**. The line under the buttons says the target is 500 m off and to read the 500 m mark (the short mark between the 4 and the 6). Lean in: the target's middle should sit on that mark. Then **250 m** (halfway between the 2 and the short mark below it) and **100 m** (the short mark above the 2). Say whether each sits right, and whether the marks and numbers are readable.
4. With the sight to your eye, wind the **elevation wheel**: the picture tilts and the eyepiece stays where your eye is. Traverse with the power grip: the picture swings smoothly with the basket. Note whether either is uncomfortable.
5. **Practice → Ready to fire → 250 m**, then **Lay on → 500 m**: the line says about 300 m; the target sits on the 300 m mark (the short one between the 2 and the 4). Then **250 m**: the gun target 50 m ahead on the right.
6. With the practice crewmate (`?bot=1`) or a second headset driving, look through the sight on the move: the picture moves with the hull. Report the HUD's fps and the `sight` line (cpu, calls, triangles) with the sight open on the range, at 1024².
7. As the driver with a second headset: press **Lay on → 250 m**; the gunner's gun lays on it.
