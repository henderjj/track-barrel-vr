# Capture the flag: where to halt, and the countdown

John (12 December 2026): "There should be some indication of the zone where you have to wait when capturing a flag and a visible countdown."

Before this, each farm's ring was 24 low white stones 3.3 m apart (hard to see as a ring from the seat), a dropped flag had no mark round it at all, and nothing showed a take under way: the flag simply left its mast after 5 s. The rules are unchanged ([ctf.md](ctf.md)): halt (under 0.5 m/s) within 12.5 m of their mast for 3 s to take their flag (5 s until 21 December 2026, [tank-collisions.md](tank-collisions.md#scoring-back-up)); halt within 15 m of a dropped flag for 3 s to send it home (ours) or pick it up (theirs).

Nothing new floats in front of the eyes (John dislikes signs floating in the view): the zone and the countdown are drawn in the world and written on the orders board already in each seat ([crew-board.md](crew-board.md)).

## What the crew sees

**The ring.** Each farm's ring is now a continuous whitewashed kerb, 45 cm wide and 12 cm high, all the way round at 12.5 m, with eight small flags in the team's colour on 1.6 m white poles just outside it (John asked for small flags in place of the first draft's posts), so it reads as a circle from the hatch, the periscopes and across the field.

**The take, in the world.** While a tank is halted in the ring taking the flag:

- the kerb fills with the taker's colour (blue for us, red for them), piece by piece round the ring, starting from the piece nearest the taker; a full ring means the flag is taken;
- the flag comes down its mast at the same pace, from where it flies to a metre off the ground;
- if the taker moves or is knocked out, the fill empties and the flag goes back up (3 m/s).

Defenders see the same, so they can tell their flag is being taken from across the yard.

**A dropped flag** stands in a ring of twelve small flags in its colour (1 m white poles) 15 m round it, each stood on the ground where it is. While a tank halts there to pick it up or send it home, the pennant slides down its stake.

**The countdown, in the tank.** During a match the orders board (both seats) shows:

| Board | What it says |
| --- | --- |
| Objective | Capture the flag: us 1, them 0 |
| Clock | the match's time left |
| First task | what the crew's own tank is doing at a flag (below), or what to do next |
| Second task | Their flag: home, 640 m / being taken, 10 m / Baker has it, 300 m / dropped 50 m off, home in 42 s / aboard |
| Third task | Our flag: the same |

The first task, from where the crew's tank is:

| Where | First task |
| --- | --- |
| In their ring, moving | In their ring: halt to take their flag |
| In their ring, halted | Taking their flag: 3 s, stay halted (counting 3, 2, 1) |
| By their dropped flag | By their flag: halt to pick it up / Picking up their flag: 3 s, stay halted |
| By our dropped flag | By our flag: halt to send it home / Sending our flag home: 3 s, stay halted |
| An ally already at it | Baker is taking their flag |
| Carrying, in our ring with our flag away | In our ring: hold here till our flag's back |
| Carrying | Into our ring to score, 640 m |
| Disabled (a track, the transmission or the engine out; [ctf.md](ctf.md#disabled)) | Disabled, keep firing: a new tank in 26 s |
| Knocked out | Knocked out: a new tank in 12 s |
| Otherwise | Halt 3 s in their ring to take it |

When the match ends the board shows the debrief. This also closes the gap noted in [ctf.md](ctf.md) that the board had no standing score.

## Sharing

Nothing new goes over the network: each flag's `by` (who is at it) and `progress` were already in the `ctf` event. The host's page now shows its own take's progress live; the event is sent when who is at a flag changes (and every 5 s), so the guest's page runs each take on at its pace between messages (`runOnProgress`), stopping short of done until the host says the flag is taken. The board's first task is worked out on each page from the shared tank's place, so both seats read the same.

## Numbers

| | |
| --- | --- |
| Kerb | 48 straight pieces meeting at their outer corners, 0.45 m wide, 0.12 m high, middle at 12.5 m |
| Small flags | 8, on 1.6 m white poles (4.4 cm thick), each flag 0.6 by 0.4 m in the team's colour flying along the ring, 0.35 m outside the kerb |
| Fill | a cap over each kerb piece, 1.2 cm proud of its sides, from 6 cm down its sides to 2 cm over its top; turned a whole piece at a time so each cap sits on its piece |
| Flag | comes down 3.95 m, from 6.15 m to 1 m above the mast's foot (flag's foot) |
| Dropped ring | 12 small flags, 1 m poles, flags 0.4 by 0.27 m, at 15 m |
| Dropped pennant | comes down 3.05 m to 0.5 m off the ground |
| Board | redrawn every 0.25 s while a match is on, only when its words change |

## Code

- `src/sim/ctf-zone.ts` (engine-free): the marks' sizes, how far the flag is down, how much of the ring is filled, the seconds left, the guest's run-on, the crew's cue and the board's lines (`ctfBoard`).
- `src/scene-assets/ctf-flag.scene-asset.ts`: the kerb and small flags in the mast's model, the ring's fill (one mesh a farm, drawn up to the pieces done), the dropped flag's stake and pennant as two meshes, the dropped ring of small flags (one mesh a team; the system lifts each to the ground when the flag drops somewhere new).
- `src/systems/ctf-system.ts`: draws them. `window.__ctf.state().drawn` gained `flagDown`, `ringFill`, `dropRing` and `droppedDown`.
- `src/systems/crew-board-system.ts`: the match's objective, tasks and clock first in its list.
- `src/systems/units-system.ts`: the host's live progress, the guest's run-on.

Draw calls: four more meshes (two fills, two dropped rings), at most one fill and one dropped ring per team showing. About 1,300 more triangles a farm (kerb and small flags), 576 a fill, 432 a dropped ring.

## Tests

- `test/ctf-zone.test.ts`: the kerb's pieces leave no gaps; the fill and dropped ring are built a piece or flag at a time where the system expects; halting in their ring brings the flag down and fills the ring at the take's pace and driving off resets both; the countdown reads 5 to 1 for a take and 3 to 1 for a pick-up; the guest's run-on keeps pace with the host and stops short of done; the board's lines for halting, taking, aboard, holding in our ring, a dropped flag's pick-up and return, an ally at the flag, the time left and the debrief.
- `test/z-fighting.test.ts`: the mast with its kerb, small flags and fill, and the dropped flag with its ring.
- `scripts/xr-smoke-test.mjs` step 6zn: halted in their ring, the board counts the take down, the flag comes down its mast and the ring fills.
- `scripts/net-test.mjs` `ctfChecks`: while the host's tank halts in their ring, the guest's board counts the take down and their flag comes down its mast.

Pictures (rendered from the built game): project files `ctf-zone/`.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated.

1. Driver's seat. Game menu (Y) → **Missions → Team size → 3 a side**, then **Flag practice → At their flag**. Look out through the periscope (or head out): the white kerb round their mast should read as a ring with small red flags round it. Say whether you can tell where it starts from the seat.
2. Glance at the orders board (front right): "Capture the flag: us 0, them 0", the time left in the corner, "Halt 3 s in their ring to take it", their flag 20 m off.
3. Drive into the ring slowly: the board should say "In their ring: halt to take their flag". Halt: "Taking their flag: 3 s, stay halted", counting down each second. Through the periscope the ring should fill blue from beside you round, and the red flag come down the mast. Say whether the countdown is easy to follow and whether you'd want it anywhere else.
4. Halfway through, drive on a little: the fill should empty and the flag go back up; halt again and let it finish. "Flag aboard!" as before.
5. **Flag practice → Defend**: watch their tanks take our flag from a distance: the ring should fill red and our flag come down. Say whether it reads from 100 m.
6. Get knocked out carrying their flag (or watch an ally's carrier knocked out): a ring of small red flags stands round the dropped flag. Drive to it and halt: "Picking up their flag: 3 s", the pennant sliding down its stake.
7. With two players: the guest's board should count the same take down at the same pace.
