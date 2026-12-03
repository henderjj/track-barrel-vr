# Capture the flag plan: AI tanks on both sides

John's ask (2026-12-02): could a capture the flag mode work, and could AI-driven tanks on both sides make the teams bigger? He said yes to planning it with behaviour-tree AI and a few commander orders. This note is the plan: the rules, how the AI tanks think and move, how the commander orders them, the map, the Quest 3 budget, what goes over the network, the features in order, and the choices for John. Feature status lives in [roadmap.md](roadmap.md) (rows F5.19 to F5.23); each feature's design note may refine the numbers here.

**Status: approved by John on 2026-12-02.** He answered both choices in [Decisions for John](#decisions-for-john) as recommended: a replacement tank when the crew's tank is knocked out, and orders to allies on the map case. The rest of the plan is written to those answers.

## The idea

Two teams of tanks fight over a map with a flag at each end. The players' crewed Sherman is one tank on its own team, with AI allies beside it. The other team is all AI. A team scores by driving to the other team's flag, halting on it to take it, and bringing it home. Meanwhile the enemy AI is trying to do the same to the players' flag, so the crew keeps choosing between attacking, defending and helping an ally.

It builds on what the game already has: finite maps of a mode's own (F5.12 to F5.16), the enemy tanks and guns that spot, lay and fire (F3.2, F3.3, F3.10), the damage model (F3.4), hull down (F5.9), the commander's map case and map orders (F2.10 to F2.13b), the crew board and the commander's voice (F6.5).

It stays inside the concept's scope. The concept rules out a second vehicle for the players. The AI tanks are not crewed by players, so the game is still two players in one tank. A mode where two human crews fight each other would need four players and a lobby for two crews, so it isn't planned.

## AI options, and the choice

John asked what the options are for game AI like this. From simplest to richest:

| Option | What it is | Fits here? |
| --- | --- | --- |
| Scripted routes | Each tank drives a fixed line and fires when it sees a target. This is today's enemy tanks (F3.3). | Fine for a set-piece. In capture the flag nothing would react to where the flags are. |
| State machines | Each tank is in one mode at a time (advance, engage, retreat), with rules to change mode. | Works for three or four modes. It gets tangled as modes and their exceptions grow. |
| **Behaviour trees** | A tree of small checks and actions, asked in priority order a few times a second. For example: "knocked out? do nothing", "badly hurt? back off to cover", "enemy in sight? halt and fire", "otherwise do my task". | **Chosen.** It is the usual choice for game units. Each behaviour is small and tested alone, and an order from the commander is one more branch. |
| Utility scoring | Each option gets a score (how near, how dangerous, how useful) and the best one wins. | **Used for the team's brain** (below), which picks each tank's job. It doesn't drive the tanks. |
| Learned AI, or a language model | A trained network or an LLM decides. | Too slow and costly to run in a Quest browser for driving or aiming, and hard to test or balance. A small model could at most voice radio chatter, and pre-recorded lines already do that. |

So there are two layers:

- **The team's brain**, one for each team, run by the host every 2 s. It gives each AI tank a job, such as attack their flag, defend ours, escort our carrier, chase their carrier or pick up a dropped flag. It scores each job by distance and need. When the enemy takes our flag, the nearest two tanks switch to chasing the carrier. The players' tank counts as one of the team. The brain can't order the players, but it plans round what they do: if the crew attacks, more allies stay back to defend.
- **Each tank's behaviour tree**, asked about four times a second. It carries out the job, staying alive and fighting on the way.

## The rules

| Rule | Starting value | Why |
| --- | --- | --- |
| Teams | 4 tanks a side by default: the crew's tank and 3 allies, against 4 enemy tanks. The menu offers 3, 4 or 5 a side. | Enough for an attacker, a defender and an escort each side. 5 a side is the most the budget below allows. |
| Base guns | 2 dug-in anti-tank guns at each farm, which can be turned off | Defending is worth something even when every tank has gone forward. They are today's guns (F3.2). |
| Taking a flag | Halt (under 0.5 m/s) inside the enemy flag's ring, 25 m across its mast, for 5 s. "Flag aboard." | Halting to grab it echoes firing at a halt and gives the defenders a moment to answer. |
| Carrying | A pennant flies from the carrier's aerial. The carrier is spotted 1.5× quicker, and every enemy targets it first. | Taking the flag should be a risk, not a free ride. |
| Scoring | The carrier drives into its own flag's ring while its own flag is at home. | The classic rule. Defending matters, and a stolen flag has to be won back before you can score. |
| Our flag taken | The carrier waits in the ring, and the board says "Our flag is taken: hold here until it's back". | |
| Dropped | A carrier that is knocked out drops the flag beside its wreck. A tank of the flag's own side halting within 15 m of it for 3 s returns it home. A tank of the other side halting there for 3 s picks it up. A flag left alone for 60 s goes home by itself. | The classic rule. Halting keeps it a tank's action. |
| Match | Short: first to 1 capture, 12 min. Standard (default): first to 2, 20 min. Long: first to 3, 30 min. Most captures when time runs out wins; level is a draw. | A capture is roughly a 1.1 km drive each way at about 25 km/h, so a round trip with fighting takes 6 to 9 minutes. |
| The crew's tank knocked out | Fade out, then after 15 s a replacement tank at the farm, mended and with a full rack (John's choice, [decision 1](#1-when-the-crews-tank-is-knocked-out)) | A long match shouldn't end on one shot. |
| AI tanks knocked out | The wreck stays. A replacement drives out from the team's farm 30 s later. | Keeps both teams at strength. A "Reinforcements: off" row makes losses permanent. |
| Friendly fire | Off at first: the crew's shells pass through allies, as through the convoy's trucks (F5.8) | Safer to start with. It can be a realism row later. |

The Battle tab's tuning (F3.10) applies to the enemy as before: spotting, accuracy, reactions, our hit box, our armour, and hits to knock us out. A new row sets the allies' skill: Green, Regular (default) or Veteran.

### What players experience

- **Missions → Capture the flag → Start** goes to the Two Farms map. It puts the crew's tank on the start line behind our farm, with allies Baker, Charlie and Dog beside it, and the enemy at the far farm. The commander briefs: "Capture the flag: their flag is at the north farm, 1,100 m. Bring it home to ours. Baker and Charlie are going for it, Dog is holding our farm."
- **The crew board** shows the score and clock ("Us 1, them 0, 14:20 left"), where each flag is ("Their flag: Charlie has it, 400 m out", "Our flag: home"), and the latest radio report.
- **The commander's voice** calls the big moments: "Their flag's ours!", "They've got our flag!", "Flag home, that's one to us", "Our flag's back". These are new lines made with the same voice and radio filter as the others.
- **The map case** shows both flags and, if the map orders setting is Easy, the allies as blue tank symbols. On Realistic they are pencilled where they last reported by radio, every 15 s. Enemies seen by allies are pencilled in red, as the crew's own sightings are (F2.11), so the team's eyes are shared.
- **Shortcuts** for headset checks are Missions → Capture the flag → At their flag (parked by the enemy's flag, its guns off), Carrying home (the flag aboard, 300 m from home, two enemies chasing) and Defend (our flag under attack from two enemy tanks).
- **The debrief** gives the result, captures, flags returned, enemies knocked out by the crew and by allies, times the crew's tank was knocked out, and the time spent carrying.

## How the AI tanks work

### The tree

Each AI tank's behaviour tree is asked in order, top first; the first branch that applies runs:

1. **Knocked out:** nothing.
2. **Taking or returning a flag:** stay halted in the ring for the 5 s (or 3 s). It only breaks off if it is hit.
3. **Badly hurt** (gun out, a track off, or two hits through): back off to the nearest cover out of the attacker's sight, and hold there.
4. **Carrying the flag:** drive home by the safest way (the road graph below, avoiding where enemies are known). It doesn't stop to fight; it fires on the move only at something within 200 m.
5. **Shot at from somewhere unseen:** back up behind the nearest cover, then look toward the flash.
6. **An order from the commander** (allies only, F5.23): follow me, hold here, attack, defend or go to a spot.
7. **Enemy spotted and in range:** if cover is within 30 m, move into it hull down. Otherwise halt, turn the turret, lay and fire. This is what today's enemy tanks do, with the same spotting, laying error and fall of shot.
8. **Its job from the team's brain:** move to the job's place by bounds, from one position to the next. At each position it halts 10 to 20 s to watch, then moves on while a friend near it watches.
9. **Nothing to do:** hold, turret scanning its arc.

The tree runtime is a small engine-free module (`src/sim/behaviour-tree.ts`: sequence, selector, condition and action nodes, each returning running, success or failure), so each branch is unit-tested on its own.

### Moving

AI tanks move as the enemy tanks do today: along a line on the ground, not with the crew tank's engine and track physics. The difference is that the line is planned each time, not fixed.

- **Speed:** up to 7 m/s across country and 9 m/s on roads, 2 m/s in a ford. They speed up at 1 m/s², turn at 25°/s and slow on slopes. They follow the ground's height and tilt.
- **Planning a way:** each map has a **road graph** of about 100 to 200 points along roads, tracks, fords, bridges and through gaps in the woods. A trip is planned on that graph, which takes microseconds. Only the last 150 m off the graph uses today's grid search (`src/sim/nav-path.ts`, 8 m squares round houses, walls and woods) in a window round the tank. Measured for this plan on the cloud container, a grid search across a whole 1.9 km map takes about 3 ms. The Quest is several times slower, so a whole-map grid search can't run in one frame.
- **Positions:** each map lists hand-placed **positions**: hull-down spots behind crests, wood edges, gaps in walls, each with the way it faces. Bounding, cover and defending all pick from these. A test checks each one is hull down from its facing, as the hill's test does.
- **Keeping apart:** friends keep 25 m apart and steer round each other and the crew's tank. The crew's tank stops against an AI tank as it does against a rock.

### Fighting

Today the enemy battery (`src/sim/enemy-guns.ts`) has one target: the crew's tank, plus the convoy's trucks. Capture the flag needs every AI unit to look at, and fire at, every unit of the other side. The plan is a new module beside the battery, `src/sim/units.ts`. It reuses the battery's pieces: spotting (`spotRate`), sight lines (`groundBlocks`, `obstaclesBlock`), laying error and spread (`shotSpread`) and the hit box. The existing scenarios keep the battery unchanged, so Advance to contact, the missions and their balance tests don't move. Folding the battery into the units module can come later, once the units module has proved itself.

- **Shots at the crew's tank** go through today's path: the host's fall of shot and F3.4's damage model.
- **Shots between AI tanks** are decided by the host as a die roll with the same accuracy numbers. A tracer is drawn and the hit is struck from the side it lands on. A shell bounces off a tank's front beyond 400 m one time in two, and goes through the side or rear. One hit through knocks an AI tank out.
- **The crew's shells** hit AI enemies through the ballistics' target list as today, a face for each AI enemy tank after the guns. Allies have no face while friendly fire is off.
- **Telling friend from foe:** allies are drawn as Shermans in olive drab with white stars on the hull and turret. The enemy stays the dark-yellow tank with the box turret.

## The commander's orders (F5.23)

The gunner is also the tank's commander (F2.9 to F2.13). Orders to allies use the map case, as orders to the driver do (John's choice, [decision 2](#2-how-the-commander-gives-orders-to-allies)):

- A **strip of tabs** along the bottom of the map case: who (All, Baker, Charlie, Dog) and what (Follow me, Hold here, Attack their flag, Defend our flag, As you were).
- Touching a tab with the pointer picks it. Hold here, and a plain spot touch for "go there", then take a touch on the map, as the driver's map order does.
- An ally answers on the board, such as "Baker: wilco, holding at 046036". Its symbol on the map gets the order's mark.
- **Follow me:** the allies form 40 m behind and to the sides of the crew's tank, halt when it halts, and fight on their own.
- **Hold here:** they take the positions nearest the spot and hold them hull down.
- **Attack** and **Defend:** they take the flag job, and the team's brain leaves them on it.
- **As you were:** the order is lifted, and the brain gives them a job again.

An order lasts until it is done or lifted. Orders also work in the other missions once they have allies (see [Later](#later)).

## The map: Two Farms (F5.21)

A finite map of its own, built the way the escort map was (F5.16).

- **Size:** 1,920 m square, like the escort map, with its edge woods 72 m inside the border. A team's farm is about 560 m from the middle, so the two flags are about 1,100 m apart.
- **The same for both teams.** The map is laid out so that turning it half a turn about its middle swaps the two halves exactly. Each team sees the same ground ahead of it: a wood on its left, open rolling ground on its right, the river across the middle. A test checks that every height, obstacle and position matches its partner.
- **The river** winds east to west through the middle, in a channel like the escort map's. It has three crossings:
  - the **stone bridge** on the road at the middle, in a small village: fast but watched from both sides;
  - a **ford** on each flank: slow (2 m/s), and open to a hull-down ridge on the far bank.
- **Each farm** is a walled yard with the flag on a 6 m mast, so it can be seen in the gunsight from far off. Each team's flag has its own colour pennant. The yard has a ring of hull-down positions on a low rise in front of it, the two base guns dug in covering its approaches, and the team's start line in a wood behind it.
- **Woods** on each team's left give a hidden way up to the ford but are slow and blind. **The open side** has long sight lines and a ridge to fight from.
- **The commander's map** has its own grid, and the field map shows the farms, the flags' masts, the crossings and the road graph's tracks.
- **The look** is a summer farmland palette from F6.6's scenery work, if that has landed. If not, it uses the escort map's look.
- **The budget** is under the 130,000-triangle ground budget, checked by `test/maps.test.ts` as for every map.

F5.21 proposes the layout as a picture from the world map script for John to approve before it is built, as the mission maps did.

## Quest 3 budget

The game's budget is 11.1 ms a frame at 90 Hz, with about 2 ms of game code, 100 draw calls and 300,000 triangles. What extra AI tanks cost:

| What | With 5 a side (9 AI tanks, 4 guns) | How it stays in budget |
| --- | --- | --- |
| Draw calls | Today each enemy tank is 2 draw calls (hull and turret), always drawn. Nine would be 18, and twice that while a sight is open (the sight draws the scene again). | AI tanks are drawn **instanced**: one instanced mesh each for enemy hulls, enemy turrets, ally hulls, ally turrets and wrecks. That is about 5 draw calls however many tanks there are, each culled to the view and to the fog's 780 m. |
| Triangles | A tank is about 450 (352 hull, 100 turret, counted for this plan). Nine are about 4,000. | Nothing needed. |
| Host's game code | Spotting means sight lines between every pair of opposing units within range, up to about 100 pairs. One line costs about 17 µs on the cloud container (measured for this plan), so perhaps 50 to 70 µs on the Quest. | The AI's share is **at most 0.5 ms a frame on average and 1 ms in any frame**. Sight lines are checked round-robin, at most 6 a frame, and only for pairs within spotting range. Each tank's tree is asked about 4 times a second, one or two tanks a frame. At most one way is planned a frame: road graph first, the windowed grid search only near the goal. A unit test counts the work per frame, so a change that breaks the caps fails CI. The headset check reads the real time. |
| Guest's game code | Nothing to think about: the guest only draws where the host says the tanks are. | |
| Allocations | None in `update()`. The units, their paths and their trees are made for the most tanks (12 a side) when the mode starts. | |
| Network | About 1.6 KB/s: the units packet below, 104 bytes at 15 Hz. | |

## Sharing between the two pages

The host decides everything, as in every mode. The AI runs only on the host's page, and the guest draws what it is sent.

- **New packet, PacketType 11, `Units`** (the number kept free since Phase 2). The host sends it at 15 Hz, unreliable, with every AI tank's id, flags (alive, moving, carrying a flag, side), position (16-bit in tenths of a metre, ±3.2 km), heading and turret turn: 10 bytes a tank, 104 bytes for ten. The guest draws them 100 ms behind, between the last two packets, and takes heights from its own ground. The old enemy tanks keep the `enemy` event and its extrapolation. A round-trip unit test covers the packet, including an older, shorter one.
- **New reliable events.** Each is added to `MAP_EVENTS`, so a late one from a previous map is dropped:
  - `units` (host to guest): the roster, meaning each unit's side, kind, call sign, whether it's alive and its job. Sent on any change and when the guest joins.
  - `unit-shot` (host to guest): a shot between AI units, with who fired, at what, and the result, for the tracer and the board. Shots at the crew's tank stay `enemy-shot`.
  - `ctf` (host to guest): the match phase, clock, score, each flag's state (home, carried by which unit, or dropped where, with its timer) and the settings. Sent on change and every 5 s.
  - `ctf-ask` (guest to host): Start, Stop, a setting or a shortcut.
  - `troop-order` (either way): an order from the commander's page, with who, what and the spot. The host answers through `units`.
- **No new HoldKind.** All 15 are used, since each hand's hold is 4 bits in the pose packet. The orders use the map case (`HoldKind.MapCase`) and the trigger, as map orders do. A future gripped control would have to widen the field.
- **The practice crewmate** is a page like any other. As gunner it engages AI enemies as it does today's enemy tanks. As driver it takes map orders and halts on calls, so "halt in the ring" is a Halt call. As commander, if it is the gunner, it doesn't give troop orders; the team's brain covers the allies.
- **Presence.** The match and the AI freeze while the crewmate is away (`crewPresence.paused`), as every mode does.

## Order of work

Each feature is one thread and one pull request, built the usual way (the `build-coop-vr-feature` skill). Sizes are relative: S is a day's thread, L is F1.11-sized.

| Wave | Feature | Size | Depends on | Starts when |
| --- | --- | --- | --- | --- |
| 1 | F5.19 Sides and allied tanks | L | F3.10, F5.13 | John approves this plan |
| 1 | F5.21 Capture the flag map: Two Farms | M | F5.16 | John approves this plan |
| 2 | F5.20 Tank AI: behaviour trees, the road graph and positions | L | F5.19 | F5.19 merges |
| 3 | F5.22 Capture the flag mode | L | F5.20, F5.21 | both merge |
| 3 | F5.23 Commander's orders to allies | M | F5.20, F2.13b | F5.20 merges |

### F5.19 Sides and allied tanks (L)

- `src/sim/units.ts`: units with a side, spotting and firing any against any, shots between AI units decided by the host, and knocked-out AI tanks.
- The allied Sherman model, and instanced drawing for AI tanks (the budget above).
- PacketType 11 `Units`, and the `units` and `unit-shot` events.
- Allies at their simplest: they follow the crew's tank in a loose wedge, like the convoy's trucks, and fight what they spot. That alone is a new practice mode: **Battle → Advance with a troop** runs Advance to contact with two allies.
- The headless simulation is extended so allies' effect on Advance to contact can be measured.
- No behaviour trees yet. This feature proves the sides, the packet and the drawing budget on ground the tests already know.

### F5.20 Tank AI (L)

- The behaviour tree runtime and the tree above. The team's brain, with jobs scored by utility.
- `MapDef` gains `roadGraph` and `positions`, and the training area and the escort map get theirs so the AI can be tested before Two Farms exists. A test checks every graph edge is drivable and every position is hull down from its facing.
- The work-per-frame caps and their unit test.
- **Battle → Skirmish**: 3 against 3 on the training area. Each team holds a spot, then they meet in the middle, with no flags. It tests the AI before capture the flag.
- A headless simulation runs AI against AI, 200 fights at each size. With equal teams each side should win 45 to 55%, and fights shouldn't stall.

### F5.21 Two Farms (M)

- The map as above. The half-turn symmetry test, the road graph, the positions and the commander's map.
- The layout picture goes to John first.
- No mode on it until F5.22. Practice → Map drives it freely.
- Can be built alongside F5.19, as it only needs the map framework.

### F5.22 Capture the flag (L)

- `src/sim/ctf.ts`: the flags, taking, carrying, dropping, returning and scoring, the clock, the crew's and the AI's replacements, the settings and the debrief.
- The team brain's flag jobs (attack, defend, escort, chase, pick up) and the carrier branch of the tree.
- The flag masts and pennants (models in the z-fighting test). The board lines, and the commander's new voice lines.
- Missions → Capture the flag: Start, Stop, team size, match length, base guns, reinforcements, allies' skill, and the three shortcuts.
- The `ctf` and `ctf-ask` events.
- A headless AI-against-AI match simulation sets the match lengths' defaults. Standard should usually end in 15 to 20 minutes.

### F5.23 Commander's orders (M)

- The order strip on the map case and the `troop-order` event.
- The order branch of the allies' tree, and the allies' answers on the board.
- Allies on the map, live (Easy) or by radio report (Realistic). Enemies the allies have seen are pencilled on the map.
- Works in Advance with a troop and in Skirmish too.
- Can run alongside F5.22. It owns the order files, F5.22 owns `ctf.ts`, and both use the brain's order slot made in F5.20.

## Avoiding clashes

**Numbers.** PacketType 11 goes to `Units` in F5.19. The plan needs no new HoldKind. The new events are `units` and `unit-shot` (F5.19), `ctf` and `ctf-ask` (F5.22) and `troop-order` (F5.23), all in `MAP_EVENTS`.

**Hot files.** Each thread merges main before turning on auto-merge.

| File | Touched by |
| --- | --- |
| `src/sim/units.ts`, `src/systems/units-system.ts` | F5.19, then F5.20, F5.22 and F5.23 through the brain and tree modules |
| `src/sim/behaviour-tree.ts`, `src/sim/tank-ai.ts`, `src/sim/team-ai.ts` | F5.20, then F5.22 (flag jobs) and F5.23 (order branch) |
| `src/sim/maps/map-def.ts` | F5.20 (`roadGraph`, `positions`), F5.21 |
| `src/sim/ballistics.ts` (target list) | F5.19 |
| `src/net/pose-codec.ts` | F5.19 |
| `src/systems/map-case-system.ts` | F5.23 |
| `public/ui/menu.uikitml`, `game-menu-system.ts` | F5.19 (Advance with a troop), F5.20 (Skirmish), F5.22 (Capture the flag) |
| `scripts/xr-smoke-test.mjs`, `scripts/net-test.mjs` | all |
| `docs/roadmap.md`, `docs/progress.md` | all |

## Risks

- **The AI looking stupid.** Tanks stuck on a wall, driving into the river, or milling about. To prevent this, the road graph and positions are hand-checked data with tests. Each tree branch is unit-tested. The headless AI-against-AI runs flag tanks that haven't moved 10 m in 30 s while they have a job. A stuck tank drives back along its last leg and plans again.
- **Frame time on the host's Quest.** The work-per-frame caps are counted by a unit test and read in each feature's headset check with all tanks in view and the sight open. If 5 a side is too much, the menu's top size drops to 4.
- **Two fighting codes (battery and units).** This is accepted for now, so existing scenarios and their balance don't move. Fold them together once the units module has had a play test.
- **Balance.** Capture the flag is only fun if attacking and defending both feel possible. The headless simulations set the starting numbers, and John's play tests tune them through menu rows, as F3.10 did.
- **Match length in VR.** 20 minutes seated in a headset is long for some players. The Short match is 12 minutes; John's first play test picks the default.
- **CI time.** The new XR steps use the shortcuts, so no step plays a match, and they go in the shortest part. The headless simulations run as unit tests in seconds.
- **Many headset checks are still waiting.** Most of Phase 3 and the maps are waiting on John's headset checks. These features lean on the enemy AI and the maps, so a problem found there may change this plan.

## Later

- **Allies in the other missions:** a troop escorting the convoy, holding the hill with a second tank, or springing the ambush with two. Each is a small change once F5.20 lands.
- **Radio chatter from allies:** call signs and short reports in other voices, through the same filter ("Baker, enemy tank, two o'clock of the bridge").
- **AI smoke:** allies and enemies laying smoke to cross open ground.
- **Friendly fire** as a realism row.
- **More capture the flag maps**, one map module each.

## Decisions for John

### 1. When the crew's tank is knocked out

**John chose a replacement tank after 15 s (2026-12-02).**

- **A replacement tank (recommended):** fade out, and 15 s later the crew starts again in a fresh tank on the start line behind our farm. Any flag it carried drops where it stopped. The match goes on and the debrief counts the losses.
- **One life:** knocked out ends the match for the crew. The allies fight on to the result, which the crew watches from the wreck. Each life matters more, but a long match can end in seconds.
- **Take over an ally:** the crew moves into the nearest living ally's tank, which then becomes the crew's tank. There's no wait and no drive back from the farm, but the tank appears in a new place, which can feel odd in VR.

### 2. How the commander gives orders to allies

**John chose the map case (2026-12-02).**

- **On the map case (recommended):** a strip of tabs along the map's bottom edge (who, then what) and a touch on the map for where. The commander stays in the tank's world, as with the driver's map orders.
- **In the game menu:** an Orders tab with rows of buttons (who, what), and the spot taken from the map as now. It's quicker to build, but it means opening the menu in a fight.
- **Both:** the map case, with the menu as a backup on a PC page.
