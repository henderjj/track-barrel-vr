# Tank AI (F5.20)

The second step of [ctf-plan.md](ctf-plan.md), after [allied tanks](allied-tanks.md) (F5.19) and the [Two Farms map](two-farms-map.md) (F5.21): AI tanks that play a whole battle on their own, on both sides. Each tank runs a small behaviour tree (what to do this moment), each team has a brain that hands out jobs (where to be), and both drive on the map's road graph. **Battle → Skirmish** puts the crew in a team of AI tanks against an equal enemy team on Two Farms. Capture the flag (F5.22) and the commander's orders (F5.23) build on it.

Terms used here: a **behaviour tree** is a short list of "if this, do that" rules checked top to bottom, the first that applies winning; a **utility** score is a number for how worthwhile each job is, the brain picking the highest.

## What players experience

- **Battle → Skirmish on Two Farms** has three buttons. **Start** takes both players to Two Farms (the map switch, if they are elsewhere) and lines up both teams in the woods behind their farms: the crew's tank among its team, mended, warm and with a mixed rack. **Contact** does the same, but puts both teams at their forward lines 520 m apart, already meeting. **Stop** takes every AI tank away. While a skirmish runs, Start reads **Restart**.
- **Battle → Skirmish size** sets 2, 3 (the default), 4 or 5 tanks a side, the crew's own counted. The crew's team is Able (the crew), Baker, Charlie, Dog and Easy; the enemy is Tank A to Tank E.
- **The game.** For the first 30 s both teams hold at their farms, each tank at its own fighting position near the farm, facing out. Then they go to meet: each tank takes a forward position (a ridge, the rise, a wood's edge by the fords or the bridge), driving the roads and tracks, crossing the river by the bridge or a ford. A team of four or five keeps one tank at home. A tank that spots an enemy halts (into a fighting position first, if one is within 30 m) and fires. A tank shot at by an enemy it can't see backs off a little, turret on the flash. A tank that loses a track fights where it stands. When a team's forward line has been quiet for 45 s (after the first 110 s of meeting), it attacks: its tanks push on to the enemy's farm, and once there and finding it empty they hunt the nearest enemy left. A tank going far to a friend fighting alone goes to support it, 40 m behind and to its side. If the crew drives 120 m ahead of its team's line, one ally follows in the crew's wedge.
- **On a long trip** a tank halts every 260 m for 8 to 14 s to watch, as a real troop bounds, except within 150 m of where it's going.
- **The end.** The skirmish is won when the enemy has no tank left, lost when the crew's team has none (the crew counts until it is knocked out; after that its allies can still win), and a draw after 12 minutes.
- **The board** says the brief ("Skirmish, 3 a side. Baker and Charlie are with you. Hold at the farm, then meet them in the middle"), when the teams go to meet, the first shot at the crew from each enemy ("Tank B firing on us"), every knock-out and broken track ("Tank A knocked out by Baker"), and the result. The status line under the buttons reads, for example, "Meeting in the middle, 3:12. Us 2, them 1. you 1, allies 1 knocked out".
- **The crew fights in it like anywhere else.** The enemy's AI tanks are targets for the crew's shells (each a face in the gunsight's target list, as the battery's tanks are), and the enemy spots, lays on and fires at the crew's tank. Its hits go through the crew's damage model (F3.4): a hit can bounce, break a track or knock the crew out. The crew's hit through an enemy's armour knocks it out as its shell arrives.
- The enemy's AI tanks are the battery's enemy tanks' model (F6.7's dark-yellow hull and box turret), drawn instanced like the allies.

## How it works

Everything is engine-free in `src/sim/`, so it runs headless in the tests and could run on a server.

