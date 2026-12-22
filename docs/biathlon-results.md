# Biathlon score board and end screen (F5.3e)

John's ask (2026-12-22): a score board for the biathlon race with an end screen to go again or exit, and the tank stopping by itself once the race is over, with its controls back as they are at the start.

Before this, crossing the finish of lap 3 stopped the clock and put "Finished in 17:42.3: Silver" on the sign and the run clocks, and nothing else happened: the tank drove on as the driver left it, and starting again meant the Y menu's Start again or the Dev menu.

## What players experience

1. **The finish.** Crossing the line at the end of lap 3 stops the clock as before ("Finished in 17:42.3: Silver" on the sign and the clocks).
2. **The tank stops.** At once the tank is braked to a halt, whoever drives (a player, the AI crewmate, the practice crewmate or nobody): the accelerator and tillers count as let go, the gearbox goes to neutral and the brakes hold it as the parking brake does, within the comfort cap (1 m/s², so about 8 s and 35 m from 30 km/h; no jolt). The driver's own levers don't move while it brakes; the finish sign says why the tank is stopping.
3. **Parked as at the start.** Once it stands still the tank is parked where it is, as a game starts: the engine stopped and cold, the gear lever in neutral, the parking brake as the game starts (on, unless `brake=0`), the battery and ignition off, the choke in, the hand throttle closed, the turret forward and every shell back in the rack. This is Leave to HQ's park ([tank-park.md](tank-park.md)) without the move back to the map's start.
4. **The score board.** Three seconds after the finish, once the tank has stopped (or 12 s after the finish whatever), the score board opens in the cabin in front of each player, on HQ's panel in its "orders on the map table" look:
   - the race's time in big figures, the medal ("Gold medal!", "Silver medal", "Bronze medal", "Finished", or "Finished (assisted)" after a Dev menu shortcut), and where it came on this player's best races ("Your best race yet!", "Number 3 of your best races.", "Not quick enough for your best 5.", "Assisted: not on your best races.");
   - **This race**: each lap's own time, the driving time and the penalties added ("Driving 16:42.3, penalties +1:00"), the shooting ("Shooting: line 1 2/3, line 2 3/3 (1 miss)"), and what each penalty was for (loops driven, loops not driven, slalom faults, bridge falls, each with the time it added) or "none, a clean race";
   - **Your best races**: this player's five quickest unassisted races, kept on their own headset, with the time, medal, boards down and the day; the race just run is filled dark if it made the board;
   - the medal times and how far the race was from the next medal up ("0:42.3 off gold.");
   - three buttons: **Race again** (a new race for the crew, from the start line, as MOUNT UP starts one: the engine running if the driver's Engine start is Running), **Leave to HQ** (both players, as the field menu's), and **Back to the tank** (shut it and stay; Y shuts it too).
5. **Back to the tank** leaves the tank parked where it stopped. Starting the engine and letting the brake off drives on as usual; the practice and AI crewmates sit still until the player gives them a call or a map order.

## How it works

- **Lap times.** The race keeps when each lap was counted (`RunSnapshot.lapAt`, on the run's clock before penalties), so each lap's own time is the difference. The `run` event gains `lapAt`; a page from before it reads none.
- **The stop** is the host's (it runs the drive). `RangeRunSystem` sees its race go to `done` and calls `holdTank('hold')`: `DriveSystem.runHost` then steps the tank with a copy of the driver's controls with the accelerator, tillers, clutch and hand throttle let go, neutral and the parking brake on. Below 0.05 m/s (or after 20 s) it calls `parkTankHere()` (`src/systems/tank-park.ts`): the engine stopped cold, this page's share parked, and the `tank-park` event so the guest parks its share (the driver's controls on a guest driver's page, the turret and loading on a guest gunner's). Then `holdTank('release')` lets go as soon as the driver's own controls have the parking brake on (their reset has arrived) or after 3 s, so a guest driver's old controls can't move the tank between the park and their reset. A race started again or stopped during the stop lets go at once.
- **The score board** is HQ's `race` page (`public/ui/start.uikitml`, `StartScreenSystem.racePage`), each player's own like the lesson page: in the cabin, not outside the tank. Its words come from `src/sim/race-results.ts` (`raceCard`, `boardLine`, `placeNote`), all plain ASCII. It shuts when the race is started again or stopped, and follows the crew to HQ when the host leaves for it. Race again goes through MOUNT UP's own start (`launchIntent` of the `race` game), so a guest's press asks the host.
- **Best races** are each page's own, in `localStorage` under `track-barrel.biathlon-best` (time, medal, boards down, day; five at most, quickest first). A page records a race it saw running through to its finish, unless it was assisted; the practice crewmate's page records none.
- **The crewmates.** Driving, the practice and AI crewmates would start the engine and let the parking brake off as soon as they saw them; after a race's finish they sit out (hands resting on the tillers) until a call or a map order.
- **Nothing new on the network** but `lapAt` in `run`: the park reuses `tank-park`, and the page and the buttons use the existing `run-ask`, `hq-ask` and `hq` events. `run-ask` gains `what: 'finish'` for the Dev menu's Finish (a host on an older build ignores it).

