# Baked cabin shading

John asked (2026-12-20) for baked shading inside the tank, for every combination of open and shut hatches, with the dome lamps' light. Until now the cabin's lighting ([interior.md](interior.md#how-the-lighting-works)) was a sum worked out per pixel with nothing in the way: every face turned the same way got the same shade, light from a hatch passed through the gun and the racks, and corners were as bright as open wall. The bake adds what stands in the way.

## What players see

- Corners darken where the walls meet the roof and the floor, and where fittings stand on them: behind the orders board, round the gauge box, under the racks and the gun.
- The daylight under an open hatch, and each dome lamp's light, is blocked by what stands between it and the face: the gun, the seats, the racks and the basket cast soft shadows.
- One bake serves every look. The hatches open and shut, the Cabin light and Dome lamps settings, and a lid swinging, all still work as before, because the bake stores how much of each light reaches each point, not the light itself.
- Dev menu → Sound and view → Baked shading turns it off and on, to compare (`?bake=0` at load).

## How it works

- **What is baked.** The two big static meshes, `Hull` (everything fixed inside the hull) and `Turret` (the turret's inside and basket). For each vertex: how much of the sky's light its surroundings let in (48 rays over the half-sphere, 30 cm reach, a blocker darkening by how near it is, so corners fade in rather than stop at an edge), and for each light fixed to the same frame, how much of it the vertex sees (24 rays spread over the hatch's opening, the slit or the lamp's bulb). That is 4 bytes a vertex: the sky, then up to three lights. The numbers are `BAKE` in [`src/sim/cabin-bake.ts`](../src/sim/cabin-bake.ts).
- **What blocks light.** Every visible, unskinned mesh in and round the cabin, except the sky's dome (a 1 m ball round the origin that writes no depth; until the 2026-12-21 fix it was counted, and blacked out everything inside it), and whatever a player carries off or loads, which would leave its shadow behind on the wall: the map case and the four loading shells (`UNBAKED_BLOCKERS`). Add a new grabbable thing's name there.
- **The turret turns.** A light fixed to the turret (its hatch, its two lamps) is baked onto the turret only; on the hull it keeps the unshadowed pool it had, and the same for the hull's lights on the turret. The bake is made with the turret ahead; turret parts standing in the hull's light (the basket, the gun) cast as they would there.
- **Moving parts are not baked.** The gun, the seats, levers, cranks, pedals, shells and lids keep the per-pixel lighting. Those that stay put (the gun, the seats, levers) still cast shadows onto the hull and the turret as they stand when baked (at rest), so a shadow doesn't follow a lever as it moves.
- **Splitting faces.** The shading is worked out at the corners and blended across each face, so every face inside the cabin is cut into an even mesh: each edge longer than 22 cm is cut at its middle, again and again. The cut depends on the edge alone, so the two faces either side of an edge always cut it alike: no T-junctions (a corner lying along a neighbour's edge), whose hairline cracks sparkled in the headset, and no long spikes of shading that a split on one side only made. A face is split if its middle is inside the cabin, and so is any face in one plane with a split face whose shared edge reaches into the cabin, again and again (`pickFaces`): a face left whole there would have the cuts' corners lying along its edge. The bake records which faces it split (one bit a face) and the game replays them, so both end with the same triangles. The cabin goes from 15,300 triangles to about 55,700.
- **Buried corners and smoothing.** A vertex under a fitting standing on the wall (most of its rays start inside something, hitting a face from behind) can't be seen, but its darkness would bleed out across the faces round it: it takes its seen neighbours' bake instead. Then every vertex is blended half way to its neighbours twice, so no single corner stands out.
- **The shader** ([`src/scene-assets/cabin-light.ts`](../src/scene-assets/cabin-light.ts)) still works out each light's pool per pixel and multiplies it by the vertex's visibility; the ambient is cut by up to 75% where the sky is blocked (`BAKE_SKY_AMBIENT`), and each light by up to 25% for contact shadows (`BAKE_SKY_DIRECT`). `interiorLight` in [`src/sim/interior.ts`](../src/sim/interior.ts) does the same sum for the tests. Nothing per frame on the CPU.
- **The file.** `npm run bake:cabin` ([`scripts/bake-cabin.mjs`](../scripts/bake-cabin.mjs)) builds the game, loads it with both hatches open, runs the ray caster in the page ([`src/bake/cabin-baker.ts`](../src/bake/cabin-baker.ts), with three-mesh-bvh, loaded only when baking) and writes `public/bake/cabin.bin` (about 180 KB): each mesh's name, a hash of its positions, its split bits and 4 bytes per distinct vertex. The ray casting takes under half a minute. `CabinBakeSystem` reads it at load and gives the two meshes their split geometry and the `cabinBake` attribute.
- **A stale bake.** A mesh whose positions no longer match the hash is drawn unbaked, with a console warning, and `test/cabin-bake.test.ts` fails with "run npm run bake:cabin". So **re-run the bake after changing anything in `hullParts` or `turretParts`**, or after moving something that stands inside the cabin (the test can't see those, so check the look).

## What went wrong next (fixed 2026-12-22)

John's look from the driver's seat: a glitch up and left of the driver's hatch. It was a dotted line of sky specks across the roof, with streaks fanning out round the hatch: the roof was one plate, and its triangles fanned out from the hatch's and the turret ring's holes to the sponsons' far corners, long and thin, half inside the cabin. A face was split only where its middle was inside, so a long face whose middle lay over the sponson stayed whole while its neighbour was cut, and the cuts' corners along their shared edge left a T-junction crack. Now the roof is four plates meeting over the walls' and the bulkhead's tops (the cabin's own, with the holes, and the two sponsons' and the engine deck's), and a face in one plane with a split face is split too where their edge reaches into the cabin. `test/cabin-bake.test.ts` replays the shipped bake and fails on any T-junction inside the cabin. Before and after: `driver-hatch-glitch/before-after.png` in the project files.

## Cost

- **GPU**: one more vertex attribute and a multiply per light in the cabin's shader, so about the same per pixel. The extra 40,000 triangles are drawn once for both eyes (multiview). Two more shader programs (the hull's and the turret's materials).
- **Load**: decoding 180 KB and replaying the splits, once.
- No new draw calls, no lights, no textures, nothing over the network: each player's page applies the same file.

## What went wrong in the first bake (fixed 2026-12-21)

John's first look: a shadow flickering beside the fire extinguishers, every shadow looking unnatural, and a dark patch behind the map case that stayed when the case was picked up. The causes, all in the bake rather than the shader: the sky's dome counted as a blocker (a 1 m ball round the hull's origin, so the basket floor and everything near it saw no lamp or hatch light and blotched); the map case counted as a blocker; faces split on one side of an edge only, leaving T-junction cracks that sparkled and long spikes of shading; and vertices under fittings baked black and bleeding out. Before and after: `cabin-shadows/before-after.png` in the project files.

## Headset check

After the deploy (Ctrl+Shift+R):

1. Sit in the driver's seat with the hatches shut (the default). Look round: the corners where the walls meet the roof and floor, behind the orders board and under the gauge box should be darker than open wall, softly, with no blotches, stripes, sparkling dots or flicker. Look at the right wall by the fire extinguishers from both seats, moving your head: nothing should flicker.
2. In the gunner's seat, pick the map case up off its clips: the wall behind it should look like the wall round it, with no dark patch. Look at the basket floor: soft darkening round the seat's foot and the bin, no ink-blot patches.
3. Dev menu → Sound and view → Baked shading → Off, then On. Say which you prefer, and whether On looks too dark (it is one number to change).
4. Open the driver's hatch (its latch): the daylight on the floor and seat under it should show shadows of what stands in the way. Do the same from the gunner's seat with the gunner's hatch: the gun and the basket's rail should shade the basket floor.
5. Dome lamps → Bright: the walls round each lamp should show the shadows of the fittings near it, and the wall beside the lamp should not have a dark ring round it.
6. Traverse the turret right round: nothing should jump or flicker, and the turret's insides should keep their shading as they turn.
7. Read the frame time on the perf HUD (X) in each seat, and the Flag benchmark (Dev menu → Practice → Benchmark → Flag), and compare with before (89.6 fps, p95 12.10 ms). The triangle count is the same as the first bake's.
