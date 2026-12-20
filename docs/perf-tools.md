# Performance tools and the panel UI fix

From the code quality and performance review of 2026-12-20 ([the review](https://claude.ai/artifact/7JqRtutE9Sont6DBah4CNm)): measure on the headset routinely, so each optimisation goes after what the Quest is actually short of, and remove the biggest per-frame cost the review found.

## What changes

- **The busiest systems on the perf HUD.** While the HUD shows (X on the left controller, H on a PC page), every ECS system's `update()` is timed. ECS (entity-component system) is IWSDK's way of organising the game: each system is one piece of per-frame code, such as `DriveSystem` or IWSDK's own `PanelUISystem`. The HUD shows a new line, `gpu 5.10 ms  systems 2.41 ms`, and under it the four busiest systems with their ms a frame, averaged over the last second, for example `Units 0.31 Drive 0.20 Loading 0.12 TankAudio 0.11`. Timing is off while the HUD is hidden, and then costs one test per system. The build keeps class names (`keepNames` in `vite.config.ts`, about 44 KB more gzipped JavaScript) so the deployed game shows `Input` rather than a minified `T1t`. GPU time shows `-` where the browser has no WebGL timer queries, as on the Quest browser (2026-12-20): there, Meta's OVR Metrics Tool overlay shows GPU load.
- **The main view's GPU time.** The same `GpuTimer` the gunsight uses now times the main view's render while the HUD shows. A browser that hides timer queries (WebGL's `EXT_disjoint_timer_query_webgl2`, which some browsers withhold to stop fingerprinting) shows `-`. The gunsight and periscopes keep their own line.
- **The perf CSV** gains `gpu_ms_avg`, `systems_ms` and `busiest_systems` columns, before `label`.
- **The benchmark.** Dev menu → Practice → **Benchmark**: *Here* (the scene as it is), *Range* (the training area, nothing running), *Battle* (Advance with a troop) or *Flag* (capture the flag on Two Farms). It sets the scene up, waits for any map switch and then 5 s to settle, and measures 30 s. The HUD shows while it runs and for 20 s after. The result is one line, shown on the HUD in four short lines, in the menu's Benchmark line, in the console and kept in the browser (the last 20, `track-barrel.bench`):

  `Benchmark flag: 71.8 fps at 72 Hz, frame 13.93 p95 14.10 ms, dropped 3, cpu 6.20 (systems 2.50), gpu 8.10 ms, 113 calls, 142k tris; busiest Units 0.40 Drive 0.20 …`

  The perf log's rows are labelled `bench <name>` while it measures. `window.__perf.bench(name, settleS, runS)` runs one from a test.
- **IWSDK's panel UI system no longer walks the scene every frame.** In `@iwsdk/core` 1.2.0, `PanelUISystem.update()` walked all of the scene's 2,176 objects and the camera every frame, into a new `Set`, to find the menus' UIKit documents. `src/systems/panel-ui-scan.ts` keeps them in a list instead, and ticks them exactly as IWSDK does. Measured headless on capture the flag at about 10 fps: 0.99 ms a frame before, 0.24 ms after. Since the frame spike pass ([below](#frame-spikes-2026-12-20)) the list comes from the game's own panels and IWSDK's configured-panel query, rebuilt only when either count changes, and the scene is walked only until a document is found. Remove it once IWSDK caches its documents itself.
- **Less garbage each frame.** `goingUnder` and `fellOffBridge` (`src/sim/course.ts`, run for every tank every frame) no longer make a new `[-1, 1]` array per call, and capture the flag's pennant places are reused instead of a new object per flag per frame.

## Numbers

What the HUD's new lines are for: the budgets in the build skill, 11.1 ms a frame at 90 Hz (13.9 ms at 72 Hz), game JavaScript 2 ms (3 ms at most), 100 draw calls (150), 300,000 triangles (500,000). A frame time near the budget with a GPU time close to it means the GPU is the limit (shading, overdraw, resolution); with a GPU time well under it, the CPU is (systems, draw calls).

## Network and crewmate

Nothing is shared: each page times itself. The practice crewmate has nothing to learn.

## Departures from the building skill

- No `src/sim` module: the timings and benchmark are in `src/perf/`, beside the perf recorder, engine-free and unit-tested the same way.
- No net check: nothing is shared.
- The Benchmark row is in the Dev menu's Practice tab, not a new tab: it is a developer's tool.

## Frame spikes (2026-12-20)

John's Quest benchmarks ran at 88 to 89 fps of 90 with 23 (Range), 54 (Battle) and 50 (Flag) dropped frames in 30 s, while OVR Metrics showed the GPU at 63 to 67 % and the CPU at 42 to 46 % on Flag: neither near its limit, so the drops are occasional spikes, not a steady cost. A headless profile of each frame's systems, render call, garbage collections, shader programs and texture uploads found four causes; no shader compiled during play (programs stay at 17).

- **The orders board sent its whole 1024 × 768 canvas to the GPU every second** in a battle or capture the flag, because its clock's second changed: 6.4 ms a second headless, in one frame. Range has no clock, and Battle and Flag dropped about 30 more frames than Range in their 30 s, one a second. The clock is now its own 256 × 64 canvas on a clear sheet 4 mm in front of the paper ([crew-board.md](crew-board.md#drawing)): 0.3 ms a second. The paper's canvas is drawn and sent only when something else on it changes.
- **The menu panel rescan** every 0.5 s cost 2 to 3 ms headless in that frame. It now rebuilds its list only when a panel comes or goes.
- **IWSDK's synced positions and rotations made garbage on every read.** IWSDK 1.2.0 gives each entity's `position`, `quaternion` and `scale` their own `x`/`y`/`z` getters and setters, made per object, so V8 can't inline them and boxes every number read through them: about 40 KB of garbage a frame, from three.js composing the 535 moving objects' matrices. `src/perf/synced-accessors.ts` puts one shared getter and setter on the prototypes before any entity exists, reading and writing the same array slots (`test/synced-accessors.test.ts`). Headless on Range: garbage 120 KB a frame down to 75 KB, the scene's matrix update 0.65 ms down to 0.32 ms, frame CPU median 4.45 ms down to 3.30 ms and p95 6.90 down to 4.60. Less garbage means fewer garbage collections; a full one took 25 to 50 ms headless, about 4 times in 30 s on Flag.
- **The benchmark's own HUD** redrew its 512 × 550 canvas four times a second; while a benchmark runs it now redraws once a second.

Flag headless, 300 frames: frames over 1.5 times the median plus 1 ms went from 35 to 14; the ones left are full garbage collections and runs of busier frames during the AI fight. The garbage left (75 KB a frame) is spread thinly over three.js's matrix and uniform updates and the driving and tank AI code.

### Garbage in the driving and tank AI (2026-12-20)

After the pass above John's Flag benchmark dropped 15 frames in 30 s (50 before), likely the full garbage collections. Measured in Node, stepping the sim 72 times a second (`v8 --trace-gc-nvp` totals over 60 s of a capture the flag match), the AI tanks and the crew tank's drive were the biggest makers of garbage in the game's own code:

| Sim, 72 steps a second | Before | After |
|---|---|---|
| AI tanks, capture the flag 5 a side | 5.9 MB/s | 1.8 MB/s |
| AI tanks, 3 a side | 4.2 MB/s | 1.7 MB/s |
| Crew tank against farm buildings | 4.7 MB/s | 1.1 MB/s |
| Crew tank near obstacles | 1.1 MB/s | 0.5 MB/s |
| Crew tank in the open | 0.27 MB/s | 0.20 MB/s |

What made it, and the rules that follow for code that runs every step:

- **A number passed to or returned from a function V8 doesn't inline is boxed into a new heap number** (12 bytes). The drive tested 28 hull outline points against every obstacle near the tank, two calls each: it now checks the hull's middle against each obstacle once (no point can be nearer than the middle less the hull's reach) and skips the points when none can be in reach. Sight lines sample the ground every 8 m through `groundAboveLine` (`src/sim/terrain.ts`), one call a line rather than one a point.
- **`Math.hypot` boxes its answer every call.** The AI, the obstacle and road distances and the sight lines use `Math.sqrt(dx * dx + dz * dz)` (a small `dist()` in `tank-ai.ts`), or compare squares.
- **`list.length = 0` gives the list's storage back**, so refilling it allocated again on every lookup. The obstacle grid's lookups fill `NEAR` and `ALONG` by count (`nearCount`, `alongCount`, `src/sim/obstacle-grid.ts`); `obstaclesNear`/`obstaclesAlong` remain for tests and make a new list.
- **Destructuring in a hot loop** (`for (const [hx, hz] of OUTLINE)`, `for (const [p, d, h] of [[...], [...]])`) goes through the iterator, and the second built arrays for every obstacle: flat arrays and an indexed loop instead.

The CTF AI-against-AI test plays the same matches to within a capture (square roots and `Math.hypot` can differ in the last bit).

## Tests

- `test/perf-tools.test.ts`: system names shortened, the busiest systems per timed frame, frames counted only while timing is on, snapshots and reused entries, the slot limit; a benchmark settling, measuring, counting dropped frames at 72 Hz, its GPU average and busiest systems, holding its settle clock during a map switch, a browser without GPU timing, cancelling; the perf CSV's new columns.
- `npm run test:xr` (part 1, step 7b): a short benchmark of the scene as it is finishes with frames measured, the busiest systems named and its line kept; every system is timed for the HUD.

## Headset check

On a Quest 3 after the deploy, with the cache cleared (Ctrl+Shift+R).

1. In the tank, press **X** for the perf HUD. Below the sight line there are two new lines: `gpu … ms  systems … ms`, then the four busiest systems. Report whether the GPU time shows a number or `-`.
2. HQ → **Dev menu** → **Practice** → **Benchmark → Range**. The menu closes; the HUD shows "settling", then "measuring, 30 s left" counting down. When it ends, the HUD shows four lines of results: read them out or take a photo.
3. Do the same with **Flag** (it switches to Two Farms first) and **Battle**.
4. Open the menu again: the Benchmark line under the buttons shows the last result.
5. Open the menus (HQ, the Dev menu, the field menu) and press a few buttons: everything should look and respond as before (the panel UI change).
6. Optional: on a PC page, the perf overlay's CSV link saves the log, with the benchmark's rows labelled `bench range` and so on.

After the frame spike pass:

7. Benchmark Range, Battle and Flag again and read out the results: compare the dropped frames with the 23, 54 and 50 of 2026-12-20.
8. In a battle or capture the flag, look at your orders board from your seat and lean to either side: the clock in the top right corner ticks each second and sits on the paper like the rest of the writing, with no box or shadow round it. Outside a timed game it is blank.
9. Move about the cabin, turn the turret and drive for a minute: everything moves as before (the position and rotation change).

After the driving and tank AI garbage pass:

10. Benchmark Flag and Battle again: compare the dropped frames with 15 (Flag, 2026-12-20, after the spike pass).
11. Drive along a farm's walls and into a gateway, and watch the AI tanks in capture the flag: they stop at walls and drive round houses as before.
