# Opening and shutting the hatches from inside (part of F2.1)

John asked (2026-12-01) for controls on the hatches so the crew can open and shut them in VR: "Closing might be tricky if you have to reach too high, so go for practicality over realism if needed." Until now the lids were set from the game menu's Sound and view → Open hatches, each player's own view, and the driver's opened by itself when their seat went up into the convoy position ([convoy-seat.md](convoy-seat.md)).

The numbers live in [`src/sim/hatches.ts`](../src/sim/hatches.ts), the lever's bracket in [`src/scene-assets/hatch.scene-asset.ts`](../src/scene-assets/hatch.scene-asset.ts), the lids in [`src/scene-assets/cabin.scene-asset.ts`](../src/scene-assets/cabin.scene-asset.ts) and the system in [`src/systems/hatch-system.ts`](../src/systems/hatch-system.ts).

## Why a lever, not the lid's own handle

A Sherman's crew pushed a hatch open by a handle on the lid's underside and pulled it shut by the same handle. The driver's roof is 20 cm over their eyes and the gunner's 35 cm ([crew-heights.md](crew-heights.md)), so the handle shut is a reach straight up over the head, and once the lid has swung open it is out of reach altogether, above the roof. From a chair that is no good to shut a hatch with. So each hatch gets a **hatch lever** hanging from its rim beside the crewman's head, with its handle about level with the eyes: the game's way of keeping the handle in reach both ways, like the convoy grips on the tillers. A Sherman had nothing like it.

## What players experience

- **Where it is.** The driver's lever hangs from the hull roof just left of their hatch, its black handle 36 cm to the left of the eyes, a little under eye height. The gunner's hangs from the collar round their hatch, on its left over the gun, 32 cm left of the eyes, about at eye height (not on their right: the map case hangs there beside the eyes). Each hangs on a bracket with a pin through it, like the other levers in the cabin.
- **Opening.** Take the handle and push it up and forward (it swings about 45°, the handle travelling about 18 cm, to a few cm over the eyes). Half way it ticks in the hand and the lid starts to swing: the driver's lifts and swings aside round its post to lie beside the hole, the gunner's tips up on its hinge to stand behind it, over 0.8 s. The daylight comes in through the hole once the lid is half open.
- **Shutting.** Pull the handle down and back. Half way it ticks and the lid swings shut.
- **Let go anywhere**, the lever settles into the notch of its hatch as it now stands, so it always shows whether the hatch is open: up and forward, open; hanging nearly straight down, shut.
- **The game menu** still sets both at once (Sound and view → Open hatches: Both, Driver's, Gunner's, None) and now shows the hatches as they stand, however they were moved. The menu's choice is also how they start next time.
- **Head out.** Raising the driver's seat into the convoy position opens their hatch, as before; it now stays open when the seat comes down again, for the driver to shut with the lever ("Lower seat ... Close hatch", FM 17-67). While the seat is up the hatch can't be shut: the lever springs back to open when let go. The lever is in reach from the raised seat too, 22 to 34 cm under the raised eyes.
- **Your crewmate's hatch.** Each player works the lever over their own seat. The other lever is drawn and moves as the crewmate works it, but only the seat's own player can take it. The menu sets both.

## Numbers

Hull space for the driver's lever, turret space for the gunner's (as in [cabin.md](cabin.md)).

| What | Value | Why |
| --- | --- | --- |
| Lever | 26 cm pivot to handle end, 8 cm rubber handle (`HATCH_LEVER`) | A kit lever like the others; long enough for a clear swing, short enough to stay beside the head |
| Shut | 15° forward of straight down (`HATCH_SHUT`) | Hangs beside the head, out of the face |
| Open | 60° (`HATCH_OPEN`) | Up and forward: the push that opens a hatch |
| Half way | 37.5° (`HATCH_MIDDLE`): the lever asks for the other state and ticks | One clear point where it changes |
| Settling | 10/s to the notch (`LEVER_SETTLE`) | About 0.3 s; no spring, so it shows the hatch whoever moved it |
| Driver's pivot | (−0.86, 1.44, −1.45): 6 cm left of the hatch's rim, 3 cm under the roof | Handle 36 cm left of the eyes, 4 cm under them shut to 6 cm over open, 9 cm behind them to 4 cm ahead |
| Gunner's pivot | (0.08, 2.18, −0.06): on the hatch's collar at its left, over the gun, on a 14 cm hanger | Their roof is 35 cm over the eyes; the map case is on their right. Handle 32 cm left of the eyes, clear of the breech at every elevation and recoil, 1 cm under them shut to 9 cm over open, 8 cm behind to 5 cm ahead |
| Lid swing | 0.8 s, eased (`LID_SWING_TIME`) | Seen to move, quick enough not to wait for |
| Driver's lid | swings 141° round its post, behind it, the short way (`DRIVER_LID_SWING`) | It opens aside as before (`LID_ASIDE`), so nothing is in front of a head-out driver's face |
| Gunner's lid | tips 90° on a hinge 3 cm behind the hole (`GUNNER_LID_HINGE`) | Stands up behind the hole, where it stood before |

