// 0.97: propeller by blade element momentum theory (BEMT).
// Each blade is cut into annuli. On every annulus the blade element force (lift and drag of the airfoil at the local
// angle of attack) must equal the momentum the annulus gives to the air. In edgewise flow (a multirotor in wind or in
// forward flight) the element forces are averaged over the turn of the blade and the momentum uses Glauert's form,
// 4πρ·r·v·√(V_edge² + (V_axial + v)²). With V_edge = 0 this is the usual axial BEMT. Prandtl's tip loss is included,
// swirl in the wake is not (a few per cent of power at the speeds of a multirotor). The airfoil is a smooth model of a
// thin cambered section at low Reynolds numbers: linear lift up to stall, then a blend to a flat plate. Its five numbers
// were fitted on four APC Slow Flyer propellers of the UIUC data site; leaving each propeller out of the fit in turn,
// the error on the one left out was 2 to 6% for three of them and 16% for the 9 × 4.7.
//
// Coefficients follow the UIUC propeller data site: CT = T / (ρ n² D⁴), CP = P / (ρ n³ D⁵), J = V / (n D).

export const DEFAULT_POLAR = Object.freeze({
  // Fitted once on four UIUC APC Slow Flyer propellers (static and wind tunnel runs near 5 000 RPM), then left alone.
  cl0: 0.65, // lift at zero angle: zero lift at about -6.6° from the blade angle of the UIUC geometry files
  cla: 5.6, // lift slope per radian, 0.9 · 2π
  clmax: 1.3,
  clmin: -0.45,
  cd0: 0.020, // drag at the drag bucket, Re = 100 000
  cd2: 0.030,
  clcd0: 0.65,
  reRef: 100000,
  reExp: -0.4 // drag grows at low Reynolds numbers
});

export function airfoil(alpha, re, polar = DEFAULT_POLAR) {
  const { cl0, cla, clmax, clmin, cd0, cd2, clcd0, reRef, reExp } = polar;
  const reFactor = Math.pow(Math.max(5000, re) / reRef, reExp);
  const aMax = (clmax - cl0) / cla,
    aMin = (clmin - cl0) / cla;
  if (alpha >= aMin && alpha <= aMax) {
    const cl = cl0 + cla * alpha;
    return { cl, cd: (cd0 + cd2 * (cl - clcd0) ** 2) * reFactor };
  }
  // Stalled: over 8° the section turns into a flat plate (Cl = sin 2α, Cd = 2 sin²α).
  const edge = alpha > aMax ? aMax : aMin;
  const clEdge = cl0 + cla * edge,
    cdEdge = (cd0 + cd2 * (clEdge - clcd0) ** 2) * reFactor;
  const t = Math.min(1, Math.abs(alpha - edge) / 0.14);
  const clPlate = Math.sin(2 * alpha),
    cdPlate = Math.max(cdEdge, 2 * Math.sin(alpha) ** 2 + cdEdge);
  return { cl: clEdge * (1 - t) + clPlate * t, cd: cdEdge * (1 - t) + cdPlate * t };
}

// Blade geometry: stations of r/R, c/R and the blade angle β in degrees (the UIUC geometry files use this layout).
export function parseGeometry(text) {
  const rows = String(text).split(/\r?\n/).map(line => line.trim().split(/[\s,;]+/).map(Number))
    .filter(row => row.length >= 3 && row.slice(0, 3).every(Number.isFinite));
  if (rows.length < 4) throw Error('bemt-geometry');
  const stations = rows.map(([x, c, beta]) => ({ x, c, beta }));
  for (let i = 1; i < stations.length; i++)
    if (!(stations[i].x > stations[i - 1].x)) throw Error('bemt-geometry');
  if (!(stations[0].x > 0 && stations.at(-1).x <= 1.0001 && stations.every(s => s.c > 0 && s.c < 0.6 && Math.abs(s
      .beta) < 89))) throw Error('bemt-geometry');
  return stations;
}

