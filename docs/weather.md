# Weather, night and fog

F5.11 (night and fog) with F5.7's weather, John's ask of 2026-12-21: "Work on F5.7/F5.11 next and look at anything else needed to complete that game mode." The conditions are not a mode of their own: every game HQ starts can be played in any of them, capture the flag included. F5.7's randomised targets and routes follow in their own pull request.

## What players see

- Every briefing in HQ ends with a **Weather** row: **Random**, **Clear**, **Overcast**, **Fog**, **Dusk** and **Night**, with a help line under it for the pick in effect. The pick is kept for every game and between visits. Random draws a condition each time the crew mounts up: clear three times in nine, overcast and dusk twice each, fog and night once each.
- **Clear** is the game exactly as it was.
- **Overcast**: a grey sky, flat light from high cloud, faint shadows, haze from 300 m. You see about 550 m.
- **Fog**: thick fog from 15 m, white-grey; you see about 170 m. Enemies come out of it close.
- **Dusk**: the sun low in the west, warm and orange; the sky deep blue overhead and orange at the horizon; you see about 500 m. Aiming west is into the sunset.
- **Night**: moonlight, dark blue fog from 20 m; you see about 220 m. A gun's muzzle flash still shows through the dark (the flashes and tracers were already drawn without fog), and the gunsight's reticle is lit dim red so it can be read against the dark picture.
- **The cabin** keeps its own light: the daylight through open hatches, the vision slit and the sky's light left inside dim with the weather (to 6% at night), and the dome lamps turn up a little at dusk and night. With the hatches shut, as they start, the cabin looks the same in every condition.
- **The AI crews see what you see.** Enemy guns and tanks, allies, and both sides' AI tanks in capture the flag and a skirmish can't see a tank further off than the weather lets them, and they pick a tank out more slowly in grey light, fog or the dark (85% of a clear day's speed in overcast, 80% in fog and at dusk, 60% at night). A tank that has just fired gives itself away much further: its flash shows to 1.2 km in overcast, 350 m in fog, 1.5 km at dusk and 2 km at night, for the 8 s the spotting rules already give a shot. The practice and AI crewmates choose only targets inside what the fog leaves, as they always have, and the commander's pencil marks only what he could make out.
- Lessons in the training path are always on a clear day.
- **Dev menu → Practice → Weather** puts a condition on at once for both players, to compare them; Random there draws one at once.

## The numbers

| Condition | Fog, m | Seen to, m | Flash seen to, m | Spotting | Shadows | Cabin daylight | Lamps | Sun or moon |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Clear | the map's (450 to 780) | each spotter's own (600 guns, 400 enemy tanks) | the same | 1 | 1 | 1 | 1 | summer sun, 2.0 from the south-west; sky light 0.75 |
| Overcast | 300 to 650 | 560 | 1,200 | 0.85 | 0.35 | 0.8 | 1 | white, 0.55 from high up; sky light 0.95 |
| Fog | 15 to 220 | 170 | 350 | 0.8 | 0.15 | 0.7 | 1 | white, 0.3 from high up; sky light 0.95 |
| Dusk | 200 to 600 | 500 | 1,500 | 0.8 | 0.6 | 0.5 | 1.2 | orange, 1.3 low in the west; sky light 0.45 |
| Night | 20 to 280 | 220 | 2,000 | 0.6 | 0.3 | 0.06 | 1.6 | pale blue moon, 0.4 high in the south-east; sky light 0.1 |

"Seen to" is where the fog has taken three quarters of a thing, the same rule `sightLimit()` in [range.ts](../src/sim/range.ts) has always used; a test keeps them within 15% of each other. Each fog's colour is its sky's horizon, so the ground fades into the sky with no line, and every fog ends short of 800 m, where the training area's drawn ground ends.

## How it works

- **One condition at a time**, at module level like the active map: [`src/sim/weather.ts`](../src/sim/weather.ts) holds the conditions (`WEATHER`), the one in effect (`weatherNow`, `useWeather`, `onWeatherChange`) and each map's look in it (`lookNow(map)`: the map's own on a clear day; otherwise the condition's sky dome, fog and sun with the map's sky light kept). The sky light's colours are kept because the cabin's light is drawn through them; only its strength changes. Engine-free, with no imports but types, as most of `src/sim` loads in a cycle through the maps.
- **Drawing** follows by itself, with no new light, material or draw call: MapSystem puts the look's sky on the level's `DomeGradient` and `IBLGradient` (with `_needsUpdate`); `range.ts`'s `FOG` and RangeSystem's fog follow it; SunSystem's light takes the look's sun (the moon at night) and the blob shadows' opacity the condition's shadow; CabinLightSystem scales the daylight and the lamps (`CabinLook.daylight`, [interior.ts](../src/sim/interior.ts)); the sights' and periscopes' lenses share one reticle ink uniform ([scope-lens.ts](../src/systems/scope-lens.ts)). Changing a fog's numbers, a light's colour and strength or a material's opacity compiles nothing.
- **Seeing**: `seeRange(reach, flashing)` caps every spotter's range (the battery's `viewOf`, the allies' and their foes' looks in [units.ts](../src/sim/units.ts), the AI tanks' in [tank-ai.ts](../src/sim/tank-ai.ts)), and `spotRate` in [combat.ts](../src/sim/combat.ts) is multiplied by the condition's spotting. On a clear day `seeRange` returns the spotter's own reach, so the fights are as they were, number for number.
- **The host decides.** WeatherSystem ([`src/systems/weather-system.ts`](../src/systems/weather-system.ts)) keeps HQ's pick and sends `weather` {w, p} (the condition, the pick) to the guest whenever either changes and as a guest joins; a guest's press on the row is a `weather-ask` {p, now}. MOUNT UP (and Start again) draws the game's condition from the pick before the game's map comes in. The page opens on a clear day; `?weather=night` (or any pick) opens in that one, `?random=0` makes Random draw Clear (the tests). The pick is kept in `localStorage` (`track-barrel.weather-pick`), not with the settings, so a page never opens at night by itself.
- Hook: `window.__weather` (`state()`, `set(w)`, `pick(value)`, `forGame()`).

