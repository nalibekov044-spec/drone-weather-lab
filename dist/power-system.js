const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const curves = {
  lipo: {
    nominal: 3.7,
    points: [
      [0, 3.2],
      [0.1, 3.5],
      [0.2, 3.65],
      [0.5, 3.8],
      [0.8, 4.0],
      [1, 4.2]
    ]
  },
  lihv: {
    nominal: 3.8,
    points: [
      [0, 3.3],
      [.1, 3.55],
      [.2, 3.7],
      [.5, 3.85],
      [.8, 4.1],
      [1, 4.35]
    ]
  },
  // 0.95: LiFePO4 resting voltages. 3.65 V is the charging voltage, not the resting one: a rested full cell
  // sits near 3.4 V and the plateau is 3.30 to 3.36 V between 40% and 90%.
  lifepo4: {
    nominal: 3.2,
    points: [
      [0, 2.5],
      [.1, 3.0],
      [.2, 3.2],
      [.4, 3.3],
      [.5, 3.31],
      [.8, 3.34],
      [.9, 3.36],
      [1, 3.4]
    ]
  },
  lion: {
    nominal: 3.6,
    points: [
      [0, 2.9],
      [0.1, 3.3],
      [0.2, 3.5],
      [0.5, 3.65],
      [0.8, 3.95],
      [1, 4.2]
    ]
  }
};

// 0.9.7: a discharge curve of your own pack, from the battery tools. It lives only in this browser; a project that
// names it on another computer falls back to LiPo.
export function setCustomCurve(points, nominal) {
  if (!Array.isArray(points) || points.length < 2 || !(nominal > 1 && nominal < 5)) throw Error('curve-invalid');
  curves.custom = {
    nominal,
    points: points.map(([s, v]) => [Number(s), Number(v)])
  };
}

// 0.95: typical energy of a whole pack per kilogram (cells, wrap, wires, connector), Wh/kg.
// 0.97: only real chemistry names; anything else (also "constructor" or "__proto__") falls back to LiPo.
export function chemistryCurve(name) {
  return typeof name === "string" && Object.hasOwn(curves, name) ? curves[name] : curves.lipo;
}

export const packSpecificEnergy = {
  custom: 165,
  lipo: 165,
  lihv: 180,
  lion: 220,
  lifepo4: 110
};
export function packEnergyWh(p) {
  return Math.max(0, p.capacity) / 1000 * batterySeries(p) * (chemistryCurve(p.batteryChemistry)).nominal;
}

export function batterySeries(p) {
  const nominal = (chemistryCurve(p.batteryChemistry)).nominal;
  return clamp(Math.round(Number(p.batteryCells) > 0 ? Number(p.batteryCells) : p.voltage / nominal), 1, 16);
}

export function initialBattery(p) {
  return {
    soc: p.stateOfCharge,
    temperature: p.batteryTemp,
    polarization: 0,
    usedAh: 0,
    outputWh: 0,
    heatWh: 0,
    sourceWh: 0
  };
}

export function openCircuitCellVoltage(soc, chemistry = "lipo") {
  const {
    points
  } = chemistryCurve(chemistry);
  const s = clamp(soc / 100, 0, 1);
  for (let i = 1; i < points.length; i++) {
    const [x, v] = points[i], [previous, voltage] = points[i - 1];
    if (s <= x) return voltage + (v - voltage) * (s - previous) / (x - previous);
  }
  return points.at(-1)[1];
}

// 0.9.7.5: a cold cell cannot give all of its charge: the electrolyte and the electrodes slow down, and the voltage
// under load reaches the cut-off earlier. The share it can still give, by the temperature of the cells (rough: it
// also depends on the current). LiFePO4 follows Bressan et al. (Batteries 11, 439, 2025: 15% less near −10 °C, 35%
// less near −20 °C); for LiPo and Li-ion cells the same order, as typical cell data show. The charge comes back when
// the pack warms up again, in flight or before it.
const COLD_ACCESS = {
  lifepo4: [
    [-30, 0.35],
    [-20, 0.65],
    [-10, 0.85],
    [0, 0.92],
    [15, 1]
  ],
  default: [
    [-30, 0.4],
    [-20, 0.65],
    [-10, 0.85],
    [0, 0.95],
    [15, 1]
  ]
};
export function coldAccess(temperature, chemistry = "lipo") {
  // Own keys only: a chemistry name like "constructor" must not reach Object.prototype.
  const table = Object.prototype.hasOwnProperty.call(COLD_ACCESS, chemistry) ? COLD_ACCESS[chemistry] : COLD_ACCESS
    .default;
  if (!(temperature < table.at(-1)[0])) return 1;
  if (temperature <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++)
    if (temperature <= table[i][0]) {
      const [t0, a0] = table[i - 1], [t1, a1] = table[i];
      return a0 + (a1 - a0) * (temperature - t0) / (t1 - t0);
    }
  return 1;
}

