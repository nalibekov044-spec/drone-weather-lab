// 0.97: comfort in everyday use. The run state on narrow screens, saved places and "my location", undo and redo,
// saved projects in the drone type list, preset values on a double click, a count of changed settings, the last
// open tab, an about dialog, copy buttons and formulas on the results, and reasons on disabled buttons.
import {
  labText
} from './workbench-language.js';
import {
  v097LabText
} from './lab-097-language.js';
import {
  baseDefaults,
  dronePresets,
  calculate
} from './physics.js';
import {
  packEnergyWh
} from './power-system.js';
import {
  extraPlaces,
  weatherPlaces
} from './lab-095.js';
import {
  installTerrain
} from './lab-097-terrain.js';
import {
  installMotors
} from './lab-097-motors.js';
import {
  installBattery
} from './lab-097-battery.js';

for (const [key, value] of Object.entries(v097LabText))
  if (!(key in labText)) labText[key] = value;

export const VERSION = '0.9.7.5';

// Values of a drone type: the base values with the type's own values on top.
export function presetValues(key) {
  return {
    ...baseDefaults,
    ...(Object.hasOwn(dronePresets, key) ? dronePresets[key] : {})
  };
}

// Settings that differ from the drone type. Numbers are compared with a small relative tolerance.
export function changedFromPreset(current, preset, ids) {
  return ids.filter(id => {
    const a = current[id],
      b = preset[id];
    if (b === undefined || a === undefined) return false;
    if (typeof b === 'number') return Math.abs(Number(a) - b) > Math.max(1e-9, Math.abs(b) * 1e-6);
    return String(a) !== String(b);
  });
}

// Undo and redo of whole snapshots. A snapshot equal to the last one is not stored twice.
export class History {
  constructor(limit = 60) {
    this.limit = limit;
    this.past = [];
    this.future = [];
  }
  record(snapshot) {
    const last = this.past.at(-1);
    if (last && JSON.stringify(last) === JSON.stringify(snapshot)) return false;
    this.past.push(snapshot);
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return true;
  }
  undo() {
    if (this.past.length < 2) return null;
    this.future.push(this.past.pop());
    return this.past.at(-1);
  }
  redo() {
    if (!this.future.length) return null;
    const next = this.future.pop();
    this.past.push(next);
    return next;
  }
}

// Saved places are plain data: a name and two coordinates. Anything else in storage is dropped.
export function cleanPlaces(list) {
  return (Array.isArray(list) ? list : []).filter(p => p && typeof p.name === 'string' && p.name.trim() && Math
    .abs(p.lat) <= 90 && Math.abs(p.lon) <= 180).slice(0, 30).map(p => ({
    name: p.name.trim().slice(0, 40),
    lat: Number(p.lat),
    lon: Number(p.lon)
  }));
}

const FORMULAS = {
  thrustReserve: 'Thrust reserve = available thrust ÷ weight. Below 2 the drone has little margin for gusts and climbs.',
  tiltAngle: 'Tilt = atan(wind force ÷ weight): the angle needed to hold the point against the wind.',
  flightTime: 'Flight time = usable energy ÷ electrical power, until the planned reserve, at constant demand.',
  batteryCurrent: 'Current = electrical power ÷ voltage under load.',
  maxWind: 'Wind limit: the wind at which the needed tilt or thrust reaches the drone limits at the chosen RPM.'
};

