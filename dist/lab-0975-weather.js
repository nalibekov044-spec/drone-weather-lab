// 0.9.7.5 (plan 0.98.1): the flight window by the hour, several forecast models side by side and the chance to fly
// the route and come back with the reserve.
import {
  ENSEMBLE_MODELS,
  ensembleUrl,
  modelsUrl,
  ensembleAt,
  modelSeries,
  routeTable,
  causes,
  flightWindow,
  windows
} from './ensemble.js';
import {
  forecastHooks,
  weatherFromOpenMeteo,
  hourIndexFor
} from './lab-095.js';
import {
  forecastProfile,
  liftToFlightHeight
} from './wind-profile.js';
import {
  fetchJson
} from './errors.js';
import {
  drawLineChart
} from './lab-chart.js';
import {
  calculate
} from './physics.js';

export function installWeather(api, h, route) {
  const {
    L,
    k,
    fmt,
    escape
  } = h;
  const {
    getParameters
  } = api;
  const $ = id => document.getElementById(id);
  const card = $('v975RouteCard');
  if (!card) return {
    refreshLanguage() {}
  };
  const button = (id, text, extra = '') => `<button type="button" class="button" id="${id}" ${extra}>${k(text)}</button>`;
  card.insertAdjacentHTML('afterend',
    `<div class="lab-card" id="v975ChanceCard"><h3>${k('Chance to arrive')}</h3><p class="lab-note">${k('A thousand flights of the route above. The weather of each flight is one member of an ensemble forecast (one possible weather of the same model run); the battery capacity and the propulsion efficiency vary a little too. Load the forecast and calculate the route first.')}</p><div class="lab-form"><label>${k('Ensemble')}<select id="v975Ensemble">${ENSEMBLE_MODELS.map(([id, name]) => `<option value="${id}">${escape(name)}</option>`).join('')}</select></label></div>${button('v975ChanceRun', 'Calculate the chance', 'class="button button-primary"')}<output id="v975ChanceResult" class="result-ribbon" hidden></output><div id="v975ChanceVerdict"></div><canvas id="v975ChanceCanvas" class="lab-chart" hidden aria-label="${L('Charge at landing in the runs')}"></canvas><p class="lab-note v975-source" id="v975ChanceSource" hidden>${k('Ensembles: Open-Meteo Ensemble API (DWD ICON EPS, NOAA GEFS, ECMWF IFS ENS).')}</p></div>` +
    `<div class="lab-card" id="v975WindowCard"><h3>${k('Flight window')}</h3><p class="lab-note">${k('Every hour of the loaded forecast: the wind and the gusts at the flight height against the strongest wind this drone can hold in that hour’s air. Green hours keep 30% to spare on the gusts.')}</p>${button('v975WindowRun', 'Show the flight window', 'class="button button-primary"')}<output id="v975WindowResult" class="result-ribbon" hidden></output><canvas id="v975WindowCanvas" class="lab-chart" hidden aria-label="${L('Wind and gusts by the hour')}"></canvas></div>` +
    `<div class="lab-card" id="v975ModelsCard"><h3>${k('Forecast models side by side')}</h3><p class="lab-note">${k('The same place from three weather models. Where they disagree, the forecast is less certain: plan with the strongest of them.')}</p>${button('v975ModelsRun', 'Compare the models', 'class="button button-primary"')}<output id="v975ModelsResult" class="result-ribbon" hidden></output><canvas id="v975ModelsCanvas" class="lab-chart" hidden aria-label="${L('Wind at 10 m by model')}"></canvas><p class="lab-note v975-source" id="v975ModelsSource" hidden>${k('Models: ECMWF IFS 0.25°, NOAA GFS, DWD ICON through Open-Meteo; wind at 10 m.')}</p></div>`
  );
  const say = (id, text, tone) => {
    const el = $(id);
    el.innerHTML = text ? `<p class="mission-verdict"${tone ? ` data-tone="${tone}"` : ''}>${escape(text)}</p>` : '';
  };
  const failure = error => {
    if (error?.kind === 'network') return L('No connection to the weather service. Check the internet and try again.');
    if (error?.kind === 'http') return error.status === 429 ? L('The weather service is busy (too many requests). Try again in a minute.') :
      `${L('The weather service answered with an error')} (${error.status}).`;
    const code = String(error?.message || error);
    if (code === 'ensemble-empty' || code === 'ensemble-format') return L('The ensemble answer has no usable members for this hour.');
    if (code === 'weather-format') return L('The weather service answered in an unexpected format.');
    if (code === 'no-hour') return L('The forecast has no data for this hour.');
    console.warn(error);
    return code;
  };
  const forecastNow = () => forecastHooks.current?.();
  const clock = time => String(time).slice(11, 16);
  const day = time => String(time).slice(5, 10).split('-').reverse().join('.');

  // Wind at the flight height for every hour of the loaded forecast.
  function hours(now) {
    const data = now.data;
    return data.hourly.time.map((time, i) => {
      let surface;
      try {
        surface = weatherFromOpenMeteo(data, i);
      } catch (error) {
        // An hour with empty values is shown as a gap, not as calm.
        if (error?.message === 'weather-format') return {
          time,
          missing: true
        };
        throw error;
      }
      const lifted = liftToFlightHeight(surface, forecastProfile(data, i), now.height, now.terrain);
      const ratio = surface.values.windSpeed > 0.5 ? lifted.values.windSpeed / surface.values.windSpeed : 1;
      return {
        time,
        wind: lifted.values.windSpeed,
        gust: Math.max(lifted.values.windSpeed, surface.gust * ratio),
        temperature: lifted.values.temperature,
        pressureHpa: lifted.values.pressureHpa,
        altitude: lifted.values.altitude,
        ratio
      };
    });
  }

  // ---------- Flight window (plan medium 1) ----------
  $('v975WindowRun').addEventListener('click', () => {
    const now = forecastNow();
    const out = $('v975WindowResult');
    out.hidden = false;
    if (!now?.data) {
      out.textContent = L('Load the forecast first (weather settings, “Get the forecast”).');
      $('v975WindowCanvas').hidden = true;
      return;
    }
    let rows;
    try {
      rows = flightWindow(getParameters(), hours(now));
    } catch (error) {
      out.textContent = failure(error);
      return;
    }
    const known = rows.filter(r => !r.missing);
    if (!known.length) {
      out.textContent = L('The forecast has no data for these hours.');
      $('v975WindowCanvas').hidden = true;
      return;
    }
    // Only hours from now on count for the summary; the chart shows the whole forecast.
    const first = hourIndexFor(now.data, 0);
    const green = windows(rows.slice(first), 'green').map(([a, b]) => [a + first, b + first]);
    const span = ([a, b]) => a === b ? `${day(rows[a].time)} ${clock(rows[a].time)}` : day(rows[a].time) === day(rows[b].time) ?
      `${day(rows[a].time)} ${clock(rows[a].time)}–${clock(rows[b].time)}` : `${day(rows[a].time)} ${clock(rows[a].time)} – ${day(rows[b].time)} ${clock(rows[b].time)}`;
    const text = green.slice(0, 4).map(span);
    out.textContent = green.length ?
      `${L('Good hours')}: ${text.join(', ')}${green.length > 4 ? ' …' : ''} · ${L('limit of this drone')} ${fmt(Math.min(...known.map(r => r.limit)), 1)}…${fmt(Math.max(...known.map(r => r.limit)), 1)} ${L('m/s')}` :
      `${L('No hour with 30% to spare in the loaded forecast.')} ${rows.some(r => r.status === 'yellow') ? L('Some hours are within the limit, but with little to spare.') : ''}`;
    const bands = [];
    rows.forEach((r, i) => {
      if (r.status !== 'green') bands.push({
        x0: i - 0.5,
        x1: i + 0.5,
        color: r.status === 'red' ? 'rgba(240,95,90,.16)' : r.missing ? 'rgba(140,150,160,.16)' : 'rgba(255,209,102,.14)'
      });
    });
    const line = key => rows.flatMap((r, i) => r.missing ? [] : [{
      x: i,
      y: r[key]
    }]);
    $('v975WindowCanvas').hidden = false;
    drawLineChart($('v975WindowCanvas'), {
      source: L('Source: Open-Meteo forecast and the Drone Weather Lab model'),
      series: [{
        points: line('wind'),
        label: L('wind')
      }, {
        points: line('gust'),
        dashed: true,
        tone: 'warning',
        label: L('gusts')
      }, {
        points: line('limit'),
        tone: 'danger',
        label: L('limit')
      }],
      yMin: 0,
      bands,
      xLabel: L('hours of the forecast'),
      yLabel: `${L('wind')} · ${L('m/s')}`,
      xFormat: v => {
        const r = rows[Math.round(v)];
        return r ? clock(r.time) : '';
      },
      yFormat: v => fmt(v, 0),
      vLines: [{
        x: now.index,
        label: L('chosen hour')
      }]
    });
  });

  // ---------- Models side by side (plan medium 2) ----------
  let modelCache = null;
  $('v975ModelsRun').addEventListener('click', async () => {
    const now = forecastNow();
    const out = $('v975ModelsResult');
    out.hidden = false;
    if (!now) {
      out.textContent = L('Load the forecast first (weather settings, “Get the forecast”).');
      return;
    }
    $('v975ModelsRun').disabled = true;
    out.textContent = L('Loading the models…');
    try {
      const key = `${now.lat.toFixed(3)},${now.lon.toFixed(3)}`;
      if (modelCache?.key !== key || Date.now() - modelCache.at > 30 * 60e3) modelCache = {
        key,
        at: Date.now(),
        data: await fetchJson(modelsUrl(now.lat, now.lon))
      };
      const series = modelSeries(modelCache.data);
      if (!series.length) throw Error('weather-format');
      const times = modelCache.data.hourly.time;
      const target = now.data.hourly.time[now.index];
      let index = times.indexOf(target);
      if (index < 0) index = Math.min(times.length - 1, now.index);
      const at = series.map(s => ({
        name: s.name,
        wind: s.wind[index],
        gust: s.gust[index]
      })).filter(s => Number.isFinite(s.wind));
      if (!at.length) throw Error('no-hour');
      const winds = at.map(s => s.wind);
      out.textContent = `${clock(times[index])}: ` + at.map(s => `${s.name} ${fmt(s.wind, 1)}${Number.isFinite(s.gust) ? ` (${L('gusts')} ${fmt(s.gust, 1)})` : ''}`).join(' · ') +
        ` ${L('m/s')} · ${L('spread')} ${fmt(Math.max(...winds) - Math.min(...winds), 1)} ${L('m/s')}`;
      $('v975ModelsCanvas').hidden = false;
      $('v975ModelsSource').hidden = false;
      drawLineChart($('v975ModelsCanvas'), {
        source: L('Source: Open-Meteo (ECMWF IFS, NOAA GFS, DWD ICON)'),
        series: series.map((s, i) => ({
          points: s.wind.map((y, x) => ({
            x,
            y
          })).filter(p => Number.isFinite(p.y)),
          tone: ['accent', 'blue', 'warning'][i],
          label: s.name
        })),
        yMin: 0,
        xLabel: L('hours of the forecast'),
        yLabel: `${L('wind at 10 m')} · ${L('m/s')}`,
        xFormat: v => clock(times[Math.round(v)] || ''),
        yFormat: v => fmt(v, 0),
        vLines: [{
          x: index,
          label: L('chosen hour')
        }]
      });
    } catch (error) {
      out.textContent = failure(error);
    } finally {
      $('v975ModelsRun').disabled = false;
    }
  });

  // ---------- Chance to arrive (plan super-global 6) ----------
  const ensembleCache = new Map();
  $('v975ChanceRun').addEventListener('click', async () => {
    const now = forecastNow();
    const flight = route.current?.();
    const out = $('v975ChanceResult');
    out.hidden = false;
    say('v975ChanceVerdict', '');
    $('v975ChanceCanvas').hidden = true;
    if (!now?.data) {
      out.textContent = L('Load the forecast first (weather settings, “Get the forecast”).');
      return;
    }
    if (!flight) {
      out.textContent = L('Calculate the route above first.');
      return;
    }
    if (!(flight.startSoc - flight.soc > 0.5)) {
      out.textContent = L('The route is too short for a chance estimate.');
      return;
    }
    const model = $('v975Ensemble').value;
    $('v975ChanceRun').disabled = true;
    out.textContent = L('Loading the ensemble…');
    try {
      const key = `${model}|${now.lat.toFixed(3)},${now.lon.toFixed(3)}`;
      let cached = ensembleCache.get(key);
      if (!cached || Date.now() - cached.at > 30 * 60e3) {
        cached = {
          at: Date.now(),
          data: await fetchJson(ensembleUrl(now.lat, now.lon, model))
        };
        ensembleCache.set(key, cached);
      }
      const times = cached.data?.hourly?.time || [];
      const target = Date.parse(now.data.hourly.time[now.index] + 'Z');
      let index = 0,
        gap = Infinity;
      times.forEach((t, i) => {
        const d = Math.abs(Date.parse(t + 'Z') - target);
        if (d < gap) {
          gap = d;
          index = i;
        }
      });
      const members = ensembleAt(cached.data, index);
      const p = getParameters();
      const lift = Math.min(2.5, Math.max(0.7, hours(now)[now.index].ratio));
      const perPercent = flight.wh / (flight.startSoc - flight.soc);
      const budgetWh = (flight.startSoc - flight.reserve) * perPercent;
      const r = route.route();
      const table = routeTable(p, flight, {
        climbRate: r.climbRate,
        descentRate: r.descentRate
      });
      const hold = calculate({
        ...p,
        windSpeed: 0
      }).maxWind;
      const result = causes(table, members, {
        lift,
        budgetWh,
        maxHold: hold,
        runs: 1000
      });
      const base = result.base;
      const name = ENSEMBLE_MODELS.find(m => m[0] === model)?.[1] || model;
      out.textContent = `${L('Chance to come back with the reserve')}: ${fmt(base.chance * 100, 0)}% · ${L('flights')}: 1000 · ${L('weather members')} ${name}: ${members.length} · ${day(times[index])} ${clock(times[index])}`;
      const lines = [];
      if (!flight.ok) lines.push(['danger', L('Even in the main forecast this route stops (see above). The runs below use the whole route as planned.')]);
      if (base.wind > 0) lines.push(['danger', `${fmt(base.wind * 100, 0)}% ${L('of the flights: the wind on some leg is stronger than the drone can fly.')}`]);
      if (base.energy > 0) lines.push(['warning', `${fmt(base.energy * 100, 0)}% ${L('of the flights: the charge runs below the reserve.')}`]);
      if (base.gustOver > 0) lines.push(['warning', `${fmt(base.gustOver * 100, 0)}% ${L('of the flights have gusts stronger than the drone can hold; they push it off the track for a moment.')}`]);
      const toSoc = spare => flight.reserve + spare * (flight.startSoc - flight.reserve);
      if (base.spare.p50 > -1) lines.push(['', `${L('Charge at landing')}: ` + L('in 9 of 10 flights between {a}% and {b}%, typically {c}%.')
        .replace('{a}', fmt(Math.max(0, toSoc(base.spare.p5)), 0)).replace('{b}', fmt(toSoc(base.spare.p95), 0)).replace('{c}', fmt(toSoc(base.spare.p50), 0))]);
      const names = {
        wind: L('the spread of the wind'),
        capacity: L('the spread of the battery capacity'),
        efficiency: L('the spread of the propulsion efficiency')
      };
      const top = result.ranked[0];
      if (base.chance < 0.05 && base.wind >= 0.5) lines.push(['', L('What hurts most: the wind itself. On some leg it is stronger than the drone can fly in almost every weather member: lower the ground speed against the wind or pick another hour.')]);
      else if (base.chance < 0.05 && base.energy >= 0.5) lines.push(['', L('What hurts most: the energy. The route needs more than the charge above the reserve in almost every run: shorten it, lighten the payload or take a bigger battery.')]);
      else if (top && top.gain > 0.005) lines.push(['', `${L('What hurts most')}: ${names[top.name]}. ${L('Without it the chance would be')} ${fmt((base.chance + top.gain) * 100, 0)}%.`]);
      else if (base.chance < 1) lines.push(['', L('No single cause stands out: the losses come from several at once.')]);
      lines.push(['', L('The wind of each member is lifted to the flight height like the main forecast. Gusts are not added to the energy.')]);
      $('v975ChanceVerdict').innerHTML = lines.map(([tone, text]) => `<p class="mission-verdict"${tone ? ` data-tone="${tone}"` : ''}>${escape(text)}</p>`).join('');
      // Landing charge of the runs, as a share of flights per 5% band.
      const bins = new Map();
      for (const o of base.outcomes)
        if (o.reason !== 'wind') {
          const soc = Math.max(-20, Math.min(100, toSoc(o.spare)));
          const b = Math.floor(soc / 5) * 5;
          bins.set(b, (bins.get(b) || 0) + 1);
        }
      const keys = [...bins.keys()].sort((a, b) => a - b);
      $('v975ChanceSource').hidden = false;
      // No histogram when no run reached the landing.
      $('v975ChanceCanvas').hidden = !keys.length;
      if (keys.length) drawLineChart($('v975ChanceCanvas'), {
        source: L('Source: Open-Meteo ensembles and the Drone Weather Lab model'),
        series: [{
          points: keys.map(b => ({
            x: b + 2.5,
            y: bins.get(b) / base.runs * 100,
            dot: true
          }))
        }],
        yMin: 0,
        xLabel: `${L('charge at landing')} · %`,
        yLabel: `${L('flights')} · %`,
        xFormat: v => fmt(v, 0),
        yFormat: v => fmt(v, 0),
        vLines: [{
          x: flight.reserve,
          label: `${L('reserve')} ${fmt(flight.reserve, 0)}%`
        }]
      });
    } catch (error) {
      out.textContent = failure(error);
    } finally {
      $('v975ChanceRun').disabled = false;
    }
  });
  return {
    refreshLanguage() {}
  };
}
