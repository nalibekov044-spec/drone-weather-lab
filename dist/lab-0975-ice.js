// 0.9.7.5 (plan 0.98.2): ice on the propellers and snow on the frame, a rough model with its own card in the flight
// plan tab; the route can take it into account.
import {
  icingSeverity,
  iceLossAt,
  snowRate,
  weathered,
  ICE_TAU_MIN
} from './icing.js';
import {
  calculate
} from './physics.js';
import {
  drawLineChart
} from './lab-chart.js';

export function installIce(api, h) {
  const {
    L,
    k,
    fmt,
    escape
  } = h;
  const {
    getParameters
  } = api;
  const $ = id => document.getElementById(id);
  const anchor = $('v975ModelsCard') || $('v975RouteCard');
  if (!anchor) return {
    refreshLanguage() {},
    routeIcing: () => null
  };
  anchor.insertAdjacentHTML('afterend',
    `<div class="lab-card" id="v975IceCard"><h3>${k('Ice and snow (rough)')}</h3><p class="lab-note">${k('Ice grows on the blades in fog, cloud or freezing drizzle between 0 and −20 °C. In icing tunnels small propellers lost up to 70% of their thrust and needed several times the power within minutes, and the numbers depend a lot on the drop size. This model is rough: it shows the order of the danger, not the minute it happens.')}</p>` +
    `<div class="lab-form"><label>${k('Icing')}<select id="v975IceLevel"><option value="auto">${L('From the weather of the settings')}</option><option value="none">${L('none')}</option><option value="light">${L('light')}</option><option value="moderate">${L('moderate')}</option><option value="severe">${L('severe')}</option></select></label></div>` +
    `<p class="control-hint" id="v975IceNow"></p><button type="button" class="button button-primary" id="v975IceRun">${k('Show what the ice does')}</button><output id="v975IceResult" class="result-ribbon" hidden></output><p class="mission-verdict" id="v975IceVerdict" hidden></p><canvas id="v975IceCanvas" class="lab-chart" hidden aria-label="${L('Thrust reserve in icing')}"></canvas><p class="lab-note" id="v975SnowNote" hidden></p></div>`
  );
  const routeCard = $('v975RouteCard');
  routeCard?.querySelector('.lab-actions')?.insertAdjacentHTML('beforebegin',
    `<label class="check-control"><input type="checkbox" id="v975RouteIce"> <span>${k('Let ice and snow grow during the route (rough)')}</span></label>`);

  const conditions = () => {
    const p = getParameters();
    return {
      temperature: p.temperature,
      humidity: p.humidity,
      precipitation: p.rainRate
    };
  };
  const level = () => {
    const chosen = $('v975IceLevel').value;
    return chosen === 'auto' ? icingSeverity(conditions()).level : chosen;
  };
  const reasons = {
    warm: 'too warm for ice',
    'too-cold': 'too cold: little liquid water left',
    dry: 'dry air',
    'freezing-rain': 'freezing rain',
    'freezing-drizzle': 'freezing drizzle or wet snow',
    fog: 'fog or cloud',
    'near-fog': 'almost fog'
  };
  const topArea = p => {
    const r = calculate({
      ...p,
      windSpeed: 0
    });
    return r.dragAreas?.top ?? p.dragArea ?? 0.05;
  };
  function describe() {
    const c = conditions(),
      s = icingSeverity(c);
    const chosen = $('v975IceLevel').value;
    $('v975IceNow').textContent =
      `${L('Weather of the settings')}: ${fmt(c.temperature, 1)} °C · ${L('humidity')} ${fmt(c.humidity, 0)}% · ${L('precipitation')} ${fmt(c.precipitation, 1)} ${L('mm/h')} → ${L(s.level)} (${L(reasons[s.reason] || s.reason)})` +
      (chosen !== 'auto' ? ` · ${L('chosen by hand')}: ${L(chosen)}` : '');
  }

  $('v975IceRun').addEventListener('click', () => {
    const p = getParameters(),
      lvl = level();
    const snow = snowRate(conditions(), topArea(p));
    const rows = [];
    for (let m = 0; m <= 30; m += 0.5) {
      const r = calculate(weathered({
        ...p
      }, m, lvl, snow));
      rows.push({
        m,
        reserve: r.feasible ? r.reserve : Math.min(0, r.reserve),
        power: r.electricalPower,
        feasible: r.feasible
      });
    }
    const out = $('v975IceResult');
    out.hidden = false;
    const verdict = $('v975IceVerdict');
    verdict.hidden = false;
    if (lvl === 'none' && !(snow > 0)) {
      out.textContent = L('No ice and no snow in these conditions.');
      verdict.dataset.tone = 'ok';
      verdict.textContent = L('Choose a class by hand to see what ice would do.');
      $('v975IceCanvas').hidden = true;
      $('v975SnowNote').hidden = true;
      return;
    }
    const low = rows.find(r => r.reserve < 20),
      down = rows.find(r => !r.feasible);
    const p0 = rows[0].power,
      p5 = rows.find(r => r.m === 5)?.power;
    out.textContent = `${L('Icing')}: ${L(lvl)} · τ ≈ ${fmt(ICE_TAU_MIN[lvl] ?? 0, 1)} ${L('min')} · ${L('after 5 min')}: ${L('thrust coefficient')} −${fmt(iceLossAt(5, lvl) * 100, 0)}%, ${L('hover power')} ×${fmt((p5 ?? p0) / p0, 1)}`;
    verdict.dataset.tone = down ? 'danger' : low ? 'warning' : 'ok';
    verdict.textContent = down ?
      `${L('After about')} ${fmt(down.m, 1)} ${L('min')} ${L('in these conditions the drone can no longer hover. Land before that, or do not fly into fog and freezing drizzle at all.')}` :
      low ? `${L('After about')} ${fmt(low.m, 1)} ${L('min')} ${L('the thrust reserve falls below 20%.')}` :
      L('Within 30 minutes the reserve stays above 20%.');
    $('v975IceCanvas').hidden = false;
    drawLineChart($('v975IceCanvas'), {
      series: [{
        points: rows.filter(r => r.feasible).map(r => ({
          x: r.m,
          y: r.reserve
        })),
        label: L('thrust reserve')
      }],
      yMin: 0,
      xLabel: `${L('minutes in icing')}`,
      yLabel: `${L('thrust reserve')} · %`,
      xFormat: v => fmt(v, 0),
      yFormat: v => fmt(v, 0),
      hLines: [{
        y: 20,
        label: '20%',
        align: 'left'
      }]
    });
    const note = $('v975SnowNote');
    note.hidden = !(snow > 0);
    if (snow > 0) note.textContent =
      `${L('Snow on the frame')}: ${L('about')} ${fmt(snow * 10 * 1000, 0)} ${L('g')} ${L('in 10 minutes')}, ${fmt(snow * 30 * 1000, 0)} ${L('g')} ${L('in 30 minutes')} (${L('wet snow near 0 °C sticks, dry snow mostly blows off; rough')}).`;
  });
  $('v975IceLevel').addEventListener('change', describe);
  document.addEventListener('dwl-forecast', describe);
  describe();
  return {
    refreshLanguage: describe,
    tick: describe,
    // For the route: null when the box is off.
    routeIcing() {
      if (!$('v975RouteIce')?.checked) return null;
      const p = getParameters();
      return {
        level: level(),
        snow: snowRate(conditions(), topArea(p))
      };
    }
  };
}
