// 0.9.7: battery tools. Charging time (CC-CV), preheating before a cold flight, your own discharge curve, and the
// energy per kilogram next to the battery mass.
import {
  calculate
} from './physics.js';
import {
  packEnergyWh,
  batterySeries,
  setCustomCurve,
  curves
} from './power-system.js';
import {
  describeError,
  UserError
} from './errors.js';

const CURVE_KEY = 'dwl-custom-curve';

// Charging time with a constant current up to the knee, then constant voltage while the current falls to C/20.
// The knee is lower at a higher charge rate (about 85% at 1C, 70% at 2C). Typical shape, not a charger datasheet.
export function chargingTime({
  capacityAh,
  cells,
  fromSoc,
  toSoc,
  currentA,
  chargerW,
  efficiency = 0.9,
  cellVoltage = 3.9
}) {
  if (![capacityAh, cells, currentA, chargerW].every(v => Number.isFinite(v) && v > 0) || !(fromSoc >= 0 && toSoc <=
      100)) throw new UserError('Check the charger values');
  if (toSoc <= fromSoc) return {
    minutes: 0,
    ccMinutes: 0,
    cvMinutes: 0,
    current: 0,
    wallWh: 0,
    limitedByPower: false
  };
  const powerCurrent = chargerW * efficiency / (cells * cellVoltage);
  const current = Math.min(currentA, powerCurrent);
  const rate = current / capacityAh;
  const knee = Math.min(90, Math.max(60, 100 - 15 * Math.min(2, rate)));
  const ccTo = Math.min(toSoc, knee);
  const ccHours = Math.max(0, ccTo - fromSoc) / 100 * capacityAh / current;
  let cvHours = 0;
  if (toSoc > knee) {
    const endCurrent = Math.min(current * 0.5, capacityAh / 20);
    const full = (100 - knee) / 100 * capacityAh;
    const tau = full / Math.max(1e-6, current - endCurrent);
    // Charge already in after reaching toSoc < 100: the same exponential, stopped earlier.
    const wanted = (toSoc - knee) / 100 * capacityAh;
    const ratio = Math.max(endCurrent / current, 1 - wanted / (current * tau));
    cvHours = -tau * Math.log(ratio);
  }
  const chargeAh = (toSoc - fromSoc) / 100 * capacityAh;
  return {
    minutes: (ccHours + cvHours) * 60,
    ccMinutes: ccHours * 60,
    cvMinutes: cvHours * 60,
    current,
    knee,
    wallWh: chargeAh * cells * cellVoltage / efficiency,
    limitedByPower: powerCurrent < currentA
  };
}

