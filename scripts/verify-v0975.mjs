// 0.9.7.5 checks (the 0.98 plan). Run: node --experimental-vm-modules scripts/verify-v0975.mjs [section]
// Sections: route, speed, gust, chance, window, forecast, ice, cold, supply, cad, logs, extremes.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const root = path.resolve(import.meta.dirname, '..'), mods = new Map();
async function load(name) {
  const file = path.resolve(root, 'dist', name + '.js');
  if (mods.has(file)) return mods.get(file);
  const pending = (async () => {
    const m = new vm.SourceTextModule(fs.readFileSync(file, 'utf8'));
    await m.link(s => load(s.replace('./', '').replace('.js', '')));
    return m;
  })();
  mods.set(file, pending);
  return pending;
}
async function ns(name) { const m = await load(name); if (m.status !== 'evaluated') await m.evaluate(); return m.namespace; }
const near = (a, b, t, msg = '') => assert(Math.abs(a - b) <= t, `${msg} ${a} versus ${b}`);
const finite = (value, where) => {
  const walk = (v, at) => {
    if (typeof v === 'number') assert(!Number.isNaN(v), `${where}: NaN at ${at}`);
    else if (Array.isArray(v)) v.forEach((x, i) => i < 50 && walk(x, `${at}[${i}]`));
    else if (v && typeof v === 'object' && !ArrayBuffer.isView(v)) for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') walk(x, `${at}.${k}`);
  };
  walk(value, '');
};
const report = { version: '0.9.7.5-beta' };
const only = process.argv[2];
const section = async (name, fn) => { if (only && only !== name) return; await fn(); console.log('ok', name); };
const physics = await ns('physics'), R = await ns('route');
const preset = (name, extra = {}) => ({ ...physics.baseDefaults, ...physics.dronePresets[name], dronePreset: name, ...extra });
const home = { lat: 43.2, lon: 76.9 };

