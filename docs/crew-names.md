# Crew names for stats and leaderboards

John's ask (2026-12-23): an automatic crew name that is the same whenever the same two players play together, used for stats and leaderboards. He picked leaderboards kept on each headset, not shared online (2026-12-23).

## How WWII crews were known

A tank crew went by its tank. US crews painted a name on the hull or gun barrel, often starting with their company's letter (C Company's "Cobra King", the first tank into Bastogne); some British regiments named their tanks by squadron letter too. Official records used the tank's registration number, the turret or tactical number, and the radio call sign, and within a unit a crew was often "Sergeant So-and-so's tank". The game uses the painted-name style: two words, such as "Lucky Lady" or "Iron Duke".

## What players experience

- **A crew's name.** Each crew has a name made from its two players: two words such as "Merry Charger". The same two players always get the same name, whoever hosts, whoever drives, on any day, as long as each plays on the same headset or browser as before.
- **Who counts as a crew.**
  - You and a friend are one crew.
  - You alone are a crew of one, with a name of your own.
  - You with the AI crewmate are another crew, and you with the practice crewmate on a PC are another.
  So a friend's times never mix with your AI crewmate's.
- **Where the name shows.**
  - HQ's front page, in the "Your crew" strip beside the two seats.
  - The field menu's crew line ("Playing alone. Your crew: Ugly Annie.").
  - The biathlon score board.
  - The stats CSV.
- **The biathlon score board** (see [biathlon-results.md](biathlon-results.md)) now has two boards on the right:
  - **"<crew>: best races"**: this crew's five quickest unassisted races on this headset, with the race just run filled dark if it made the board ("Your crew's best race yet!", "Number 3 of your crew's best races.").
  - **Crews on this headset**: every crew that has raced here, ranked by its best race. It shows the top five with this crew filled dark, then a line saying where this crew stands ("Merry Charger is 2nd of 4 crews here.").
- **Races from before crew names.** The old "Your best races" board doesn't say who drove with whom, so its races stay on the crews' board as one crew called "Earlier races".
- **The stats CSV** gets two last columns: `crew_name` and `crew_id`, the crew's key from both players' ids. You can group runs by crew in a spreadsheet. Rows from before stay empty there.

## How it works

- **Player ids.** Each page keeps a random 12-hex-digit id in `localStorage` (`track-barrel.player-id`), made the first time it loads (`src/systems/crew-identity.ts`). The practice crewmate's page is always `practice`, whichever PC runs it. In private browsing the id lasts one visit.
- **Telling the crewmate.** Each page sends its id with its coat colour in the reliable `look` event, on connecting and on a coat change. A page from before crew names sends none, so its crewmate stands in by name (`old:<name>`). Nothing else goes on the network. Each page works out the name for itself, and both get the same one.
- **The crew's key** is `crewKey(me, mate)` in `src/sim/crew-name.ts`: the two ids in sorted order joined by `+`, or your own id alone. The AI crewmate's partner id is `ai`. It counts while it sits in the other seat, and at HQ while it is picked. The practice crewmate's id is `practice`.
- **The name** is `crewName(key)`: a 32-bit FNV-1a hash of the key, mixed, picks one of 48 first words and, with a second seed, one of 48 second words. That makes 2,304 names. Two crews can share a name, but the boards and the CSV go by the key, so they never mix. The word lists are frozen, because any change to them renames every crew. `test/crew-name.test.ts` pins four names to catch this.
- **The boards** are kept in `localStorage` under `track-barrel.crew-races` (`src/sim/race-results.ts`):
  - each race keeps its crew's key and name, with its time, medal, boards down and day;
  - each crew keeps its five quickest races;
  - a headset keeps 30 crews at most, and past that the crew that raced longest ago goes (never the crew racing now).
  Until the first race is kept, the old `track-barrel.biathlon-best` board reads in as "Earlier races". Each page keeps its own boards: in a crew of two, both headsets record the race.

## Not in this

- **Shared online leaderboards.** John chose headset-only on 2026-12-23. A world board would store each crew's best on the lobby Worker later without changing names.
- **Renaming a crew by hand.**
- **Crew stats beyond the CSV.** That is F5.4, per-role stats and crew ranks, which can group by `crew_id`.

## Tests

- `test/crew-name.test.ts`: ids, a key that doesn't depend on order, alone, AI, practice and friend as four crews, the pinned names, plain ASCII, and the names spread evenly.
- `test/race-results.test.ts`: each crew's own five, the crews ranked, the 30-crew limit, reading back from storage, and the earlier races.
- `test/play-stats.test.ts`: the two new CSV columns.
- XR step 6r' (`scripts/xr-smoke-test.mjs`): the score board's labels use the crew's name and the HQ strip shows it.
- The net test's coat check (`NET_PART=3`): both pages name the same crew from both ids.

## Headset check

Clear the cache first (Ctrl+Shift+R).

1. Alone at HQ, with the Crew page's Nobody picked: the strip on the front page reads "YOUR CREW" with a two-word name under it. Reload the page: the name is the same.
2. Pick the AI crewmate on the Crew page: the name changes to another. Pick Nobody again: the first name comes back.
3. Dev menu → Practice → Biathlon race, then Finish: the score board's right side reads "<name>: best races", then "Crews on this headset" with "Earlier races" (if you had raced before) and a line saying where your crew stands. Finish is assisted, so it isn't on the board.
4. Drive a real race to the finish (or the shortest you can): it goes on your crew's board, filled dark, and your crew's line appears on the crews' board.
5. With a friend in a crew, check that both headsets' strips show the same name. Then swap seats, and have the other player host next time: the name stays the same.
6. Dev menu → Comfort → Save CSV: the last two columns hold the crew's name and id.
