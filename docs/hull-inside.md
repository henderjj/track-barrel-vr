# Nothing from outside inside the tank

John's note (2026-12-20): "There are certain objects that you can drive through and they appear inside the tank, such as flag poles and other tanks. The flag pole needs to be possible to drive through, but it would be better if it didn't appear in the tank."

## What the crew sees

Anything the tank can drive through or into is cut away wherever it is inside the hull's cabin or the turret, and drawn as before everywhere else. Drive through capture the flag's mast and the mast stops at the armour: from the seat nothing comes up through the floor or stands beside the gun, while head-out or from another tank the mast still stands through the deck. The same goes for a dropped flag's stake, the slalom posts, the range's boards and flags, smoke clouds, tracers and shell bursts, trucks, guns, wrecks and remains, and other tanks (which [tank collisions](tank-collisions.md) also make solid, so they only meet the armour).

The tank's own models (the cabin, the outside, the crewmate, the hands, the menus) and the ground are never cut.

## The cut

`src/sim/hull-inside.ts` holds the shape, engine-free and unit-tested: the hull's cabin between the inside faces of its walls, the nose plate, the glacis and the hood, from the floor plate to the roof's underside and back to the engine bulkhead; and the turret's inside, a box rounded on its corners and roof edges as the drawn one is, turned with the turret. It reaches 2 cm past the inside faces into the 8 cm armour, so the cut's edge is always behind a wall's face and never outside the tank (`test/hull-inside.test.ts` samples the whole volume against the outside's shape at many turret turns). The engine compartment and the sponsons are not cut: they are closed, so nothing in them shows either way.

`src/systems/hull-clip.ts` puts it in the shaders. `hideInsideHull(object)` patches each material under the object once (`onBeforeCompile`, with its own program cache key): the vertex shader passes the point's scene position on (instanced and batched meshes included), and the fragment shader discards a fragment inside the shape. The tank stays at the origin and the world moves round it, so scene space is hull space and the shape never moves; only the turret's turn changes, one uniform shared by every patched material, set by the turret system as the turret is drawn. Each page cuts by its own turret, so the guest's cut follows the turret as the guest sees it. Nothing goes over the network.

Every system that puts things on the ground patches them (`units`, `enemy`, `escort`, `firing`, `range-run`, `course`, `smoke`, `ctf`); `test/hull-inside.test.ts` fails if a system parents something to the ground without it. The ground's own chunks (houses, walls, trees, scatter) and capture the flag's rings, which lie flat on the ground under the hull, are left alone: a discard costs the GPU its early depth test for that draw, which matters for the big ground and not for small things.

## Cost

A varying and about twenty shader instructions on the patched materials only, and one uniform write a frame. No new draw calls, meshes or programs beyond one variant of each patched material's program (the performance budget's program count is unchanged, as the unpatched variants are no longer drawn).

## Tests

- `test/hull-inside.test.ts`: both seats' eyes and raised heads inside at any turret turn, the outside left alone (beside, ahead, under, above, behind, over the deck beside a turned turret), the cut never reaching outside the armour, the shader's numbers, and every system patching what it puts on the ground.
- `scripts/xr-smoke-test.mjs` (part 1, with the compass drill's turret turns): `window.__hullClip` reports the cut turned with the turret to 9 o'clock, a patched program linking on the page's GPU, the gunner's seat cut and the deck and the air over the roof not.

## Headset check

1. Enter VR alone in the driver's seat. Game menu (Y) → **Missions → Flag practice → At their flag**. Start the engine and drive slowly straight through their flag's mast in the yard. Say whether any of the mast shows inside the cabin as it passes, and whether you see it outside through the slit and periscope before and after.
2. Do it again from the gunner's seat with the turret turned to 3 o'clock: the mast should not show beside the gun or through the turret's walls.
3. Sit up head-out as the mast passes the turret: it should still stand through the deck outside, cut only where it is inside the hull.
4. Dev menu → **Combat → Ammunition rack → All smoke**, lay the gun at its lowest and fire a smoke round into the ground just ahead, then drive into the cloud: say whether smoke shows inside the cabin, and the frame time on the perf HUD (X) before and in the cloud.
