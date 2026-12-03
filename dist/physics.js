import {
  inflowFactors
} from "./bemt.js";
import {
  maximumTipSpeed
} from "./calculation-tools.js";
import {
  batteryCircuit,
  initialBattery,
  escAvailability,
  batterySeries
} from "./power-system.js";
import {
  builderDefaults,
  designGeometry,
  geometryFor
} from "./drone-builder.js";
import {
  thermalAvailability
} from "./systems.js";
import {
  motorSpec,
  motorPoint,
  motorConstants,
  limitedRpm,
  ESC_MODULATION
} from "./motor-model.js";
export const G = 9.80665;
export const INCH = 0.0254;

export const dronePresets = {
  survey: {
    label: "Камерный квадрокоптер",
    style: "survey",
    mass: 2.4,
    payload: 0.7,
    frameSize: 560,
    rotors: 4,
    diameter: 15,
    pitch: 5.2,
    dragArea: 0.13,
    dragCoefficient: 0.95,
    propEfficiency: 86,
    rpm: 4800,
    maxRpm: 7200,
    motorMaxPower: 420,
    motorEfficiency: 88,
    voltage: 22.2,
    capacity: 10000,
    batteryResistance: 0.018,
    batteryMass: 1.3,
    motorKv: 330,
    motorResistance: 0.085,
    motorIdleCurrent: 1.1
  },
  racing: {
    label: "Гоночный FPV",
    style: "racing",
    mass: 0.58,
    payload: 0.04,
    frameSize: 220,
    rotors: 4,
    diameter: 5.1,
    // 0.95: a three-blade 5.1 × 4.7 FPV propeller with coefficients fitted to T-MOTOR F60 PRO V + T5147 bench
    // data. The two-blade fit gave about half the thrust, so the racer had a thrust-to-weight of 3 instead of ~10.
    // 0.9.7: refitted on the whole table, 20 to 100% throttle, with equal weight on every row (before only 20% and
    // 40%; at full throttle the thrust came out 4% low and at 80% 6% low). Now the thrust is within 7% on every row
    // and 3% on average, the power within 9% and 3.5% on average. Ct still grows with RPM in the table (Reynolds
    // number), which a constant coefficient cannot follow: +7% at 20% throttle, -3% at full throttle.
    pitch: 4.7,
    calibratedProps: true,
    ct: 0.2052,
    cp: 0.1351,
    batteryCRating: 75,
    dragArea: 0.026,
    dragCoefficient: 0.72,
    propEfficiency: 100,
    rpm: 16800,
    maxRpm: 30000,
    motorMaxPower: 780,
    motorEfficiency: 80,
    voltage: 22.2,
    capacity: 1300,
    batteryResistance: 0.03,
    batteryMass: 0.2,
    motorKv: 1950,
    motorResistance: 0.045,
    motorIdleCurrent: 1.1
  },
  industrialHex: {
    label: "Промышленный гексакоптер",
    style: "industrialHex",
    mass: 5.2,
    payload: 1.8,
    frameSize: 920,
    rotors: 6,
    diameter: 21,
    // 0.9.7: the T-MOTOR P21 × 6.3 carbon propeller with Ct and Cp from its test table, which has a torque column, so
    // the propeller power is measured without any motor model. The 0.95 values came from the general formula for a
    // 21 × 7 and gave 23% more thrust and 55% more power at the same RPM (bug 17).
    pitch: 6.3,
    calibratedProps: true,
    ct: 0.0618,
    cp: 0.01685,
    dragArea: 0.27,
    dragCoefficient: 1.08,
    propEfficiency: 100,
    // Same thrust reserve at the commanded speed as in 0.95: the new propeller needs 11% more RPM for the same thrust.
    rpm: 3800,
    // Full throttle of this Kv 150 motor with the P21 × 6.3 by its datasheet model: 5 700 RPM. For comparison,
    // T-MOTOR MN6007II KV160 with the same propeller reaches 5 716 RPM at 47.3 V.
    maxRpm: 5700,
    motorMaxPower: 880,
    motorEfficiency: 87,
    voltage: 44.4,
    capacity: 10000,
    batteryResistance: 0.03,
    batteryMass: 2.6,
    motorKv: 150,
    motorResistance: 0.12,
    motorIdleCurrent: 0.6
  },
  cargoOcto: {
    label: "Грузовой октокоптер",
    style: "cargoOcto",
    mass: 11,
    payload: 6,
    frameSize: 1450,
    rotors: 8,
    diameter: 30,
    pitch: 10,
    dragArea: 0.58,
    dragCoefficient: 1.18,
    propEfficiency: 82,
    rpm: 2400,
    maxRpm: 3600,
    motorMaxPower: 1800,
    motorEfficiency: 86,
    voltage: 51.8,
    capacity: 16000,
    batteryResistance: 0.025,
    batteryMass: 5,
    motorKv: 100,
    motorResistance: 0.07,
    motorIdleCurrent: 1
  }
};

