# Drone Weather Lab 0.9.7.5 Beta

[Русский](README.md) · [Español](README.es.md)

[![Tests](https://github.com/nalibekov044-spec/drone-weather-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/nalibekov044-spec/drone-weather-lab/actions/workflows/tests.yml)

The simulator shows how wind, altitude, propellers, motors and the battery affect a multicopter. 0.9.7.5 holds everything planned for 0.98: a route with the point of no return, the chance to arrive from forecast ensembles, icing, supply of a camp and your own CAD model in flight.

## Run it

Unzip the archive and open **Drone-Weather-Lab-0.9.7.5-Beta.html**, or `Start.cmd` on Windows. Nothing needs to be installed. If the browser does not run the calculations from a local file, run `python scripts/start.py`.

## What is new in 0.9.7.5

- **Route.** Points are set on the map or loaded from GPX. Each point has its own height above the ground, speed, payload and hover time. With the relief loaded, the drone keeps its height above the ground and climbs over a ridge. Time, energy and charge are given for every leg, with the wind of the settings.
- **Takeoff, landing and the point of no return.** Climb and descent follow momentum theory. A fast vertical descent gives a vortex ring warning. Ground effect is included. The point of no return is the farthest point from which the drone still gets home with the reserve.
- **Best speed and a gust.** The airspeed for the longest flight and for the longest distance, in still air, into the wind and with it. Separately: how the drone holds one sharp gust, how far it drifts and whether the tilt is enough.
- **Chance to arrive.** 31 weather members from the Open-Meteo ensemble and 1000 flights along the route. You get the share of flights that come back with the reserve, the main cause of failures and what would help. Also a flight window by hour and the ECMWF, GFS and ICON models side by side.
- **Icing and snow.** A rough model. The icing class comes from temperature, humidity and precipitation, and the card shows after how many minutes the drone can no longer hover. Snow on the frame is added mass. Density altitude is shown next to the air density.
- **Supply of a camp.** How much cargo the drone takes to the last point of the route and how many trips are needed. A carrier octocopter with supply drones, sling load swing and two-motor failures for hexacopters and octocopters.
- **Your CAD model in flight.** A drag table from CFD by wind direction and tilt goes into the flight model. Inertia is computed from the mesh. A mount point for the part, a thumbnail and turns by 90°. Every chart has PNG export, wheel zoom and its data source.
- **Fixed.** A cold battery now gives less charge: the camera quadcopter hovers 37.3 min at −20 °C and 43.6 min at 20 °C. Old ArduPilot logs with CURR messages are read. Empty forecast values no longer become zero; a missing wind used to read as calm. Damaged saved data no longer stops the page. At 1024 px the drone type list is no longer cut. A check in a real browser runs in CI.

Details: `docs/CHANGES-0.9.7.5.md`.

## What came in 0.9.7

- **Terrain, logs and measurements.** A height grid around the forecast place with wind speed-up over ridges, a propeller and motor database, ArduPilot and PX4 logs. The presets were checked against T-MOTOR measurements.

Details: `docs/CHANGES-0.9.7.md`.

## Limits

The model is checked against bench tables and wind tunnel data, not against a flight of these drones. The route wind is the same along the whole route, and terrain speed-up is not applied to it. The point of no return does not count ice on the way back. The chance to arrive leaves out icing and the energy spent on gusts. Icing, snow and the cold battery are rough; thermal values are illustrative. The forecast and the terrain need the internet; everything else works offline.

## Checks

`node scripts/verify-all.mjs` runs all 19 checks. Results are in `docs/VERIFICATION-0.9.7.5.md`, numbers are written to `artifacts/verification`. `node scripts/verify-browser.mjs` opens the page in Chromium in three languages. All checks pass. That does not prove there are no bugs.

Rebuild the HTML: `node scripts/build-standalone.mjs` (Node 22 or 24).
