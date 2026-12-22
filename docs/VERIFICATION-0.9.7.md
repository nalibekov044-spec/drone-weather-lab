# Verification of 0.9.7 Beta

Run everything with `node scripts/verify-all.mjs`. All 18 scripts pass. The 0.9.7 numbers are written to `artifacts/verification/verification-v097.json`.

## What `scripts/verify-v097.mjs` checks

- **cad**: 3MF in inches, a Bambu-style assembly (component plus two items), rotations, single quotes, a damaged archive, a zip bomb (refused at 256 MB), a missing object, a padded STL, hole filling, size-based unit guesses, and a simplified ellipsoid that stays closed with its volume within 3%.
- **imports**: battery chemistry names that collide with built-in object names, and CSV cells that start with a formula character, a tab or a line break.
- **terrain**: Taylor and Lee on synthetic terrain. Ridge crest at 30 m: x1.332 (formula 1 + 2.0 H/L e^(-3z/L)). Round hill: x1.25. Steep ridge capped at H/L = 0.5: x1.799. The point below a cliff is marked as lee and its wind is kept. Escarpment: x1.096. 400 random terrains give no NaN and no factor outside 1 to 2.2. Request splitting, bad answers and old saved forecasts are also checked.
- **bemt**: the blade element model against UIUC wind tunnel data (APC Slow Flyer, near 5 000 RPM). Errors (model / measured - 1, mean absolute error over each wind tunnel run):

| Propeller | Static CT | Static CP | Run CT | Run CP |
| --- | --- | --- | --- | --- |
| apcsf-9x4.7 | +8.9% | +10.3% | 27.6% | 22.4% |
| apcsf-10x4.7 | -2.5% | -6.0% | 3.3% | 2.0% |
| apcsf-10x7 | -15.1% | -17.4% | 1.3% | 2.4% |
| apcsf-11x4.7 | -1.1% | -6.2% | 2.4% | 3.1% |

  The 9 x 4.7 is the known outlier. With no airflow the model returns exactly the old numbers.
- **cfd**: convergence is measured on the last step (iteration 100 of 100). The mass balance in the loop (1.72e-07) matches the final check (1.48e-07). A propeller smaller than a cell no longer stops the run (relocated disks: [1]). LES with the largest coefficient finishes. Vorticity is non-zero in 100 cells beside a wall.
- **errors**: user messages pass through unchanged. Other errors are logged and shown with their own text. Network, HTTP and format failures of a request are told apart.
- **presets**: the hexacopter propeller against the T-MOTOR MN6007II KV160 table with P21 × 6.3: thrust mean error 0.71%, shaft power at most 1.6% off on any row. The formula used before is 23% off. The datasheet motor model with this propeller reaches 5 861 RPM at full throttle, the table 5 716. The racer against the F60 PRO V + T5147 table:

| Throttle | Thrust | Power |
| --- | --- | --- |
| 20% | +7.1% | −9.3% |
| 40% | +0.7% | +3.5% |
| 60% | −1.2% | +1.0% |
| 80% | −4.6% | +3.5% |
| 100% | −2.9% | 0.0% |

- **components**: every value of the presets and of the database fits its slider (range and step). The Kv range of the hexacopter on 12S is 110 to 159 at a thrust-to-weight of 2 and moves up at 3; a propeller with CT 0 is refused. The efficiency map stays between 0 and 1. A T-MOTOR table pasted from the website (tabs, throttle in %, torque, merged cells) and the three UIUC layouts are recognised, impossible UIUC numbers are refused, and the size is read from a UIUC file name.
- **battery**: a 10 Ah 6S pack from 20% to full takes 67.4 min at 1C, 49.1 min at 2C and 145.8 min on a 100 W charger. At 1C the constant-current part is exactly 39 min (20 to 85%), and a storage charge to 60% has no constant-voltage part. Your own curve is read per cell and per pack, impossible curves are refused, and the flight model runs on it.
- **logs**: an ArduPilot and a PX4 log written from the same 241-row flight give the same rows (time, voltage, current, speed, altitude, RPM within 1). Junk bytes are skipped and a second battery monitor is ignored. Also checked: the older ArduPilot layout (time in milliseconds, half-precision values), a PX4 record without the padding at its end, logs without a current sensor (their own message), a Betaflight CSV from Blackbox Explorer, and a log of a 3S pack against a 6S drone (refused with "fits 3S to 4S"). On a flight that the battery model produced itself with 30 mΩ, the fit starts from 60 mΩ and finds 30 mΩ again (voltage error 0.571 V before, 0 after).

## Real logs (by hand, the files are not included)

The log reader was compared with the reference libraries on their own public sample files: pyulog for PX4 and pymavlink for ArduPilot.

| File | Where it comes from | Result |
| --- | --- | --- |
| sample_log_small.ulg | pyulog tests | 21 rows; time, voltage, current and altitude match pyulog exactly |
| sample_appended.ulg | pyulog tests | 382 rows match exactly (the board logged nonsense for the battery, 175 V) |
| sample_px4_events.ulg | pyulog tests, simulator | "no current" message (−1 A); with that check skipped, ESC RPM of all 157 rows matches |
| sample_logging_tagged_and_default_params.ulg | pyulog tests, simulator | "no current" message |
| sample.ulg, sample_appended_multiple.ulg | pyulog tests | no battery_status topic in the file: "no battery" message |
| test.BIN | pymavlink tests, ArduPlane | 8 rows match pymavlink exactly; GPS speed attached; a plane's CTUN has no altitude |

The first version of the reader opened only one of the four PX4 samples with a battery: PX4 does not write the padding at the end of a record. The synthetic PX4 log now leaves it out too, so `verify-v097` catches this.

## In a browser (Playwright, Chromium)

- Terrain in Russian, English and Spanish: on a 120 m ridge at 30 m the wind grows from 7.06 to 9.87 m/s (x1.4), and at 120 m it is x1.23. Ten height requests, no page errors.
- Forecast failures: a 429 answer, no network and a forecast with missing series each give their own message.
- Propeller and motor pickers, the Kv card and the presets table; the battery cards; flight logs (.bin and .ulg written from the same flight give the same result, the battery fit gives 49 mΩ and RMS 0.85 → 0.32 V, a damaged file gets its own message). In all three languages, with no page errors.
- Three of the real logs above opened in the app: the PX4 log gives a voltage error of 0.04 V; the 3S plane log is refused for the 6S drone with the cell counts it fits; the simulator log gets the "no current" message, and nothing of the previous file stays on the screen.

## What these checks do not show

No check compares the model with a real flight of these drones. The real logs above only show that the reader gets the same numbers as the reference libraries. The ArduCopter fields (ESC RPM, CTUN altitude) were checked only on generated files. The model does not take capacity away from a cold battery. The blade element model is checked only in axial flow (wind tunnel), not in the edgewise flow of a multicopter in wind.
