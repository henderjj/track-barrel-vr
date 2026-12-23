# Tank tactics: sizing up a fight, nerve and tactics

John's ask (2026-12-22): "In battles/CTF can the AI make a judgement on whether the opposition tank is in an advantageous position (cover, direction of approach) or not and decide whether to move to cover or position to take a shot? Could some AI be braver than others to give variety?" Then, from a list of seven more tactics, "Add 1, 2, 3 and 5": shoot and move, front armour to the threat, bait and flank, and smoke when hit.

This builds on the tank AI ([tank-ai.md](tank-ai.md)) and runs wherever it does: Battle → Skirmish and capture the flag ([ctf.md](ctf.md)), on both teams.

## What players see

- **Each AI tank sizes up its fight** every step it has an enemy in sight: how much of itself the enemies laid on it can see (nothing, the turret only when it is hull-down, or all of it), from which side (front, side or rear), how far, and how likely a hit there is to get through its armour; and the same for its own shot at them, with a share of its friends' shots at the same enemy. The ratio is its **edge**.
- **Some tanks are braver than others.** Each AI tank has a **nerve** from 0 (wary) to 1 (bold), spread evenly across a team so every team has the same mix, shuffled by the fight's seed. CTF's hunters are a little bolder, defenders a little warier. The skirmish brief names each ally's: "Baker (bold) and Charlie (wary) are with you."
- **Outgunned, it moves.** A tank whose edge is poor (below 1.1 for the warier, 0.35 for the boldest):
  1. takes **better cover** if a fighting position within 140 m (50 m for the boldest) faces the enemy and is not much nearer it;
  2. else **goes round its side** (flanking) if it is bold enough and the enemy shows it a strong front or is hull-down;
  3. else, if wary, **pulls back**.
- **Front armour to the threat.** A halted tank turns its hull to face the most dangerous enemy that can see it (its thickest plate, the glacis), and the target it fires at is the most dangerous one, not the nearest. It pulls back in reverse, front still to the enemy, and the shoot-and-move leg backs straight out the same way.
- **Shoot and move.** After 2 to 4 shots from one spot (fewer for the wary) while an enemy can see it and is firing back, a tank drops back 10 m out of sight and comes up 18 m along, or at a fighting position within 45 m that faces the enemy. Not again for 25 s.
- **Bait and flank.** When a friend is already laid on the same enemy, a tank with nerve of at least 0.35 goes round that enemy's side: towards a spot 80° off its nose, 250 to 450 m from it, in legs of up to 200 m. Its friend holds the enemy's eye (and counts as a little braver while it does). One flanker an enemy. It stops once it sees that enemy 60° or more off its nose, or after 35 s. A tank with nerve 0.7 or more goes round alone.
- **Pull back, lie low.** A tank whose edge falls below 0.5 (0.12 for the boldest; higher straight after a hit) while under fire reverses 35 m (20 m bold) front first, the way clear behind it, then lies low 10 s before it looks again.
- **Smoke when hit.** A tank hit while pulling back, or tracked so it can't move, fires a smoke bomb from its turret's 2-inch mortar: a cloud 35 m towards the enemy (at most half way), which blocks sight both ways for the usual 56 s. Two bombs a tank, 15 s apart. Players see the cloud grow where it lands; the board says nothing.
- **Wrecks on the bridge.** A tank held up behind a wreck (on the bridge, most often) now plans round it and tells the friends near it to do the same, instead of the whole team queuing.

## How it works

- **`src/sim/tank-tactics.ts`** (engine-free) holds the sums and the numbers. `killChance(seen, aspect, turretAspect, range)` is the share of a tank a gun sees from that side (`shownArea`) times the chance a hit gets through there (`throughShare`: each plate's thickness and slope against the 75 mm's penetration at that range, with a spread, from the damage model's `ARMOUR`), falling off with range (halved at 600 m). A track hit counts as half a kill. `nerveSpread` gives a team its nerves, `byNerve` picks a number between a wary and a bold value.
- **`src/sim/tank-ai.ts`**: `sizeUp` runs before each tank's tree each step: its threat (the enemies who see it and are laid on it, a moving one counting 0.3), its own chance (plus half its friends' on the same target), the edge; then `choose` picks a tactic when it is fighting here and has no order, flag or job that says otherwise. The tree gained branches after "ordered": pulling back, shoot and move, going round; in "enemy in sight": into better cover before cover near, then halt and fire facing the threat; and lying low last. A new driving intent backs a tank to a point with its front to the enemy.
- Tactics stay off while a fight is told to hold (the AI driver's jobs in a crew's tank, [ai-driver-jobs.md](ai-driver-jobs.md)) and for the base guns. The nerves come from their own random sequence, so a fight's shots fall as before.
- `tacticsSwitch` turns each tactic off for the tests and for measuring.

## Sharing

The host runs the fight as before. A smoke bomb goes to the guest as a fight shot (the `unit-shot` event) with the result `'smoke'`, landing where the cloud grows; the guest draws the cloud, no tracer. Nothing else new goes over the network: positions, turrets and the hook's tactic come in the units packet as before.

## The numbers

All in `TACTICS` in `src/sim/tank-tactics.ts`; a pair is [wary, bold].