await section('route', async () => {
  // Momentum theory: vertical climb at vh gives vi/vh = (√5 − 1)/2; Leishman's descent fit and the windmill branch.
  near(R.inducedRatio(0, 1), (Math.sqrt(5) - 1) / 2, 1e-6, 'climb at vh');
  near(R.inducedRatio(0, -1), 1 + 1.125 - 1.372 + 1.718 - 0.655, 1e-9, 'descent at vh');
  near(R.inducedRatio(0, -3), 1.5 - Math.sqrt(1.25), 1e-9, 'windmill brake state');
  assert(R.inducedRatio(2, 0) < 0.5, 'forward flight lowers the induced velocity');
  near(R.groundEffect(0.127, 0.127), 1 - 1 / 16, 1e-12, 'ground effect at z = R');
  near(R.groundEffect(0.01, 0.127), 0.75, 1e-12, 'held below R/2');
  // Geometry.
  const east = R.fromXY(home, 3000, 0);
  near(R.distanceM(home, east), 3000, 1, 'distance');
  near(R.bearingDeg(home, east), 90, 0.1, 'course east');
  near(R.maxGroundSpeed(270, R.windVector(6, 270), 13), 7, 1e-9, 'into a 6 m/s wind with 13 m/s of airspeed');
  // A flight out with the wind and back against it: the energy, the stop and its advice.
  const p = preset('survey', { windSpeed: 6, windDirection: 270, altitude: 800 });
  const far = R.fromXY(home, 9000, 0);
  const ok = R.flyRoute(p, { points: [{ ...home, agl: 40, speed: 12, payload: 0.7 }, { ...far, agl: 40, speed: 7, payload: 0.7 }, { ...home, agl: 40, speed: 7, payload: 0.7 }] });
  assert(ok.ok && ok.phases.some(x => x.name === 'takeoff') && ok.phases.at(-1).name === 'landing');
  assert(ok.noReturn.everywhere, 'turning back works on the way out');
  const stop = R.flyRoute(p, { points: [{ ...home, agl: 40, speed: 10, payload: 0.7 }, { ...east, agl: 40, speed: 10, payload: 0.7 }, { ...home, agl: 40, speed: 10, payload: 0.7 }] });
  assert.equal(stop.stopped.code, 'airspeed');
  assert(stop.stopped.maxGround > 0.5 && stop.stopped.maxGround < 10, 'the stop says how slow the leg must be');
  const adapted = R.flyRoute(p, { points: [{ ...home, agl: 40, speed: 10, payload: 0.7 }, { ...east, agl: 40, speed: 10, payload: 0.7 }, { ...home, agl: 40, speed: 10, payload: 0.7 }] }, null, { adaptSpeed: true });
  assert(adapted.ok && adapted.warnings.some(w => w.code === 'slowed-wind'), 'with adaptSpeed the drone slows down into the wind');
  // A ridge: keeping the height climbs over it; a straight line cuts into it.
  const pts = [{ ...home, agl: 40, speed: 8, payload: 0.7 }, { ...far, agl: 40, speed: 8, payload: 0.7 }];
  const ground = R.samplesAlong(pts).map(s => 800 + 300 * Math.exp(-(((s.s - 4500) / 800) ** 2)));
  const over = R.flyRoute(preset('survey', { altitude: 800 }), { points: pts }, ground);
  assert(over.ok && over.phases[1].climbUp > 290, 'climbs over the ridge');
  const cut = R.flyRoute(preset('survey', { altitude: 800 }), { points: pts, mode: 'straight' }, ground);
  assert.equal(cut.stopped?.code, 'terrain');
  // Vertical descent at vh in still air is in the vortex ring band; at 1 m/s it is not.
  const fast = R.flyRoute(preset('survey', { windSpeed: 0 }), { points: [{ ...home, agl: 60, speed: 5 }, { ...R.fromXY(home, 200, 0), agl: 60, speed: 5 }], descentRate: 6 });
  assert(fast.warnings.some(w => w.code === 'vrs-landing'), 'vortex ring warning');
  const slow = R.flyRoute(preset('survey', { windSpeed: 0 }), { points: [{ ...home, agl: 60, speed: 5 }, { ...R.fromXY(home, 200, 0), agl: 60, speed: 5 }], descentRate: 1 });
  assert(!slow.warnings.some(w => w.code === 'vrs-landing'));
  // GPX: route points, a long track thinned to the limit, single quotes; nothing usable is refused.
  const track = `<gpx><trk><trkseg>${Array.from({ length: 400 }, (_, i) => `<trkpt lat='${(43.2 + i * 0.0003).toFixed(6)}' lon="${(76.9 + Math.sin(i / 20) * 0.002).toFixed(6)}"/>`).join('')}</trkseg></trk></gpx>`;
  const thin = R.parseGpx(track);
  assert(thin.length >= 2 && thin.length <= R.ROUTE_LIMITS.points);
  assert.equal(R.parseGpx('<gpx><rte><rtept lat="43.2" lon="76.9"/><rtept lat="43.21" lon="76.91"/></rte></gpx>').length, 2);
  assert.throws(() => R.parseGpx('<gpx></gpx>'), /route-gpx/);
  assert.throws(() => R.checkRoute([home]), /route-short/);
  report.route = { outAndBackMinutes: +(ok.seconds / 60).toFixed(1), landingCharge: +ok.soc.toFixed(1), stopAdviceMs: +stop.stopped.maxGround.toFixed(2), gpxPoints: thin.length };
});

await section('speed', async () => {
  const p = preset('survey', { windSpeed: 6 });
  const still = R.speedSweep(p), head = R.speedSweep(p, { headwind: 6 }), tail = R.speedSweep(p, { headwind: -6 });
  assert(still.endurance.air <= 1, 'constant coefficients: the least power is at hover');
  assert(head.range.air > still.range.air && tail.range.air < still.range.air, 'fly faster into the wind, slower with it');
  assert(head.range.km < still.range.km && tail.range.km > still.range.km);
  const bemt = R.speedSweep({ ...p, rotorModel: 'bemt' });
  assert(bemt.endurance.air >= 4 && bemt.endurance.power < bemt.nodes[0].power, 'the blade element model shows the dip');
  report.speed = { enduranceAirStatic: still.endurance.air, enduranceAirBemt: bemt.endurance.air, rangeAirStill: still.range.air, rangeAirHeadwind: head.range.air, rangeKmStill: +still.range.km.toFixed(1) };
});

