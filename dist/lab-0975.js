// 0.9.7.5: everything planned for 0.98 (route and point of no return, chance to arrive, icing and snow, supply of a
// camp, the own CAD model in flight) plus the fixes of this release.
import {
  labText
} from './workbench-language.js';
import {
  v0975LabText
} from './lab-0975-language.js';
import {
  installRoute
} from './lab-0975-route.js';
import {
  installWeather
} from './lab-0975-weather.js';
import {
  installIce
} from './lab-0975-ice.js';
import {
  installSupply
} from './lab-0975-supply.js';
import {
  installCadDrag
} from './lab-0975-cad.js';

for (const [key, value] of Object.entries(v0975LabText))
  if (!(key in labText)) labText[key] = value;

export function installLab0975(api, h) {
  const parts = [];
  const route = installRoute(api, h);
  const weather = installWeather(api, h, route);
  const ice = installIce(api, h);
  route.setIcing?.(() => ice.routeIcing());
  const supply = installSupply(api, h, route);
  const drag = installCadDrag(api, h);
  parts.push(route, weather, ice, supply, drag);
  let lastSlow = 0;
  return {
    route,
    refreshLanguage() {
      for (const part of parts) part.refreshLanguage?.();
    },
    tick(now, render) {
      // The cards only need a slow refresh (texts that follow the settings).
      if (!render || now - lastSlow < 2000) return;
      lastSlow = now;
      const view = document.getElementById('missionView');
      if (view && !view.hidden)
        for (const part of parts) part.tick?.(now, render);
    }
  };
}