## Dev menu shortcut

Dev menu → Practice → Biathlon race → **Finish** ends the race on now as if the crew crossed the finish line on each lap left: a line not yet shot owes its standing boards, and loops owed are added to the time. It is marked assisted, so its time is no best and it doesn't go on the best races. Use it while driving to see the stop, the park and the score board without three laps.

## Numbers

| What | Value | Why |
| --- | --- | --- |
| Braking | the parking brake's, within the 1 m/s² comfort cap | No jolt in the headset |
| Counts as stopped | under 0.05 m/s; parked anyway after 20 s | The drive's own still speed |
| Hold after the park | until the driver's parking brake is on, at most 3 s | A guest driver's reset takes a round trip |
| Score board opens | 3 s after the finish once the tank is under 0.3 m/s, or 12 s after the finish | The finish sign is read first |
| Best races kept | 5 a player | Fits the panel |

## Tests

- `test/race-results.test.ts`: lap times, the card's words for a whole race, the medals and how far from the next, `lapAt` in the run event (and none from an older page), Finish, the best races board and reading it back, ASCII only.
- `test/hq-menu.test.ts`: the page's ids exist in the panel; Back from it shuts the panel.
- XR step 6r' (part 1, `theRaceScoreBoard`): a race driven on, Finish, the tank braked to a stop though the driver pushes on, parked (engine off, neutral, switches off), the hold letting go; the score board in the cabin with the assisted title, the time, lap 1 and the place note (screenshot `artifacts/xr-race-score-board.png`); Race again starts a new race at the start line and shuts it.
- Net `raceChecks` (both links): the guest's Finish ends the race on both pages, the host parks the tank and the guest gunner its share, both pages open the score board with the same time; the host's Race again starts a new race on both and shuts both boards.

## Headset check

After the deploy, with the cache cleared (Ctrl+Shift+R):

1. HQ → Range & biathlon → Biathlon race → MOUNT UP. Drive off after Go and get up to speed (20 km/h or more).
2. Y → Dev menu → Practice → Biathlon race → **Finish**. The tank should slow smoothly to a halt in about 5 to 8 s with no jolt, even if you keep the accelerator or tillers pushed.
3. Once stopped: the engine should be off (engine sound gone, RPM 0), the gear indicator N, the parking brake lamp lit and the lever up, the battery and ignition switches down, the hand throttle closed. In the gunner's seat the turret should be facing forward with the shells back in the rack.
4. The score board should open in front of you a moment later: "Finished (assisted)", the time, three lap times, the driving time with "+6:00" penalties (Finish counts the boards you didn't shoot as loops not driven), "Shooting: line 1 0/3, line 2 0/3, no misses", the medal times, and "Assisted: not on your best races." Is it readable at arm's length, and does it sit well in the cabin?
5. Press **Back to the tank**: the board goes, and the tank stays parked. Start the engine and let the brake off: it should drive as normal.
6. Y → Dev menu → Finish again on a new race, then **Race again** on the score board: a new race should start at the start line with the countdown.
7. Drive a real race to the finish (or as far as you like and then let the crewmate's race decide it): at the finish the tank should stop by itself, and the board should show your laps, your shooting, your penalties and the race on "Your best races" (filled dark), with "Your first race on the board."
8. **Leave to HQ** on the score board should take you (and a crewmate) to HQ's front page.
9. With the AI crewmate driving (HQ → Crew → AI crewmate, you in the gunner's seat): at the finish the tank stops and the crewmate shouldn't start the engine or let the brake off again until you give it a driving call.

Report what the score board says, and whether the stop felt comfortable.