await section('gust', async () => {
  const G = await ns('gust');
  const p = preset('survey', { windSpeed: 5 });
  const small = G.gustResponse(p, { amplitude: 3 }), big = G.gustResponse(p, { amplitude: 6 }), huge = G.gustResponse(p, { amplitude: 12, duration: 15 });
  assert(small.peak < big.peak && big.peak < huge.peak, 'stronger gusts carry further');
  assert(big.saturated === 0 && big.settled !== null, 'a 6 m/s gust is held');
  assert(huge.saturated > 0, 'a 12 m/s gust runs out of tilt');
  near(G.gustShape(0.3, 6, 0.6, 1), 3, 1e-9, '1 − cos rise');
  assert.equal(G.controllerGains({ ...p, attitudeLag: 0.5 }).response, G.controllerGains(p).response + 0.5);
  report.gust = { drift6: +big.peak.toFixed(2), tilt6: +big.peakTilt.toFixed(1), drift12: +huge.peak.toFixed(2) };
});

await section('chance', async () => {
  const E = await ns('ensemble');
  // Answers in the Open-Meteo format: the control run without a suffix, members as _member01 …; empty values skipped.
  const data = { hourly: { time: ['2026-12-03T10:00', '2026-12-03T11:00'], wind_speed_10m: [5, 6], wind_speed_10m_member01: [7, 8], wind_speed_10m_member02: [null, 3], wind_direction_10m: [270, 260], wind_direction_10m_member01: [250, 240], wind_direction_10m_member02: [0, 10], wind_gusts_10m: [9, 10], wind_gusts_10m_member01: [11, 12], wind_gusts_10m_member02: [5, 6] } };
  assert.equal(E.ensembleAt(data, 1).length, 3);
  assert.throws(() => E.ensembleAt(data, 0), /ensemble-empty/);
  assert.deepEqual(E.memberKeys(data.hourly, 'wind_speed_10m'), ['wind_speed_10m', 'wind_speed_10m_member01', 'wind_speed_10m_member02']);
  const models = E.modelSeries({ hourly: { time: ['t'], wind_speed_10m_ecmwf_ifs025: [4], wind_speed_10m_icon_seamless: [5] } });
  assert.deepEqual(models.map(m => m.name), ['ECMWF IFS', 'ICON']);
  const a = E.random(5), b = E.random(5);
  assert.equal(a(), b(), 'repeatable runs');
  // The tables give the same energy as the full flight of the route.
  const p = preset('survey', { windSpeed: 6, windDirection: 270, altitude: 800 });
  const far = R.fromXY(home, 7000, 0);
  const flight = R.flyRoute(p, { points: [{ ...home, agl: 40, speed: 10, payload: 0.7 }, { ...far, agl: 40, speed: 8, payload: 0.7, hover: 60 }, { ...home, agl: 40, speed: 8, payload: 0.7 }] });
  const table = E.routeTable(p, flight);
  near(E.routeEnergy(table, 6, 270), flight.wh, flight.wh * 0.005, 'table energy against the full flight');
  const budgetWh = (flight.startSoc - 15) * flight.wh / (flight.startSoc - flight.soc);
  const calm = E.chance(table, [{ wind: 0, direction: 0, gust: 0 }], { budgetWh, runs: 300 });
  assert.equal(calm.chance, 1, 'no wind: always back');
  const storm = E.chance(table, [{ wind: 18, direction: 270, gust: 25 }], { budgetWh, runs: 300, maxHold: 14 });
  assert.equal(storm.wind, 1, 'a storm stops every run');
  const rand = E.random(3);
  const members = Array.from({ length: 31 }, () => { const w = Math.max(0, 6 + 2.5 * E.normal(rand)); return { wind: w, direction: 270 + 25 * E.normal(rand), gust: w * 1.6 }; });
  const c = E.causes(table, members, { budgetWh, maxHold: 13.5, runs: 1000 });
  assert(c.base.chance > 0.5 && c.base.chance < 1 && c.ranked[0].name === 'wind', 'the wind is the main cause here');
  report.chance = { chance: c.base.chance, windFailures: c.base.wind, tables: table.tables, pieces: table.pieces.length };
});