| Number | Value |
| --- | --- |
| Hold and fight while the edge is at least | 1.1, 0.35 |
| Pull back below | 0.5, 0.12 (+0.3 within 10 s of a hit) |
| Better cover within | 140 m, 50 m, facing within 0.8 rad, at most 40 m nearer |
| Flank: nerve at least | 0.35 with a friend laid on, 0.7 alone |
| Flank: worth it when the enemy's nose points within | 50° of it, or it is hull-down |
| Flank: aim / done / give up | 80° off its nose 250 to 450 m out / 60° / 35 s, then 25 s rest |
| Shoot and move after | 2 to 4 shots; back 10 m, along 18 m, 14 s at most, 25 s rest |
| Pull back | 35 m, 20 m in reverse, 12 s at most; lie low 10 s; 20 s rest |
| Smoke | 2 bombs, 15 s apart, 35 m out, 1.5 s flight |
| Wreck held up | 10 s behind one, or stuck within 30 m of one: plan with wrecks 15× dearer for 90 s, friends within 30 m too |

## Headless balance

AI against AI on Two Farms, 100 skirmishes a size, main against this branch:

| Size | Main: south/north, mean length | With tactics |
| --- | --- | --- |
| 2 a side | 67/33, 5.2 min | 54/46, 5.0 min |
| 3 a side | 48/52, 5.4 min | 49/51, 6.1 min |
| 4 a side | 38/62, 6.0 min | 48/51, 1 draw, 7.0 min |
| 5 a side | 50/50, 6.2 min | 55/45, 7.6 min |

Fights run about 1 to 1.5 minutes longer at 3 a side and up, as tanks give ground and come back. A tank fires smoke 0.2 to 0.6 times a fight. A team now attacks after 300 s of meeting even while its line is in contact (`TEAM_AI.attackBy`), or the longer fights ran to the 12-minute draw (22 of 40 at 5 a side before it).

Capture the flag, 4 a side, 80 matches each (measured before the last driving fixes below), barely moved: regular against regular 28/26/26 won/lost/drawn (main 28/23/29), 0.59 and 0.58 captures a side; regular against veteran 11/50/19 (main 8/60/12).

## Known gaps

- **Stalls.** A tank stuck (not moving with somewhere to go) for 30 s or more, in 100 skirmishes: 4 a side 6 (main 6), 5 a side 3 (main 0), none at 2 or 3 a side. Half of the 4 a side ones are the north farm's gateway at the start, as on main; the rest are at the bridge's ends, where tanks backing and coming round meet a wreck. Measuring this found three older driving faults, fixed here: a tank sliding off a wreck into a bridge's parapet end stood there for good, never pressing the wreck long enough to shove it; a tank held up on its way was told to make way for a friend queued behind it and backed into it; and a wreck shoved into another wreck on the deck stopped dead (it now pushes up to two more). Tactics' straight legs (going round, shoot and move, pulling back) now keep out of water and clear of wrecks and friends; a flank drove into the river off a ford once.
- The AI does not know where an enemy it can't see is; a hidden enemy adds nothing to its threat until it fires or is spotted.
- Smoke is the tank's own; nobody calls for smoke for a friend, and the AI does not drive into smoke on purpose.
- The crew's own tank (the players) is sized up like any enemy: the AI reads its hull and turret from its pose.

## Tests

- `test/tank-tactics.test.ts`: the sums (shown area, plates glancing, the glacis at 44°, turret front against side at 1000 m, side beats front beats hull-down), the nerve spread and words, each team's mix the same, the brief's words; then fights on open ground: an AI tank faces the more dangerous enemy rather than its target, a wary tank hit pulls back front first and fires one smoke bomb (whose cloud blocks sight), a bold one stands and fires, bait and flank (the bold friend goes round, the other holds), shoot and move, better cover, and every tactic off.
- `test/tank-ai.test.ts`: the old branches and the headless balance still pass with tactics on.
- `scripts/xr-smoke-test.mjs` step 6zm (part 4): every AI tank in the hook has a nerve and a tactic, and Baker's smoke bomb (the `__units.fightSmoke(by, at)` hook) grows a cloud on the page.
- `scripts/net-test.mjs` `skirmishChecks`: the host's Baker fires a smoke bomb and its cloud grows on both pages.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R), seated. Stop at once if you feel unwell.

1. Enter VR alone, gunner's seat. Game menu (Y) → **Battle → Skirmish size → 3 a side**, then **Skirmish on Two Farms → Contact**. Read the board's brief: each ally should be named with a word, wary, steady or bold.
2. Watch the enemy through the gunsight or periscope for a couple of minutes. Say whether you see an enemy tank turn its front to you when it halts, back away front first, or come up again somewhere a little along after a couple of shots.
3. Hit an enemy tank without knocking it out (a track, or a bounce). Say whether it backs off, and whether a smoke cloud grows between you within a few seconds.
4. Watch your allies. Say whether one of them ever drives round an enemy's side while another keeps firing at it, and whether the bold ones push and the wary ones hang back.
5. **Restart** with **5 a side** and play one to the end. Read out the menu's line, and say whether any tank sat still for a long time at a bridge end.
6. Press **X** for the perf HUD during a 5 a side fight with smoke in view: report the frame time.
7. With two players: when an AI tank fires smoke, both should see the cloud in the same place.
