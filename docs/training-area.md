# Tidy the training area (F5.17)

From the [maps plan](maps-plan.md#f517-tidy-the-training-area-s): once the biathlon (F5.13), Hold the hill (F5.14), the ambush (F5.15) and the escort (F5.16) had maps of their own, the training area still carried what they had left behind. This tidies it up.

The training area now holds free drive, the range and range run, Battle (Advance to contact, Advance with a troop, the Meets), damage practice and the map course. Every other mode plays on its own map ([world-map.md](world-map.md)).

## What changed

- **The obstacles come back.** The ground's random rocks, walls and houses come from one seed (4417), and while the biathlon course's field, its two firing lanes and the hold hill stood on the training area, the ones that would have landed on them were taken out. Those fields have been gone since F5.13 and F5.14, so those obstacles are back: 17 more (8 rocks, 6 walls, 3 houses), most of them east of the range where the course's field and the hold hill were, and a few far out to the north-west, where the firing lanes ran on into the next tile. The area now has the 40 rocks, 10 walls and 8 houses its seed was meant to give, as well as the near-start boulder, wall and house and the lane's cover walls. Every obstacle that was already there stays where it was.
- **The ambush's old wall is gone.** The 30 m wall north-west of the range that the ambush was fought from (F5.10) stayed as a plain wall after the ambush moved to its own ground in F5.15. It has gone now.
- **The map course's place by that wall** ("the field wall in the north-west") is now **"the house near the start"**, 20 m south of a house that came back about 100 m right of the range road and 130 m up it. The other nine places are unchanged.
- **The commander's map** loses the red **Convoy RP** at the range's 600 m marker. It was where the escort ended before it had the convoy road. The training sheet's red pencil is now SP and the OBJ line, and the restored rocks, walls and houses are drawn on it. Its extent and grid are unchanged, so the commander's lessons' grid references (C2's square 0606) still hold.
- **One of gun C's other places** (F5.7b) moves from (−220, −460) to (−170, −530), still in the north-west. The ambush's old wall had been hiding the old place from the start's copy a tile north. Without it, the gun there could see the tank at the start. From its new place it can't. It first sees the tank 130 m up the lane (Meet C parks the tank there when the gun is in this place), and its whole shield is in view from there. Like the other eight places, it is found with the battery's own sight check and is more than 60 m from every other gun's places and from both tank routes.
- **Code:** `src/sim/maps/training.ts` drops `HOLD_HILL`, `outsideHoldHill`, `AMBUSH_WALL` and the filter that kept the old course and hill clear, so it no longer imports the biathlon ground's numbers.

Unchanged: the ground's heights, the range (road, markers, targets), the guns' first places and the tanks' routes, the Battle objective and cover walls, the crewmate's route and the ground's surfaces. `test/map-hash.test.ts` proves it. It still hashes all of these the same, and only the obstacles, the sight lines and paths past them, the commander's places and the field map changed, on purpose.

Nothing goes over the network: both pages build the same ground from the same seed, as before. There are no new events, packets or settings.

## Tests

- [test/map-hash.test.ts](../test/map-hash.test.ts): the parts that moved (obstacles, nearest obstacle, sight lines, paths, the drawn ground, the commander's places, the field map) have new hashes; every other part keeps its old one.
- [test/random-places.test.ts](../test/random-places.test.ts), [test/enemy-guns.test.ts](../test/enemy-guns.test.ts), [test/enemy-tanks.test.ts](../test/enemy-tanks.test.ts): every gun place and tank route still keeps clear of the obstacles that came back, and every gun is still hidden from the start and in view where it fires.
- [test/nav-course.test.ts](../test/nav-course.test.ts): the new place is on the map, clear of houses and walls, and far enough from the others.
- [test/field-map.test.ts](../test/field-map.test.ts): the training sheet's red pencil is SP and OBJ.
- The [world map](world-map.md) picture is redrawn.

## Headset check

After the deploy, with the cache cleared (Ctrl+Shift+R):

1. Dev menu → Practice → Map → Training area, then drive from the start to the right of the range road, about 100 m up and off the road. A house should stand there, on ground that was empty before, with a rock or two beyond it. Drive up to them. The tank should stop against them as it does against any house or wall.
2. Drive on, north-east, past where tank A patrols: more rocks and walls stand where the biathlon's field used to be. Nothing should float or sink into the ground.
3. Drive up the range road past the 500 m board and look left: the long wall that stood alone in the field north-west of the range is gone.
4. Commander, with the map case: the training sheet has the new rocks, walls and houses east of the range, and no "Convoy RP" by the 600 m marker.
5. HQ → Battle → Advance to contact → MOUNT UP a few times until gun C fires from out in the north-west, or Dev menu → Combat → Enemy guns → Move until the line under the row shows gun C at place 2. Then Meet C: the tank should park about 130 m up the lane with the gun's shield in plain view, and the gun should not be able to see the tank at the start.
