# Rustic stone walls and bridges (F6.6d)

John's ask (2026-12-23): "Can we make walls and bridges look more rustic/period correct without too much of a performance hit?" The maps' stone walls were plain grey-brown boxes and their two road bridges (Two Farms and the convoy road) a flat slab on one pier. They are now drawn as an old Normandy farm's walls and a 19th-century masonry road bridge. Only the look changes: every wall and bridge stands where it stood, the same size, and stops, hides and carries a tank as before.

Before and after: `/mnt/project-files/rustic-stone/before-after.jpg` (project files).

## What the players see

- **Walls** (every map's: the training area's range walls, the convoy village's, Two Farms' farmyards, churchyard, village and cottage gardens, the hill's and the ambush's field walls): rubble stone laid in rough courses (three heights from 14 to 32 cm, stones of many lengths, some warmer, some greyer) in pale lime mortar, under a saddleback coping of dressed stones 4 cm proud of each face. Each free end of a wall, at a gateway or where it stops in a field, has a square pier 10 cm proud of the wall and 22 cm taller, with a pyramid cap. Where a wall meets another wall (a bend, a yard's corner) or a house, there is no pier.
- **Bridges** (Two Farms' and the convoy road's): seven segmental arches of dressed voussoirs over the river, springing below the water and showing about 90 cm of opening over it; between them, piers with pointed cutwaters upstream and downstream, capped with sloping stones; faces of dressed blocks; a string course along each face at the deck; parapets of dressed stone with a saddleback coping, ending at each corner in a square pier with a pyramid cap. The deck the tank drives on is the same, at the same height.

Period: Normandy's walls were built of whatever stone the fields gave, Caen limestone in the Bessin and the Caen plain and granite in the Cotentin, laid in lime mortar; its road bridges of the 18th and 19th centuries are low multi-arch masonry bridges with cutwaters, a string course and coped parapets ending in square piers. The arches are lower than most real ones because the game's river runs only 1.2 m below the road, which the tank's ride and the fords are tuned to; a higher bridge would need ramps.

## How it works

- **Stones drawn by the GPU, not triangles.** `src/scene-assets/stone-pattern.ts`: `stonePatterned(material)` patches the ground's one material so that each pixel of a triangle marked with a pattern is shaded by the stone it falls on: `rubble` (walls), `ashlar` (the bridge's dressed blocks) or `coping` (joints across only). The pattern is laid in the ground mesh's own space on the face's own plane (along the face and up it), so it never swims as the ground moves under the tank. Each joint is at least a pixel wide and smoothed over the pixel's size, and the pattern fades to its mean colour once a course is only a few pixels high, so it doesn't shimmer in the distance.
- **Which triangles.** `Part.pattern` names a part's pattern; `mergeParts(parts, finishOf, patterns = true)` (`src/scene-assets/lowpoly.ts`) writes it to a `pattern` attribute, one byte a vertex. Every ground mesh carries it (the ground and the hills), so the shader always has it.
- **Walls.** `wallParts` (`src/scene-assets/masonry.ts`), called by the terrain's `obstacleParts`: the body, the coping's course and ridge (2 cm short of each end, so at a yard's corner the coping's end never lies in the other wall's face) and the end piers. `freeEnds(wall, wallJoiners(OBSTACLES))` (`src/scene-assets/terrain.scene-asset.ts`) decides the piers from where the wall's end touches anything: no new data on the obstacles, so nothing but the drawing changes.
- **Bridges.** `bridgeArcade(bridge)` (`src/sim/map-bridges.ts`, engine-free) lays the arches: an odd number about `ARCADE.span` (5.5 m) wide on 1.2 m piers, over the water plus 1.6 m onto each bank; springing 40 cm below the water, the crown 34 cm under the deck with its 20 cm ring under the string course. `src/scene-assets/map-bridge.scene-asset.ts` draws it face by face: voussoirs (two shades in turn) and the face above each, the arch's underside darkened where little sky reaches it, the faces over the piers and down into the banks, cutwaters, the string course, parapets and end piers. The piers themselves are all under the water, so only their cutwaters are drawn. A bridge with no water under it (none yet) is drawn with plain faces down into the ground.

## Cost

- **Draw calls, materials, shader programs: none new.** Everything is merged into the ground's chunk meshes, drawn with the ground's material; the patch gives that material its own program instead of the old one (same count).
- **Triangles** (ground, `test/maps.test.ts`, budget 150,000): training 102,610 to 109,090 (its walls are drawn in 9 tile copies), biathlon 105,748 to 108,562, hill 91,552 to 92,112, convoy 147,477 to 149,175 (the closest: 825 left), ambush 81,196 to 81,996, Two Farms 139,268 to 142,642. Each wall piece is 22 triangles (was 10) and each pier 14; a bridge about 1,000 (was 30).
- **The performance budget's scenes** (`npm run test:budget`): range 121,257 to 124,099 triangles, battle 129,581 to 132,417, flag 213,541 to 216,733 (budget 217,894); draw calls (101, 108, 114) and programs (34, 36, 42) unchanged.
- **GPU**: one more byte a vertex and two more varyings for the ground; the pattern itself (about 70 operations) runs only on pixels of walls and bridges, which are a small part of any view, and every other ground pixel pays one comparison. Not measurable headless (no GPU timer); the headset check asks for the fps by a wall and by a bridge.

## Tests

- `test/rustic-stone.test.ts`: the arches on both maps (odd, over all the water, within the deck, springing under the water, 80 cm or more of opening, ring under the string course); the piers (a lone wall's two ends, a gateway's two sides, none round a closed ring, a garden wall's two ends a metre past its cottage); a wall's parts both ways round; every ground mesh carrying the pattern, on walls and bridges only; the merge writing it only when asked; the material patched once.
- `test/z-fighting.test.ts`: every map's ground, with the new copings, piers and bridges.
- `test/maps.test.ts`: every map within the triangle budget.
- `test/map-hash.test.ts`: training's DRAWN changed on purpose; its obstacles didn't.

No new hook or browser step: nothing moves or is shared. The browser tests draw every map's ground, so a shader that failed to compile would fail their console check.

## Headset check

After the deploy, clear the cache (Ctrl+Shift+R). Use Dev menu → Practice → Map to go to each map, with the weather Clear.

1. **Two Farms bridge.** From the start drive the road to the bridge and stop 20 m short of it: the square end piers with caps, the coped parapets. Drive onto it and look over the side from the hatch: the string course, the arches and cutwaters below.
2. **From the bank.** Drive off the road onto the river bank 20–30 m from the bridge and look at its side: seven low arches, cutwaters between them. Say whether the arches read as arches or look too low.
3. **Walls up close.** Stop beside the churchyard wall by the village road: stones in rough courses with pale mortar, the coping on top, a pier at the gateway. Move your head side to side: say whether the stones shimmer or crawl, or flicker where the coping meets the wall.
4. **Walls far off.** From 50–100 m look at the farmyard walls: they should look plain stone, not striped or shimmering.
5. **Convoy road.** Drive the road to the river bridge and through the village: the same bridge, the village walls with piers at their ends.
6. **Frame rate.** By the Two Farms bridge, and beside a wall filling much of the view, press X for the perf HUD: say the fps.