// A typical two-blade propeller when only the size is known: the mean chord of the four UIUC APC Slow Flyer blades
// above, and the blade angle from the geometric pitch, β = atan(P / 2πr) - 1.3° (the mean offset of those blades).
const MEAN_CHORD = [0.114, 0.134, 0.157, 0.177, 0.195, 0.208, 0.218, 0.224, 0.227, 0.226, 0.220, 0.211, 0.198, 0.180,
  0.159, 0.133, 0.090, 0.046];
export function genericGeometry(diameterIn, pitchIn, chordScale = 1) {
  return MEAN_CHORD.map((c, i) => {
    const x = Math.round((0.15 + 0.05 * i) * 100) / 100,
      r = x * diameterIn / 2;
    return { x, c: c * chordScale, beta: Math.atan(pitchIn / (2 * Math.PI * r)) * 180 / Math.PI - 1.3 };
  });
}

function interpolate(stations, x, key) {
  if (x <= stations[0].x) return stations[0][key];
  for (let i = 1; i < stations.length; i++)
    if (x <= stations[i].x) {
      const a = stations[i - 1],
        b = stations[i],
        t = (x - a.x) / (b.x - a.x);
      return a[key] + (b[key] - a[key]) * t;
    }
  return stations.at(-1)[key];
}

// Thrust, torque and power of one propeller. state: rpm, vAxial (m/s through the disk in the direction of the thrust
// flow, as in climb or a wind tunnel), vEdge (m/s in the disk plane), rho (kg/m³), nu (m²/s).
export function rotorPerformance(blade, state) {
  const { diameterM, blades = 2, stations, polar = DEFAULT_POLAR, tipLoss = true } = blade;
  const R = diameterM / 2,
    rpm = state.rpm,
    rho = state.rho ?? 1.204,
    nu = state.nu ?? 1.5e-5;
  const omega = rpm * 2 * Math.PI / 60,
    n = rpm / 60;
  const vAxial = state.vAxial || 0,
    vEdge = Math.abs(state.vEdge || 0);
  if (!(omega > 0 && R > 0)) return { thrust: 0, torque: 0, power: 0, ct: 0, cp: 0, j: 0, mu: 0 };
  const hub = stations[0].x,
    annuli = 24,
    turns = vEdge > 0.005 * omega * R ? 16 : 1;
  let thrust = 0,
    torque = 0;
  for (let i = 0; i < annuli; i++) {
    // Cosine spacing: finer near the tip where the load changes fastest.
    const x0 = hub + (1 - hub) * (1 - Math.cos(Math.PI / 2 * i / annuli)),
      x1 = hub + (1 - hub) * (1 - Math.cos(Math.PI / 2 * (i + 1) / annuli));
    const x = (x0 + x1) / 2,
      r = x * R,
      dr = (x1 - x0) * R;
    const chord = interpolate(stations, x, 'c') * R,
      beta = interpolate(stations, x, 'beta') * Math.PI / 180;
    const element = v => {
      let dT = 0,
        dQ = 0;
      for (let k = 0; k < turns; k++) {
        const psi = (k + 0.5) / turns * 2 * Math.PI;
        const ut = omega * r + vEdge * Math.sin(psi),
          up = vAxial + v;
        if (ut <= 0) continue; // reversed flow near the hub on the retreating side: ignored
        const phi = Math.atan2(up, ut),
          w2 = ut * ut + up * up;
        const { cl, cd } = airfoil(beta - phi, Math.sqrt(w2) * chord / nu, polar);
        const q = 0.5 * rho * w2 * chord * dr;
        dT += q * (cl * Math.cos(phi) - cd * Math.sin(phi));
        dQ += q * (cl * Math.sin(phi) + cd * Math.cos(phi)) * r;
      }
      return { dT: dT * blades / turns, dQ: dQ * blades / turns };
    };
    const lossAt = v => {
      if (!tipLoss) return 1;
      const phi = Math.atan2(Math.abs(vAxial + v) + 1e-6, omega * r);
      const f = blades / 2 * (R - r) / (r * Math.sin(phi));
      return Math.max(0.05, 2 / Math.PI * Math.acos(Math.min(1, Math.exp(-f))));
    };
    const momentum = v => 4 * Math.PI * r * rho * v * Math.sqrt(vEdge * vEdge + (vAxial + v) ** 2) * lossAt(v) * dr;
    const gap = v => element(v).dT - momentum(v);
    let v = 0;
    if (gap(0) > 0) {
      let hi = Math.max(1, omega * r * 0.2);
      for (let k = 0; k < 40 && gap(hi) > 0; k++) hi *= 2;
      let lo = 0;
      for (let k = 0; k < 50; k++) {
        const mid = (lo + hi) / 2;
        if (gap(mid) > 0) lo = mid;
        else hi = mid;
      }
      v = (lo + hi) / 2;
    }
    const e = element(v);
    thrust += e.dT;
    torque += e.dQ;
  }
  const power = torque * omega,
    D = diameterM;
  return {
    thrust,
    torque,
    power,
    ct: thrust / (rho * n * n * D ** 4),
    cp: power / (rho * n ** 3 * D ** 5),
    j: vAxial / (n * D),
    mu: vEdge / (omega * R)
  };
}