export function batteryCircuit(p, state = initialBattery(p), requestedPower = 0) {
  const chemistry = chemistryCurve(p.batteryChemistry);
  const seriesScale = batterySeries(p);
  const capacityAh = p.capacity / 1000 * clamp((p.batteryHealth ?? 100) / 100, 0.1, 1);
  // 0.9.7.5: the charge out of reach while the cells are cold, in % of the capacity; the voltage curve is read over
  // the charge that is still within reach.
  const coldLocked = (1 - coldAccess(state.temperature, p.batteryChemistry)) * 100;
  const reachable = Math.max(0, (state.soc - coldLocked) / Math.max(1e-9, 1 - coldLocked / 100));
  const openVoltage = seriesScale * openCircuitCellVoltage(reachable, p.batteryChemistry);
  const coldFactor = Math.exp(clamp((20 - state.temperature) * 0.025, -0.35, 1.5));
  const resistance = Math.max(0, p.batteryResistance) * coldFactor * (2 - clamp((p.batteryHealth ?? 100) /
    100, 0.1, 1));
  const polarizationResistance = resistance * 0.35;
  const polarization = Math.max(0, state.polarization || 0);
  const sourceVoltage = Math.max(0, openVoltage - polarization);
  const cutoffVoltage = seriesScale * (p.cellCutoff ?? 3.2);
  const currentRating = capacityAh * p.batteryCRating;
  let currentLimit = Math.max(0, currentRating);
  if (resistance > 1e-12) currentLimit = Math.min(currentLimit, sourceVoltage / (2 * resistance), Math.max(0,
    (sourceVoltage - cutoffVoltage) / resistance));
  if (state.soc <= coldLocked + 1e-9 || state.temperature >= 75 || sourceVoltage <= cutoffVoltage) currentLimit = 0;
  const maximumPower = Math.max(0, currentLimit * (sourceVoltage - resistance * currentLimit));
  const deliveredPower = Math.min(Math.max(0, requestedPower), maximumPower);
  const root = Math.sqrt(Math.max(0, sourceVoltage ** 2 - 4 * resistance * deliveredPower));
  const current = deliveredPower > 0 ? 2 * deliveredPower / Math.max(1e-9, sourceVoltage + root) : 0;
  const terminalVoltage = Math.max(0, sourceVoltage - resistance * current);
  const heat = current * current * resistance + (polarizationResistance > 0 ? polarization * polarization /
    polarizationResistance : 0);
  return {
    openVoltage,
    sourceVoltage,
    terminalVoltage,
    current,
    currentLimit,
    currentRating,
    maximumPower,
    deliveredPower,
    requestedPower,
    resistance,
    polarizationResistance,
    cutoffVoltage,
    capacityAh,
    heat,
    ohmicHeat: current * current * resistance,
    polarizationHeat: polarizationResistance > 0 ? polarization * polarization / polarizationResistance : 0,
    cells: seriesScale,
    nominalVoltage: seriesScale * chemistry.nominal,
    voltageSag: openVoltage - terminalVoltage,
    coldLocked,
    feasible: requestedPower <= maximumPower + 1e-6 && state.soc > 0 && terminalVoltage >= cutoffVoltage -
      1e-6,
    controllerPowered: state.soc > 0 && maximumPower >= (p.avionicsPower ?? 18) && terminalVoltage >= (p
      .controllerCutoff ?? 6)
  };
}

