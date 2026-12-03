# Changelog

## 0.9.7.5 Beta

Everything planned for 0.98 and the fixes found on the way. Details and limits: docs/CHANGES-0.9.7.5.md.

- Route on a map or from GPX: height above the ground, speed, payload and hover per point, terrain along the way, energy by leg, climb and descent by momentum theory, vortex ring warning, ground effect and the point of no return.
- Best speed for time and for distance with the wind, and the response to one sharp gust.
- Chance to arrive: 1000 flights over the Open-Meteo ensemble members, the main cause of failures, a flight window by hour and forecast models side by side.
- Icing and snow (rough model) with the time until the drone can no longer hover, and density altitude.
- Supply of a camp: direct trips, a carrier octocopter with supply drones, sling load swing and two-motor failures for hexacopters and octocopters.
- Own CAD in flight: a drag table from CFD, inertia from the mesh, a mount point, PNG export and zoom on every chart.
- Fixed: a cold battery now gives less charge, old ArduPilot CURR logs, empty forecast values taken as zero, damaged saved data that stopped the page, the drone type list at 1024 px, an untranslated CFD hint and Russian plurals in counts. A real browser check runs in CI.

## 0.9.7 Beta

Terrain, CAD and everyday comfort. Details, sources and the list of unfinished parts: docs/CHANGES-0.9.7.md.

- Terrain around the forecast place (Copernicus DEM 90 m through Open-Meteo): a relief map and a profile, plus wind speed-up over ridges, hills and escarpments by Taylor and Lee (1984). There is a warning behind steep crests.
- Weather: shows the forecast age, works without internet using the last forecast, shows wind in km/h and knots, and changes the time without loading the forecast again.
- CAD: 3MF assemblies from Bambu Studio and PrusaSlicer, protection against damaged archives and zip bombs, closed meshes after simplification, and part mass with walls that can be added to the drone.
- Propeller (beta, off by default): a blade element model checked against UIUC wind tunnel data for four APC propellers.
- Interface: undo and redo, changed-setting marks, saved places, projects in the drone list, an About window, a 20 FPS mode and a phone layout.
- Fixed: a crash from a built-in object name used as a battery chemistry, and spreadsheet formulas in CSV cells that start with a tab or a line break.
- CFD: a rotor disk that misses the grid no longer stops the run, convergence is measured on the last step, one mass balance is used everywhere, swirl on sparse disks is guarded, LES clamps τ instead of stopping, and vorticity is computed at the walls.
- Errors: weather and terrain failures are told apart (no internet, service refusal, format, calculation). The balance panel, the flow slice and the CAD loader show the real reason.
- Presets: the hexacopter propeller is the measured T-MOTOR P21 × 6.3 (thrust within 0.71% of the table instead of +23%; hover 545 W instead of 616 W). The racer is fitted to the whole T5147 table, 20 to 100% throttle (thrust error 3.3% on average). The CT slider reaches 0.3 and the steps are finer.
- Propellers and motors: a database of 7 propellers and 4 motors with sources, a Kv card and a motor efficiency map. T-MOTOR tables pasted from the website and UIUC files open in the validation tab.
- Battery: Wh/kg, charging time (CC-CV), preheating before a cold flight, your own discharge curve and a hint for 2P and 3P packs.
- Flight logs: ArduPilot .bin and PX4 .ulg with power, RPM, speed, altitude and the battery model against the logged voltage, plus a fitted pack resistance. Betaflight through CSV. The reader matches pyulog and pymavlink on their public sample logs.
- Charts show the values under the pointer, the comparison tab has a table of all drone types, and a thrust-to-weight below 2 is highlighted.
- Checks: `verify-all` no longer rewrites the archived results of older versions.


## 0.96.0 Beta

Wind at the flight height, the first step towards 1.0.

- The weather section has the flight height above the ground (2 to 500 m) and the ground type. The wind comes from the Open-Meteo levels at 10, 80, 120 and 180 m, interpolated on a logarithmic height scale; below 10 m, or with only the 10 m wind, the Hellmann power law is used (water 0.10, open ground 0.16, town 0.34).
- Pressure and temperature are lifted to the flight height with the standard lapse rate; from sea level this matches the ISA table within 0.1%.
- After a forecast, moving the altitude by hand moves the pressure with it.
- The forecast summary was hidden when only the main settings were shown; it is always visible now.
- The altitude slider moves in 10 m steps instead of 100 m.

## 0.95 Beta

Third redesign and recalculation.

- The first screen is compact: one header row, the run state in the tab row, one band of readings. The flight scene starts at 322 px instead of 667 in a 1440 × 900 window. Only the main settings are shown by default.
- On-screen text is written only when it changes, which cuts page updates by more than half.
- Weather by place from Open-Meteo: Almaty, Shymbulak, Big Almaty Lake, Medeu, Astana or coordinates, now or up to two days ahead.
- LiFePO4 resting voltages fixed (3.65 V was the charging voltage). Battery and drone mass follow capacity, cells and chemistry. A chart shows which capacity gives the longest hover while keeping a thrust-to-weight of 2.
- The racer has a three-blade propeller fitted to T-MOTOR F60 PRO V + T5147 data (thrust error 48% to 3%). The hexacopter speed limit is checked against T-MOTOR MN6007II data.
- CAD import reads 3MF, accepts files up to 64 MB and simplifies large meshes. Files can be dropped on the scene. Units and the up axis are guessed, and the part mass follows the material and infill.

