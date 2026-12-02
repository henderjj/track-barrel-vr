# Sides and allied tanks (F5.19)

The first step of [ctf-plan.md](ctf-plan.md): the crew no longer fights alone. Every unit now has a side, AI tanks on the crew's side follow the crew's tank in a troop, and every unit spots and fires at the other side, the allies at the battery's guns and tanks and the battery's guns and tanks back at the allies. This is the ground F5.20 (behaviour trees and a team brain) and F5.22 (capture the flag) build on.

![The troop following the crew up the lane, seen from behind](images/allied-tanks/troop-from-behind.png)

## What players experience

- **Battle → Advance with a troop** has three buttons. **Start** begins the combat scenario (F3.10's Advance to contact) with two allied Shermans, Baker and Charlie, behind and either side of the crew's tank. **Contact** does the same but starts the crew at 80 m up the lane, near where gun A opens fire, so the troop is in a fight within a minute. **Stop** ends it and the allies go.
- The allies are Shermans like the crew's own, in olive drab with a white star on each side of the hull and turret, so they read as friends at a glance next to the enemy's dark-yellow box-turreted tanks. Knocked out, an ally is a scorched wreck with its turret knocked askew.
- They follow in a loose wedge: Baker 30 m back on the left, Charlie 30 m back on the right (a third, Dog, would sit 55 m back in the middle). They steer round houses, walls, rocks and water, keep 25 m apart and slow on turns.
- When an ally spots an enemy it halts, traverses its turret onto it and fires: a muzzle flash, a tracer, and a burst of dirt or a hit on the target. A knocked-out enemy's note on the board names who did it ("Gun A knocked out by Baker"). If the crew drives on more than 100 m from it, it breaks off and drives on to keep up.
- The enemy fights back. A gun or tank that sees an ally and is not already firing at the crew lays on it, and the enemy tank halts to fight it. An ally hit through its armour is knocked out ("Baker knocked out by Gun B"); a hit on its running gear breaks a track and it stops where it is but keeps firing.
- **Battle → Allies' skill** sets how good the allies are: Green, Regular or Veteran.
- The briefing names the troop ("Baker and Charlie follow you. Guns dug in on the left, tanks behind them") and the debrief adds the troop's score ("Troop: 2 knocked out, 0 of 2 lost"). The status line under the buttons reads "Baker, Charlie. 2 of 2 in action, 1 enemies knocked out by the troop. Regular crews".

![Baker close up](images/allied-tanks/baker-close.png)

## The numbers

All in `ALLY` and `SKILL` in `src/sim/units.ts`.

| What | Value |
| --- | --- |
| Top speed, speeding up, braking | 7 m/s (25 km/h), 1 m/s², 2 m/s² |
| Turning | 25°/s; more than 0.9 rad off its way it slows to 2 m/s to turn |
| Wedge places (right, back) | Baker (−30, 25), Charlie (30, 25), Dog (0, 55) m |
| Keeps apart from the others and the crew | 25 m |
| Looks ahead for houses, walls, rocks, water | 2.5, 5, 10, 15 and 20 m ahead, four times a second; never closer than 2.2 m to one |
| Spots enemies | to 600 m, eye 2.9 m up (the commander head out), through the same smoke, ground and obstacle tests as the battery |
| First shot after spotting, between shots, loses a target after | 7 s, 8 s, 4 s out of sight |
| Turret traverse, laid when within | 0.5 rad/s, 0.03 rad |
| Breaks off a fight to keep up beyond | 100 m from its place |
| Enemy tank front turns an ally's shell | from beyond 400 m, half the time, within 35° of its nose |
| Skill: spotting, aim spread, reactions | Green 0.7×, 1.3×, 1.3×; Regular 1×; Veteran 1.4×, 0.75×, 0.8× |

How a shot between AI units is decided: it is a die roll, not a flying shell. The shooter's spread (the battery's `shotSpread`, scaled by skill) is rolled at the target's size seen from the shooter. An ally's hit on a gun or lorry knocks it out; on an enemy tank it bounces off the front from long range as above, otherwise knocks it out. An enemy's hit on an ally goes through the crew's own Sherman damage model (`resolveDamage`): not through is a bounce, through the running gear breaks a track, anything else knocks it out.

### Headless simulation

`test/units.test.ts` drives the Advance to contact 16 times straight up the lane without the crew ever firing, once alone and once with two Regular allies. Alone the crew won 0 of 16. With the troop it won 2, the troop knocked out 1.8 enemies a run and lost 0.1 of its 2 tanks. The allies matter, but they do not win the fight for the crew.