- **`behaviour-tree.ts`**: the tree runtime. `selector` (first child that doesn't fail), `sequence` (children while they succeed), `condition`, `action`, and `when(name, check, then)`. Nodes hold no state: each tank's state is on the tank, so one tree serves every tank. The action that ran names the branch, which the tests and the hook read.
- **`tank-ai.ts`**: the fight (`AiFight`). Each tank's tree, in order, first that applies:
  1. knocked out: nothing;
  2. track off: fight where it stands;
  3. stuck (driving, moved under 3 m in 8 s): back up for 2 s and plan again from a little aside;
  4. shot at unseen: back off at 3 m/s for 4 s, turret on the flash, then wary for 10 s;
  5. ordered: carry out the order (the slot F5.23's orders use);
  6. a tactic under way: pulling back, shoot and move, going round an enemy's side ([tank-tactics.md](tank-tactics.md));
  7. enemy in sight: into better cover if outgunned, else into a fighting position within 30 m, else halt and fire, front to the most dangerous enemy;
  8. a job from the brain: do it (drive there along its trip, then halt facing the job's way);
  9. lying low after pulling back;
  10. otherwise watch, the turret scanning 0.6 rad either side.

  Before its tree each step a tank in a fight sizes it up and may pick a tactic: see [tank-tactics.md](tank-tactics.md) for the sums, each tank's nerve and the tactics.

  Spotting, the sight lines and shooting are the allies' (F5.19): the same smoke, ground and obstacle tests, the same spot rates, the battery's fall of shot (`fallOfShot`, split out of `resolveShot`), and the Sherman's damage model for every hit. Both teams use the allies' numbers (`AI_SPEC`), so equal teams are equal. Driving is the allies' too: their look-ahead (`clearFor`), keep-apart, wading and climbing caps; a friend driving just ahead within 16 m with the way (the lower id) is followed, not pushed past, so two can pass a gateway.
- **`team-ai.ts`**: the brain (`TeamBrain`). Every 2 s it scores each of its tanks' jobs and gives each the best, nearest home first, a position taken by one tank not given to another: hold 0.4, advance 1, attack 1.2, support 1.1, follow 1.1, less 0.6 a kilometre of driving. Both teams' brains watch every step, and they think on alternate steps.
- **`road-graph.ts`**: trips on the map's road graph (`MapDef.roadGraph`), A* with preallocated arrays. Leg speeds: road 9 m/s, track and open ground 7, the bridge 6, a ford 2. A goal under 150 m away with nothing on the line goes straight; otherwise the tank joins the graph at the nearest of its four nearest points it has a clear way to, follows it, and leaves it for the goal. A trip holds at most 48 points. A capture the flag carrier's plan also takes known enemies (`Threats`): a stretch near one costs more, so the quickest trip becomes the safest that isn't much longer ([ctf.md](ctf.md), "The carrier's lane"); 6 µs a plan with none, 24 µs with five, 61 µs with the most (16) on the cloud CPU.
- **`skirmish.ts`**: the mode. Start places (a line abreast at each team's start, skipping spots in the woods), contact places, the phases (hold, meet, won, lost, draw), the shared state and the menu's line.
- **Two Farms' graph** gained a ring 15 m outside each farmyard's walls, with a point square in front of each gateway: tanks go round a yard rather than through two gateways, and come at a 12 m gateway head on.

## The numbers

| What | Value |
| --- | --- |
| Sizes | 2, 3, 4 or 5 a side, the crew's tank counted |
| Hold, then meet; draw after | 30 s; 12 minutes |
| Start line spacing; Contact gap | 30 m; 520 m |
| Tree asked | every 0.25 s a tank, at most 2 trees a step |
| Brain thinks | every 2 s a team, one brain a step |
| Trips planned | at most 1 a step |
| Sight lines | at most 6 a step (each pair of opposite tanks in turn) |
| Look-aheads for a clear way | at most 3 a step, every 0.25 s a tank |
| Attack after | 110 s meeting and 45 s with no enemy in any of the team's sights |
| Support a friend fighting | more than 150 m away; 40 m behind it, 25 m to its side |
| Hunt at the enemy's farm | within 120 m of it; the quarry's place updated once it moves 60 m |
| Keep one at home | teams of 4 or 5 |
| Bounds on a long trip | every 260 m, halts 8 to 14 s, not within 150 m of the goal |

## Headless balance

`test/tank-ai.test.ts` plays equal teams of AI tanks against each other on Two Farms, no crew, with different seeds. With 200 fights a size (`AI_FIGHTS=200 npx vitest run test/tank-ai.test.ts -t "plays equal"`, about a minute):

| Size | South wins | North wins | Draws | Mean length | Stuck tanks |
| --- | --- | --- | --- | --- | --- |
| 2 a side | 110 (55%) | 90 | 0 | 4:04 | 0 |
| 3 a side | 105 (52.5%) | 95 | 0 | 6:28 | 0 |
| 4 a side | 104 (52%) | 95 | 1 | 7:28 | 2 |
| 5 a side | 103 (51.5%) | 97 | 0 | 6:50 | 1 |

A stuck tank is one that has had the same job over 30 m away for 30 s, without fighting, and moved less than 10 m. CI plays 24 a size and checks each side wins at least a quarter, draws are at most a tenth, fights last under 9 minutes on average and stuck tanks are at most a tenth.

## Sharing

Nothing new on the wire: F5.19's channels carry it.

- **PacketType 11 `Units`** carries every AI tank's place at 15 Hz, the enemy's with the `Enemy` flag; the crew's own tank is never in it. Nine tanks are 98 bytes.
- **`units` event**: the troop's roster as before, plus the fight's roster (who is in it, alive, tracked, who knocked out whom, each ally's job), the skirmish's state, and the menu's size. Sent on a change, when a player joins and every 5 s.
- **`unit-shot` event** with `side: 'fight'`: each shot of the fight, so both pages show the same flash, tracer and result.
- **`skirmish-ask`** (new, in `MAP_EVENTS`): the guest's Start, Contact, Stop and size go to the host. The host's handler waits for Two Farms too, so a guest's ask can't be undone by the map switch.
- The guest's crew shells at an enemy AI tank are decided on the host like any shot (F1.10's `decided` event); a hit through knocks it out there.

## The Quest budget

- **Draw calls**: the enemy's AI tanks are three instanced meshes (hulls, turrets, wrecks), as the allies are. A 5-a-side skirmish is six draw calls for nine AI tanks and about 32,000 triangles.
- **Game JavaScript**: a 5-a-side fight step took 48 µs on average and 0.18 ms at the 99th percentile on the cloud CPU at 72 steps a second (4 fights, 86,400 steps); the rare step that lands two long sight lines over new ground took up to 5 ms there. The work caps above hold in every step (the test checks a whole 5-a-side fight).
- **Nothing allocated per frame** in the fight's step, the brains or the drawing, except the shot records and roster events, which are rare.

## Departures from the plan

- **Skirmish on Two Farms, not the training area.** Two Farms merged first with its road graph and positions, and it is the map capture the flag will use, so the AI was built and tuned there. The training area and the escort map have no road graph yet; a map without one has its tanks drive straight, steering round what they meet.
- **No hull-down test of the positions here**: Two Farms' own test (F5.21) checks its hull-down positions.
- **The Advance with a troop and the battery are unchanged.** The troop (F5.19) still drives its wedge and the battery still fights the scenario; only the skirmish uses the trees and brains. F5.22 and F5.23 move the troop onto them.
- **Hunting**: the plan's brain had no job for a team whose attack finds the enemy's farm empty. The last two tanks of a fight would each sit in the other's farm until the time ran out, so an attacker there now hunts the nearest enemy left (as if the radio had reported it).

## Known gaps

- The AI's driving is the allies': it can still wedge itself on a wall corner, then backs off and plans again (the stuck branch), which looks hesitant.
- No radio voice for the AI tanks; the board's notes stand in.
- The crew's tank does not collide with AI tanks; they keep 9 m clear on the move and 25 m apart halted.
- The brain knows where the last enemies are when hunting; it does not otherwise cheat (every other decision comes from what its tanks have spotted).

## Tests

- `test/tank-ai.test.ts`: the tree runtime; every graph edge drivable; long trips by the graph and near ones straight, never through deep water; the brain holding, meeting (one at home in a team of four), attacking, supporting and following the crew; each tree branch (job, halt and fire, into cover, back off from the flash, track off, knocked out, an order, stuck); the work caps in a full five-a-side fight; the crew counted as team 0's first tank, spotted, fired on and hit through the damage model; the enemy's target faces; the shared state round trip; the skirmish's layout and phases; and the headless balance.
- `test/two-farms-map.test.ts`: the ring round each yard is drivable and joined.
- `scripts/xr-smoke-test.mjs` step 6zm (part 4): 2 a side, Contact, Baker, Tank A and Tank B drawn (the enemy instanced), their faces targets, Baker knocking Tank A out (a wreck, the menu's line counting it), Stop.
- `scripts/net-test.mjs` `skirmishChecks`: the guest's Contact on Two Farms draws the same tanks on both pages, Baker's shot reaches the guest with the same result, the guest's Stop clears both. `ONLY_SKIRMISH=1` (or `=lag` for 150 ms) runs just these.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated. Stop at once if you feel unwell.

1. Enter VR alone, gunner's seat. Game menu (Y) → **Battle → Skirmish size → 3 a side**, then **Skirmish on Two Farms → Start**. The view fades to Two Farms. Look round through the periscope: Baker and Charlie either side of you in the wood behind your farm. Read the board's brief.
2. Watch for 30 s: the board should say the teams are going to meet, and Baker and Charlie should drive off along the tracks to forward positions. Say whether they look purposeful (no circling, no sitting still with somewhere to go).
3. Swap to the driver's seat and follow one of them across the river by the bridge or a ford. Say whether they keep apart and slow in the ford.
4. **Restart**, then **Contact**. Within a minute or so an enemy tank should be spotted and fired on: the flash, the tracer, the hit. Say whether you can tell an AI enemy tank from an ally at 500 m.
5. Lay on an enemy AI tank through the gunsight and fire AP. A hit through should knock it out, a wreck, the board crediting you. Say whether the enemy fires back at you and whether its shots feel fair.
6. Play one skirmish to the end and read out the menu's line (who won, how long, who knocked out whom).
7. **Skirmish size → 5 a side**, **Contact**, press **X** for the perf HUD with several tanks in view: report the frame time.
8. With two players: the guest presses **Contact**; both should see the same tanks in the same places and the same shots; the guest's **Stop** clears them for both.
