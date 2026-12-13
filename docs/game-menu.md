# The game menu: HQ

John asked on 2026-12-12 for a real game menu in place of the placeholder start screen and the tabbed Y menu. It should start the game modes, the tutorials and free roam, have a settings page for what a player needs, keep the dev menu with every existing option, and think through how picking a game and playing alone or with a friend fit together. The design canvas (https://claude.ai/artifact/WBy8gSZkQAH5Kv2Zbz5p6t) showed two flows and three WWII looks; John picked **flow B** (the game first, the crew on its briefing) and **look 1, orders on the map table**, on 2026-12-13.

This is the first of four steps. It builds the look, HQ, the mode lists, the briefings and the training page, and keeps today's tabbed menu as the **Dev menu**. The Settings page, the crew's shared HQ (one event, Ready, Leave to HQ) and the in-tank field menu on Y come next.

## What the player sees

HQ stands 1.4 m in front of the player as VR starts, 0.2 m below the eyes. It is 720 px wide, about 1.37 m, so it stands further off than the old start screen's 1.0 m. It is picked with a controller ray, or the mouse on the flat page. It is buff paper with an olive border. Headings are in stencil capitals, labels in typewriter type and help lines in plain Overpass: the crew board's faces, as TTF files in `public/fonts/` (UIKit builds its own glyph atlas from them).

- **Front page.** At the top is your crew: a card for each seat saying who sits there (You, Nobody, Friend (code QRST), the crewmate's name), and **Crew** to change who takes the other seat. Pressing the other seat's card moves you there, or asks to swap once a crewmate is aboard. Below that are the games: **Missions**, **Battle**, **Range & biathlon**, **Training** (with how many lessons are done) and **Free drive**. Then **Last time**, which starts the game you played last in one press. At the foot are **Settings**, **Dev menu** and **Exit VR** (only in VR).
- **A list** (Missions, Battle, Range & biathlon): a card for each game with one line on what it is and its map.
  - Missions: Capture the flag, Escort a convoy, Ambush a column, Hold the hill.
  - Battle: Advance to contact, Advance with a troop, Skirmish.
  - Range & biathlon: Range run, Biathlon race, Biathlon course, Driving drills.
- **A briefing**: the orders typed out, the map, at most three rows of choices, both seats, and **MOUNT UP**.
  - Capture the flag: Style, Tanks a side, Length.
  - Advance with a troop: Allies' skill.
  - Skirmish: Tanks a side.
  - Driving drills: Slalom, Hill, Bridge, Mud or Ford.
  - Free drive: the map, any of the six.
  - The other games have nothing to choose.
- **Training**: the Driver, Gunner and Commander courses' lessons side by side. Done lessons say so, the next one is filled in, and **START NEXT LESSON** starts it. Any lesson can be picked.
- **Crew**: who takes the other seat. **AI crewmate** (the crewman in the other seat does its job, [ai-crewmate.md](ai-crewmate.md); it turns on the same setting as the Dev menu's You → AI crewmate), **Nobody** (you swap seats as you need), **A friend** (makes a code to send them), **Practice crewmate on a PC**, or **Join a crew** (the keypad). In a crew it shows the code and state, **Leave crew** and **Pick a game**.

**Back** in the header goes up one page: a briefing to its list (Free drive's to the front page), the keypad to Crew, the rest to the front page. A picked choice is filled dark olive with buff words; nothing uses hover, which sticks under an XR ray. Every choice is at least 48 px tall (about 9 cm at 1.4 m).

## What stays in the Dev menu

John's rule (2026-12-12): player menus hold only what a player needs. The old tabbed menu (`public/ui/menu.uikitml`) is now the **Dev menu**, unchanged apart from **Back to HQ**, so every option and every element id the browser tests press still works. It opens from HQ's Dev menu button or with Y. These stay in it only:

- capture the flag's base guns, reinforcements and wrecks;
- Pop-ups;
- I feel queasy and the play-test stats;
- Cabin light and Dome lamps;
- the enemy's tuning rows, the practice shortcuts, the sights' shortcuts and the test rigs.

Until Settings has a page of its own (step 2), HQ's **Settings** opens the Dev menu on its Comfort tab. Don't call the dev menu "Workshop": John says that word means mods on Steam.

## How it starts a game

Every game starts through the same calls as the Dev menu's buttons (`startCtf`, `startEscort`, `startScenario` and the rest, `launch` in `src/systems/start-screen-system.ts`). So each game switches to its own map (`needMap`), and a guest's start asks the host, as before. Nothing new goes over the network in this step.

The briefing's choices for capture the flag, the troop and the skirmish are the host's settings (`setCtfSetting`, `setAllySkill`, `setSkirmishSize`), read back four times a second, so a guest's press shows once the host's word is back. HQ keeps the drill and Free drive's map itself. **Last time** is kept in the browser (`track-barrel.hq-last`) with that pick.

## Playing alone or in a crew

- **Alone**: with the AI crewmate it takes the other seat; with Nobody the seat is empty and you swap seats as you need, as before. The seat cards say which. Free drive → MOUNT UP is the old Play solo. The AI crewmate stays off until picked (its setting's default); making it the default second seat is a choice for John.
- **Making a crew** (A friend, or Practice crewmate on a PC): the crew page waits with the code. Once the crewmate is aboard it says so and goes back to the front page to pick a game. **Pick a game** goes there without waiting.
- **Joining** (by code, or a link with `?room=`): the crew page waits, then steps aside once the crewmate is aboard, as before. The host picks the games and both pages go to the map. Until step 3, the guest doesn't see the host's HQ.

## Code

- `src/sim/hq-menu.ts`: the catalogue of games, their lines, briefings and rows, and the words that depend on state (who is in the other seat, lesson labels, Back). Engine-free, tested in `test/hq-menu.test.ts`, which also checks that every id the system sets is in the panel.
- `src/systems/start-screen-system.ts`: draws HQ and starts the games. `window.__startScreen` gives `page`, `mode`, `game`, `click`, `text`, `shown`, `selected` and `position`.
- `public/ui/start.uikitml`: the panel. The ids the browser tests press keep their old names: `start-seat-*`, `start-join`, `start-host`, `start-practice`, `key-*`, `start-join-go`, `start-crew-*`.
- `startScreen.openMenu(tab)`: set by the Dev menu so HQ's Settings and Dev menu can open it.

## Tests

- XR part 1: HQ in front of the player, the seat cards, Missions' list, Back, Free drive's briefing with the tank's map filled in, and MOUNT UP closing it in solo mode. Parts 2 to 6 start with Free drive → MOUNT UP.
- Net: joining by the keypad and a link's crew page stepping aside, unchanged.

## Headset check

After the deploy, clear the cache (Ctrl+Shift+R) and enter VR.

1. HQ stands in front of you, a little below eye level. Is all of it readable from where you sit without leaning? Are the stencil headings, typewriter labels and help lines sharp? Look for flicker on the cards' edges.
2. Press the Gunner card, then Driver. The one you sit in fills dark and says You; the other says Nobody.
3. Missions → the four missions. Back. Battle → three. Back. Range & biathlon → four.
4. Missions → Capture the flag. The briefing shows Style, Tanks a side and Length, with Standard, 3 and Standard filled. Pick Brawl and 5: each fills at once. MOUNT UP: the map loads and the match starts. Y opens the Dev menu: the Missions tab shows Brawl, 5 a side.
5. Dev menu → Back to HQ. The front page's Last time says Capture the flag. Press it: a new match starts straight away.
6. Back to HQ → Range & biathlon → Driving drills → Mud → MOUNT UP: the tank waits short of the mud on the biathlon ground.
7. Back to HQ → Free drive → Two Farms → MOUNT UP: the farms load, no enemies.
8. Back to HQ → Training. Done lessons say "done", the next one is filled. START NEXT LESSON starts it.
9. Back to HQ → Settings opens the Dev menu on Comfort. Dev menu opens it on the tab you used last.
10. With a friend: Crew → A friend. Your friend joins by the code. On your page the crew page says they're aboard and goes back to the front page, and your seat cards show their name. Pick a game and MOUNT UP: both of you go to its map. On theirs HQ stepped aside once aboard.
11. Crew → AI crewmate: the front page's other seat card says AI crewmate, filled on the Crew page. MOUNT UP on any game: the crewman sits in the other seat and works it. Crew → Nobody: the seat is empty again.
12. The perf HUD (X) with HQ open: the frame time, against the old start screen.