// Exact RC and thermal integration for frozen current, OCV and resistance during a step.
// Flight uses 1/60 s; forecasts compare smaller steps to bound this approximation.
export function stepBattery(state, p, circuit, wind, density, dt) {
  if (!Number.isFinite(dt) || dt < 0) throw new Error("Invalid battery time step");
  if (dt === 0) return {
    ...state
  };
  const capacity = Math.max(1e-9, circuit.capacityAh);
  const current = Math.max(0, circuit.current);
  const activeDt = current > 0 ? Math.min(dt, Math.max(0, state.soc) / 100 * capacity * 3600 / current) : dt;
  const inactiveDt = dt - activeDt;
  const conductance = (0.8 + Math.max(0, wind) * 0.12) * Math.sqrt(Math.max(0.1, density / 1.225));
  const heatCapacity = Math.max(0.005, p.batteryMass ?? 0.8) * 900;
  const k = conductance / heatCapacity,
    tau = 20,
    rp = circuit.polarizationResistance;
  let polarization = Math.max(0, state.polarization || 0),
    temperature = state.temperature;
  let heatJ = 0,
    outputJ = 0;
  const exactLosses = Number.isFinite(circuit.ohmicHeat);
  const integrate = (seconds, amps) => {
    if (seconds <= 0) return;
    const decay = Math.exp(-seconds / tau),
      target = amps * rp,
      transient = polarization - target;
    const integral = rate => -Math.expm1(-rate * seconds) / rate;
    const convolution = rate => Math.abs(k - rate) < 1e-12 ? seconds * Math.exp(-k * seconds) : (Math.exp(-
      rate * seconds) - Math.exp(-k * seconds)) / (k - rate);
    const h0 = exactLosses ? amps * amps * (circuit.resistance + rp) : amps > 0 || current === 0 ? circuit
      .heat : 0;
    const h1 = exactLosses && rp > 0 ? 2 * amps * transient : 0;
    const h2 = exactLosses && rp > 0 ? transient * transient / rp : 0;
    temperature = p.temperature + (temperature - p.temperature) * Math.exp(-k * seconds) +
      (h0 * convolution(0) + h1 * convolution(1 / tau) + h2 * convolution(2 / tau)) / heatCapacity;
    heatJ += h0 * seconds + h1 * integral(1 / tau) + h2 * integral(2 / tau);
    if (exactLosses) outputJ += amps * ((circuit.openVoltage - amps * circuit.resistance - target) *
      seconds - transient * integral(1 / tau));
    else if (amps > 0) outputJ += circuit.deliveredPower * seconds;
    polarization = exactLosses && rp === 0 ? 0 : target + transient * decay;
  };
  integrate(activeDt, current);
  integrate(inactiveDt, 0);
  const usedAh = Math.min(Math.max(0, state.soc) / 100 * capacity, current * activeDt / 3600);
  return {
    soc: Math.max(0, state.soc - usedAh / capacity * 100),
    temperature,
    polarization,
    usedAh: (state.usedAh || 0) + usedAh,
    outputWh: (state.outputWh || 0) + Math.max(0, outputJ) / 3600,
    heatWh: (state.heatWh || 0) + Math.max(0, heatJ) / 3600,
    sourceWh: (state.sourceWh || 0) + (Number.isFinite(circuit.openVoltage) ? current * circuit.openVoltage *
      activeDt / 3600 : outputJ / 3600 + heatJ / 3600)
  };
}

export function escAvailability(temperature) {
  return clamp((135 - temperature) / 40, 0, 1);
}

export function stepESC(temperatures, p, motorPowers, voltage, wind, density, dt) {
  const efficiency = clamp((p.escEfficiency ?? 97) / 100, 0.5, 1);
  const conductance = (0.35 + Math.max(0, wind) * 0.025) * Math.sqrt(Math.max(0.1, density / 1.225));
  return motorPowers.map((power, i) => {
    const loss = Math.max(0, power) * (1 / efficiency - 1);
    const target = p.temperature + loss / conductance;
    return target + ((temperatures[i] ?? p.temperature) - target) * Math.exp(-dt * conductance / 18);
  });
}

