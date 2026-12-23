# The tank parked on leaving a game

John's note (2026-12-15): back at HQ the tank still ran on behind it, engine idling and everything as the game left it. Leaving a game now puts the tank back as it is found, so nothing runs on behind HQ and the next game starts from the same place every time.

## What happens

Leave to HQ on the field menu (Y), or the Dev menu's Back to HQ, stops every game as before (the map's modes, capture the flag, the skirmish, a training lesson, a ride), and then parks the tank:

- **Where it stands**: at the start of the map it is on (the training area's origin, the biathlon ground's start, each mission map's own), at rest and settled on the ground.
- **The engine**: stopped, run down and cold (the coolant back at the air's 15 °C), whatever the Engine start setting. The stall and cough counts carry on, as the stats count their changes.
- **Damage**: everything mended, the engine's, the tracks', the traverse's and the crew's.
- **The driver's controls**: the gear lever in neutral, the hand throttle closed, the parking brake on (as the game starts, unless a test's `brake=0`), the battery and ignition off, the choke in.
- **The gun**: the turret and gun forward, every shell back in the rack and the breech open and empty (the loading's stats cleared, as a Practice start does). The rack's choice (Mixed, AP and so on) stays, as it is a setting.

**Nothing more is said** (John's note, 2026-12-23: back at HQ from capture the flag the commander still called the fight, and "Repairs done" after it). At HQ the commander's call under way is cut short (its hiss fading out over 10 ms, so it doesn't pop), the calls waiting are dropped and no new ones are said; and the damage notes, the mending above among them, go nowhere: not on the board, the floating sign or the intercom. Both go by `seating.atHq` on each page, so a guest's page, which hears of the mending after the host's word to go to HQ (the same reliable, ordered channel), is quiet too. Leaving also ends capture the flag, whose news calls that a draw: that is asked for but not said.

Left as they were: the seats, the hatches (a Dev menu setting), the map, and the settings.

MOUNT UP (or Last time, or Start again) starts the game as before. A driver whose Engine start is Running finds the engine running, as they do when the game loads; any other start finds it stopped, to start themselves. Most games start the engine warm themselves anyway (a range run, the battles, the missions).

## Two players

The host decides, as with everything about the tank. A guest's Leave to HQ asks the host (`hq-ask` with `leave`), which stops the games and parks the tank for both:

1. The host mends the tank and parks its drive (the tank's state packets carry it to the guest).
2. Each page does its own share of the rest: the driver's controls (the driver's page drives the tank with them; the other page's follow the tank's), and the turret and the loading on the page that lays the gun.
3. The host does its share at once and sends the reliable event `tank-park` (no fields) for the guest to do its. It is a crew event (never dropped as from an older map).

A map still loading when the crew leaves (a game picked a moment before) finishes loading, but its game doesn't start and the tank is parked there, not started warm.

## Code

- `src/systems/tank-park.ts`: `parkTank()` (host), each page's share, `listenForTankPark()` (StartScreenSystem listens), `tankParks()`.
- `src/systems/drive-system.ts`: `parkDriveAtStart()` (host: the drive at the map's start, neutral, engine stopped and cold, the Engine start setting kept so Running doesn't restart it at once) and `engineAsSetUp()` (host: MOUNT UP starts the engine for a Running driver).
- `src/systems/driver-station-system.ts`: `parkDriverControls()`.
- `src/systems/start-screen-system.ts`: `stopGames()` for Leave to HQ and the Dev menu's Back to HQ; `launch()` calls `engineAsSetUp()`. `window.__startScreen.parks` counts this page's parks.
- `src/systems/commander-voice-system.ts`: at HQ, `cut()` stops the call under way and the queue is emptied each frame (`window.__commander.waiting()` counts it). `src/systems/damage-system.ts`: `drawSign()` drops its notes at HQ.
- `src/systems/map-system.ts`: `stopModesNow()` drops a game waiting for its map; a map finished while at HQ parks the tank instead of starting it warm.

## Tests

- XR part 1: with the engine running hot, the tank moved, the brake the other way, the turret at 60° and a shell in the breech, Leave to HQ brings it back to the start with the engine off and cold, in neutral, the brake as at the start, the turret forward and the breech empty; a hit and a fire order asked for as the player leaves go unheard at HQ (the call under way cut, none waiting or said, no "repaired" asked, the damage sign empty); then Free drive → MOUNT UP takes the player back in.
- Net: before the shared HQ checks, the host's engine running, the tank moved, a gear in, the driver's brake the other way and the gunner's turret at 40°; the host's Leave to HQ parks it on both pages (each page's park counted). After MOUNT UP the engine runs again for these pages' Running setting.
- Unit: `tank-park` is named as a crew event (test/map-switch.test.ts).

## Headset check

After the deploy, clear the cache (Ctrl+Shift+R) and enter VR.

1. Free drive → MOUNT UP. Start the engine, put it in gear and drive off a little way; turn the turret and load a shell. Y → Leave to HQ. Standing outside, listen: the engine should be silent. Look at the tank: back where it started, turret forward.
2. Free drive → MOUNT UP: you're at the start, engine off, in neutral, the parking brake up, the battery and ignition off, the breech empty and the rack full.
3. Missions → Capture the flag → MOUNT UP. Take a hit or two, then Y → Leave to HQ while the commander is talking. At HQ he stops at once and says nothing more: no "Repairs done", no draw. Missions → Capture the flag again: the tank starts mended.
4. With a friend in the gunner's seat: drive, turn the turret, load. Your friend presses Y → Leave to HQ. On both headsets the tank is quiet, and after MOUNT UP the turret is forward and the breech empty on both.
5. If your Engine start is Running (Settings → Tank): Leave to HQ, the engine stops; MOUNT UP, it's running again when you're in.