export const baseDefaults = {
  ...builderDefaults,
  dronePreset: "survey",
  ...dronePresets.survey,
  windSpeed: 6,
  windDirection: 35,
  gusts: 25,
  gustFrequency: 0.8,
  turbulence: 20,
  verticalWind: 0,
  rainRate: 0,
  temperature: 15,
  altitude: 500,
  humidity: 45,
  pressureMode: "auto",
  pressureHpa: 954,
  icing: "none",
  stateOfCharge: 100,
  batteryTemp: 20,
  payloadX: 0,
  payloadY: 0,
  controlResponse: 0.7,
  maxTilt: 35,
  windTransition: 1.2,
  batteryCRating: 25,
  // 0.94: defaults for calibrated propellers follow the new power model (15 × 5.2 propeller).
  ct: 0.091,
  cp: 0.0223,
  motorModel: "rated",
  // 0.97: "bemt" makes thrust and power of the propellers depend on the airflow through them (blade element theory).
  rotorModel: "static",
  calibratedProps: false,
  batteryCells: 0,
  batteryChemistry: "lipo",
  batteryHealth: 100,
  cellCutoff: 3.2,
  reserveCharge: 15,
  temperatureMode: "manual",
  escCurrentLimit: 60,
  escEfficiency: 97,
  avionicsPower: 18,
  controllerCutoff: 6,
  controllerRate: 100,
  sensorLatency: 10
};

export const graphVariables = {
  windSpeed: {
    label: "Скорость ветра",
    unit: "м/с",
    min: 0,
    max: 40,
    step: 0.5
  },
  rpm: {
    label: "Обороты винтов",
    unit: "об/мин",
    min: 1000,
    max: 24000,
    step: 100
  },
  mass: {
    label: "Масса корпуса",
    unit: "кг",
    min: 0.2,
    max: 20,
    step: 0.1
  },
  payload: {
    label: "Полезная нагрузка",
    unit: "кг",
    min: 0,
    max: 15,
    step: 0.1
  },
  diameter: {
    label: "Диаметр винта",
    unit: "дюйм",
    min: 3,
    max: 32,
    step: 0.5
  },
  motorMaxPower: {
    label: "Мощность мотора",
    unit: "Вт",
    min: 80,
    max: 2500,
    step: 20
  },
  altitude: {
    label: "Высота",
    unit: "м",
    min: 0,
    max: 6000,
    step: 100
  },
  temperature: {
    label: "Температура",
    unit: "°C",
    min: -40,
    max: 55,
    step: 1
  },
  rainRate: {
    label: "Интенсивность дождя",
    unit: "мм/ч",
    min: 0,
    max: 80,
    step: 1
  }
};

