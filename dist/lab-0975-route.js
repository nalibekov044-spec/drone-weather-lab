// 0.9.7.5 (plan 0.98.0): the route on the map in the flight plan tab, the best speed and one sharp gust.
import {
  cleanWaypoint,
  samplesAlong,
  flyRoute,
  parseGpx,
  routeLength,
  localXY,
  fromXY,
  speedSweep,
  groundEffect,
  hoverInflow,
  distanceM,
  ROUTE_LIMITS
} from './route.js';
import {
  gustResponse
} from './gust.js';
import {
  gridAround,
  elevationUrls,
  assembleHeights,
  shadeRelief,
  heightAt
} from './terrain.js';
import {
  forecastHooks,
  weatherPlaces
} from './lab-095.js';
import {
  fetchJson
} from './errors.js';
import {
  drawLineChart
} from './lab-chart.js';
import {
  calculate
} from './physics.js';

const STORE = 'dwl-route',
  HEIGHTS = 'dwl-route-heights',
  RELIEF = 'dwl-route-relief';
const SPANS = [2000, 5000, 10000, 20000, 40000];

export function installRoute(api, h) {
  const {
    L,
    k,
    fmt,
    escape,
    toast
  } = h;
  const {
    getParameters
  } = api;
  const $ = id => document.getElementById(id);
  const view = $('missionView');
  if (!view) return {
    refreshLanguage() {},
    current: () => null
  };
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
  const button = (id, text, extra = '') => `<button type="button" class="button" id="${id}" ${extra}>${k(text)}</button>`;
  const field = (id, label, value, min, max, step) =>
    `<label>${k(label)}<input id="${id}" type="number" value="${value}" min="${min}" max="${max}" step="${step}"></label>`;

  const header = view.querySelector('.lab-heading');
  header.insertAdjacentHTML('afterend',
    `<div class="lab-card v975-route" id="v975RouteCard"><h3>${k('Route on the map')}</h3><p class="lab-note">${k('Click the map to add points, drag a point to move it. The first point is the take-off. The wind comes from the settings, so load the forecast first for a real day. Heights along the route come from the 90 m terrain model.')}</p>` +
    `<div class="v975-map-wrap"><canvas id="v975Map" width="640" height="480" aria-label="${L('Route map')}"></canvas><div class="v975-map-tools"><label>${k('Map width')}<select id="v975Span">${SPANS.map(s => `<option value="${s}">${fmt(s / 1000, 0)} ${L('km')}</option>`).join('')}</select></label>${button('v975Center', 'Centre on the forecast place')}${button('v975Relief', 'Load the relief')}${button('v975Back', 'Return to the start')}${button('v975Clear', 'Clear the route')}<label class="button v975-file">${k('Open GPX')}<input type="file" id="v975Gpx" accept=".gpx,application/gpx+xml" hidden></label></div></div>` +
    `<p class="control-hint" id="v975MapStatus"></p>` +
    `<div class="lab-form">${field('v975Agl', 'New points · height above ground · m', 40, 2, 500, 5)}${field('v975Speed', 'New points · ground speed · m/s', 8, 0.5, 40, 0.5)}${field('v975Climb', 'Climb rate · m/s', 3, 0.3, 15, 0.1)}${field('v975Descent', 'Descent rate · m/s', 1.5, 0.3, 10, 0.1)}<label>${k('Altitude')}<select id="v975Mode"><option value="terrain">${L('Keep the height above the ground')}</option><option value="straight">${L('Straight line between the points')}</option></select></label></div>` +
    `<div id="v975Points" class="v975-points"></div><div class="lab-actions">${button('v975Run', 'Calculate the route', 'class="button button-primary"')}${button('v975Csv', 'Export route CSV')}</div>` +
    `<output id="v975Result" class="result-ribbon" hidden></output><div id="v975Verdict"></div><canvas id="v975Profile" class="lab-chart" hidden aria-label="${L('Height profile of the route')}"></canvas><canvas id="v975Charge" class="lab-chart" hidden aria-label="${L('Charge along the route')}"></canvas><div id="v975Table"></div></div>`
  );
  const lastCard = view.querySelector('.lab-card:last-of-type');
  lastCard.insertAdjacentHTML('afterend',
    `<div class="lab-card" id="v975SpeedCard"><h3>${k('Best speed')}</h3><p class="lab-note">${k('For the longest time in the air the drone flies at the airspeed that needs the least power; for the longest distance, at the airspeed with the least energy per kilometre over the ground, so the wind along the course matters. Altitude, payload and wind come from the settings.')}</p>${button('v975SpeedRun', 'Find the best speed', 'class="button button-primary"')}<output id="v975SpeedResult" class="result-ribbon" hidden></output><canvas id="v975SpeedCanvas" class="lab-chart" hidden aria-label="${L('Power against airspeed')}"></canvas><div id="v975SpeedTable"></div><p class="lab-note" id="v975Ground"></p></div>` +
    `<div class="lab-card" id="v975GustCard"><h3>${k('One sharp gust')}</h3><p class="lab-note">${k('A single gust on top of the mean wind of the settings, rising and falling as 1 − cos. The drone is held by the same position controller as in the 3D scene.')}</p><div class="lab-form">${field('v975GustSpeed', 'Gust · m/s', 6, 0.5, 30, 0.5)}<label>${k('Direction of the gust')}<select id="v975GustAngle"><option value="0">${L('Along the wind')}</option><option value="90">${L('Across the wind')}</option><option value="180">${L('Against the wind')}</option></select></label>${field('v975GustRise', 'Rise time · s', 0.6, 0.1, 5, 0.1)}${field('v975GustHold', 'Holds for · s', 1, 0, 10, 0.5)}</div>${button('v975GustRun', 'Test the gust', 'class="button button-primary"')}<output id="v975GustResult" class="result-ribbon" hidden></output><p id="v975GustVerdict" class="mission-verdict" hidden></p><canvas id="v975GustCanvas" class="lab-chart" hidden aria-label="${L('Drift after the gust')}"></canvas></div>`
  );

  // ---------- State ----------
  const stored = read(STORE, {});
  let points = Array.isArray(stored.points) ? stored.points.flatMap(w => {
    try {
      return [cleanWaypoint(w)];
    } catch {
      return [];
    }
  }) : [];
  let center = stored.center && Math.abs(stored.center.lat) <= 89 ? stored.center : null;
  let span = SPANS.includes(stored.span) ? stored.span : 5000;
  let icingSource = () => null;
  let relief = null,
    flight = null,
    drag = -1,
    selected = -1,
    busy = false;
  for (const [id, key] of [
      ['v975Climb', 'climbRate'],
      ['v975Descent', 'descentRate']
    ])
    if (Number.isFinite(stored[key])) $(id).value = stored[key];
  if (stored.mode === 'straight') $('v975Mode').value = 'straight';
  $('v975Span').value = String(span);
  try {
    const r = JSON.parse(localStorage.getItem(RELIEF));
    if (Array.isArray(r?.heights) && Number.isInteger(r.n) && r.n >= 3 && r.heights.length === r.n * r.n && r.heights.every(Number.isFinite) &&
      r.spacing > 0 && Number.isFinite(r.lat) && Number.isFinite(r.lon)) relief = {
      ...r,
      heights: Float64Array.from(r.heights)
    };
  } catch {}

  const place = () => {
    const now = forecastHooks.current?.();
    if (now && Number.isFinite(now.lat)) return {
      lat: now.lat,
      lon: now.lon
    };
    const [, , lat, lon] = weatherPlaces[0];
    return {
      lat,
      lon
    };
  };
  if (!center) center = points[0] ? {
    lat: points[0].lat,
    lon: points[0].lon
  } : place();
  const persist = () => save(STORE, {
    points,
    center,
    span,
    climbRate: Number($('v975Climb').value),
    descentRate: Number($('v975Descent').value),
    mode: $('v975Mode').value
  });
  const defaults = () => {
    const p = getParameters();
    return {
      agl: Number($('v975Agl').value) || 40,
      speed: Number($('v975Speed').value) || 8,
      payload: p.payload
    };
  };
  const stale = () => {
    flight = null;
    $('v975Result').hidden = true;
    $('v975Verdict').innerHTML = points.length >= 2 ? `<p class="mission-verdict">${escape(L('Recalculate after changes'))}</p>` : '';
    $('v975Profile').hidden = $('v975Charge').hidden = true;
    $('v975Table').innerHTML = '';
  };

  // ---------- Map ----------
  const canvas = $('v975Map');
  const scale = () => canvas.width / span;
  const toPixel = p => {
    const xy = localXY(center, p);
    return [canvas.width / 2 + xy.x * scale(), canvas.height / 2 - xy.y * scale()];
  };
  const fromPixel = (px, py) => fromXY(center, (px - canvas.width / 2) / scale(), (canvas.height / 2 - py) / scale());
  const colors = () => {
    const css = getComputedStyle(document.documentElement);
    const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    return {
      bg: v('--plot-bg', v('--bg', '#0b1412')),
      line: v('--line', '#2a3a36'),
      text: v('--text', '#e8f2ee'),
      muted: v('--muted', '#8aa29b'),
      accent: v('--accent', '#75f3c8'),
      warning: v('--warning', '#ffd166'),
      danger: v('--danger', '#ff6b6b'),
      blue: v('--blue', '#6d8dff')
    };
  };
  let reliefImage = null;
  const reliefFits = () => relief && Math.abs(relief.lat - center.lat) < 1e-6 && Math.abs(relief.lon - center.lon) <
    1e-6 && relief.span === span;

  function drawMap() {
    const ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    const c = colors(),
      W = canvas.width,
      H = canvas.height;
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, W, H);
    if (reliefFits()) {
      if (!reliefImage) {
        let lo = Infinity,
          hi = -Infinity;
        for (const z of relief.heights) {
          lo = Math.min(lo, z);
          hi = Math.max(hi, z);
        }
        reliefImage = {
          image: shadeRelief(relief, W, H, span / 2 * Math.min(W, H) / W, lo, hi, ctx),
          lo,
          hi
        };
      }
      ctx.putImageData(reliefImage.image, 0, 0);
    } else {
      // A plain grid every kilometre (or 5 km on wide maps) until the relief is loaded.
      const stepM = span > 15000 ? 5000 : span > 3000 ? 1000 : 500;
      ctx.strokeStyle = c.line;
      ctx.lineWidth = 1;
      const half = span / 2;
      for (let m = -Math.ceil(half / stepM) * stepM; m <= half; m += stepM) {
        const px = W / 2 + m * scale(),
          py = H / 2 - m * scale();
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, H);
        ctx.moveTo(0, py);
        ctx.lineTo(W, py);
        ctx.stroke();
      }
    }
    // Scale bar and north arrow.
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = c.text;
    ctx.strokeStyle = c.text;
    const bar = span / 5;
    ctx.beginPath();
    ctx.moveTo(14, H - 16);
    ctx.lineTo(14 + bar * scale(), H - 16);
    ctx.stroke();
    ctx.fillText(`${fmt(bar >= 1000 ? bar / 1000 : bar, bar >= 1000 ? 1 : 0)} ${L(bar >= 1000 ? 'km' : 'm')}`, 14, H - 22);
    ctx.fillText('N ↑', W - 34, 18);
    // Wind arrow (where the wind blows to).
    const p = getParameters();
    if (p.windSpeed > 0.2) {
      const a = (p.windDirection + 180) * Math.PI / 180,
        cx = W - 40,
        cy = 54,
        len = 22;
      ctx.strokeStyle = c.blue;
      ctx.fillStyle = c.blue;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx - Math.sin(a) * len, cy + Math.cos(a) * len);
      ctx.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + Math.sin(a) * len, cy - Math.cos(a) * len, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText(`${fmt(p.windSpeed, 1)} ${L('m/s')}`, cx - 26, cy + 38);
    }
    // Route: flown part solid, the rest dashed; the point of no return and the stop are marked.
    if (points.length) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.accent;
      ctx.setLineDash([]);
      ctx.beginPath();
      points.forEach((w, i) => {
        const [x, y] = toPixel(w);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      if (flight && !flight.ok) ctx.setLineDash([6, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (flight && !flight.ok && flight.stopped) {
        const s = flight.samples.find(x => x.s >= flight.stopped.s) || flight.samples.at(-1);
        const [x, y] = toPixel(s);
        ctx.fillStyle = c.danger;
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fill();
      }
      if (flight?.noReturn && !flight.noReturn.everywhere && flight.noReturn.index >= 0) {
        const [x, y] = toPixel(flight.noReturn);
        ctx.strokeStyle = c.warning;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x - 7, y - 7);
        ctx.lineTo(x + 7, y + 7);
        ctx.moveTo(x + 7, y - 7);
        ctx.lineTo(x - 7, y + 7);
        ctx.stroke();
      }
      points.forEach((w, i) => {
        const [x, y] = toPixel(w);
        ctx.fillStyle = i === selected ? c.warning : i === 0 ? c.accent : c.text;
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 8 : 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = c.bg;
        ctx.font = 'bold 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i + 1), x, y + 0.5);
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
      });
    }
    $('v975MapStatus').textContent = points.length ?
      `${L('points')}: ${points.length} · ${fmt(routeLength(points) / 1000, 2)} ${L('km')}` + (reliefFits() ?
        ` · ${L('heights')} ${fmt(reliefImage?.lo ?? 0, 0)}…${fmt(reliefImage?.hi ?? 0, 0)} ${L('m')}` : '') :
      L('Click the map to put the take-off point.');
  }

  const nearest = (px, py) => {
    let best = -1,
      gap = 14;
    points.forEach((w, i) => {
      const [x, y] = toPixel(w);
      const d = Math.hypot(x - px, y - py);
      if (d < gap) {
        gap = d;
        best = i;
      }
    });
    return best;
  };
  const eventPoint = event => {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box
      .height
    ];
  };
  canvas.addEventListener('pointerdown', event => {
    const [px, py] = eventPoint(event);
    const hit = nearest(px, py);
    if (hit >= 0) {
      drag = hit;
      selected = hit;
      canvas.setPointerCapture?.(event.pointerId);
    } else if (points.length < ROUTE_LIMITS.points) {
      try {
        const next = cleanWaypoint({
          ...fromPixel(px, py),
          ...defaults()
        });
        const candidate = [...points, next];
        if (routeLength(candidate) > ROUTE_LIMITS.lengthM) throw Error('route-long');
        points = candidate;
        selected = points.length - 1;
      } catch (error) {
        toast(message(error));
      }
      persist();
      renderPoints();
      stale();
    } else toast(message(Error('route-many')));
    drawMap();
  });
  canvas.addEventListener('pointermove', event => {
    if (drag < 0) return;
    const [px, py] = eventPoint(event);
    const moved = fromPixel(Math.max(0, Math.min(canvas.width, px)), Math.max(0, Math.min(canvas.height, py)));
    points[drag] = {
      ...points[drag],
      ...moved
    };
    drawMap();
  });
  const endDrag = () => {
    if (drag < 0) return;
    drag = -1;
    persist();
    renderPoints();
    stale();
    drawMap();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // ---------- Point list ----------
  function renderPoints() {
    if (!points.length) {
      $('v975Points').innerHTML = '';
      return;
    }
    const head = ['Point', 'Height above ground · m', 'Ground speed · m/s', 'Hover · s', 'Payload · kg', ''];
    $('v975Points').innerHTML =
      `<div class="v975-point-head">${head.map(t => `<span>${t ? k(t) : ''}</span>`).join('')}</div>` +
      points.map((w, i) =>
        `<div class="v975-point" data-index="${i}"><span class="v975-point-name">${i === 0 ? escape(L('Start')) : i === points.length - 1 ? `${i + 1} · ${escape(L('landing'))}` : i + 1}</span>` +
        [
          ['agl', 2, 500, 1],
          ['speed', 0.5, 40, 0.5],
          ['hover', 0, 3600, 5],
          ['payload', 0, 200, 0.1]
        ].map(([f, min, max, step]) =>
          `<input type="number" data-field="${f}" value="${w[f]}" min="${min}" max="${max}" step="${step}" aria-label="${escape(L(head[['agl', 'speed', 'hover', 'payload'].indexOf(f) + 1]))} · ${i + 1}"${i === points.length - 1 && (f === 'speed') ? ' disabled' : ''}>`
        ).join('') +
        `<button type="button" class="button" data-remove="${i}" aria-label="${escape(L('Remove'))} ${i + 1}">×</button></div>`
      ).join('');
  }
  $('v975Points').addEventListener('input', event => {
    const row = event.target.closest?.('.v975-point'),
      f = event.target.dataset?.field;
    if (!row || !f) return;
    const i = Number(row.dataset.index);
    const value = Number(event.target.value);
    if (!Number.isFinite(value)) return;
    try {
      points[i] = cleanWaypoint({
        ...points[i],
        [f]: value
      });
    } catch {}
    persist();
    stale();
  });
  $('v975Points').addEventListener('click', event => {
    const remove = event.target.closest?.('[data-remove]');
    if (!remove) return;
    points.splice(Number(remove.dataset.remove), 1);
    selected = -1;
    persist();
    renderPoints();
    stale();
    drawMap();
  });

  // ---------- Tools ----------
  $('v975Span').addEventListener('change', () => {
    span = Number($('v975Span').value);
    reliefImage = null;
    persist();
    drawMap();
  });
  $('v975Center').addEventListener('click', () => {
    center = place();
    reliefImage = null;
    persist();
    drawMap();
  });
  $('v975Clear').addEventListener('click', () => {
    points = [];
    selected = -1;
    persist();
    renderPoints();
    stale();
    drawMap();
  });
  $('v975Back').addEventListener('click', () => {
    if (!points.length) return;
    const last = points.at(-1);
    if (distanceM(last, points[0]) < 1) return;
    try {
      const candidate = [...points, cleanWaypoint({
        ...points[0],
        hover: 0,
        payload: last.payload
      })];
      if (candidate.length > ROUTE_LIMITS.points || routeLength(candidate) > ROUTE_LIMITS.lengthM) throw Error(
        candidate.length > ROUTE_LIMITS.points ? 'route-many' : 'route-long');
      points = candidate;
    } catch (error) {
      toast(message(error));
    }
    persist();
    renderPoints();
    stale();
    drawMap();
  });
  for (const id of ['v975Climb', 'v975Descent', 'v975Mode']) $(id).addEventListener('change', () => {
    persist();
    stale();
  });
  $('v975Gpx').addEventListener('change', async () => {
    const file = $('v975Gpx').files?.[0];
    $('v975Gpx').value = '';
    if (!file) return;
    try {
      if (file.size > 20e6) throw Error('route-gpx');
      const found = parseGpx(await file.text());
      const d = defaults();
      points = found.map(w => cleanWaypoint({
        ...w,
        ...d
      }));
      if (routeLength(points) > ROUTE_LIMITS.lengthM) throw Error('route-long');
      center = {
        lat: points[0].lat,
        lon: points[0].lon
      };
      const far = Math.max(...points.map(w => {
        const xy = localXY(center, w);
        return Math.max(Math.abs(xy.x), Math.abs(xy.y));
      }));
      span = SPANS.find(s => s / 2 > far * 1.1) || SPANS.at(-1);
      $('v975Span').value = String(span);
      reliefImage = null;
      toast(`${L('Route loaded')} · ${L('points')}: ${points.length}`);
    } catch (error) {
      toast(message(error));
    }
    persist();
    renderPoints();
    stale();
    drawMap();
  });

  // ---------- Heights ----------
  const failure = error => {
    if (error?.kind === 'network') return L('Could not load the terrain. Check the internet connection and try again.');
    if (error?.kind === 'http') return error.status === 429 ? L('The height service is busy (too many requests). Try again in a minute.') :
      `${L('The height service answered with an error')} (${error.status}).`;
    return `${L('The height data could not be used')}: ${message(error)}`;
  };
  async function heightsFor(list) {
    const answers = [];
    const urls = elevationUrls(list.map(s => [s.lat, s.lon]));
    // A few requests at a time: Open-Meteo allows 600 a minute, but a burst is not polite.
    for (let i = 0; i < urls.length; i += 4) answers.push(...await Promise.all(urls.slice(i, i + 4).map(fetchJson)));
    const heights = answers.flatMap(a => {
      if (!a || !Array.isArray(a.elevation)) throw Error('terrain-format');
      return a.elevation;
    });
    if (heights.length !== list.length || heights.some(z => typeof z !== 'number' || !Number.isFinite(z) || Math.abs(
        z) > 9000)) throw Error('terrain-format');
    return heights;
  }
  $('v975Relief').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    $('v975MapStatus').textContent = L('Loading the terrain…');
    try {
      const base = gridAround(center.lat, center.lon, 31, span);
      const answers = [];
      const urls = elevationUrls(base.points);
      for (let i = 0; i < urls.length; i += 4) answers.push(...await Promise.all(urls.slice(i, i + 4).map(fetchJson)));
      relief = {
        lat: center.lat,
        lon: center.lon,
        n: base.n,
        spacing: base.spacing,
        span,
        heights: assembleHeights(answers, base.n)
      };
      reliefImage = null;
      save(RELIEF, {
        ...relief,
        heights: [...relief.heights]
      });
    } catch (error) {
      toast(failure(error));
    } finally {
      busy = false;
      drawMap();
    }
  });

  // ---------- Calculation ----------
  const message = error => {
    const code = String(error?.message || error);
    const text = {
      'route-short': 'Put at least two points on the map.',
      'route-many': 'The route can have up to 40 points.',
      'route-long': 'The route can be up to 60 km long.',
      'route-point': 'A point lies outside the map of the Earth.',
      'route-gpx': 'No route, track or waypoints found in this GPX file.',
      'route-terrain': 'The heights along the route do not fit the route.',
      'terrain-format': 'The height service answered in an unexpected format.'
    } [code];
    return text ? L(text) : code;
  };
  const route = () => ({
    points,
    climbRate: Number($('v975Climb').value),
    descentRate: Number($('v975Descent').value),
    mode: $('v975Mode').value
  });
  const heightKey = list => list.map(s => `${s.lat.toFixed(5)},${s.lon.toFixed(5)}`).join(';');

  $('v975Run').addEventListener('click', async () => {
    if (busy) return;
    if (points.length < 2) {
      $('v975Verdict').innerHTML = `<p class="mission-verdict" data-tone="danger">${escape(message(Error('route-short')))}</p>`;
      return;
    }
    busy = true;
    $('v975Run').disabled = true;
    let note = '';
    try {
      const samples = samplesAlong(points);
      const key = heightKey(samples);
      const cached = read(HEIGHTS, null);
      let ground = cached?.key === key ? cached.heights : null;
      if (!ground) {
        $('v975Verdict').innerHTML = `<p class="mission-verdict">${escape(L('Loading the heights along the route…'))}</p>`;
        try {
          ground = await heightsFor(samples);
          save(HEIGHTS, {
            key,
            heights: ground
          });
        } catch (error) {
          ground = null;
          note = `${failure(error)} ${L('The ground is taken as flat, at the altitude of the settings.')}`;
        }
      }
      const p = getParameters();
      const t0 = performance.now();
      flight = flyRoute(p, route(), ground, {
        icing: icingSource()
      });
      flight.note = note;
      flight.ms = performance.now() - t0;
      flight.flat = !ground;
      renderFlight(p);
    } catch (error) {
      flight = null;
      $('v975Verdict').innerHTML = `<p class="mission-verdict" data-tone="danger">${escape(message(error))}</p>`;
      if (!/^route-|^terrain-/.test(String(error?.message))) console.warn(error);
    } finally {
      busy = false;
      $('v975Run').disabled = false;
      drawMap();
    }
  });

  const minutes = s => `${fmt(s / 60, 1)} ${L('min')}`;
  const km = m => `${fmt(m / 1000, 2)} ${L('km')}`;
  const stopText = (st, f) => {
    const where = `${km(st.s)} ${L('from the start')}`;
    if (st.code === 'airspeed') return `${L('Leg')} ${st.leg + 1}: ${L('in this wind the drone would need an airspeed of')} ${fmt(st.air, 1)} ${L('m/s')}, ${L('its limit here is')} ${fmt(st.maxAir, 1)} ${L('m/s')}. ${st.maxGround > 0.5 ? `${L('Lower the ground speed of this leg to')} ${fmt(Math.floor(st.maxGround * 2) / 2, 1)} ${L('m/s')} ${L('or less')}.` : L('Against this wind the drone cannot make headway on this course.')}`;
    if (st.code === 'climb-power') return `${L('The motors cannot give the power for this climb')} (${where}). ${L('Lower the climb rate or the payload.')}`;
    if (st.code === 'terrain') return `${L('The straight line between the points cuts into the slope')} ${where}. ${L('Raise the points or keep the height above the ground.')}`;
    if (st.code === 'battery') return `${L('The battery runs out')} ${where}.`;
    if (st.code === 'ice') return `${L('Ice')}: ${L('after')} ${fmt(st.minutes, 1)} ${L('min')} ${L('the blades have lost')} ${fmt(st.loss * 100, 0)}% ${L('of their thrust coefficient and the drone can no longer hold this flight')} (${where}).`;
    return `${L('The drone cannot hold this flight')} ${where} (${L('thrust, tilt or battery limit')}).`;
  };

  function renderFlight(p) {
    const f = flight;
    const landing = f.phases.find(x => x.name === 'landing');
    $('v975Result').hidden = false;
    $('v975Result').textContent = (f.ok ? km(f.distance) : `${L('stopped after')} ${km(f.stopped.s)} ${L('of')} ${km(f.distance)}`) +
      ` · ${minutes(f.seconds)} · ${fmt(f.wh, 1)} ${L('Wh')} · ${L('charge')} ${fmt(f.startSoc, 0)}% → ${fmt(f.soc, 1)}%`;
    const lines = [];
    if (f.ok) lines.push([landing && f.soc >= f.reserve ? 'ok' : 'warning', f.soc >= f.reserve ?
      `${L('The route can be flown: it lands with')} ${fmt(f.soc, 1)}% (${L('reserve')} ${fmt(f.reserve, 0)}%).` :
      `${L('The route lands below the reserve')}: ${fmt(f.soc, 1)}% ${L('instead of')} ${fmt(f.reserve, 0)}%.`
    ]);
    else lines.push(['danger', stopText(f.stopped, f)]);
    const nr = f.noReturn;
    if (nr && nr.index >= 0) lines.push(nr.everywhere ? ['ok', L('Turning back works from every point of the way out.')] : [
      'warning',
      `${L('Point of no return')}: ${km(nr.s)} ${L('from the start (yellow cross on the map). Past it, turning back no longer brings the drone home with the reserve.')}`
    ]);
    else if (nr) lines.push(['danger', L('Even turning back right after the take-off does not keep the reserve.')]);
    for (const w of f.warnings) {
      if (w.code === 'slowed') lines.push(['warning', `${L('Leg')} ${w.leg + 1}: ${L('the slope is steeper than the climb or descent rate allows, so the drone slows down there.')}`]);
      if (w.code === 'vrs-leg') lines.push(['warning', `${L('Leg')} ${w.leg + 1}: ${L('a steep slow descent, close to the vortex ring state.')}`]);
      if (w.code === 'vrs-landing') lines.push(['warning', `${L('Landing: a vertical descent at this rate is in the vortex ring band. Descend slower than')} ${fmt(w.safe, 1)} ${L('m/s')} ${L('or with some forward speed.')}`]);
      if (w.code === 'clearance') lines.push(['warning', `${L('Leg')} ${w.leg + 1}: ${L('only')} ${fmt(Math.max(0, w.clearance), 0)} ${L('m')} ${L('above the ground at the lowest point.')}`]);
    }
    if (f.icing) lines.push(['warning', `${L('Ice and snow are counted (rough)')}: ${L('at the landing the blades have lost')} ${fmt(f.iceLoss * 100, 0)}% ${L('of their thrust coefficient')}` + (f.snowMass > 0 ? `, ${L('snow on the frame')} ${fmt(f.snowMass * 1000, 0)} ${L('g')}` : '') + `. ${L('The point of no return does not count the ice that grows on the way back.')}`]);
    if (f.flat) lines.push(['warning', f.note]);
    else if (f.note) lines.push(['warning', f.note]);
    if (p.rotorModel !== 'bemt') lines.push(['', L('With constant propeller coefficients forward flight gives no extra lift, so legs at moderate airspeed come out a little too costly. The blade element model (beta, in the propeller settings) shows the dip.')]);
    lines.push(['', L('Wind: the same speed and direction on the whole route, from the settings. Terrain speed-up over crests is not added here.')]);
    $('v975Verdict').innerHTML = lines.map(([tone, text]) => `<p class="mission-verdict"${tone ? ` data-tone="${tone}"` : ''}>${escape(text)}</p>`).join('');
    // Table of the parts of the flight.
    const names = {
      takeoff: L('take-off'),
      hover: L('hover'),
      leg: L('leg'),
      landing: L('landing')
    };
    const rows = f.phases.map(x => [`${names[x.name]}${x.name === 'leg' ? ` ${x.leg + 1}→${x.leg + 2}` : x.name === 'hover' ? ` ${x.leg + 1}` : ''}`,
      x.distance ? km(x.distance) : '—', minutes(x.seconds), x.name === 'leg' && x.airMax ? `${fmt(x.airMin, 1)}…${fmt(x.airMax, 1)}` : '—',
      x.name === 'leg' ? `+${fmt(x.climbUp, 0)} / −${fmt(x.climbDown, 0)}` : '—', fmt(x.wh, 1), fmt(x.peak || 0, 0), fmt(x.soc, 1)
    ]);
    $('v975Table').innerHTML = table(['Part', 'Distance', 'Time', 'Airspeed · m/s', 'Climb / descent · m', 'Energy · Wh', 'Peak power · W', 'Charge after · %'], rows);
    // Height profile and charge along the route.
    const kmOf = s => s / 1000;
    const terrain = f.samples.map((s, i) => ({
      x: kmOf(s.s),
      y: f.heights[i]
    }));
    const path = f.samples.map((s, i) => ({
      x: kmOf(s.s),
      y: f.alts[i]
    }));
    const marks = [];
    if (nr && !nr.everywhere && nr.index >= 0) marks.push({
      x: kmOf(nr.s),
      label: L('no return')
    });
    if (!f.ok && f.stopped) marks.push({
      x: kmOf(f.stopped.s),
      label: L('stop')
    });
    $('v975Profile').hidden = false;
    drawLineChart($('v975Profile'), {
      source: f.flat ? L('Source: flat ground (no heights) and the Drone Weather Lab model') : L('Source: Copernicus DEM GLO-90 heights through Open-Meteo and the Drone Weather Lab model'),
      series: [{
        points: terrain,
        tone: 'muted',
        label: L('ground')
      }, {
        points: path,
        label: L('flight')
      }],
      xLabel: `${L('distance')} · ${L('km')}`,
      yLabel: `${L('altitude')} · ${L('m')}`,
      xFormat: v => fmt(v, 1),
      yFormat: v => fmt(v, 0),
      vLines: marks
    });
    const legs = f.track.filter(r => r.phase !== 'ground');
    $('v975Charge').hidden = false;
    drawLineChart($('v975Charge'), {
      series: [{
        points: legs.map(r => ({
          x: kmOf(r.s),
          y: r.soc
        }))
      }],
      yMin: 0,
      yMax: 100,
      xLabel: `${L('distance')} · ${L('km')}`,
      yLabel: `${L('charge')} · %`,
      xFormat: v => fmt(v, 1),
      yFormat: v => fmt(v, 0),
      hLines: [{
        y: f.reserve,
        label: `${L('reserve')} ${fmt(f.reserve, 0)}%`,
        align: 'left'
      }],
      vLines: marks
    });
  }

  function table(head, rows) {
    return `<div class="table-scroll"><table class="lab-table"><thead><tr>${head.map(t => `<th>${k(t)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  $('v975Csv').addEventListener('click', () => {
    if (!flight) {
      toast(L('Calculate the route first.'));
      return;
    }
    const lines = [
      ['distance_m', 'time_s', 'altitude_m', 'ground_m', 'charge_percent', 'power_W', 'part']
    ].concat(flight.track.map(r => [r.s.toFixed(1), r.t.toFixed(1), r.alt.toFixed(1), r.ground.toFixed(1), r.soc.toFixed(2), r.power.toFixed(1), r.phase]));
    const blob = new Blob([lines.map(r => r.join(',')).join('\n')], {
      type: 'text/csv'
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'drone-weather-lab-route.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ---------- Best speed (plan medium 14) and the ground effect (medium 17) ----------
  $('v975SpeedRun').addEventListener('click', () => {
    const p = getParameters();
    const wind = Math.max(0, p.windSpeed);
    const cases = [
      ['No wind', 0, 0],
      ['Against the wind', wind, 0],
      ['With the wind', -wind, 0],
      ['Across the wind', 0, wind]
    ];
    let sweep;
    try {
      sweep = cases.map(([name, headwind, crosswind]) => ({
        name,
        ...speedSweep(p, {
          headwind,
          crosswind,
          maxAir: 40
        })
      }));
    } catch (error) {
      console.warn(error);
      $('v975SpeedResult').hidden = false;
      $('v975SpeedResult').textContent = String(error?.message || error);
      return;
    }
    const still = sweep[0];
    if (!still.endurance) {
      $('v975SpeedResult').hidden = false;
      $('v975SpeedResult').textContent = L('The drone cannot hover with these settings.');
      $('v975SpeedCanvas').hidden = true;
      $('v975SpeedTable').innerHTML = '';
      return;
    }
    $('v975SpeedResult').hidden = false;
    $('v975SpeedResult').textContent =
      `${L('Longest time')}: ${fmt(still.endurance.air, 1)} ${L('m/s')} · ${fmt(still.endurance.minutes, 1)} ${L('min')} · ${L('longest distance in still air')}: ${fmt(still.range?.air ?? 0, 1)} ${L('m/s')} · ${fmt(still.range?.km ?? 0, 1)} ${L('km')}`;
    const rows = [
      [L('Longest time (the wind does not matter)'), fmt(still.endurance.air, 1), '—', fmt(still.endurance.power, 0), '—', '—', fmt(still.endurance.minutes, 1)]
    ].concat(sweep.map(c => c.range ? [`${L('Longest distance')}: ${L(c.name).toLowerCase()}${c.name !== 'No wind' ? ` ${fmt(wind, 1)} ${L('m/s')}` : ''}`, fmt(c.range.air, 1), fmt(c.range.ground, 1), fmt(c.range.power, 0), fmt(c.range.whPerKm, 2), fmt(c.range.km, 1), fmt(c.usableWh / c.range.power * 60, 1)] : [`${L('Longest distance')}: ${L(c.name).toLowerCase()}`, '—', '—', '—', '—', L('cannot make headway'), '—']));
    $('v975SpeedTable').innerHTML = table(['Case', 'Airspeed · m/s', 'Ground speed · m/s', 'Power · W', 'Wh per km', 'Distance · km', 'Time · min'], rows);
    $('v975SpeedCanvas').hidden = false;
    const dots = [{
      x: still.endurance.air,
      y: still.endurance.power,
      dot: true
    }];
    drawLineChart($('v975SpeedCanvas'), {
      series: [{
        points: still.nodes.map(n => ({
          x: n.air,
          y: n.power
        })),
        label: L('power')
      }, {
        points: dots,
        tone: 'warning',
        label: L('Longest time')
      }, ...sweep.filter(c => c.range).map((c, i) => ({
        points: [{
          x: c.range.air,
          y: c.range.power,
          dot: true
        }],
        tone: ['accent', 'danger', 'blue', 'muted'][i],
        label: `${L('Longest distance')}: ${L(c.name).toLowerCase()}`
      }))],
      xLabel: `${L('airspeed')} · ${L('m/s')}`,
      yLabel: `${L('power')} · ${L('W')}`,
      xFormat: v => fmt(v, 0),
      yFormat: v => fmt(v, 0)
    });
    // Ground effect near the surface (Cheeseman and Bennett).
    const r = calculate({
      ...p,
      windSpeed: 0
    });
    const vh = hoverInflow(r.requiredThrust, r.density, r.diskArea);
    const induced = Math.min(1, r.requiredThrust * vh / Math.max(1e-6, r.hoverShaftPower));
    const R = r.diameterM / 2;
    const saving = z => (1 - groundEffect(z, R)) * induced * 100;
    $('v975Ground').textContent =
      `${L('Ground effect')}: ${L('hovering')} ${fmt(R, 2)} ${L('m')} ${L('above the ground the rotors need')} ${fmt(saving(R), 1)}% ${L('less power')}, ${L('at')} ${fmt(R / 2, 2)} ${L('m')} ${fmt(saving(R / 2), 1)}%; ${L('from')} ${fmt(4 * R, 1)} ${L('m')} ${L('up the gain is below')} ${fmt(saving(4 * R), 1)}% (Cheeseman–Bennett).` +
      (p.rotorModel !== 'bemt' ? ` ${L('With constant propeller coefficients forward flight gives no extra lift, so the least power is at hover. The blade element model (beta) shows the dip at moderate speed.')}` : '');
  });

  // ---------- One sharp gust (plan medium 19) ----------
  $('v975GustRun').addEventListener('click', () => {
    const p = getParameters();
    const g = gustResponse(p, {
      amplitude: Math.max(0.5, Number($('v975GustSpeed').value) || 6),
      angle: Number($('v975GustAngle').value) || 0,
      rise: Math.max(0.1, Number($('v975GustRise').value) || 0.6),
      hold: Math.max(0, Number($('v975GustHold').value) || 0),
      duration: 15
    });
    $('v975GustResult').hidden = false;
    $('v975GustResult').textContent =
      `${L('Drift')} ${fmt(g.peak, 2)} ${L('m')} ${L('after')} ${fmt(g.peakTime, 1)} ${L('s')} · ${L('tilt up to')} ${fmt(g.peakTilt, 0)}° (${L('limit')} ${fmt(g.maxTilt, 0)}°) · ` +
      (g.settled !== null ? `${L('back within 0.2 m after')} ${fmt(g.settled, 1)} ${L('s')}` : L('not back within 15 s'));
    const verdict = $('v975GustVerdict');
    verdict.hidden = false;
    verdict.dataset.tone = g.saturated > 0 ? 'danger' : g.peak > 2 ? 'warning' : 'ok';
    verdict.textContent = g.saturated > 0 ?
      `${L('The controller ran out of tilt for')} ${fmt(g.saturated, 1)} ${L('s')}: ${L('the gust carried the drone away. In tight places this gust is dangerous.')}` :
      g.peak > 2 ? L('The controller held, but the drone was carried more than 2 m.') : L('The controller held the drone close to its place.');
    $('v975GustCanvas').hidden = false;
    drawLineChart($('v975GustCanvas'), {
      series: [{
        points: g.series.map(s => ({
          x: s.t,
          y: s.drift
        })),
        label: L('drift')
      }, {
        points: g.series.map(s => ({
          x: s.t,
          y: s.gust / Math.max(1e-9, Math.max(...g.series.map(x => x.gust))) * Math.max(0.2, g.peak)
        })),
        dashed: true,
        tone: 'blue',
        label: L('gust (scaled)')
      }],
      yMin: 0,
      xLabel: `${L('time')} · ${L('s')}`,
      yLabel: `${L('drift')} · ${L('m')}`,
      xFormat: v => fmt(v, 0),
      yFormat: v => fmt(v, 1)
    });
  });

  renderPoints();
  stale();
  drawMap();
  document.addEventListener('dwl-forecast', () => {
    if (!points.length) {
      center = place();
      reliefImage = null;
      persist();
    }
    drawMap();
  });
  return {
    refreshLanguage() {
      renderPoints();
      drawMap();
      if (flight) renderFlight(getParameters());
    },
    current: () => flight,
    route,
    points: () => points,
    setIcing(source) {
      icingSource = source;
    }
  };
}
