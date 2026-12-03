// 0.9.7.5 (plan 0.98.0): a route over the terrain. Waypoints on the map, the wind on every leg, the energy of each
// part of the flight (take-off, legs, hovering, landing) and the point of no return.
//
// Level flight takes its power from the main model at the airspeed of the leg (the ground velocity minus the wind),
// at the altitude and with the payload of that place. Climbing and descending change the induced power by momentum
// theory (Leishman, Principles of Helicopter Aerodynamics, ch. 2): the rotor pushes the air down at vi while the drone
// climbs at Vc, so T·vi(V, 0) becomes T·(vi(V, Vc) + Vc), with Glauert's vi = vh² / √(V² + (Vc + vi)²). A slow
// vertical descent is outside momentum theory (the vortex ring state); there the empirical fit
// vi/vh = 1 + 1.125x − 1.372x² + 1.718x³ − 0.655x⁴ (x = descent rate / vh, 0 to 2) is used, as quoted from Leishman by
// Bauersfeld et al. (NeuroBEM, 2021). Near the ground the rotors need less induced power at the same thrust
// (Cheeseman and Bennett, 1955): the factor is 1 − (R / 4z)², held below z = R / 2 where it no longer applies.
import {
  calculate
} from './physics.js';
import {
  airAbove
} from './wind-profile.js';
import {
  weathered
} from './icing.js';
import {
  initialBattery,
  batteryCircuit,
  dischargeStep,
  batterySeries,
  chemistryCurve
} from './power-system.js';

const R_EARTH = 6371008.8;
const rad = d => d * Math.PI / 180,
  deg = r => r * 180 / Math.PI;
export const ROUTE_LIMITS = {
  points: 40,
  lengthM: 60000,
  stepM: 50
};
// The descent band where the vortex ring state is likely (descent rate / vh) when the drone barely moves forward.
export const VRS_BAND = [0.4, 2];

export function distanceM(a, b) {
  const dLat = rad(b.lat - a.lat),
    dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Initial course from a to b, degrees clockwise from north.
export function bearingDeg(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(
    rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

// Metres east (x) and north (y) of an origin, and back. Flat-earth, good to a few metres over tens of kilometres.
export function localXY(origin, p) {
  return {
    x: rad(p.lon - origin.lon) * R_EARTH * Math.cos(rad(origin.lat)),
    y: rad(p.lat - origin.lat) * R_EARTH
  };
}
export function fromXY(origin, x, y) {
  return {
    lat: origin.lat + deg(y / R_EARTH),
    lon: origin.lon + deg(x / (R_EARTH * Math.cos(rad(origin.lat))))
  };
}

const number = (value, low, high, fallback) => {
  const v = Number(value);
  return Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : fallback;
};

// A waypoint: lat and lon; agl = height above the ground there (m); speed = ground speed of the leg that starts there
// (m/s); hover = seconds of hovering at the point; payload = kg carried on the leg that starts there.
export function cleanWaypoint(w, defaults = {}) {
  const lat = Number(w?.lat),
    lon = Number(w?.lon);
  if (!(Math.abs(lat) <= 89) || !(Math.abs(lon) <= 180)) throw Error('route-point');
  return {
    lat,
    lon,
    agl: number(w.agl, 2, 500, defaults.agl ?? 30),
    speed: number(w.speed, 0.5, 40, defaults.speed ?? 8),
    hover: number(w.hover, 0, 3600, 0),
    payload: number(w.payload, 0, 200, defaults.payload ?? 0)
  };
}

export function routeLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distanceM(points[i - 1], points[i]);
  return total;
}

export function checkRoute(points) {
  if (!Array.isArray(points) || points.length < 2) throw Error('route-short');
  if (points.length > ROUTE_LIMITS.points) throw Error('route-many');
  if (routeLength(points) > ROUTE_LIMITS.lengthM) throw Error('route-long');
}

// Points along the route every `step` metres and at every waypoint, for the terrain heights.
export function samplesAlong(points, step = ROUTE_LIMITS.stepM) {
  checkRoute(points);
  const samples = [];
  let s0 = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i],
      b = points[i + 1],
      d = distanceM(a, b),
      n = Math.max(1, Math.ceil(d / step));
    for (let j = 0; j < n; j++) {
      const f = j / n;
      samples.push({
        lat: a.lat + (b.lat - a.lat) * f,
        lon: a.lon + (b.lon - a.lon) * f,
        s: s0 + d * f,
        leg: i,
        f
      });
    }
    s0 += d;
  }
  const last = points.at(-1);
  samples.push({
    lat: last.lat,
    lon: last.lon,
    s: s0,
    leg: points.length - 2,
    f: 1
  });
  return samples;
}