export const graphMetrics = {
  reserve: {
    label: "Запас тяги",
    unit: "%",
    formula: "R = (Tavailable / Trequired − 1) · 100%"
  },
  tilt: {
    label: "Наклон",
    unit: "°",
    formula: "θ = atan2(Fwind, Fvertical)"
  },
  flightMinutes: {
    label: "Время полёта",
    unit: "мин",
    formula: "t[min] ≈ 60 · Qusable[Ah] / Iinitial[A]"
  },
  electricalPower: {
    label: "Мощность",
    unit: "Вт",
    formula: "Pbus = Σ(Pshaft / ηmotor) / ηESC + Pavionics"
  },
  powerLoad: {
    label: "Загрузка моторов",
    unit: "%",
    formula: "L = max(Lflight, Lcommand)"
  },
  rpmPowerLimit: {
    label: "Доступный RPM",
    unit: "об/мин",
    formula: "RPMmax = 60 · ∛(Pshaft,max / (CₚρD⁵))"
  },
  availableThrust: {
    label: "Доступная тяга",
    unit: "Н",
    formula: "T = Σ Cₜρn²D⁴"
  },
  windForce: {
    label: "Сила ветра",
    unit: "Н",
    formula: "F = ½ρC𝒹Av²"
  },
  maxWind: {
    label: "Предел ветра",
    unit: "м/с",
    formula: "vmax = √(2Fhorizontal / (ρCdA))"
  },
  thrustToWeight: {
    label: "Тяга / вес",
    unit: "×",
    formula: "Tavailable / (mg)"
  },
  diskLoading: {
    label: "Нагрузка на диск",
    unit: "Н/м²",
    formula: "DL = mg / ΣAdisk"
  },
  tipMach: {
    label: "Число Маха конца лопасти",
    unit: "×",
    formula: "Mtip,max = √((πDn + Vplane)² + Vaxis²) / a"
  },
  terminalVoltage: {
    label: "Напряжение под нагрузкой",
    unit: "В",
    formula: "U = Voc − Up − I·R0; Pbus = U·I"
  }
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// 0.9.7.5: density altitude (m): where the standard atmosphere has this density. 44 330.8 m and 0.234969 follow
// from the ISA troposphere (lapse rate 6.5 K/km): ρ/ρ0 = (1 − h/44 330.8)^4.2559.
export function densityAltitude(rho) {
  return 44330.8 * (1 - Math.pow(Math.max(1e-6, rho) / 1.225, 0.234969));
}

export function pressureFromAltitude(altitude) {
  return 101325 * Math.pow(Math.max(0.12, 1 - 2.25577e-5 * altitude), 5.25588);
}

export function atmosphere(parameters) {
  const temperatureK = parameters.temperature + 273.15;
  const pressure = parameters.pressureMode === "manual" ?
    parameters.pressureHpa * 100 :
    pressureFromAltitude(parameters.altitude);
  const saturationVaporPressure = 610.94 * Math.exp((17.625 * parameters.temperature) / (parameters
    .temperature + 243.04));
  const vaporPressure = clamp(parameters.humidity / 100 * saturationVaporPressure, 0, pressure * 0.99);
  const dryPressure = pressure - vaporPressure;
  const density = dryPressure / (287.05 * temperatureK) + vaporPressure / (461.495 * temperatureK);
  return {
    pressure,
    density,
    temperatureK,
    vaporPressure
  };
}

function icingEfficiency(icing) {
  if (icing === "moderate") return 0.76;
  if (icing === "trace") return 0.91;
  return 1;
}

export function rotorPositions(count, radius = 1) {
  return Array.from({
    length: count
  }, (_, index) => {
    const angle = index * Math.PI * 2 / count + (count === 4 ? Math.PI / 4 : 0);
    return {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      angle
    };
  });
}

// Rotor centres in the horizontal plane, metres from the frame centre: x = X axis, y = Z axis.
export function rotorPlanPositions(p, design = p.dronePreset === "custom" ? geometryFor(p) : null) {
  return design ? design.rotors.map(r => ({
    x: r.x * design.worldScale,
    y: r.z * design.worldScale
  })) : rotorPositions(p.rotors, p.frameSize / 2000);
}

// 0.9.7.5 (plan 0.98.4): a drag table from the CFD (cdA in m² for wind directions 0…90° and drone tilts). Directions
// are folded into 0…90° (the frame is taken as symmetric), values are interpolated linearly and the tilt is held
// within the table. The flight model works with Cd × area, so the table enters as cdA / Cd.
export function cfdDragArea(table, windDirection, tiltRadians) {
  const fold = ((windDirection % 180) + 180) % 180,
    d = fold > 90 ? 180 - fold : fold;
  const {
    directions,
    tilts,
    cdA
  } = table;
  const at = (list, value) => {
    if (value <= list[0]) return [0, 0];
    for (let i = 1; i < list.length; i++)
      if (value <= list[i]) return [i - 1, (value - list[i - 1]) / (list[i] - list[i - 1])];
    return [list.length - 1, 0];
  };
  const tilt = Math.abs(tiltRadians) * 180 / Math.PI;
  const [i, fi] = at(directions, d),
    [j, fj] = at(tilts, tilt);
  const value = (a, b) => cdA[Math.min(directions.length - 1, a)][Math.min(tilts.length - 1, b)];
  const lo = value(i, j) * (1 - fj) + value(i, j + 1) * fj,
    hi = value(i + 1, j) * (1 - fj) + value(i + 1, j + 1) * fj;
  return Math.max(1e-5, lo * (1 - fi) + hi * fi);
}
const validCfd = t => t && Array.isArray(t.directions) && Array.isArray(t.tilts) && Array.isArray(t.cdA) && t.cdA
  .length === t.directions.length && t.cdA.every(row => row.length === t.tilts.length && row.every(v => v > 0));

// Projected area against the tilt of the drone, for the drag in calculate() and rotorInflow().
function areaAtTiltFor(p, areas, windDirection) {
  if (validCfd(p.cfdDrag)) return radians => cfdDragArea(p.cfdDrag, windDirection, radians) / Math.max(0.05, p
    .dragCoefficient);
  return radians => areas.imported ? areas.frontal * Math.abs(Math.cos(radians)) + areas.top * Math.abs(Math.sin(
    radians)) : p.dragArea * (1 + 0.55 * Math.sin(radians));
}

export function dragAreas(p, windDirection = p.windDirection || 0) {
  if (validCfd(p.cfdDrag)) {
    const base = dragAreas({
      ...p,
      cfdDrag: null
    }, windDirection);
    return {
      frontal: cfdDragArea(p.cfdDrag, windDirection, 0) / Math.max(0.05, p.dragCoefficient),
      top: base.top,
      imported: base.imported,
      cfd: true
    };
  }
  const cad = p.cadAerodynamics;
  if (!cad?.horizontal?.length) return {
    frontal: p.dragArea,
    top: p.dragArea * 0.72,
    imported: false
  };
  const angle = ((windDirection % 180) + 180) % 180 / 180 * cad.horizontal.length;
  const i = Math.floor(angle),
    f = angle - i;
  return {
    frontal: cad.horizontal[i] * (1 - f) + cad.horizontal[(i + 1) % cad.horizontal.length] * f,
    top: cad.top,
    imported: true
  };
}

export function relativeAirflow(p, velocity = [0, 0, 0], wind = null) {
  const angle = p.windDirection * Math.PI / 180;
  const vector = wind || [Math.cos(angle) * p.windSpeed, Math.sin(angle) * p.windSpeed];
  const x = vector[0] - velocity[0],
    z = vector[1] - velocity[1];
  return {
    windSpeed: Math.hypot(x, z),
    windDirection: Math.atan2(z, x) * 180 / Math.PI,
    verticalWind: p.verticalWind - velocity[2],
    vector: [x, z]
  };
}

// 0.94: static propeller coefficients from the pitch ratio (pitch / diameter).
// The thrust coefficient is the earlier fit. Up to 0.93 the power coefficient was 0.045 + 0.04 · pitch ratio,
// about 2.5 times the measured value: a 15 × 5 propeller had a figure of merit near 0.26, while bench data
// for a 15 × 5 carbon propeller on 6S (T-MOTOR MN4014 test reports MN.00025 and MN.00026) gives 0.68–0.73.
// Now Cp follows from Ct and a figure of merit: 0.68 for low-pitch multirotor propellers, falling to 0.45
// at a pitch ratio of 0.9 (high-pitch FPV propellers, 0.41–0.44 in T-MOTOR F60 PRO V data).
// FM = Ct^1.5 / (Cp · √(π/2)) is defined with the default propeller state (86%), which the user scales.
export const PROP_REFERENCE_STATE = 0.86;
export function figureOfMerit(pitchRatio) {
  return clamp(0.68 - 0.406 * (pitchRatio - 1 / 3), 0.4, 0.72);
}
export function propCoefficients(pitchRatio) {
  const ratio = clamp(pitchRatio, 0.18, 0.95);
  const ct = 0.078 + 0.038 * ratio;
  const s = PROP_REFERENCE_STATE;
  const cp = (ct * s) ** 1.5 * s / (figureOfMerit(ratio) * Math.sqrt(Math.PI / 2));
  return {
    ct,
    cp,
    figureOfMerit: figureOfMerit(ratio)
  };
}

// 0.97: airflow through the propellers of a drone holding its position in wind, and what it does to the
// coefficients. The drone leans into the wind by the same angle as in calculate(); the wind then crosses the disk
// edgewise (V cos tilt) and passes through it (V sin tilt, minus an updraft). The hover RPM is found again with the
// new thrust coefficient, three passes are enough.
export function rotorInflow(p, rho, weight, diameterM, ctStatic, pitchRatio, options = {}) {
  const windSpeed = options.windSpeed ?? p.windSpeed;
  const verticalWind = options.verticalWind ?? p.verticalWind;
  const effectiveCd = p.dragCoefficient * (1 + p.rainRate * 0.003 + (p.icing === "moderate" ? 0.16 : p.icing ===
    "trace" ? 0.06 : 0));
  const areas = dragAreas(p, options.windDirection ?? p.windDirection);
  const areaAtTilt = areaAtTiltFor(p, areas, options.windDirection ?? p.windDirection);
  const vertical = Math.max(0, weight - 0.5 * rho * effectiveCd * areas.top * verticalWind * Math.abs(
    verticalWind));
  let area = areas.frontal,
    tilt = 0;
  for (let i = 0; i < 32; i++) {
    tilt = Math.atan2(0.5 * rho * effectiveCd * area * windSpeed ** 2, vertical);
    const next = areaAtTilt(tilt);
    if (Math.abs(next - area) < 1e-10) break;
    area = (next + area) / 2;
  }
  const thrust = Math.hypot(vertical, 0.5 * rho * effectiveCd * area * windSpeed ** 2) / Math.max(1, p.rotors);
  const vEdge = Math.abs(windSpeed * Math.cos(tilt) + verticalWind * Math.sin(tilt));
  const vAxial = windSpeed * Math.sin(tilt) - verticalWind * Math.cos(tilt);
  let factors = {
      thrust: 1,
      power: 1
    },
    rpm = 0;
  for (let pass = 0; pass < 3; pass++) {
    const n = Math.sqrt(thrust / Math.max(1e-9, ctStatic * factors.thrust * rho * diameterM ** 4));
    rpm = n * 60;
    const tipSpeed = Math.max(1, Math.PI * diameterM * n);
    factors = inflowFactors(pitchRatio, vEdge / tipSpeed, vAxial / tipSpeed);
  }
  const tipSpeed = Math.max(1, Math.PI * diameterM * rpm / 60);
  return {
    ...factors,
    tilt: tilt * 180 / Math.PI,
    vEdge,
    vAxial,
    mu: vEdge / tipSpeed,
    lambda: vAxial / tipSpeed,
    hoverRpm: rpm
  };
}

export function calculate(parameters, options = {}) {
  const p = {
    ...baseDefaults,
    ...parameters
  };
  if (p.temperatureMode === "standard") p.temperature = 15 - 0.0065 * p.altitude;
  const batteryState = options.batteryState || initialBattery(p);
  const supply = batteryCircuit({
    ...p,
    cellCutoff: Math.max(p.cellCutoff, p.controllerCutoff / batterySeries(p))
  }, batteryState);
  const escEfficiency = clamp(p.escEfficiency / 100, 0.5, 1);
  const avionicsPower = p.avionicsPower + p.rainRate * 0.45;
  const design = p.dronePreset === "custom" ? geometryFor(p) : null;
  if (design) p.frameSize = design.frameSize;
  const atmosphereResult = atmosphere(p);
  const rho = atmosphereResult.density;
  // 0.9.7.5: snow stuck on the frame (kg) adds to the mass; see icing.js.
  const mass = p.mass + p.payload + Math.max(0, Number(p.snowMass) || 0);
  const weight = mass * G;
  const diameterM = p.diameter * INCH;
  const pitchRatio = clamp(p.pitch / p.diameter, 0.18, 0.95);
  const rainEfficiency = clamp(1 - p.rainRate * 0.0015, 0.86, 1);
  const surfaceEfficiency = p.propEfficiency / 100 * icingEfficiency(p.icing) * rainEfficiency;
  const coefficients = propCoefficients(pitchRatio);
  // 0.9.7.5: ice that grows on the blades over time (icing.js): the thrust coefficient falls by the loss and the
  // power coefficient rises three times as fast, as in icing-tunnel tests of small propellers.
  const iceLoss = clamp(Number(p.iceLoss) || 0, 0, 0.9);
  const staticThrustCoefficient = (p.calibratedProps ? p.ct : coefficients.ct) * surfaceEfficiency * (1 - iceLoss);
  const staticPowerCoefficient = (p.calibratedProps ? p.cp : coefficients.cp) / clamp(surfaceEfficiency,
    0.5, 1) * (1 + 3 * iceLoss);
  // 0.97: with the blade element model the coefficients follow the airflow at the hover point in wind.
  const rotorFlow = p.rotorModel === "bemt" ? rotorInflow(p, rho, weight, diameterM, staticThrustCoefficient,
    pitchRatio, options) : null;
  const thrustCoefficient = staticThrustCoefficient * (rotorFlow?.thrust ?? 1);
  const powerCoefficient = staticPowerCoefficient * (rotorFlow?.power ?? 1);
  const motorEfficiency = clamp(p.motorEfficiency / 100, 0.35, 0.98);
  const motorHealths = Array.from({
    length: p.rotors
  }, (_, index) => clamp(options.motorHealths?.[index] ?? 1, 0, 1));
  // 0.93: a hot motor keeps drawing power but converts less of it into torque (magnets weaken),
  // so overload heats it further instead of being throttled by a hidden protection.
  // 0.94: with the datasheet motor model the efficiency comes from Kv, R and I0 at each operating point,
  // and heat acts through the winding resistance and the magnet flux instead of a fixed factor.
  const datasheet = p.motorModel === "datasheet";
  const motorTempsNow = motorHealths.map((_, index) => options.motorTemps?.[index] ?? p.temperature);
  const specs = datasheet ? motorHealths.map(health => motorSpec(p, health)) : null;
  const shaftAt = rpm => powerCoefficient * rho * (Math.max(0, rpm) / 60) ** 3 * diameterM ** 5;
  const magnetFactors = motorHealths.map((_, index) => datasheet ? motorConstants(specs[index], motorTempsNow[
    index]).magnet : thermalAvailability(motorTempsNow[index]));
  let motorEfficiencies = motorHealths.map((health, index) => motorEfficiency * (0.72 + 0.28 * health) *
    magnetFactors[index]);
  const healthSum = motorHealths.reduce((sum, h) => sum + h, 0);
  // 0.93: rated motor power is the continuous rating, not a hard ceiling. Hard limits are the ESC current,
  // the battery and the maximum RPM; running above the rating is possible and overheats the motor.
  let shaftPowerLimits = motorHealths.map((health, index) => {
    const escLimit = p.escCurrentLimit * supply.openVoltage * escEfficiency * escAvailability(options
      .escTemps?.[index] ?? p.temperature);
    const share = Math.max(0, supply.maximumPower - avionicsPower) * health / Math.max(1e-9, healthSum) *
      escEfficiency;
    return supply.controllerPowered ? Math.min(escLimit, share) * health ** 1.25 * motorEfficiencies[index] : 0;
  });
  // Solve the shared bus voltage and each ESC input current together at full capacity.
  // The battery share caps total power even when the requested RPM is excessive.
  for (let iteration = 0; iteration < 40; iteration++) {
    const demand = shaftPowerLimits.reduce((sum, power, i) => sum + power / Math.max(0.1, motorEfficiencies[
      i]), 0) / escEfficiency + avionicsPower;
    const bus = batteryCircuit(p, batteryState, demand);
    let error = 0;
    shaftPowerLimits = shaftPowerLimits.map((previous, i) => {
      const health = motorHealths[i];
      const escLimit = p.escCurrentLimit * bus.terminalVoltage * escEfficiency * escAvailability(options
        .escTemps?.[i] ?? p.temperature);
      const share = Math.max(0, supply.maximumPower - avionicsPower) * health / Math.max(1e-9,
        healthSum) * escEfficiency;
      const next = supply.controllerPowered ? Math.min(escLimit, share) * health ** 1.25 *
        motorEfficiencies[i] : 0;
      error = Math.max(error, Math.abs(next - previous));
      return (previous + next) * 0.5;
    });
    if (error < 1e-7) break;
  }
  // 0.94: datasheet motors. The highest speed is where either the motor voltage reaches what the ESC can apply
  // (Kv and the loaded bus voltage) or the input power reaches the ESC current or the battery share.
  let voltageRpmLimits = null;
  if (datasheet) {
    let limits = motorHealths.map(() => 0),
      bus = batteryCircuit(p, batteryState, 0);
    for (let iteration = 0; iteration < 30; iteration++) {
      const next = motorHealths.map((health, i) => {
        if (!supply.controllerPowered || health <= 0.02) return 0;
        const escLimit = p.escCurrentLimit * bus.terminalVoltage * escEfficiency * escAvailability(options
          .escTemps?.[i] ?? p.temperature);
        const share = Math.max(0, supply.maximumPower - avionicsPower) * health / Math.max(1e-9, healthSum) *
          escEfficiency;
        return limitedRpm(specs[i], shaftAt, bus.terminalVoltage * ESC_MODULATION, Math.min(escLimit, share),
          motorTempsNow[i], p.maxRpm);
      });
      const demand = next.reduce((sum, rpm, i) => sum + motorPoint(specs[i], rpm, shaftAt(rpm), motorTempsNow[i])
        .input, 0) / escEfficiency + avionicsPower;
      const error = Math.max(...next.map((rpm, i) => Math.abs(rpm - limits[i])));
      limits = iteration ? next.map((rpm, i) => (rpm + limits[i]) / 2) : next;
      bus = batteryCircuit(p, batteryState, demand);
      if (error < 0.05) break;
    }
    voltageRpmLimits = limits;
    shaftPowerLimits = limits.map(shaftAt);
  }
  const rpmPowerLimits = shaftPowerLimits.map(limit => 60 * Math.cbrt(limit / Math.max(1e-9,
    powerCoefficient * rho * diameterM ** 5)));
  const rpmPowerLimit = Math.min(...rpmPowerLimits);
  const windSpeed = options.windSpeed ?? p.windSpeed;
  const verticalWind = options.verticalWind ?? p.verticalWind;
  const commandedRpms = options.motorRpms?.length ?
    options.motorRpms.slice(0, p.rotors) :
    Array.from({
      length: p.rotors
    }, () => p.rpm);
  while (commandedRpms.length < p.rotors) commandedRpms.push(p.rpm);

  const effectiveRpms = commandedRpms.map((rpm, index) => clamp(rpm, 0, Math.min(p.maxRpm, rpmPowerLimits[
    index])));
  const requestedShaftPowers = commandedRpms.map(rpm => powerCoefficient * rho * (Math.max(0, rpm) / 60) **
    3 * diameterM ** 5);
  const thrusts = effectiveRpms.map(rpm => {
    const n = rpm / 60;
    return thrustCoefficient * rho * n ** 2 * diameterM ** 4;
  });
  const shaftPowers = effectiveRpms.map(rpm => powerCoefficient * rho * (rpm / 60) ** 3 * diameterM ** 5);
  const motorPoints = datasheet ? effectiveRpms.map((rpm, i) => motorPoint(specs[i], rpm, shaftPowers[i],
    motorTempsNow[i])) : null;
  if (datasheet) motorEfficiencies = motorPoints.map(point => point.efficiency);
  const availableThrust = thrusts.reduce((sum, value) => sum + value, 0);
  const hardwareMaxThrust = rpmPowerLimits.reduce((sum, limit) => {
    const maxN = Math.min(p.maxRpm, limit) / 60;
    return sum + thrustCoefficient * rho * maxN ** 2 * diameterM ** 4;
  }, 0);
  const effectiveCd = p.dragCoefficient * (1 + p.rainRate * 0.003 + (p.icing === "moderate" ? 0.16 : p
    .icing === "trace" ? 0.06 : 0));
  const areas = dragAreas(p, options.windDirection ?? p.windDirection);
  const verticalArea = areas.top;
  const areaAtTilt = areaAtTiltFor(p, areas, options.windDirection ?? p.windDirection);
  const verticalAirForce = 0.5 * rho * effectiveCd * verticalArea * verticalWind * Math.abs(verticalWind);
  const verticalDemand = weight - verticalAirForce;
  const requiredVertical = Math.max(0, verticalDemand);
  let projectedArea = areas.frontal;
  let windForce = 0;
  let tilt = 0;
  for (let iteration = 0; iteration < 32; iteration += 1) {
    windForce = 0.5 * rho * effectiveCd * projectedArea * windSpeed ** 2;
    tilt = Math.atan2(windForce, requiredVertical) * 180 / Math.PI;
    const nextArea = areaAtTilt(tilt * Math.PI / 180);
    if (Math.abs(nextArea - projectedArea) < 1e-10) {
      projectedArea = nextArea;
      break;
    }
    projectedArea = (nextArea + projectedArea) / 2;
  }
  windForce = 0.5 * rho * effectiveCd * projectedArea * windSpeed ** 2;
  const requiredThrust = Math.hypot(requiredVertical, windForce);
  tilt = Math.atan2(windForce, requiredVertical) * 180 / Math.PI;
  const reserve = (availableThrust / Math.max(1e-9, requiredThrust) - 1) * 100;
  const hardwareReserve = (hardwareMaxThrust / Math.max(1e-9, requiredThrust) - 1) * 100;
  const tiltLimitedHorizontal = requiredVertical * Math.tan((p.maxTilt ?? 35) * Math.PI / 180);
  const thrustLimitedHorizontal = Math.sqrt(Math.max(0, availableThrust ** 2 - requiredVertical ** 2));
  const horizontalAuthority = Math.min(tiltLimitedHorizontal, thrustLimitedHorizontal);
  const authorityTilt = Math.atan2(horizontalAuthority, requiredVertical);
  const maxProjectedArea = areaAtTilt(authorityTilt);
  const maxWind = horizontalAuthority > 0 ?
    Math.sqrt((2 * horizontalAuthority) / Math.max(0.0001, rho * effectiveCd * maxProjectedArea)) :
    0;
  const diskArea = p.rotors * Math.PI * (diameterM / 2) ** 2;
  const inducedPower = requiredThrust ** 1.5 / Math.sqrt(Math.max(0.001, 2 * rho * diskArea));
  const hoverRpm = 60 * Math.sqrt(requiredThrust / Math.max(1e-9, p.rotors * thrustCoefficient * rho *
    diameterM ** 4));
  const hoverShaftPower = p.rotors * powerCoefficient * rho * (hoverRpm / 60) ** 3 * diameterM ** 5;
  const perMotorHoverPower = hoverShaftPower / Math.max(1, p.rotors);
  const hoverMotorPoints = datasheet ? specs.map((spec, i) => motorPoint(spec, hoverRpm, perMotorHoverPower,
    motorTempsNow[i])) : null;
  const propulsionPower = datasheet ? hoverMotorPoints.reduce((sum, point) => sum + point.input, 0) :
    motorEfficiencies.reduce((sum, efficiency) => sum + perMotorHoverPower / Math.max(
    0.1, efficiency), 0);
  const electricalPower = propulsionPower / escEfficiency + avionicsPower;
  // Loads are input power relative to the rated power: above 100% the motor is overloaded and heats up.
  const ratedPower = Math.max(1, p.motorMaxPower);
  const systemPowerLimit = motorHealths.length * ratedPower;
  const motorLoadPercents = shaftPowers.map((power, index) => Math.min(5000, power / Math.max(0.1,
    motorEfficiencies[index]) / ratedPower * 100));
  const batteryFactor =
  1; // Temperature affects resistance and voltage, not a second hidden capacity multiplier.
  const battery = batteryCircuit(p, batteryState, electricalPower);
  const usableChargeAh = battery.capacityAh * Math.max(0, batteryState.soc - p.reserveCharge) / 100;
  const usableEnergyWh = battery.nominalVoltage * usableChargeAh * batteryFactor;
  const {
    terminalVoltage,
    current
  } = battery;
  const resistance = battery.resistance;
  const batteryCurrentLimit = battery.currentRating;
  const batteryFeasible = battery.feasible;
  const requiredPowerLoad = propulsionPower / Math.max(1, systemPowerLimit) * 100;
  const commandPowerLoad = Math.max(...motorLoadPercents);
  const powerLoad = Math.max(requiredPowerLoad, commandPowerLoad);
  const tiltFeasible = tilt <= (p.maxTilt ?? 35) + 1e-6;
  const thrustFeasible = availableThrust >= requiredThrust;
  // Feasible means the hardware can physically produce hover; an overloaded motor can still hover while heating.
  const powerFeasible = rpmPowerLimits.every(limit => hoverRpm <= Math.min(p.maxRpm, limit) + 1e-6);
  const motorOverload = requiredPowerLoad > 100 + 1e-6;
  const commandLimited = commandedRpms.some((rpm, index) => rpm > Math.min(p.maxRpm, rpmPowerLimits[index]) +
    1e-6);
  const feasible = verticalDemand >= 0 && thrustFeasible && tiltFeasible && powerFeasible &&
    batteryFeasible && battery.controllerPowered;
  const flightMinutes = feasible ? usableChargeAh * batteryFactor / Math.max(0.001, current) * 60 : 0;
  const supportedVerticalThrust = Math.min(requiredVertical, availableThrust);
  const downwashSpeed = Math.sqrt(Math.max(0, supportedVerticalThrust) / Math.max(0.001, 2 * rho * diskArea));
  const commandedElectricalPower = shaftPowers.reduce((sum, value, index) => sum + value / Math.max(0.1,
    motorEfficiencies[index]), 0) / escEfficiency + avionicsPower;
  const requestedElectricalPower = requestedShaftPowers.reduce((sum, value, index) => sum + value / Math.max(
    0.1, motorEfficiencies[index]), 0) / escEfficiency + avionicsPower;
  const airSoundSpeed = Math.sqrt(1.4 * 287.05 * atmosphereResult.temperatureK);
  const tipSpeed = maximumTipSpeed(Math.PI * diameterM * Math.max(...effectiveRpms) / 60, windSpeed,
    verticalWind, tilt * Math.PI / 180);
  const tipMach = tipSpeed / airSoundSpeed;
  const propOverlap = design ? design.clearance < 0 : diameterM > p.frameSize / 1000 * Math.sin(Math.PI / p
    .rotors);
  const rotorThrusts = thrusts.map(t => t * Math.min(1, requiredVertical / Math.max(1e-9, availableThrust)));

  const positions = rotorPlanPositions(p, design);
  let rollMoment = 0;
  let pitchMoment = 0;
  let yawMoment = 0;
  // 0.92: thrust pushes up and weight pushes down, so their moments have opposite signs.
  // Moments use the hover share of each rotor thrust: in position hold the motors carry the weight,
  // not the full commanded thrust. A centre of gravity offset can now be cancelled by uneven thrust.
  rotorThrusts.forEach((thrust, index) => {
    rollMoment -= positions[index].y * thrust;
    pitchMoment += positions[index].x * thrust;
  });
  thrusts.forEach((thrust, index) => {
    const omega = effectiveRpms[index] * Math.PI / 30;
    yawMoment += (index % 2 ? -1 : 1) * (omega > 0 ? shaftPowers[index] / omega : 0);
  });
  if (Array.isArray(p.customCG) && p.customCG.length === 3 && p.customCG.every(Number.isFinite)) {
    rollMoment += p.mass * G * p.customCG[2];
    pitchMoment -= p.mass * G * p.customCG[0];
  }
  rollMoment += p.payload * G * (p.payloadY / 100);
  pitchMoment -= p.payload * G * (p.payloadX / 100);
  const imbalanceMoment = Math.hypot(rollMoment, pitchMoment);
  const balancePercent = clamp(100 - imbalanceMoment / Math.max(0.01, weight * p.frameSize / 2000) * 100, 0,
    100);

  return {
    ...atmosphereResult,
    mass,
    weight,
    diameterM,
    surfaceEfficiency,
    effectiveCd,
    projectedArea,
    dragAreas: areas,
    thrustCoefficient,
    powerCoefficient,
    rotorFlow,
    motorHealths,
    motorEfficiencies,
    shaftPowerLimits,
    rpmPowerLimits,
    thrusts,
    shaftPowers,
    requestedShaftPowers,
    commandedRpms,
    effectiveRpms,
    availableThrust,
    hardwareMaxThrust,
    rpmPowerLimit,
    windForce,
    verticalAirForce,
    requiredVertical,
    verticalDemand,
    requiredThrust,
    tilt,
    reserve,
    hardwareReserve,
    horizontalAuthority,
    authorityTilt: authorityTilt * 180 / Math.PI,
    maxProjectedArea,
    maxWind,
    diskArea,
    inducedPower,
    hoverShaftPower,
    propulsionPower,
    electricalPower,
    commandedElectricalPower,
    requestedElectricalPower,
    systemPowerLimit,
    flightMinutes,
    current,
    terminalVoltage,
    voltageSag: battery.voltageSag,
    batteryCurrentLimit,
    batteryFeasible,
    battery,
    batteryState,
    escEfficiency,
    avionicsPower,
    usableEnergyWh,
    tipSpeed,
    tipMach,
    airSoundSpeed,
    propOverlap,
    rotorThrusts,
    dynamicPressure: 0.5 * rho * windSpeed ** 2,
    farWakeSpeed: downwashSpeed * 2,
    batteryHeat: battery.heat,
    powerLoad,
    requiredPowerLoad,
    commandPowerLoad,
    motorLoadPercents,
    downwashSpeed,
    hoverRpm,
    thrustToWeight: availableThrust / weight,
    diskLoading: weight / Math.max(0.001, diskArea),
    rollMoment,
    pitchMoment,
    yawMoment,
    imbalanceMoment,
    balancePercent,
    batteryFactor,
    feasible,
    thrustFeasible,
    powerFeasible,
    motorOverload,
    commandLimited,
    magnetFactors,
    ratedPower,
    motorModel: datasheet ? "datasheet" : "rated",
    motorPoints,
    hoverMotorPoints,
    voltageRpmLimits,
    // 0.94: true when the motor voltage (Kv × bus voltage) caps the speed below the command.
    voltageLimited: datasheet && commandedRpms.some((rpm, i) => rpm > voltageRpmLimits[i] + 1 &&
      voltageRpmLimits[i] < p.maxRpm - 1),
    tiltFeasible,
    icingRisk: p.temperature <= 3 && p.temperature >= -15 && p.rainRate > 0 && p.icing === "none",
    // 0.9.7.5: the altitude of the standard atmosphere with the same air density.
    densityAltitude: densityAltitude(rho),
    iceLoss
  };
}

export function graphSeries(parameters, variableName, metricName, from, to, samples = 90, options = {}) {
  if (!Number.isInteger(samples) || samples < 2 || samples > 1000 || !Number.isFinite(from) || !Number
    .isFinite(to)) throw new Error("Invalid graph range or sample count");
  const points = [];
  for (let index = 0; index < samples; index += 1) {
    const ratio = index / (samples - 1);
    const x = from + (to - from) * ratio;
    const trial = {
      ...parameters,
      [variableName]: x
    };
    const trialRpms = variableName === "rpm" ?
      Array.from({
        length: trial.rotors
      }, () => x) :
      options.motorRpms;
    const result = calculate(trial, {
      motorRpms: trialRpms,
      motorHealths: options.motorHealths,
      motorTemps: options.motorTemps,
      batteryState: options.batteryState,
      escTemps: options.escTemps
    });
    points.push({
      x,
      y: result[metricName],
      result
    });
  }
  return points.filter(point => Number.isFinite(point.y));
}

// 0.94: what each motor really draws at its actual speed and shaft power (flight uses only the hover share,
// the stand uses the command). Rated model: fixed efficiency. Datasheet model: Kv, R, I0 and temperature.
export function motorDraw(parameters, result, rpms, shafts, temperatures = [], healths = []) {
  const p = {
    ...baseDefaults,
    ...parameters
  };
  if (p.motorModel !== "datasheet") return shafts.map((shaft, i) => {
    const efficiency = Math.max(0.1, result.motorEfficiencies[i] ?? p.motorEfficiency / 100);
    const input = Math.max(0, shaft) / efficiency;
    return {
      input,
      loss: input - Math.max(0, shaft),
      efficiency,
      current: null,
      voltage: null
    };
  });
  return shafts.map((shaft, i) => motorPoint(motorSpec(p, healths[i] ?? 1), rpms[i], shaft, temperatures[i] ?? p
    .temperature));
}
