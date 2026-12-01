# Cabin and seats (F1.1)

The crew's place in the tank: the hull with the driver's seat, the turret with its basket and the gunner's seat, and the code that sits each player in their seat. It replaces the template's deck, blocks and hoop, and the thumbstick walking. The numbers live in [`src/sim/cabin.ts`](../src/sim/cabin.ts), shared by the model ([`src/scene-assets/cabin.scene-asset.ts`](../src/scene-assets/cabin.scene-asset.ts)), the seat system ([`src/systems/seat-system.ts`](../src/systems/seat-system.ts)), the crewmate's avatar, the practice crewmate and the tests.

## What players experience

- On entering VR each player is in their seat: eyes at the seat's eye point, facing the tank's front, wherever they are in their real room. Their real floor goes at the seat's floor, with the body-height offset on top, which since F1.2 puts the calibrated eyes on the eye point ([seat-choice.md](seat-choice.md)).
- The **driver** sits front left in the hull under an open hatch. The glacis slopes over their legs, as a Sherman's does, to the hood in front of their face with the vision slit 30 cm ahead of their eyes; in front of them are the tillers with the instrument box between them and the gear lever, on their left the hand throttle, on their right the periscope ([driver-station.md](driver-station.md), F1.5; [interior.md](interior.md)).
- The **gunner** sits right of the gun in the turret basket, 71 cm above the hull floor. The breech is on their left at chest height, and the gunsight's eyepiece (F1.9, [gunsight.md](gunsight.md)) is 18 cm ahead of their eyes, over the wheels: leaning in opens it.
- A player moves their head freely inside their seat. Leaning past the edge of the seat's head box, as the eyes come within 9 cm of a wall, the hood or the roof, fades the whole view to black over 4 cm; leaning back clears it ([interior.md](interior.md#johns-third-headset-check-2026-10-31)). The seat stays where calibration put it: nothing pushes the player (John's headset check, [interior.md](interior.md)). Nothing a head does moves the seat ([below](#out-of-the-seat-johns-play-test-2026-11-15)): a head far outside the box (the player stood up and walked, or leant a long way) keeps the view black, and after a second a sign over the black says to lean back or choose Back in my seat. The game menu lifts the black while it is open. Only VR starting, a change of seats, Back in my seat and the headset's own recentre place the player in the seat.
- The crewmate is drawn sitting in their seat: head and hands from their poses, legs bent on their seat's cushion.
- Game menu: **You → Swap seats** changes seats; **You → Seat → Back in my seat** puts the player back at the eye point facing forward.
- The spikes' Practice buttons still work. Riding (S2) hides the cabin while it shows its own blockout and puts the player back in their seat when it stops. Loading (S4) is in the turret since F1.10 ([loading-firing.md](loading-firing.md)). While a spike seats the player somewhere else, the seat system leaves the play space alone (`seating.away`); choosing a seat or Back in my seat ends that.

## Numbers

Hull space: hull floor at y = 0, front towards −Z, +X to the right. The tank stays at the origin (plan decision 4), so hull space is the scene's space. Turret space is the same turned about the ring's centre (hull z = 0.2) by the turret's angle, which the gunner sets since F1.8 ([turret.md](turret.md)); a seated gunner's play space turns with it.

| What | Value | Why |
| --- | --- | --- |
| Hull inside | 2.2 m wide, z −2.4 to 2.0, roof at 1.47 m (1.8 m before [crew-heights.md](crew-heights.md), 1.51 m until the head-out fit) | 20 cm over a seated driver's eyes, a Sherman's 15 to 20 cm |
| Turret ring | radius 0.92 m at z 0.2 | The basket and turret walls fit inside the hull's width |
| Turret basket floor | 0.71 m above the hull floor | Puts the gunner's eyes 20 cm over the gun's axis, so the breech is at chest height |
| Turret roof | 2.33 m | 35 cm over the gunner's eyes, as a Sherman's |
| Gun axis | 1.78 m (2.24 m over the ground, a Sherman's line of fire), breech mouth 45 cm behind the trunnions, 70 cm back from the front wall (F1.10; 1.3 m behind them before) | The mouth is 50 cm ahead of the gunner's eyes, where a seated player rams a shell |
| Driver's eye point | (−0.5, 1.27, −1.6), hull | Seated eye height (1.27 m, `body-height.ts`), 79 cm over a 48 cm cushion, as a seated 1.75 m adult's |
| Hull front | nose plate to 0.82 m at z −2.4, glacis to 1.14 m at z −1.9 (57°), hood face upright to the roof | As a Sherman's; the slit 30 cm ahead of the driver's eyes ([interior.md](interior.md)) |
| Driver's head box | 51 cm left, 50 cm right, 20 cm forward, 50 cm back | The eyes 9 cm from the left wall and the brow pad at its edges; open to the right and behind |
| Gunner's eye point | (0.4, 1.98, −0.2), turret | Right of the breech, 20 cm over the gun's axis |
| Gunner's head box | 50 cm left, 58 cm right, 16 cm forward, 50 cm back | The turret's wall 9 cm off; forward, 2 cm short of the sight's eyecup |
| Sight eyepiece | (0.32, 1.98, −0.38), turret | An 18 cm lean from the eye point ([interior.md](interior.md)); the sight opens within 9 cm |
| Head fade | from the head box's edge (9 cm off a wall, the hood or the roof), black 4 cm later | Black before the near plane (5 cm) cuts into the wall; the shell is 50 cm out, so the whole view goes black |
| Out of the seat | 30 cm past the head box (`OUT_OF_SEAT`); the sign after 1 s | Black stays; the seat is never moved by a head |
| Ground | 0.46 m under the hull floor (0.6 m before), a Sherman's 17 in ground clearance and floor plate; the drive's rolling ground since F1.4 ([tank-drive.md](tank-drive.md)) | The tracks reach it |

The models are lit by the sky's image-based light (`IBLGradient` in the scene), which only lights `MeshStandardMaterial`: every model uses it, rough and not metallic. There are no lights in the scene. Inside the tank that light is dimmed and pooled under the hatches and the dome lamps by the cabin materials' shader (`litInside`, [interior.md](interior.md)).

## Sharing

The host decides who sits where; the guest asks.

- When a crew connects, the host keeps their seat (the driver's, unless they changed it) and sends a reliable `seats` event `{ host, guest }`. The guest sits where it says.
- A guest choosing a seat sends `seat-ask` `{ seat }`. Since F1.2 the host swaps only once both players have asked ([seat-choice.md](seat-choice.md#sharing)), then sends `seats`; with two seats and two players there is no other answer.
- A host choosing a seat takes it and sends `seats`.
- Alone, the player sits where they like.
- Each page draws the crewmate's legs in the crewmate's seat. Poses go over the network in hull space as before; the seated player's feet height is their seat's floor.

When the host leaves and the guest becomes host, they keep their seat and give a rejoining player the other.

## The practice crewmate

The bot sits in the seat the player leaves free (it is a guest, so the host's `seats` event places it): head at the eye point, looking about now and then, hands resting in front of it. It moves over when the player changes seats. Driving and gunning for it come in F1.13.

## Tests

- `test/cabin.test.ts`: head boxes inside the armour, headroom, the turret transform matching Three.js, the head-box fade and its curve, seat placement, the host's seat answer.
- `test/body-height.test.ts`: a seated player's eyes land on either seat's eye point.
- `test/sight.test.ts`: the sight hangs where a seated gunner can lean into it, and their head stops short of the lens.
- `test/z-fighting.test.ts`: the hull with the turret at several angles, the ground, the S1 sight inside the turret, the loading in the turret (F1.10), the seated crew avatars (posed sitting, leaning and looking round since F1.1b, [seated-avatars.md](seated-avatars.md)).
- `npm run test:xr`: in the driver's seat on entering VR, a lean past the head box fading the view and leaning back clearing it, a head out of the seat staying black with the seat put and the sign up, the menu lifting the black and Back in my seat, the headset's recentre (a reference space `reset`) reseating, the menu changing to the gunner's seat (closing itself), an open menu following the player to the other seat, Swap seats closing the menu, the S1 sight from the gunner's seat, back in the seat after riding. Screenshots: `artifacts/xr-driver-seat.png`, `xr-gunner-seat.png`.
- `npm run test:net` (`ONLY_SEATS=1`, or `=lag`, for just this): the host in the driver's seat and the guest in the gunner's, the guest's ask swapping both, legs drawn in the crewmate's seat, on a clean link, after a rejoin and at 150 ms RTT; the practice crewmate in the free seat, moving over when the player changes seats.

`window.__seats` gives `mine`, `crew`, `ask(seat)`, `reseat()`, `recentre()` (fires the reference space's `reset`, as a headset does), `eye(seat)`, `head()`, `outSign` (the sign's words while it is up) and `fixes` (how often the view faded at the walls and the roof, the head left the seat, the player was seated, and the headset recentred).

## Headset check

On a Quest 3, with a second headset or the practice crewmate:

1. Enter VR alone. You are in the driver's seat facing the vision slit, with the hatch open above. Your eyes are at a natural seated height, and the space in front of you is clear.
2. Lean forward towards the slit, then left. Just before your eyes reach the brow pad or the side wall the whole view fades to black; lean back and it clears, your seat where it was.
3. Stand up and take a step. The view stays black and, after a second, a sign says to lean back or choose Back in my seat. Step back and it clears with the seat where it was; or open the game menu (the black lifts) and choose You → Back in my seat.
4. Game menu → You → Swap seats (to the gunner's seat). You are in the turret right of the gun, with the breech on your left at chest height.
5. Lean forward into the sight. It opens before the view starts to fade, and the fade begins 2 cm short of the eyecup.
6. Look round the turret and down into the hull: no flickering faces, no gaps to see through, and every surface is lit, not black.
7. Game menu → You → Back in my seat: you face forward at the eye point again.
8. With a crewmate (or `?bot=1` on a PC page), the crewmate sits in the other seat with its legs on the cushion, and swaps when either of you changes seats from the menu.
9. Perf HUD (X): frames stay within budget at 72 Hz in both seats.

## Out of the seat (John's play-test, 2026-11-15)

John, on a Quest in stationary boundary mode: leaning far in some directions made the view jump to a new place, and leaning again jumped it back; the fade to black worked, but it shouldn't shift the view. The cause was the seat system's reseat: a head more than 30 cm past the head box (46 cm ahead of the gunner's eye point, 50 cm ahead of the driver's) that stayed there two seconds, or got there in a one-frame jump of over 20 cm, put the player back in the seat where their head was. A long lean, or a tracking hiccup at the stationary boundary's edge, did both. The view went black, then cleared with the seat moved under the lean; leaning back out of the new box did it again.

Now a head never moves the seat:

- Past the head box's edge the view fades to black as before. More than 30 cm past it (`OUT_OF_SEAT`) the view stays black however long the head is out there, and after a second (`OUT_OF_SEAT_SIGN_AFTER`) a sign over the black says: lean back to your seat, or open the game menu (Y): You, Back in my seat.
- The game menu lifts the black while it is open, so its buttons can be seen.
- The play space is placed only when VR starts, on a change of seats, by Back in my seat (and the spikes and calibration that ask for it), and when the headset itself says its origin moved: the reference space's `reset` event, which a Quest sends when the player holds the Meta button to recentre. The page logs `[Seat] the headset recentred` when that happens.

### Headset check

1. Quest in stationary boundary mode, either seat. Lean as far as you can forwards, left, right and back, several times, holding each lean for a few seconds. The view may fade to black; it must never come back shifted. Sitting up always clears it with the cabin where it was.
2. Stand up and step a metre to the side. The view stays black, and a sign says to lean back or use the menu. Step back: the view clears, seat unchanged.
3. Step aside again, press Y: the menu shows over the cabin; choose You → Back in my seat. You are sat down facing forward where you stand.
4. Hold the Meta button to recentre. You are sat back in the seat facing forward. If nothing happens, say so: the browser may not send the recentre to the page, and Back in my seat does the same.

## Changing seats from the menu (John's play-test, 2026-12-01)

John: back in the driver's seat after a turn as gunner, the right trigger (the accelerator) did nothing until he chose Back in my seat. The cause was the menu, not the seat: You → Swap seats and Practice → Sit in moved the player but left the game menu open, standing where they had been in the other seat, out of sight or nearly. The driver's accelerator ignores the trigger while the menu is open (so pointing at it doesn't drive the tank), and Back in my seat worked because it closes the menu.

Now:

- Swap seats (and Sit in, until the Practice tab was slimmed the same day, [menu-pointer.md](menu-pointer.md)) close the menu when they move the player at once (alone, or agreeing to the crewmate's ask), as Back in my seat and the Practice shortcuts do. An ask still waiting for the crewmate leaves it open, its button saying Asked...
- Whenever the player is sat down afresh with the menu still open (the crewmate's swap going through, a recentre, a shortcut that keeps the menu open), the menu moves with them, in front of their eyes (`seating.placements`, read after SeatSystem has moved the play space).
- Changing to the driver's seat in Stick shift or Clutch still puts the gear lever in neutral (the empty seat ran on the automatic box): pick a gear before pulling away.

### Headset check

1. Alone, Stick shift. Drive a little, then game menu → You → Swap seats: you are in the gunner's seat and the menu has closed.
2. Game menu → You → Swap seats again: back in the driver's seat, menu closed. Take both tillers, pick 2nd, and the right trigger pulls away at once.

