# Verification of 0.9.7.5 Beta

`node scripts/verify-all.mjs` runs 19 checks; all pass. The new one is `scripts/verify-v0975.mjs`, its numbers are in
`artifacts/verification/verification-v0975.json` after a run. `node scripts/verify-browser.mjs` (Playwright and Chromium) checks the built page in a real
browser; GitHub Actions runs it after the other checks. Passing checks do not prove there are no bugs.

## verify-v0975.mjs

| Section | What is checked | Result |
| --- | --- | --- |
| route | Momentum theory: climb at vh gives vi/vh = (√5 − 1)/2; descent at vh by the empirical fit; windmill state at 3 vh; ground effect at z = R is 15/16 | exact |
| route | Out with a 6 m/s wind and back against it, 9 km each way: takeoff, legs, landing; turning back works all the way out | 34.6 min, lands with 14.8% |
| route | A leg into the wind faster than the drone can fly stops with advice | at most 8.63 m/s over the ground |
| route | A 300 m ridge: climbs over it in "keep height" mode, stops in "straight line" mode | as expected |
| route | Vertical descent at 6 m/s warns about the vortex ring, at 1 m/s does not | as expected |
| route | GPX: a 400-point track is thinned, route points and single quotes are read, an empty file is refused | 20 points |
| speed | Static coefficients: least power at hover; into the wind the best range speed goes up, with the wind down | 14.5 → 15 m/s; 25.6 km in still air |
| speed | Blade element model shows the translational lift dip | best endurance at 7 m/s |
| gust | Stronger gust carries further; 6 m/s is held, 12 m/s runs out of tilt; 1 − cos shape; inertia adds lag | drift 0.91 m at 6 m/s, 2.67 m at 12 m/s |
| chance | Open-Meteo member keys (control unsuffixed, `_memberNN`), empty values skipped, model keys, repeatable random numbers | as expected |
| chance | Table energy against the full route flight | within 0.5% |
| chance | Calm: always back. Storm: every run stopped by wind. 31 members around 6 m/s: wind is the main cause | 89.8% back |
| window | Hours green, yellow, red against the limit; runs of green hours | limit 15.1 m/s |
| forecast | An empty value in the forecast refuses the hour instead of reading as calm; a damaged saved copy is not used; the flight window leaves such an hour without a verdict | as expected |
| ice | Icing classes; unknown class does nothing; ice and snow cost power; moderate icing ends the hover; a route in severe icing stops with "ice" | hover ends after 3.5 min |
| ice | Density altitude of the standard atmosphere at 3000 m | 3000 m |
| cold | Accessible charge by chemistry; "constructor" as a chemistry is not a key | hover 43.6 min at 20 °C, 37.3 min at −20 °C |
| supply | Camp at the last point; direct cargo; the octocopter carrier lifts loaded quads | 2.29 kg direct, 5 drones per carrier |
| supply | Sling load period 2π√(L/g); two-motor failures: 15 pairs for a hexacopter, 28 for an octocopter, the hexacopter holds with any two gone | period 3.48 s for 3 m |
| cad | CFD drag table: interpolation by direction and tilt, symmetry front and back, the flight model uses it, a broken table is ignored | as expected |
| cad | Inertia of a unit cube of 1 kg from its mesh | 1/6 kg·m² about every axis |
| logs | Old ArduPilot CURR in hundredths; a message named like an Object method | read; no crash |
| extremes | Every preset at −25 °C, +45 °C, 4000 m and 15 m/s: flight, best speed, route, gust, sling, two-motor failures, flight window | 16 cases, no NaN |

## Browser checks

- `scripts/verify-browser.mjs`: Russian, English and Spanish at 1440, 1024 and 390 px; every tab; no page errors, no
  NaN or undefined on screen, no text left in Russian in English and Spanish, nothing wider than the screen.
- Every one of 65 number fields at its minimum, its maximum, empty and with a comma: no NaN, Infinity or undefined,
  no page errors.
- No internet: the forecast, the chance to arrive, the flight window and the relief say that there is no connection.
- Damaged saved data, one key at a time and all at once (broken JSON, numbers, strings, null entries, wrong shapes):
  the page opens and every tab works.
- A forecast with empty values for the chosen hour and for the last 30 hours: the hour is refused with its own
  message, the settings keep their weather, another hour can be picked, the flight window shows the gap.

## Not checked

- A live answer of the Open-Meteo Ensemble API in this build (the format was taken from their source code).
- Flights of these drones: the model is still checked against bench tables, wind tunnel data and public logs only.