## Sharing

The hatches are the crew's, so both pages must agree, and the **host decides**, as for the seats ([cabin.md](cabin.md)). The host's page keeps the hatches as wanted and sends `hatches` {driver, gunner} on any change, when the crewmate joins and every 2 s while in a crew, so a crewmate who joins late or missed one still sees them. A guest's lever or menu shows its own wish at once and asks with `hatch-ask` {hatch, open}; it keeps its own word on that hatch for 1 s, so a repeat the host sent before the ask arrived doesn't flick it back. The host refuses to shut the driver's hatch while their seat is up. Each page swings the lids itself, so both see them move. Nothing goes in the packets: the levers are only ever moved by their own seat's player, and the other page settles its copy into the notch of the hatch as told.

There is no HoldKind for the levers: holds go four bits a hand in the pose packet and all fifteen kinds are taken (the map case took the last, F2.10). They are `LocalControl`s, as the seat lever is, so the crewmate sees the hand at the lever rather than closed round it. Both events are the crew's own, never dropped on a map switch (`MAP_EVENTS`).

## The practice crewmate

It leaves the hatches alone. As driver it stays seat down (as in [convoy-seat.md](convoy-seat.md)); a player on the other page sees its lever and lid follow the menu.

## Departures

- **The lever** is a game's aid: a real crewman worked the lid by its own handle overhead (above).
- **The driver's hatch stays open after the seat comes down**, until the lever shuts it. Before, the lid went back to the menu's setting.

## Tests

- `test/hatches.test.ts`: the handles beside each head, a hand's span out to the left, the gunner's clear of the map case and the breech, from a little under the eyes to a little over, and in the raised driver's reach; the levers under their roofs; half way asks for the other state; letting go settles into the notch; a hand pushing the kit's hanging lever from shut to open; the lids' swing taking the driver's lid from aside to over the hole and the gunner's from upright to flat over it; the menu's choice both ways; the events read; the driver's hatch kept open head out.
- `test/body-height.test.ts`: both levers in reach from a chair, shut and open, the driver's seat down and raised.
- `test/z-fighting.test.ts`: each lever on its bracket shut, half way and open, its lid swung to match, the turret turned.
- `npm run test:xr`, step 6e‴ (part 3, after the convoy seat): the driver's hatch, left open by the convoy seat, shut by pulling its lever down and opened by pushing it up, the lid and the daylight following and the lever left in its notch; the hatch kept open with the seat raised; the gunner's lever opening and shutting theirs. Screenshots: `artifacts/xr-hatch-driver.png`, `artifacts/xr-hatch-gunner.png`.
- `npm run test:net` (`ONLY_SEATS=1`): after the convoy seat, the driver's hatch open on both pages; the driver's lever shutting theirs and the gunner's opening theirs, both pages agreeing on the lids and the daylight; the guest's menu opening both and shutting both.

`window.__hatches` gives `state()` (wanted, open, each lid's openness, each lever's angle as moved and as drawn, held, the menu's choice, events counted), `set(hatch, open)` (as the lever does) and `lever(hatch, deg?)` (the handle's middle, scene space, for the tests' hands).

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated.

1. Enter VR alone in the driver's seat. Look left: a lever hangs from the roof beside your head, by the hatch's rim. Say whether it is easy to see and to reach.
2. Take its handle and push it up and forward. Half way you should feel a tick and see the lid swing aside over your head and the daylight come in. Let go: the lever stays up.
3. Pull it down and back: a tick, the lid swings shut and the cabin goes dim. Let go: the lever hangs down.
4. Game menu (Y) → **Practice → Drive the tank → Head out**: you come up with the hatch open. Try to pull the lever down from up there (it is down by your left hand): it should spring back, the hatch staying open. Head out again to come down; the hatch is still open. Shut it with the lever.
5. Game menu → Sound and view → Open hatches → **Both**: both lids swing open and the row shows Both. Shut yours with the lever: the row shows Gunner's.
6. Sit in the gunner's seat (Crew tab). Your lever hangs on your left, over the gun, from the collar round your hatch. Check it is clear of the sight and the breech as the gun elevates. Open and shut your hatch with it.
7. With a second headset (or `?bot=1` on a PC page), each player's lever moves their own hatch on both headsets, and the other player's lever is seen to move.

Report: whether the levers are where the hands find them, whether pushing up to open and pulling down to shut feels right, and whether the lids' swing looks right from inside and from the other seat.