## 0.94 Beta

Checked against measurements.

- The propeller power coefficient was about 2.5 times too high. Hover power now matches published T-MOTOR bench data within a few percent, and hover flight time is realistic.
- Preset batteries now have realistic resistance and mass. The hexacopter and octocopter packs now fit the weight of the drone.
- A datasheet motor model (Kv, winding resistance, idle current). It gives the speed limit from the voltage, efficiency at each point and heating from copper and iron losses. A hot winding draws more current.
- A Validation tab compares the model with published bench tables and with your own CSV, fits Ct and Cp, and draws the motor efficiency curve.
- A Temperatures section shows live temperatures, predicts what overheats first and has three one-click overload tests.
- Motor failure in flight: the mixer shares the thrust among the remaining motors. A quadcopter spins, a hexacopter holds its heading.
- Smaller things: motor cards show current and efficiency, new statuses, temperatures export to CSV, and all checks run on GitHub.

## 0.93 Beta

The motor model was rebuilt.

- Rated motor power is now a continuous rating, not a hard ceiling. The ESC current, the battery and the maximum RPM are the real limits. A motor can run above its rating, and then it heats up.
- Hot magnets lower efficiency, so an overloaded motor heats faster. Smoke, fire and motor failure can now actually happen.
- A test stand mode runs every motor at the RPM command while the drone stays fixed.
- The RPM readout shows the real speed, the command and the limit. Motor cards show the real load.
- The component table limits each motor to the thrust it has and shows what stays unbalanced. A failed motor counts as zero.
- The flight log counts energy only since the last battery change.
- In A/B, raw thrust gets no verdict, and power and current are not judged when the take-off mass differs.

## 0.92 Beta

Six updates.

- Flight log: a real chart with axes, eight channels, a value under the mouse and a summary with Wh and mAh used.
- Mission plan: a charge chart by stage, the distance of each stage and the time left after the plan.
- Altitude ceiling: the highest altitude where the drone can still hover, and what limits it.
- A/B comparison: better or worse for each value, percentages, thrust to weight and a list of changed settings.
- Centre of gravity: thrust and weight moments now have opposite signs. The component table shows how much thrust each motor needs.
- Display fixes: propeller clearance no longer shows ":", presets get a clearance, and My drone follows the language and units.

## 0.91 Beta

- Three calculation modes: visible tab, focus only and background allowed. Coming back does not fast forward the flight.
- The battery forecast uses midpoint coefficients. Small packs, blade tip speed, rotor torque and manual pressure in missions were fixed.
- CFD uses the same physical bounds on every grid, with an optional shared base viscosity. The force table marks results that have not settled.
- Four tone buttons and 21 smaller fixes, listed in docs/CHANGES-0.91.md.

## 0.9 Beta

A new workspace with four themes. The interface now has Spanish next to Russian and English.

- My drone: a separate calculation for your own design. A component table gives the total mass and the centre of gravity.
- Batteries: build a pack from cells in series and in parallel. LiPo, Li-ion, LiHV and LiFePO4 are available, and you can save your own profiles.
- Graphs: fix one curve as a reference and compare it with a new one. The data is shown as a table and exports to CSV.
- Airflow: flow slices and a manual start for CFD. An outdated field is marked as outdated.
- 3D: a redrawn body and an exploded view.
- New tabs: mission plan, flight log, projects, wind scenarios and Ct/Cp fitting from bench data.

Formula labels now separate bus power from shaft power. Imported projects are checked before they are applied. The CFD solver core did not change. The full list is in docs/FEATURES-0.9.md.

## 0.89 Beta

- More keyboard shortcuts. They follow physical key positions, so a Russian layout works too. They do nothing while you type in a field.
- A new card shows where battery power goes.
- The energy and heat of the battery RC branch are integrated exactly inside each step.
- The quick flight time estimate no longer lowers cold capacity twice.
- Strong updrafts, graph limits and paused power data are fixed.
- CAD geometry is not recalculated when nothing changed. Broken ASCII STL vertices are rejected.

The CFD core is the same as in 0.88.

## 0.88 Beta

Three updates.

1. Power. The battery uses a whole number of cells, from 1S to 16S. ESC limits follow the voltage drop under load. Flight time is integrated until the reserve or the first power limit.
2. Air and CFD. Drag uses the air speed relative to the moving drone. CFD stops only when velocity, force, mass flow and density have all settled.
3. CAD. You choose the file units, set each size, lock proportions and rotate the model. Drag area can come from the body silhouette.

A test box with known dimensions was added to examples.

## 0.87 Beta

The battery now discharges live. Its voltage depends on charge, it heats up, wears and keeps a reserve. Battery and ESC limits reduce the power that motors get. Motor heating follows the power they really receive. ESC heating, controller supply limits and sensor delay were added.

Also new: standard atmosphere, a 5000 m weather preset and live power data. The Windows launcher can be built from source. CFD did not change since 0.85.

## 0.85 Beta

A single offline HTML file and a Windows launcher build. CFD gained LES turbulence, actuator disks that keep torque, force convergence and mass flow checks. The 3D model got motor housings, camera mounts and twisted propellers.

The CFD grid is still coarse. The model has not been checked against a real drone.
