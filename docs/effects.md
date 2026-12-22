# Tone mapping and battle effects

Part of the graphics pass (F6.2). John asked (2026-12-21) to "look at tone mapping and effects", the two cheap wins left from the list offered on 2026-12-20 after the baked cabin ([cabin-bake.md](cabin-bake.md)) and the sun ([sun.md](sun.md)). The same note said the foveation looks fine on the Quest, so the foveation trial is dropped from F6.2 (the Foveation row in Sound and view stays, at Full).

## What players see

- **Tone mapping.** Outside the tank, a little more contrast and slightly richer olive drab and grass, and anything brighter than full white (a sunlit pale face, a muzzle flash, an HE burst's fire, sparks) rolls off softly instead of being cut off flat. Inside the cabin nothing changes: its light was tuned by eye without tone mapping (John's default look, the bake), so the cabin is drawn exactly as before. Through the slit, the periscopes and the gunsight the world outside is tone mapped like the eye's view of it.
- **Dust.** Every moving tank throws up dust behind each track: the crew's own, the allies', the AI fights' and the enemy tanks (and the column's trucks). More the faster a track runs, and a tank turning on the spot raises dust from both tracks. Most off dirt roads, less off gravel, some off grass, none off mud, water or a bridge's steel. It hangs and drifts downwind on the same light westerly breeze as the smoke screen.
- **Gun smoke and blast dust.** When any gun fires (the crew's 75 mm, an ally, an enemy tank or anti-tank gun), pale smoke is shot out in a cone round the barrel and drifts away, and dust rolls out low from the ground under the muzzle if it is dry and the muzzle is low. The smoke starts off the bore's line, so in the gunsight the fall of shot still shows. The crew's own gun also gets a short fireball at the muzzle (the AI and enemy guns keep their flash meshes).
- **Hits.** Where a shell lands: on the ground a fountain of brown earth with clods thrown up and falling back; on armour a burst of sparks and grey smoke; HE adds a fireball and a column of black smoke that rises and lingers; on water a white spray thrown up and falling back. The old burst balls stay, so a hit far off still shows.
- Dev menu → Sound and view → **Tone mapping** (Off, Neutral, Filmic, AgX) and **Dust and smoke** (On, Off), to compare in the headset (`?tone=off|neutral|filmic|agx`, `?effects=0` at load).

## Tone mapping

Three applies the renderer's tone mapper in every lit shader when it draws to the headset (and the flat page), not when it draws a render target, so:

- **The sights.** The gunsight's and periscopes' pictures are drawn into render targets without it; their lens shader includes Three's tone mapping, so the picture is tone mapped once, as the eye's view is. Values over 1 are clipped in the target before the lens maps them, which only matters for flashes and fire.
- **The cabin.** `litInside` ([`src/scene-assets/cabin-light.ts`](../src/scene-assets/cabin-light.ts)), which every material in the cabin uses (walls, fittings, gauges' bodies, hands, the crewman, shells), replaces Three's tone mapping step with one that skips fragments inside the hull or the turret (the same test that lights them with the cabin's own light). The hull's outside and everything else outside are tone mapped.
- **Panels and boards** (the menus, the crew board, the gauges' faces, the firing lamp) are `toneMapped: false` already: they show as drawn. The sky dome is never tone mapped (IWSDK's `DomeGradient`), and fog is mixed in after tone mapping, so the far ground still meets the sky.
- **The choice** ([`src/sim/tone.ts`](../src/sim/tone.ts), applied by [`ToneSystem`](../src/systems/tone-system.ts), which also puts it back if a level loads its own). Renders compared on 2026-12-22 (project files `graphics-effects/tone-mapping-outside.png`, `tone-mapping-cabin.png`): Filmic (ACES, exposure 0.9) gives the clearest gain outside; Neutral (Khronos PBR Neutral, exposure 1.1) changes little outside; AgX (exposure 1) washes the colours out. Filmic is the default (picked 2026-12-22, easy to change: `DEFAULT_TONE`). Each tone's exposure keeps the outside about as bright as with none. Before the cabin was kept out, Filmic darkened it by a third and Neutral turned its cream walls mustard, which is why it is kept out.
- **Cost**: a few multiplies a pixel in each lit shader; no new shader programs (each material's program gains the tone mapping in place). Switching it in the menu compiles every shader again, a short stutter: a comparison, not something done in play.

## Effects: how they work

- **One instanced mesh** ([`src/scene-assets/puff.scene-asset.ts`](../src/scene-assets/puff.scene-asset.ts)): every puff is an instance of a low-poly ball (80 triangles), at most `PUFF_MAX` (256) at once, one draw call. Each has its own place, size, turn about the upright, colour and `puffLook` (how solid it is now, how much it glows, its own grain). Never a camera-facing sprite (the house rule).
- **Soft without blending**: like the smoke screen's puffs, each ball's rim breaks into a ragged fringe and the ball thins as it ages by alpha-to-coverage (the headset's anti-aliasing samples standing in for transparency). The material is opaque, writes depth and needs no sorting. Fire and sparks add their colour as their own light, so they show at night and through the fog.
- **The puffs' motion** ([`src/sim/effects.ts`](../src/sim/effects.ts), engine-free): a ring of `PUFF_MAX` slots in typed arrays, the oldest giving way; each kind (`PUFFS`) has its life, start and end size, drag, gravity, rise, wind share, density, glow, colour and squash. `gunBlast`, `shellStrike` and `trackDust` lay them. No garbage as they move.
- **The system** ([`src/systems/effects-system.ts`](../src/systems/effects-system.ts)): the mesh is a child of the ground, so puffs stay put in the world as the tank drives (placed at their world position less the ground's whole tiles), and `hideInsideHull` cuts them away inside the crew's tank. Other systems lay puffs through `effectsGunFired` (FiringSystem for the crew's gun on both pages, EnemySystem and UnitsSystem as their guns fire), `effectsShellStruck` (FiringSystem as a shell lands: HE, smoke, or AP on armour or not; EnemySystem and UnitsSystem as a shell strikes, a hit on armour) and `effectsTrackDust` (UnitsSystem and EnemySystem for each tank drawn, its speed and turn worked out from where it was drawn last frame, so a guest's copies raise dust too). The crew's tank's dust comes from its own state. The surface under each track is looked up at most every 2 m or 0.6 s. Registered after every system that lays puffs, before the sights draw.
- **Nothing over the network**: both pages see the same shots, strikes and tanks and lay their own puffs. Only looks: nothing hides behind them (the smoke screen does that).
- A new map clears them; Dust and smoke Off clears them and lays none.

## Numbers

| Kind | Life, s | Radius, m | Notes |
| --- | --- | --- | --- |
| muzzle | 2.4 | 0.35 → 1.9 | 7 a shot, 7–13 m/s along the bore, 0.25–0.55 m off it |
| blast | 2.6 | 0.45 → 1.9 | 5 a shot off dry ground within 3.5 m of the muzzle |
| dust | 3.4 | 0.55 → 2.5 | 0.55 a second per m/s of track speed over 0.6 m/s, up to 4.5, times the surface's share (dirt 1, gravel 0.75, grass 0.45) |
| dirt | 2.8 | 0.35 → 1.7 | 8 a strike, thrown up 2–11 m/s, falling at 4 m/s² |
| clod | 1.3 | 0.16 → 0.12 | 7 a strike, falling at 9.8 m/s² |
| spark | 0.22 | 0.09 → 0.04 | 7 off armour, glowing |
| fire | 0.32 | 0.5 → 1.5 | 1 at the crew's muzzle, 3 an HE burst, glowing |
| smoke | 3.2 | 0.4 → 2.0 | 4 off armour |
| black | 6 | 0.6 → 2.8 | 7 an HE burst, thrown up 1–7 m/s, rising |
| spray | 1.5 | 0.3 → 1.1 | 7 off water instead of dirt and clods |

Each puff's life and end size vary by ±20% and ±15%, its shade by a few per cent.

## Cost

- **GPU**: one draw call of at most 256 balls (20,000 triangles at the very most; a few thousand in a fight), opaque, so drawn once per pixel where they overlap the ground's depth. The sights draw them again when open, as they do the rest of the world.
- **CPU**: one pass over 256 slots a frame and a matrix written by hand for each live puff; no garbage. The perf budget's counts rise by one draw call, one program and the puffs alive in its scenes.

## Headset check

After the deploy (Ctrl+Shift+R):

1. Battle → Skirmish (or Practice → Benchmark → Battle), and head out or look through the periscope: the grass, roads and tanks look a touch richer, nothing in the sky or far off has changed colour. Dev menu → Sound and view → Tone mapping → Off, then Neutral, AgX and Filmic: each changes the outside at once after a short stutter, and the cabin looks the same in all four. Say which you prefer.
2. Drive along the road, then onto the grass, and look back over the engine deck: dust rises behind each track, thicker on the road, and drifts away downwind. Stop: it stops. Turn on the spot: both tracks raise some. The cabin has no dust in it.
3. Watch the allied tanks advance: each raises its own dust.
4. Fire AP from the gunner's seat: a short fireball and a cone of smoke round the muzzle, dust rolling out on the ground in front; the gunsight still shows the shell's fall. Watch the strike: earth thrown up and clods falling on the ground; sparks and grey smoke on an enemy tank.
5. Fire HE: a fireball and a column of black smoke that lingers several seconds.
6. Fire into a ford (Two Farms' ford, or the biathlon course's): white spray instead of earth.
7. Dev menu → Sound and view → Dust and smoke → Off: every puff goes at once; On: new ones appear.
8. Practice → Benchmark → Battle and Flag, read out the results and compare with the last (Flag 89.6 fps, p95 12.10 ms, 7 dropped in 30 s).
