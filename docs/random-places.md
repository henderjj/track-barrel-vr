# Random enemy places and routes

F5.7b, the second half of F5.7 (randomised targets, routes and weather), after the weather in [weather.md](weather.md) (F5.7a, with F5.11's night and fog). John's ask of 2026-12-21: "Work on F5.7/F5.11 next and look at anything else needed to complete that game mode." So that a crew can't learn a fight by heart, each fight that has enemies puts them somewhere a little different each time it starts.

## What players see

- **Advance to contact** and **Advance with a troop** (the training area): each of the three anti-tank guns is dug in at one of three places: where it always was, or one of two others. Each other place keeps the old rules: off the lane on open ground, hidden from the start, seeing the lane from somewhere up it, and its whole shield in the crew's view from there. Gun A may now be close to the lane (at 160 m) or far out on the lane's right (460 m off, the first gun on the right); gun B nearer the lane or further north; gun C out in the north-west, or near the start's left where gun A used to be. Any two guns stand at least 60 m apart, whatever places they draw. That is 27 layouts.
- **The patrolling tanks** (the advance and the convoy escort) come up anywhere on their rounds, driving either way, instead of always at the same end.
- **Hold the hill**: any two of the four attackers come in the first wave, the other two in the second. The first wave's call says where they come from ("Enemy tanks coming from the east and the west"), and so does the second's note. Whichever comes first, the crew still has most of a minute in hand once hull down before the first could see it (a test times each attacker as if it came first).
- **Ambush a column**: the column comes up to half a minute late (up to 150 m further back along the road at its 18 km/h), so the wait behind the wall is never the same.
- Unchanged on purpose: the range run's and the biathlon's targets (their times are for comparing runs; the biathlon already draws its board ranges), and capture the flag and the skirmish (their AI tanks already fight differently every game).
- `?random=0` turns all of it off, as it does Random weather: every enemy where it always was. The browser tests load with it.
- **Dev menu → Combat → Enemy guns → Move** digs the three guns in at places drawn afresh (never all where they were), whatever `?random=0` says; the line under the row says which ("Guns at places 3, 1, 2"). Meet A, B or C then parks the tank where that gun first sees it from its new place.

## How it works

- Each `EnemyGunSpot` in a map may list `alts`, its other places ([training.ts](../src/sim/maps/training.ts)). `placeGuns(places)` in [enemy-guns.ts](../src/sim/enemy-guns.ts) swaps `ENEMY_GUNS` to them (everything that reads a gun's place reads it live) and tells `onGunsPlaced` listeners: EnemySystem moves the guns' shields for the shells. A map change puts every gun back at its first place.
- The battery's `places` is the dice (EnemySystem sets `Math.random`, or null with `?random=0`; the tests use a seeded one or none). Starting the guns draws their places; starting the patrolling tanks puts each anywhere on its round there and back; starting the column puts it up to `COLUMN.late` (150 m) further back. With no dice each is as before. The fights' own seeds (`SCENARIO.seed`, `HILL.seed`, `AMBUSH.seed`) still make the fall of shot the same for the same play; the places are drawn apart from them.
- **Shared**: the host draws. The guns' places ride in the `enemy` event (`places`, one number per gun; a message from an older page has every gun at its first place); the tanks' and the column's starts are their `d`, shared already. The hill's waves ride in the `hill` event (`waves`; older or broken messages get the usual waves). No new events. A guest's Move asks the host (`enemy-ask` with `places`).
- Hook: `window.__enemy.state().places`, `window.__enemy.placeGuns(places | null)`.

## Tests

- [test/random-places.test.ts](../test/random-places.test.ts): every gun's other places meet the old rules and keep 60 m from every other gun's places and the patrol routes; `placeGuns` moves the guns, their shields and listeners and a map change resets them; draws cover the places, the tanks' rounds both ways and the column's lateness, and none with no dice; the places and the waves are shared and read back, older messages included; the waves deal every attacker once; the wave notes.
- [test/hill.test.ts](../test/hill.test.ts) times every attacker as if it came in the first wave.
- [test/map-hash.test.ts](../test/map-hash.test.ts) keeps hashing the guns' first places only, so it still proves they haven't moved.
- XR (part 2, the enemy guns): Move digs the guns in elsewhere and the menu says where; with gun A at its third place, Meet A parks the tank where it sees it, and AP on its shield there knocks it out.
- Net (part 1, the enemy guns): a guest's Move puts the host's guns elsewhere, drawn there on both pages.

## Not done

- The convoy escort's guns keep their places: the map's woods and fields are laid out clear of them, so other places there would mean redrawing the map. Its patrolling tanks do start anywhere.
- No other places for the range's targets or the biathlon's boards (see above).

## Headset check

After the deploy, with the cache cleared (Ctrl+Shift+R):

1. HQ → Battle → Advance to contact → MOUNT UP, then drive up the lane. Note where the guns fire from. Leave to HQ and start it again two or three times: the guns should come from different places, sometimes one far out on the right.
2. Every gun you meet should be on open ground you can see from the lane where it first fires, never hidden behind a rise or a house when it shoots.
3. Dev menu → Combat → Enemy guns → Move. The line under the row says "Guns at places ..." Press Meet A, Meet B and Meet C in turn: each parks the tank where that gun sees it from its new place. Knock one out with AP to check its shield is where the gun is drawn.
4. HQ → Missions → Hold the hill, two or three times: the first two tanks should come from different directions each time, and the sign should say where from.
5. HQ → Missions → Ambush a column, two or three times: the column should come along the road after a different wait each time.
6. With a crewmate: start Advance to contact from HQ. Both of you should see the guns in the same places, and a shell from either seat should knock out the gun where it is drawn.