// A GPX file from a phone or a mapping site: route points, waypoints or a track. A long track is thinned
// (Douglas–Peucker, `tolerance` metres) to at most ROUTE_LIMITS.points points.
export function parseGpx(text, tolerance = 25) {
  const found = tag => [...String(text).matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map(m => {
    const lat = Number(/\blat\s*=\s*["']([^"']+)["']/.exec(m[0])?.[1]);
    const lon = Number(/\blon\s*=\s*["']([^"']+)["']/.exec(m[0])?.[1]);
    return {
      lat,
      lon
    };
  }).filter(p => Math.abs(p.lat) <= 89 && Math.abs(p.lon) <= 180);
  let points = found('rtept');
  if (points.length < 2) points = found('trkpt');
  if (points.length < 2) points = found('wpt');
  if (points.length < 2) throw Error('route-gpx');
  let tol = tolerance;
  let thin = simplify(points, tol);
  while (thin.length > ROUTE_LIMITS.points) thin = simplify(points, tol *= 1.6);
  return thin;
}

function simplify(points, tolerance) {
  if (points.length <= 2) return points.slice();
  const origin = points[0],
    xy = points.map(p => localXY(origin, p));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [
    [0, points.length - 1]
  ];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1,
      index = -1;
    const ax = xy[a].x,
      ay = xy[a].y,
      dx = xy[b].x - ax,
      dy = xy[b].y - ay,
      len = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((xy[i].x - ax) * dy - (xy[i].y - ay) * dx) / len;
      if (d > worst) {
        worst = d;
        index = i;
      }
    }
    if (worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// ---------- Momentum theory ----------
export function hoverInflow(thrustN, rho, diskArea) {
  return Math.sqrt(Math.max(0, thrustN) / (2 * Math.max(0.05, rho) * Math.max(1e-6, diskArea)));
}

// Induced velocity as a share of the hover value, at airspeed v and climb rate c (negative in descent), both in units
// of the hover induced velocity vh.
export function inducedRatio(v, c) {
  const glauert = () => {
    let l = 1;
    for (let i = 0; i < 200; i++) {
      const next = 1 / Math.sqrt(v * v + (c + l) ** 2);
      if (Math.abs(next - l) < 1e-10) return next;
      l = 0.5 * (l + next);
    }
    return l;
  };
  if (c >= 0 || v >= 1) return glauert();
  const x = -c;
  const empirical = x <= 2 ? 1 + 1.125 * x - 1.372 * x ** 2 + 1.718 * x ** 3 - 0.655 * x ** 4 : x / 2 - Math.sqrt(
    x * x / 4 - 1);
  if (v <= 0) return empirical;
  // Some forward speed blows the wake away from the rotor: blend towards momentum theory up to v = 1.
  return (1 - v) * empirical + v * glauert();
}

export function groundEffect(heightM, radiusM) {
  const z = Math.max(heightM, radiusM / 2);
  return 1 - (radiusM / (4 * z)) ** 2;
}

// The air at another altitude of the route. With the forecast the pressure and temperature of the place are lifted or
// lowered by the standard lapse rate; in the standard atmosphere the model does that itself.
export function conditionsAt(p, alt, payload, air) {
  const q = {
    ...p,
    altitude: Math.max(-400, alt),
    payload,
    windSpeed: Math.max(0, air),
    windDirection: 0,
    verticalWind: 0
  };
  if (p.temperatureMode !== 'standard') {
    const lifted = airAbove(p.pressureHpa ?? 1013.25, p.temperature, alt - p.altitude);
    q.temperature = lifted.temperature;
    if (p.pressureMode === 'manual') q.pressureHpa = lifted.pressureHpa;
  }
  return q;
}

// Electrical power at one point: airspeed `air`, vertical speed `climb` (up positive), altitude above sea level
// `alt`, payload, height above the ground (ground effect).
export function pointPower(p, {
  air,
  climb = 0,
  alt,
  payload,
  height = Infinity,
  batteryState
}) {
  const q = conditionsAt(p, alt, payload, air);
  const r = calculate(q, batteryState ? {
    batteryState
  } : {});
  const vh = hoverInflow(r.requiredThrust, r.density, r.diskArea);
  const propulsion = Math.max(1e-6, r.electricalPower - r.avionicsPower);
  const drive = Math.max(0.2, Math.min(1, r.hoverShaftPower / propulsion));
  const v = air / Math.max(0.1, vh),
    c = climb / Math.max(0.1, vh);
  const level = inducedRatio(v, 0),
    now = inducedRatio(v, c);
  const ge = groundEffect(height, r.diameterM / 2);
  const deltaShaft = r.requiredThrust * vh * (now * ge + c - level);
  const shaft = r.hoverShaftPower + deltaShaft;
  const maxRpmShaft = r.powerCoefficient * r.density * (q.maxRpm / 60) ** 3 * r.diameterM ** 5;
  const available = r.shaftPowerLimits.reduce((sum, limit) => sum + Math.min(limit, maxRpmShaft), 0);
  // The ESCs do not give energy back: a fast descent saves power, but never below about a third of level flight.
  const electrical = Math.max(0.3 * propulsion, propulsion + deltaShaft / drive) + r.avionicsPower;
  return {
    result: r,
    electrical,
    vh,
    feasible: r.feasible && shaft <= available * 1.0001,
    climbLimited: r.feasible && shaft > available * 1.0001,
    vrs: c < 0 && -c >= VRS_BAND[0] && -c <= VRS_BAND[1] && v < 1
  };
}

// The wind as a vector (east, north) from the direction it blows from (degrees, as in the forecast).
export function windVector(speed, fromDeg) {
  return [-Math.sin(rad(fromDeg)) * speed, -Math.cos(rad(fromDeg)) * speed];
}

// Airspeed when the drone keeps course `courseDeg` at ground speed `ground` in the wind `wind` [east, north].
export function airspeedOnCourse(ground, courseDeg, wind) {
  const gx = Math.sin(rad(courseDeg)) * ground,
    gy = Math.cos(rad(courseDeg)) * ground;
  return Math.hypot(gx - wind[0], gy - wind[1]);
}

// The fastest ground speed on a course when the airspeed may not exceed `maxAir` (0 when the wind is too strong).
export function maxGroundSpeed(courseDeg, wind, maxAir) {
  const ux = Math.sin(rad(courseDeg)),
    uy = Math.cos(rad(courseDeg));
  const along = ux * wind[0] + uy * wind[1],
    root = along * along - (wind[0] ** 2 + wind[1] ** 2) + maxAir * maxAir;
  return root < 0 ? 0 : Math.max(0, along + Math.sqrt(root));
}

// ---------- Flying the route ----------
// route: { points, climbRate, descentRate, mode ('terrain' keeps the height above the ground, 'straight' flies a
// straight line between the waypoint altitudes) }; ground: heights above sea level at samplesAlong(points) (null for
// flat ground at the altitude of the settings). Wind from p.windSpeed / p.windDirection unless options.wind is given.
export function flyRoute(p, route, ground = null, options = {}) {
  const points = route.points.map(w => cleanWaypoint(w, {
    payload: p.payload
  }));
  checkRoute(points);
  const climbRate = number(route.climbRate, 0.3, 15, 3),
    descentRate = number(route.descentRate, 0.3, 10, 1.5);
  const mode = route.mode === 'straight' ? 'straight' : 'terrain';
  const samples = samplesAlong(points);
  const heights = ground && ground.length === samples.length ? ground : samples.map(() => p.altitude);
  if (heights.some(h => !Number.isFinite(h))) throw Error('route-terrain');
  const wind = options.wind || windVector(p.windSpeed || 0, p.windDirection || 0);
  const windSpeed = Math.hypot(...wind);
  // 0.9.7.5: ice on the blades and snow on the frame grow with the flight time (icing.js, rough).
  const icing = options.icing && options.icing.level !== 'none' || options.icing?.snow > 0 ? options.icing : null;
  const now = () => icing ? weathered(p, t / 60, icing.level, icing.snow || 0) : p;
  const reserve = p.reserveCharge ?? 15;
  const wpGround = points.map((_, i) => heights[samples.findIndex(s => s.leg === i && s.f === 0)] ?? heights.at(-1));
  wpGround[points.length - 1] = heights.at(-1);
  const altitudeAt = k => {
    const s = samples[k],
      i = s.leg,
      a = points[i],
      b = points[Math.min(points.length - 1, i + 1)];
    if (mode === 'terrain') return heights[k] + a.agl + (b.agl - a.agl) * s.f;
    return wpGround[i] + a.agl + (wpGround[i + 1] + b.agl - wpGround[i] - a.agl) * s.f;
  };
  const alts = samples.map((_, k) => altitudeAt(k));

  let state = {
    ...initialBattery(p)
  };
  const startSoc = state.soc;
  // Charge when the drone passes each sample on the way out (for the point of no return).
  const socAt = new Float64Array(samples.length).fill(NaN);
  let t = 0,
    stopped = null;
  const track = [],
    warnings = [],
    phases = [];
  const note = (code, data = {}) => {
    if (!warnings.some(w => w.code === code && w.leg === data.leg)) warnings.push({
      code,
      ...data
    });
  };
  const push = (s, alt, groundH, power, phase) => track.push({
    s,
    t,
    alt,
    ground: groundH,
    soc: state.soc,
    power,
    phase
  });
  // One step of flight at constant power. Returns false when the battery can give no more.
  const fly = (power, seconds, density, cooling) => {
    const c = batteryCircuit(p, state, power);
    if (!c.feasible || !c.controllerPowered) return false;
    const step = dischargeStep(state, p, power, cooling, density, seconds, 0);
    state = step.state;
    t += step.seconds;
    return state.soc > 0.5;
  };
  const phase = (name, leg, run) => {
    const from = {
      t,
      wh: state.outputWh,
      soc: state.soc
    };
    const extra = run();
    phases.push({
      name,
      leg,
      seconds: t - from.t,
      wh: state.outputWh - from.wh,
      soc: state.soc,
      ...extra
    });
  };

  // Take-off: straight up to the height of the first waypoint, hovering over the point (airspeed = wind).
  const home = points[0];
  push(0, heights[0], heights[0], 0, 'ground');
  phase('takeoff', 0, () => {
    let z = 0,
      peak = 0,
      worst = null;
    while (z < home.agl - 1e-9 && !stopped) {
      const dz = Math.min(z < 3 ? 0.5 : 5, home.agl - z);
      const at = pointPower(now(), {
        air: windSpeed,
        climb: climbRate,
        alt: heights[0] + z + dz / 2,
        payload: home.payload,
        height: z + dz / 2,
        batteryState: state
      });
      if (!at.feasible) {
        stopped = {
          code: at.climbLimited ? 'climb-power' : 'flight-limit',
          s: 0,
          leg: 0
        };
        break;
      }
      peak = Math.max(peak, at.electrical);
      worst = at;
      if (!fly(at.electrical, dz / climbRate, at.result.density, windSpeed)) stopped = {
        code: 'battery',
        s: 0,
        leg: 0
      };
      z += dz;
      push(0, heights[0] + z, heights[0], at.electrical, 'takeoff');
    }
    return {
      peak,
      vh: worst?.vh
    };
  });

  const hover = (i, k) => {
    const w = points[i];
    if (!(w.hover > 0) || stopped) return;
    phase('hover', i, () => {
      let left = w.hover,
        peak = 0;
      while (left > 1e-9 && !stopped) {
        const dt = Math.min(10, left);
        const at = pointPower(now(), {
          air: windSpeed,
          alt: alts[k],
          payload: w.payload,
          height: w.agl,
          batteryState: state
        });
        if (!at.feasible) {
          stopped = {
            code: 'flight-limit',
            s: samples[k].s,
            leg: i
          };
          break;
        }
        peak = Math.max(peak, at.electrical);
        if (!fly(at.electrical, dt, at.result.density, windSpeed)) stopped = {
          code: 'battery',
          s: samples[k].s,
          leg: i
        };
        left -= dt;
        push(samples[k].s, alts[k], heights[k], at.electrical, 'hover');
      }
      return {
        peak
      };
    });
  };

  hover(0, 0);
  socAt[0] = state.soc;
  for (let i = 0; i + 1 < points.length && !stopped; i++) {
    const a = points[i],
      course = bearingDeg(a, points[i + 1]);
    const last = i + 2 === points.length ? samples.length - 1 : samples.findIndex(s => s.leg === i + 1);
    const indices = samples.map((_, k) => k).filter(k => samples[k].leg === i && k < last).concat(last);
    // options.adaptSpeed: into a strong wind the drone slows down to what it can fly (5% of airspeed to spare),
    // as a pilot would; without it the leg is flown at its planned speed or not at all.
    let legSpeed = a.speed;
    if (options.adaptSpeed) {
      const still = pointPower(now(), {
        air: 0,
        alt: alts[indices[0]],
        payload: a.payload
      });
      legSpeed = Math.min(a.speed, maxGroundSpeed(course, wind, 0.95 * still.result.maxWind));
      if (legSpeed < a.speed - 1e-9) note('slowed-wind', {
        leg: i,
        speed: legSpeed
      });
      if (!(legSpeed > 0.3)) {
        stopped = {
          code: 'airspeed',
          s: samples[indices[0]].s,
          leg: i,
          air: windSpeed,
          maxAir: still.result.maxWind,
          maxGround: 0
        };
        break;
      }
    }
    phase('leg', i, () => {
      let airMin = Infinity,
        airMax = 0,
        peak = 0,
        slowed = false,
        vrs = false,
        lowClearance = Infinity,
        climbUp = 0,
        climbDown = 0;
      for (let j = 0; j + 1 < indices.length && !stopped; j++) {
        const k0 = indices[j],
          k1 = indices[j + 1];
        const ds = samples[k1].s - samples[k0].s,
          dh = alts[k1] - alts[k0];
        if (ds <= 1e-6 && Math.abs(dh) <= 1e-6) continue;
        let dt = ds / legSpeed;
        const limit = dh >= 0 ? climbRate : descentRate;
        if (Math.abs(dh) > limit * dt) {
          dt = Math.abs(dh) / limit;
          slowed = true;
        }
        const ground = ds / dt,
          climb = dh / dt;
        const air = airspeedOnCourse(ground, course, wind);
        const clearance = Math.min(alts[k0] - heights[k0], alts[k1] - heights[k1]);
        lowClearance = Math.min(lowClearance, clearance);
        // A straight line between the waypoints may cut into a slope.
        if (clearance < 0) {
          stopped = {
            code: 'terrain',
            s: samples[alts[k1] - heights[k1] < 0 ? k1 : k0].s,
            leg: i
          };
          break;
        }
        const at = pointPower(now(), {
          air,
          climb,
          alt: (alts[k0] + alts[k1]) / 2,
          payload: a.payload,
          height: Math.max(1, clearance),
          batteryState: state
        });
        if (!at.feasible) {
          stopped = {
            code: at.climbLimited ? 'climb-power' : 'airspeed',
            s: samples[k0].s,
            leg: i,
            air,
            maxAir: at.result.maxWind,
            // What this course allows in this wind, with 5% to spare.
            maxGround: maxGroundSpeed(course, wind, 0.95 * at.result.maxWind)
          };
          break;
        }
        airMin = Math.min(airMin, air);
        airMax = Math.max(airMax, air);
        peak = Math.max(peak, at.electrical);
        vrs ||= at.vrs;
        if (dh > 0) climbUp += dh;
        else climbDown -= dh;
        if (!fly(at.electrical, dt, at.result.density, air)) {
          stopped = {
            code: 'battery',
            s: samples[k1].s,
            leg: i
          };
        }
        push(samples[k1].s, alts[k1], heights[k1], at.electrical, 'leg');
        if (!stopped) socAt[k1] = state.soc;
      }
      if (slowed) note('slowed', {
        leg: i
      });
      if (vrs) note('vrs-leg', {
        leg: i
      });
      if (mode === 'straight' && lowClearance < 10) note('clearance', {
        leg: i,
        clearance: lowClearance
      });
      return {
        distance: samples[last].s - samples[indices[0]].s,
        course,
        airMin: Number.isFinite(airMin) ? airMin : 0,
        airMax,
        peak,
        climbUp,
        climbDown
      };
    });
    if (!stopped) hover(i + 1, last);
    if (!stopped) socAt[last] = state.soc;
  }

  // Landing: straight down at the last waypoint.
  if (!stopped) {
    const end = points.at(-1),
      k = samples.length - 1;
    phase('landing', points.length - 1, () => {
      let z = end.agl,
        peak = 0,
        vrs = false,
        vh = 0;
      while (z > 1e-9 && !stopped) {
        const dz = Math.min(z <= 3 ? 0.5 : 5, z);
        const at = pointPower(now(), {
          air: windSpeed,
          climb: -descentRate,
          alt: heights[k] + z - dz / 2,
          payload: end.payload,
          height: z - dz / 2,
          batteryState: state
        });
        vh = at.vh;
        vrs ||= at.vrs;
        peak = Math.max(peak, at.electrical);
        if (!fly(at.electrical, dz / descentRate, at.result.density, windSpeed)) stopped = {
          code: 'battery',
          s: samples[k].s,
          leg: points.length - 2
        };
        z -= dz;
        push(samples[k].s, heights[k] + z, heights[k], at.electrical, 'landing');
      }
      if (vrs) note('vrs-landing', {
        leg: points.length - 1,
        safe: VRS_BAND[0] * vh
      });
      return {
        peak,
        vh
      };
    });
  }
  // With ice on the blades a stop for thrust, tilt or airspeed is the ice's doing once it has taken a tenth of the thrust.
  if (stopped && icing && ['airspeed', 'flight-limit', 'climb-power'].includes(stopped.code) && now().iceLoss > 0.1)
    stopped = {
      ...stopped,
      code: 'ice',
      minutes: t / 60,
      loss: now().iceLoss
    };
  const reserveAt = track.find(r => r.soc < reserve);
  if (reserveAt && !stopped) note('reserve', {
    s: reserveAt.s
  });
  const result = {
    ok: !stopped,
    stopped,
    phases,
    track,
    warnings,
    samples,
    heights,
    alts,
    points,
    seconds: t,
    wh: state.outputWh,
    startSoc,
    soc: state.soc,
    socAt,
    reserve,
    distance: samples.at(-1).s,
    wind,
    icing,
    iceLoss: icing ? now().iceLoss : 0,
    snowMass: icing ? now().snowMass : 0
  };
  if (options.noReturn !== false) result.noReturn = pointOfNoReturn(p, result, {
    climbRate,
    descentRate
  });
  return result;
}

// ---------- Point of no return ----------
// On the way out (up to the point of the route farthest from home) the drone can get home in one of two ways: turn
// back and fly the same way home, or, when the route ends at home and the whole plan lands with the reserve, simply go
// on. The energy for turning back is added up backwards from home; the point of no return is the last point before
// the first one from which neither way works. After the farthest point the drone is on its way home anyway, and the
// charge at landing tells the rest.
// Energy here is electrical energy at the battery (power × time). The charge above the reserve is turned into energy
// with what one percent of charge gave in this very flight (sag and heat included): an estimate, not a second
// battery simulation.
export function pointOfNoReturn(p, flight, {
  climbRate = 3,
  descentRate = 1.5
} = {}) {
  const {
    samples,
    alts,
    heights,
    points,
    wind,
    socAt
  } = flight;
  if (samples.length < 2) return null;
  const windSpeed = Math.hypot(...wind);
  const used = flight.startSoc - flight.soc;
  const perPercent = used > 0.5 ? flight.wh / used : Math.max(0, p.capacity) / 1000 * batterySeries(p) *
    chemistryCurve(p.batteryChemistry).nominal / 100;
  // Landing at home from the height of the first waypoint.
  let landing = 0;
  {
    let z = points[0].agl;
    while (z > 1e-9) {
      const dz = Math.min(z <= 3 ? 0.5 : 5, z);
      const at = pointPower(p, {
        air: windSpeed,
        climb: -descentRate,
        alt: heights[0] + z - dz / 2,
        payload: points[0].payload,
        height: z - dz / 2
      });
      landing += at.electrical * dz / descentRate / 3600;
      z -= dz;
    }
  }
  const need = new Float64Array(samples.length);
  need[0] = landing;
  let feasibleBack = new Uint8Array(samples.length);
  feasibleBack[0] = 1;
  for (let k = 1; k < samples.length; k++) {
    const a = samples[k],
      b = samples[k - 1];
    const ds = a.s - b.s,
      dh = alts[k - 1] - alts[k];
    if (ds <= 1e-6 && Math.abs(dh) <= 1e-6) {
      need[k] = need[k - 1];
      feasibleBack[k] = feasibleBack[k - 1];
      continue;
    }
    const leg = points[a.f === 0 && a.leg > 0 ? a.leg - 1 : a.leg];
    const course = bearingDeg(a, b),
      alt = (alts[k] + alts[k - 1]) / 2;
    // On the way back into the wind the drone slows down to what it can fly, with 5% of airspeed to spare.
    const still = pointPower(p, {
      air: 0,
      alt,
      payload: leg.payload
    });
    const speed = Math.min(leg.speed, maxGroundSpeed(course, wind, 0.95 * still.result.maxWind));
    if (!(speed > 0.5)) {
      need[k] = Infinity;
      feasibleBack[k] = 0;
      continue;
    }
    let dt = ds / speed;
    const limit = dh >= 0 ? climbRate : descentRate;
    if (Math.abs(dh) > limit * dt) dt = Math.abs(dh) / limit;
    const at = pointPower(p, {
      air: airspeedOnCourse(ds / dt, course, wind),
      climb: dh / dt,
      alt,
      payload: leg.payload,
      height: Math.max(1, Math.min(alts[k] - heights[k], alts[k - 1] - heights[k - 1]))
    });
    need[k] = need[k - 1] + at.electrical * dt / 3600;
    feasibleBack[k] = feasibleBack[k - 1] && at.feasible ? 1 : 0;
  }
  const reserve = p.reserveCharge ?? 15;
  const endsAtHome = distanceM(points[0], points.at(-1)) < 150;
  let far = 0;
  samples.forEach((sample, k) => {
    if (distanceM(points[0], sample) > distanceM(points[0], samples[far]) + 1e-6) far = k;
  });
  const planHome = endsAtHome && flight.ok && flight.soc >= (p.reserveCharge ?? 15);
  // The first point from which the way back no longer fits ends the search.
  let last = -1;
  const spare = [];
  for (let k = 0; k <= far; k++) {
    if (!Number.isFinite(socAt[k])) break;
    const left = (socAt[k] - reserve) * perPercent;
    spare.push(left - need[k]);
    if (!(planHome || left >= need[k] && feasibleBack[k])) break;
    last = k;
  }
  const everywhere = last === far;
  return {
    index: last,
    s: last >= 0 ? samples[last].s : 0,
    lat: last >= 0 ? samples[last].lat : points[0].lat,
    lon: last >= 0 ? samples[last].lon : points[0].lon,
    everywhere,
    far,
    needWh: Array.from(need),
    spareWh: spare
  };
}

// ---------- Best speed (plan medium 14) ----------
// Power against airspeed at one altitude and payload. Endurance is best at the airspeed of least power; range is best
// at the airspeed with the least energy per kilometre over the ground, so it depends on the wind along the course:
// headwind > 0 slows the drone, a crosswind needs part of the airspeed to hold the course.
export function speedSweep(p, {
  alt = p.altitude,
  payload = p.payload,
  headwind = 0,
  crosswind = 0,
  maxAir = 30,
  step = 0.5
} = {}) {
  const nodes = [];
  let usable = 0;
  for (let air = 0; air <= maxAir + 1e-9; air += step) {
    const at = pointPower(p, {
      air,
      alt,
      payload
    });
    if (!at.feasible) break;
    if (air === 0) usable = at.result.usableEnergyWh;
    const along = air * air - crosswind * crosswind;
    const ground = along > 0 ? Math.sqrt(along) - headwind : -Infinity;
    nodes.push({
      air,
      power: at.electrical,
      ground,
      whPerKm: ground > 0.3 ? at.electrical / ground / 3.6 : Infinity
    });
  }
  if (!nodes.length) return {
    nodes,
    endurance: null,
    range: null,
    usableWh: 0
  };
  const endurance = nodes.reduce((best, n) => n.power < best.power ? n : best, nodes[0]);
  const ranged = nodes.filter(n => Number.isFinite(n.whPerKm));
  const range = ranged.length ? ranged.reduce((best, n) => n.whPerKm < best.whPerKm ? n : best, ranged[0]) : null;
  return {
    nodes,
    usableWh: usable,
    endurance: {
      ...endurance,
      minutes: usable / endurance.power * 60
    },
    range: range && {
      ...range,
      km: usable / range.whPerKm
    }
  };
}

// Charge left after a flight leg, read from the battery model (used by the checks).
export function socAfter(p, watts, seconds) {
  let state = initialBattery(p);
  const step = dischargeStep(state, p, watts, 0, 1.2, seconds, 0);
  return step.state.soc;
}
