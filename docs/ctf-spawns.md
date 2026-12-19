# Capture the flag: spawns

John, 2026-12-12: "At the start of a CTF game all the tanks are on top of each other. There should be multiple spawn points that help reduce spawn camping." The layout was drawn for him first ([Capture the flag spawns](https://claude.ai/artifact/39KV6et9erXa8EvsmCNDuh)). He took option A, three spawns a side, and asked for three tanks at the back spawn at five a side, in a column, with the AI letting the tanks in front go first.

## Why the tanks piled up

Every tank of a team started in one line abreast, 30 m apart, at its start line in the wood behind its farm. That wood has a single 28 m gap and the 6 m back track through it. Within 10 s of the start the AI tanks had squeezed onto that track, some less than a metre apart, and then queued through the farmyard for about 40 s. Every replacement tank also appeared on that same line.

## What players experience

- **Three spawns a side**, all behind the team's flag (never nearer the middle than it):
  - the **back spawn**, the old start line in the wood mouth behind the farm (0, 730 for the south), out by the back track into the farm;
  - the **west and east spawns**, 330 m either side of it and a little nearer the farm (±330, 660), in the open behind the base guns. Each has a new farm track out to the corner where its flank track enters the south-west wood (west) or starts its climb to the ridge (east), so its tanks reach their lane without passing through the farmyard.
  - The north's are the south's turned half round, so its left (the east) matches the south's west.
- **The start**: the side spawns take one AI tank each, the back spawn the rest: 3, 1 and 1 at five a side, 2, 1 and 1 at four, one each at three, both teams alike. An AI tank goes to its own lane's spawn where it can (its slot in the team brain: middle, left, right). Each spawn's tanks stand in a **column** along its way out, 28 m apart. The front tank (the lowest id) drives off first, and each one behind follows a friend driving ahead, no faster. The crew's tank is at the **back of the back spawn's column**, so the AI never waits for it while the crew starts the engine.
- **Replacements** (the crew's after 15 s, an AI tank's after 90 s): at a spawn with no live enemy tank within **300 m**. An AI tank takes its own lane's spawn if that is clear, the crew the back spawn if clear. Otherwise the clear spawn farthest from the nearest enemy, and if none is clear, the farthest anyway. The tank goes in the spawn's first slot no other tank is within 15 m of, starting from the spawn itself. The board says where: "A new tank at the east spawn: back in the fight". This is the spawn camping fix: an enemy waiting by one spawn sees nobody come out of it.
- The board's knock-out note now says "A new tank behind our farm in 15 s" (it can't yet know which spawn).
- **The farm gate's watch position** moved 16 m east of the road out of the north gateway. A defender halted there sat on the road, and the next tank out through the gateway drove through it.

## Numbers

| What | Value |
| --- | --- |
| Spawns a side | 3: back (0, 730), west (−330, 660), east (330, 660) for the south |
| Spawn to spawn | 330 m (back to side), 660 m (side to side) |
| Column gap | 28 m (`CTF.spawn.gap`) |
| Enemy keeps a spawn shut within | 300 m (`CTF.spawn.clear`) |
| A slot is free with nobody within | 15 m (`CTF.spawn.room`) |
| New tracks | 2 a side, about 215 m each, joining the flank tracks |

## How it works

- `MapTeam.spawns` (new, `src/sim/maps/map-def.ts`): a team's spawns in lane order. Two Farms sets them (`src/sim/maps/two-farms.ts`), and their tracks join `SIDE_TRACKS` and the road graph. A map without them falls back to its start.
- `src/sim/ctf.ts`: `ctfSpawns` (each spawn and its slots), `spawnSlots` (the column, falling back to a line abreast where a slot is in a wood), `startSpawns` and `ctfStartPlaces` (the start), and `CaptureTheFlag.spawnFor` and `slotAt` (a replacement's spawn and slot). `crewBack` gained the spawn's name.
- `src/sim/tank-ai.ts`: an AI tank's brain slot now counts past the crew in the crew's own team only. Before, the north's first two tanks with the crew in the match shared slot 0, so the north's lanes came out middle, middle, left, right, middle.
- `src/sim/tank-ai.ts`, fair turns (below): `AiFight.start` draws from the seed which team goes first where both are due in one step, and the trees and brains swap the lead each round.
- Nothing new goes over the network: the host places tanks as before.

## Fair turns

The balance run found the south winning about 60% of the 4-a-side matches with the spawns (54 to 57% before them, the lean earlier threads saw and couldn't place). It was turn order. Both teams start alike, so their tanks meet alike, and whichever team's behaviour trees and team brain go first in a step acts first. That was always team 0. Changing only which team went first flipped the lean to the north at the same 60%. Two changes:

- The trees take each pair of tanks the other way round each round (0, 5, 1, 6... then 5, 0, 6, 1...). The brains also swap which thinks first each round. Before, both swaps happened within a round, so team 0 always led.
- Which team leads at the start of a fight (trees, brain, plans and fire) is drawn from its seed, a coin toss each match.

Over many matches the sides come out even. In any one match one side still goes first, but with the crew playing, the crew's own driving breaks the symmetry anyway.

## Measured (headless, AI against AI)

Before, 20 matches at five a side: within 10 s of the start, three pairs of a team within 15 m and two tanks 0.2 m apart. After: no two tanks of a side within 20 m for the first 25 s (now a unit test), and the columns keep about 27 m apart out along their tracks. Before the change, AI tanks rarely camped a spawn anyway: 4 of 513 replacements were knocked out within 30 s. So the spawn rule matters most for the crew.

Balance (200 matches a size on two seed sets, AI against AI, main against this change with fair turns):

| Size | Captures a match | Decided | River crossings by a ford | South's share of captures |
| --- | --- | --- | --- | --- |
| 3 a side | 1.66 → 1.67 | 68% → 65% | 24% → 52% | 55% → 49% |
| 4 a side | 1.33 → 1.59 | 73% → 72% | 17% → 46% | 55% → 52% |
| 5 a side | 1.02 → 0.87 | 63% → 56% | 26% → 60% | 52% → 55% |

All sizes pooled, the south takes 51.5% of captures (849 to 798), within noise of even. The side spawns send a tank down each flank lane from the start, so the fords now carry about half the crossings instead of a fifth, and the bridge is no longer the whole fight. At five a side the first capture comes later (12 min against 10) and a few more matches end level. At four a side there are more captures. The probe is `ctf-balance/ctf-probe.test.ts` in the project files.

## Tests

`test/ctf.test.ts`, "the spawns": three a side, the north's turned half round, every slot on clear ground in a column, all behind the flag and over 300 m apart; the start's 3/1/1 (and 2/1/1, 1/1/1), the crew at the rear and lower ids in front; no two tanks of a side within 20 m for the first 25 s; the crew coming back at the clear spawn farthest from an enemy parked by the back spawn; an AI replacement at its own lane's spawn, then elsewhere with the crew parked there, never on a friend. `test/two-farms-map.test.ts` checks the new tracks and spawns are half-turn symmetric with the rest.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated.

1. Game menu (Y) → **Missions → Team size → 5 a side**, **Start**. You should be at the back of a column of three in the wood behind our farm, the two ahead driving off one after the other without bumping. Through the periscope (or on the map case) one more of ours should leave from the west and one from the east, each on its own track. Say whether the start looks orderly.
2. Get knocked out with no enemy near our farm: after 15 s you should be back at the back spawn and the board should name it. Say whether you could tell where you were.
3. Get knocked out while an enemy tank is near our farm's west side (or watch the map case when one is): you should come back at the east spawn, out of its sight. Say whether you ever came back under fire.
4. On the map case, find the new farm tracks from the side spawns to the flank tracks. Say whether the spawns are easy to find.
