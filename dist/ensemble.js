// 0.9.7.5 (plan 0.98.1): the chance to fly a route and come back with the reserve.
// The weather spread comes from ensemble forecasts (Open-Meteo Ensemble API: every member of ICON, GFS or ECMWF is
// one possible weather). Each of the runs takes one member's wind and adds the spread of the drone itself: battery
// capacity (±5% as one standard deviation) and propulsion efficiency (±4%). A run fails when the energy of the whole
// route does not fit into the charge above the reserve, or when the wind of that member is stronger on some leg than
// the drone can fly. Gusts stronger than the drone can hold are counted apart: they push the drone off its track for a
// moment but do not by themselves end the flight.
//
// The runs do not fly the battery model again: the energy of every piece of the route is read from tables of power
// against airspeed made once with the full model (same altitude, payload and climb), and compared with what one
// percent of charge gave in the full calculation of the route.
import {
  pointPower,
  airspeedOnCourse,
  bearingDeg
} from './route.js';
import {
  calculate
} from './physics.js';

export const ENSEMBLE_MODELS = [
  ['dwd_icon_seamless_eps', 'ICON EPS'],
  ['ncep_gefs_seamless', 'GFS Ensemble'],
  ['ecmwf_ifs025_ensemble', 'ECMWF IFS Ensemble']
];
export const FORECAST_MODELS = [
  ['ecmwf_ifs025', 'ECMWF IFS'],
  ['ncep_gfs_seamless', 'GFS'],
  ['icon_seamless', 'ICON']
];

export function ensembleUrl(lat, lon, model) {
  return `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m&models=${model}&wind_speed_unit=ms&timezone=auto&forecast_days=3`;
}

