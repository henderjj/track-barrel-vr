# Opening and shutting the hatches from inside (part of F2.1)

John asked (2026-12-01) for controls on the hatches so the crew can open and shut them in VR: "Closing might be tricky if you have to reach too high, so go for practicality over realism if needed." Until now the lids were set from the game menu's Sound and view → Open hatches, each player's own view, and the driver's opened by itself when their seat went up into the convoy position ([convoy-seat.md](convoy-seat.md)).

The numbers live in [`src/sim/hatches.ts`](../src/sim/hatches.ts), the latch's base and handle in [`src/scene-assets/hatch.scene-asset.ts`](../src/scene-assets/hatch.scene-asset.ts), the lids in [`src/scene-assets/cabin.scene-asset.ts`](../src/scene-assets/cabin.scene-asset.ts) and the system in [`src/systems/hatch-system.ts`](../src/systems/hatch-system.ts).

## Why a latch, not the lid's own handle

A Sherman's crew pushed a hatch open by a handle on the lid's underside and pulled it shut by the same handle. Once the lid has swung open that handle is out of reach altogether, above the roof, so from a chair it is no good for shutting a hatch. Each hatch gets a **hatch latch** on the roof just outside its rim: a short handle with a round knob that turns flat under the roof, working the lid through a mechanism the game doesn't draw. It is the game's way of keeping the handle in reach both ways, like the convoy grips on the tillers. A Sherman had nothing like it.

The first version (2026-12-01) was a lever hanging from each rim beside the head, pushed up to open and pulled down to shut. John asked instead for "a smaller handle that moves parallel to the roof ... more like moving a latch with a mechanism that then opens the hatch". He said high up is fine as long as a seated hand reaches it. Of three mock-ups (a slide, a turn latch, a ring round the rim) he chose the turn latch, turning outside the hatch, with a short round knob a little flatter than a ball, in the other levers' colours, flush with the turret roof, and taken from further off than other handles.

## What players experience

- **Where it is.** Each latch stands on a round ivory plate on the roof just outside the hatch's rim at its front left: a steel boss, a 14 cm steel arm, and a short black knob hanging under the arm's end. The driver's knob is about 35 cm to the left of the eyes and 10 cm over them. The gunner's is about 33 cm left, over the gun, and 25 cm over the eyes, as their roof is higher. It is not on the gunner's right because the map case hangs there beside the eyes.
- **Opening.** Take the knob and turn the arm a quarter turn out, away from the hatch: the knob travels about 20 cm forward. Half way it ticks in the hand and the lid starts to swing over 0.8 s: the driver's lifts and swings aside round its post to lie beside the hole, the gunner's tips up on its hinge to stand behind it. The daylight comes in once the lid is half open.
- **Shutting.** Turn the arm back until it lies along the rim pointing back. Half way it ticks and the lid swings shut.
- **Letting go.** Let go anywhere and the latch settles into the notch of its hatch as it now stands. Along the rim means shut; turned out means open.
- **Reaching it.** A hand takes the knob from up to 15 cm away, more than the cabin's other handles (10 cm), so a seated hand reaching up needn't land on it exactly.
- **The game menu** still sets both at once (Sound and view → Open hatches: Both, Driver's, Gunner's, None) and now shows the hatches as they stand, however they were moved. The menu's choice is also how they start next time.
- **Head out.** Raising the driver's seat into the convoy position opens their hatch, as before. It now stays open when the seat comes down again, for the driver to shut with the latch ("Lower seat ... Close hatch", FM 17-67). While the seat is up the hatch can't be shut: the latch turns back to open when let go. From the raised seat the knob is down by the left shoulder, 17 cm under the eyes.
- **Your crewmate's hatch.** Each player works the latch over their own seat. The other latch is drawn and turns as the crewmate works it, but only the seat's own player can take it. The menu sets both.

## Numbers

Hull space for the driver's latch, turret space for the gunner's (as in [cabin.md](cabin.md)). Forward is −z.

| What | Value | Why |
| --- | --- | --- |
| Where | 5 cm outside the hatch's rim at its front left, 135° round from the right (`LATCH.out`, `LATCH.at`) | Clear of the periscope ahead and the hole; the knob turns outside the hatch, as John asked |
| Arm | 14 cm, boss to knob (`LATCH.arm`) | Long enough to turn by, short enough to stay beside the head |
| Knob | 4.2 cm across, 75% as tall (`LATCH.knob`, `knobFlat`), its middle 6.7 cm under the roof (`KNOB_DROP`) | A short round knob, a little flatter than a ball (John) |
| Shut | 0°: the arm along the rim, pointing back (`HATCH_SHUT`) | Tidy against the rim |
| Open | 90°: a quarter turn out from the hatch (`HATCH_OPEN`) | The knob moves 20 cm forward, easy to see either way |
| Half way | 45° (`HATCH_MIDDLE`): the latch asks for the other state and ticks | One clear point where it changes |
| Grab | 15 cm (`LATCH.reach`) | Overhead, so more forgiving than the kit's 10 cm (John: "be generous with the grip distance") |
| Settling | 10/s to the notch (`LATCH_SETTLE`) | About 0.3 s. There's no spring, so it shows the hatch's state whoever moved it |
| Driver's knob | 35 cm left of the eyes and 10 cm over them; 3 cm ahead shut, 22 cm ahead open | Driver's roof is 20 cm over the eyes |
| Gunner's knob | 33 cm left of the eyes and 25 cm over them; 3 cm ahead shut, 22 cm ahead open | Their roof is 35 cm over the eyes. No drop plate (John), clear of the breech at every elevation and in recoil |
| Lid swing | 0.8 s, eased (`LID_SWING_TIME`) | Seen to move, quick enough not to wait for |
| Driver's lid | swings 141° round its post, behind it, the short way (`DRIVER_LID_SWING`) | It opens aside as before (`LID_ASIDE`), so nothing is in front of a head-out driver's face |
| Gunner's lid | tips 90° on a hinge 3 cm behind the hole (`GUNNER_LID_HINGE`) | Stands up behind the hole, where it stood before |

