# Drone Weather Lab 0.9.7 Beta

Terrain. A height map is loaded around the forecast place, and the wind over ridges and hills is sped up the way it is in the mountains. Behind a steep crest the program warns about turbulence.

Also in this version: 3MF assemblies from Bambu and Prusa, protection against damaged archives, a propeller model by blade element theory (beta, checked against UIUC wind tunnel data), undo with Ctrl+Z and clear messages when the forecast service fails. In CFD, a rotor disk that misses the grid no longer stops the calculation.

The presets are checked against measurements: the hexacopter propeller is now the measured T-MOTOR P21 × 6.3 (thrust within 0.71% of the table instead of +23%, hover 545 W instead of 616), and the racer is fitted to the whole T5147 table.

Plus: a propeller and motor database with sources, Kv selection and a motor efficiency map, import of T-MOTOR tables and UIUC files, charging time, battery preheating and your own discharge curve. ArduPilot .bin and PX4 .ulg logs open in the program: power, RPM and battery voltage against the model.

Not done: the model does not take capacity away from a cold battery, and logs were checked on public samples, not on flights of these drones.

Download the ZIP, unzip it and open Drone-Weather-Lab-0.9.7-Beta.html.
