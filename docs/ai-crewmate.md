# The AI crewmate in the headset (F4.8)

John (2026-12-13): "Look at supporting an AI crewmate in the headset. The AI crewmate on a separate PC would only be for dev testing multiplayer." Until now one person could only play both seats with the practice crewmate ([crewmate.md](crewmate.md)) running as a second page on a PC. Now the same crewmate can sit in the other seat of the headset's own page: no second page, no crew code, no PC.

## What players experience

- **Turning it on.** Game menu → **You** → **AI crewmate: On** (kept for next time, or `?aicrew=1`). Playing alone, the crewman in its scarf appears in the other seat at once. **Off** leaves the other seat empty, as before. It is off by default for now; the new game menu's briefing (being built) will offer it as the default second seat through the same setting.
- **It does what the practice crewmate does**, with the same brain (`src/sim/crew-bot.ts`): in the gunner's seat it loads, lays and fires at the range's targets, an enemy that has shown itself, the biathlon boards from a firing box, and calls "On the way!", "Target!" and "Driver, halt". In the driver's seat it starts the engine (the Full procedure too), lets off the parking brake, and drives on your calls (Advance, Halt, Reverse, Left, Right, Route), round a biathlon race, to a spot you touch on the map, and holds the tank steady once the gun is laid (the firing lamp lit and the turret still for a second; it drives on while the gunner turns the turret). As commander on the map course it gives you the next checkpoint's heading.
- **Calls.** The menu's **Crew** tab shows the Calls while the AI crewmate is aboard, with its line saying what it is doing ("AI crewmate: laying on the 100 m target"). Its own calls go on the sign in front of you and the crew board, as a second player's do.
- **Swap seats** (You tab) moves you, and the AI crewmate takes the seat you left.
- **A crew comes first.** A crewmate who joins takes the AI crewmate's place; when they leave it comes back if the setting is on.
- **It waits at HQ.** While HQ's pages are up (the front page, a list, a briefing, the crew page or Settings opened from HQ), the other seat stays empty; the crewman sits down at **MOUNT UP**, and steps out again on **Leave to HQ**. The field menu (Y in the tank) and the Dev menu leave it working. (John heard it load and lay behind HQ on the Quest 3, 2026-12-13.)
- **No power traverse with the engine off.** As gunner with the engine stopped it loads, takes the power grip and waits until the engine runs. (Before the fix, the laying divided by the traverse's speed of 0; the NaN reached the turret and its sound, which threw every frame and froze the game, 2026-12-13.)
- **In an AI fight it plays like an AI tank** (since 21 December 2026, [ai-driver-jobs.md](ai-driver-jobs.md)): as driver in capture the flag or a skirmish it takes its team's jobs from the brain and drives them by the road graph; a driving call or a map spot is an order until Calls → **As you were**, a new tank or taking their flag.
- **Lessons are for one.** While a training lesson runs, the AI crewmate steps out of its seat, so the lesson's tank is yours alone.

## How it works

The practice crewmate's page works the controls the way a player does, so the host's page sees an ordinary second player. In the headset everything runs on one page, which is already the host and already owns the turret, the loading and the drive alone. So the AI crewmate runs `CrewBotSystem`'s same brain on this page, and puts what its hands do where a second player's page would have put it:

| Its seat | What its hands set | Where it goes |
| --- | --- | --- |
| Driver | the tillers, the hand throttle, the choke, the switches, the starter, the parking brake | the crewmate's controls the drive runs on while the crewmate drives (`aiDriverControls()`, the controls a guest driver's packet 6 fills) |
| Gunner | the power grip's twist and trigger, the elevation handwheel | `aiGunner` in `TurretSystem` (taken as a hand's would be) and `pullTrigger()` |
| Gunner | the shells and the breech lever | the loading's scripted hands (`scriptLoadingHand`, with its own `handUse`) |

Its hands still move between the controls at 0.8 m/s and close on each handle, but they don't go through the mechanism kit: a hand at a handle holds it, and the control takes the value the crewmate wants while it holds it (the choke and the hand throttle at 1.5 of their travel a second, the parking brake once the lever has been held down for 0.4 s). The kit has room for one player's two hands, and the AI crewmate's work only controls in the other seat, so this keeps the kit and the player's grip untouched.

