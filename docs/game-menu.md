# The game menu: HQ

John asked on 2026-12-12 for a real game menu in place of the placeholder start screen and the tabbed Y menu. It should start the game modes, the tutorials and free roam, have a settings page for what a player needs, keep the dev menu with every existing option, and think through how picking a game and playing alone or with a friend fit together. The design canvas (https://claude.ai/artifact/WBy8gSZkQAH5Kv2Zbz5p6t) showed two flows and three WWII looks; John picked **flow B** (the game first, the crew on its briefing) and **look 1, orders on the map table**, on 2026-12-13.

Step 1 (PR #206) built the look, HQ, the mode lists, the briefings and the training page, and kept today's tabbed menu as the **Dev menu**. Step 2 (this note's second half) adds the **Settings** page, the crew's **shared HQ** and the in-tank **field menu** on Y.

## What the player sees

HQ stands 1.4 m in front of the player as VR starts, 0.2 m below the eyes. It is 720 px wide, about 1.37 m, so it stands further off than the old start screen's 1.0 m. It is picked with a controller ray, or the mouse on the flat page. It is buff paper with an olive border. Headings are in stencil capitals, labels in typewriter type and help lines in plain Overpass: the crew board's faces, as TTF files in `public/fonts/` (UIKit builds its own glyph atlas from them).

- **Front page.** At the top is your crew: a card for each seat saying who sits there (You, Nobody, Friend (code QRST), the crewmate's name), and **Crew** to change who takes the other seat. Pressing the other seat's card moves you there, or asks to swap once a crewmate is aboard. Below that are the games: **Missions**, **Battle**, **Range & biathlon**, **Training** (with how many lessons are done) and **Free drive**. Then **Last time**, which starts the game you played last in one press. At the foot are **Settings**, **Dev menu** and **Exit VR** (only in VR).
- **A list** (Missions, Battle, Range & biathlon): a card for each game with one line on what it is and its map.
  - Missions: Capture the flag, Escort a convoy, Ambush a column, Hold the hill.
  - Battle: Advance to contact, Advance with a troop, Skirmish.
  - Range & biathlon: Range run, Biathlon race, Biathlon course, Driving drills.
- **A briefing**: the orders typed out, the map, at most five rows of choices, each with a line under it saying in plain words what the choice in effect does (John, 2026-12-21), the last always the Weather ([weather.md](weather.md)), both seats, and **MOUNT UP**.
  - Capture the flag: Style, Tanks a side, Length.
  - Advance with a troop: Allies' skill.
  - Skirmish: Tanks a side.
  - Driving drills: Slalom, Hill, Bridge, Mud or Ford.
  - Free drive: the map, any of the six.
  - The other games have nothing to choose.
- **Training**: the Driver, Gunner and Commander courses' lessons side by side. Done lessons say so, the next one is filled in, and **START NEXT LESSON** starts it. Any lesson can be picked.
- **Crew**: who takes the other seat. **AI crewmate** (the crewman in the other seat does its job, [ai-crewmate.md](ai-crewmate.md); it turns on the same setting as the Dev menu's You → AI crewmate), **Nobody** (you swap seats as you need), **A friend** (makes a code to send them), **Practice crewmate on a PC**, or **Join a crew** (the keypad). In a crew it shows the code and state, **Leave crew** and **Pick a game**.

**Back** in the header goes up one page: a briefing to its list (Free drive's to the front page), the keypad to Crew, the rest to the front page. A picked choice is filled dark olive with buff words; nothing uses hover, which sticks under an XR ray. Every choice is at least 48 px tall (about 9 cm at 1.4 m).

## HQ outside the tank

John (2026-12-13): the big HQ panel inside the cabin looked odd against the walls and controls at different depths. In VR, HQ is now picked standing outside the tank, and MOUNT UP takes you in.

- **Where you stand**: on the ground off the tank's front corner, about 8 m from its middle (`OUTSIDE` and `outsideSpot` in `src/sim/cabin.ts`): the driver off the left corner, the gunner off the right, so a crew never stand in one spot. Your eyes are 1.62 m over the ground there, seated or standing (the body-height offset is kept on top). The ground's height comes from the map under that spot, as the tank stands.
- **Which way you face**: 40° away from the tank, so HQ stands in front of you and the tank beside it (on the right for the driver, on the left for the gunner), not hidden behind the panel. Turn your head to look at it.
- **Going in and out**: MOUNT UP, Last time, a lesson's start or the Dev menu button fade the view to black over 0.25 s, put you in your seat and fade back in (with a map to load, the map's own fade covers it). Leave to HQ and the Dev menu's Back to HQ take you out the same way. The first time, as VR starts, you're simply there.
- **The field menu stays in the tank**: Y's field menu, its calls and Settings opened from it are in the cabin as before.
- **Your crewmate sees you in your seat**, sitting still with your hands down, while you stand outside, so you don't see each other out there: nothing new goes over the network, the pose you send is just your seat's eye point. Drawing the crewmate standing beside you would be a follow-up.
- **On a flat page** nothing changes: HQ shows in the cabin, as before.

`seating.outside` (StartScreenSystem: HQ up, not the field menu) asks for it; SeatSystem moves the play space and sets `seating.outsideShown`; `window.__seats.outside` gives `{ wanted, shown, floor }`.

## What stays in the Dev menu

John's rule (2026-12-12): player menus hold only what a player needs. The old tabbed menu (`public/ui/menu.uikitml`) is now the **Dev menu**, unchanged apart from **Back to HQ**, so every option and every element id the browser tests press still works. It opens from HQ's and the field menu's Dev menu buttons, or with Y when the Dev menu's Test rigs → **Y opens** is set to Dev menu. These stay in it only:

- capture the flag's base guns, reinforcements and wrecks;
- Pop-ups;
- I feel queasy and the play-test stats;
- Cabin light and Dome lamps;
- the enemy's tuning rows, the practice shortcuts, the sights' shortcuts and the test rigs.

Don't call the dev menu "Workshop": John says that word means mods on Steam.

## How it starts a game

Every game starts through the same calls as the Dev menu's buttons (`startCtf`, `startEscort`, `startScenario` and the rest, `launch` in `src/systems/start-screen-system.ts`). So each game switches to its own map (`needMap`), and a guest's start asks the host, as before. Nothing new goes over the network in this step.

The briefing's choices for capture the flag, the troop and the skirmish are the host's settings (`setCtfSetting`, `setAllySkill`, `setSkirmishSize`), read back four times a second, so a guest's press shows once the host's word is back. HQ keeps the drill and Free drive's map itself. **Last time** is kept in the browser (`track-barrel.hq-last`) with that pick.

## Playing alone or in a crew

- **Alone**: with the AI crewmate it takes the other seat; with Nobody the seat is empty and you swap seats as you need, as before. The seat cards say which. Free drive → MOUNT UP is the old Play solo. The AI crewmate stays off until picked (its setting's default); making it the default second seat is a choice for John.
- **Making a crew** (A friend, or Practice crewmate on a PC): the crew page waits with the code. Once the crewmate is aboard it says so and goes back to the front page to pick a game. **Pick a game** goes there without waiting.
- **Joining** (by code, or a link with `?room=`): the crew page waits, then steps aside once the crewmate is aboard. A guest who joined by code goes to the host's HQ; a link's page steps aside, as before. See *The crew's shared HQ* below.

## Settings

HQ's **Settings** and the field menu's **Settings** open the same page; **Back** returns to where it was opened from. Tabs along the top, a row of buttons for each setting, and a line at the foot saying changes apply at once and are kept. Every row is the same setting as the Dev menu's row (`LIVE_ITEMS`), so the two always agree.

- **Comfort**: Vignette, Bumps.
- **Sound**: Master, Engine, Effects and Commander, each with − and + in steps of 10 percent.
- **You**: Seated or Standing, Coat colour (eight swatches, the one worn has a dark ring), Eye height (−, the value, +, and Seat's eye point), and Calibrate again (closes the menu and runs the eye calibration).
- **Tank**: Gearbox, Engine start, Map orders, Callout card, Hull in sights.
- **Picture**: Frame rate, Foveation.
- **Crew** (only in a crew): your microphone and the crewmate's voice.

Left in the Dev menu, by John's rule: Pop-ups, I feel queasy, the cabin light and dome lamps, the HUD, shadows and every tuning row. The unit test checks that none of these is offered on the Settings page.

## The crew's shared HQ

In a crew both players see one HQ. The host decides which shared page shows (front page, a list, a briefing or Training), which game, the drill and Free drive's map, and sends it as one reliable event, `hq` `{page, group, game, drill, map}` (`null` page = HQ closed). The guest's presses ask the host with `hq-ask` (`go` to a page, a `pick` on the briefing, `launch`, `again` or `leave`), and the host's answer comes back as the next `hq`. Settings, Crew, the keypad and the field menu are each player's own: the host moving between pages never pulls the guest out of Settings, and the guest comes back to the shared page on Back.

**MOUNT UP from either player starts the game for both.** The design had a Ready button for each player; I left it out because one player always presses for the crew in practice, and a Ready that waits on someone who has taken the headset off would stall the start. Say if you want it.

## The field menu (Y in the tank)

**Y** opens the field menu in front of you, **Y** or **B** closes it (M and Escape on a PC page, as before). It doesn't pause the game.

- **Back to the tank**: closes it.
- **Start again: <game>**: starts the game you're playing again.
- **Swap seats**: as the Dev menu's Swap seats (asks the crewmate when there is one).
- **Back in my seat**: puts your head back at your seat's eye point (as after leaning out of the seat).
- **Calls to your crewmate** (with a crewmate or the AI crewmate): the calls page. The gunner gets the drive calls (Advance, Halt, Reverse, Left, Right, Route, Course); the driver gets the gun calls (Fire at will, Hold fire, AP, HE, Smoke). They are the same calls as the hand signals and the voice.
- **My microphone: On / Muted** (with the microphone allowed).
- **Settings**, **Leave to HQ** (stops the game for both and opens the front page; a guest's press asks the host), **Dev menu** and **Exit VR** (in VR only).

The line at the top says who you're playing with: the crewmate's name, the AI crewmate, or alone.

**Y opens** (Dev menu → Test rigs) sets Y back to opening the Dev menu, for testing (`devmenu` in the URL and saved settings; off by default; the browser tests set it on).

## Pressing a button

A trigger press counts when it starts on a button and is let go anywhere on the same button, however long it is held (`src/sim/button-press.ts`, used by `PanelUi.on` for HQ and the Dev menu). Moving off the button, onto the panel or another button, before letting go cancels it, as on a PC.

Until 2026-12-15 the panels used the pointer library's `click`, which counts only when the press and the release land on the very same piece of the button (its card, or one of its words) within 0.8 s. Squeezing the trigger tips the controller: at HQ's 1.4 m a degree moves the dot about 2.5 cm, and the "Change" word fills most of the 20 cm-wide Crew card, so a press that began on the word and ended on the card around it was lost (reproduced in the emulator before the fix). John found the Crew card sometimes needed two pulls. Nothing else at HQ can take a press: the two menu panels are the only things the ray can hit, and a hidden one is skipped.

## Code

- `src/sim/hq-menu.ts`: the catalogue of games, their lines, briefings and rows, and the words that depend on state (who is in the other seat, lesson labels, Back). Engine-free, tested in `test/hq-menu.test.ts`, which also checks that every id the system sets is in the panel.
- `src/systems/start-screen-system.ts`: draws HQ and starts the games. `window.__startScreen` gives `page`, `mode`, `game`, `click`, `text`, `shown`, `selected` and `position`.
- `public/ui/start.uikitml`: the panel. The ids the browser tests press keep their old names: `start-seat-*`, `start-join`, `start-host`, `start-practice`, `key-*`, `start-join-go`, `start-crew-*`.
- `startScreen.openMenu(tab)`: set by the Dev menu so HQ's Dev menu button can open it. `startScreen.onY()` and `onB()`: the Dev menu passes Y and B on when it is shut.
- `window.__startScreen` also gives `shared` (the shared page), `tab` (the Settings tab), `y()` and `b()`.
- `stopModesNow()` in `src/systems/map-system.ts`: Leave to HQ stops every mode on the host.
- `parkTank()` in `src/systems/tank-park.ts`: then the tank goes back to how it is found, for both players ([tank-park.md](tank-park.md)).

## Tests

- XR part 1, pressing: a trigger press on the Crew card's "Change" word that slides onto the card before letting go opens the Crew page; one that slides onto the Gunner card does nothing.
- XR part 1: HQ in front of the player, the seat cards, Missions' list, Back, Free drive's briefing with the tank's map filled in, and MOUNT UP closing it in solo mode. Parts 2 to 6 start with Free drive → MOUNT UP.
- XR part 1, HQ outside: at HQ the head stands more than 6 m from the hull's middle, in front of it, eyes 1.4 to 1.9 m over the ground; after MOUNT UP the view fades back in with the head on the seat's eye point.
- XR part 1, the field menu: Y opens it ("Playing alone."), its Settings button opens Comfort, a Vignette press reaches the setting, B goes back to the field menu and Y closes it.
- Net: joining by the keypad and a link's crew page stepping aside, then the shared HQ: the host's Leave to HQ brings both to the front page, the guest's Missions and the host's capture the flag show on both, Back twice, and the guest's Free drive → MOUNT UP closes HQ on both.
- Unit: the Settings rows exist in the panel, fit, are plain ASCII and hold none of the dev-only settings; the field and calls ids; Back from each new page; reading the `hq` and `hq-ask` events.

## Headset check

After the deploy, clear the cache (Ctrl+Shift+R) and enter VR.

1. HQ stands in front of you, a little below eye level. Is all of it readable from where you sit without leaning? Are the stencil headings, typewriter labels and help lines sharp? Look for flicker on the cards' edges.
2. Press the Gunner card, then Driver. The one you sit in fills dark and says You; the other says Nobody.
3. Missions → the four missions. Back. Battle → three. Back. Range & biathlon → four.
4. Missions → Capture the flag. The briefing shows Difficulty, Style, Tanks a side and Length, with Normal, Standard, 4 and Standard filled, and a help line under each row (more in [ctf.md](ctf.md#difficulty-2026-12-21), step 7d). Pick Brawl and 5: each fills at once. MOUNT UP: the map loads and the match starts. Y opens the Dev menu: the Missions tab shows Brawl, 5 a side.
5. Dev menu → Back to HQ. The front page's Last time says Capture the flag. Press it: a new match starts straight away.
6. Back to HQ → Range & biathlon → Driving drills → Mud → MOUNT UP: the tank waits short of the mud on the biathlon ground.
7. Back to HQ → Free drive → Two Farms → MOUNT UP: the farms load, no enemies.
8. Back to HQ → Training. Done lessons say "done", the next one is filled. START NEXT LESSON starts it.
9. Back to HQ → Dev menu opens the Dev menu on the tab you used last.
10. With a friend: Crew → A friend. Your friend joins by the code. On your page the crew page says they're aboard and goes back to the front page, and your seat cards show their name. Pick a game and MOUNT UP: both of you go to its map. On theirs HQ stepped aside once aboard.
11. Crew → AI crewmate: the front page's other seat card says AI crewmate, filled on the Crew page. MOUNT UP on any game: the crewman sits in the other seat and works it. Crew → Nobody: the seat is empty again.
12. The perf HUD (X) with HQ open: the frame time, against the old start screen.

Step 2: Settings, the shared HQ and the field menu.

13. HQ → Settings. Press each tab: only its rows show and the panel stays the same size. Comfort → Vignette Strong: the vignette tightens when you drive. Sound → Engine − three times: the engine is quieter, the value says 70%. You → a coat swatch: your cuffs change. Tank → Gearbox Stick shift. Back returns to the front page.
14. MOUNT UP on Free drive. Press Y: the field menu opens in front of you and says "Playing alone." Is everything readable and easy to hit? B closes it.
15. Y → Settings → Picture → 72 Hz: the wrist HUD shows 72. Back returns to the field menu, not HQ. Y closes it.
16. Y → Swap seats: you move to the other seat and the menu shuts. Lean far out of the seat, then Y → Back in my seat: your view is back at the seat's eye point.
17. Y → Start again: Free drive starts afresh. Y → Leave to HQ: the front page opens.
18. Crew → AI crewmate → Free drive → MOUNT UP, in the gunner's seat. Y → Calls to your crewmate → Advance: the AI crewmate drives off. Halt: it stops.
19. With a friend: on the front page, the friend presses Missions: your HQ shows the list too. You press Capture the flag: both see the briefing. Your friend opens Settings and you press Back: their Settings stays put, and their Back takes them to the front page with you. Your friend presses MOUNT UP: both of you go to the farms.
20. With a friend, in the match: your friend presses Y → Leave to HQ: the match stops and both of you see the front page.
21. Dev menu → Test rigs → Y opens → Dev menu: Y now opens the Dev menu. Set it back to Field menu.

HQ outside the tank.

22. Enter VR: you stand on the ground off the tank's front-left corner, HQ in front of you and the tank to your right. Turn to look at it: does it look right from outside (tracks, hull, turret, nothing floating or missing)? Is the ground under your feet, not above or below? Is HQ easier to read than it was inside?
23. Press the Gunner card: you move to the front-right corner, the tank to your left. Back to Driver.
24. Free drive → MOUNT UP: a quick fade to black and you're in the driver's seat, facing forward. Was the fade comfortable, or too quick or too slow?
25. Y → Leave to HQ: the same fade, and you're outside again with HQ in front of you.
26. With a friend, both at HQ: you each stand at your own corner (you won't see each other out there: each crewman stays drawn in their seat). MOUNT UP: both of you go in, and your friend's crewman moves again once they're seated.

Pressing a button (2026-12-15).

27. At HQ, press the Crew card ten times in a row (Back between each), aiming at the word "Change" and squeezing the trigger naturally, slow and quick. Each single pull should open the Crew page. Does any press still need a second pull?
28. Press and hold the trigger on a card, drag the dot off it onto the panel's paper, and let go: nothing happens. Press on the Gunner card and let go on Driver: neither is picked.
