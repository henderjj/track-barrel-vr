# The sun and blob shadows

John asked (2026-12-20) for a sun and blob shadows for the views outside, in their own pull request after the baked cabin shading ([cabin-bake.md](cabin-bake.md)). They were the first two of the cheap graphics wins offered that day: until now everything outside was lit by the sky's light alone (IWSDK's `IBLGradient`), so each face of a tank was much the same shade and tanks seemed to float on the grass.

## What players see

- A warm afternoon sun high in the south-west lights the faces turned to it, so the tanks', trucks' and houses' shapes read from far off. The sky's light is turned down to three quarters beside it, so the faces turned away are a little darker than before.
- A soft dark patch lies under every tank (the crew's, the allies', the enemy's, wrecks and remains), truck and gun, pushed a little away from the sun, so they sit on the ground.
- Inside the cabin nothing changes: the armour casts no real-time shadow, so the shader drops the sun inside the hull and the turret, and the cabin's own light ([interior.md](interior.md#how-the-lighting-works)) doesn't dim with the sky. Through the slit, the periscopes and the sight the world outside is sunlit.
- Dev menu → Sound and view → **Sun** and **Ground shadows** turn each off and on, to compare (`?sun=0`, `?blobs=0` at load).

## How it works

- **The sun** is one `DirectionalLight`, made once by `SunSystem` ([`src/systems/sun-system.ts`](../src/systems/sun-system.ts)). The tank stays at the scene's origin and the ground turns round it, so each frame the light is placed where the ground's turn puts the sun, and it stays in the same place in the sky as the tank turns. It is made at the start and never added, removed or hidden later: any change in the number of lights the renderer sees compiles every lit shader again. So it is not a child of the ground, which MapSystem hides while it switches maps (the perf budget caught that: four programs compiled twice at each switch), and the Sun setting sets its intensity to nothing instead of taking it away. Each map's look carries its sun (`MapLook.sun`, [`src/sim/maps/looks.ts`](../src/sim/maps/looks.ts)): colour `0xfff0d8`, intensity 2, from (−50, 70, 35), the sky's light at 0.75. Every map has the summer day's for now.
- **The cabin** ([`src/scene-assets/cabin-light.ts`](../src/scene-assets/cabin-light.ts)): where a surface is inside the hull or turret, its direct light is set to nothing and the cabin's light is divided by the sky's strength, so it reads as before. Renders from both seats with the sun on and off differ only through the slit.
- **The blobs** are one instanced mesh on the ground, one draw call: a flat squircle with its darkness in each vertex's alpha (0.75 in the middle, nothing at the edge), stretched by its matrix to each thing's footprint plus 50 cm and pushed 45 cm away from the sun. Footprints are `BLOB_FOOTPRINTS` in [`src/sim/sun.ts`](../src/sim/sun.ts). A system that draws things on the ground calls `castsBlob(mesh, kind)` once as it makes them (UnitsSystem, EnemySystem, EscortSystem, CtfSystem); each frame `SunSystem` lays a blob under each one shown (each drawn instance of an instanced mesh) and under the crew's tank, after every system that poses them and before the sights draw.
- **No flicker against the ground.** A flat patch a few centimetres up would flicker against the ground far off, where the depth buffer's steps grow to about 11 cm at 300 m. The blob's vertex shader pulls each point towards the eye along its line of sight by 2 cm plus 3 millionths of its distance squared (2.7 cm at 50 m, 29 cm at 300 m), always more than twice the step there; `test/sun.test.ts` checks that from 5 m to 780 m. It is drawn before the other see-through things, so smoke isn't darkened by it.
- The fog fades the blobs with the ground under them, so a far blob is as hazy as the grass.

## Cost

- **GPU**: one directional light in every outside shader (one dot product and a little more a pixel) and one draw call of at most 96 small patches (about 120 triangles each) blended over the ground. The house budget allows one directional light.
- **CPU**: one matrix multiply per blob a frame, no garbage.
- One more shader program (the blobs'). The perf budget is updated.
- No shadow maps, nothing over the network: each page lights its own view the same way.

## Headset check

After the deploy (Ctrl+Shift+R):

1. Battle → Skirmish (or Practice → Benchmark → Battle) and head out, or watch through the periscope: the allied Shermans' sides turned to the sun are brighter, the faces turned away darker, and each sits on a soft dark patch. Nothing flickers where a patch meets the grass or a road, near or far.
2. Turn the tank on the spot: the lit side of the other tanks stays the same (the sun stays put in the sky) and your own tank's patch turns with you.
3. In each seat with both hatches open: the cabin looks as before, with no sunlit patch on a wall or the floor. Look through the slit, a periscope and the sight: the world outside is sunlit.
4. Dev menu → Sound and view → Sun → Off and On, then Ground shadows → Off and On: each changes at once, with no stutter.
5. Practice → Benchmark → Flag, read out the result and compare with Flag's last before it (89.6 fps, p95 12.10 ms, 7 dropped in 30 s).
