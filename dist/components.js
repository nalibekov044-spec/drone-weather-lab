// 0.9.7: a small database of propellers and motors with published measurements. Every number comes from the source
// named in the entry; nothing here is estimated by hand. Ct and Cp follow the UIUC definitions,
// Ct = T / (ρ n² D⁴) and Cp = P / (ρ n³ D⁵), at 1.204 kg/m³ (20 °C at sea level) unless the source says otherwise.
import {
  uiucProps
} from './uiuc-props.js';

const uiuc = id => {
  const prop = uiucProps.find(p => p.id === id);
  const near = prop.static.reduce((a, r) => Math.abs(r[0] - 5000) < Math.abs(a[0] - 5000) ? r : a);
  return {
    id,
    group: 'apc',
    label: prop.label,
    diameter: prop.diameter,
    pitch: prop.pitch,
    blades: 2,
    ct: near[1],
    cp: near[2],
    source: `UIUC Propeller Data Site, volume 1, static test ${prop.files[1]} at ${near[0]} RPM`
  };
};

export const propellers = [{
  id: 'tmotor-p21x6.3',
  group: 'tmotor',
  label: 'T-MOTOR P21 × 6.3 CF',
  diameter: 21,
  pitch: 6.3,
  blades: 2,
  ct: 0.0618,
  cp: 0.01685,
  source: 'T-MOTOR MN6007II KV160 test table with torque, 40 to 56% throttle (store.tmotor.com/goods.php?id=1113); shaft power measured'
}, {
  id: 'tmotor-15x5',
  group: 'tmotor',
  label: 'T-MOTOR 15 × 5 CF',
  diameter: 15,
  pitch: 5,
  blades: 2,
  ct: 0.0787,
  cp: 0.0246,
  source: 'Mean of two T-MOTOR MN4014 test reports (KV330: Ct 0.0755, KV400: Ct 0.0819; they differ by 8%). No torque column: Cp comes through the datasheet motor model'
}, {
  id: 'tmotor-t5147',
  group: 'tmotor',
  label: 'T-MOTOR T5147, 3 blades',
  diameter: 5.1,
  pitch: 4.7,
  blades: 3,
  ct: 0.2052,
  cp: 0.1351,
  source: 'T-MOTOR F60 PRO V 1750KV test table, 20 to 100% throttle, equal weight on every row. No torque column: Cp comes through the motor efficiency of the racing preset'
}, uiuc('apcsf-9x4.7'), uiuc('apcsf-10x4.7'), uiuc('apcsf-10x7'), uiuc('apcsf-11x4.7')];

export const motors = [{
  id: 'mn6007ii-160',
  label: 'T-MOTOR MN6007II KV160',
  kv: 160,
  resistance: 0.178,
  idleCurrent: 0.5,
  maxPower: 1120,
  massKg: 0.159,
  cells: 12,
  source: 'T-MOTOR product page: 178 mΩ, idle 0.5 A at 18 V, 1120 W for 180 s, 159 g, 12S (store.tmotor.com/goods.php?id=1113)'
}, {
  id: 'mn6007ii-320',
  label: 'T-MOTOR MN6007II KV320',
  kv: 320,
  resistance: 0.0475,
  idleCurrent: 1.0,
  maxPower: 1040,
  massKg: 0.161,
  cells: 6,
  source: 'T-MOTOR product page: 47.5 mΩ, idle 1.0 A at 18 V, 1040 W for 180 s, 161 g, 6S (store.tmotor.com/goods.php?id=1113)'
}, {
  id: 'mn4014-330',
  label: 'T-MOTOR MN4014 KV330',
  kv: 330,
  resistance: 0.085,
  idleCurrent: 1.1,
  maxPower: 264,
  massKg: null,
  cells: 6,
  source: 'T-MOTOR MN4014 test report MN.00026: 85 mΩ, idle 1.1 A; 264 W is the input at 100% throttle with a 15 × 5 at 22.2 V'
}, {
  id: 'mn4014-400',
  label: 'T-MOTOR MN4014 KV400',
  kv: 400,
  resistance: 0.067,
  idleCurrent: 1.3,
  maxPower: 415,
  massKg: null,
  cells: 6,
  source: 'T-MOTOR MN4014 test report MN.00025: 67 mΩ, idle 1.3 A; 415 W is the input at 100% throttle with a 15 × 5 at 22.2 V'
}];

