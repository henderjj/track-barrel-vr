# Training path (F4.5)

John's ask (2026-12-04): "a path to learn all the various mechanics so a player can make an informed choice on settings/difficulty. Try to keep tutorials moving by supplying information in small chunks that are relevant." The plan is the Claude Doc *Training path plan*; John chose **courses by seat** on 2026-12-04 and said the plan looked good. It replaces the concept's five staged missions (§7.1), which leaned on the travel lock and autoloader (F4.1, F4.2, both parked), and takes in F4.7 (the callout words) as part of the Commander course.

The first part (F4.5a) is the lesson runner and the **Driver course**; the second (F4.5b) the **Gunner course**, and the third (F4.5c) the **Commander course** with the callout words, all on the same runner. The crew drills (F4.5d) follow.

The runner and the Driver course live in [`src/sim/training.ts`](../src/sim/training.ts), the Gunner course in [`src/sim/training-gunner.ts`](../src/sim/training-gunner.ts) and the Commander course in [`src/sim/training-commander.ts`](../src/sim/training-commander.ts) (apart, so the courses can be built side by side), the arrow in [`src/scene-assets/training-marker.scene-asset.ts`](../src/scene-assets/training-marker.scene-asset.ts), and [`src/systems/training-system.ts`](../src/systems/training-system.ts) sets each lesson up, ticks its steps off and points at the controls.

## What players experience

