# The AI driver plays the AI fight (F4.8b)

John asked on 20 December 2026 how the AI driver works in capture the flag. It didn't play the flag game at all: the AI crewmate in the driver's seat ([ai-crewmate.md](ai-crewmate.md), F4.8) only did what the gunner called or drove to a spot touched on the map, sat still at the start of a match, couldn't be sent into a farmyard (where both flags are), never crossed by a ford, and after a new tank carried on with the old tank's order. John (21 December 2026): "Can we make it behave like other AI, but with the ability to give map orders?" This note is that change. The commander's orders to the AI allies (F5.23) follow it.

Terms: an **AI fight** is capture the flag or a skirmish (Battle → Skirmish), where AI tanks fight on both sides; the **team's brain** is the AI that gives each tank of a side its job every 2 seconds (src/sim/team-ai.ts, [tank-ai.md](tank-ai.md)); a **job** is a place to go and what for (take their flag, carry it home, defend ours, chase their carrier, escort ours...).

## What players experience

- **In an AI fight the AI driver plays like the AI tanks.** Playing alone with the AI crewmate driving, the team's brain gives the crew's tank jobs as it gives the AI tanks theirs, and the AI driver drives them: out to its lane's fighting position, on to their flag with the others, into their farmyard through the gateway, halting in the ring to take the flag, then home with it to score. Or it defends our flag, chases a carrier, goes to a dropped flag or escorts our carrier, whatever the brain needs of it. It goes by the map's roads, the bridge and the fords as an AI tank does, at an AI tank's speeds (up to 26 km/h on the road, slowly through a ford so the engine doesn't drown), and halts at the job's place facing the way the job asks. A carrier plans its way home again every 6 seconds round the enemies the team has seen, as an AI carrier does.
- **What it is doing** shows on the menu's Calls line: "AI crewmate: going for their flag", "taking their flag home", "defending our flag: there".
- **The gunner still shoots.** It holds the tank still once the gun is laid: the firing lamp lit (a round loaded and the gunner's hand on the power grip or the elevation wheel) and the turret still for a second. While the gunner turns the turret it drives on ([firing-lamp.md](firing-lamp.md#the-practice-crewmate)). It halts to cool a hot engine.
- **Orders come first.** Any driving call (Advance, Halt, Reverse, Left, Right, Route, Course) or a spot touched on the map is the commander's order: it does that and leaves the brain's jobs until:
  - **As you were**, a new call (Calls → Driver, beside Reverse, in the field menu and the Dev menu's Crew tab): back to its job;
  - the crew's tank takes their flag (the commander's "Flag's aboard! Driver, take us home!"): it carries it home;
  - a new tank at a spawn, or a match starting: it starts on its jobs again.
- **Map orders on Two Farms go by the roads** (the map's road graph), so a spot in a farmyard, by a flag or across a ford is reached through the gateways, over the bridge or through the ford. Before, the grid search counted the 12 m gateways as shut and all water as blocked, so such a spot found no way and the AI driver silently did nothing. Other maps keep the grid's way.
- **At a spot touched on the map it stays facing the way it was going** (John's CTF play-test, 22 December 2026). Before, it often turned another way on arriving, for two reasons: it stops steering for the spot 8 m out, so a spot a few metres to one side was passed, and it turned round to come back to it; and on Two Farms the road graph's way ran on along the road past a spot beside it to the graph's point nearest the spot, then back. Now a spot behind it within 15 m on the move counts as reached (`GOTO_PASSED`), and a map order's way leaves the road wherever straight across to the spot is no slower (`RoadPlanner.leaveEarly`; the AI tanks keep their ways, since their fights' balance was measured without it). Over 150 random map orders on Two Farms headless, turning round at the spot fell from 11 to 3 and overshooting from 10 to 4. A job's place still has it face the job's way (a defender facing out).
- **A new place drops the old order everywhere.** When the tank is put somewhere new (a new tank, a match start, a Practice shortcut, Back to start), the AI driver halts there facing the way the tank now faces. Before, a halted driver turned round to the old tank's heading, and one driving to a spot headed straight for the old way's next point.
- **Outside an AI fight** nothing changes: calls and map spots as before. The practice crewmate on a PC page (multiplayer testing) doesn't take jobs.

## How it works

- `BrainTank.jobs` (src/sim/team-ai.ts): the players' tank with the AI crewmate driving it under no order. The brain gives jobs to every tank that `takesJobs` (an AI tank, or this), so the crew's tank counts as one of the team like the rest, not as a crew to plan round (no extra defender while it is past the middle).
- `AiTank.jobs` and `AiFight.planCrew(trip)` (src/sim/tank-ai.ts): UnitsSystem sets the crew's tank's `jobs` each step from CrewBotSystem's wish (`setCrewJobs`); `planCrew` plans its trip to its job by the road graph, a carrier's round the enemy its team knows of. The crew's tank's slot is now after its team's AI tanks (it was 0, sharing Baker's lane), so it takes its own lane, and a match style's last letter.
- `JobDriver` (src/sim/ai-driver-jobs.ts): whether the driver is under an order, and the job it drives: a new job key (the brain moved the job) plans a new trip, a carrier plans again every 6 s; the trip's points and speeds go to `BotDriver.goTo`, which now takes each leg's speed (no faster than `JOB_KMH_MAX`, 26 km/h) and the way to face once there. `BotDriver.placed(heading)` drops a spot or a heading when the tank is put somewhere new (`tankPlacements()` in drive-system counts the host's placements).
- NavigatorSystem plans a map order by the map's road graph where the map has one (the same `RoadPlanner` and `allyBlocked` as the AI tanks), else by the grid (src/sim/nav-path.ts).
- The new call `as-you-were` ("Driver, as you were") is a crew call like the others: to a second player it is shown on their sign; to the AI crewmate it lifts the order.
- Nothing new goes over the network: the AI crewmate runs only on a page playing alone, which is its own host.

## Numbers

| What | Value |
| --- | --- |
| Fastest on a job's trip | 26 km/h (an AI tank's road speed is 32 km/h; the Sherman's corners need it slower) |
| Through a ford | 7.2 km/h (2 m/s, under the 8 km/h that drowns the engine) |
| A carrier plans again | every 6 s |
| Headless, alone on its side on Two Farms (test) | out by the east ford lane, their flag taken at about 6 min, home and scored at about 10 min, no track thrown |

## Departures from the building skill

- No new model, packet or Practice shortcut: Missions → Capture the flag → Start (or Battle → Skirmish) with the AI crewmate driving is the situation to check.
- Its browser check is in the network test's single-page `aiCrewChecks` (`ONLY_AI=1`), beside the AI crewmate's other checks, not the XR test.

## Tests

- `test/ai-driver-jobs.test.ts`: the brain gives the crew's tank jobs only with `jobs` on, and it plans a trip by the graph; the crew's slot; orders, As you were, taking the flag, a new place and the end of a fight; a carrier plans again, other jobs only when moved; a new place drops a heading or a spot; Two Farms' graph reaches into their yard and wades a ford slowly; a map spot passed close by on the move is reached without turning round, and a map order's way leaves the road beside its spot (`leaveEarly`) rather than going on past it and back; headless, the real tank (src/sim/tank-drive.ts) alone on its side driven by its jobs takes their flag and scores.
- `npm run build && ONLY_AI=1 npm run test:net`: in capture the flag the AI driver takes a job and drives off; Halt is an order it keeps; As you were puts it back on its job.

## Headset check

On the Quest 3 after the deploy, with the cache cleared, seated, alone (no crew), the AI crewmate on.

1. HQ → Missions → Capture the flag, take the gunner's seat (the AI crewmate drives), MOUNT UP. Within a few seconds of the start it starts the engine and drives off without a call; Y → Calls shows "AI crewmate: going for their flag" (or defending, or whatever the brain gave it).
2. Ride with it: it follows the road or a lane, over the bridge or through a ford slowly, and halts at its lane's position facing the enemy before going on with the others. Say how its driving looks and whether it gets stuck anywhere.
3. Load, grip the power grip and turn the turret: it keeps driving while the turret turns. Stop turning: a second later it holds still. Swing to another target: it drives on, and holds again once you settle. Let go or fire: it drives on.
3b. Touch spots on the map beside a road and across open ground: each time it halts there still facing the way it was driving, without turning round.
4. Calls → Halt: it stops and stays. Calls → As you were: it drives on to its job.
5. Touch a spot by their flag in their farmyard on the map: the sign says "To the driver" and it drives in through the gateway and halts there. As you were: back to its job.
6. Let it reach their flag: it halts in the ring, takes the flag ("Flag's aboard!") and drives it home, and scores if our flag is home.
7. Get knocked out (or wait for it): the new tank's driver starts on its jobs again, not on the old order.