export function installLab097(api, h) {
  const {
    L,
    k,
    toast,
    escape,
    fmt
  } = h;
  const {
    getParameters,
    applyParameters,
    setView,
    invalidate
  } = api;
  const $ = id => document.getElementById(id);
  const read = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const save = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  };

  // ---------- Run state on narrow screens (it was hidden below 1300 px) ----------
  const strip = document.querySelector('.activity-strip'),
    tabs = document.querySelector('.mode-tabs');
  const narrow = window.matchMedia?.('(max-width: 1300px)');
  const placeStrip = () => {
    if (!strip || !tabs) return;
    if (narrow?.matches) {
      if (strip.parentElement === tabs) tabs.after(strip);
      strip.classList.add('below-tabs');
    } else {
      if (strip.parentElement !== tabs) tabs.append(strip);
      strip.classList.remove('below-tabs');
    }
  };
  placeStrip();
  narrow?.addEventListener?.('change', placeStrip);

  // ---------- Controls: ids that are settings ----------
  const settingIds = Object.keys(getParameters()).filter(id => {
    const el = $(id);
    return el && el.closest('.controls-panel') && (el.matches('select') || el.matches(
      'input[type=range], input[type=number]'));
  });
  // A setting is a number when the model keeps it as a number, even if it is chosen in a list (the rotor count).
  const numeric = new Set(Object.entries(getParameters()).filter(([, v]) => typeof v === 'number').map(([id]) => id));
  const snapshot = () => Object.fromEntries(settingIds.map(id => {
    const el = $(id);
    return [id, numeric.has(id) ? Number(el.value) : el.value];
  }));
  const presetKey = () => $('dronePreset')?.value || 'survey';

  // ---------- Undo and redo ----------
  const history = new History();
  history.record(snapshot());
  let applying = false,
    recordTimer = 0;
  const panel = document.querySelector('.controls-panel');
  const scheduleRecord = () => {
    if (applying) return;
    clearTimeout(recordTimer);
    recordTimer = setTimeout(() => {
      history.record(snapshot());
      updateHistoryButtons();
      markChanged();
    }, 350);
  };
  panel?.addEventListener('input', scheduleRecord);
  panel?.addEventListener('change', scheduleRecord);
  const tools = document.querySelector('.controls-tools');
  tools?.insertAdjacentHTML('beforeend',
    `<div class="v97-history"><button type="button" class="button" id="v97Undo" title="Ctrl+Z">${k('Undo')}</button><button type="button" class="button" id="v97Redo" title="Ctrl+Y">${k('Redo')}</button><output id="v97Changed" aria-live="polite"></output></div>`
  );
  const restore = values => {
    if (!values) return;
    applying = true;
    try {
      applyParameters(values);
      invalidate?.();
    } catch (error) {
      console.warn(error);
      toast('Could not restore these settings');
    }
    applying = false;
    updateHistoryButtons();
    markChanged();
  };
  const updateHistoryButtons = () => {
    if ($('v97Undo')) $('v97Undo').disabled = history.past.length < 2;
    if ($('v97Redo')) $('v97Redo').disabled = !history.future.length;
  };
  $('v97Undo')?.addEventListener('click', () => restore(history.undo()));
  $('v97Redo')?.addEventListener('click', () => restore(history.redo()));
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const target = event.target;
    if (target?.closest?.('input[type=text], input[type=search], input[type=number], textarea, [contenteditable="true"]'))
      return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey || key === 'я' && !event.shiftKey) {
      event.preventDefault();
      restore(history.undo());
    } else if (key === 'y' || key === 'н' || (key === 'z' || key === 'я') && event.shiftKey) {
      event.preventDefault();
      restore(history.redo());
    }
  });
  updateHistoryButtons();

  // ---------- Changed settings and preset values on a double click ----------
  function markChanged() {
    const preset = presetValues(presetKey());
    if (presetKey() === 'custom') {
      document.querySelectorAll('.control.v97-changed').forEach(c => c.classList.remove('v97-changed'));
      if ($('v97Changed')) $('v97Changed').textContent = '';
      return;
    }
    // Values the program works out by itself are not counted: pressure from the altitude, voltage from the cells,
    // Ct and Cp from the propeller shape.
    const now = snapshot();
    const derived = new Set(['dronePreset', ...(now.pressureMode === 'auto' ? ['pressureHpa'] : []), ...(Number(now
      .batteryCells) > 0 ? ['voltage'] : []), ...(!$('calibratedProps')?.checked ? ['ct', 'cp'] : [])]);
    const changed = new Set(changedFromPreset(now, preset, settingIds.filter(id => !derived.has(id))));
    for (const id of settingIds) $(id)?.closest('.control')?.classList.toggle('v97-changed', changed.has(id));
    if ($('v97Changed')) $('v97Changed').textContent = changed.size ? `${L('Changed')}: ${changed.size}` : '';
    if ($('v97Changed')) $('v97Changed').title = L('Settings that differ from the drone type. Double-click a setting to bring back its value.');
  }
  panel?.addEventListener('dblclick', event => {
    const control = event.target.closest?.('.control');
    const input = control?.querySelector('input[type=range], input[type=number], select');
    if (!input || !settingIds.includes(input.id) || input.id === 'dronePreset' || presetKey() === 'custom') return;
    const value = presetValues(presetKey())[input.id];
    if (value === undefined) return;
    applying = true;
    try {
      applyParameters({
        [input.id]: value
      });
      invalidate?.();
      toast('Value of the drone type restored');
    } catch (error) {
      console.warn(error);
    }
    applying = false;
    history.record(snapshot());
    updateHistoryButtons();
    markChanged();
  });
  markChanged();

  // ---------- Saved projects in the drone type list ----------
  const preset = $('dronePreset');
  const projectsGroup = document.createElement('optgroup');
  projectsGroup.label = L('My projects');
  const listProjects = () => {
    // The same list as the project slots in the records tab: plain objects only, at most 12.
    const stored = read('dwl-projects', []);
    const projects = (Array.isArray(stored) ? stored : []).filter(p => p && typeof p === 'object' && !Array.isArray(p)).slice(0, 12);
    projectsGroup.replaceChildren(...projects.map((p, i) => {
      const o = document.createElement('option');
      o.value = `project:${i}`;
      o.textContent = (typeof p.name === 'string' && p.name ? p.name : `${L('Project')} ${i + 1}`).slice(0, 60);
      return o;
    }));
    if (projects.length && !projectsGroup.isConnected) preset?.append(projectsGroup);
    if (!projects.length) projectsGroup.remove();
  };
  listProjects();
  document.addEventListener('click', e => {
    if (e.target?.id === 'saveProject' || e.target?.id === 'deleteProject') setTimeout(listProjects, 50);
  });
  for (const type of ['input', 'change']) document.addEventListener(type, event => {
    if (event.target !== preset || !preset.value.startsWith('project:')) return;
    event.stopImmediatePropagation();
    if (type !== 'change') return;
    const index = preset.value.slice(8);
    const before = history.past.at(-1);
    if ($('projectSlots')) {
      $('projectSlots').value = index;
      $('loadProject')?.click();
    }
    // The project brings its own drone type; if loading failed, the list shows the last real type again.
    if (preset.value.startsWith('project:')) preset.value = before?.dronePreset || 'survey';
    history.record(snapshot());
    updateHistoryButtons();
    markChanged();
  }, true);

  // ---------- Saved places and my location ----------
  const placeSelect = $('v95Place');
  const savedGroup = document.createElement('optgroup');
  savedGroup.label = L('My places');
  let places = cleanPlaces(read('dwl-places', []));
  const listPlaces = () => {
    extraPlaces.clear();
    places.forEach((p, i) => extraPlaces.set(`saved:${i}`, [`saved:${i}`, p.name, p.lat, p.lon]));
    savedGroup.replaceChildren(...places.map((p, i) => {
      const o = document.createElement('option');
      o.value = `saved:${i}`;
      o.textContent = p.name;
      return o;
    }));
    if (places.length && !savedGroup.isConnected) placeSelect?.append(savedGroup);
    if (!places.length) savedGroup.remove();
    if ($('v97DeletePlace')) $('v97DeletePlace').hidden = !placeSelect?.value.startsWith('saved:');
  };
  $('v95Coords')?.insertAdjacentHTML('afterend',
    `<div class="weather-row v97-places"><input id="v97PlaceName" type="text" maxlength="40" placeholder="${escape(L('Name of the place'))}" aria-label="${escape(L('Name of the place'))}"><button type="button" class="button" id="v97SavePlace">${k('Save the place')}</button><button type="button" class="button" id="v97MyLocation">${k('My location')}</button><button type="button" class="button" id="v97DeletePlace" hidden>${k('Delete the place')}</button></div>`
  );
  listPlaces();
  placeSelect?.addEventListener('change', listPlaces);
  const status = msg => {
    if ($('v95WeatherStatus')) $('v95WeatherStatus').textContent = L(msg);
  };
  $('v97SavePlace')?.addEventListener('click', () => {
    const value = placeSelect?.value || '';
    let lat, lon;
    if (value === 'custom') {
      lat = Number($('v95Lat')?.value);
      lon = Number($('v95Lon')?.value);
    } else {
      const option = extraPlaces.get(value) || weatherPlaces.find(p => p[0] === value);
      if (option) [lat, lon] = [option[2], option[3]];
    }
    const name = ($('v97PlaceName')?.value || '').trim();
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return status('Choose "Coordinates" and enter them first.');
    if (!name) return status('Enter a name for the place.');
    places = cleanPlaces([...places.filter(p => p.name !== name), {
      name,
      lat,
      lon
    }]);
    save('dwl-places', places);
    listPlaces();
    const i = places.findIndex(p => p.name === name);
    if (placeSelect && i >= 0) placeSelect.value = `saved:${i}`;
    listPlaces();
    if ($('v95Coords')) $('v95Coords').hidden = true;
    $('v97PlaceName').value = '';
    toast('Place saved');
  });
  $('v97DeletePlace')?.addEventListener('click', () => {
    const value = placeSelect?.value || '';
    if (!value.startsWith('saved:')) return;
    places = places.filter((_, i) => `saved:${i}` !== value);
    save('dwl-places', places);
    if (placeSelect) placeSelect.value = placeSelect.options[0]?.value || '';
    listPlaces();
  });
  $('v97MyLocation')?.addEventListener('click', () => {
    if (!navigator.geolocation) return status('This browser does not give a location.');
    status('Finding your location…');
    navigator.geolocation.getCurrentPosition(position => {
      if (placeSelect) placeSelect.value = 'custom';
      if ($('v95Coords')) $('v95Coords').hidden = false;
      if ($('v95Lat')) $('v95Lat').value = position.coords.latitude.toFixed(4);
      if ($('v95Lon')) $('v95Lon').value = position.coords.longitude.toFixed(4);
      listPlaces();
      status('Location found. Press "Get the forecast".');
    }, () => status('The location is not available: allow it in the browser or enter the coordinates.'), {
      timeout: 15000,
      maximumAge: 600000
    });
  });

  // ---------- Last open tab ----------
  const lastTab = read('dwl-tab', null);
  if (typeof lastTab === 'string' && document.querySelector(`.mode-tab[data-view="${CSS.escape(lastTab)}"]`)) {
    try {
      setView(lastTab);
    } catch {}
  }
  tabs?.addEventListener('click', event => {
    const tab = event.target.closest?.('.mode-tab');
    if (tab?.dataset.view) save('dwl-tab', tab.dataset.view);
  });

  // ---------- Results: formulas and copy buttons ----------
  for (const [id, formula] of Object.entries(FORMULAS)) {
    const card = $(id)?.closest('.metric');
    if (!card) continue;
    card.title = L(formula);
    card.dataset.formula = formula;
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'v97-copy';
    copy.textContent = k('Copy');
    copy.setAttribute('aria-label', L('Copy the value'));
    copy.addEventListener('click', async event => {
      event.stopPropagation();
      const text = `${card.querySelector(':scope > span')?.textContent || ''}: ${$(id).textContent}`.trim();
      try {
        await navigator.clipboard.writeText(text);
        toast('Copied');
      } catch {
        toast(text);
      }
    });
    card.append(copy);
  }

  // ---------- Why a button is disabled ----------
  const reasons = {
    meshCFD: 'Needs a closed mesh that fits the flow area.',
    cadDrag: 'Load a CAD model first.',
    removeModel: 'No CAD model is loaded.',
    continueCFD: 'Run a flow calculation first.',
    v97Undo: 'Nothing to undo yet.',
    v97Redo: 'Nothing to redo.'
  };
  const explain = () => {
    for (const [id, reason] of Object.entries(reasons)) {
      const el = $(id);
      if (!el) continue;
      const text = el.disabled ? L(reason) : '';
      if (el.dataset.why !== text) {
        el.dataset.why = text;
        if (text) el.title = text;
        else if (el.title === L(reason)) el.removeAttribute('title');
      }
    }
  };
  new MutationObserver(explain).observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled']
  });
  explain();

  // ---------- About ----------
  document.querySelector('.simulation-actions')?.insertAdjacentHTML('beforeend',
    `<button type="button" class="button" id="v97About" aria-haspopup="dialog">${k('About')}</button>`);
  document.body.insertAdjacentHTML('beforeend',
    `<dialog id="v97AboutDialog" class="v97-about" aria-labelledby="v97AboutTitle"><h2 id="v97AboutTitle">Drone Weather Lab ${VERSION} Beta</h2><p>${k('A simulator of how wind, altitude, propellers, motors and the battery affect a multicopter. Everything runs in the browser; only the weather forecast and the terrain need the internet.')}</p><p>${k('Author')}: Folaid · <a href="https://github.com/nalibekov044-spec/drone-weather-lab" target="_blank" rel="noopener">github.com/nalibekov044-spec/drone-weather-lab</a></p><p><a href="https://github.com/nalibekov044-spec/drone-weather-lab/blob/main/CHANGELOG.md" target="_blank" rel="noopener">${k('What is new in each version')}</a></p><p class="lab-note">${k('Shortcuts: Space pause, 1 to 8 tabs, ? all keys, Ctrl+Z undo, Ctrl+Y redo. Double-click a setting to bring back the value of the drone type.')}</p><form method="dialog"><button class="button" type="submit">${k('Close')}</button></form></dialog>`
  );
  $('v97About')?.addEventListener('click', () => {
    const dialog = $('v97AboutDialog');
    if (dialog?.showModal) dialog.showModal();
    else if (dialog) dialog.open = true;
  });
  // Escape and a click outside close it (the page's own Escape shortcut would otherwise keep it open).
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && $('v97AboutDialog')?.open) {
      $('v97AboutDialog').close?.();
      $('v97AboutDialog').open = false;
    }
  }, true);
  $('v97AboutDialog')?.addEventListener('click', event => {
    if (event.target === $('v97AboutDialog')) $('v97AboutDialog').close?.();
  });

  // 0.97: terrain around the forecast place (Open-Meteo heights, Taylor and Lee speed-up).
  const terrain = installTerrain(h);
  // 0.9.7: propellers and motors from the component database, Kv range and efficiency map.
  const motorsPanel = installMotors(api, h);
  // 0.9.7: charging time, preheating, own discharge curve, energy per kilogram.
  const batteryPanel = installBattery(api, h);
  // 0.9.7: all drone types side by side in calm air at the current temperature and altitude.
  const compareView = $('compareView');
  compareView?.insertAdjacentHTML('beforeend', `<div class="lab-card v97-presets"><h3>${k('Drone types side by side')}</h3><div id="v97PresetTable"></div><p class="lab-note">${k('Calm air, the temperature and altitude of the current settings, each drone with its own battery and motors.')}</p></div>`);
  const renderPresets = () => {
    const box = $('v97PresetTable');
    if (!box) return;
    try {
      const current = getParameters();
      const rows = Object.entries(dronePresets).map(([key, preset]) => {
        const p = {
          ...baseDefaults,
          ...preset,
          dronePreset: key,
          temperature: current.temperature,
          altitude: current.altitude,
          windSpeed: 0,
          gusts: 0,
          verticalWind: 0
        };
        const r = calculate(p);
        return [L(preset.label), fmt(p.mass + p.payload, 2), `${p.rotors} × ${fmt(p.diameter, 1)}″`, fmt(packEnergyWh(p), 0), fmt(r.electricalPower, 0), r.feasible ? fmt(r.flightMinutes, 1) : '—', fmt(r.hardwareMaxThrust / r.weight, 1)];
      });
      const head = ['Drone type', 'Mass, kg', 'Propellers', 'Battery, Wh', 'Hover, W', 'Minutes', 'Max T/W'];
      box.innerHTML = `<div class="table-scroll"><table class="lab-table"><thead><tr>${head.map(c => `<th>${escape(L(c))}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${escape(String(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    } catch (error) {
      box.textContent = String(error?.message || error);
      console.warn(error);
    }
  };
  renderPresets();
  return {
    tick(now, render) {
      motorsPanel.tick(now, render);
    },
    refreshLanguage() {
      terrain.refreshLanguage();
      motorsPanel.refreshLanguage();
      batteryPanel.refreshLanguage();
      renderPresets();
      projectsGroup.label = L('My projects');
      savedGroup.label = L('My places');
      markChanged();
      explain();
      for (const [id, formula] of Object.entries(FORMULAS)) {
        const card = $(id)?.closest('.metric');
        if (card) card.title = L(formula);
      }
    },
    history
  };
}