- **Game menu → Training.** A new tab under Tank lists the lessons by course (Driver: Engine, Moving, Gears, Seeing out, Ground; Gunner: Traverse, Sight, Load, fire, Ammunition, At range; Commander: Directions, Map case, Orders, Calls), with Next lesson (the first not yet done), Skip step and Stop, a status line saying which lessons are done, and *Your tank:* the engine start, gearbox, open hatches, hull in sights, callout card and map orders chosen so far. Pressing a lesson closes the menu and starts it.
- **It starts where it matters.** The lesson puts the player in its seat, on its map, with the tank at the map's start (facing east along the cross road for Moving, so its fast turn has open fields ahead; short of the biathlon ground's mud for Mud, or halted at its first firing line for At range), the engine off or warm and the parking brake as the lesson needs, and the settings it begins with. A gunner's lesson also turns the turret forward, puts every shell back in the rack with the breech open, and loads the mixed rack (two AP, an HE, a smoke), whose rows the steps name; the player's own rack comes back at the end. Getting there takes a moment; the board says *Getting ready...*.
- **One small step at a time.** The crew board's OBJECTIVE says *Training: Start the engine (1 of 7)*; its TASKS show the step just done crossed off and the step on now, in ten words or fewer (*Hold the green STARTER button*). An amber arrow bobs just above the control the step is about, with the same words on a tag above it, drawn over the cabin so a housing never hides it. A step done by a trigger or by driving has no arrow.
- **Each step ticks itself off.** Nothing waits on a button: the game sees the step done (the battery switched on, the gear engaged, the tank turned 30°, out of the mud, the turret swung 30°, a board laid within half a mil, the breech closed, a round fired). The step done stays on the board for 3 s, crossed off with its why, before the next shows and the arrow moves (John's headset try, 4 December 2026: moving on at once was a bit quick). A step done within a second of showing (the player was already doing it, as a shell rammed in one go ticks off the loading steps) moves on without the rest, and so does the hard turn, whose next step says to ease it before a track comes off.
- **The arrow stays out of the sight.** With an eye at the gunsight the arrow and tag hide, so they never hang in front of it; the board still shows the step.
- **The reason, briefly.** Through the rest and for 6 s under the new step, one line of why the last one matters (*Why: A cold engine needs a rich mixture to catch*).
- **Help when stuck.** After 20 s on a step, a hint line replaces the why (*The T-handle under the switches: grip it and pull*). Training → Skip step moves on; a skipped step counts on the result.
- **Try it, then choose.** A lesson that covers a setting lets the player use each way (D1 the starter button, then the full procedure; D3 Stick shift, then the Clutch). At the end the setting goes back to the player's own, the board says *Done in 1:42* and *Choose your engine start: Menu, Training*, and the Training page shows a **Your engine start** row with every choice, the player's own highlighted. Picking one keeps it, as the same row in its usual tab would.
- **Progress is kept** in the browser: the lessons done show on the status line next time, and Next lesson starts the first one not done.

## The Driver course

| Lesson | Steps (ticked off by) | Setup | Choice |
| --- | --- | --- | --- |
| D1 Start the engine | Hold the starter (running); full procedure: battery on (power), ignition on, choke right out, hold the starter until it catches (running), choke to half and let it settle (4 s at half), warmed up for you: choke fully in | Training area, engine off, brake on, Starter button | Engine start |
| D2 Move off and steer | Brake off; both tillers forward (5 km/h); left tiller back (turned 30° left); right tiller back (30° right); flat out, then turn (the tracks groan: sideways push 2.0 m/s², from about 27 km/h); ease the turn (under 1.5 m/s², no strain); let go to stop, then both back (reversing at 2 km/h); stop and brake on | Training area's start facing east along the cross road (open fields), engine warm, brake on, Automatic | |
| D3 Gears | Stick shift: lever into 2nd (engaged); right trigger (5 km/h); change up to 3rd; slow and change down to 2nd; Clutch: stop and hold the left trigger in; clutch in, 2nd, ease out (moving, clutch out); clutch in, 3rd, clutch out | Engine warm, Stick shift | Gearbox |
| D4 Seeing out | Look into the periscope (an eye at its window); turn it 20° with its crank; back to ahead; open the hatch by its latch; raise the seat (head out); seat down and hatch shut | Engine warm, brake on, hatches shut | Open hatches |
| D5 Mud and heat | Into the mud (half the tracks on it); out the far side and 15 m on; the engine set hot: the TEMP lamp and WATER gauge (5 s); stop and idle (stopped, under 1,000 rpm) | Biathlon ground, short of the mud, engine warm | |

The hard turn was D5's until John's headset try (4 December 2026): after the mud the tank faces the ford with 50 m to spare, too little to reach the speed a turn strains the tracks at (about 27 km/h, 150 m flat out in Automatic). It moved to D2 on the training area's open fields, where it belongs with the other turns, and D5 became Mud and heat.

## The Commander course

In the gunner's seat, where the gunner commands the tank ([navigator.md](navigator.md)). Each lesson starts at the training area's start with the engine warm (for the power traverse), the parking brake on and the gun straight ahead.

| Lesson | Steps (ticked off by) | Setup | Choice |
| --- | --- | --- | --- |
| C1 Directions | Look at the compass over the crew board (1 s); traverse until it reads 090 (within 5° for 1 s); the gun on 9 o'clock; back to 12 o'clock (within 10° for 1 s each); read the callout card (a 2 s look); card off now: look where it hung (1 s) | Callout card on | Callout card |
| C2 The map case | Take the map from its case; point the free hand at it (the pencil dot); point at the 200 m marker; point into grid square 0606 (the pencil resting there half a second, or a touch); put the map back | | |
| C3 Orders to the driver | Take the map; Easy: touch the 400 m marker (an order within 30 m of it); Realistic now: touch where the tank is (a fix); then the house by the range road (the leg's order within 30 m of it); put the map back | Map orders Easy | Map orders |
| C4 The calls | Get the tank moving: call Driver, advance; Driver, left; Driver, halt (each the call, from Crew → Calls, or the driver doing it: moving, turned 30° left, stopped after moving); "Target, tank, 2 o'clock": traverse onto it (1 s); read your replies on the card (a 2 s look) | Callout card on | |

- **Looking at a thing** is the head pointing within 15° of its middle: the arrow is over it, so a player looks where it points.
- **Pointing at the map** counts the pencil point resting on the spot (a sweep of the ray across it doesn't), or a touch on it since the step began: a touch on a PC page, where there is no pencil point, or a player who pulls the trigger. In C2 a touch is an order as always ("No driver aboard" alone), so the hint warns that the trigger sends one.
- **The calls** (C4, F4.7's callout words): alone, Crew → Calls shows while the lesson is on, though nobody hears them, so the words are practised on the menu the practice crewmate takes them from; with the practice crewmate driving, it does what each call says; with a human driver, who hears them by voice, the tank moving, turning and stopping ticks the steps off. The voice-only target call is the driver's, so the commander answers it by laying the gun on 2 o'clock; *On the way!* and *Target!* are read off the card, since firing is the Gunner course's.
- **The places** are the training map's own: its range markers and the house by the range road (the map course's places), and the square the house east of the range stands in, 0606 by the map's grid.

Two steps shorten a wait honestly: D1's last step warms the engine at once (*Warmed up for you*), since a real warm-up to 40 °C takes about 90 s, and D5's heat step sets the coolant hot (as Combat → Engine heat → Hot does), since cooking it by labouring takes two minutes.

## The Gunner course

On the training ground's range unless it says, its boards the 100 m tank, the 250 m gun and the 500 m tank. Every lesson starts with the engine warm and the parking brake on.

| Lesson | Steps (ticked off by) | Choice |
| --- | --- | --- |
| G1 Traverse | Power grip right (turret 30° right); left, back past the front (10° left); the traverse crank a full turn; the engine stopped (on the Starter button for the lesson): twist the grip and see nothing move (twisted a third for 1 s, engine off); one more crank turn; the engine started for you: swing with the grip again | |
| G2 The sight | Lean in (an eye at the sight 0.5 s); power grip onto the 250 m gun (8 mils across); crank onto it (0.5 mil across, held 0.5 s); handwheel to its mark, between the 2 and the 3 (0.5 mil both ways, held); the 500 m tank on its mark (the same); Hull in sights on: the dial, lower left (3 s at the sight); then off (2 s at the sight) | Hull in sights |
| G3 Load and fire | Take a shell from the rack; its nose to the breech; ram it home; close the breech lever (loaded); lay on the 100 m tank (1 mil both ways, held 0.5 s); the power grip's trigger (a shot) | |
| G4 Ammunition | Load AP (black, lower row); fire it at the 500 m tank (a hit counted there, or three shots); load HE (olive, top row); fire it at the 250 m gun with the left-hand scale (a hit or a burst within 5 m, or three shots); load smoke (grey, far end of the top row); fire it short of the 500 m tank; watch the bank hide it (6 s) | |
| G5 Hitting at range | At the biathlon's first firing line with line practice on: lean in and find the yellow flag (1 s at the sight); load, lay on its disc and fire (a shot); correct by the commander's call until it falls (a board of the line down); the next yellow board (a hit); the last (a hit) | |

Each loading step counts the ones after it (a shell in the breech has been taken; a closed breech was rammed), so a shell rammed in one go, or a Practice load, ticks them off one after another. A firing step that misses three times moves on, so a lesson never stalls on aim; its why still says what the round is for. G5 is at the biathlon's line because its round boards are where the commander calls a miss ("Missed! Just high!") and their flags show yellow, green and red; line practice stands the boards again after each go of three, so the steps can always be done.

## Numbers

| What | Value | Why |
| --- | --- | --- |
| Step words | 10 or fewer; why 70 characters or fewer | small chunks (John); `test/training.test.ts` checks every step |
| Steps a lesson | 4 to 8 | 1 to 3 minutes a lesson |
| Rest after a step done | 3 s, crossed off with its why; none if done within 1 s of showing | John: moving on at once was a bit quick |
| Why shown | through the rest and 6 s under the next step | long enough to read at a glance, gone before it clutters |
| Hint after | 20 s on one step | |
| Arrow | 5 cm long, its tip 3 cm over the handle, bobbing 8 mm; tag 20 × 6 cm, 9.5 cm over the tip | readable at arm's length, clear of the hand on the handle |
| Turn ticked | 30° | a deliberate turn, not a wobble |
| Moving, stopped | 5 km/h, under 0.5 km/h | |
| Laid (G2) | 0.5 mil both ways from the mark for its range, held 0.5 s | the plan's half mil: a quarter of a 250 m gun board's height |
| Laid to fire (G3) | 1 mil both ways, held 0.5 s | 10 cm at 100 m, well inside the tank board; a first lay shouldn't need finesse |
| On it with the grip (G2) | 8 mils across | two of the reticle's lead marks off (they are 4 mils apart); the crank does the rest, a few clicks |
| Swing (G1) | 30° right, then 10° left of ahead | past the front, so the player feels the grip reverse |
| Tries before moving on (G4) | 3 shots | keeps the lesson moving if the aim isn't there yet |

## Sharing

Nothing new goes over the network. Each page runs its own lesson, for its own seat, from the state it already shows: the tank as the host sends it, and its own controls. A gunner's lesson reads the turret and the loading it owns, and the shots as the host decides them (on a guest, once the host's word comes). A lesson's setup uses the Practice shortcuts' own calls (Back to start, Obstacles, Combat's Engine heat, the seat ask, Biathlon → Line 1, Lay the gun → Forward, Load and fire's reset, Combat's Ammunition rack), so a guest's setup asks the host as those do; in a crew of two, a lesson's setup moves the tank for both, as those shortcuts do. The settings a lesson tries are this player's own (the engine start and gearbox are the driver's page's, sent with the driver's controls as always).

## The practice crewmate

Nothing to learn for the Driver or Gunner course: the other seat is free or the crewmate sits in it, halted until called. In the Commander course the crewmate driving drives to each map order (C3) and does each call (C4), as it always has; alone, both lessons tick off from the order or call itself. The crew drills (F4.5d) will need more.

## Test hooks

`window.__training`: `state()` (the lesson, phase, step, what it says, its arrow's target and place, the lessons done, the board's lines and the probe the steps read), `start(id)`, `next()`, `skip()`, `stop()`, `clear()` (forget the lessons done) and `lessons()`. XR step 6zk (part 1): Training → Engine by a ray click seats the driver with the engine off and the first step on the board, the arrow over the starter; each step ticks off as the drive's test controls work the switches, choke and starter, the full procedure's step trying the setting with the engine stopped; done, the setting is back, the lesson kept, and Training offers Your engine start.

XR step 6zl (part 1): Training → Load, fire by a ray click seats the gunner with the breech open and the arrow over a shell in the rack; a Practice load ticks the four loading steps off in turn, the sight's lay on the 100 m tank the fifth, and the trigger the last; then The sight, skipped through, tries Hull in sights off, puts the player's own back and offers Your hull in sights.

XR step 6zm (part 1): Training → Directions by a ray click seats the gunner with the gun ahead and an arrow over the compass; the headset looking at the compass, the gun laid to 090, 9 and 12 o'clock and a look at the card tick C1 off, its last step trying the card off and the setting back after; Training offers Your callout card. Then Training → Orders: the case held, Easy's touch on the 400 m marker, Realistic's fix and the leg to the house, the case let go; Map orders back to the player's own. `state()` also gives `entering` (a step's settings still being applied) and the probe's `commander` part.

`test/training.test.ts` runs D1 to D3 against the real drive simulation with a scripted driver (so a step that can't be done, or a stall the lesson walks into, fails the test), G1 and G2 against the real turret and the gunsight's sums with a scripted gunner (swinging, cranking and laying to half a mil), and D4, D5 and G3 to G5 from probes, plus the board's lines, the step's setup waiting, the progress, and each lesson's button on the Training page.

`test/training-commander.test.ts` runs C1 to C4 from probes: a ray sweeping past a spot or a look that wanders doesn't tick, an order or touch from before the step doesn't count, the wrong square doesn't, a human driver's moves tick C4's calls; and checks the places against the training map's and its grid, the clock hours, the settings tried and the controls pointed at.

## Departures from the building skill

- No Practice shortcut: the Training tab is the shortcut.
- The Gunner course's lessons are in a file of their own beside the runner (the skill puts a feature's logic in one `src/sim` file), so the Commander course can be built at the same time without the two touching the same lines.
- No net test: nothing new is shared.
- The Calls lesson (C4) shows Crew → Calls alone, where the menu otherwise hides them: the calls go nowhere, but the words are practised on the buttons the practice crewmate takes them from.

## Headset check

1. Game menu → Training → Engine. You should land in the driver's seat with the engine off, the board saying *Training: Start the engine (1 of 7)* and *Hold the green STARTER button*, and an amber arrow with a tag over the starter. Say whether the tag reads from the seat and whether the arrow is in the way of your hand.
2. Do each step. Each should tick off by itself, the next showing at once, with a *Why* line under it for a few seconds. Say whether any step's words were unclear, and whether the pace felt right or too slow.
3. Wait 20 s on a step: a hint line should come. Training → Skip step should move on.
4. At the end the board should say *Done in ...* and *Choose your engine start*. Open Training: *Your engine start* should show your own setting highlighted. Pick one.
5. Training → Gears: Stick shift then Clutch. Say whether the steps teach the gearbox well enough to choose between Automatic, Stick shift and Clutch.
6. Training → Moving, Seeing out and Mud. For each, say whether the arrow lands on the right control (the periscope's crank, the hatch latch, the seat lever) and whether any step was hard to tick off.
7. Training's status line should list the lessons done, and Next lesson start the first one not done. *Your tank:* should match your Tank and Sound and view settings.
8. The perf HUD's frame time with the arrow showing, compared with none.

### After John's first try (4 December 2026)

16. Training → Engine again. Each step done should stay crossed off with its *Why* for about 3 s, the arrow gone, before the next step shows. Say whether the pace is right now.
17. Training → Moving. You should start facing east along the cross road. Go flat out and turn: the tracks should groan and the next step (ease the turn) show at once. The commander should say nothing during the lesson (the board still notes *Tracks straining*). Say whether there was room.
18. Training → Mud: into the mud and out, then the heat steps, with no commander calls.
19. Outside training, turn too fast twice in one session: the commander should say *Easy on the turn* the first time only.

### The Gunner course

9. Game menu → Training → Traverse. You should be in the gunner's seat, the turret forward, the arrow on the power grip. Twist right, then left: each should tick off as the turret passes 30° right and 10° left. Then the crank. When the engine stops, twisting should move nothing and tick off after a second; the crank should still turn the turret. Say whether the arrow and tag on the grip and crank read from the seat and stay clear of your hand.
10. Training → Sight. Lean in: the arrow should vanish while your eye is at the sight. Swing onto the 250 m gun and finish with the crank, then lay it between the 2 and 3 marks with the handwheel, then the 500 m tank. Say whether half a mil felt fair or fiddly, and whether the step words told you which mark to use.
11. At the end of Sight, the hull dial shows, then goes. Open Training: *Your hull in sights* should offer On and Off with your own highlighted.
12. Training → Load, fire. Load a shell by hand: each of take, breech, ram and lever should tick off as you do it, the arrow moving from the rack to the breech to the lever. Lay on the 100 m tank and fire.
13. Training → Ammunition. Say whether the colours and rows the steps name (black AP below, olive HE and grey smoke above) match what you see, whether the AP and HE scales were clear, and whether the smoke bank hid the 500 m tank.
14. Training → At range. You should land halted at the biathlon's first firing line, the boards ahead and right with a yellow flag. Fire, listen for the commander's call, correct and bring boards down. Say whether the calls taught you to correct.
15. The perf HUD's frame time with the arrow on the grip, compared with none.

### The Commander course

In the gunner's seat (F4.5c):

20. Training → Directions. You should be in the gunner's seat, the gun ahead, an arrow and tag over the compass above the crew board. Look at it: the step should tick off after a second. Say whether the tag reads and whether "look at it" ticked when you did.
21. Traverse with the power grip until the compass reads 090, then lay on 9 o'clock and back to 12. Say whether holding a second on each felt right, or slow.
22. Read the callout card, then the card goes for the last step. At the end, Training should offer Your callout card, your own setting highlighted.
23. Training → Map case. Take the map, point with the other hand, then at the 200 m marker and into square 0606. Say whether the steps teach the grid well enough, and whether the pencil point resting half a second ticks reliably.
24. Training → Orders. Touch the 400 m marker (Easy), then your fix and the house by the range road (Realistic). Say whether the order's words on the board and sign make the difference between Easy and Realistic clear enough to choose. With the practice crewmate driving, it should drive to each.
25. Training → Calls, alone: Menu → Crew → Calls should show though you are alone; Advance, Left and Halt tick the steps off. With the practice crewmate driving, the tank should move, turn and halt. Then lay on 2 o'clock and read the card.