// Your own discharge curve: state of charge (or used capacity) and voltage per cell (or of the pack).
export function parseCurve(text, cellsHint) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith(
    '#'));
  if (lines.length < 5) throw new UserError('The curve needs a header and at least 4 rows.');
  const split = line => line.split(/[;\t,]|\s{2,}/).map(cell => cell.trim()).filter(Boolean);
  const header = split(lines[0]).map(h => h.toLowerCase());
  const socColumn = header.findIndex(h => /soc|charge|заряд|remaining|остат/.test(h));
  const usedColumn = header.findIndex(h => /used|discharg|израсход|mah|мач|разряж/.test(h));
  const voltColumn = header.findIndex(h => /volt|напряж|^v$|\(v\)|, v/.test(h));
  if (voltColumn < 0 || (socColumn < 0 && usedColumn < 0)) throw new UserError(
    'Columns not found: the curve needs a state of charge (or used capacity) column and a voltage column.');
  const rows = lines.slice(1).map(line => split(line).map(cell => Number(cell.replace(',', '.').replace('%', ''))))
    .filter(r => Number.isFinite(r[voltColumn]) && Number.isFinite(r[socColumn >= 0 ? socColumn : usedColumn]));
  if (rows.length < 4) throw new UserError('The curve needs a header and at least 4 rows.');
  const maxUsed = Math.max(...rows.map(r => r[usedColumn] ?? 0));
  const usedInPercent = usedColumn >= 0 && /%/.test(header[usedColumn]);
  let points = rows.map(r => [socColumn >= 0 ? r[socColumn] / 100 : 1 - r[usedColumn] / (usedInPercent ? 100 : maxUsed),
    r[voltColumn]
  ]);
  const packVoltage = Math.max(...points.map(p => p[1])) > 5;
  const cells = packVoltage ? Math.max(1, Math.round(Math.max(...points.map(p => p[1])) / 4.2) || cellsHint || 1) :
    1;
  points = points.map(([s, v]) => [Math.min(1, Math.max(0, s)), v / cells]).sort((a, b) => a[0] - b[0]);
  // One voltage per state of charge, never falling as the charge grows (a loaded curve can wiggle a little).
  const clean = [];
  for (const [s, v] of points) {
    if (clean.length && Math.abs(clean.at(-1)[0] - s) < 1e-6) continue;
    clean.push([s, clean.length ? Math.max(clean.at(-1)[1], v) : v]);
  }
  if (clean.length < 4 || clean[0][0] > 0.2 || clean.at(-1)[0] < 0.9) throw new UserError(
    'The curve must cover the charge from at most 20% to at least 90%.');
  if (clean.some(([, v]) => v < 2 || v > 4.6)) throw new UserError('Cell voltages must be between 2.0 and 4.6 V.');
  if (clean[0][0] > 0) clean.unshift([0, clean[0][1]]);
  if (clean.at(-1)[0] < 1) clean.push([1, clean.at(-1)[1]]);
  // Nominal voltage: the mean over the charge.
  let area = 0;
  for (let i = 1; i < clean.length; i++) area += (clean[i][0] - clean[i - 1][0]) * (clean[i][1] + clean[i - 1][1]) /
    2;
  return {
    points: clean.map(([s, v]) => [Math.round(s * 1e4) / 1e4, Math.round(v * 1e4) / 1e4]),
    nominal: Math.round(area * 1000) / 1000,
    cells
  };
}

