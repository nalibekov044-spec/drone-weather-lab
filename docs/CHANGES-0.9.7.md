# Drone Weather Lab 0.9.7 Beta

Version 0.9.7 collects the plans for 0.96.1 to 0.97.4. What is still missing is listed at the end and moves to the next version.

## Added

### Terrain
- A 6 × 6 km height grid around the forecast place: Copernicus DEM GLO-90 heights, loaded through Open-Meteo.
- A shaded relief map with the wind arrow, plus a height profile along the wind.
- Wind speed-up over ridges, hills and escarpments by the Taylor and Lee (1984) guidelines, with the ASCE 7 limits for steep slopes.
- Behind a steep crest the program warns about turbulence and downdrafts. The wind is not reduced there.

### Weather
- The summary shows how old the forecast is.
- Without internet, the last forecast for the same place is used.
- Wind is also shown in km/h and knots.
- Changing the time reuses the forecast that is already loaded.
- A saved forecast is not used for an hour it does not cover.

### CAD
- 3MF files from Bambu Studio and PrusaSlicer open with their assemblies, transforms and units, inches included.
- Damaged archives and zip bombs are refused instead of freezing the page.
- Holes in a mesh are closed.
- When a mesh is simplified, it stays closed.
- Part mass counts solid walls plus infill.
- The part mass can be added to the drone's mass and to the component ledger.
- A size that fits two units (for example centimetres and inches) shows both options.

### Propeller (beta)
- A blade element momentum model (BEMT). It is checked against UIUC wind tunnel data for four APC Slow Flyer propellers.
- In wind tunnel runs, three of the four propellers are within 3.5%. The 9 × 4.7 is off by about 25%.
- For static thrust, the 10 × 7 is 15% low. The others are within 9%.
- It is switched on in the propeller settings ("Propeller in the airflow"). The default model is unchanged.

### Presets checked against measurements
- Hexacopter: the propeller is the measured T-MOTOR P21 × 6.3 (CT 0.0618, CP 0.01685), taken from the MN6007II KV160 table, which has torque. Over that table thrust is off by 0.71% on average, and shaft power by at most 1.6% on any row. The general formula used before gave 23% more thrust and 55% more power at the same RPM.
- The datasheet motor model with this propeller reaches 5 861 RPM at full throttle; the table says 5 716 (+2.5%). The speed cap of the preset is 5 700.
- The hexacopter now needs 545 W to hover instead of 616 W and hovers for 46.8 min.
- The 0.95 full-throttle check of the hexacopter passed only because two errors cancelled each other. Now the propeller and the motor are checked separately.
- Racer: fitted to the whole T5147 table from 20 to 100% throttle, every row with the same weight (CT 0.2052, CP 0.1351). Thrust is off by 3.3% on average and power by 3.5%. The worst row is 20% throttle (thrust +7.1%, power −9.3%). At full throttle thrust is 2.9% low.
- The CT slider goes up to 0.3, and CT, CP, diameter, motor power and winding resistance have finer steps. Before, the racer's CT of 0.2052 was cut to 0.2 and a 5.1-inch propeller snapped to 5. A check now makes sure every value of the presets and the database fits its slider.

### Propellers and motors
- A database of 7 propellers (T-MOTOR P21 × 6.3, 15 × 5 and T5147, plus four APC Slow Flyer from UIUC) and 4 motors (T-MOTOR MN6007II KV160 and KV320, MN4014 KV330 and KV400), each with its source.
- Picking one fills the settings. Changing a setting by hand clears the pick, so the label never names a part that is not there.
- A Kv card: which Kv suits the drone so that hover needs at least 40% throttle and full throttle gives the chosen thrust-to-weight (7 for the racer, 2 for the others). For the hexacopter on 12S that is Kv 110 to 159; its own KV160 hovers at 40%, right at the edge.
- An efficiency map of the motor over speed and torque. What the motor cannot reach even on a full battery is dimmed.

### Importing tables
- A T-MOTOR table copied from the website opens in the validation tab as it is: throttle in %, torque, and the rows that lose the merged motor and propeller cells.
- UIUC files open too: static test, wind tunnel run and blade geometry. The propeller size is read from the file name, and a wind tunnel run is compared with the blade element model at once.

### Battery
- Energy density (Wh/kg) next to the battery mass.
- Charging time: constant current, then constant voltage, limited by the charger power. A 10 Ah 6S pack from 20% to full takes 67 min at 1C and 49 min at 2C.
- Cold battery and preheating: what warming the pack before the flight gives. The card also states a measured capacity loss that the model does not include: a LiFePO4 module had about 15% less capacity near −10 °C and 35% less near −20 °C. LiPo and Li-ion packs lose a different share.
- Your own discharge curve: paste charge and voltage, per cell or per pack, or used mAh and voltage. It becomes the "custom" chemistry and is kept in the browser.
- A hint how to build 2P and 3P packs in the battery builder.

