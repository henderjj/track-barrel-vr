# Solid tanks

John's note (2026-12-20): "There are certain objects that you can drive through and they appear inside the tank, such as flag poles and other tanks. … It would make sense for collisions to be enabled for tanks, but we'd have to be careful about how the AI handles it, where tanks start, and what happens when they do collide." The first half, nothing showing inside the hull, is [hull-inside.md](hull-inside.md). For the second John picked **solid, both just stop**: tanks stop against each other as against a wall, with the bump's sound and shake, no damage, and the AI backs off and goes round.

## What the crew sees

- Drive into an AI tank, an enemy tank, a lorry, a convoy truck, an anti-tank gun or a wreck and the tank eases into a stop against it as it does against a house's wall: the same braking, the same bump and shake, nothing broken. Backing away or turning away always works. Brushing past alongside doesn't slow the tank.
- A flag's mast, a dropped flag's stake, the slalom posts, the range's boards, smoke and the crater-like remains capture the flag leaves are still driven through.
- AI tanks stop short of the crew's tank and of each other. One that runs into another backs off a little and comes on again a little aside; which one gives way: the one meeting the crew's tank, the higher of two friends (the same order as following), or either of two enemies on a coin toss. A friend standing in the way (halted to fight, holding, or a carrier waiting at home for its own flag) backs aside to let the mover by instead.
- An AI tank that touches another at a slant slides along it rather than stopping dead.
- An AI tank steers round a wreck, a base gun or a tank standing still as it steers round a house. Where there is no way round, as on the bridge or in a walled lane, it drives up to the wreck and after a second shoves it ahead at walking pace, 2 m/s; a wreck shoved into a parapet or wall slides along it instead. Its road plan counts a stretch past a wreck as 20 s longer, so a short way round wins.
- Crossing a bridge, AI tanks keep to their own side of the deck (1.7 m left of the middle), so two meeting on it pass each other.
- The enemy's tanks and lorries on their routes (the combat scenario, hold the hill, the ambush) and the convoy's trucks stop and wait while the crew's tank is in their way, then go on.
- The crew's tank can't shove a wreck: it stops against it. In capture the flag an AI tank's whole wreck burns out to small remains, which are driven over, 30 s after it is knocked out, or at once when a shell hits it again: the crew can shoot a wreck out of their way, and an AI tank with no enemy to fight shoots one ahead of it (below, "Scoring back up"). The crew's own wreck goes when their new tank comes. In a skirmish wrecks stay for the fight.

## How it works

- `src/sim/tank-contact.ts` (engine-free): every solid is a rectangle seen from above (`Hull2`), with shapes for the crew's tank (its outline's extent), an AI or enemy tank, a truck or lorry, and a gun. `hullGap` is the separating-axis gap between two; `moveBlocked` refuses a move that brings a hull nearer than 0.3 m to another while the gap is closing, so a move that opens it always goes and two placed overlapping can part.
- The crew's drive (`src/sim/tank-drive.ts`) meets the solids the host gathered this frame (`gatherSolids`) as it meets the map's obstacles: each solid is added to the near obstacles as a wall box, its four corners are also tested against the tank's footprint (so a corner can't slip between two outline points), and the push-out moves the hull off any it overlaps.
- The systems that own the movers register sources (`addSolidSource`): `units-system` (fight tanks, base guns, wrecks, the troop), `enemy-system` (guns, and the tanks and lorries on their routes) and `escort-system` (the trucks). `drive-system` gathers them before each drive step on the host.
- The AI (`src/sim/tank-ai.ts`): `hullBlocker` refuses a move into another hull, then tries the move straight on (a turn that would swing its tail into a hull beside it waits), then a slide along the other hull; `giveWay` and `backAside` decide who backs; `clearWay` adds wrecks, guns and standing tanks to the look ahead; `shove` and `slide` move a wreck; `shoveAlong` marks a wreck on a bridge's way, which it neither steers round nor is pushed off by. The road planner (`src/sim/road-graph.ts`) costs a stretch within 4 m of a wreck 20 s more.
- `src/sim/units.ts` (the F5.19 troop), `src/sim/enemy-guns.ts` (route movers) and `src/sim/escort.ts` (trucks) check the crew's tank, and the troop each other, with `moveBlocked` and hold their place when blocked.
- `src/sim/map-bridges.ts` `bridgeLane`: the point an AI tank crossing a bridge steers for.

Everything runs on the host, which already decides where every AI tank, enemy and truck is; nothing new goes over the network. The bump's sound and shake are the drive's own, so the guest hears and feels them as for a wall. All allocation-free in the step.

## Where tanks start

Capture the flag's spawns are 28 m apart in a column with the crew at the rear ([ctf-spawns.md](ctf-spawns.md)), skirmish starts 30 m apart in a line, and a replacement takes the first slot with nobody within 15 m, so nobody starts inside another. The enemy's tanks on routes and the convoy's trucks start apart as before.

## Numbers

