# Drone Weather Lab 0.9.7.5 Beta

This release holds everything that was planned for 0.98 (0.98.0 to 0.98.4) and the fixes found on the way.
The new cards are in the mission tab, the ice and supply cards next to them, the drag table in the airflow tab.

## 0.98.0 Route and point of no return

- **Route on a map.** Click points on the map or load a GPX file (route points or a track; a long track is thinned to
  the point limit). Every point has its own height above the ground, speed, payload and hover time. The route is saved
  in the browser.
- **Terrain along the route.** With the relief loaded, the drone keeps its height above the ground and climbs over a
  ridge. In "straight line" mode the program stops the flight where the line cuts into the slope.
- **Energy by leg.** Every leg is flown with the wind of the settings: airspeed is the difference between the ground
  velocity and the wind, and power comes from the chosen rotor model. The table lists time, energy and charge for
  takeoff, every leg, hovers and landing.
- **Climb and descent.** Extra power in climb and the change in descent come from momentum theory (Glauert). Below
  the windmill state the empirical fit quoted in NeuroBEM (Bauersfeld et al. 2021, eq. 19, after Leishman) is used.
  A fast vertical descent at low airspeed gives a vortex ring warning.
- **Ground effect.** Cheeseman and Bennett: less power near the ground at the same thrust, held at half a rotor
  radius.
- **Point of no return.** The farthest point from which the drone still gets home with the reserve. If a leg into
  the wind is too fast, the flight stops there and the program says how slow that leg must be. Supply trips slow down
  into the wind by themselves.
- **Best speed.** The airspeed for the longest time and for the longest distance, in still air, into the wind and
  with it. With constant rotor coefficients the least power is at hover; the blade element model shows the dip of
  translational lift.
- **One sharp gust.** A 1 − cos gust against the position controller of the drone: drift, peak tilt and whether the
  tilt runs out.

## 0.98.1 Chance to arrive

- **Weather members.** The Open-Meteo Ensemble API gives 31 members (or several models). Each member's wind is
  applied to the route, with a random gust inside the member's range, 1000 flights in all. The answer is the share of
  flights that come back with the reserve, the main cause of failures and what would help.
- **Fast enough for 1000 flights.** The route is flown once per wind direction table, then every member is a
  lookup. The table energy equals the full flight within 0.5%.
- **Flight window.** Every hour of the loaded forecast: green with 30% to spare against the wind limit of this drone,
  yellow within the limit, red above it. Hours without data are shown as gaps.
- **Models side by side.** ECMWF IFS, GFS and ICON for the same hour, with their spread.

## 0.98.2 Icing and snow (rough model)

- Icing class from temperature, humidity and precipitation. Ice on the rotors lowers the thrust coefficient by L and
  raises the power coefficient by 3L, growing with time up to a limit. The card shows when the drone can no longer
  hover. The route can be flown with icing; it then stops with the reason "ice".
- Snow on the frame is added mass, from the snowfall rate and the top area of the drone.
- Density altitude is shown next to the air density, with a warning when the air is thin.

## 0.98.3 Supply of a camp

- **Direct flights.** How much cargo the drone takes to the last point of the route and back, and how many trips a
  given load needs.
- **Carrier.** An octocopter carries loaded quadcopters part of the way and releases them. The plan says how many
  drones fit and how much cargo each sortie delivers.
- **Sling load.** A load under the drone as a cart pendulum: period, swing after a stop and the overshoot.
- **Two motors fail.** For hexacopters and octocopters every pair of failed motors is checked: whether the height is
  held and how hard the worst motor works.

## 0.98.4 Own CAD in flight

- **Drag table from CFD.** The airflow solver is run for several wind directions and tilts with the rotors off. The
  force on the body gives CdA, and the flight model can use the table instead of its own drag estimate.
- **Inertia from the mesh.** Mass moments by the divergence theorem over the closed mesh. The inertia adds an
  attitude lag to the gust response.
- **CAD comfort.** A thumbnail in the status line, turn buttons by 90°, a mount point for the part, a status colour
  (green closed, yellow simplified), part mass next to the drone mass and a hint on exporting STL or 3MF from Fusion,
  Onshape and SolidWorks.
- **Charts.** PNG export, wheel zoom with double click to reset, the data source under each chart and light charts
  for printing.

## Fixes

- **Cold battery.** A cold pack now gives less usable charge (a table by chemistry from −30 to 15 °C). A hover of the
  survey quad at −20 °C is 37.3 min instead of 43.6 min at 20 °C.
- **Old ArduPilot logs.** CURR messages with volts and amperes in hundredths are read.
- **Empty forecast values.** A null value in the forecast used to become zero: a missing wind became calm, a missing
  temperature 0 °C. Now such an hour is refused with its own message, the loaded forecast stays and another hour can
  be picked.
- **Damaged saved data.** A broken project list, battery packs, saved forecast, relief or route no longer stops the
  page; it is ignored.
- **1024 px screens.** The drone type list was cut to a few letters; the settings now go in two columns there.
- **Translations.** The CFD iteration hint was left in Russian in English and Spanish. Counts no longer use a wrong
  Russian plural ("points: 5" instead of "5 точек").
- **Lookups by name** (chemistry, icing class, log message) only read the program's own keys, so a name like
  "constructor" cannot reach a built-in object.
- **Checks in a real browser.** `scripts/verify-browser.mjs` opens the page in Chromium in three languages and three
  widths, visits every tab and looks for errors, NaN and text left in Russian. GitHub Actions runs it after the other
  checks.

## Limits

- The route wind is the same along the whole route; terrain speed-up is not applied to the route.
- The point of no return does not count ice on the way back.
- The chance to arrive leaves out icing and the energy spent fighting gusts.
- Icing and snow are rough models for a warning, not for planning a flight in icing.
- The cold battery table is an average; real packs depend on current and on how warm they are inside.
- Inertia only adds attitude lag; the gust model is still a point mass with a tilt limit.
- The CFD drag table is coarse (low resolution, rotors off).
- Thermal coefficients of the motors are still illustrative.
- The ensemble answer format was checked against the Open-Meteo source code and their documentation, not against a
  live answer in this build.