export function modelsUrl(lat, lon) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m&models=${FORECAST_MODELS.map(m => m[0]).join(',')}&wind_speed_unit=ms&timezone=auto&forecast_days=3`;
}

// The members of one variable: the control run has the plain name, the others end in _member01, _member02 …
export function memberKeys(hourly, variable) {
  return Object.keys(hourly || {}).filter(key => key === variable || new RegExp(`^${variable}_member\\d+$`).test(
    key)).sort();
}

// Every member at one hour of an ensemble answer, with finite numbers only.
export function ensembleAt(data, index) {
  const h = data?.hourly;
  if (!h?.time?.length) throw Error('ensemble-format');
  const i = Math.max(0, Math.min(h.time.length - 1, index));
  const winds = memberKeys(h, 'wind_speed_10m');
  if (!winds.length) throw Error('ensemble-format');
  const members = winds.map(key => {
    const suffix = key.slice('wind_speed_10m'.length);
    const value = name => {
      const v = h[`${name}${suffix}`]?.[i];
      return v === null || v === undefined || v === '' ? NaN : Number(v);
    };
    return {
      wind: value('wind_speed_10m'),
      direction: value('wind_direction_10m'),
      gust: value('wind_gusts_10m'),
      temperature: value('temperature_2m')
    };
  }).filter(m => Number.isFinite(m.wind) && m.wind >= 0 && m.wind < 80 && Number.isFinite(m.direction));
  if (members.length < 3) throw Error('ensemble-empty');
  for (const m of members)
    if (!Number.isFinite(m.gust) || m.gust < m.wind) m.gust = m.wind;
  return members;
}

const num = v => v === null || v === undefined || v === '' ? NaN : Number(v);

// One series per weather model from a forecast answer with several models (keys end in _<model>).
export function modelSeries(data) {
  const h = data?.hourly;
  if (!h?.time?.length) throw Error('weather-format');
  return FORECAST_MODELS.map(([id, name]) => ({
    id,
    name,
    wind: (h[`wind_speed_10m_${id}`] || []).map(num),
    gust: (h[`wind_gusts_10m_${id}`] || []).map(num),
    direction: (h[`wind_direction_10m_${id}`] || []).map(num),
    temperature: (h[`temperature_2m_${id}`] || []).map(num)
  })).filter(s => s.wind.some(v => Number.isFinite(v)));
}

// ---------- Random numbers (repeatable) ----------
export function random(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = a + 0x6D2B79F5 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export function normal(rand) {
  const u = Math.max(1e-12, rand()),
    v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---------- Power tables for a route ----------
// The pieces of a calculated route (see flyRoute) with everything that does not depend on the wind.
export function routeTable(p, flight, {
  step = 1,
  climbRate = 3,
  descentRate = 1.5
} = {}) {
  const {
    samples,
    alts,
    heights,
    points
  } = flight;
  const tables = new Map();
  let made = 0;
  // Power against airspeed at one altitude, payload and climb rate (rounded so that pieces share tables).
  const tableFor = (alt, payload, climb, height) => {
    const key = `${Math.round(alt / 25)}|${payload.toFixed(2)}|${(Math.round(climb * 4) / 4).toFixed(2)}|${height < 3 ? 1 : 0}`;
    if (tables.has(key)) return tables.get(key);
    const still = pointPower(p, {
      air: 0,
      alt,
      payload,
      climb,
      height
    });
    const maxAir = still.result.maxWind;
    const power = [];
    for (let air = 0; air <= maxAir + step; air += step) {
      const at = pointPower(p, {
        air: Math.min(air, maxAir),
        alt,
        payload,
        climb,
        height
      });
      power.push(at.feasible ? at.electrical : NaN);
      made++;
    }
    const table = {
      maxAir,
      power,
      feasible: still.feasible
    };
    tables.set(key, table);
    return table;
  };
  const pieces = [];
  // Take-off and landing: vertical, at the wind speed.
  const home = points[0],
    end = points.at(-1);
  pieces.push({
    kind: 'takeoff',
    dt: home.agl / climbRate,
    hover: true,
    table: tableFor(heights[0] + home.agl / 2, home.payload, climbRate, Math.max(1, home.agl / 2))
  });
  // The sample of a waypoint: the first sample of its leg, or the very last one for the landing point.
  const sampleOf = i => i === points.length - 1 ? samples.length - 1 : samples.findIndex(s => s.leg === i && s.f === 0);
  for (let i = 0; i < points.length; i++)
    if (points[i].hover > 0) pieces.push({
      kind: 'hover',
      dt: points[i].hover,
      hover: true,
      table: tableFor(alts[sampleOf(i)], points[i].payload, 0, points[i].agl)
    });
  for (let k = 0; k + 1 < samples.length; k++) {
    const a = samples[k],
      b = samples[k + 1],
      leg = points[a.leg];
    const ds = b.s - a.s,
      dh = alts[k + 1] - alts[k];
    if (ds <= 1e-6 && Math.abs(dh) <= 1e-6) continue;
    let dt = ds / leg.speed;
    const limit = dh >= 0 ? climbRate : descentRate;
    if (Math.abs(dh) > limit * dt) dt = Math.abs(dh) / limit;
    pieces.push({
      kind: 'leg',
      dt,
      ground: ds / dt,
      course: bearingDeg(a, b),
      table: tableFor((alts[k] + alts[k + 1]) / 2, leg.payload, dh / dt, Math.max(1, Math.min(alts[k] - heights[k],
        alts[k + 1] - heights[k + 1])))
    });
  }
  pieces.push({
    kind: 'landing',
    dt: end.agl / descentRate,
    hover: true,
    table: tableFor(heights.at(-1) + end.agl / 2, end.payload, -descentRate, Math.max(1, end.agl / 2))
  });
  return {
    pieces,
    step,
    calls: made,
    tables: tables.size
  };
}

const powerAt = (table, air, step) => {
  if (air > table.maxAir + 1e-9) return NaN;
  const x = air / step,
    i = Math.floor(x),
    f = x - i;
  const a = table.power[i],
    b = table.power[Math.min(table.power.length - 1, i + 1)];
  return a + (b - a) * f;
};

// Energy of the route (Wh) in one wind; NaN when some piece cannot be flown.
export function routeEnergy(route, windSpeed, windFrom) {
  const rad = windFrom * Math.PI / 180;
  const wind = [-Math.sin(rad) * windSpeed, -Math.cos(rad) * windSpeed];
  let wh = 0;
  for (const piece of route.pieces) {
    const air = piece.hover ? windSpeed : airspeedOnCourse(piece.ground, piece.course, wind);
    const power = powerAt(piece.table, air, route.step);
    if (!Number.isFinite(power)) return NaN;
    wh += power * piece.dt / 3600;
  }
  return wh;
}

// The runs. `members`: ensemble members at the hour ({wind, direction, gust} at 10 m); `lift`: wind at the flight
// height divided by the wind at 10 m (from the deterministic forecast); `budgetWh`: energy above the reserve.
export function chance(route, members, {
  lift = 1,
  budgetWh,
  maxHold,
  runs = 1000,
  seed = 7,
  capacitySpread = 0.05,
  efficiencySpread = 0.04,
  fixed = {}
} = {}) {
  if (!members?.length || !(budgetWh > 0)) throw Error('chance-input');
  const rand = random(seed);
  const outcomes = [];
  for (let n = 0; n < runs; n++) {
    const member = members[Math.floor(rand() * members.length)];
    const capacity = 1 + capacitySpread * normal(rand),
      efficiency = 1 + efficiencySpread * normal(rand);
    const m = fixed.wind ? fixed.wind : member;
    const wind = m.wind * lift,
      gust = m.gust * lift;
    const c = fixed.capacity ? 1 : Math.max(0.6, capacity),
      e = fixed.efficiency ? 1 : Math.max(0.7, efficiency);
    const need = routeEnergy(route, wind, m.direction) / e;
    const budget = budgetWh * c;
    const reason = !Number.isFinite(need) ? 'wind' : need > budget ? 'energy' : 'ok';
    outcomes.push({
      wind,
      gust,
      direction: m.direction,
      capacity: c,
      efficiency: e,
      need,
      spare: Number.isFinite(need) ? (budget - need) / budget : -1,
      reason,
      gustOver: maxHold > 0 && gust > maxHold
    });
  }
  const ok = outcomes.filter(o => o.reason === 'ok').length;
  const spares = outcomes.map(o => o.spare).sort((a, b) => a - b);
  const q = f => spares[Math.min(spares.length - 1, Math.max(0, Math.round(f * (spares.length - 1))))];
  return {
    runs,
    chance: ok / runs,
    wind: outcomes.filter(o => o.reason === 'wind').length / runs,
    energy: outcomes.filter(o => o.reason === 'energy').length / runs,
    gustOver: outcomes.filter(o => o.gustOver).length / runs,
    spare: {
      p5: q(0.05),
      p50: q(0.5),
      p95: q(0.95)
    },
    outcomes
  };
}

// What hurts most: the chance again with one source of spread removed (wind at the ensemble median, nominal battery,
// nominal efficiency). The biggest gain names the biggest cause.
export function causes(route, members, options) {
  const base = chance(route, members, options);
  const sorted = [...members].sort((a, b) => a.wind - b.wind);
  const median = sorted[Math.floor(sorted.length / 2)];
  const without = {
    wind: chance(route, members, {
      ...options,
      fixed: {
        wind: median
      }
    }).chance,
    capacity: chance(route, members, {
      ...options,
      fixed: {
        capacity: true
      }
    }).chance,
    efficiency: chance(route, members, {
      ...options,
      fixed: {
        efficiency: true
      }
    }).chance
  };
  return {
    base,
    without,
    ranked: Object.entries(without).map(([name, value]) => ({
      name,
      gain: value - base.chance
    })).sort((a, b) => b.gain - a.gain)
  };
}

// ---------- Flight window by the hour (plan medium 1) ----------
// For every hour of the forecast: the wind and the gusts at the flight height against the strongest wind the drone
// can hold in that hour's air. Green has 30% to spare on the gusts, yellow is still within the limit.
export function flightWindow(p, hours) {
  return hours.map(hour => {
    // An hour without forecast data stays without a verdict.
    if (hour.missing) return {
      ...hour,
      limit: NaN,
      status: 'none'
    };
    const q = {
      ...p,
      temperatureMode: 'manual',
      temperature: hour.temperature,
      pressureMode: hour.pressureHpa ? 'manual' : p.pressureMode,
      pressureHpa: hour.pressureHpa ?? p.pressureHpa,
      altitude: hour.altitude ?? p.altitude,
      windSpeed: 0
    };
    const r = calculate(q);
    const limit = r.feasible ? r.maxWind : 0;
    const status = !(limit > 0) || hour.wind > limit || hour.gust > limit ? 'red' : hour.gust > limit / 1.3 ? 'yellow' :
      'green';
    return {
      ...hour,
      limit,
      status
    };
  });
}

// Runs of hours with the same status, for the summary ("good: 06:00–11:00").
export function windows(rows, status = 'green') {
  const out = [];
  let start = -1;
  rows.forEach((row, i) => {
    if (row.status === status && start < 0) start = i;
    if ((row.status !== status || i === rows.length - 1) && start >= 0) {
      const end = row.status === status ? i : i - 1;
      out.push([start, end]);
      start = -1;
    }
  });
  return out;
}
