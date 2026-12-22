import { PhysicsSystem, World } from '@iwsdk/core';
import projectOptions from 'virtual:iwsdk-project';
import { preferHighPerformanceGpu } from './gpu-preference.js';
import { patchSyncedAccessors } from './perf/synced-accessors.js';
import { patchPanelUiScan } from './systems/panel-ui-scan.js';
import { settings } from './settings.js';
import { useMap } from './sim/maps/active-map.js';
import { DEFAULT_MAP, mapById } from './sim/maps/map-list.js';
import { MapSystem } from './systems/map-system.js';
import { WeatherSystem } from './systems/weather-system.js';
import { BodyHeightSystem } from './systems/body-height-system.js';
import { CabinBakeSystem } from './systems/cabin-bake-system.js';
import { CabinLightSystem } from './systems/cabin-light-system.js';
import { HedgeGapSystem } from './systems/hedge-gap-system.js';
import { HatchSystem } from './systems/hatch-system.js';
import { CalloutCardSystem } from './systems/callout-card-system.js';
import { CommanderVoiceSystem } from './systems/commander-voice-system.js';
import { CrewBoardSystem } from './systems/crew-board-system.js';
import { CalibrationSystem } from './systems/calibration-system.js';
import { ConvoySeatSystem } from './systems/convoy-seat-system.js';
import { CrewBotSystem } from './systems/crew-bot-system.js';
import { CrewStatusSystem } from './systems/crew-status-system.js';
import { CourseSystem } from './systems/course-system.js';
import { DriveSystem } from './systems/drive-system.js';
import { DriverStationSystem } from './systems/driver-station-system.js';
import { HullDirectionSystem } from './systems/hull-direction-system.js';
import { FiringLampSystem } from './systems/firing-lamp-system.js';
import { FiringSystem } from './systems/firing-system.js';
import { FrameRateSystem } from './systems/frame-rate-system.js';
import { GameMenuSystem } from './systems/game-menu-system.js';
import { GripSystem } from './systems/grip-system.js';
import { LeverSystem } from './systems/lever-system.js';
import { LoadingSystem } from './systems/loading-system.js';
import { MechanismBenchSystem } from './systems/mechanism-bench-system.js';
import { MenuPointerSystem } from './systems/menu-pointer-system.js';
import { MechanismSystem } from './systems/mechanism-system.js';
import { NetSystem } from './systems/net-system.js';
import { OwnHandsSystem } from './systems/own-hands-system.js';
import { PerfHudSystem, timeSystems } from './systems/perf-hud-system.js';
import { PeriscopeSystem } from './systems/periscope-system.js';
import { PlatformSystem } from './systems/platform-system.js';
import { PlayStatsSystem } from './systems/play-stats-system.js';
import { RangeRunSystem } from './systems/range-run-system.js';
import { RangeSystem } from './systems/range-system.js';
import { RideSystem } from './systems/ride-system.js';
import { SeatSystem } from './systems/seat-system.js';
import { SunSystem } from './systems/sun-system.js';
import { EffectsSystem } from './systems/effects-system.js';
import { ToneSystem } from './systems/tone-system.js';
import { SightSystem } from './systems/sight-system.js';
import { SmokeSystem } from './systems/smoke-system.js';
import { EnemySystem } from './systems/enemy-system.js';
import { UnitsSystem } from './systems/units-system.js';
import { CtfSystem } from './systems/ctf-system.js';
import { DamageSystem } from './systems/damage-system.js';
import { CombatSystem } from './systems/combat-system.js';
import { EscortSystem } from './systems/escort-system.js';
import { MissionsSystem } from './systems/missions-system.js';
import { HillSystem } from './systems/hill-system.js';
import { TankAudioSystem } from './systems/tank-audio-system.js';
import { StartScreenSystem } from './systems/start-screen-system.js';
import { TurretDialSystem } from './systems/turret-dial-system.js';
import { CompassSystem } from './systems/compass-system.js';
import { MapCaseSystem } from './systems/map-case-system.js';
import { ReplaySystem } from './systems/replay-system.js';
import { MapMarksSystem } from './systems/map-marks-system.js';
import { NavCourseSystem } from './systems/nav-course-system.js';
import { NavigatorSystem } from './systems/navigator-system.js';
import { ReportPointsSystem } from './systems/report-points-system.js';
import { TurretSystem } from './systems/turret-system.js';
import { TrainingSystem } from './systems/training-system.js';
import { hullClipHook } from './systems/hull-clip.js';

// On a two-GPU PC, start on the graphics card Link uses (src/gpu-preference.ts).
preferHighPerformanceGpu();

// Entities' positions and rotations read without making garbage (src/perf/synced-accessors.ts): before any entity exists.
patchSyncedAccessors();

// The map to start on (F5.12, docs/map-framework.md; `?map=`). The `ground` asset holds the default map's ground; on
// another, MapSystem builds its ground behind the black before the first view (F5.13, docs/map-switching.md).
useMap(mapById(settings.map) ?? DEFAULT_MAP);