// Settings of the simulator for a propeller or a motor from the lists above.
export function propellerSettings(prop) {
  return {
    diameter: prop.diameter,
    pitch: prop.pitch,
    calibratedProps: true,
    ct: prop.ct,
    cp: prop.cp,
    propEfficiency: 100
  };
}

export function motorSettings(motor) {
  return {
    motorModel: 'datasheet',
    motorKv: motor.kv,
    motorResistance: motor.resistance,
    motorIdleCurrent: motor.idleCurrent,
    motorMaxPower: motor.maxPower
  };
}

// Kv range for a propeller, a battery and a drone. Below the lower end the motor cannot reach the speed that gives a
// thrust-to-weight of 2 on a nearly empty battery (3.5 V per cell under the ESC's modulation); above the upper end
// it hovers below 40% throttle on a full battery. The winding resistance is scaled with the Kv, R ∝ 1/Kv², as for
// the same motor size wound for another Kv. A rule of thumb, not a law: both ends are written in the result.
export function kvRange({
  hoverThrustN,
  ct,
  cp,
  diameterM,
  rho,
  cells,
  resistance,
  idleCurrent,
  kv,
  modulation = 0.86,
  thrustToWeight = 2,
  minHoverThrottle = 0.4
}) {
  const ok = [hoverThrustN, ct, cp, diameterM, rho, cells, resistance, kv].every(v => Number.isFinite(v) && v > 0);
  if (!ok) throw Error('kv-input');
  const speedFor = thrust => Math.sqrt(thrust / (ct * rho * diameterM ** 4)) * 60;
  const torqueAt = rpm => cp * rho * (rpm / 60) ** 3 * diameterM ** 5 / (rpm * Math.PI / 30);
  const fullRpm = speedFor(thrustToWeight * hoverThrustN),
    hoverRpm = speedFor(hoverThrustN);
  const emptyVoltage = cells * 3.5 * modulation,
    fullVoltage = cells * 4.2 * modulation;
  const windingTerm = (rpm, k) => (2 * Math.PI / 60) * torqueAt(rpm) * resistance * kv * kv / k;
  // RPM / Kv + I·R ≤ U with I = τ·2πKv/60 + I0 and R = R₀·(Kv₀/Kv)²: closed form for the lowest Kv.
  const kvMin = (fullRpm + (2 * Math.PI / 60) * torqueAt(fullRpm) * resistance * kv * kv) / Math.max(0.1,
    emptyVoltage - idleCurrent * resistance);
  // Hover throttle = (RPM / Kv + I·R) / U ≥ 0.4 on a full battery, solved for Kv by bisection.
  const throttleAt = k => (hoverRpm / k + windingTerm(hoverRpm, k) + idleCurrent * resistance * (kv / k) ** 2) /
    fullVoltage;
  let lo = kvMin,
    hi = kvMin * 20;
  if (throttleAt(lo) < minHoverThrottle) hi = lo;
  else {
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (throttleAt(mid) >= minHoverThrottle) lo = mid;
      else hi = mid;
    }
  }
  const kvMax = Math.max(kvMin, (lo + hi) / 2);
  return {
    kvMin,
    kvMax,
    fullRpm,
    hoverRpm,
    hoverThrottle: throttleAt(kv),
    inside: kv >= kvMin && kv <= kvMax
  };
}

// Efficiency of the datasheet motor model over speed and torque, for the efficiency map.
export function efficiencyMap({
  kv,
  resistance,
  idleCurrent
}, maxRpm, maxTorque, columns = 64, rows = 40) {
  const kvRad = kv * Math.PI / 30,
    kt = 1 / kvRad;
  const cells = new Float32Array(columns * rows);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const rpm = maxRpm * (i + 0.5) / columns,
        torque = maxTorque * (j + 0.5) / rows;
      const omega = rpm * Math.PI / 30,
        current = torque / kt + idleCurrent;
      const voltage = omega / kvRad + current * resistance;
      cells[j * columns + i] = torque * omega / (voltage * current);
    }
  return {
    cells,
    columns,
    rows,
    maxRpm,
    maxTorque
  };
}
