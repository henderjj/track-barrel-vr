# The commander's orders to allies on the map case (F5.23)

John's ask (21 December 2026): "Can we make it behave like other AI, but with the ability to give maps orders? Can F5.23 be implemented?", then "Can the map have a way to cancel a direction?". The first part is the AI driver taking its team's jobs ([ai-driver-jobs.md](ai-driver-jobs.md), F4.8b). This note is the second: the commander's orders to the AI allies, planned in [ctf-plan.md](ctf-plan.md#the-commanders-orders-f523) (John chose the map case on 2 December 2026), and a way to cancel a map order.

Terms: an **AI fight** is capture the flag or a skirmish (Battle → Skirmish), where AI tanks fight on both sides. **Allies** are the AI tanks on the crew's side (Baker, Charlie, Dog, Easy). The **team's brain** gives each tank of a side its job every 2 seconds ([tank-ai.md](tank-ai.md)). The commander is the gunner ([commander-role.md](commander-role.md)).

## What players experience

- **The order strip.** While the commander holds the map case in an AI fight, a strip of tabs hangs under the case's bottom edge. Its top row is **who**: Driver, All, then each ally still in the fight by name. Its bottom row is **what**: Go there, Hold here, Follow me, Attack, Defend, As you were. The free hand's ray (its pencil point) picks a tab with the trigger, as it touches the map. The picked tabs are inked in blue. With Driver picked, the orders the driver doesn't take are faint.
- **Driver and Go there** are picked unless the commander picks others, so a touch on the map orders the driver as before (F2.13, F4.8b).
- **An order to the allies.** Pick All or an ally, then:
  - **Go there** or **Hold here**, then touch the map. Go there drives to the spot and halts there facing on from where it came. Hold here takes the map's fighting position nearest the spot (within 150 m), facing the way that position faces, or else the spot, facing away from home.
  - **Follow me**, **Attack** or **Defend** go at once. Follow me forms the allies 40 m behind the crew's tank (the first two 30 m to its sides, each next pair 30 m further back); each moves up when the crew's tank has gone 20 m on. Attack sends them for their flag (the brain never keeps them home to defend, escort or chase). Defend keeps them on defending our flag, more of them than the brain would leave there.
  - **As you were** lifts the order at once: the brain gives them jobs again.
  - The tabs go back to Driver and Go there after each order to the allies.
