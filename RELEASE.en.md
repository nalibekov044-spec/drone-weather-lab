# Drone Weather Lab 0.9.7.5 Beta

A route on the map. Points are set by clicking or loaded from GPX, the terrain is taken into account, and every leg shows its energy and charge. The program finds the point of no return and warns about the vortex ring on landing.

Chance to arrive: 1000 flights over 31 weather members from the Open-Meteo ensemble. You see which share of flights comes back with the reserve and what hurts most. There is also a flight window by hour and the ECMWF, GFS and ICON models side by side.

Also in this version: icing and snow (rough model), density altitude, supply of a camp with a carrier octocopter, a sling load and two-motor failures for hexacopters and octocopters. A drag table from CFD and inertia from the CAD model now go into the flight model.

Fixed: a cold battery gives less charge, old ArduPilot logs are read, empty forecast values are no longer taken as zero, and damaged saved data no longer stops the page.

Not done: the route wind is the same along the whole route, the point of no return does not count ice on the way back, and the model is still not checked against flights of these drones.

Download the ZIP, unzip it and open Drone-Weather-Lab-0.9.7.5-Beta.html.