export function installBattery(api, h) {
  const {
    L,
    k,
    toast,
    escape,
    fmt
  } = h;
  const {
    getParameters,
    applyParameters,
    invalidate
  } = api;
  const $ = id => document.getElementById(id);
  const chemistry = $('batteryChemistry');
  const addCustomOption = () => {
    if (chemistry && !chemistry.querySelector('option[value="custom"]')) chemistry.insertAdjacentHTML('beforeend',
      `<option value="custom">${escape(L('Own curve'))}</option>`);
  };
  try {
    const saved = JSON.parse(localStorage.getItem(CURVE_KEY));
    if (saved?.points) {
      setCustomCurve(saved.points, saved.nominal);
      addCustomOption();
    }
  } catch {}

  // Energy per kilogram next to the battery mass.
  const massOutput = $('batteryMassValue');
  massOutput?.insertAdjacentHTML('afterend', '<small class="v97-whkg" id="v97Whkg"></small>');
  const showWhkg = () => {
    try {
      const p = getParameters();
      $('v97Whkg').textContent = p.batteryMass > 0 ? ` · ${fmt(packEnergyWh(p) / p.batteryMass, 0)} ${L('Wh/kg')}` : '';
    } catch {}
  };
  document.addEventListener('input', showWhkg);
  document.addEventListener('change', showWhkg);
  showWhkg();

  // Two hints in the battery group: packs in parallel, and what the thermal numbers are.
  const healthControl = document.querySelector('label[for="batteryHealth"]') || chemistry?.closest('label');
  healthControl?.insertAdjacentHTML('afterend',
    `<p class="control-hint wide">${k('Two or more packs in parallel: build them in the battery builder (for example 6S2P) and install it. Capacity and mass add up, the resistance is divided.')}</p>`
  );

  const anchor = $('packPreview')?.closest('.lab-card');
  if (!anchor) return {
    refreshLanguage() {}
  };
  const number = (id, label, value, min, max, step = 1) =>
    `<label>${k(label)}<input id="${id}" type="number" value="${value}" min="${min}" max="${max}" step="${step}"></label>`;
  anchor.insertAdjacentHTML('afterend',
    `<div class="lab-card" id="v97Charge"><h3>${k('Charging time')}</h3><div class="lab-form">${number('v97ChargeFrom', 'From, %', 20, 0, 99)}${number('v97ChargeTo', 'To, %', 100, 1, 100)}${number('v97ChargeC', 'Charge rate · C', 1, 0.1, 5, 0.1)}${number('v97ChargeW', 'Charger power · W', 300, 10, 5000, 10)}</div><output id="v97ChargeResult" class="result-ribbon"></output><p class="lab-note">${k('Constant current up to the knee (about 85% at 1C), then constant voltage while the current falls to C/20. A typical CC-CV shape: your charger and pack can differ. Storage charge for LiPo is about 50-60% (3.8-3.85 V per cell).')}</p></div>` +
    `<div class="lab-card" id="v97Preheat"><h3>${k('Cold battery and preheating')}</h3><div class="lab-form">${number('v97PreheatTo', 'Warm the pack to, °C', 25, 0, 40)}</div><output id="v97PreheatResult" class="result-ribbon"></output><p class="lab-note">${k('A cold pack loses voltage through its higher resistance and cannot give part of its charge: about 15% near -10 °C and 35% near -20 °C (LiFePO4 measured by Bressan et al., Batteries 11, 439, 2025; LiPo and Li-ion cells lose a similar order, depending on the current). The model holds that charge back and gives it back as the pack warms itself in flight. Below 0 °C warm the pack before the flight.')}</p></div>` +
    `<div class="lab-card" id="v97Curve"><h3>${k('Your own discharge curve')}</h3><p>${k('Two columns: state of charge in % (or used capacity in mAh) and voltage per cell (or of the pack). Use a slow discharge (0.2-0.5C) or rested voltages: the model adds the resistance itself.')}</p><textarea id="v97CurveText" class="v94-text" rows="5" spellcheck="false" placeholder="SoC (%),Voltage (V)\n100,4.20\n80,4.00\n50,3.80\n20,3.65\n10,3.50\n0,3.20"></textarea><div class="lab-actions"><button type="button" class="button" id="v97CurveUse">${k('Use as the chemistry')}</button><button type="button" class="button" id="v97CurveClear">${k('Remove my curve')}</button></div><output id="v97CurveResult" class="result-ribbon" hidden></output></div>`
  );

  function renderCharge() {
    try {
      const p = getParameters();
      const capacityAh = p.capacity / 1000;
      const r = chargingTime({
        capacityAh,
        cells: batterySeries(p),
        fromSoc: Number($('v97ChargeFrom').value),
        toSoc: Number($('v97ChargeTo').value),
        currentA: Number($('v97ChargeC').value) * capacityAh,
        chargerW: Number($('v97ChargeW').value),
        cellVoltage: p.batteryChemistry === 'lifepo4' ? 3.45 : p.batteryChemistry === 'lihv' ? 4.0 : 3.9
      });
      const clock = minutes => `${Math.floor(minutes / 60)} ${L('h')} ${String(Math.round(minutes % 60)).padStart(2, '0')} ${L('min')}`;
      $('v97ChargeResult').textContent = r.minutes <= 0 ? L('The pack is already there.') :
        `${clock(r.minutes)} · ${L('constant current')} ${fmt(r.ccMinutes, 0)} ${L('min')}, ${L('constant voltage')} ${fmt(r.cvMinutes, 0)} ${L('min')} · ${fmt(r.current, 1)} ${L('A')}${r.limitedByPower ? ` (${L('limited by the charger power')})` : ''} · ${L('from the socket')} ${fmt(r.wallWh, 0)} ${L('Wh')}`;
    } catch (error) {
      $('v97ChargeResult').textContent = error?.user ? L(error.message) : describeError(error, L(
        'Charging time could not be computed'));
    }
  }

  function renderPreheat() {
    try {
      const p = getParameters();
      const warm = Number($('v97PreheatTo').value);
      const still = {
        ...p,
        windSpeed: p.windSpeed,
        gusts: 0
      };
      const cold = calculate({
        ...still,
        batteryTemp: p.temperature
      });
      const heated = calculate({
        ...still,
        batteryTemp: Math.max(p.temperature, warm)
      });
      const energyWh = p.batteryMass * 900 * Math.max(0, warm - p.temperature) / 0.8 / 3600;
      const measured = p.temperature <= -20 ? 0.35 : p.temperature <= -10 ? 0.15 + (-10 - p.temperature) / 10 * 0.2 :
        p.temperature < 20 ? 0.15 * Math.max(0, 20 - p.temperature) / 30 : 0;
      $('v97PreheatResult').textContent = p.temperature >= 15 ? `${L('Air')} ${fmt(p.temperature, 0)} °C: ${L('preheating gives almost nothing.')}` :
        `${L('Air')} ${fmt(p.temperature, 0)} °C · ${L('model')}: ${fmt(cold.flightMinutes, 1)} → ${fmt(heated.flightMinutes, 1)} ${L('min')} · ${L('measured capacity loss at this temperature, about')} ${fmt(measured * 100, 0)}% · ${L('heater energy, about')} ${fmt(energyWh, 0)} ${L('Wh')}`;
    } catch (error) {
      $('v97PreheatResult').textContent = error?.user ? L(error.message) : describeError(error, L(
        'Preheating could not be computed'));
    }
  }

  $('v97CurveUse').addEventListener('click', () => {
    $('v97CurveResult').hidden = false;
    try {
      const p = getParameters();
      const curve = parseCurve($('v97CurveText').value, batterySeries(p));
      setCustomCurve(curve.points, curve.nominal);
      try {
        localStorage.setItem(CURVE_KEY, JSON.stringify(curve));
      } catch {}
      addCustomOption();
      applyParameters({
        batteryChemistry: 'custom'
      });
      invalidate?.();
      $('v97CurveResult').textContent =
        `${curve.points.length} ${L('points')} · ${L('nominal')} ${fmt(curve.nominal, 2)} ${L('V')} ${L('per cell')}${curve.cells > 1 ? ` · ${L('pack voltage divided by')} ${curve.cells}` : ''}`;
      toast('Curve applied');
    } catch (error) {
      $('v97CurveResult').textContent = error?.user ? L(error.message) : describeError(error, L(
        'The curve could not be read'));
    }
  });
  $('v97CurveClear').addEventListener('click', () => {
    try {
      localStorage.removeItem(CURVE_KEY);
    } catch {}
    delete curves.custom;
    if (getParameters().batteryChemistry === 'custom') applyParameters({
      batteryChemistry: 'lipo'
    });
    chemistry?.querySelector('option[value="custom"]')?.remove();
    invalidate?.();
    $('v97CurveResult').hidden = false;
    $('v97CurveResult').textContent = L('Your curve is removed; LiPo is used.');
  });
  const renderAll = () => {
    renderCharge();
    renderPreheat();
  };
  for (const id of ['v97ChargeFrom', 'v97ChargeTo', 'v97ChargeC', 'v97ChargeW']) $(id).addEventListener('input',
    renderCharge);
  $('v97PreheatTo').addEventListener('input', renderPreheat);
  let pending = null;
  document.addEventListener('change', () => {
    clearTimeout(pending);
    pending = setTimeout(renderAll, 300);
  });
  renderAll();
  return {
    refreshLanguage() {
      const option = chemistry?.querySelector('option[value="custom"]');
      if (option) option.textContent = L('Own curve');
      showWhkg();
      renderAll();
    }
  };
}