// Midpoint coefficients reduce constant-power integration error as current and resistance change.
export function dischargeStep(state, p, watts, wind, density, dt, reserve = 0) {
  if (!Number.isFinite(dt) || dt < 0) throw Error("Invalid battery time step");
  const propagate = seconds => {
    const initial = batteryCircuit(p, state, watts);
    const half = stepBattery(state, p, initial, wind, density, seconds / 2);
    const midpoint = batteryCircuit(p, half, watts);
    return stepBattery(state, p, midpoint, wind, density, seconds);
  };
  if (state.soc <= reserve) return {
    state: {
      ...state
    },
    seconds: 0
  };
  let next = propagate(dt);
  if (next.soc < reserve) {
    let low = 0,
      high = dt;
    for (let i = 0; i < 32; i++) {
      const mid = (low + high) / 2;
      const trial = propagate(mid);
      if (trial.soc < reserve) high = mid;
      else low = mid;
    }
    dt = low;
    next = propagate(dt);
  }
  return {
    state: next,
    seconds: dt
  };
}

// Constant electrical demand; integrates SOC, polarization and cooling until the first limit.
// This is a forecast of this battery model, not a manufacturer endurance rating.
export function forecastBattery(p, start, watts, wind = 0, density = 1.225, options = {}) {
  let state = {
      ...start
    },
    seconds = 0;
  const reserve = clamp(p.reserveCharge ?? 15, 0, 100);
  const dt = options.dt ?? 2,
    maximumSeconds = options.maximumSeconds ?? 21600;
  if (!(Number.isFinite(dt) && Number.isFinite(maximumSeconds) && dt > 0 && maximumSeconds >= 0 && Number
      .isFinite(watts) && watts >= 0)) throw new Error("Invalid battery forecast parameters");
  let reason = "time-limit",
    finalCircuit = batteryCircuit(p, state, watts);
  while (seconds < maximumSeconds) {
    finalCircuit = batteryCircuit(p, state, watts);
    if (state.soc <= reserve + 1e-9) {
      reason = "reserve";
      break;
    }
    if (!finalCircuit.controllerPowered || !finalCircuit.feasible) {
      reason = state.temperature >= 75 ? "temperature" : finalCircuit.sourceVoltage <= finalCircuit
        .cutoffVoltage ? "cutoff" : "power-limit";
      break;
    }
    const toReserve = finalCircuit.current > 0 ? (state.soc - reserve) / 100 * finalCircuit.capacityAh *
      3600 / finalCircuit.current : Infinity;
    const step = Math.min(dt, maximumSeconds - seconds, toReserve);
    const advanced = dischargeStep(state, p, watts, wind, density, step, reserve);
    state = advanced.state;
    seconds += advanced.seconds;
    if (advanced.seconds < 1e-8) {
      reason = "reserve";
      break;
    }
  }
  if (state.soc <= reserve + 1e-9) reason = "reserve";
  finalCircuit = batteryCircuit(p, state, watts);
  return {
    seconds,
    minutes: seconds / 60,
    reason,
    finalState: {
      ...state
    },
    finalSoc: state.soc,
    finalTemperature: state.temperature,
    deliveredWh: state.outputWh - (start.outputWh || 0),
    circuit: finalCircuit
  };
}

export function powerBudget(circuit, motorInputs, efficiencies, escEfficiency, avionicsDemand) {
  const eta = clamp(escEfficiency, 0.5, 1),
    delivered = circuit.deliveredPower;
  const avionics = Math.min(Math.max(0, avionicsDemand), delivered);
  const requestedMotorBus = motorInputs.reduce((sum, v) => sum + Math.max(0, v), 0) / eta;
  const scale = requestedMotorBus > 0 ? Math.min(1, Math.max(0, delivered - avionics) / requestedMotorBus) :
    0;
  const motors = motorInputs.reduce((sum, v) => sum + Math.max(0, v) * scale, 0);
  const shaft = motorInputs.reduce((sum, v, i) => sum + Math.max(0, v) * scale * clamp(efficiencies[i] ?? 1,
    0, 1), 0);
  const esc = motors * (1 / eta - 1),
    motorHeat = motors - shaft;
  const chemical = circuit.current * circuit.openVoltage;
  const polarizationPower = circuit.current * (circuit.openVoltage - circuit.sourceVoltage);
  const rcStorage = polarizationPower - (circuit.polarizationHeat || 0);
  const unassigned = Math.max(0, delivered - avionics - motors / eta);
  return {
    chemical,
    delivered,
    shaft,
    motorHeat,
    esc,
    avionics,
    batteryHeat: circuit.heat,
    rcStorage,
    unassigned,
    balanceError: chemical - shaft - motorHeat - esc - avionics - circuit.heat - rcStorage - unassigned
  };
}