void World.create(document.getElementById('scene-container') as HTMLDivElement, projectOptions).then((world) => {
  // The perf HUD runs first so it can time everything after it.
  world.registerSystem(PerfHudSystem, { priority: -100 });
  world.registerSystem(FrameRateSystem);
  // Before anything reads the head or hands: it raises or lowers the player for their character's height.
  world.registerSystem(BodyHeightSystem, { priority: -6 });
  // Just after it: it puts the player in their seat, on top of the body-height offset.
  world.registerSystem(SeatSystem, { priority: -6 });
  // Before the systems that read its grip state.
  world.registerSystem(GripSystem, { priority: -5 });
  // After it (it reads both grips); the eye height it takes moves the player from the next frame.
  world.registerSystem(CalibrationSystem, { priority: -4 });
  world.registerSystem(NetSystem);
  // Switching maps (F5.13): right after NetSystem, so a joining guest hears the map before any mode's word, and before
  // DriveSystem, which places the ground for the map the switch has just made active.
  world.registerSystem(MapSystem);
  // The weather (F5.11): after the map, whose sky it retints.
  world.registerSystem(WeatherSystem);
  // After NetSystem, which says who is host: the host drives the tank, a guest draws the host's. It moves the ground, not the cabin.
  world.registerSystem(DriveSystem);
  // Spike S2: before anything draws the hands on the moved rig. The seat system stands aside while it rides.
  world.registerSystem(RideSystem);
  // After both of them: the range's fog is the scene's, and the ride borrows it while it runs.
  world.registerSystem(RangeSystem);
  // After NetSystem, which updates the crew presence it shows.
  world.registerSystem(CrewStatusSystem);
  // Add the tank's systems here. ThrowablesSystem (loose objects, kept for
  // shells and casings) goes after any that hold a hand (handUse), since it
  // skips hands already holding something.
  // The mechanism kit moves every control built from it (levers, wheels,
  // grips, yokes, buttons), before the systems that read them and before
  // OwnHandsSystem draws hands on them.
  world.registerSystem(MechanismSystem);
  // The driver's convoy position (docs/convoy-seat.md): after the kit has moved the seat lever; SeatSystem (early in the next frame) raises the seat.
  world.registerSystem(ConvoySeatSystem);
  // The turret (F1.8): after the kit has moved its controls, before OwnHandsSystem draws hands on them. It turns a seated gunner's play space with the turret.
  world.registerSystem(TurretSystem);
  // The driver's turret position dial (F2.3): turns its pointer to the turret as TurretSystem drew it this frame.
  world.registerSystem(TurretDialSystem);
  // The compasses at both seats (F2.9): turn their cards to the tank and turret as drawn this frame; the driver's course crank is a kit control.
  world.registerSystem(CompassSystem);
  // The commander's map case (F2.10): after the turret has turned this frame (it hangs on the turret's wall), before OwnHandsSystem draws the hand holding it.
  world.registerSystem(MapCaseSystem);
  // The hatches (docs/hatches.md): after the kit has moved their levers and the convoy seat its wish; swings the lids before CabinLightSystem lets the daylight in through them.
  world.registerSystem(HatchSystem);
  // The cabin's lighting (docs/interior.md): turns the turret's light with it, after TurretSystem sets its angle.
  world.registerSystem(CabinLightSystem);
  // The cabin's baked shading (docs/cabin-bake.md): reads the bake and splits the hull's and turret's insides once; nothing per frame.
  world.registerSystem(CabinBakeSystem);
  // Loading and firing (F1.10): after the turret (the gun's elevation, the power grip's trigger), before the throwables and the hands drawn on the lever.
  world.registerSystem(LoadingSystem);
  // The shell's flight, after LoadingSystem fires it.
  world.registerSystem(FiringSystem);
  // Smoke screens (F3.1): after FiringSystem, whose shells landing lay them.
  world.registerSystem(SmokeSystem);
  // Enemy anti-tank guns (F3.2): after SmokeSystem, whose clouds hide the tank from them, and FiringSystem, whose decided shots knock them out.
  world.registerSystem(EnemySystem);
  // Sides and allied tanks (F5.19): after EnemySystem, whose battery the allies fight and whose enemies fight them back.
  world.registerSystem(UnitsSystem);
  // Capture the flag's masts, flags, guns and the replacement's fade (F5.22): after UnitsSystem, which runs the match and draws its tanks.
  world.registerSystem(CtfSystem);
  // The tank's damage (F3.4): after EnemySystem, whose shells strike it; it sets the drive's damage for the next frame.
  world.registerSystem(DamageSystem);
  // The combat scenario and the fight's tuning (F3.10): after DamageSystem and EnemySystem, whose state it judges and whose numbers it sets.
  world.registerSystem(CombatSystem);
  // Escort a convoy (F5.8): after CombatSystem, whose scenario and its own stop each other, and EnemySystem, which fires on its trucks.
  world.registerSystem(EscortSystem);
  // The F5.10 mission, ambush a column: after CombatSystem, which it stops, and DamageSystem and EnemySystem, whose state it judges.
  world.registerSystem(MissionsSystem);
  // Hold the hill (F5.9): after CombatSystem, which it stops on starting (and stops for); it judges the same state.
  world.registerSystem(HillSystem);
  // The range run (F1.11): after FiringSystem, whose decided shots it counts on the host.
  world.registerSystem(RangeRunSystem);
  // The callout card in each seat (F2.6): hangs on the hull and turret, drawn once; nothing per frame.
  world.registerSystem(CalloutCardSystem);
  // The firing lamp (F2.5): after FiringSystem (it hears every shot) and LoadingSystem (the breech as drawn), before the crewmate, who holds the tank steady while it is lit.
  world.registerSystem(FiringLampSystem);
  // The biathlon course (F5.3a): after DriveSystem has moved the tank, it follows it round the course's gates.
  world.registerSystem(CourseSystem);
  // Gaps pushed through plain hedges (docs/hedge-gaps.md): after DriveSystem has moved the tank through one, and MapSystem has swapped any new ground in.
  world.registerSystem(HedgeGapSystem);
  // The map-reading course (F2.12): after DriveSystem has moved the tank, it calls each checkpoint reached; before the crew board shows them (the map shows them next frame).
  world.registerSystem(NavCourseSystem);
  // The commander navigating (F2.13): hears touches on the map (MapCaseSystem, earlier in the frame) and gives the map course's headings from NavCourseSystem's run.
  world.registerSystem(NavigatorSystem);
  // Mission report points (F2.12b): follows the missions above, draws its route on the map case and feeds the board below.
  world.registerSystem(ReportPointsSystem);
  // The training path (F4.5, docs/training.md): after every system whose state its steps are ticked off by (the drive, the
  // hatches, the periscope's open from last frame), before the crew board shows the lesson's step.
  world.registerSystem(TrainingSystem);
  // The crew board (F6.5): after the systems whose notes it logs and whose state it shows (damage, the fight, the run, the course); it redraws only on a change.
  world.registerSystem(CrewBoardSystem);
  // After the kit has moved its levers: it reads them into the drive (DriveSystem drives by them next frame) and draws the gauges.
  world.registerSystem(DriverStationSystem);
  world.registerSystem(LeverSystem);
  world.registerSystem(MechanismBenchSystem);
  // After the systems it drives; their scripted hands are functions of time, so a frame late costs nothing.
  world.registerSystem(CrewBotSystem);
  // The commander's voice (docs/commander-voice.md): after every system whose notes ask for a call (the crewmate's too), before the tank's sounds, which duck under him.
  world.registerSystem(CommanderVoiceSystem);
  // The tank's sounds (F1.12): after everything they listen to has moved this frame (the drive, the turret, the loading).
  world.registerSystem(TankAudioSystem);
  // The play-test stats (F1.14): after every system that holds a hand (a squeeze the loading took a shell with is no miss) and after the range run it watches.
  world.registerSystem(PlayStatsSystem);
  // After the controls have moved, so hands drawn on them (grip locking) sit on them this frame.
  world.registerSystem(OwnHandsSystem);
  // The sun and the blob shadows (docs/sun.md): after every system that poses the things on the ground, before the sights draw them.
  world.registerSystem(SunSystem);
  // The battle effects (F6.2, docs/effects.md): after every system that lays puffs (firing, the enemies, the AI tanks), before the sights draw them.
  world.registerSystem(EffectsSystem);
  // Tone mapping (F6.2): keeps the renderer's tone mapper as the setting says, before anything draws.
  world.registerSystem(ToneSystem);
  // Spike S1's gunsight renders its view once everything in it has moved this frame.
  world.registerSystem(SightSystem);
  // The driver's periscope (F1.6): its yoke is a kit control, and like the gunsight it renders once everything in its view has moved.
  world.registerSystem(PeriscopeSystem);
  // The hull direction mark in the gunsight and the gunner's periscope (F2.4): turns it to the turret and periscope as drawn this frame.
  world.registerSystem(HullDirectionSystem);
  // Enemies seen, pencilled on the map (F2.11): looks through the gunsight and periscopes as they are open this frame.
  world.registerSystem(MapMarksSystem);
  // The biathlon replay (docs/biathlon-replay.md): records the race as drawn this frame, and films its screen once everything else has moved.
  world.registerSystem(ReplaySystem);
  // After NetSystem, which may have joined a crew from the page's link.
  world.registerSystem(StartScreenSystem);
  world.registerSystem(GameMenuSystem);
  // The controller pointer's beam and reticle on the panels (docs/menu-pointer.md): after the panels have opened, closed or moved this frame.
  world.registerSystem(MenuPointerSystem);
  world.registerSystem(PlatformSystem);
  // IWSDK's panel UI system walks the whole scene every frame to find its documents; this keeps a list (docs/perf-tools.md).
  patchPanelUiScan(world);
  // Last, once every system is registered: time each one's update() for the perf HUD and the benchmark (docs/perf-tools.md).
  timeSystems(world);
  // Handles for the automated XR tests.
  (window as unknown as { __debug: unknown }).__debug = { world, PhysicsSystem };
  (window as unknown as { __hullClip: unknown }).__hullClip = hullClipHook(world.renderer, world.camera, world.scene);
});
