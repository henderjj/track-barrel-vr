# Baked cabin shading

John asked (2026-12-20) for baked shading inside the tank, for every combination of open and shut hatches, with the dome lamps' light. Until now the cabin's lighting ([interior.md](interior.md#how-the-lighting-works)) was a sum worked out per pixel with nothing in the way: every face turned the same way got the same shade, light from a hatch passed through the gun and the racks, and corners were as bright as open wall. The bake adds what stands in the way.

## What players see

- Corners darken where the walls meet the roof and the floor, and where fittings stand on them: behind the orders board, round the gauge box, under the racks and the gun.
- The daylight under an open hatch, and each dome lamp's light, is blocked by what stands between it and the face: the gun, the seats, the racks and the basket cast soft shadows.
- One bake serves every look. The hatches open and shut, the Cabin light and Dome lamps settings, and a lid swinging, all still work as before, because the bake stores how much of each light reaches each point, not the light itself.
- Dev menu → Sound and view → Baked shading turns it off and on, to compare (`?bake=0` at load).

## How it works

- **What is baked.** The two big static meshes, `Hull` (everything fixed inside the hull) and `Turret` (the turret's inside and basket). For each vertex: how much of the sky's light its surroundings let in (40 rays over the half-sphere, 25 cm reach), and for each light fixed to the same frame, how much of it the vertex sees (16 rays spread over the hatch's opening, the slit or the lamp's bulb). That is 4 bytes a vertex: the sky, then up to three lights. The numbers are `BAKE` in [`src/sim/cabin-bake.ts`](../src/sim/cabin-bake.ts).
- **The turret turns.** A light fixed to the turret (its hatch, its two lamps) is baked onto the turret only; on the hull it keeps the unshadowed pool it had, and the same for the hull's lights on the turret. The bake is made with the turret ahead; turret parts standing in the hull's light (the basket, the gun) cast as they would there.
- **Moving parts are not baked.** The gun, the seats, levers, cranks, pedals, shells and lids keep the per-pixel lighting. They still cast shadows onto the hull and the turret as they stand when baked (at rest), so a shadow doesn't follow a lever as it moves.
- **Splitting faces.** A shadow edge needs vertices to show, so big faces are split in two across their longest edge wherever the bake at their middle differs from their corners' blend (by 0.25 for the sky, 0.2 for a light), or an edge is longer than 80 cm, down to 7 cm edges. The bake records each split as one bit and the game replays them, so both end with the same triangles. The cabin goes from 15,300 triangles to about 51,000.
- **The shader** ([`src/scene-assets/cabin-light.ts`](../src/scene-assets/cabin-light.ts)) still works out each light's pool per pixel and multiplies it by the vertex's visibility; the ambient is cut by up to 75% where the sky is blocked (`BAKE_SKY_AMBIENT`), and each light by up to 25% for contact shadows (`BAKE_SKY_DIRECT`). `interiorLight` in [`src/sim/interior.ts`](../src/sim/interior.ts) does the same sum for the tests. Nothing per frame on the CPU.
- **The file.** `npm run bake:cabin` ([`scripts/bake-cabin.mjs`](../scripts/bake-cabin.mjs)) builds the game, loads it with both hatches open, runs the ray caster in the page ([`src/bake/cabin-baker.ts`](../src/bake/cabin-baker.ts), with three-mesh-bvh, loaded only when baking) and writes `public/bake/cabin.bin` (about 190 KB): each mesh's name, a hash of its positions, its split bits and 4 bytes per distinct vertex. It takes about a minute and a half on a laptop. `CabinBakeSystem` reads it at load and gives the two meshes their split geometry and the `cabinBake` attribute.
- **A stale bake.** A mesh whose positions no longer match the hash is drawn unbaked, with a console warning, and `test/cabin-bake.test.ts` fails with "run npm run bake:cabin". So **re-run the bake after changing anything in `hullParts` or `turretParts`**, or after moving something that stands inside the cabin (the test can't see those, so check the look).

## Cost

- **GPU**: one more vertex attribute and a multiply per light in the cabin's shader, so about the same per pixel. The extra 36,000 triangles are drawn once for both eyes (multiview). Two more shader programs (the hull's and the turret's materials).
- **Load**: decoding 190 KB and replaying the splits, once.
- No new draw calls, no lights, no textures, nothing over the network: each player's page applies the same file.

## Headset check

After the deploy (Ctrl+Shift+R):

1. Sit in the driver's seat with the hatches shut (the default). Look round: the corners where the walls meet the roof and floor, behind the orders board and under the gauge box should be darker than open wall, softly, with no blotches, stripes or flicker.
2. Dev menu → Sound and view → Baked shading → Off, then On. Say which you prefer, and whether On looks too dark (it is one number to change).
3. Open the driver's hatch (its latch): the daylight on the floor and seat under it should show shadows of what stands in the way. Do the same from the gunner's seat with the gunner's hatch: the gun and the basket's rail should shade the basket floor.
4. Dome lamps → Bright: the walls round each lamp should show the shadows of the fittings near it, and the wall beside the lamp should not have a dark ring round it.
5. Traverse the turret right round: nothing should jump or flicker, and the turret's insides should keep their shading as they turn.
6. Read the frame time on the perf HUD (X) in each seat, and the Flag benchmark (Dev menu → Practice → Benchmark → Flag), and compare with before (89.6 fps, p95 12.10 ms).
