# Performance tools and the panel UI fix

From the code quality and performance review of 2026-12-20 ([the review](https://claude.ai/artifact/7JqRtutE9Sont6DBah4CNm)): measure on the headset routinely, so each optimisation goes after what the Quest is actually short of, and remove the biggest per-frame cost the review found.

## What changes

- **The busiest systems on the perf HUD.** While the HUD shows (X on the left controller, H on a PC page), every ECS system's `update()` is timed. ECS (entity-component system) is IWSDK's way of organising the game: each system is one piece of per-frame code, such as `DriveSystem` or IWSDK's own `PanelUISystem`. The HUD shows a new line, `gpu 5.10 ms  systems 2.41 ms`, and under it the four busiest systems with their ms a frame, averaged over the last second, for example `Units 0.31 Drive 0.20 Loading 0.12 TankAudio 0.11`. Timing is off while the HUD is hidden, and then costs one test per system. The build keeps class names (`keepNames` in `vite.config.ts`, about 44 KB more gzipped JavaScript) so the deployed game shows `Input` rather than a minified `T1t`. GPU time shows `-` where the browser has no WebGL timer queries, as on the Quest browser (2026-12-20): there, Meta's OVR Metrics Tool overlay shows GPU load.
- **The main view's GPU time.** The same `GpuTimer` the gunsight uses now times the main view's render while the HUD shows. A browser that hides timer queries (WebGL's `EXT_disjoint_timer_query_webgl2`, which some browsers withhold to stop fingerprinting) shows `-`. The gunsight and periscopes keep their own line.
- **The perf CSV** gains `gpu_ms_avg`, `systems_ms` and `busiest_systems` columns, before `label`.
- **The benchmark.** Dev menu → Practice → **Benchmark**: *Here* (the scene as it is), *Range* (the training area, nothing running), *Battle* (Advance with a troop) or *Flag* (capture the flag on Two Farms). It sets the scene up, waits for any map switch and then 5 s to settle, and measures 30 s. The HUD shows while it runs and for 20 s after. The result is one line, shown on the HUD in four short lines, in the menu's Benchmark line, in the console and kept in the browser (the last 20, `track-barrel.bench`):

  `Benchmark flag: 71.8 fps at 72 Hz, frame 13.93 p95 14.10 ms, dropped 3, cpu 6.20 (systems 2.50), gpu 8.10 ms, 113 calls, 142k tris; busiest Units 0.40 Drive 0.20 …`

  The perf log's rows are labelled `bench <name>` while it measures. `window.__perf.bench(name, settleS, runS)` runs one from a test.
- **IWSDK's panel UI system no longer walks the scene every frame.** In `@iwsdk/core` 1.2.0, `PanelUISystem.update()` walked all of the scene's 2,176 objects and the camera every frame, into a new `Set`, to find the menus' UIKit documents. `src/systems/panel-ui-scan.ts` keeps them in a list instead, walked again every 0.5 s (and every frame until the first is found), and ticks them exactly as IWSDK does. Measured headless on capture the flag at about 10 fps: 0.99 ms a frame before, 0.24 ms after (there it still walks every fifth frame; at 72 Hz it walks once in 36 frames). Remove it once IWSDK caches its documents itself.
- **Less garbage each frame.** `goingUnder` and `fellOffBridge` (`src/sim/course.ts`, run for every tank every frame) no longer make a new `[-1, 1]` array per call, and capture the flag's pennant places are reused instead of a new object per flag per frame.

## Numbers

What the HUD's new lines are for: the budgets in the build skill, 11.1 ms a frame at 90 Hz (13.9 ms at 72 Hz), game JavaScript 2 ms (3 ms at most), 100 draw calls (150), 300,000 triangles (500,000). A frame time near the budget with a GPU time close to it means the GPU is the limit (shading, overdraw, resolution); with a GPU time well under it, the CPU is (systems, draw calls).

## Network and crewmate

Nothing is shared: each page times itself. The practice crewmate has nothing to learn.

## Departures from the building skill

- No `src/sim` module: the timings and benchmark are in `src/perf/`, beside the perf recorder, engine-free and unit-tested the same way.
- No net check: nothing is shared.
- The Benchmark row is in the Dev menu's Practice tab, not a new tab: it is a developer's tool.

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