await section('window', async () => {
  const E = await ns('ensemble');
  const p = preset('survey');
  const rows = E.flightWindow(p, [3, 6, 9, 12, 20, 9, 6].map((wind, i) => ({ time: `2026-12-03T${String(8 + i).padStart(2, '0')}:00`, wind, gust: wind * 1.5, temperature: 0, pressureHpa: 900, altitude: 1000 })));
  assert.deepEqual(rows.map(r => r.status), ['green', 'green', 'yellow', 'red', 'red', 'yellow', 'green']);
  assert.deepEqual(E.windows(rows), [[0, 1], [6, 6]]);
  report.window = { limit: +rows[0].limit.toFixed(1) };
});

await section('forecast', async () => {
  // An empty value (null) in the forecast is "no data": the hour is refused instead of being read as calm or 0 °C.
  const W = await ns('lab-095'), E = await ns('ensemble');
  const series = new URL(W.openMeteoUrl(0, 0)).searchParams.get('hourly').split(',');
  const data = { elevation: 900, hourly: { time: ['2026-12-03T10:00', '2026-12-03T11:00'] } };
  for (const key of series) data.hourly[key] = [key.startsWith('wind_direction') ? 270 : key === 'surface_pressure' ? 905 : key === 'relative_humidity_2m' ? 80 : key.startsWith('wind') ? 6 : 1, null];
  assert(W.forecastComplete(data));
  assert.equal(W.weatherFromOpenMeteo(data, 0).values.windSpeed, 6);
  assert.throws(() => W.weatherFromOpenMeteo(data, 1), /weather-format/, 'an empty hour is refused');
  assert(!W.forecastComplete({ hourly: { time: ['t'], wind_speed_10m: 'x' } }), 'a damaged saved copy is not used');
  assert.equal(E.flightWindow(preset('survey'), [{ time: 't', missing: true }])[0].status, 'none');
  report.forecast = { emptyHourRefused: true };
});

await section('ice', async () => {
  const I = await ns('icing');
  assert.equal(I.icingSeverity({ temperature: -3, humidity: 97 }).level, 'moderate');
  assert.equal(I.icingSeverity({ temperature: -2, humidity: 70, precipitation: 2 }).level, 'severe');
  assert.equal(I.icingSeverity({ temperature: 4, humidity: 100 }).level, 'none');
  assert.equal(I.icingSeverity({ temperature: -25, humidity: 100 }).level, 'none');
  assert.equal(I.iceLossAt(5, 'constructor'), 0, 'unknown classes do nothing');
  near(I.iceLossAt(1e6, 'severe'), I.ICE_MAX, 1e-9);
  const p = preset('survey');
  const base = physics.calculate(p), iced = physics.calculate({ ...p, iceLoss: 0.3 }), snowy = physics.calculate({ ...p, snowMass: 0.5 });
  assert(iced.electricalPower > base.electricalPower * 2 && iced.reserve < base.reserve, 'ice costs power and reserve');
  assert(snowy.mass > base.mass + 0.49 && snowy.electricalPower > base.electricalPower);
  let down = null;
  for (let m = 0; m <= 30 && down === null; m += 0.5) if (!physics.calculate(I.weathered(p, m, 'moderate', 0)).feasible) down = m;
  assert(down > 1 && down < 10, 'moderate icing ends the hover within minutes');
  const flight = R.flyRoute(preset('survey', { windSpeed: 3 }), { points: [{ ...home, agl: 40, speed: 6, payload: 0.7 }, { ...R.fromXY(home, 6000, 0), agl: 40, speed: 6, payload: 0.7 }] }, null, { icing: { level: 'severe', snow: 0 } });
  assert.equal(flight.stopped?.code, 'ice');
  // Density altitude: the standard atmosphere is its own density altitude.
  const da = physics.densityAltitude(physics.calculate({ ...p, altitude: 3000, temperatureMode: 'standard', humidity: 0 }).density);
  near(da, 3000, 20, 'density altitude of the standard atmosphere');
  report.ice = { moderateHoverEndsMin: down, densityAltitudeAt3000: Math.round(da) };
});