- **They answer on the board**, such as "Baker: wilco, holding at 046036", "Charlie: wilco, following you", "Dog: as you were". With nobody alive to take it: "No ally to answer".
- **The allies on the map.** In an AI fight the map shows each ally where it last reported, as a blue track oval with its name, its order's word under it, and a dashed line to its order's spot. Enemy tanks known to the side (seen by any of its tanks, the crew's included) are dashed red ovals. The allies report every 20 seconds and on each order, rounded to 10 m. The map is repainted with a report only while it is held, so a report never costs a frame while the case is on its clips. The crew's own tank is never drawn (docs/map-case.md).
- **An order lasts** until As you were, until the ally is knocked out, or until it takes their flag, when it brings the flag home (the brain gives it the carry). A Go there or Hold here ally halts at its place and fights from there.
- **Cancelling a direction** (John: "Can the map have a way to cancel a direction?"). Two ways:
  - **Touch the blue goal spot again** (within 15 m of it): the goal is rubbed out, as Realistic's fix is rubbed out by touching it again. The order is "Driver, as you were".
  - **The As you were tab** with Driver picked does the same.
  - The AI driver halts, and in an AI fight goes back to its team's job. A second player driving sees the goal rubbed out on their map and "Commander: Driver, as you were" on their sign and board. A practice crewmate driving halts.
  - With a Realistic fix waiting for its goal, a touch near the old goal is the new goal, not a rub-out.
- **"Driver, as you were"**, the call (Calls → Driver), now also halts the AI driver outside an AI fight, so it cancels a map order everywhere.

## How it works

- `src/sim/troop-orders.ts` (engine-free, unit-tested): the order (`TroopOrder`: who, what, spot) and its event, `giveOrder` (what each order sets on the tanks it names), `keepOrders` (each step: a follower's place moves with the crew's tank; knocked out or carrying ends an order), the answers (`orderReply`), the strip's tabs (`stripTab`, `tapTab`, `whoChoices`) and the map's report (`buildReport`, `parseReport`).
- An ally's order is its `order` job (team-ai's order slot from F5.20), which the behaviour tree carries out before any job; Attack and Defend are `told`, which the brain reads when it gives jobs (`nearestFree`, the flag jobs and the skirmish's).
- `AiFight.step` keeps orders each step (`keepOrders`). UnitsSystem on the host gives an order (`sendTroopOrder`, or a guest's `troop-order` event), posts the answers and sends them to the guest (`troop-reply`), and sends the report (`troop-map`) on each order and every 20 s while a fight is on.
- MapCaseSystem draws the strip (`createOrderStrip`, `createStripSheet` in map-case.scene-asset.ts) under the held case only in an AI fight, picks tabs with the free hand's ray or a click on a PC page, and paints the report. NavigatorSystem routes a map touch: to the allies when an ally or All is picked, a rub-out when it lands on the goal (`rubsOutGoal`), else the driver's order as before. `nav-cancel` carries the rub-out to the other page.
- The strip is two more meshes (its board, 12 triangles, and its tab sheet), drawn only while held in an AI fight. Its 1024 × 224 canvas is repainted only when the tabs or the allies change.

## What goes over the network

All reliable events, all in `MAP_EVENTS`:

- `troop-order` {who, what, x, z}: the guest commander's order to the host.
- `troop-reply` {lines}: the allies' answers, host to guest, for the board.
- `troop-map` {on, allies, enemies}: the report, host to guest, on each order and every 20 s.
- `nav-cancel`: the commander rubbed out the driver's goal, to the other page.

The host decides: only the host's fight gives orders. Nothing new goes in the pose or units packets.

## Numbers

| What | Value |
| --- | --- |
| Hold here's reach to a fighting position | 150 m |
| Follow me: behind, to the side, each next row | 40 m, 30 m, 30 m |
| A follower moves up once its place is this far off | 20 m |
| Rub-out reach round the goal | 15 m (as the fix's) |
| Report | every 20 s and on each order, rounded to 10 m |
| Strip | 32 × 7 cm, 8 mm under the case, two rows |

Headless on Two Farms (test/troop-orders.test.ts): an ally sent 250 m reaches the spot in about 66 s; two followers form up behind a halted crew's tank 330 m away in about 106 s.

## Tests

- `test/troop-orders.test.ts`: the event, each order, keeping a follower's place, the brain honouring Attack, Defend and an order, the strip's tabs, the report, the goal's rub-out, and headless allies going to a spot and following.
- `test/z-fighting.test.ts`: the held case with its strip.
- Net test, `ONLY_AI=1`: touching the goal again rubs it out and the AI driver goes back to its job; All → Go there → a touch sends the allies, they answer on the board, and All → As you were lifts it. In the shared capture the flag checks the guest's All → Defend reaches the host's allies and their report comes back to the guest's map.

## Headset check

On the Quest 3 after the deploy, with the cache cleared, seated, alone with the AI crewmate on.

1. HQ → Missions → Capture the flag, take the gunner's seat, MOUNT UP. Take the map case from the wall: a strip of two rows of tabs hangs under it, Driver and Go there inked in. Say whether the tabs read easily and the ray picks the one you aim at.
2. Touch a spot on the map: the AI driver goes there ("To the driver"). Touch the blue goal spot again: it is rubbed out, the sign says "Driver, as you were", and the driver goes back to its job.
3. Touch a spot again, then the As you were tab (Driver still picked): the same.
4. Pick All, then Go there, then touch a spot near the middle: the board shows each ally's "wilco, moving to …", the tabs go back to Driver and Go there, and on the map each ally gets "go" and a dashed line to the spot. Put the map back and take it again after 20 s: the allies have moved along their lines.
5. Pick Baker, then Hold here, then touch near a hilltop: Baker answers "holding at …" and goes to the fighting position there.
6. Pick All, then Follow me: they form up behind you as your driver drives (Calls → Advance), moving up as you go on.
7. Pick All, then Defend: they stay home round our flag. Then All, Attack: they all go for their flag. Then All, As you were: back to the brain's jobs.
8. Note any enemy tank seen (a red dashed oval on the map) and whether the map's repaint is noticeable when you take the case.
9. Outside a fight (Free drive), with the AI driving to a spot: Calls → As you were halts it.