| | |
|---|---|
| Contact margin, AI movers | 0.3 m |
| AI tank as a solid | 2.9 m wide, 5.9 m long |
| Truck or lorry; gun | 2.3 × 6.4 m; 2.6 m wide, 1.0 m ahead and 3.1 m behind its pivot |
| Giving way | backs 2 s, then 5 s steered 0.4 to 0.8 rad aside |
| Shoving a wreck | after 1 s pressed, at 2 m/s; its middle stops 1.45 m from a wall |
| Slide along a hull | when at least 30 % of the move goes along it |
| Steering round a standing tank | under 0.5 m/s; slowed to 2 m/s only within 10 m of it |
| Road plan past a wreck | +20 s within 4 m |
| Bridge lane | 1.7 m left of the middle, from 14 m off an end |

## What it does to the AI's games

Headless, 100 capture the flag matches a size (seeds 2000 on), against main the same day:

| a side | captures a match, main → solid | decided | sides (captures S/N) |
|---|---|---|---|
| 3 | 1.67 → 1.49 | 77 → 65 % | 80 / 69 |
| 4 | 1.35 → 1.05 | 70 → 72 % | 57 / 48 |
| 5 | 1.07 → 0.89 | 72 → 70 % | 40 / 49 |

About half the loss at 4 a side is tanks queueing behind each other in gateways and on the bridge, and half wrecks in the way; giving way, sliding, the bridge lanes and shoving won back about half of what solid tanks first cost (0.60 a match at 4 a side before them). The skirmish's and capture the flag's stuck-tank checks pass at every size. Tuning capture the flag back up was a choice for John (below).

### Scoring back up

John (21 December 2026) picked from the options: wrecks burn out to remains after 30 s instead of at the replacement (90 s), and a flag is taken in 3 s instead of 5 s; then asked for a third, a second shell hit turning a wreck into remains so you can shoot the way clear. All three are in ([ctf.md](ctf.md#wrecks)): `CTF.burnOut` 30 s and `CTF.takeFor` 3 s in `src/sim/ctf.ts`; `AiFight.hitWreck`, `burnOut` and `wreckAhead` (a wreck within 60 m ahead and 4.2 m of its line, nothing of the map between) in `src/sim/tank-ai.ts`; a shell face for each AI tank's wreck in capture the flag (`AI_WRECK_TARGETS` in `src/sim/ballistics.ts`, posed by `units-system`).

Headless, 160 matches at 4 a side (seeds 2000 to 5039), flags taken and captured:

| | takes | captures |
|---|---|---|
| main (solid tanks) | 305 | 175 |
| wrecks burn out at 30 s | 329 | 183 |
| take in 3 s | 300 | 178 |
| AI tanks shoot wrecks in their way | 333 | 204 |
| all three | 337 | 190 |

And 100 matches a size, captures a match: before solid tanks → solid tanks → all three.

| a side | before solid | solid | all three |
|---|---|---|---|
| 3 | 1.67 | 1.49 | 1.68 |
| 4 | 1.35 | 1.05 | 1.20 |
| 5 | 1.07 | 0.89 | 0.85 |

A 160-match run varies by about ±15 captures, so the single changes are each small and the shooting may be the biggest; together they win back all of 3 a side's loss and half of 4 a side's, and nothing measurable at 5 a side, where more defenders, not wrecks, stop most carriers (40 % of takes reach home).

## Tests

- `test/tank-contact.test.ts`: the gap and blocked rules, the crew's tank stopping against a tank ahead and backing away, a corner met at 45°, pushed out of one placed inside, driving past alongside unslowed, a 5-a-side skirmish in which no two hulls ever overlap, an AI tank stopping short of the parked crew tank and getting round, an enemy route tank and a convoy truck waiting for the crew's tank and going on.
- `test/tank-ai.test.ts` and `test/ctf.test.ts`: the whole-match checks (results, sides even, no stuck tanks) with solid tanks.
- `scripts/xr-smoke-test.mjs` (part 4, capture the flag's 5-a-side start): `window.__drive.solids()` reports the nine AI tanks as solid to the crew's drive.

## Headset check

On a Quest 3 after the deploy, with the cache cleared, seated.

1. Enter VR alone, driver's seat. Game menu (Y) → **Dev menu → Battle → Skirmish size → 3 a side**, then **Skirmish on Two Farms → Start**. Before the teams move off, drive slowly into Baker beside you: the tank eases to a stop against it with a bump, nothing showing inside the hull. Back off and turn away: say whether it feels like a wall.
2. Park across Baker's way as it drives off: it stops short of you, backs a little and goes round. Say whether it looks natural or silly.
3. Drive past a tank alongside, close: no slowing, no bump.
4. **Dev menu → Missions → Flag practice → At their flag**: drive through their flag's mast: still driven through.
5. In a skirmish or capture the flag, watch AI tanks meet on the Two Farms bridge: each keeps to its side and they pass. If a wreck is on the bridge, watch one shove it along.
6. **Dev menu → Missions → Escort a convoy → Start**: stop on the road and let the lead truck catch up: it stops behind you and waits until you go on.
7. Game menu (Y) → **Dev menu → Combat → Enemy tanks → Meet B**: park in its way before it halts: it stops short of you.
8. Drive into a wreck: the tank stops against it (it can't shove).
9. In capture the flag, knock out an enemy tank and put a second shell into its wreck (AP or HE): it becomes low remains as the shell lands, and you can drive over them. Say whether it reads as the wreck burning out or as it simply vanishing.
