// 0.9.7.5 (plan 0.98.3): supplying a camp, a load on a cable and two failed motors.
import {
  flyRoute,
  samplesAlong,
  distanceM
} from './route.js';
import {
  calculate,
  rotorPlanPositions,
  G,
  dronePresets,
  baseDefaults
} from './physics.js';
import {
  cgAllocation
} from './engineering.js';
import {
  controllerGains
} from './gust.js';

// ---------- Supplying a camp ----------
// The way to the camp is the calculated route up to its last point, or up to the point farthest from the start when
// the route comes back home. A trip flies there with cargo, drops it (30 s over the camp) and flies the same way back
// empty. With a carrier, a big drone lifts several supply drones (each with its cargo) part of the way, lets them go
// and flies back; the supply drones start there with full batteries, deliver and fly all the way home.

// Distance along the calculated route to the camp.
export function campDistance(flight) {
  const {
    points,
    samples
  } = flight;
  const back = distanceM(points[0], points.at(-1)) < 150;
  if (!back) return samples.at(-1).s;
  let far = 0;
  samples.forEach((s, k) => {
    if (distanceM(points[0], s) > distanceM(points[0], samples[far])) far = k;
  });
  return samples[far].s;
}

// Position and ground height at distance s along the calculated route.
function along(flight, s) {
  const {
    samples,
    heights
  } = flight;
  let k = 0;
  while (k + 1 < samples.length - 1 && samples[k + 1].s < s) k++;
  const a = samples[k],
    b = samples[Math.min(samples.length - 1, k + 1)];
  const f = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
    ground: heights[k] + (heights[Math.min(heights.length - 1, k + 1)] - heights[k]) * f,
    leg: a.leg
  };
}

// A trip along the route between distances `from` and `to` and back to `home`, with the waypoints of the route in
// between, and ground heights read from the calculated route (no new download). `outbound` and `inbound` payloads.
export function tripRoute(flight, {
  from = 0,
  to,
  home = 0,
  outbound,
  inbound = 0,
  drop = 30
}) {
  const base = flight.points;
  const marks = flight.samples.filter(s => s.f === 0 && s.s > from + 1 && s.s < to - 1).map(s => s.s);
  const cut = (s, extra) => {
    const at = along(flight, s),
      w = base[Math.min(base.length - 1, at.leg)];
    return {
      lat: at.lat,
      lon: at.lon,
      agl: w.agl,
      speed: w.speed,
      hover: 0,
      payload: outbound,
      ...extra,
      s
    };
  };
  const out = [cut(from), ...marks.map(s => cut(s)), cut(to, {
    hover: drop,
    payload: inbound
  })];
  const backMarks = flight.samples.filter(s => s.f === 0 && s.s > home + 1 && s.s < to - 1).map(s => s.s).reverse();
  const back = [...backMarks.map(s => cut(s, {
    payload: inbound
  })), cut(home, {
    payload: inbound
  })];
  const points = [...out, ...back];
  // Ground heights at the samples of the new route: by distance along the original one.
  const samples = samplesAlong(points);
  const ground = samples.map(sample => {
    const i = sample.leg,
      f = sample.f;
    const s = points[i].s + (points[Math.min(points.length - 1, i + 1)].s - points[i].s) * f;
    return along(flight, s).ground;
  });
  return {
    points: points.map(({
      s,
      ...w
    }) => w),
    ground
  };
}

const flies = (p, trip, route) => {
  const f = flyRoute(p, {
    ...route,
    points: trip.points
  }, trip.ground, {
    noReturn: false,
    adaptSpeed: true
  });
  return f.ok && f.soc >= (p.reserveCharge ?? 15) ? f : null;
};

// The largest value in [low, high] for which ok(value) holds (ok must be monotone), to `step`.
function largest(ok, low, high, step) {
  if (!ok(low)) return null;
  if (ok(high)) return high;
  while (high - low > step) {
    const mid = (low + high) / 2;
    if (ok(mid)) low = mid;
    else high = mid;
  }
  return low;
}

// The heaviest cargo the drone can take to the camp and still come back with the reserve.
export function directPayload(p, flight, route, maxPayload = 60) {
  const to = campDistance(flight);
  return largest(payload => Boolean(flies(p, tripRoute(flight, {
    to,
    outbound: payload
  }), route)), 0, maxPayload, 0.02);
}

// A carrier (another drone type) and supply drones released at a share `release` of the way.
export function carrierPlan(p, carrier, flight, route, {
  release = 0.6,
  maxPayload = 60
} = {}) {
  const to = campDistance(flight),
    at = to * release;
  const supply = largest(payload => Boolean(flies(p, tripRoute(flight, {
    from: at,
    to,
    outbound: payload
  }), route)), 0, maxPayload, 0.02);
  if (supply === null) return {
    release,
    supply: null,
    drones: 0
  };
  const each = p.mass + supply;
  let drones = 0;
  for (let n = 1; n <= 12; n++) {
    if (!flies(carrier, tripRoute(flight, {
        to: at,
        outbound: n * each,
        inbound: 0,
        drop: 20
      }), route)) break;
    drones = n;
  }
  return {
    release,
    supply,
    drones,
    perSortie: drones * supply
  };
}