## Sharing

The host decides everything; the guest only draws.

- **PacketType 11 `Units`** (`src/net/units-codec.ts`) at 15 Hz while a troop is out: an 8-byte header and 10 bytes a unit (id, flags, x and z in decimetres, heading and turret). Flags say alive, moving, immobile and enemy. Two allies are 28 bytes. The guest buffers it like the tank's state and draws a little behind, turning angles the short way round.
- **`units` event**: the roster (names, skill, who is out and who did it), sent when it changes, when a player joins and every 5 s.
- **`unit-shot` event**: each shot between AI units (who, at what, from and to, the result), so both players see the same flash, tracer and hit.
- Both events are in `MAP_EVENTS`, so a map change drops any still in flight.
- Guests press the buttons by asking the host (`combat-ask` with `troop`, `contact` or `skill`).

## The Quest budget

- **Three draw calls for the whole troop**: every hull is one instanced mesh, every turret another, every wreck a third (`createAllyTankMeshes`). Muzzle flashes and shells share eight slots.
- **At most six sight lines a step** between allies and enemies, taken round-robin over the pairs (`UNIT_WORK.lines`). The test checks the cap holds in a full fight.
- **Nothing allocated per frame** in the step or the draw, except the shot records, which are rare.

## Departures from the plan

- **Allies drive by their own clearance test**, `allyBlocked`, not the nav path's `pathBlocked`. The nav path treats any ground lower than 0.4 m as a ditch, and the training ground's natural dips stopped the allies dead in the open. `allyBlocked` stops at the map's edge, houses, walls, rocks within 4.5 m and water deeper than 0.5 m, but drives through dips.
- **The battery fights the crew first.** An enemy that is already firing at the crew keeps on it; only one that is not turns on an ally. While an enemy tank is fighting an ally it halts (the battery's new `engaged` flag), and Stop frees it.

## Known gaps

- The crew's tank does not collide with the allies; they keep 25 m away instead.
- The enemy's tanks are still drawn one mesh each, not instanced; F5.20 moves them onto units too.
- No radio voice for the allies yet ("Baker, target, gun, left").
- If the scenario has ended (won or lost) and another practice starts on the training map without Stop, the troop stays out until Stop or a map change.

## Tests

- `test/units.test.ts`: the wedge, start places clear of obstacles, following up the lane and round a turn, Contact firing within the work caps, holding fire, kills credited, the enemy fighting back and halting, Stop releasing it, the die roll's spread and the long-range bounce, the four results of an enemy's hit, the packet's round trip and a short packet, angle lerp across the wrap, the roster and shot events, and the headless simulation above.
- `test/z-fighting.test.ts`: the allied Sherman with its turret turned every way, and its wreck.
- `scripts/xr-smoke-test.mjs` step 6zk: Contact, an ally firing on gun A within 45 s, the kill credited on the sign, gun B knocking Baker out, the skill buttons, Stop removing them.
- `scripts/net-test.mjs` `troopChecks`: the guest sees the same allies in the same places, their shots and the roster, also at 150 ms round trip. `ONLY_TROOP=1` (or `ONLY_TROOP=lag`) runs just these.

## Headset check

On a Quest 3 after the deploy, with the cache cleared, seated. Stop at once if you feel unwell.

1. Enter VR alone, gunner's seat. Game menu (Y) → **Battle → Advance with a troop → Contact**. Look round through the periscope: Baker should be behind on the left and Charlie behind on the right. Say whether you can tell them from the enemy at a glance.
2. Watch gun A on the left through the gunsight. Within a minute Baker or Charlie should fire on it: the flash at the ally, the tracer, the hit. When it is knocked out, read the board: it should say which ally did it.
3. Watch for an enemy firing at an ally. Say whether you can see what happened when an ally is hit (a wreck, or stopped with a broken track).
4. **Stop**, then **Start**, and drive up the lane from the driver's seat. Look back through the periscope on a turn and on the straight: the allies should follow in their places without bunching, driving into houses or sitting still. Say whether they keep up and whether they feel like a troop.
5. Play it to the end once and read out the debrief, including the troop's line.
6. **Allies' skill → Green**, then **Veteran**, and play a Contact each. Say whether you notice a difference.
7. With two players: the host starts it; the guest should see the same allies in the same places, their shots and their wrecks.
8. Press **X** for the perf HUD with both allies and the battery in view: report the frame time.