await section('cold', async () => {
  const ps = await ns('power-system'), eng = await ns('engineering');
  near(ps.coldAccess(-10, 'lifepo4'), 0.85, 1e-9, 'LiFePO4 at −10 °C');
  near(ps.coldAccess(-20, 'lifepo4'), 0.65, 1e-9, 'LiFePO4 at −20 °C');
  assert.equal(ps.coldAccess(25, 'lipo'), 1);
  assert.equal(ps.coldAccess(-10, 'constructor'), ps.coldAccess(-10, 'lipo'), 'own keys only');
  const minutes = T => {
    const p = preset('survey', { temperature: T, temperatureMode: 'manual', batteryTemp: T, windSpeed: 0, reserveCharge: 0 });
    return eng.missionForecast(p, [{ name: 'hover', minutes: 120, speed: 0, altitude: p.altitude, wind: 0 }], { margin: false }).seconds / 60;
  };
  const warm = minutes(20), cold = minutes(-20);
  assert(cold < warm * 0.95, 'a cold pack gives a shorter flight');
  report.cold = { hoverMinutes20C: +warm.toFixed(1), hoverMinutesMinus20C: +cold.toFixed(1) };
});

await section('supply', async () => {
  const S = await ns('supply');
  const p = preset('survey', { windSpeed: 4, windDirection: 270, altitude: 930 });
  const route = { points: [{ ...home, agl: 40, speed: 8, payload: 0.7 }, { ...R.fromXY(home, 1000, 375), agl: 40, speed: 8, payload: 0.7 }], climbRate: 3, descentRate: 1.5 };
  const flight = R.flyRoute(p, route);
  near(S.campDistance(flight), R.routeLength(route.points), 1, 'camp at the last point');
  const direct = S.directPayload(p, flight, route);
  assert(direct > 0.3, 'the quad can take some cargo');
  const plan = S.carrierPlan(p, S.carrierPreset('cargoOcto', p), flight, route, { release: 0.5 });
  assert(plan.drones >= 1 && plan.perSortie >= direct, 'the octocopter carries at least one loaded quad');
  const s3 = S.slingStop(preset('survey'), { length: 3, load: 0.7, speed: 5 });
  near(s3.period, 2 * Math.PI * Math.sqrt(3 / 9.80665), 1e-9, 'pendulum period');
  assert(s3.peakAngle > 10 && Number.isFinite(s3.overshoot));
  const hex = S.twoMotorFailures(preset('industrialHex')), octo = S.twoMotorFailures(preset('cargoOcto'));
  assert.equal(S.twoMotorFailures(preset('survey')), null, 'quadcopters are not checked');
  assert.equal(hex.groups.reduce((n, g) => n + g.pairs, 0), 15);
  assert.equal(octo.groups.reduce((n, g) => n + g.pairs, 0), 28);
  assert(hex.groups.every(g => g.holds === g.pairs), 'the hexacopter preset holds its height with any two motors gone');
  report.supply = { directPayloadKg: +direct.toFixed(2), carrierDrones: plan.drones, slingPeriod3m: +s3.period.toFixed(2), slingSwing3m: +s3.peakAngle.toFixed(1), hexWorstShare: +Math.max(...hex.groups.map(g => g.worstShare)).toFixed(2) };
});

await section('cad', async () => {
  const C = await ns('lab-0975-cad');
  const I = await ns('inertia');
  const t = { directions: [0, 45, 90], tilts: [0, 20], cdA: [[0.1, 0.12], [0.11, 0.13], [0.1, 0.12]] };
  near(physics.cfdDragArea(t, 0, 0), 0.1, 1e-12);
  near(physics.cfdDragArea(t, 22.5, 0), 0.105, 1e-12, 'between directions');
  near(physics.cfdDragArea(t, 180, 0), 0.1, 1e-12, 'from behind = from the front');
  near(physics.cfdDragArea(t, 0, 10 * Math.PI / 180), 0.11, 1e-12, 'between tilts');
  const p = preset('survey', { windSpeed: 10 });
  const plain = physics.calculate(p), table = physics.calculate({ ...p, cfdDrag: { ...t, cdA: t.cdA.map(r => r.map(v => v * 2)) } });
  assert(table.windForce > plain.windForce * 1.4, 'the flight model takes the table');
  assert.equal(physics.calculate({ ...p, cfdDrag: { directions: [0], tilts: [0], cdA: [[-1]] } }).windForce, plain.windForce, 'a broken table is ignored');
  // Unit cube of 1 kg: 1/6 kg·m² about every axis through its centre.
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(([x, y, z]) => [x + 2, y + 3, z - 1]);
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6], [1, 2, 6], [1, 6, 5], [0, 4, 7], [0, 7, 3]];
  const cube = I.meshInertia(Float64Array.from(f.flatMap(tri => tri.flatMap(i => v[i]))), 1);
  for (const key of ['Ixx', 'Iyy', 'Izz']) near(cube[key], 1 / 6, 1e-9, key);
  near(cube.centroid[0], 2.5, 1e-9);
  const whole = I.droneInertia({ mass: 2.4, batteryMass: 0.8, payload: 0.7, rotors: 4, arm: 0.28 });
  assert(whole.yaw > whole.roll && whole.roll > 0.005 && whole.roll < 0.1);
  if (C) {
    const cfg = C.dragRunConfig(preset('survey'), 45, 20, 'fast');
    assert(cfg.rotorThrusts.every(x => x === 0) && cfg.verticalWind > 0 && Math.abs(Math.hypot(cfg.windSpeed, cfg.verticalWind) - C.DRAG_SPEED) < 1e-9);
    near(C.dragFromForce([2, 0, 0], 0, 0, 1.2), 2 / (0.5 * 1.2 * 100), 1e-12);
  }
  report.cad = { cubeInertia: +cube.Ixx.toFixed(4), quadRollInertia: +whole.roll.toFixed(4) };
});