export function carrierPreset(name = 'cargoOcto', p = {}) {
  return {
    ...baseDefaults,
    ...dronePresets[name],
    dronePreset: name,
    windSpeed: p.windSpeed ?? 0,
    windDirection: p.windDirection ?? 0,
    temperature: p.temperature ?? baseDefaults.temperature,
    temperatureMode: p.temperatureMode ?? baseDefaults.temperatureMode,
    pressureMode: p.pressureMode ?? baseDefaults.pressureMode,
    pressureHpa: p.pressureHpa ?? baseDefaults.pressureHpa,
    humidity: p.humidity ?? baseDefaults.humidity,
    altitude: p.altitude ?? baseDefaults.altitude,
    payload: 0
  };
}

// ---------- A load on a cable (plan medium 15) ----------
// The drone flies at `speed` and the position controller of the scene stops it; the load hangs on a cable of length
// `length` and swings (a pendulum with a little air damping). The drone and the load move along one line.
export function slingStop(p, {
  length = 3,
  load = p.payload,
  speed = 5,
  duration = 20,
  dt = 0.005
} = {}) {
  const gains = controllerGains(p);
  const r = calculate({
    ...p,
    payload: 0,
    windSpeed: 0
  });
  const M = Math.max(0.05, r.mass),
    m = Math.max(0, load);
  const authority = r.horizontalAuthority * (M + m) / M;
  let x = 0,
    v = speed,
    th = 0,
    w = 0,
    ix = 0;
  let peakAngle = 0,
    overshoot = 0,
    calm = null,
    saturated = 0;
  const series = [];
  for (let t = 0; t <= duration + 1e-9; t += dt) {
    ix = Math.max(-25, Math.min(25, ix + x * dt));
    let F = -(M + m) * (gains.kp * x + gains.kd * v + gains.ki * ix);
    if (Math.abs(F) > authority) {
      F = Math.sign(F) * authority;
      saturated += dt;
    }
    // Cart and pendulum: (M + m) a + m l (θ'' cos θ − θ'² sin θ) = F; l θ'' + a cos θ + g sin θ = −c θ'.
    const c = 0.08,
      s = Math.sin(th),
      co = Math.cos(th);
    const denominator = M + m - m * co * co;
    const a = (F + m * length * w * w * s + m * co * (G * s + c * w)) / denominator;
    const alpha = (-a * co - G * s - c * w) / length;
    v += a * dt;
    x += v * dt;
    w += alpha * dt;
    th += w * dt;
    const angle = Math.abs(th) * 180 / Math.PI;
    peakAngle = Math.max(peakAngle, angle);
    overshoot = Math.max(overshoot, Math.abs(x));
    if (t > 1 && angle < 5 && Math.abs(x) < 0.3) {
      if (calm === null) calm = t;
    } else calm = null;
    if (Math.round(t / dt) % 10 === 0) series.push({
      t,
      x,
      angle: th * 180 / Math.PI
    });
  }
  const period = 2 * Math.PI * Math.sqrt(length / G);
  const controllerPeriod = 2 * Math.PI / Math.sqrt(gains.kp);
  return {
    period,
    controllerPeriod,
    resonance: Math.abs(period / controllerPeriod - 1) < 0.3,
    peakAngle,
    overshoot,
    calm,
    saturated,
    loadShare: m / (M + m),
    series
  };
}

// ---------- Two failed motors (plan medium 18) ----------
// Every pair of motors of a hexacopter or an octocopter, with the motor-limited mixer of the scene: does the drone
// still hold its height, its attitude and its heading? Pairs are grouped by how far apart they sit on the frame.
export function twoMotorFailures(p) {
  const n = p.rotors;
  if (n < 6) return null;
  const r = calculate({
    ...p,
    windSpeed: 0
  });
  const positions = rotorPlanPositions(p);
  const cap = r.hardwareMaxThrust / Math.max(1e-9, r.requiredThrust);
  const groups = new Map();
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const caps = Array.from({
        length: n
      }, (_, k) => k === i || k === j ? 0 : cap);
      const a = cgAllocation([0, 0], positions, caps, r.requiredThrust);
      const gap = Math.min(j - i, n - (j - i));
      const holds = a.thrustError > -0.01,
        level = a.momentResidual < 0.02 * r.requiredThrust * (p.frameSize / 2000),
        heading = Math.abs(a.yawError) < 0.02;
      const g = groups.get(gap) || {
        gap,
        pairs: 0,
        holds: 0,
        level: 0,
        heading: 0,
        worstShare: 0,
        worstDeficit: 0,
        example: [i, j]
      };
      g.pairs++;
      g.holds += holds;
      g.level += level;
      g.heading += heading;
      g.worstShare = Math.max(g.worstShare, Math.max(...a.shares));
      g.worstDeficit = Math.min(g.worstDeficit, a.thrustError);
      groups.set(gap, g);
    }
  // Emergency landing: below the vortex-ring band and not faster than 2 m/s; time and energy from 30 m.
  const vh = Math.sqrt(r.requiredThrust / (2 * r.density * r.diskArea * (n - 2) / n));
  const descent = Math.min(2, 0.35 * vh);
  return {
    cap,
    groups: [...groups.values()].sort((a, b) => a.gap - b.gap),
    descent,
    landingSeconds: 30 / descent,
    // If the thrust is short, the drone sinks; its body drag limits the speed (rough, the vortex ring makes it worse).
    sinkSpeed: deficit => Math.sqrt(2 * Math.max(0, -deficit) * r.requiredThrust / Math.max(1e-6, r.density * r
      .effectiveCd * (r.dragAreas?.top ?? p.dragArea)))
  };
}
