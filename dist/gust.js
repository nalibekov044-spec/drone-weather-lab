// 0.9.7.5 (plan medium 19): one sharp gust of a given strength and direction, and how the position controller of the
// scene answers it. The drone is a point mass held by the same controller as in the 3D scene (proportional, derivative
// and integral terms from the response time, the sensor delay and the update rate), and the wind force comes from the
// main model at the airflow the drone feels. The gust rises and falls as 1 − cos, the usual shape of a discrete gust.
import {
  calculate,
  relativeAirflow,
  G
} from './physics.js';

// The controller of the scene (app.js uses the same numbers).
export function controllerGains(p) {
  // 0.9.7.5: with the CAD inertia switched on, the time the airframe needs to tilt adds to the reaction.
  const response = Math.max(0.2, p.controlResponse + p.sensorLatency / 1000 + 0.5 / p.controllerRate + Math.max(0,
    Number(p.attitudeLag) || 0));
  return {
    response,
    kp: 1.15 / response,
    kd: 1.7 / Math.sqrt(response),
    ki: 0.14 / response
  };
}

// Gust speed at time t: rises over `rise` seconds, holds for `hold`, falls over `rise`.
export function gustShape(t, amplitude, rise, hold) {
  if (t <= 0) return 0;
  if (t < rise) return amplitude * (1 - Math.cos(Math.PI * t / rise)) / 2;
  if (t < rise + hold) return amplitude;
  if (t < 2 * rise + hold) return amplitude * (1 + Math.cos(Math.PI * (t - rise - hold) / rise)) / 2;
  return 0;
}

// amplitude: gust speed added to the mean wind (m/s); angle: direction of the gust against the mean wind (0 = the
// same way, 90 = across, 180 = against); rise and hold in seconds.
export function gustResponse(p, {
  amplitude = 6,
  angle = 0,
  rise = 0.6,
  hold = 1,
  duration = 10,
  dt = 0.01
} = {}) {
  const gains = controllerGains(p);
  const base = p.windDirection * Math.PI / 180;
  const meanWind = [Math.cos(base) * p.windSpeed, Math.sin(base) * p.windSpeed];
  const gustAngle = base + angle * Math.PI / 180;
  // Start in balance in the mean wind: the integral term already holds the wind force.
  const still = calculate(p);
  const steady = relativeAirflow(p, [0, 0, 0], meanWind);
  const steadyResult = calculate(p, {
    windSpeed: steady.windSpeed,
    windDirection: steady.windDirection
  });
  const steadyAngle = steady.windDirection * Math.PI / 180;
  const mass = still.mass;
  let x = 0,
    y = 0,
    vx = 0,
    vy = 0;
  let ix = steadyResult.windForce * Math.cos(steadyAngle) / Math.max(1e-9, mass * gains.ki),
    iy = steadyResult.windForce * Math.sin(steadyAngle) / Math.max(1e-9, mass * gains.ki);
  ix = Math.max(-25, Math.min(25, ix));
  iy = Math.max(-25, Math.min(25, iy));
  const series = [];
  let peak = 0,
    peakTilt = 0,
    saturated = 0,
    settled = null,
    peakTime = 0;
  const end = 2 * rise + hold;
  for (let t = 0; t <= duration + 1e-9; t += dt) {
    const g = gustShape(t, amplitude, rise, hold);
    const wind = [meanWind[0] + Math.cos(gustAngle) * g, meanWind[1] + Math.sin(gustAngle) * g];
    const relative = relativeAirflow(p, [vx, vy, 0], wind);
    const r = calculate(p, {
      windSpeed: relative.windSpeed,
      windDirection: relative.windDirection
    });
    const a = relative.windDirection * Math.PI / 180;
    const windX = r.windForce * Math.cos(a),
      windY = r.windForce * Math.sin(a);
    ix = Math.max(-25, Math.min(25, ix + x * dt));
    iy = Math.max(-25, Math.min(25, iy + y * dt));
    let cx = -mass * (gains.kp * x + gains.kd * vx + gains.ki * ix);
    let cy = -mass * (gains.kp * y + gains.kd * vy + gains.ki * iy);
    const magnitude = Math.hypot(cx, cy);
    if (magnitude > r.horizontalAuthority && magnitude > 0) {
      cx *= r.horizontalAuthority / magnitude;
      cy *= r.horizontalAuthority / magnitude;
      saturated += dt;
    }
    vx = (vx + (windX + cx) / mass * dt) * Math.pow(0.996, dt * 60);
    vy = (vy + (windY + cy) / mass * dt) * Math.pow(0.996, dt * 60);
    x += vx * dt;
    y += vy * dt;
    const drift = Math.hypot(x, y);
    const tilt = Math.atan2(Math.hypot(cx, cy), r.requiredVertical) * 180 / Math.PI;
    if (drift > peak) {
      peak = drift;
      peakTime = t;
    }
    peakTilt = Math.max(peakTilt, tilt);
    if (t > end && drift < 0.2) {
      if (settled === null) settled = t;
    } else if (drift >= 0.2) settled = null;
    if (Math.round(t / dt) % 5 === 0) series.push({
      t,
      gust: g,
      drift,
      tilt
    });
  }
  return {
    gains,
    peak,
    peakTime,
    peakTilt,
    saturated,
    settled,
    series,
    maxTilt: p.maxTilt ?? 35,
    hoverTilt: Math.atan2(steadyResult.windForce, steadyResult.requiredVertical) * 180 / Math.PI,
    weight: mass * G
  };
}
