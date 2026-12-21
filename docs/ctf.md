# Capture the flag (F5.22)

The fourth step of [ctf-plan.md](ctf-plan.md), after [allied tanks](allied-tanks.md) (F5.19), the [tank AI](tank-ai.md) (F5.20) and the [Two Farms map](two-farms-map.md) (F5.21): a match of capture the flag on Two Farms, the crew's tank in a team of AI tanks against an equal AI team, each farm's flag on a mast in its yard and two dug-in guns covering it. The commander's orders to allies (F5.23) build on it.

Terms used here: the **ring** is the circle round a flag's mast where a tank halts to take it; a **carrier** is the tank with a flag aboard; a **lane** is one of the three ways across the map (the bridge in the middle, a ford on each flank).

## What players experience

- **Missions → Capture the flag** has **Start** and **Stop**. Start takes both players to Two Farms (the map switch, if they are elsewhere) and puts both teams at their spawns behind their farms ([ctf-spawns.md](ctf-spawns.md)): one tank at each side spawn, the rest in a column at the back spawn, the crew's tank at the back of that column, mended, warm and with a mixed rack. While a match runs, Start reads **Restart**.
- **Flag practice** has the plan's three shortcuts for headset checks: **At their flag** (the crew's tank parked 22 m from their flag on our side of its mast, their guns left out), **Carrying home** (their flag aboard, 300 m from home, two of theirs 250 m behind and coming on) and **Defend** (the crew at our farm, two of theirs 220 m out and coming for our flag).
- **Team size** (3, 4 or 5 a side, the crew's tank counted; 4 by default), **Match length** (Short: first to 1 capture, 12 minutes; Standard: first to 2, 20 minutes; Long: first to 3, 30 minutes), **Style** (Standard, Flag race, Brawl or Tank hunt: below, "Match styles"), **Base guns** (on or off; off by default since 12 December 2026, below, "Breaking a defence") and **Reinforcements** (on or off) set the next match. **Difficulty** (Easy, Normal, Hard or Very hard; below, "Difficulty") sets how good each side's crews are; the Battle tab's enemy tuning multiplies on top of it, and Battle → Allies' skill no longer applies to capture the flag. The line under the rows reads, for example, "Us 1, them 0, 14:20 left. Our flag: home. Theirs: Charlie has it, 400 m out".
- **The flags.** Each farm has a 6 m mast with its team's flag (ours blue, theirs red) and a ring 25 m across round it, a continuous whitewashed kerb with eight small flags in the team's colour (since 12 December 2026, [ctf-zone.md](ctf-zone.md): the ring fills with the taker's colour and the flag comes down its mast as it is taken, a dropped flag stands in a ring of small flags, and the orders board counts the take down). A tank that halts (under 0.5 m/s) inside the enemy's ring for 3 s (5 s until 21 December 2026) takes the flag: it leaves the mast, and an AI carrier flies it as a pennant from its aerial. A carrier is spotted 1.5 times quicker, and every enemy that can see it takes it as its target first.
- **The smoke mortar.** As a tank takes the flag, its 2-inch smoke mortar (the bomb thrower in a Sherman's turret roof) throws two bombs towards the nearest enemy its team has seen within 400 m, 35 m out (or half way, if the enemy is nearer than 70 m) and 12 m either side of the line to it, and two more 15 s later from where it is by then; with no enemy seen, 15 m behind it. That is four smoke rounds' clouds (each as a smoke shell's, about 22 m across and a minute long) between the carrier and whoever would shoot at it as it drives off. Every carrier fires it, the crew's tank too (the crew needn't do anything), and both pages draw the clouds.
- **Scoring.** The carrier scores by driving into its own ring while its own flag is on its mast. If its own flag is away, it waits there ("Our flag is taken: hold here until it's back").
- **Dropped.** A carrier knocked out drops the flag where it stands, on a short stake. A tank of the flag's own side halting within 15 m of it for 3 s sends it home; a tank of the other side halting there for 3 s picks it up. Left alone for 60 s it goes home by itself.
- **Disabled.** A hit that breaks a track or the transmission, or knocks the engine out, leaves the crew's tank unable to move but still in the fight: the gunner can keep firing, and the enemy can keep firing at it. The board says "Disabled! Keep firing: a new tank in 30 s" and the commander "We can't move! Keep firing, lads! A new tank in thirty seconds!". After 30 s the crew bails out into a new tank as below (the old one counts as lost, drops their flag if it carried it, and leaves remains). Knocked out within those 30 s, the new tank still comes 30 s after the disablement, not 30 s after the knock-out. Mended meanwhile (Combat → Damage → Repair), the clock stops. (John, 12 December 2026, below "Disabled".) A track thrown by hard driving isn't a disablement: the crew refits it.
- **Knocked out.** The crew's view fades to black over the last 1.5 s of 30 s (from the disablement, if it was disabled first), then the crew is in a new tank at a spawn no enemy tank is within 300 m of ([ctf-spawns.md](ctf-spawns.md)), mended and with a full rack, fading back in; the old tank gives way to smaller remains (below, "Wrecks"). An AI tank knocked out is replaced at one of its team's spawns the same way 90 s later (Reinforcements off: never); its wreck burns out to remains after 30 s, or at once when a shell hits it again (below, "Wrecks").
- **The base guns** (Base guns → On). Two dug-in anti-tank guns at each farm, where Two Farms placed them, each laying only on what comes into its 0.6 rad arc either side of where it points. One hit puts a gun out of action for the rest of the match. Ours are on our side: they fire on the enemy, and the enemy's tanks fire back. Theirs are the crew's targets, two more faces in the gunsight's list, soft (HE takes them).
- **The AI teams** play the flag (below). The board posts the brief ("Capture the flag: their flag is at the north farm, 1,100 m. Bring it home to ours. Baker, Charlie and Dog with us. First to 2") and each flag's news: "Flag aboard! Drive it home", "Their flag's ours! Charlie has it", "They've got our flag! Tank B has it", "Our flag is dropped: get to it to send it home", "Our flag's back home", "Flag home! That's 1 to us", the crew's replacement and the result.
- **The commander** calls each piece of news over the intercom ([commander-voice.md](commander-voice.md)), in the voice and filter of the rest of his lines; John approved the 28 lines on 10 December 2026. Both pages call their own board's notes, so the guest hears them too, and the guest's board now gets the brief as well.

| News | He says |
| --- | --- |
| The match starts | "Right, lads! Their flag's at the north farm. Bring it home to ours. Driver, advance!" |
| We take their flag | "Flag's aboard! Driver, take us home!" |
| An ally takes it | "Their flag's ours! Charlie has it!" (Baker, Charlie, Dog or Easy) |
| An ally carrying it is knocked out | "Our carrier's knocked out! Their flag's on the ground!" (our own drop isn't called: the knock-out is) |
| Their flag goes home | "Their flag's gone back home!" |
| We reach home with it while ours is away | "Our flag's taken! Hold here until it's back!" |
| They take our flag, drop it, it goes home | "They've got our flag! Get after them!" / "Our flag's dropped! Get to it and send it home!" / "Our flag's back home!" |
| A capture | "Flag home! That's two to us!" / "They've got our flag home! That's one to them!" (one to three) |
| The crew's tank disabled | "We can't move! Keep firing, lads! A new tank in thirty seconds!" (new, 12 December 2026) |
| The crew knocked out, and back in a new tank | "We're knocked out! A new tank's on its way!" (remade 12 December 2026: it said fifteen seconds) / "New tank! Back into the fight, lads!" |
| An AI tank replaced (Reinforcements on) | "Reinforcements coming up!" / "More enemy tanks coming!" (new on the board too) |
| Five minutes and one minute left | "Five minutes left!" / "One minute left!" (new on the board too) |
| The result | "We've won! Well done, lads!" / "They've won it. Bad luck, lads." / "Time's up! It's a draw!" |
- **The end.** The first team to the length's captures wins; when the time runs out the team with the most captures wins, and level is a draw. The debrief on the board and in the menu: "Won 2 to 1 in 17:42. Flags returned 1. Knocked out: you 3, allies 5. You were knocked out 1 time, carried their flag 2:10".

## How the AI plays it

The AI crewmate driving the crew's tank plays too: the brain gives the crew's tank jobs as it gives an AI tank's, and the commander's calls and map spots come first ([ai-driver-jobs.md](ai-driver-jobs.md)).

Everything is engine-free in `src/sim/`, so it runs headless in the tests.

- **`ctf.ts`** (`CaptureTheFlag`): the flags, the rules above, the replacements, the clock, the result, the shared state, the board's news (`ctfNews`) and the menu's line. It shares the skirmish's `AiFight`, so starting one stops the other.
- **The team brain's flag jobs** (`team-ai.ts`, stance `ctf`), handed out every 2 s, or at once when a flag changes hands:
  1. a carrier: **carry** it home;
  2. the enemy has our flag: the two nearest **chase** its carrier;
  3. our flag dropped: the nearest goes to **recover** it;
  4. we carry theirs: one **escorts** the carrier, 40 m behind and 20 m to its side;
  5. one tank **defends** at our farm (two in a team of four or five while the crew is past the middle), the same tanks each time unless a much nearer one is free;
  6. the rest **take** their flag by the three lanes (the middle, our left and our right), each first to a fighting position on its lane on our side of the river, then, once all are posted or after 40 s, on to the flag together, one well ahead of the others halting (**regroup**) till they come up level, so they reach the farm at once (below, "Breaking a defence");
  7. their flag already away: the rest **advance** to forward positions.
- **The carrier's lane.** A carrier plans its way home round the enemy its team knows of: every live enemy tank or gun that any of its team's tanks has spotted (spotting fades once out of sight, so one seen a little while ago still counts). Each stretch of the road graph within 450 m of a known enemy costs more time in the plan, up to five times its own right beside one (`THREAT` in `road-graph.ts`), so with the enemy on the bridge it takes a ford, about 480 m and two minutes longer, and with the enemy at a ford it keeps to the bridge. It plans again every 6 s on the way, and changes trip only for another lane (its furthest point 120 m or more to the other side of the straight way home), so it keeps its pace on the way it has.
- **The tree** (`tank-ai.ts`) gained two branches: a tank halted at a flag holds there (taking, returning or picking it up) before anything else but being knocked out, and a carrier drives home before fighting. A tank on a take, chase or recover job never halts to fight: it fires on the move at what is within 200 m, and it doesn't bound on a long trip. Since 12 December 2026 a taker within 450 m of their flag does halt to fight what it sees (below, "Breaking a defence").
- **Firing on the move** (every AI tank, 10 December 2026): the faster it goes, the wider its shots fall: 1 + 0.6 × its speed in m/s times the spread from the halt (`movingAim`), so 2.2 times at a crawl of 2 m/s, 3.7 times at 10 mph and 6.4 times at full road speed (it was a flat 2.5 times at any speed). And a gunner on the move can't walk his shots onto the target: each shot on the move is laid like a first shot, its fall correcting nothing (`firingShots`). Wartime trials found the Sherman's gyrostabiliser gained little over a gun with none on the move, and much less beyond 250 yards, and British crews found hits on the move so rare that they fired from the halt ([US trial report](https://digirepo.nlm.nih.gov/pdf/nlm:nlmuid-101677968-bk), [British report via Battlefront forum](https://community.battlefront.com/topic/32314-british-use-of-gyros-and-other-good-info)).
- **The base guns** are units of the fight (ids 10 to 13 after the ten tanks), so the same spotting, sight lines and fall of shot serve them. They never move or join a brain; a gun shows only 1.1 m above the ground and is a smaller target than a tank (its hit box 0.55 of a tank's). Guns aren't tanks: a team with no tank left has none, guns or no.

## The numbers

| What | Value |
| --- | --- |
| Sizes | 3, 4 (default) or 5 a side, the crew's tank counted |
| Lengths | Short 1 capture, 12 min; Standard 2, 20 min; Long 3, 30 min |
| Ring | 12.5 m radius round the mast |
| Halted | under 0.5 m/s |
| Take; return or pick up | 3 s in the ring (5 s before 21 December 2026); 3 s within 15 m |
| Dropped flag goes home | after 60 s alone |
| Crew's replacement | 30 s after its tank is disabled or knocked out, whichever came first (15 s after knocked out before 12 December 2026), fading over the last 1.5 s |
| AI replacement | 90 s |
| AI wreck burns out | 30 s after it is knocked out, or at once when a shell hits it again |
| Remains | at most 16 kept, the oldest going; no higher than 0.65 m, within 3.1 m of where the tank stood |
| Carrier | spotted 1.5× quicker, targeted first |
| Chasers, recoverers, escorts | 2, 1, 1 |
| Defenders | 1; 2 in a team of 4 or 5 while the crew is past the middle |
| Take by the lanes | positions within 260 m of the map's middle, on our side; on together after 40 s |
| Carrier's lane | known enemy within 450 m of a stretch makes it up to 5× slower in the plan; plans again every 6 s, changes only for another lane (120 m) |
| Firing on the move | take, chase, recover and carry jobs, within 200 m, aim 2.5× wider |
| Base guns | 2 a farm, arc ±0.6 rad, one hit puts one out |

## Disabled

John (12 December 2026): with the tracks, gearbox or engine knocked out, the crew waited until the tank was destroyed or the match ended. Now the crew gets 30 s to keep firing, then a new tank; destroyed within those 30 s, it still waits the full 30 s from the disablement; destroyed outright, 30 s too (it was 15 s).

- **Disabled** means a broken track or transmission (`DamageState.immobile`) or the engine knocked out (`engine` 2) while the tank isn't knocked out. The host reads it from its damage state each step (`FightCrew.disabled`); `CaptureTheFlag` runs the crew's clock (`crewDown`) from the disablement or the knock-out, whichever came first, and shares whether the tank is knocked out (`crewOut`), so the board and the commander can say which.
- A disabled tank stays alive in the fight: it can still be spotted, fired on and knocked out, and still fires. At 30 s the crew bails out: it counts as lost (the debrief's "You were knocked out N times" counts it), a flag it carries drops where it stands, and it leaves remains like a knocked-out tank.
- Mending the tank (Combat → Damage → Repair) stops the clock. A track thrown by driving (refitted by the crew in 12 s) and a stall or a drowned engine (restartable) aren't disablements.
- The AI tanks are unchanged: a tracked AI tank fights where it stands until it is knocked out, then waits 90 s.

### What the crew is told

John (19 December 2026): with the tank or its engine knocked out there shouldn't be any notices about stalling and restarting. In capture the flag, with the engine knocked out (`engine` 2) or the tank knocked out (`quietEngineSigns` in `src/sim/damage.ts`):

- The driver gets no "Engine stalled" sign or board note, and the commander doesn't call "We've stalled! Driver, start her up!". Holding the starter brings none of its signs ("It won't fire", "Starter too hot", "In gear", "Nothing turns"). A guest's tank packet can bring the hit's stall before the damage: a stall caused by a hit is quiet too.
- The damage's own "Knocked out! Combat → Damage → Repair to fight on" and "We're knocked out! Bail out! Bail out!" are left out: capture the flag says "Knocked out! A new tank behind our farm in 30 s" and "We're knocked out! A new tank's on its way!". The hit that did it is still called ("We're hit! Engine's hit!").
- The new tank (or a Repair that stops the clock) no longer also says "Repaired: the tank is fit to fight" and "Repairs done. We're fit to fight.": capture the flag says "New tank: back in the fight" and "New tank! Back into the fight, lads!" (`damageNoteSaid`).
- The crewmate driver (practice or AI) leaves the starter alone on a knocked-out engine, its hands on the tillers ("waiting: the engine is knocked out"), in every mode: before, it cranked the dead engine over and over.
- A tank only disabled by a broken track or transmission still has a working engine, so its stall signs stay; a stall against the held tracks now says "The tracks are held" instead of "Parking brake on" ([damage.md](damage.md#what-a-hit-does)).

## Wrecks

John (2026-12-12): destroyed tanks littering the map isn't great; they should either go when the tank is replaced or leave smaller remains. He chose both, as a row: **Missions → Wrecks → Leave remains** (the default) or **Clear away**.

- A knocked-out tank stays a whole wreck for 30 s, so it is clear what was hit and where: the crew's until its replacement comes, an AI tank's until it burns out (it was until its replacement, 90 s, before 21 December 2026; below).
- A wreck a shell hits again burns out at once, so a wreck blocking a gateway or the bridge can be shot out of the way (John, 21 December 2026). The crew's shells count on any AI tank's wreck, either side's (a direct hit, AP or HE; the gunsight's sign says "Hit: a wreck"); an AI tank driving with no enemy to fight shoots a wreck within 60 m ahead of it on its way, laid as from a halt. The crew's own tank's wreck isn't shot: it goes at its replacement.
- As it burns out, the whole wreck goes (and stops being solid, [tank-collisions.md](tank-collisions.md)). With **Leave remains** a burnt patch with low scraps takes its place, tilted to the ground: the hull's floor broken in two, the engine's burnt block, a thrown track, two road wheels, a hatch in the team's paint (olive or dark yellow, so you can tell whose it was) and the gun's barrel. Nothing on it stands higher than 0.65 m (a Sherman's hull top is 1.8 m), so it hides nothing and is easy to see past. With **Clear away** nothing is left.
- Like the other rows it applies from the next match (Start or a Flag practice shortcut); the host decides it and a guest's press asks the host.
- Model: `src/scene-assets/tank-remains.scene-asset.ts`, about 300 triangles a side, one instanced mesh each side (two draw calls, however many). Pictures: [today's wrecks beside the remains](images/ctf-wrecks/wrecks-now-vs-remains.png), [the remains close](images/ctf-wrecks/remains-close.png), [from a tank driving past](images/ctf-wrecks/remains-from-a-tank.png).

## Headless balance

`test/ctf.test.ts` plays standard matches between equal AI teams on Two Farms, no crew, with different seeds. With 24 matches a size (as CI runs it, about 35 s):

| Size | South captures | North captures | Flags taken | Decided | Mean length |
| --- | --- | --- | --- | --- | --- |
| 3 a side | 22 | 15 | 52 | 16 of 24 | 18:54 |
| 4 a side | 18 | 12 | 54 | 17 of 24 | 19:14 |
| 5 a side | 13 | 11 | 34 | 14 of 24 | 19:09 |

(Numbers since the smoke mortar and aim on the move, 2026-12-10. A 24-match run's south and north differ by chance: over 1,200 matches they are even.) Without a crew a standard match usually runs its full 20 minutes: about one flag in three taken reaches home, and the rest are dropped and returned. A crew that drives for the flag shortens it. CI checks that captures come to at least a quarter of a match each, every match sees at least one flag taken on average, stuck tanks stay rare and the work caps hold.

### The carrier's lane choice (2026-12-10)

Measured with many more matches than CI plays (200 a size, 800 at 5 a side, the same seeds both times), before (main after the bridge fix, #192) and after:

| Size | Captures a match | Decided | Taken flags that got home | Carriers' river crossings by a ford |
| --- | --- | --- | --- | --- |
| 3 a side | 1.25 → 1.19 | 68% → 62% | 52% → 50% | 0% → 9% |
| 4 a side | 0.90 → 0.87 | 58% → 58% | 39% → 38% | 0% → 4% |
| 5 a side | 0.64 → 0.59 | 47% → 45% | 43% → 40% | 0% → 11% |

Captures stay within run-to-run noise (about ±0.1 a match at 200 matches), and the sides stay even (south 442, north 442 captures over all 1,200 matches). Carriers now take a ford when the enemy is seen on the bridge, but that is not often: in 60 matches a size, 56 to 80% of flags dropped were dropped within 220 m of the farm they were taken from, before the carrier reaches the river, and three in four or more carriers were knocked out from behind by the enemy chasing them. Lane choice can't save those; what would is getting the flag out of the farm (the escort, the takers staying to cover the carrier).

### Getting away (2026-12-10)

Most taken flags were lost leaving the enemy's farm. Over 200 matches a size (main after #195), chasers knocked out 92 to 97% of the carriers lost, 66 to 77% of them from behind, at a median of 68 m; the base guns knocked out none of 593. John chose the carrier's smoke mortar and aim that worsens with the firer's speed (rather than making chasers halt to fire). Same seeds, before and after:

| Size | Captures a match | Taken flags that got home | Decided |
| --- | --- | --- | --- |
| 3 a side | 1.19 → 1.66 | 51% → 71% | 62% → 68% |
| 4 a side | 0.87 → 1.35 | 39% → 59% | 58% → 74% |
| 5 a side | 0.63 → 1.04 | 43% → 66% | 44% → 62% |

What each part does (captures a match at 3, 4 and 5 a side): the aim on the move alone, with no corrections on the move, 1.54, 1.37 and 0.89; with corrections still counted on the move, 1.26, 1.01 and 0.65. The smoke adds 0.12 and 0.15 at 3 and 5 a side thrown towards the enemy, about nothing thrown behind the carrier (1.48, 1.35, 0.96), so it is aimed. Run-to-run noise is about ±0.1. Other options measured and dropped: three escorts (0.98 at 4 a side), a 2 s take (0.86), the carrier no longer shot first (0.88). Report and probe: project files `ctf-balance/2026-12-10-getaway-options.md`.

### Spawns (2026-12-12)

Three spawns a side, and fair turns between the teams: see [ctf-spawns.md](ctf-spawns.md#measured-headless-ai-against-ai). The sides' lean (south 54 to 57%) was turn order, team 0's AI always going first in a step; who goes first is now a coin toss each match.

### Breaking a defence (2026-12-12)

John (12 December 2026): defending was too strong; the target is that defenders are overcome on average when attackers outnumber them. Measured with an outnumbered-defence probe (N AI attackers from the south against M AI tanks that only defend the north farm, no reinforcements; "overcome" is the flag brought home or every defending tank out), the attackers almost never won: 0% at 2 on 1 and 3 on 1, 3% at 4 on 2. Why: the takers reached the farm one by one about 250 m apart (the lanes' posts lie at different distances from the flag), never halted to fight (a defender halted in cover spots a moving tank about five times quicker, and fires from the halt), and each base gun knocked out about 0.8 attackers an assault. John chose three AI changes, and the base guns off by default:

1. **Going in together** (`TOGETHER` in `team-ai.ts`): once the takers push, one more than 60 m nearer the flag than the furthest of them halts where it is (job `regroup`) until the others come up level; not within 150 m of the flag. Runners (a personality, below) don't wait.
2. **Fighting near their farm** (`TANK_AI.takerFights`, 450 m): a taker within 450 m of their flag halts to fight what it sees, into cover or halt and fire, rather than driving on firing on the move. Further out it drives on as before: fighting everywhere stalled both teams' takers in the middle (captures 1.57 → 0.15 a match).
3. **Smoke on the farm** (`CTF.screen`): once the takers push and the first is within 250 m of the flag (so the clouds still hang when they all arrive; at 450 m they had gone), the team fires six 75 mm smoke rounds: onto the other team's base guns still in action, the enemy tanks it knows of within 350 m of the flag, and the rest onto the fighting positions nearest the flag, where defenders sit. Once a push. The AI's teams only: the players' tank smokes with its own rounds. Both pages draw the clouds (they are the match's `smoke`).

Outnumbered defence, 200 runs a case (the seeds vary only the shot rolls, so the runs are less independent than the count suggests):

| | 2 on 1 | 3 on 2 | 4 on 2 | 4 on 3 |
| --- | --- | --- | --- | --- |
| Before, guns on | 0% | 0% | 3% | |
| The three changes, guns on | 76% | 22% | 62% | 12% |
| Same, no hull-down places on the farm rise (a map change, not made) | 75% | 26% | 74% | 36% |
| Same, guns off too | 98% | 50% | 72% | 28% |

Whole matches, 4 a side, guns on, 100 a pairing each way round: today's teams 1.00 captures a match (was 1.57), 71% decided (68%); a team that keeps one tank always at home against today's 26% to 34% (was 64% to 4%); two such teams 0.75 captures a match (was none). With guns off (the new default) the CI's 24 matches a size give 1.75, 1.25 and 0.96 captures a match at 3, 4 and 5 a side. The closer odds (3 on 2, 4 on 3) want a map pass next: the farm rise's hull-down places, and covered approaches. Report, probes and personalities (hunter, defender, runner; not used by default yet): project files `ctf-balance/personas/2026-12-12-personalities.md`.

### Match styles (2026-12-12)

John asked to try AI personalities and whether different team mixes add variety. Four personalities (`Persona`, `team-ai.ts`): **steady** (the brain gives it what the team needs, as before), **hunter** (goes after the nearest enemy tank its team knows of within 900 m, first to chase a carrier, never defends or escorts, doesn't back off from unseen fire), **runner** (first to a dropped flag, never defends, doesn't wait at its lane's post, never halts to fight on the way), and **defender** (stays home). Teams with different mixes were lopsided (one hunter or defender swapped in won 64 to 70% of matches against all-steady), so John chose styles where both teams play the same mix: fair, but different matches. **Missions → Style** sets the next match's (`CtfSettings.style`, shared with the guest):

| Style | Mix at 3 / 4 / 5 a side | Captures a match | Knock-outs a match | Minutes | Decided |
| --- | --- | --- | --- | --- | --- |
| Standard | all steady | 1.79 / 1.46 / 1.17 | 14 / 22 / 29 | 18 / 19 / 19 | 63 / 74 / 87% |
| Flag race | runner, steady by turns | 2.00 / 2.00 / 1.90 | 11 / 16 / 19 | 17 / 16 / 17 | 80 / 80 / 80% |
| Brawl | hunter, runner by turns | 1.62 / 1.94 / 1.70 | 14 / 20 / 29 | 18 / 16 / 17 | 59 / 81 / 72% |
| Tank hunt | hunters and one runner (two at 5) | 0.89 / 0.51 / 0.44 | 21 / 31 / 40 | 20 / 20 / 20 | 58 / 42 / 39% |

Headless, AI against AI, 100 matches each, guns off. Flag race is quick with few knock-outs; Brawl fights most in the middle (54 to 63% of knock-outs there, against 43 to 44% in Standard); Tank hunt is a slogging match in the middle (62 to 72%), often a draw. A team with the crew in it has one AI tank fewer: it takes the mix's first letters (`CTF_STYLE_MIX`), the crew standing in for the last, so the runner is never the one left out. The defender isn't in any style: two of them made a farm that was never taken. Report: project files `ctf-balance/personas/2026-12-12-personalities.md`.

### Difficulty (2026-12-21)

John asked for difficulty options when starting a match, every option explained in player-friendly words. HQ's briefing for capture the flag now has a **Difficulty** row first, above Style, Tanks a side and Length (`CtfSettings.difficulty`, Normal by default, shared with the guest in the `ctf` event and asked for in `ctf-ask` like the other settings). Each level sets the two sides' AI crews by the troop's skill levels (`SKILL` in `units.ts`: how quickly they spot, how far off their shots go, and how long they take to lay and reload) and, on Easy, how well the players' own tank's armour holds (`CTF_DIFFICULTY`, `ctfTuning` in `ctf.ts`):

| Difficulty | Enemy crews | Our AI crews | Our armour | Our side won, all-AI, 4 a side |
| --- | --- | --- | --- | --- |
| Easy | Green | Regular | enemy shells 20% weaker | 62 of 80 (lost 7) |
| Normal | Regular | Regular | as before | 27 of 80 (lost 32) |
| Hard | Veteran | Regular | as before | 8 of 80 (lost 63) |
| Very hard | Veteran | Green | as before | 1 of 80 (lost 74) |

Normal is the match as it was before. Headless, AI against AI (the crew's tank an AI one too), 80 matches each, guns off, standard style. The players' own tank counts for a quarter of its side at 4 a side, so with a crew aboard the side's results lean on how well the crew plays: on Hard the crew has to win the fight the AI allies would lose, and on Very hard carry it. The armour on Easy only helps the players' tank (`armour` 0.8: the enemy's penetration against it is 80% of normal); the AI tanks' armour is the same at every level. The Battle tab's tuning (spot, aim, reactions, size, armour) multiplies on top, so the dev menu still tunes a match.

**Help lines.** Every choice on every HQ briefing now has a line or two in plain words (`HqOption`'s third part, `hq-menu.ts`), shown under its row for the choice in effect (`hq-row-<r>-help`), so a player sees what Hard or Flag race means before mounting up. A unit test checks that every option has one, each different, a sentence of at most 110 characters in plain ASCII.

## Sharing

- **`ctf` event** (new, in `MAP_EVENTS`): the host's match state (phase, settings (the Wrecks row's `remains` among them), clock, score, both flags, the crew's time down, the remains left by replaced tanks, the carriers' smoke clouds (where and when each was laid; each page lays a new one as old as the match says), the debrief's counts), sent on a change, when a player joins and every 5 s. The guest's page runs its clock and the crew's fade between them.
- **`ctf-ask`** (new, in `MAP_EVENTS`): the guest's Start, practice shortcut, Stop and settings go to the host, which waits for Two Farms first.
- **PacketType 11 `Units`** carries the AI tanks' places as in a skirmish, the `Carrying` flag set on a carrier, and the guns' places never (they don't move). The fight's roster in the `units` event says which guns are in action.
- The guest's shells at an AI tank or gun are decided on the host like any other shot.

## The Quest budget

- **Draw calls**: two masts with their flags, two carrier pennants, two dropped flags, four guns and four gun wrecks, most hidden at a time; the AI tanks and their wrecks are the skirmish's instanced meshes; the remains are two more instanced meshes, one a side, holding 16 each.
- **Game JavaScript**: a 5-a-side match step took 41 µs on average and 0.14 ms at the 99th percentile on the cloud CPU at 72 steps a second (4 matches, 345,600 steps); 19 steps took over 5 ms (most with no capped work in them, so garbage collection or compiling, the rest long sight lines over new ground). The work caps hold in every step.
- Nothing allocated per frame in the match's step, the brains or the drawing, except the shot records and events, which are rare.

## Departures from the plan

- **AI replacements after 90 s, not 30.** With 30 s, a team that lost tanks taking a flag had them back before the carrier got home, and the headless matches ended with almost no captures; at 90 s attacks can succeed while a lost defence still costs something.
- **The board shows the news, not a standing score.** The score, clock and where each flag is are in the menu's line under the rows, and the board posts each change. Since 12 December 2026 the board also has the score as its objective, the time left, each flag and the crew's own take's countdown ([ctf-zone.md](ctf-zone.md)).
- **The map case** shows the allies, their orders and the enemy tanks the side knows of, and gives orders to the allies from the strip of tabs under it ([troop-orders.md](troop-orders.md), F5.23). It doesn't show the flags yet.
- **Both sides' guns are the enemy gun model**, ours too.
- **The crew's own tank shows no pennant** (it is drawn from inside); the board says the flag is aboard.

## Known gaps

- Most carriers that are lost are still lost leaving the enemy's farm, though fewer since the smoke mortar (above).
- The crew's smoke mortar fires by itself as the flag comes aboard; there is no control in the turret to fire it.
- With more captures the south (the crew's side) scores a little more than the north headless: 869 to 720 captures over 1,200 matches on two sets of seeds (it was even, 442 to 442, before). Every option that let more carriers home leant the same way, so something in the AI or the map favours the south's way home; not yet found.
- Whole wrecks are solid ([tank-collisions.md](tank-collisions.md)) until they burn out; remains are driven over.
- Guns fire with no muzzle flash of their own; their shots show as the tracer.
- Standard matches between AI teams alone often go the full 20 minutes (above).

## Tests

- `test/ctf.test.ts`: the start (flags home, guns dug in, teams), taking (halted, inside the ring, 3 s), scoring and waiting for our own flag, dropping, returning, picking up and going home alone, the crew's replacement and its fade, a disabled crew's 30 s (knocked out meanwhile still 30 s from the disablement; bailing out drops the flag and leaves remains; mended, the clock stops), the AI's reinforcements and Reinforcements off, AI wrecks burning out after 30 s or hit again (by the crew's shell or an AI tank's), an AI tank shooting a wreck in its way, the result by captures and time, the brain's flag jobs (lanes, posts then on together, a taker ahead regrouping till the others are level, defend, carry, chase, recover, escort), base guns off by default, a taker halting to fight near their farm only, the farm's smoke as the takers go in (their guns, known defenders, the places nearest the flag, once), the styles' mixes for both teams (the crew's team one fewer) and the style shared, each difficulty's tuning (harder a step at a time, the dev tuning on top, Normal as before) and the difficulty shared, the guns' arc, fire and one-hit knock-out, a raider holding at our flag, the three practice layouts, the shared state round trip, the smoke mortar (where and when its volleys land, hiding the carrier, shared), aim on the move by speed, the board's news and lines, the commander's call for each note, the brief and the clock's warnings, and the headless matches (`AI_MATCHES=50` for more).
- `test/z-fighting.test.ts`: the masts (with the ring's kerb, small flags and fill), flags, pennants and dropped flags (with their ring of small flags), and either side's remains.
- `test/ctf-zone.test.ts`: the ring's marks, the take's fill, flag and countdown, and the board's lines ([ctf-zone.md](ctf-zone.md#tests)).
- `test/tank-remains.test.ts`: the remains lie low (under 0.65 m, under half a hull's height) within their patch, cost under 600 triangles, and have room for every remains kept. `test/ctf.test.ts` checks that a replaced crew tank and a burnt-out AI wreck leave remains, none with Clear away, at most 16 kept.
- `scripts/xr-smoke-test.mjs` step 6zn (part 4): Team size 3, Base guns on, Flag practice → At their flag, both masts flying, our guns in and theirs out, the commander's brief, placed in the ring, the board counting the take down as the flag comes down its mast and the ring fills, and the flag aboard in 3 s, on the board and called, the smoke mortar's two clouds drawn, the Missions page fitting the menu with its Wrecks row (Leave remains lit), the crew's tank disabled by a track hit (still in the fight, its clock running, "We can't move!" called) then knocked out, and back 30 s after the disablement leaving remains drawn where it was hit, Stop.
- `scripts/net-test.mjs` `sharedHq`: the guest's Difficulty → Hard on the shared briefing reaching the host and lit on both pages, with its help line. `ctfChecks`: the guest's size reaching the host, the guest's practice shortcut starting the match on both pages, the host taking the flag, the guest's board counting the take down and the flag coming down there too, and the guest's page showing it carried with the board's note, the host's smoke clouds laid on the guest's page, the guest's Stop. `ONLY_CTF=1` (or `=lag` for 150 ms) runs just these.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated. Stop at once if you feel unwell.

1. Enter VR alone, driver's seat. Game menu (Y) → **Missions → Team size → 3 a side**, then **Flag practice → At their flag**. The view fades to Two Farms with their farm ahead. Look out through the periscope: their red flag on its mast in the yard, the white kerb round it with small red flags. Say whether you can tell where the ring is from the seat. (The take's fill, the flag coming down and the board's countdown have their own check in [ctf-zone.md](ctf-zone.md#headset-check).)
2. Drive into the ring and halt. After 3 s the board should say "Flag aboard! Drive it home", the commander should call "Flag's aboard! Driver, take us home!" over the intercom, and the red flag leave the mast. (He should also have given the brief as the match started.)
2b. As the flag comes aboard, look round through the periscope: two smoke clouds should be growing near the tank, between it and the nearest enemy your side has seen (15 m behind it if none), and two more 15 s later. Say whether they hide you from their farm, and whether they look right for a tank's smoke mortar.
3. **Flag practice → Carrying home**. Drive for our farm with their two tanks behind. Say whether they chase and fire, whether their shots fall wide while they drive fast and closer when they slow or stop, and whether the board's notes are clear.
4. Reach our blue flag's ring: the board should say "Flag home! That's 1 to us", the commander "Flag home! That's one to us!", and their flag go back on its mast. Say whether you could find our ring easily.
5. **Flag practice → Defend**. Watch their two tanks come for our flag; knock one out (HE or AP) and say whether it is clear when they have it.
6. Let a tank knock you out (or stay in front of a gun): the view fades to black, then 30 s after you're back at one of our spawns in a new tank, fading in, and the board names the spawn. Say whether the fade is comfortable. (The spawns' own check is in [ctf-spawns.md](ctf-spawns.md#headset-check).)
6a. Disabled: in a match, **Combat → Damage → Track** (a broken track). The board should say "Disabled! Keep firing: a new tank in 30 s" and the commander "We can't move! Keep firing, lads! A new tank in thirty seconds!". The tank won't drive, but the gunner can still traverse and fire. About 30 s later the view fades and you're in a new tank at a spawn. Do it again and this time also press **Hit engine** three times about 10 s in: the commander says "We're knocked out! A new tank's on its way!", and the new tank still comes about 30 s after the track went, not 30 s after the knock-out. Say whether 30 s feels right, and whether you'd like a countdown you can see from the seat (beyond the board's note).
6b. Wrecks: drive back to where you were knocked out. Instead of your old tank there should be a low burnt patch with scraps (floor, engine block, a track, wheels, an olive hatch, the barrel). Knock out an enemy tank in a match: it stays a whole wreck for 30 s, then becomes dark-yellow remains. Knock out another and put a second shell into its wreck: it should become remains as the shell lands, the sight's sign saying "Hit: a wreck". Watch an AI tank come up a road on a wreck in its way: it should fire on it and drive on past the remains. Say whether the remains read as a knocked-out tank from the turret and through the gunsight, and whether they still clutter the field. Then **Missions → Wrecks → Clear away**, start again and repeat: the old tank should simply go. Say which you'd keep as the default.
6c. Quiet when knocked out: driver's seat, in a match, **Combat → Damage → Hit engine** twice. You should hear "We're hit! Engine's hit!" and "We can't move! Keep firing, lads!", but not "We've stalled! Driver, start her up!", and see no "Engine stalled" sign or board line. Hold the starter for 5 s: no sign. Press **Hit engine** once more (the third hit through knocks the tank out): only "We're knocked out! A new tank's on its way!", with no "Bail out!" and no Repair note. When the new tank comes, the commander should say only "New tank! Back into the fight, lads!", not "Repairs done" as well. With the AI crewmate driving instead (You → AI crewmate: On, gunner's seat), it should leave the starter alone while the engine is knocked out.
7. **Team size → 4 a side**, **Start** and play a standard match for 5 minutes: say whether Baker, Charlie and Dog look purposeful (one staying home, the rest splitting by the lanes and going in together).
7a. In the same match, watch their farm through the periscope or gunsight as our takers go in: they should arrive together from different sides (one that got ahead waits for the others), halt and fire at what defends the farm when they're close, and smoke should bloom over their farm just before they reach it. Say whether the attack looks like a coordinated one and whether it gets in.
7b. In the same match, when Baker, Charlie or Dog takes their flag (the board says "Their flag's ours!"), follow it on the map case or through the periscope: with their tanks seen near the bridge it should head for a ford, otherwise by the bridge. Say whether its way home looks sensible.
7c. **Style → Flag race**, Start, play 5 minutes: runners should dash for the flags without stopping to fight. Then **Brawl** and **Tank hunt**: hunters should go after enemy tanks across the middle. Say whether each plays differently enough to be worth a row, and which you'd play.
7d. Difficulty: HQ → Missions → Capture the flag. The briefing's first row is **Difficulty**, Normal filled, and a line under every row says what its choice means. Press each difficulty, style, size and length in turn: the line under its row should change to say what that choice does. Say whether every line is easy to read from the seat and makes sense without knowing the game. Then **Hard**, MOUNT UP and play 5 minutes: enemy tanks should spot you sooner and hit you more often than on Normal. Then **Easy**: they should be slower to fire and miss more, and your tank should shrug off more hits. Say whether the four levels feel different enough.
8. **Base guns → On**, Start. Gunner's seat: find their base guns at their farm through the gunsight and knock one out with HE. Say whether the guns are easy to see.
9. **Team size → 5 a side**, **Start**, press **X** for the perf HUD with several tanks in view: report the frame time.
10. **Start** a short match (Length → Short) and play to its end, listening to the commander: say whether his calls are clear over the tank, come at the right moments, and never pile up (the five-minute warning comes at 7:00 on the clock).
11. With two players: the guest presses **Flag practice → At their flag**; both should see the same match, the host halting takes the flag on both pages, and the guest's **Stop** ends it for both. The guest should hear the commander's brief and "Flag's aboard!" too.
