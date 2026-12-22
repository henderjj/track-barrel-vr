# The biathlon replay (F5.3f)

John asked (2026-12-22): "Could we have a replay for the biathlon that allows you to skip to each obstacle? A replay could be useful to show where mistakes were made on obstacles, but you don't want to have to watch all the driving between obstacles. Can there be multiple replay views?"

## What the players see

- **Watch replay** on the race's score board (F5.3e, [biathlon-results.md](biathlon-results.md)) opens the replay of the race just run. The score board steps aside, and comes back when the replay shuts.
- **A screen and a panel** stand in front of each player in the cabin: a screen 1.28 m wide, 1.6 m ahead and a little above the eyes, showing the replay camera's picture, and the replay's panel below it. Both stay put while the player looks around, and come back in front of them if they turn well away.
- **Chapters, one row for each lap.** Each obstacle the lap drove through (Hill, Woods, Slalom, Ford, Bridge, Mud or Bypass), each halt in a firing box (Box 1, Box 2) and each penalty loop (Loop), plus Start and Finish. Press one and the replay jumps to a few seconds before the tank got there and plays. A chapter where a mistake was made is outlined red with a `!` (and the count when more than one): a slalom post knocked down or a gate missed, a fall off the bridge, a thrown track, the tank bogged in the mud, a stalled engine, or a miss at the boards.
- **Playing it:** `<< Obstacle` (back to the start of this chapter, or the one before if just started), `-10 s`, Play/Pause, Speed (1/2x, 1x, 2x, 4x), `Obstacle >>` and `Mistake >` (straight to the next chapter with a mistake). The top line says the lap, the chapter and the time; under it the moment just past (for example `8:59  Post knocked down` in red, or `5:23  Board down` in green).
- **Four views**, each player picking their own:
  - **Chase**: behind and above the tank, turning after it.
  - **Overhead**: straight down from 48 m, with the line the tank drove drawn in yellow. The picture is turned so the way the tank was going into the obstacle points up the screen and holds still through the chapter, so a line through the slalom reads at a glance.
  - **Trackside**: a camera beside the track, like a television one, that the tank drives towards and past; it moves on every 8 s and zooms to keep the tank about the same size.
  - **Crew's eye**: the driver's head out of the hatch while driving; halted in a firing box, the gunsight's view (12.5°, a cross in the middle) turned with the turret and the gun, so a miss can be seen against where the gun was laid.
- **Close** or **Y** shuts it.

The tank in the replay is drawn as the troop's allied Sherman, with the crew's own tank, the players, the panels and the signs left out of the replay camera's picture.

## How it works

`src/sim/replay.ts` (engine-free, `test/replay.test.ts`) and `src/systems/replay-system.ts`.

- **Recording.** Each page records the race it shows from the race's countdown to 6 s after the finish: the tank's position, height, heading, pitch and roll, the turret's turn and the gun's elevation and the speed, ten times a second on the race's clock, into one buffer made at load (40 minutes, under 1 MB). Paused with the crewmate, it waits. It also watches the race's counts go up (slalom faults, falls, misses, boards down, penalty loops, laps, a thrown track, bogging, stalls) and notes each as a moment with its words.
- **Chapters** are cut from the recording afterwards: the course is divided into areas round each obstacle, each box and the penalty loop's oval, and a chapter is the tank's time in one area on one lap (short gaps merged; a box only counts where the tank stood still at least 2 s, so the box not shot from on that lap isn't one). Laps are counted by the finish line's gate. A moment belongs to the chapter it happened in, or the one just left (a miss lands a second after the round is fired).
- **The camera** is placed from the recording each frame and rendered into a 960 × 540 picture, as the gunsight's is. It renders only while the replay is open.

## Sharing, the crewmate and the network

- **Nothing goes over the network while racing.** Each page records from what it already shows (the tank state packet, the `course` and `run` events), so the two recordings are of the same race, keyed by the race's id.
- **The host keeps the playhead**: shown or not, which race, where, playing or paused, and how fast, sent as a reliable `replay` event (`at` and `sentAt`, which the other page places on its own clock). A guest's press goes to the host as a `replay-ask` and shows at once; the host's word comes back and stands. The host sends it again every 2 s while open. Opening, closing, skipping, pausing and the speed are shared; **each player's view is their own**.
- A race starting shuts the replay on both pages, and the next race's recording replaces the last.
- The practice and AI crewmates have nothing to do in a replay. The crewmate's own page (`bot`) never shows it.
- **The sample race** (Dev menu → Practice → Replay → Sample race, `src/sim/replay-sample.ts`) is the practice crewmate's whole race driven in the simulation in a few seconds, with a board missed on line 1 (a penalty loop) and a swerve through the slalom's posts on lap 2, so the replay can be tried without racing for 18 minutes. Opening it takes the crew to the biathlon ground first. Each page makes its own; they come out the same.
- The last race's recording lasts until the page is reloaded or the next race starts; it isn't saved.

## Cost

The replay system takes about 2 ms a frame on the headless software renderer while open (most of it the extra render), nothing while shut. It adds no draw calls to the headset's view: the replay tank and its line are drawn only into the replay picture. On the Quest the extra render of the course is the cost to watch: the headset check asks for the frame time.

## Tests

`test/replay.test.ts`: the recording's rate and playback (angles the short way round, no glide over a jump), the moments noted, each obstacle's area, a box driven through not counted, the sample race's chapters lap by lap with its two mistakes, skipping, the shared playhead's event, and where each view's camera stands. XR part one's race score board step presses Watch replay; part six's 6q' opens the sample race from the Practice tab, skips to the next mistake (box 1, through the gunsight), presses lap 2's Slalom with the ray, films each view (screenshots `artifacts/xr-replay-*.png`) and shuts it with Y. The net test's race checks open the replay from the guest's score board, pause it from the guest and seek from the host, check each keeps their own view, and close it from the host (clean and at 150 ms).

## Headset check

After the deploy (Ctrl+Shift+R to clear the cache):

1. **Dev menu → Practice → Replay → Sample race.** The view goes black if you were elsewhere while the biathlon ground loads, then the screen and panel appear in front of you after a few seconds. Say whether they sit comfortably (the screen not too high, the panel's buttons easy to reach with the ray).
2. Press **Mistake >**: it jumps to lap 1's Box 1, where a board was missed. Pick **Crew's eye**: you look through the gunsight at the boards. Say whether you can see the boards and the miss against the cross.
3. Press lap 2's **Slalom !2**. Try each view: **Chase**, **Overhead** (the yellow line through the gates), **Trackside**, **Crew's eye**. Say which views help most to see what went wrong, and whether any makes you queasy.
4. Try **Speed** up to 4x and **Obstacle >>** a few times. Say whether skipping feels quick enough.
5. Read the frame time (X on the left controller) with the replay playing in Overhead and in Trackside.
6. Race a real race (**Biathlon race → Start**, or Finish from the Dev menu after a lap) and press **Watch replay** on the score board. The replay shows your race; **Close** brings the score board back.
7. With a crewmate: one of you opens the replay; it opens for both. One pauses or skips, and the other's replay follows; each of you can pick a different view.
