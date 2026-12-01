# Drone Weather Lab 0.9.7 Beta

[Русский](README.md) · [Español](README.es.md)

[![Tests](https://github.com/nalibekov044-spec/drone-weather-lab/actions/workflows/tests.yml/badge.svg)](https://github.com/nalibekov044-spec/drone-weather-lab/actions/workflows/tests.yml)

The simulator shows how wind, altitude, propellers, motors and the battery affect a multicopter. 0.9.7 adds terrain, a propeller and motor database, ArduPilot and PX4 flight logs and battery tools.

## Run it

Unzip the archive and open **Drone-Weather-Lab-0.9.7-Beta.html**, or `Start.cmd` on Windows. Nothing needs to be installed. If the browser does not run the calculations from a local file, run `python scripts/start.py`.

## What is new in 0.9.7

- **Terrain.** A 6 × 6 km height grid is loaded around the forecast place (Copernicus, 90 m). You get a map with the wind arrow and a height profile. Over ridges, hills and escarpments the wind is sped up by the Taylor and Lee (1984) guidelines. Behind a steep crest the program warns about turbulence and does not reduce the wind.
- **Weather.** The age of the forecast is shown. Without internet the last forecast of the same place is used. Wind is also given in km/h and knots. Changing the time does not download the forecast again. When the service refuses or sends data in an unexpected format, the program says so instead of asking you to check the internet.
- **CAD.** 3MF assemblies from Bambu Studio and PrusaSlicer, protection against damaged archives and zip bombs, and part mass with solid walls that can be added to the drone.
- **Propeller by blade element theory (beta).** It is checked against UIUC wind tunnel data and switched on in the propeller settings. It is off by default.
- **CFD.** A rotor disk that misses the grid no longer stops the calculation. Convergence is measured on the last step. Vorticity is computed next to the walls too.
- **Presets checked against measurements.** The hexacopter propeller is now the measured T-MOTOR P21 × 6.3: thrust matches the table within 0.71% on average instead of being 23% too high. Hover takes 545 W instead of 616. The racer is fitted to the whole T5147 table from 20 to 100% throttle; its thrust is off by 3.3% on average.
- **Propellers and motors.** A database of 7 propellers and 4 motors with sources, a Kv card and a motor efficiency map. T-MOTOR tables and UIUC files open in the validation tab as they are.
- **Battery.** Wh/kg next to the mass, charging time, preheating before a cold flight and your own discharge curve.
- **Flight logs.** ArduPilot .bin and PX4 .ulg: power, RPM, battery voltage against the model and a pack resistance fitted to the log. Betaflight opens as CSV. The reader was compared with pyulog and pymavlink on their public sample files.
- **Comfort.** Undo and redo (Ctrl+Z), marks on changed settings, saved places, an About window, a mode for weak computers, a phone layout and values under the pointer on every chart.

Details: `docs/CHANGES-0.9.7.md`.

## What came in 0.96.0

- **Wind at the flight height.** The wind comes from the forecast levels at 10, 80, 120 and 180 m. Pressure and temperature are lifted to the flight height too.

Details: `docs/CHANGES-0.96.0.md` (in Russian).

## Limits

The model is checked against bench tables and wind tunnel data, not against a flight of these drones. Logs were checked on public samples, not on our own flights. The model does not take capacity away from a cold battery; the preheating card only states the measured loss. Thermal values are illustrative. The forecast and the terrain need the internet; everything else works offline.

## Checks

`node scripts/verify-all.mjs` runs all 18 checks. Results are in `docs/VERIFICATION-0.9.7.md`, numbers in `verification-v097.json`. All checks pass. That does not prove there are no bugs.

Rebuild the HTML: `node scripts/build-standalone.mjs` (Node 22 or 24).
