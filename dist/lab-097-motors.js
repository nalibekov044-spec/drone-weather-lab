// 0.9.7: propellers and motors from the component database, and a card that picks a Kv for the propeller and the
// battery and draws the motor's efficiency map with the operating points.
import {
  propellers,
  motors,
  propellerSettings,
  motorSettings,
  kvRange,
  efficiencyMap
} from './components.js';
import {
  calculate
} from './physics.js';
import {
  ESC_MODULATION
} from './motor-model.js';
import {
  describeError
} from './errors.js';

export function installMotors(api, h) {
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
    invalidate,
    state
  } = api;
  const $ = id => document.getElementById(id);
  const diameterControl = document.querySelector('label[for="diameter"]');
  const motorControl = document.querySelector('label[for="motorModel"]');
  if (!diameterControl || !motorControl) return {
    tick() {},
    refreshLanguage() {}
  };

  // Pickers: the first option keeps the settings as they are.
  const propOptions = () => `<option value="">${escape(L('My own propeller'))}</option>` +
    `<optgroup label="${escape(L('T-MOTOR bench tables'))}">${propellers.filter(p => p.group === 'tmotor').map(p => `<option value="${p.id}">${escape(p.label)}</option>`).join('')}</optgroup>` +
    `<optgroup label="${escape(L('APC, UIUC wind tunnel'))}">${propellers.filter(p => p.group === 'apc').map(p => `<option value="${p.id}">${escape(p.label)}</option>`).join('')}</optgroup>`;
  const motorOptions = () => `<option value="">${escape(L('My own motor'))}</option>` + motors.map(m =>
    `<option value="${m.id}">${escape(m.label)}</option>`).join('');
  diameterControl.insertAdjacentHTML('beforebegin',
    `<label class="control wide essential" for="v97Prop"><span>${k('Propeller from the database')}</span><select id="v97Prop">${propOptions()}</select></label><p class="control-hint wide v97-source" id="v97PropSource" hidden></p>`
  );
  motorControl.insertAdjacentHTML('beforebegin',
    `<label class="control wide" for="v97Motor"><span>${k('Motor from the database')}</span><select id="v97Motor">${motorOptions()}</select></label><p class="control-hint wide v97-source" id="v97MotorSource" hidden></p>`
  );
  const apply = (values, message) => {
    try {
      applyParameters(values);
      invalidate?.();
      toast(message);
    } catch (error) {
      toast(describeError(error, L('Could not apply these values')));
    }
  };
  $('v97Prop').addEventListener('change', () => {
    const prop = propellers.find(p => p.id === $('v97Prop').value);
    $('v97PropSource').hidden = !prop;
    if (!prop) return;
    $('v97PropSource').textContent = `${L('Source')}: ${prop.source}. Ct ${fmt(prop.ct, 4)}, Cp ${fmt(prop.cp, 4)}${prop.blades === 3 ? `, ${L('3 blades')}` : ''}.`;
    apply(propellerSettings(prop), 'Propeller applied');
  });
  $('v97Motor').addEventListener('change', () => {
    const motor = motors.find(m => m.id === $('v97Motor').value);
    $('v97MotorSource').hidden = !motor;
    if (!motor) return;
    const cells = Math.round(getParameters().voltage / 3.7);
    $('v97MotorSource').textContent = `${L('Source')}: ${motor.source}.` + (Math.abs(cells - motor.cells) >= 2 ?
      ` ${L('This motor is made for')} ${motor.cells}S, ${L('your battery is about')} ${cells}S.` : '');
    apply(motorSettings(motor), 'Motor applied');
  });
  // A propeller or motor changed by hand is no longer the one from the list.
  const forget = (select, ids) => document.addEventListener('input', event => {
    if (ids.includes(event.target?.id) && event.isTrusted) {
      $(select).value = '';
      $(select + 'Source').hidden = true;
    }
  });
  forget('v97Prop', ['diameter', 'pitch', 'ct', 'cp']);
  forget('v97Motor', ['motorKv', 'motorResistance', 'motorIdleCurrent']);

  // The Kv card, next to the efficiency chart of the validation tab.
  const effCard = $('v94EffCanvas')?.closest('.lab-card');
  effCard?.insertAdjacentHTML('afterend',
    `<div class="lab-card" id="v97KvCard"><h3>${k('Kv for this propeller and battery · efficiency map')}</h3><label class="control" for="v97TargetTW"><span>${k('Thrust-to-weight to reach')}</span><input id="v97TargetTW" type="number" min="1.3" max="15" step="0.1" value="2"></label><canvas id="v97KvMap" class="lab-chart" width="880" height="420" aria-label="${escape(L('Motor efficiency over speed and torque'))}"></canvas><div class="v94-legend"><span class="v94-key accent"></span>${k('propeller load')}<span class="v94-key blue"></span>${k('voltage limit, full and empty battery')}</div><output id="v97KvNote" class="result-ribbon"></output><p class="lab-note">${k('The lower Kv still reaches the thrust-to-weight on a nearly empty battery (3.5 V per cell). Above the upper Kv the drone hovers below 40% throttle on a full battery (20% for a racer), where the ESC holds the speed less precisely. The winding resistance is scaled as for the same motor size wound for another Kv. Colours: efficiency of the datasheet model, torque · speed / (voltage · current).')}</p></div>`
  );
  let userTarget = false;
  $('v97TargetTW')?.addEventListener('input', () => {
    userTarget = true;
    render();
  });

  function colors() {
    const css = getComputedStyle(document.documentElement);
    const get = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    return {
      text: get('--text', '#e8eef2'),
      muted: get('--muted', '#9aa7b0'),
      accent: get('--accent', '#ffb454'),
      blue: get('--blue', '#6cb6ff'),
      line: get('--line', '#2a3640')
    };
  }

  // Dark blue for low efficiency, through teal, to yellow at the top.
  const shade = e => {
    const t = Math.min(1, Math.max(0, (e - 0.5) / 0.45));
    return [Math.round(20 + 220 * t ** 1.4), Math.round(40 + 180 * t), Math.round(90 + 60 * Math.sin(Math.PI * t) - 40 * t)];
  };

  function render() {
    const canvas = $('v97KvMap'),
      ctx = canvas?.getContext?.('2d');
    if (!ctx) return;
    try {
      const p = getParameters(),
        r = calculate({
          ...p,
          windSpeed: 0,
          gusts: 0,
          verticalWind: 0
        });
      const racer = p.dronePreset === 'racing';
      if (!userTarget) $('v97TargetTW').value = racer ? '7' : '2';
      const target = Math.min(15, Math.max(1.3, Number($('v97TargetTW').value) || 2));
      const D = p.diameter * 0.0254,
        rho = r.density;
      const cells = Math.max(1, Math.round(p.voltage / 3.7));
      const range = kvRange({
        hoverThrustN: r.requiredThrust / p.rotors,
        ct: r.thrustCoefficient,
        cp: r.powerCoefficient,
        diameterM: D,
        rho,
        cells,
        resistance: p.motorResistance,
        idleCurrent: p.motorIdleCurrent,
        kv: p.motorKv,
        modulation: ESC_MODULATION,
        thrustToWeight: target,
        minHoverThrottle: racer ? 0.2 : 0.4
      });
      const torqueAt = rpm => r.powerCoefficient * rho * (rpm / 60) ** 2 * D ** 5 / (2 * Math.PI);
      const maxRpm = Math.max(range.fullRpm, p.motorKv * cells * 4.2 * ESC_MODULATION) * 1.08;
      const maxTorque = Math.max(torqueAt(range.fullRpm), torqueAt(Math.min(maxRpm, p.motorKv * cells * 4.2 *
        ESC_MODULATION))) * 1.3;
      const map = efficiencyMap({
        kv: p.motorKv,
        resistance: p.motorResistance,
        idleCurrent: p.motorIdleCurrent
      }, maxRpm, maxTorque, 88, 42);
      const W = canvas.width,
        H = canvas.height,
        left = 64,
        bottom = 44,
        top = 14,
        right = 16;
      const plotW = W - left - right,
        plotH = H - top - bottom;
      const X = rpm => left + rpm / maxRpm * plotW,
        Y = torque => top + plotH - torque / maxTorque * plotH;
      const c = colors();
      ctx.clearRect(0, 0, W, H);
      const cw = plotW / map.columns,
        ch = plotH / map.rows;
      // Cell edges on whole pixels, so neighbouring cells neither overlap nor leave gaps.
      const xEdge = i => Math.round(left + i * cw),
        yEdge = j => Math.round(top + plotH - j * ch);
      for (let j = 0; j < map.rows; j++)
        for (let i = 0; i < map.columns; i++) {
          const [red, green, blue] = shade(map.cells[j * map.columns + i]);
          ctx.fillStyle = `rgb(${red},${green},${blue})`;
          ctx.fillRect(xEdge(i), yEdge(j + 1), xEdge(i + 1) - xEdge(i), yEdge(j) - yEdge(j + 1));
        }
      // Contours at 80, 85 and 90%: borders between cells on both sides of the level.
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (const level of [0.8, 0.85, 0.9])
        for (let j = 0; j < map.rows - 1; j++)
          for (let i = 0; i < map.columns - 1; i++) {
            const e = map.cells[j * map.columns + i];
            if ((e - level) * (map.cells[j * map.columns + i + 1] - level) < 0 || (e - level) * (map.cells[(j + 1) *
                map.columns + i] - level) < 0) ctx.fillRect(left + (i + 0.5) * cw, top + plotH - (j + 1) * ch, 1.6, 1.6);
          }
      // Voltage limit for a full and an empty battery: τ = Kt·((U - ω/Kv)/R - I0).
      const kvRad = p.motorKv * Math.PI / 30;
      const torqueLimit = (rpm, voltage) => ((voltage - rpm * Math.PI / 30 / kvRad) / p.motorResistance - p
        .motorIdleCurrent) / kvRad;
      // What the motor cannot reach even on a full battery is dimmed.
      ctx.fillStyle = 'rgba(8, 12, 18, 0.62)';
      for (let i = 0; i < map.columns; i++) {
        const rpm = maxRpm * (i + 0.5) / map.columns,
          limit = Math.max(0, torqueLimit(rpm, cells * 4.2 * ESC_MODULATION));
        if (limit < maxTorque) ctx.fillRect(xEdge(i), top, xEdge(i + 1) - xEdge(i), Y(limit) - top);
      }
      for (const [perCell, dash] of [
          [4.2, []],
          [3.5, [6, 5]]
        ]) {
        const voltage = cells * perCell * ESC_MODULATION;
        ctx.strokeStyle = c.blue;
        ctx.lineWidth = 2;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let started = false;
        for (let s = 0; s <= 240; s++) {
          const rpm = maxRpm * s / 240,
            torque = torqueLimit(rpm, voltage);
          if (torque < 0) break;
          if (torque > maxTorque) continue;
          if (!started) ctx.moveTo(X(rpm), Y(torque));
          else ctx.lineTo(X(rpm), Y(torque));
          started = true;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      // Propeller load curve and the two operating points.
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      for (let s = 0; s <= 120; s++) {
        const rpm = maxRpm * s / 120,
          torque = torqueAt(rpm);
        if (torque > maxTorque) break;
        if (!s) ctx.moveTo(X(rpm), Y(torque));
        else ctx.lineTo(X(rpm), Y(torque));
      }
      ctx.stroke();
      ctx.font = '600 16px ui-sans-serif, system-ui';
      for (const [rpm, label] of [
          [range.hoverRpm, L('hover')],
          [range.fullRpm, `T/W ${fmt(target, 1)}`]
        ]) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(X(rpm), Y(torqueAt(rpm)), 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillText(label, X(rpm) + 9, Y(torqueAt(rpm)) - 8);
      }
      // Axes.
      ctx.fillStyle = c.muted;
      ctx.font = '15px ui-sans-serif, system-ui';
      for (let s = 0; s <= 4; s++) {
        const rpm = maxRpm * s / 4,
          torque = maxTorque * s / 4,
          label = fmt(rpm, 0);
        ctx.textAlign = s === 0 ? 'left' : s === 4 ? 'right' : 'center';
        ctx.fillText(label, X(rpm), H - bottom + 20);
        ctx.textAlign = 'left';
        ctx.fillText(fmt(torque, 2), 6, Y(torque) + 5);
      }
      ctx.textAlign = 'right';
      ctx.fillText('RPM', W - right, H - 4);
      ctx.textAlign = 'left';
      ctx.fillText(`${L('torque')} · N·m`, left, top + 14);
      const verdict = range.inside ? L('your Kv fits') : p.motorKv < range.kvMin ? L('your Kv is too low') : L(
        'your Kv is too high');
      $('v97KvNote').textContent =
        `${L('Kv for')} T/W ${fmt(target, 1)}: ${fmt(range.kvMin, 0)} … ${fmt(range.kvMax, 0)} · ${L('your motor')} ${fmt(p.motorKv, 0)} · ${verdict} · ${L('hover throttle')} ${fmt(range.hoverThrottle * 100, 0)}% · ${cells}S`;
    } catch (error) {
      $('v97KvNote').textContent = describeError(error, L('The Kv range could not be computed'));
    }
  }

  let shown = '',
    pending = null;
  document.addEventListener('change', () => {
    if (state?.activeView !== 'validation') return;
    clearTimeout(pending);
    pending = setTimeout(render, 250);
  });
  return {
    tick() {
      const view = state?.activeView;
      if (view === 'validation' && shown !== 'validation') render();
      shown = view;
    },
    refreshLanguage() {
      const prop = $('v97Prop').value,
        motor = $('v97Motor').value;
      $('v97Prop').innerHTML = propOptions();
      $('v97Motor').innerHTML = motorOptions();
      $('v97Prop').value = prop;
      $('v97Motor').value = motor;
      if (state?.activeView === 'validation') render();
    },
    render
  };
}