await section('logs', async () => {
  const logs = await ns('flight-logs');
  const samples = await import(pathToFileURL(path.join(root, 'scripts', 'log-samples.mjs')).href);
  const rows = samples.flightProfile();
  const legacy = logs.parseBinaryLog(samples.dataflashLog(rows, { legacy: true }).buffer);
  assert.equal(legacy.messages[0], 'CURR');
  near(legacy.rows[100].voltage, rows[100].voltage, 0.006, 'volts from hundredths');
  near(legacy.rows[100].current, rows[100].current, 0.006, 'amperes from hundredths');
  // A message named like an Object method must not reach Object.prototype.
  const bytes = samples.dataflashLog(rows);
  const text = Buffer.from(bytes);
  const at = text.indexOf('CTUN');
  text.write('toSt', at, 'latin1');
  assert.doesNotThrow(() => logs.parseBinaryLog(new Uint8Array(text).buffer));
  report.logs = { legacyRows: legacy.rows.length };
});

await section('extremes', async () => {
  // Every preset in frost, heat, at 4000 m and in a 15 m/s wind: no NaN anywhere in the new calculations.
  const G = await ns('gust'), S = await ns('supply'), E = await ns('ensemble');
  const weather = { frost: { temperature: -25, temperatureMode: 'manual', batteryTemp: -25 }, heat: { temperature: 45, temperatureMode: 'manual', batteryTemp: 45 }, high: { altitude: 4000, temperatureMode: 'standard' }, wind: { windSpeed: 15 } };
  let cases = 0;
  for (const name of Object.keys(physics.dronePresets))
    for (const [label, extra] of Object.entries(weather)) {
      const p = preset(name, extra);
      finite(physics.calculate(p), `${name} ${label} calculate`);
      finite(R.speedSweep(p, { maxAir: 20 }), `${name} ${label} speed`);
      const f = R.flyRoute(p, { points: [{ ...home, agl: 30, speed: 6, payload: p.payload }, { ...R.fromXY(home, 800, 0), agl: 30, speed: 6, payload: p.payload }] });
      finite({ seconds: f.seconds, wh: f.wh, soc: f.soc, noReturn: f.noReturn?.s }, `${name} ${label} route`);
      finite(G.gustResponse(p, { amplitude: 4, duration: 4 }).peak, `${name} ${label} gust`);
      finite(S.slingStop(p, { length: 2, load: 0.5, speed: 4, duration: 5 }).peakAngle, `${name} ${label} sling`);
      if (p.rotors >= 6) finite(S.twoMotorFailures(p).groups, `${name} ${label} failures`);
      finite(E.flightWindow(p, [{ time: 't', wind: p.windSpeed, gust: p.windSpeed * 1.5, temperature: p.temperature, pressureHpa: 900, altitude: p.altitude }]), `${name} ${label} window`);
      cases++;
    }
  report.extremes = { cases };
});

if (!only) fs.writeFileSync(path.join(root, 'verification-v0975.json'), JSON.stringify(report, null, 2) + '\n');