## Not done

- No rain, snow or wind: they need effects (particles, wet ground) the graphics pass (F6.2) hasn't built yet.
- The sights' pictures at night are a little lighter than the naked eye's view (the render target is drawn through the colour space once more), which reads as a telescope gathering light; left as it is.
- No headlights or flares: the house rule is no new lights.

## Headset check

After the deploy (Ctrl+Shift+R):

1. HQ → Free drive: the Weather row is under the Map row, Clear lit, with its help line. Pick each in turn and read its help line from where you stand.
2. Pick Night and MOUNT UP on the training area. Head out (or open a hatch and look out): the sky dark blue, the ground dark but the road and the near targets readable, the 100 m target clear, the 250 m one a shape, the 500 m one gone. Report how dark it is in the headset: too dark to drive by, about right, or not dark enough.
3. In the gunner's seat at night: the reticle and range marks lit red in the sight and readable against the dark picture.
4. With both hatches shut at night: the cabin looks as on a clear day. Open them: no daylight pool under the hatches, the lamps a little brighter.
5. Dev menu → Practice → Weather: Clear, Overcast, Fog, Dusk and Night, each at once with no stutter. Check where the ground meets the sky in each: no line or band. In Fog, drive 100 m up the road: the fog moves with you.
6. Missions → Capture the flag in Fog: the enemy tanks come out of the fog close and you see them before they fire at you about as often as they see you first. At Night, fire the gun and watch for return fire from further off than you can see.
7. Two players: either picks the weather on a briefing and both see the pick; MOUNT UP puts it on for both (the sky and fog the same on both headsets).
8. Practice → Benchmark → Flag at Night and in Fog, and read out the results beside a Clear one: they should be the same (nothing new is drawn).