It is drawn as a crewmate who joined: `netLink.aiPose` gives NetSystem its head, hands, what they hold (HoldKinds) and its feet, with no network delay, and NetSystem poses the crewman, its arms and its gloves locked on the controls. Its scarf is the colour four along from yours. The firing lamp reads its hands' HoldKinds as it reads a crewmate's.

`seating.ai` says the AI crewmate sits in `seating.crew` this frame (NetSystem sets it: the setting on, no crew joined, not the practice crewmate's page, no lesson on), and `seating.crewHere` with `crewIn(seat)` says someone sits in a seat, a second player or the AI crewmate; the drive, the loading's and the menu's "who" lines use it.

## Cost on the Quest 3

There is no second copy of the game: the crewmate's brain and its body's posing are all it adds. Measured with a CPU profile in the cloud container (Chromium, software rendering), the AI crewmate's work is about 0.2 ms a frame as driver or gunner, including posing its body. A Quest 3's cores are slower, so allow two to three times that: still well inside the game's 2 ms JavaScript budget, and the same as a second player's body costs. No new meshes or draw calls beyond the crewman that a second player already brings.

## Departures from the building skill

- No new model or Practice button: the AI crewmate is the crewman model, and the setting is its way in.
- Its check is in the network test's single-page `aiCrewChecks` (`ONLY_AI=1`), not the XR test: it needs only the page's own frames, and that test runs reliably in the cloud container.

## Tests

`npm run build && ONLY_AI=1 npm run test:net` (and in `NET_PART=2` on CI): one page with `aicrew=1&engine=full`. At HQ the seat is empty; after Free drive's MOUNT UP the AI crewmate sits as gunner drawn in its seat; with the engine still off it loads and waits on the power grip, the turret still and no page errors; then it loads, lays and hits the 100 m target with its hands seen on the elevation wheel, a shell, the breech lever and the power grip; lights the driver's firing lamp; calls on the sign. After Swap seats it is the driver: it starts the engine by the Full procedure, lets off the parking brake by its lever, advances with both tillers and halts on the calls, drives to a spot touched on the map, and as commander gives CP1's heading. Off in the menu, the seat is empty. `ONLY_BOT=1` still checks the practice crewmate on its PC page, unchanged.

`window.__bot` on the headset's page gives the AI crewmate: `ai`, `started`, `seat`, `status`, `driving`, `gunning`, `holding()`, `everHeld` and `call(name)`.

## Headset check

On the Quest 3 after the deploy, with the cache cleared, seated, alone (no crew).

1. At HQ, take the driver's seat card and pick **AI crewmate** for the other seat. Stay on HQ's pages for half a minute: nothing in the tank moves or sounds (no shell loaded, no turret ticking). Pick **Free drive** → **MOUNT UP**. Look over your right shoulder: the crewman sits in the gunner's seat and within a few seconds its right hand takes a shell from the rack, loads and closes the breech, and its left hand goes to the elevation wheel.
2. With the engine still off, wait 20 seconds: the crewman holds the power grip, the turret stays still and the game keeps running (this froze on 2026-12-13). Start the engine and stay parked. The turret turns to the 100 m target and the gun fires; the sign says "Gunner: On the way!", then "Gunner: Target!". It goes on to the 250 m and 500 m targets. Say how its hands look on the controls and whether any shot missed.
3. Drive off: after a couple of seconds the sign says "Gunner: Driver, halt". Halt: it fires. Menu → **Crew** tab → Calls → **Hold fire**, then **Fire at will**.
4. Menu → **You → Swap seats**. You are the gunner and the crewman moves to the driver's seat, its hands to the tillers.
5. Calls → **Advance**, **Left**, **Halt**, **Right**, **Reverse**, **Halt**: the tank moves as it does with the PC crewmate. Then **Route**, and fire from its halts.
6. Touch a spot on the map (map case, other hand's trigger): the sign says "To the driver" and it drives there.
7. Press **X** for the perf HUD while it drives the route and you lay the gun: report the frame time, and compare with the AI crewmate Off.
8. Menu → **AI crewmate: Off**: the crewman goes and the tank coasts to a stop (nobody drives).
