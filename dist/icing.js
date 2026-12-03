// 0.9.7.5 (plan 0.98.2): ice on the propellers and snow on the frame. A rough model, and the interface says so.
//
// Ice needs supercooled liquid water: fog or cloud (here: relative humidity of 95% and more) or freezing drizzle and
// rain (precipitation at 0 °C and below), between 0 and −20 °C. Icing-tunnel tests of small propellers show what it
// does: up to 70% less thrust at the same speed (Liu, Li, Ning, Tian and Hu, J. Propulsion and Power, 2018) and up to
// three or four times the power within two or three minutes in strong conditions, with large differences between
// drop sizes (after one minute 25% less thrust with 20 µm drops, all of it with 40 µm drops; Drones 10(3):166, 2026).
// The model lets the loss grow towards 70% as 1 − e^(−t/τ); τ depends only on a rough severity class. The power
// coefficient grows three times as fast as the thrust coefficient falls (physics.js).
//
// Snow: wet snow near 0 °C sticks to the frame, dry cold snow mostly does not, and the downwash blows much of it off.
// The stuck mass is the snowfall (water equivalent, kg per m² per hour) on the top area of the frame times a share
// that sticks: 30% for wet snow (−2 … +1 °C), 5% for colder snow.

export const ICE_MAX = 0.7;
export const ICE_TAU_MIN = {
  light: 10,
  moderate: 4,
  severe: 1.5
};

// Severity class from the weather of the settings (temperature °C, relative humidity %, precipitation mm/h).
export function icingSeverity({
  temperature,
  humidity,
  precipitation = 0
}) {
  if (!(temperature <= 0.5) || temperature < -20) return {
    level: 'none',
    reason: temperature < -20 ? 'too-cold' : 'warm'
  };
  if (precipitation > 0 && temperature > -10) return precipitation >= 1 && temperature > -6 ? {
    level: 'severe',
    reason: 'freezing-rain'
  } : {
    level: 'moderate',
    reason: 'freezing-drizzle'
  };
  if (humidity >= 95) return {
    level: temperature > -12 ? 'moderate' : 'light',
    reason: 'fog'
  };
  if (humidity >= 90) return {
    level: 'light',
    reason: 'near-fog'
  };
  return {
    level: 'none',
    reason: 'dry'
  };
}

// Share of thrust coefficient lost after `minutes` in icing of a severity class.
export function iceLossAt(minutes, level) {
  const tau = Object.prototype.hasOwnProperty.call(ICE_TAU_MIN, level) ? ICE_TAU_MIN[level] : 0;
  if (!tau || !(minutes > 0)) return 0;
  return ICE_MAX * (1 - Math.exp(-minutes / tau));
}

// Snow stuck on the frame, kg per minute. Precipitation in mm/h of water is kg per m² per hour.
export function snowRate({
  temperature,
  precipitation = 0
}, topArea) {
  if (!(precipitation > 0) || temperature > 1) return 0;
  const sticks = temperature >= -2 ? 0.3 : 0.05;
  return precipitation * Math.max(0, topArea) * sticks / 60;
}

// Conditions of a drone and its weather after `minutes`: parameters with the ice loss and the snow mass.
export function weathered(p, minutes, level, snowPerMinute) {
  return {
    ...p,
    iceLoss: iceLossAt(minutes, level),
    snowMass: Math.max(0, snowPerMinute) * Math.max(0, minutes)
  };
}
