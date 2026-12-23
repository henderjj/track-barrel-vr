# The biathlon on its own ground (F5.18)

F5.13 moved the biathlon course onto a map of its own unchanged; this lays it out afresh for the room it has there. John saw three layouts on 2026-12-21 (a sketch page, not game code) and picked **A, one country loop**: a stadium where the race starts, shoots and finishes, and one long loop out into the country with every obstacle on it.

![Top-down map of the biathlon ground: the loop north of a stadium straight, the lanes running south to the boards](images/world-map-biathlon.png)

## What the players see

- **The stadium.** The loop's south side is a straight driven east: the mud and its walled bypass, both firing boxes, the penalty loop and the finish arch, all within the last 300 m of a lap. The start parks the tank 10 m short of the finish line, facing east.
- **The lanes at 3 o'clock.** Halted in a box, the boards are to the right, at 3 o'clock, down two flat lanes running south over open ground that nothing else uses (line 1 at 182°, line 2 at 178°, so they fan apart). The race still stands line 1's boards at 350 to 450 m and line 2's at 450 to 550 m. Every track (course, penalty loop, bypass) lies north of the straight, so no shell flies over one, and the turret turns a quarter turn right to shoot.
- **The penalty loop** is a tight oval on the infield side (north, the driver's left) between the boxes and the finish: leave the straight, round the oval, come back onto it 20 m short of where you left. Its sign and chevrons now point left.
- **The country loop**, 1,244 m, driven anticlockwise. In a lap's order:
  1. **Long Hill** up the east side: 12 m high, a long south slope that 3rd gear holds its speed up, with a short brow near the top (11.75°) that 3rd only carries on its momentum (John, 22 December 2026; [biathlon-driving.md](biathlon-driving.md)), a gate on the crest, then a shorter, steeper run down (about 16°) into the north-east corner.
  2. **The woods lane**: the north side runs through a wood for about 150 m, trees close on both sides.
  3. **The slalom**: four gates of two posts, red and blue, beyond the wood.
  4. The tight north-west corner (20 m, as before: taken fast it throws a track).
  5. **The ford** down the west side: a brook winding across the map's west side, level and square to the track where the course crosses. A gate past it.
  6. **The treadway bridge** over the ditch, further down the west side, with its gate at the far end.
  7. The tight south-west corner, then **the mud** on the way into the stadium, with the walled gravel bypass round it on the infield side.
- Round it: rolling ground with rocks, walls and a few houses, a copse on the brook's bank, and the woods round the map's edge as before.

## Numbers

| | |
| --- | --- |
| Loop | x −256 to 120, z −272 to 0 (rounded rectangle, 40 m corners east, 20 m west), 1,244.5 m |
| Finish line | x 47 on the straight; start 10 m short of it |
| Firing boxes | x −36 and −18 on the straight, 12 m along it, 8 m across |
| Penalty loop | leaves at x 27, back at x 7, radius 18 m, 153 m round (133 m its own) |
| Gates | 10: finish, 80 m, hill crest, 300 m, woods lane, 610 m, past the ford, past the bridge, 940 m, past the mud; 80 to 170 m apart |
| Long Hill | crest z −144, 12 m, south slope 96 m (3°, 7°, 8°, 8°, 11.75°, 6° foot to crest), north slope 64 m |
| Brook | z −208 ± 16 m wound by its bends, 0.9 m bed, water about 0.5 m deep at the ford |
| Ditch | z −112, bridge 38 m at x −256 |
| Mud | x −158 to −134; bypass x −196 to −96, 56 m into the infield |
| Barrier walls | from the mud's middle north to z −160 and south to z 88, capped there, so cutting round the mud is far slower than going through it |
| Woods lane | z −272 at x −16, cut 13 m either side of the middle line |
| Lanes | from each box, 580 m long, flat 16 m either side |

The ground's triangle count stays under the 130k budget (`test/maps.test.ts`).

## Medal times

The crewmate's runs set them, as before (`test/biathlon.test.ts`, at its 20 km/h with a round every 8 s): **17:29 clean and 19:49 with three penalty loops** (it was 13:00 and 15:20 on the old 817 m loop). Gold is under the crewmate's clean run, silver is its clean run, bronze allows about three loops:

| Medal | Before | Now |
| --- | --- | --- |
| Gold | 12:30 | 17:00 |
| Silver | 13:30 | 18:00 |
| Bronze | 15:45 | 20:15 |

To be tuned from John's first races.

## Sharing, the crewmate and the network

Nothing new goes over the network: the course's numbers are the same on both pages, and the `course` and `run` events are as they were. The practice crewmate drives the new loop (its slow stretches moved with the obstacles: the hill's run down, both tight corners, the ford, the bridge, the mud) and halts in each box. Practice → Biathlon (Course, Line 1, Line 2), Practice → Obstacles and Biathlon race → Start all work as before, at the new places.