The latch is the mechanism kit's `Lever` stood on its side (`HATCH_LATCH`, `LATCH_AXES`): its turning axis upright through the boss, its frame's origin on that axis at the knob's height, so the kit's handle is the knob.

## Sharing

The hatches are the crew's, so both pages must agree, and the **host decides**, as for the seats ([cabin.md](cabin.md)). The host's page keeps the hatches as wanted and sends `hatches` {driver, gunner} on any change, when the crewmate joins and every 2 s while in a crew, so a crewmate who joins late or missed one still sees them. A guest's latch or menu shows its own wish at once and asks with `hatch-ask` {hatch, open}; it keeps its own word on that hatch for 1 s, so a repeat the host sent before the ask arrived doesn't flick it back. The host refuses to shut the driver's hatch while their seat is up. Each page swings the lids itself, so both see them move. Nothing goes in the packets: each latch is only ever moved by its own seat's player, and the other page settles its copy into the notch of the hatch as told.

There is no HoldKind for the latches. Holds go four bits a hand in the pose packet, and all fifteen kinds are taken (the map case took the last, F2.10). So the latches are `LocalControl`s, as the seat lever is, and the crewmate sees the hand at the latch rather than closed round it. Both events are the crew's own, never dropped on a map switch (`MAP_EVENTS`).

## The practice crewmate

It leaves the hatches alone. As driver it stays seat down (as in [convoy-seat.md](convoy-seat.md)); a player on the other page sees its latch and lid follow the menu.

## Departures

- **The latch** is a game's aid: a real crewman worked the lid by its own handle overhead (above).
- **The driver's hatch stays open after the seat comes down**, until the latch shuts it. Before, the lid went back to the menu's setting.

## Tests

- `test/hatches.test.ts` covers:
  - where the knobs are: above and to the left of each crewman's eyes, at most 30 cm up, within a seated reach, and in the raised driver's reach;
  - the latches on the roof outside each hatch, never over the hole as they turn;
  - the gunner's latch clear of the map case and the breech;
  - half way asking for the other state, and a latch let go settling into its notch;
  - the kit's lever stood on its side matching the knob at every angle;
  - a hand turning the knob from shut to open, taken from 12 cm away;
  - the lids' swing;
  - the menu's choice both ways, the events read, and the driver's hatch kept open head out.
- `test/body-height.test.ts`: both knobs in reach from a chair, shut and open, the driver's seat down and raised.
- `test/z-fighting.test.ts`: each latch on its base shut, half way and open, its lid swung to match, the turret turned.
- `npm run test:xr`, step 6e‴ (part 3, after the convoy seat):
  - the driver's hatch, left open by the convoy seat, shut by turning its latch back and opened by turning it out;
  - the lid and the daylight following, and the latch left in its notch;
  - the hatch kept open with the seat raised;
  - the gunner's latch opening and shutting theirs.
  - Screenshots: `artifacts/xr-hatch-driver.png`, `artifacts/xr-hatch-gunner.png`.
- `npm run test:net` (`ONLY_SEATS=1`), after the convoy seat:
  - the driver's hatch open on both pages;
  - the driver's latch shutting theirs and the gunner's opening theirs, both pages agreeing on the lids and the daylight;
  - the guest's menu opening both and shutting both.

`window.__hatches` gives:
- `state()`: wanted, open, each lid's openness, each latch's angle as moved and as drawn, held, the menu's choice, and the events counted;
- `set(hatch, open)`: as the latch does;
- `latch(hatch, deg?)`: the knob's middle in scene space, for the tests' hands.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated.

1. Enter VR alone in the driver's seat. Look up and to the left: a small latch with a round black knob stands on the roof just outside the hatch's rim. Say whether it is easy to see and to reach.
2. Take the knob and turn the arm out, away from the hatch, a quarter turn. Half way you should feel a tick and see the lid swing aside over your head and the daylight come in. Let go: the latch stays turned out.
3. Turn it back along the rim: a tick, the lid swings shut and the cabin goes dim. Let go: the latch lies along the rim.
4. Raise your seat with the seat lever by your right thigh. You come up with the hatch open. Try to turn the latch back from up there (it is by your left shoulder): it should turn back out when let go, the hatch staying open. Lower the seat; the hatch is still open. Shut it with the latch.
5. Game menu (Y) → Sound and view → Open hatches → **Both**: both lids swing open and the row shows Both. Shut yours with the latch: the row shows Gunner's.
6. Sit in the gunner's seat (Crew tab). Your latch is up on your left, over the gun, at the front of your hatch. Open and shut your hatch with it, and check the knob is easy to take.
7. With a second headset (or `?bot=1` on a PC page), each player's latch moves their own hatch on both headsets, and the other player's latch is seen to turn.

Report: whether the knobs are where the hands find them, whether turning out to open and back to shut feels right, and whether the lids' swing looks right from inside and from the other seat.
