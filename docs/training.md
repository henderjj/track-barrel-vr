# Training path (F4.5)

John's ask (2026-12-04): "a path to learn all the various mechanics so a player can make an informed choice on settings/difficulty. Try to keep tutorials moving by supplying information in small chunks that are relevant." The plan is the Claude Doc *Training path plan*; John chose **courses by seat** on 2026-12-04 and said the plan looked good. It replaces the concept's five staged missions (§7.1), which leaned on the travel lock and autoloader (F4.1, F4.2, both parked), and takes in F4.7 (the callout words) as part of the Commander course.

The first part (F4.5a) is the lesson runner and the **Driver course**; the second (F4.5b) the **Gunner course**, the third (F4.5c) the **Commander course** with the callout words, and the fourth (F4.5d) the **crew drills**, both seats at once, all on the same runner.

**The polish pass (John, 21 December 2026):** "Ensure they all show clearly what the instructions are, what controls to use (both in the tank and on the controller) and give clear feedback on whether the actions are being performed correctly. Create new graphics to guide the user as needed. Check the flow and pacing of each tutorial. Try to remove any other distractions and messages that aren't relevant to the tutorial task." Built with F4.5d in one pull request, since both rework the same runner, board and menus: see [The training board](#the-training-board), [Feedback as you go](#feedback-as-you-go) and [Keeping it quiet](#keeping-it-quiet).

The runner and the Driver course live in [`src/sim/training.ts`](../src/sim/training.ts), the Gunner course in [`src/sim/training-gunner.ts`](../src/sim/training-gunner.ts), the Commander course in [`src/sim/training-commander.ts`](../src/sim/training-commander.ts) and the crew drills in [`src/sim/training-crew.ts`](../src/sim/training-crew.ts) (apart, so the courses can be built side by side), with the helpers they share in [`src/sim/training-kit.ts`](../src/sim/training-kit.ts); the arrow, tag and bar in [`src/scene-assets/training-marker.scene-asset.ts`](../src/scene-assets/training-marker.scene-asset.ts), the controller pictures in [`src/systems/training-pictures.ts`](../src/systems/training-pictures.ts), and [`src/systems/training-system.ts`](../src/systems/training-system.ts) sets each lesson up, ticks its steps off, points at the controls and shares a crew drill. The crew board draws the lesson in its own layout ([`src/systems/crew-board-system.ts`](../src/systems/crew-board-system.ts)).

## What players experience

- **HQ → Training**, or the Dev menu's Training tab, lists the lessons by course (Driver: Engine, Moving, Gears, Clutch, Seeing out, Mud; Gunner: Traverse, Sight, Load, fire, Ammunition, At range; Commander: Directions, Map case, Orders, Calls; Crew drills: Range run, Under fire), with the next one not yet done marked. The Dev menu tab also has Skip step and Stop, a status line saying which lessons are done, and *Your tank:* the engine start, gearbox, hull in sights, callout card and map orders chosen so far. Pressing a lesson starts it.
- **In a lesson, Y opens the field menu** with *Skip this step*, *Restart the lesson* and *Stop the lesson* (and not *Start again* for the last game, which isn't what the player is doing), and the Calls to the crewmate in the lessons that use them (C4, the crew drills).
- **Each lesson opens with one line** on the board while it gets ready (*The quick way to start, then the real start-up, step by step*), and the first step shows once it is ready.
- **At the end, a lesson page** opens in front of the player 3.5 s after the last step's chime: the lesson done and its time; the setting it covers with a button for each option and a line on what the one picked means (*Accurate enemy gunners: get out of sight quickly*); then *Next: the next lesson*, *Do it again* (or *Try again* if the tank was knocked out), *All lessons* and *Back to the tank*. It waits if the Dev menu is open.
- **It starts where it matters.** The lesson puts the player in its seat, on its map, with the tank at the map's start (facing east along the cross road for Moving, so its fast turn has open fields ahead; short of the biathlon ground's mud for Mud, or halted at its first firing line for At range), the engine off or warm and the parking brake as the lesson needs, and the settings it begins with. A gunner's lesson also turns the turret forward, puts every shell back in the rack with the breech open, and loads the mixed rack (two AP, an HE, a smoke), whose rows the steps name; the player's own rack comes back at the end. Getting there takes a moment; the board says *Getting ready...*.
- **One small step at a time.** The crew board turns into the lesson's own board ([The training board](#the-training-board)): the step on now in big words (*Hold the green STARTER button*), the control in the tank to use, the controller's buttons and move in words and as a picture, and a bar filling as the step gets done. The step after isn't shown until it is on (John, 24 December 2026: reading quickly, he read the next step by mistake). An amber arrow bobs just above the control the step is about, with the step's words, the controller picture and its words on a tag above it, and the same bar under the tag, drawn over the cabin so a housing never hides it. A step done by the voice, a look out or driving alone has no arrow.
- **Each step ticks itself off.** Nothing waits on a button: the game sees the step done (the battery switched on, the gear engaged, the tank turned 30°, out of the mud, the turret swung 30°, a board laid within half a mil, the breech closed, a round fired). The step done stays on the board for 3 s, crossed off with its why, before the next shows and the arrow moves (John's headset try, 4 December 2026: moving on at once was a bit quick). A step done within a second of showing (the player was already doing it, as a shell rammed in one go ticks off the loading steps) moves on without the rest, and so does the hard turn, whose next step says to ease it before a track comes off.
- **The arrow stays out of the sight.** With an eye at the gunsight the arrow and tag hide, so they never hang in front of it; the board still shows the step.
- **The reason, briefly.** Through the rest and for 6 s under the new step, one line of why the last one matters (*Why: A cold engine needs a rich mixture to catch*).
- **Help when stuck.** After 20 s on a step, a hint line replaces the why (*The T-handle under the switches: grip it and pull*). Training → Skip step moves on; a skipped step counts on the result.
- **Try it, then choose.** A lesson that covers a setting lets the player use each way (D1 the starter button, then the full procedure; Gears and The clutch, Stick shift with and without the clutch pedal). A lesson only offers a setting the player can change again on the Settings page (SETTINGS_ROWS; John, 23 December 2026: no tutorial mentions a setting players can't reach), so Seeing out offers no hatches choice (the latches open them any time) and Under fire none of enemy accuracy (a Dev menu setting). At the end the setting goes back to the player's own, the board says *Done in 1:42* and *Choose your engine start on the menu*, and the lesson page (and the Dev menu's Training tab) shows a **Your engine start** row with every choice, the player's own highlighted. Picking one keeps it, as the same row in its usual tab would.
- **Progress is kept** in the browser: the lessons done show on the status line next time, and Next lesson starts the first one not done.

## The Driver course

| Lesson | Steps (ticked off by) | Setup | Choice |
| --- | --- | --- | --- |
| D1 Start the engine | Hold the starter (running); full procedure: battery on (power), ignition on, choke right out, hold the starter until it catches (running), choke to half and let it settle (4 s at half), warmed up for you: choke fully in | Training area, engine off, brake on, Starter button | Engine start |
| D2 Move off and steer | Brake off; both tillers forward (5 km/h); left tiller back (turned 30° left); right tiller back (30° right); past 20 km/h, then turn (the tracks groan: sideways push 1.1 m/s² for half a second, from about 15 km/h); ease the turn (under 0.5 m/s², no strain); let go to stop, then both back (reversing at 2 km/h); stop and brake on | Training area's start facing east along the cross road (open fields), engine warm, brake on, Automatic | |
| D3 Gears | Stick shift: lever into 2nd (engaged); right trigger (5 km/h); change up to 3rd; slow and change down to 2nd; stop and the lever back to neutral | Engine warm, Stick shift | |
| D6 The clutch | From a halt in neutral: hold the left trigger in (1 s); clutch held, lever into 2nd; a little accelerator and ease the clutch out (5 km/h, clutch out); clutch in, up to 3rd, clutch out; slow, clutch in, down to 2nd, clutch out; clutch in, stop, lever to neutral (engine still running) | Engine warm, Clutch | Gearbox |
| D4 Seeing out | Look into the periscope (an eye at its window); turn it 20° with its crank; back to ahead; open the hatch by its latch; raise the seat (head out); seat down and hatch shut | Engine warm, brake on, hatches shut | |
| D5 Mud and heat | Into the mud, tillers about halfway, or with Stick shift or the Clutch 3rd at half throttle (half the tracks on it); steady through it with no gear changes, out the far side and 15 m on; the WATER gauge climbing into the red as the coolant eases up to 102 °C over 8 s (past the TEMP lamp, 3 s at least); stop (and, with a real gearbox, neutral) and idle until the TEMP lamp goes out (under 100 °C, about 10 s) | Biathlon ground, short of the mud, engine warm, the player's own gearbox | |

The hard turn was D5's until John's headset try (4 December 2026): after the mud the tank faces the ford with 50 m to spare, too little to reach the speed a turn strains the tracks at (about 27 km/h, 150 m flat out in Automatic). It moved to D2 on the training area's open fields, where it belongs with the other turns, and D5 became Mud and heat.

John's try of 23 December 2026 changed three things:

- **D2's turn at speed** waited for the board's strain warning (THROW_WARN, 2.0 m/s²). Any real turn at speed runs at the turn-rate cap, 15°/s, so the push is the speed's: about 27 km/h. But drawing a tiller right back slows an Automatic tank to half the tillers' speed, so the push fell short unless the tank was flat out and only a touch of turn was used. It now ticks off at 1.1 m/s² held half a second (TURN_STRAIN, about 15 km/h): any turn past 20 km/h, whichever tiller and however far back. The groan is well under way there (it starts at 0.3 m/s²). The gentle turns before it, at 14 km/h, stay under the mark.
- **The clutch** came in mid-lesson with the tank moving. Gears now ends stopped in neutral on Stick shift, and The clutch (D6, its own lesson so neither has more than a handful of steps) starts from there: what the pedal does, into 2nd, pulling away, up, down and stopping. Its id is `d6` because the saved progress keeps lessons by id.
- **Seeing out** no longer ends on an Open hatches choice: the hatch latches open them any time.

And the same evening, three about Mud and heat:

- **Mud for every gearbox.** Its steps told everyone to push the tillers, which only drive with Automatic. A step can now carry a `manual` part (its words, control, controller picture and hint) that the board and the arrow use with Stick shift or the Clutch: 3rd gear at half throttle into the mud, the throttle steady and no gear changes through it, then the lever to neutral to idle. Measured on the drive model from the lesson's start: 3rd at half throttle crosses in about 33 s, 2nd in 54 s, 1st crawls, 4th stops, and more than 60% throttle bogs in any gear. John asked whether a high gear at low revs should be best; wartime manuals and the Sherman's mud trials favour 1st or 2nd, and the game already rewards 3rd at moderate revs, so he chose to keep the mud as it is (card, 23 December 2026). `test/training-mud.test.ts` drives the lesson with each gearbox on the real drive: never bogged, no stall, no red line while doing as told.
- **The view jumped** as the heat part began. Its engine heat asked for the driver's seat again, and asking for your own seat alone re-seats you, turning the view to where your head faced (looking down at the gauges, a big swing). `setEngineHeat` now asks only when the player isn't the driver.
- **The heat part all happened at once** and stalled easily: it set the coolant straight to 114 °C, knocking and losing pull. It now eases the coolant up to 102 °C over 8 s (Engine heat `rise`, `LESSON_HOT_COOLANT`), so the needle climbs into the red and the TEMP lamp lights while you watch, short of losing pull or knocking; then stopping to idle takes it back under the lamp in about ten seconds.

Then later that night, about steps you couldn't read and the view moving again (John: "The last two parts of the sights tutorial autocomplete before there's time to read them. I also noticed more view repositioning, has this been checked for all tutorials?"):

- **Steps that ticked off before you could read them.** Sight's last two (Hull in sights on, then off) asked for an eye at the sight, and the step before ends with your eye there, where the board can't be read; so both ticked off while you were still looking through it. Directions' *Card off now* did the same after *Read the callout card*. Each now uses `heldAfresh` (training-kit.ts): it waits until the eye or the look has left once since the step began (to read the board), then holds: 3 s at the sight, 2 s on the bare wall. Every other lesson's steps were checked for the same: the rest ask for a change from where the last step left you (a control moved, a turn, a shot), or are a lesson's first step, or are a watch step that is meant to be watched (G4's smoke).
- **The view moving, checked in every lesson.** Asking for the seat you're already in sits you down afresh, turning the play space to where your head faces. On the way into a lesson that happened three times: every lesson's setup asked for its seat (also in a crew, where it never changes seats), Mud's place by the obstacle asked for the driver's, and At range's firing line for the gunner's. Each now asks only to change seats (`seating.mine !== seat`). Moving to another seat, or a lesson that drives to a new place, still turns the view, as it should. The heat step's jump was fixed earlier the same evening (above). A step that stops or starts the engine puts the tank back at the map's start (`resetTank`), but every such step is in a lesson that never leaves the start, so nothing moves.

And about the Gunner course (John: the help text in the way of the breech, a ghost shell to show loading, the left hand, which board is which, and needing far more precision than a hit does):

- **The arrow and tag over the breech** pointed at the breech block, which hangs below the mouth while open, so the tag stood across the mouth. The breech's target is now 25 cm higher: the arrow points down at the top of the breech ring, the tag above it.
- **A ghost shell** (`TrainingStep.ghost`): a see-through amber shell shows the load over and over while a loading step is on (Load and fire's take, nose in and ram; Ammunition's three loads): from its shell's place in the rack across to just behind the mouth, nose along the bore, then pushed home, fading in and out. Ram shows only the push home. It hides with an eye at the sight.
- **The left hand** for loading: the controller pictures and words now show the left grip (the breech is on the gunner's left).
- **Which board is which.** The steps call them the near tank (100 m, the big board left of the road), the gun (250 m, a low shield on two wheels, right of the road) and the far tank (500 m, the smallest, just left of the gun); Sight's intro names all three.
- **Laid** now means the mark for the board's range sits on the board, inside 60% of its half width and half height (`ON_BOARD`): a shot laid so hits. That is about 9 by 7 mils on the near tank, 2.9 by 1.9 on the gun and 1.8 by 0.7 on the far tank, where it had been half a mil everywhere (1 mil for Load and fire's lay).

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
| G2 The sight | Lean in (an eye at the sight 0.5 s); power grip onto the 250 m gun (8 mils across); crank onto it (across on the board, ON_BOARD, held 0.5 s); handwheel to its mark, between the 2 and the 3 (on the board both ways, held); the 500 m tank on its mark (the same); Hull in sights on: the dial, lower left (after leaning out to read it, 3 s at the sight); then off (the same) | Hull in sights |
| G3 Load and fire | Take a shell from the rack; its nose to the breech; ram it home; close the breech lever (loaded); lay on the 100 m tank (on the board both ways, held 0.5 s); a ghost shell shows the take, nose in and ram; the power grip's trigger (a shot) | |
| G4 Ammunition | Load AP (black, lower row); fire it at the 500 m tank (a hit counted there, or three shots); load HE (olive, top row); fire it at the 250 m gun with the left-hand scale (a hit or a burst within 5 m, or three shots); load smoke (grey, far end of the top row); fire it short of the 500 m tank; watch the bank hide it (6 s) | |
| G5 Hitting at range | At the biathlon's first firing line with line practice on: lean in and find the yellow flag (1 s at the sight); load, lay on its disc and fire (a shot); correct by the commander's call until it falls (a board of the line down); the next yellow board (a hit); the last (a hit) | |

Each loading step counts the ones after it (a shell in the breech has been taken; a closed breech was rammed), so a shell rammed in one go, or a Practice load, ticks them off one after another. A firing step that misses three times moves on, so a lesson never stalls on aim; its why still says what the round is for. G5 is at the biathlon's line because its round boards are where the commander calls a miss ("Missed! Just high!") and their flags show yellow, green and red; line practice stands the boards again after each go of three, so the steps can always be done.

## The training board

While a lesson is on, both crew boards (1024 × 768 canvas, the board's paper) show the lesson and nothing else: no orders, damage, rack or last calls.

- **Header:** TRAINING, the course (*DRIVER COURSE*, *CREW DRILL*) and the lesson's title; on the left under it *STEP 3 OF 7* and a dot a step, green done, amber now, open to come.
- **The step** in big handwriting, up to three lines.
- **IN THE TANK:** the control by its name in the cabin and where it is, in capitals (*CHOKE: the cream T-handle under the switches*).
- **ON THE CONTROLLER:** the controller's words (*Left grip: squeeze on the handle, pull it out*), and on the right a picture of the controller seen from above (left, right, both or either), the buttons to use lit amber and named (TRIGGER, GRIP, STICK, A, B, X, Y), with a red arrow for the move (push, pull, twist, flick forward or back, wind, turn, press). A fingertip step shows the index finger pressing; a look an eye (leaning in to a sight, an arrow); a call a speech bubble with the Y button for the field menu's Calls.
- **The bar:** a sheet in front of the paper fills amber as the step gets done (how near the gun is to its mark, the tank's speed towards 5 km/h, a held condition's seconds), and full green while a step done rests. Its frame shows only when the step has a measure. Being a sheet scaled each frame, it moves without the paper being drawn again: drawing the paper sends the whole face to the GPU, which is what made the old clock stutter on Quest (PR #228).
- **The note** under the bar, coloured by what it is: the last step's why (ink), a hint once stuck (brown, *Hint: ...*), what the player is doing wrong (red), a step done (green, *Done! ...*), or the lesson's opening line.
- **THEN**, at the end only: what to do next. The step after the one on now isn't shown (John, 24 December 2026).
- **Crew drills** add YOUR CREWMATE (what the other seat is doing now) under the picture, and Under fire the hits on the tank (*Hits on us: 2, 1 through (5 knock us out)*) in red.
- A step done shows its words in green with a large green tick in place of the picture; the lesson done a tick and its time, or a red cross if the tank was knocked out.

The paper is drawn again only when what it shows changes (the step, its hint or why, what is wrong, the hits).

## Feedback as you go

- **Done:** a two-note chime (880 then 1320 Hz, short sine notes into the commander's radio chain's output, so they sit with the other voices) and a light buzz of both controllers; the arrow's tag turns green and says *Done!* with the bar full until the next step shows. The lesson done plays a rising three-note chime and a stronger buzz.
- **Wrong:** each step that can be done wrong says so in a few words: *That turns right: draw the LEFT tiller back*, *The parking brake is still on*, *Too far: flick back down to 2nd*, *It is off to your left: swing left*, *Load first: no shell in the gun*, *The engine stopped: hold the starter to restart it*. It shows red on the board's note and on the tag in place of the controller words, once it has held 0.4 s (so a wobble passing through doesn't flash red), and stays at least 1.5 s; a low note plays with it at most every 5 s.
- **Progress:** the bars on the board and under the tag; steps with no measure (a switch, a look) have none, and tick at once.

## Keeping it quiet

During a lesson every floating pop-up is hidden except the seat and calibration signs everyone needs (seat, out of seat, map loading, calibration) and those the lesson is about: C2 and C3 the map case's and navigator's, C4 and the crew drills the crewmate's calls, G5 the run's, Under fire the damage and enemy signs (`Lesson.signs`, `signQuiet` in `src/systems/floating-sign.ts`). The commander's voice still keeps quiet about the driver's and turret's own notices (`voiceHush.signs`, since F4.5a), and the crew board shows only the lesson.

## The crew drills

Both seats at once, the board telling each player their own part (`TrainingStep.by` names the seat that does a step; `other` what the other seat does meanwhile, its own words, control, picture and arrow). They leave the seats as they are. With a crewmate aboard the host runs the drill and tells the guest; alone, the AI crewmate takes the other seat for the drill, whatever the AI crewmate setting says (`seating.aiOn`), and goes after.

| Drill | Steps (seat: ticked off by) | Setup | Choice |
| --- | --- | --- | --- |
| X1 Range run together | Driver: brake off and drive up the range road (5 km/h); gunner: load while she rolls (loaded); driver: halt, at least 20 m on; gunner: hit the 100 m tank (a hit on it, or three shots); driver: move on 40 m and halt; gunner: hit the 250 m gun; driver: move on and halt; gunner: hit the 500 m tank (the run done, a hit, or three shots) | The range run started (Practice → Range run), engine warm, brake on | |
| X2 Under fire | Gunner: swing onto the gun's flash (within 6° for 1 s); gunner: smoke on it (a smoke round fired, or out of its sight 2 s); driver: reverse out of its sight (2 s unseen, 3 m back); gunner: load HE; driver: edge forward until the gun shows and halt (seen and halted 0.5 s); gunner: knock it out with HE (gun A out, or three shots) | Gun A met (Combat → Enemy guns → Meet gun A), the tank mended and lasting 5 hits through; the mixed rack | |

- **Under fire ends early** if the tank is knocked out: the board says so in red, the lesson page offers *Try again*, and the lesson isn't marked done. Every step passes once gun A is knocked out, so a lucky early shot finishes the drill.
- **Put away after:** X1 stops the range run; X2 stops the guns, mends the tank and sets the knock-out back to the Battle tab's.
- **The AI crewmate** does its half as it plays any range run or fight: as gunner it loads, lays on the nearest target or the gun that has fired, asks for a halt and fires; as driver it answers the calls and lets the brake off. In a drill it holds its fire except on a firing step (`botDrill.hold`), so the steps go in order. A step for its seat that it can't do (smoke on a call), or that it hasn't done by the hint's 20 s, moves on by itself, uncounted as skipped.

### Sharing a drill

The host runs a crew drill and sends the reliable `training` event to the guest on every change to the run and at least every 2 s, and once more as `idle` when it stops: the lesson, its phase and step, the step just done, the rest left, the steps skipped, why it failed and its time (`TrainingShared`, read back by `readShared`, which takes only a crew drill's id and in-range numbers). The guest's page shows the host's step for its own seat (`TrainingRun.follow`); its own progress bars and *wrong* lines come from its own probe. A guest's Start, Skip and Stop ask the host (`training-ask`), and a lesson started there closes the guest's HQ too. Each page's own lessons (the courses) still go over nothing. Both events are crew events, never dropped on a map change.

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
| Wrong shown | after 0.4 s held, for at least 1.5 s; its low note at most every 5 s | no flashing red on a wobble |
| Lesson page | 3.5 s after the lesson ends | the chime and the board's tick first |
| Tag | 22 × 11 cm, 512 × 256 px: the step in 36 px, the picture 190 px wide, its words in 28 px | the step and the controller at a glance from the seat |
| Board bar | 972 × 30 px, 4 mm in front of the paper | as far proud as the clock (z-fighting rule) |
| Crew drill bound | 40 m between halts, the first halt after 20 m | short bounds up the 500 m range |
| On the gun (X2) | 6° | the gun's flash, before the sight |
| Knock-out in X2 | 5 hits through | long enough to learn with |
| Crew drill shared | every change, at least every 2 s | a guest joining mid-drill catches up |

## Sharing

The courses send nothing new over the network (the crew drills do: [Sharing a drill](#sharing-a-drill)). Each page runs its own lesson, for its own seat, from the state it already shows: the tank as the host sends it, and its own controls. A gunner's lesson reads the turret and the loading it owns, and the shots as the host decides them (on a guest, once the host's word comes). A lesson's setup uses the Practice shortcuts' own calls (Back to start, Obstacles, Combat's Engine heat, the seat ask, Biathlon → Line 1, Lay the gun → Forward, Load and fire's reset, Combat's Ammunition rack), so a guest's setup asks the host as those do; in a crew of two, a lesson's setup moves the tank for both, as those shortcuts do. The settings a lesson tries are this player's own (the engine start and gearbox are the driver's page's, sent with the driver's controls as always).

## The practice crewmate

Nothing to learn for the Driver or Gunner course: the other seat is free or the crewmate sits in it, halted until called; the AI crewmate steps out for them. In the Commander course the crewmate driving drives to each map order (C3) and does each call (C4), as it always has; alone, both lessons tick off from the order or call itself. In the crew drills the AI crewmate (or the practice crewmate's page, following the host's drill) takes the other seat: [The crew drills](#the-crew-drills).

## Test hooks

`window.__training`: `state()` (the lesson, phase, step, what it says, its arrow's target and place, the lessons done, the board's lines and the probe the steps read), `start(id)`, `next()`, `skip()`, `stop()`, `clear()` (forget the lessons done) and `lessons()`. XR step 6zk (part 1): Training → Engine by a ray click seats the driver with the engine off and the first step on the board, the arrow over the starter; each step ticks off as the drive's test controls work the switches, choke and starter, the full procedure's step trying the setting with the engine stopped; done, the setting is back, the lesson kept, and Training offers Your engine start.

XR step 6zl (part 1): Training → Load, fire by a ray click seats the gunner with the breech open and the arrow over a shell in the rack; a Practice load ticks the four loading steps off in turn, the sight's lay on the 100 m tank the fifth, and the trigger the last; then The sight, skipped through, tries Hull in sights off, puts the player's own back and offers Your hull in sights.

XR step 6zm (part 1): Training → Directions by a ray click seats the gunner with the gun ahead and an arrow over the compass; the headset looking at the compass, the gun laid to 090, 9 and 12 o'clock and a look at the card tick C1 off, its last step trying the card off and the setting back after; Training offers Your callout card. Then Training → Orders: the case held, Easy's touch on the 400 m marker, Realistic's fix and the leg to the house, the case let go; Map orders back to the player's own. `state()` also gives `entering` (a step's settings still being applied) and the probe's `commander` part.

XR step 6zn (part 1): alone, Range run together brings the AI crewmate into the other seat with the AI crewmate setting off and starts the range run; the board shows the drill's layout with what the crewmate does; the field menu shows the Calls, Skip this step and Stop the lesson (not Start again); Skip moves on; Stop puts the run away and the AI crewmate out. Under fire meets gun A with *Hits on us: 0* on the board; Stop puts the guns away. 6zk now also checks the arrow stays, saying Done, while a step rests.

`state()` also gives `progress` (the bar, -1 none), `wrong` (as shown), `failed`, `cues` (chimes played) and `sent`/`followed` (`training` events), and the probe's `crew` part.

Net test (`drillChecks`, NET_PART=2, or `ONLY_DRILL=1` alone): the guest's Range run together starts the drill on the host and the guest follows it; each page shows its own seat's part and the other's as the crewmate's; the host's Skip moves both on; the guest's Stop ends it on both and puts the range run away.

`test/training-crew.test.ts` checks every step of every lesson names its tank control and controller move, each lesson has its opening line and each choice its help, D2's progress and wrong line on the board, X1 and X2 ticked off from probes (a halt too soon is told to go on; knocked out ends X2 failed; the gun out early passes every step), and a drill shared host to guest and read back (nothing but a crew drill's id and numbers in range taken).

`test/training.test.ts` runs D1, D2 (four ways of making the turn at speed), D3 and D6 against the real drive simulation with a scripted driver (so a step that can't be done, or a stall the lesson walks into, fails the test), G1 and G2 against the real turret and the gunsight's sums with a scripted gunner (swinging, cranking and laying to half a mil), and D4, D5 and G3 to G5 from probes, plus the board's lines, the step's setup waiting, the progress, and each lesson's button on the Training page.

`test/training-commander.test.ts` runs C1 to C4 from probes: a ray sweeping past a spot or a look that wanders doesn't tick, an order or touch from before the step doesn't count, the wrong square doesn't, a human driver's moves tick C4's calls; and checks the places against the training map's and its grid, the clock hours, the settings tried and the controls pointed at.

## Departures from the building skill

- No Practice shortcut: the Training tab is the shortcut.
- The Gunner course's lessons are in a file of their own beside the runner (the skill puts a feature's logic in one `src/sim` file), so the Commander course can be built at the same time without the two touching the same lines.
- No net test for the courses: nothing new is shared. The crew drills have one (below).
- The crew drills (F4.5d) and the polish pass went in one pull request, not one per feature: both rework the same runner, board, marker and menus, and splitting them would have meant building the board twice.
- The field menu shows the Calls in a crew drill alone, as C4 does: they go to the AI crewmate there.
- The Calls lesson (C4) shows Crew → Calls alone, where the menu otherwise hides them: the calls go nowhere, but the words are practised on the buttons the practice crewmate takes them from.

## Headset check

### Easier lessons (23 December 2026)

1. HQ → Training → Moving. At the turn at speed, push both tillers forward until the speedometer passes 20 km/h, then draw one tiller back, as far as you like. The step should tick off within a second or two, with the tracks groaning. Try it again with the other tiller. Say whether it still teaches that turning fast strains the tracks.
2. Training → Gears (Stick shift). The last step should be to stop and flick the lever back to neutral; the lesson ends there with no choice.
3. Training → Clutch. The tank should still be stopped in neutral. Hold the left trigger in, flick into 2nd, a little right trigger, ease the left trigger out; then up to 3rd, down to 2nd, and stop in neutral with the clutch in. The engine shouldn't stall if you follow the board. The lesson page should then offer *Your gearbox*. Say whether the order is easier to follow.
4. Training → Seeing out: it should end with no hatches choice.
5. Training → Under fire: it should end with no enemy accuracy choice.
6. Settings → Tank → Gearbox: Stick shift, then Training → Mud. The board should say 3rd gear at half accelerator, not the tillers. Cross the mud in 3rd at about half throttle without changing gear; then the board asks you to watch the WATER gauge.
7. Look down at the gauges as it climbs: your view should stay where it is (no jump), the needle should rise into the red over several seconds and the TEMP lamp light. Then stop, put the lever in neutral and idle: the lamp should go out after about ten seconds, with no stall.
8. Try Mud again with Automatic (tillers about halfway) and with the Clutch.
9. Training → Sight. After laying the far tank, stay at the sight: Hull in sights should not tick off. Lean out, read it, lean in: it ticks off after 3 s. The same for the step after it.
10. Training → Directions. After reading the card, keep looking at it: *Card off now* should wait. Look at the board, then back at the bare wall: it ticks off after 2 s.
11. Start a lesson from the lesson page's *Next* or *Do it again* in the seat it uses (say Sight, then Do it again): your view should not turn as it starts. Do the same for Mud and At range.
12. Training → Load, fire. A see-through shell should leave the rack, swing across to the breech and slide in, over and over, until you have it in the breech; on the ram step only the push home. The arrow and tag should stand above the breech ring, clear of the mouth. The controller picture should show the left hand. Say whether the ghost helps and whether it gets in the way.
13. In Sight and Load, fire, say whether the steps' near tank, gun and far tank told you which board to use, and whether the lay now ticks off as soon as you'd expect a hit.
14. During any lesson the board should show only the step on now (and the one just done, crossed off): no NEXT line at the bottom.

### The polish pass and the crew drills (21 December 2026)

1. HQ → Training → Engine. The board should turn into the lesson's board: *TRAINING, DRIVER COURSE, Start the engine*, the step in big writing, IN THE TANK naming the starter and where it is, ON THE CONTROLLER with a picture of the left controller's fingertip pressing. The tag over the starter should show the step, the same picture and its words. Say whether both read from the seat.
2. Do the step: a chime and a light buzz in both hands, the tag going green with *Done!*, the board's step green with a big tick and *Done!* with the why underneath. Say whether the chime is too loud or too quiet against the engine.
3. Training → Moving. Before brake off, push the tillers: the board's note and the tag should say in red *The parking brake is still on*. Turn the wrong way on the turn steps: the red line should say which tiller. Say whether any red line came when you were doing it right.
4. Watch the bar under the tag and along the board fill as you speed up to 5 km/h, and as you lay the gun in Training → Sight. Say whether it helps.
5. During a lesson no other pop-ups should float (stall causes, notices) unless the lesson is about them. Say if something you'd have wanted was hidden.
6. Y during a lesson: *Skip this step*, *Restart the lesson* and *Stop the lesson* should be there, *Start again* not.
7. Finish a lesson with a choice (The clutch): the lesson page should open a few seconds later, the time, *Your gearbox* with a line on each option as you pick it, and *Next: Seeing out*. Press Next.
8. Alone, HQ → Training → Range run (crew drills). The AI crewmate should sit in the other seat. Drive, halt when the board says, and watch the AI load, lay and fire; the run's clock and the three targets go down. Say whether the pace of bounds and halts felt right.
9. Under fire, alone as driver: the gun fires; the AI swings onto it; the smoke step moves on by itself; reverse out of sight, edge forward, halt; the AI fires HE. Then as gunner (swap seats first): call the driver with Y → Calls. The board should show the hits on us. Let it knock you out once: the board should say so in red and the lesson page offer *Try again*.
10. With a crewmate: one of you starts Range run from HQ; both should land in the tank with each board showing your own part and what the other is doing.

### The Driver course (4 December 2026)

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