Fixed on the way: the crewmate's way-finding on the training area still kept the old course's mud as a no-go patch, where there has been no mud since F5.13 (`src/sim/nav-path.ts` now asks whether the map has the course).

## The driver watching the boards

John (2026-12-22): the driver couldn't see the boards, because the view from the periscope was blocked. Turned to 3 o'clock, the driver's periscope looks across the hull roof, and the assistant driver's periscope head stood about 90 cm to its right with its top over the window: its body and hood filled the middle of the picture, just where the boards are. No one rides in the assistant driver's seat, so that head is now drawn lowered into its rotor, as the driver's is for the convoy position, with only 1 cm of its top over the rotor's collar. The driver's line of sight to the boards passes about 0.7° over it, so the boards stand in the middle of the view and the driver can watch them fall as the gunner shoots. `test/periscope.test.ts` keeps that line clear.

## Tests

`test/biathlon-map.test.ts` checks the layout (the obstacles in a lap's order, the hill's slopes, the brook's bends and the ford's depth, the woods lane) and fingerprints the ground, track and fixtures as laid out, so a later change that moves them by accident fails there. `test/course.test.ts`, `going.test.ts`, `crew-bot.test.ts`, `biathlon.test.ts`, `course-signs.test.ts` and `navigator.test.ts` were moved onto the new layout; `test/map-hash.test.ts` records which of the training map's hashes F5.18 moved (the course's numbers and the crewmate's routes, and its way-finding grid). XR steps 6q (part six), 6r (part one) and 6x (part four) and the net test's course and race checks use the new start and boxes.

## Headset check

After the deploy (Ctrl+Shift+R to clear the cache), solo, with the crewmate's page for steps 6 and 7:

1. **Practice → Biathlon → Course.** The view goes black while the biathlon ground loads, then you sit in the driver's seat in the stadium, facing east along the straight with the finish arch 10 m ahead and the penalty loop just behind you on the left. Say how the stadium reads.
2. Drive a lap. Long Hill: say whether 3rd flat out (carrying over the brow) or 3rd and a change down near the top feels right going up, and whether the run down into the corner feels steep enough to need the brakes.
3. Through the woods lane and the slalom: say whether the trees close in enough to feel like a lane, and whether you see the slalom's posts in time after the wood.
4. Down the west side: the ford (under 8 km/h), then the bridge. Say whether the brook looks natural winding away to the west, and whether the ford reads as a crossing.
5. Into the stadium: the mud or the bypass, then past the boxes. Say whether a lap of about 1.2 km feels the right length, and what your lap time was (the menu's Biathlon line).
6. **Practice → Biathlon → Line 1.** You sit in the gunner's seat, halted in box 1. Turn the turret right to 3 o'clock: the three boards stand down a flat lane with nothing behind or in front of them. Shoot them. Say whether turning a quarter turn to shoot feels better or worse than 1 o'clock did.
7. **Biathlon race → Start** with the crewmate. Race it through: two halts, any penalty loops (the sign points left into the loop now), and the finish. Say your time and medal (gold 17:00, silver 18:00, bronze 20:15).
8. Read the frame time (X on the left controller) on the hill's crest looking back over the stadium, and in the woods lane.
9. **Biathlon race → Start** again, with you in the driver's seat and the crewmate gunning. At the first halt turn your periscope a quarter turn right (3 o'clock): the three boards stand in the middle of the view, over the assistant driver's periscope head, now lowered into the roof. Watch them as the crewmate shoots. Say whether you can tell a hit from a miss at 400 m.