### Flight logs
- ArduPilot .bin (DataFlash) and PX4 .ulg logs open in the validation tab. The program reads battery voltage and current, ESC RPM, ground speed and altitude. Betaflight logs open as CSV exported from Blackbox Explorer.
- The battery model runs on the logged current and is compared with the logged voltage. The pack resistance can be fitted to the log and applied in one click.
- A log without a current sensor gets its own message (PX4 writes −1 A, a voltage-only ArduPilot monitor writes 0 A).
- The reader was checked on public sample logs against the reference libraries pyulog and pymavlink: every row matched. The first version did not open three of the four PX4 samples with a battery, because PX4 leaves out the padding at the end of a record. This was fixed before the release.

### Charts and tables
- Every chart shows the values under the pointer.
- A table of all drone types side by side in the comparison tab: mass, propellers, battery energy, hover power, minutes and the largest thrust-to-weight.
- A thrust-to-weight below 2 is highlighted, and the tooltip says why.
- The motor card has a temperature bar.

### Interface
- Undo and redo, including Ctrl+Z and Ctrl+Y.
- A mark on every setting that differs from the drone type. Double-click a setting to reset it.
- Saved places and a "My location" button.
- Projects appear in the drone list.
- The last open tab is remembered.
- Copy buttons and formulas on the result cards.
- A disabled button explains why it is disabled.
- An "About" window.
- A mode for weak computers that runs at 20 FPS.
- The 3D scene names the side of the world the wind comes from.
- Search understands synonyms.
- Flight time is also shown as m:ss.
- On narrow screens the run status sits below the tabs. On phones the result cards take 95 px instead of 334.

### CFD (after an outside code review)
- A rotor disk that catches no grid node (a small propeller on the fast grid, or a disk partly covered by the body) no longer stops the calculation. Its thrust goes to the nearest free nodes within three cells, and the rotor is listed in `stats.relocatedDisks`. The calculation still stops if nothing is free even there.
- Convergence is measured at the end of every 20 iterations, so a run of 100 steps is measured on its last step. Before, it was measured on step 81, and the first point of the residual chart was a fake 1.0.
- The mass balance inside the loop now counts the same thing as the final check: solid cells are skipped and half the body force is included. Before, a run could stop as converged and still report "not converged".
- Swirl from the motor torque is applied only when the disk has at least 4 nodes spread over a tenth of the radius. With one or two nodes near the hub the force could blow up.
- LES: a cell whose eddy viscosity asks for τ above 2 is limited to 2 and counted in `stats.clampedCells`, instead of stopping the whole run. That counter had been declared but never used.
- Vorticity and divergence are computed next to the body too, with the no-slip wall half a cell away. Before, these cells were skipped, so the strongest shear was missing from the picture.
- The worker runs about 40 ms of iterations per chunk and queues the next chunk through a MessageChannel instead of a zero timeout every 5 iterations.

### Errors in words
- Weather: no internet, a refusal of the service (for example 429, too many requests), data in an unexpected format and an error in the program's own calculation now give different messages. The last forecast of the same place is used only for the first two.
- Terrain: the same separation for the height service.
- The balance panel shows what failed instead of going blank.
- The flow slice and the probe export no longer answer "calculate the flow first" to every error. A wrong slice offset now gets its own message.
- Opening a CAD file shows the reason when it fails before parsing.
- When WebGL is not available, the reason is written to the console and shown when hovering over the 3D view. The 2D drawing keeps working; it was never at risk, because WebGL draws on its own canvas.
- Handlers that answer with a hint such as "check the values" now also write the real error to the console.

### Fixed
- A battery chemistry named like a built-in object ("constructor") broke the calculation.
- CSV cells that start with a tab or a line break could become spreadsheet formulas.
- The page now updates less often: the Russian page went from 67 to 45 updates per second, the English one from about 200 to 57.
- `scripts/verify-all.mjs` rewrote the archived results of the older versions on every run. It now puts them back.
- Russian row counts agree with the number ("241 строка", "245 строк").

## Not in this version
- The flight model does not take capacity away from a cold battery. The preheating card only states the measured loss.
- No flight of a real drone has been compared with the model. The log reader was checked on public sample logs, not on flights of these presets.
- ArduCopter ESC RPM and altitude (CTUN Alt) were checked only on generated files: the public ArduPilot sample is from a plane.
- Very old ArduPilot logs that keep the battery in CURR instead of BAT are not read.
- The blade element model is checked only in axial flow (wind tunnel), not in the edgewise flow of a multicopter in wind.

## Checks
All 18 check scripts pass (`node scripts/verify-all.mjs`). See `docs/VERIFICATION-0.9.7.md`. New in `scripts/verify-v097.mjs`:
- CAD and 3MF
- Imports
- Terrain
- The blade element model against UIUC data
- The CFD fixes and the error messages
- The hexacopter and racer presets against the T-MOTOR tables
- The component database, table import and the Kv range
- Battery tools
- Flight logs

Sources:
- Taylor and Lee (1984), Climatological Bulletin 18(2)
- UIUC Propeller Data Site, volume 1
- Open-Meteo Elevation API (Copernicus DEM GLO-90)
- T-MOTOR test tables (MN6007II KV160 with P21 × 6.3, F60 PRO V with T5147)
- Bressan, Campagnoli and Giaretto, Batteries 11, 439 (2025): capacity of a LiFePO4 module from −20 to +55 °C
- PX4 ULog file format; ArduPilot DataFlash log format
- pyulog and pymavlink sample logs (used only for checking, not included)
