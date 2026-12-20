# The menu pointer and a smaller Practice page

John's note (2026-12-01): the Practice tab had grown too big, and picking from the menu was harder than it should be, because the pointer couldn't really be seen. The buttons lit up as the ray passed over them, but the rays from the controllers looked cut off by the menu, and there was no dot where they hit.

## What was wrong with the pointer

Three things, found by rendering the menu from the player's eyes with a controller aimed at a button:

- **The panel was drawn over the ray.** The game's panels are drawn after the world with the depth test off (`PanelUi`, render order 20), so the tank's insides never cut through them. The ray was an ordinary see-through mesh (render order 0) drawn before them, so wherever it crossed the panel the panel painted over it. That is the "cut off by the menu" John saw.
- **IWSDK's ray is a short stub.** IWSDK 1.2.0 (as 1.1.0) draws its ray at most about 25 cm long, fading out by 30 cm, however far away the hit is. The menu stands 1.3 m away, so the ray never reached it.
- **The cursor was hidden and pale.** IWSDK's cursor is a white dot, depth-tested. The menu at 1.3 m stands beyond the cabin's walls and breech, which hid the dot, and where it did show it was white on the light panel.

## What common VR menu practice asks for

From platform guidance (Meta's ray and cursor design guidelines, and the same pattern in OpenXR toolkits): the ray runs from the controller to the hit point; a cursor (reticle) marks the hit at a fixed angular size, about a degree, and shows on light and dark backgrounds; the ray and cursor are never hidden by the panel they point at; what can be pressed shows it on hover; a press shows at once; a light haptic tick marks moving onto a new target; and with nothing hit the ray stays short so it doesn't clutter the view.

## The new pointer

`MenuPointerSystem` (`src/systems/menu-pointer-system.ts`, numbers in `src/sim/menu-pointer.ts`) draws it. IWSDK still does the pointing: its ray pointer finds the hit and presses the panel, so clicks work exactly as before. Only the drawing changed, and IWSDK's own stub and dot are hidden (their layers turned off).

The ray is switched off (`toggleSubPointer('ray', false)`) while no panel is showing, and a hidden panel's elements are left out of the rays' tests (`intersectChildren = false`). IWSDK aims the ray at every element of every panel each frame, hidden or not, since the pointer library doesn't look at `visible`: about 1,670 elements, 0.3 ms a hand on a headless desktop, and IWSDK's InputSystem was the busiest system in the Quest benchmarks of 2026-12-20 at 1.2 ms a frame. Opening a menu turns the ray back on a frame later.

| Part | What it does | Numbers |
| --- | --- | --- |
| Beam | From the controller's ray to the hit point, drawn over the panel (render order 21, no depth test). Fades in over its first 4 cm so it doesn't start as a hard edge in the glove, and to 55% at the hit. White; light blue over a button; deeper blue while the trigger is held | 3.2 mm across at the controller, 1.8 mm at the far end |
| Reticle | A white dot in a dark ring on the hit, facing out of the panel, drawn over the beam (render order 22). The ring shows it on the light panel, the dot on a dark background. Full size over a button, smaller over the panel's background, smaller still and blue while pressing | 1% of its distance from the eye in radius: about 1.1° across, 2.6 cm at the menu's 1.3 m (between 4 mm and 3 cm in radius) |
| Missed | While a panel is open and the ray misses it: a 60 cm beam fading to nothing, to show where it points. No panel open: nothing | |
| Haptics | A light tick on moving onto a new button or volume slider, a firmer one on pressing it | 0.25 for 12 ms; 0.5 for 22 ms |
| Hands busy | Nothing drawn while IWSDK has picked the hand's grab or touch pointer, or the ray is off | |

Each side has its own beam and reticle, so both hands can point. Nothing goes over the network: each player sees their own pointer. The cost is three draw calls a hand while a panel is open (the beam, and the reticle's ring and dot), and none while it's closed.

## A smaller Practice page

The Practice page was 771 px tall against 540 px for the next tallest page (Sound and view), so the whole menu grew to about 935 px whenever it was showing. It is now 338 px, so every tab shares the same 704 px menu, a quarter shorter than Practice's was.

- **Cut, at John's word (2026-12-01).** Sit in (seats are changed from You → Swap seats), Drive the tank's Drive, Head out and Steer a course, Lay the gun (Gunner, Forward, To 3 o'clock), Load and fire, Test range → Up the range and Ready to fire → Driver's lamp. John hadn't been using them: each one is the same as sitting in a seat and doing the job by hand, or is covered by Range run and Ready to fire ("a button to try the firing range is useful"). The browser tests still use them to get somewhere quickly, so they live on as `window.__practice` (`drive`, `headOut`, `steerACourse`, `gunner`, `turretForward`, `turretToThree`, `loadAndFire`, `upTheRange`, `driversLamp`, `sitIn(seat)`), doing what the buttons did. The design notes' headset steps that named them now say how to get there by hand.
- **Kept.** Map, Tank → Back to start (the way back when stuck or lost), Commander (Read the map, Spot on the map, and the map course's Start and Stop, which were a row of their own), Range run, Ready to fire 100/250/500 m, Biathlon, Obstacles and Biathlon race.
- **Moved.** Tank sounds (Play each, Run through), a tool for the sound passes, to Test rigs.
- **Tighter.** The five maps are on one row (each map's first word). The status lines moved to the foot of the page and show only with news (`practiceStatusShown` in `src/game-flow.ts`): the map line while switching, the loading line (loads, best time, shots and hits) while someone is in the gunner's seat, the range run's while one is on or just over, the course's on the biathlon ground, the race's while one is on or just over. At the foot, a line appearing never moves the buttons above it.

The pages' fixed height dropped from 548 to 540 px, Sound and view's. `test/game-flow.test.ts` checks the page's status lines sit after its buttons and every `<div>` is closed; the XR test checks the Practice page fits that height.

## Tests

- `test/menu-pointer.test.ts`: when the pointer draws a hit, a short search beam or nothing; the reticle's fixed angular size and its limits; smaller while pressing and over the background; the hover buzz only on moving onto a new button.
- `test/game-flow.test.ts`: which Practice status lines show for what's going on; the status lines after the page's last button; every `<div>` closed.
- `npm run test:xr`, step 0b (part 1, with the menu open in step 0): the Practice page no taller than the pages' height; the right controller aimed at Range run → Start draws a beam the length from the controller to the button and a reticle within 3 cm of it, both drawn over the panel with IWSDK's own ray and dot hidden, the button named as hovered; aimed off the panel, a short beam and no reticle. The steps that used the cut buttons use `window.__practice`; the seat step's change of seat is now a ray click on You → Swap seats.
- `npm run test:net`: the seat checks ask through `window.__practice.sitIn`, as the Sit in row did.

## Headset check

1. Enter VR alone and open the game menu (Y). Point either controller at it: a thin white beam should run all the way from the controller to the menu, over it, never cut off, with a dot in a dark ring where it lands. Say whether the beam and dot are easy to see, and whether the dot is a good size (it should be about the size of a fingertip at arm's length).
2. Move the pointer over the buttons: each one you move onto lights up, the beam turns light blue, the dot grows a little, and the controller gives a light tick. Over the gaps between buttons the dot is smaller and there's no tick. Say whether the ticks are welcome or too much.
3. Hold the trigger on a button: the beam and dot turn blue and the dot shrinks; let go and the button works as before. Try a volume slider on Sound and view: drag along it and the dot follows.
4. Point away from the menu: a short beam fading out shows where the controller points, and no dot. Close the menu: nothing is drawn from the controllers.
5. Open the Practice tab: Map, Tank (Back to start), Commander, Range run, Ready to fire, Biathlon, Obstacles and Biathlon race, with nothing below them unless something is going on. The menu should be the same height on every tab, and shorter than Practice made it before. Start a range run (it closes the menu), open the menu again: the run's line shows at the foot of Practice.
6. Test rigs → Tank sounds → Play each still plays the sounds.
7. On the start screen, the same beam and dot pick Play solo.