// How the thrust and power coefficients change with the airflow, relative to the static propeller at the same RPM.
// mu = V_edge / (ΩR), lambda = V_axial / (ΩR). The table is computed once per pitch ratio and interpolated.
const ratioTables = new Map();
const MU = [0, 0.03, 0.06, 0.09, 0.12, 0.16, 0.2, 0.25, 0.3, 0.35, 0.4];
const LAMBDA = [-0.06, -0.03, 0, 0.02, 0.04, 0.06, 0.09, 0.12, 0.16, 0.2, 0.25];

export function inflowRatioTable(pitchRatio) {
  const key = Math.round(Math.min(1.2, Math.max(0.2, pitchRatio)) * 100) / 100;
  if (ratioTables.has(key)) return ratioTables.get(key);
  // A 10-inch reference blade at a typical 0.75R Reynolds number; only ratios are used, so the size hardly matters.
  const blade = { diameterM: 0.254, blades: 2, stations: genericGeometry(10, 10 * key) };
  const rpm = 6000,
    tip = rpm * 2 * Math.PI / 60 * 0.127;
  const reference = rotorPerformance(blade, { rpm });
  const table = MU.map(mu => LAMBDA.map(lambda => {
    const r = rotorPerformance(blade, { rpm, vEdge: mu * tip, vAxial: lambda * tip });
    return { t: r.ct / reference.ct, p: r.cp / reference.cp };
  }));
  const entry = { key, table, reference };
  ratioTables.set(key, entry);
  return entry;
}

function bracket(list, value) {
  const v = Math.min(list.at(-1), Math.max(list[0], value));
  let i = 0;
  while (i < list.length - 2 && v > list[i + 1]) i++;
  return { i, t: (v - list[i]) / (list[i + 1] - list[i]) };
}

// Factors for thrust and power at the same RPM. Outside the table the nearest edge is used.
export function inflowFactors(pitchRatio, mu, lambda) {
  const { table } = inflowRatioTable(pitchRatio);
  const a = bracket(MU, Math.abs(mu)),
    b = bracket(LAMBDA, lambda);
  const mix = key => {
    const v00 = table[a.i][b.i][key],
      v01 = table[a.i][b.i + 1][key],
      v10 = table[a.i + 1][b.i][key],
      v11 = table[a.i + 1][b.i + 1][key];
    return (1 - a.t) * ((1 - b.t) * v00 + b.t * v01) + a.t * ((1 - b.t) * v10 + b.t * v11);
  };
  return { thrust: Math.max(0.02, mix('t')), power: Math.max(0.05, mix('p')) };
}
