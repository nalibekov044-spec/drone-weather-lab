// 0.9.7.5 (plan 0.98.3): supplying a camp with and without a carrier, a load on a cable, two failed motors.
import {
  campDistance,
  directPayload,
  carrierPlan,
  carrierPreset,
  slingStop,
  twoMotorFailures
} from './supply.js';
import {
  drawLineChart
} from './lab-chart.js';

export function installSupply(api, h, route) {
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
  const anchor = $('v975IceCard') || $('v975RouteCard');
  if (!anchor) return {
    refreshLanguage() {}
  };
  const field = (id, label, value, min, max, step) =>
    `<label>${k(label)}<input id="${id}" type="number" value="${value}" min="${min}" max="${max}" step="${step}"></label>`;
  const carriers = ['cargoOcto', 'industrialHex'];
  anchor.insertAdjacentHTML('afterend',
    `<div class="lab-card" id="v975SupplyCard"><h3>${k('Supplying a camp')}</h3><p class="lab-note">${k('The way to the camp is the route above (to its last point, or to its farthest point when it comes back home). A trip takes cargo there, drops it and flies back empty. With a carrier, a big drone lifts several supply drones part of the way; they start there with full batteries, deliver and fly home. The supply drone is the drone of the settings.')}</p>` +
    `<div class="lab-form">${field('v975Cargo', 'Cargo the camp needs · kg', 20, 0.5, 2000, 0.5)}<label>${k('Carrier')}<select id="v975Carrier">${carriers.map(c => `<option value="${c}">${escape(L(c === 'cargoOcto' ? 'Cargo octocopter' : 'Industrial hexacopter'))}</option>`).join('')}</select></label></div>` +
    `<button type="button" class="button button-primary" id="v975SupplyRun">${k('Count the trips')}</button><output id="v975SupplyResult" class="result-ribbon" hidden></output><div id="v975SupplyVerdict"></div><div id="v975SupplyTable"></div></div>` +
    `<div class="lab-card" id="v975SlingCard"><h3>${k('Load on a cable')}</h3><p class="lab-note">${k('The drone flies and the position controller of the scene stops it; the load swings under it like a pendulum. Close to the controller’s own period the swing feeds itself.')}</p>` +
    `<div class="lab-form">${field('v975SlingLength', 'Cable length · m', 3, 0.3, 30, 0.1)}${field('v975SlingLoad', 'Load · kg', 0.7, 0.05, 200, 0.05)}${field('v975SlingSpeed', 'Speed before the stop · m/s', 5, 0.5, 25, 0.5)}</div>` +
    `<button type="button" class="button button-primary" id="v975SlingRun">${k('Stop with the load')}</button><output id="v975SlingResult" class="result-ribbon" hidden></output><p class="mission-verdict" id="v975SlingVerdict" hidden></p><canvas id="v975SlingCanvas" class="lab-chart" hidden aria-label="${L('Swing of the load')}"></canvas></div>` +
    `<div class="lab-card" id="v975FailCard"><h3>${k('Two failed motors')}</h3><p class="lab-note">${k('Every pair of motors of a hexacopter or an octocopter, with the motor-limited mixer of the scene. A quadcopter cannot hold its attitude with two motors gone.')}</p><button type="button" class="button button-primary" id="v975FailRun">${k('Check every pair')}</button><output id="v975FailResult" class="result-ribbon" hidden></output><div id="v975FailTable"></div><p class="mission-verdict" id="v975FailVerdict" hidden></p></div>`
  );
  const table = (head, rows) =>
    `<div class="table-scroll"><table class="lab-table"><thead><tr>${head.map(t => `<th>${k(t)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const say = (id, lines) => {
    $(id).innerHTML = lines.map(([tone, text]) => `<p class="mission-verdict"${tone ? ` data-tone="${tone}"` : ''}>${escape(text)}</p>`).join('');
  };
  const pause = () => new Promise(resolve => setTimeout(resolve, 0));

  // ---------- Supplying a camp ----------
  $('v975SupplyRun').addEventListener('click', async () => {
    const flight = route.current?.();
    const out = $('v975SupplyResult');
    out.hidden = false;
    $('v975SupplyTable').innerHTML = '';
    say('v975SupplyVerdict', []);
    if (!flight) {
      out.textContent = L('Calculate the route above first.');
      return;
    }
    const cargo = Math.max(0.1, Number($('v975Cargo').value) || 20);
    const p = getParameters(),
      r = route.route();
    $('v975SupplyRun').disabled = true;
    out.textContent = L('Counting…');
    try {
      await pause();
      const camp = campDistance(flight);
      const direct = directPayload(p, flight, r);
      const carrier = carrierPreset($('v975Carrier').value, p);
      let best = null;
      for (const release of [0.3, 0.45, 0.6, 0.75]) {
        await pause();
        const plan = carrierPlan(p, carrier, flight, r, {
          release
        });
        if (plan.drones > 0 && plan.perSortie > 0 && (!best || plan.perSortie > best.perSortie)) best = plan;
      }
      const trips = direct > 0.05 ? Math.ceil(cargo / direct) : Infinity;
      const sorties = best ? Math.ceil(cargo / best.perSortie) : Infinity;
      out.textContent = `${L('To the camp')}: ${fmt(camp / 1000, 2)} ${L('km')} · ${L('flights without a carrier')}: ${Number.isFinite(trips) ? trips : L('cannot deliver')} · ${L('flights with a carrier')}: ${Number.isFinite(sorties) ? sorties : L('does not help')}`;
      const rows = [
        [L('Without a carrier'), direct === null ? '—' : fmt(direct, 2), '1', Number.isFinite(trips) ? String(trips) : '—', Number.isFinite(trips) ? String(trips) : '—'],
        [best ? `${L('With a carrier')}, ${L('release at')} ${fmt(best.release * 100, 0)}%` : L('With a carrier'), best ? fmt(best.supply, 2) : '—', best ? String(best.drones) : '0', Number.isFinite(sorties) ? String(sorties) : '—', Number.isFinite(sorties) ? String(sorties * (best.drones + 1)) : '—']
      ];
      $('v975SupplyTable').innerHTML = table(['Plan', 'Cargo per supply drone · kg', 'Supply drones per flight', 'Flights', 'Battery charges'], rows);
      const lines = [];
      if (!(direct > 0.05)) lines.push(['danger', L('The drone of the settings cannot take even a little cargo to the camp and come back with the reserve.')]);
      else if (best && sorties < trips) lines.push(['ok', `${L('The carrier saves flights')}: ${trips - sorties} ${L('of')} ${trips}. ${L('Every flight uses more batteries, though.')}`]);
      else if (best) lines.push(['', L('The carrier does not save flights here: the supply drone is limited by its thrust rather than by its battery, or the carrier lifts too few of them.')]);
      else lines.push(['', L('The carrier cannot lift even one loaded supply drone to a release point and come back.')]);
      lines.push(['', L('Same wind and route for every flight; the battery is charged or swapped between flights; the cargo drop takes 30 s.')]);
      say('v975SupplyVerdict', lines);
    } catch (error) {
      console.warn(error);
      out.textContent = String(error?.message || error);
    } finally {
      $('v975SupplyRun').disabled = false;
    }
  });

  // ---------- Load on a cable (plan medium 15) ----------
  $('v975SlingRun').addEventListener('click', () => {
    const p = getParameters();
    const s = slingStop(p, {
      length: Math.max(0.3, Number($('v975SlingLength').value) || 3),
      load: Math.max(0.05, Number($('v975SlingLoad').value) || 0.7),
      speed: Math.max(0.5, Number($('v975SlingSpeed').value) || 5)
    });
    $('v975SlingResult').hidden = false;
    $('v975SlingResult').textContent =
      `${L('Swing period')} ${fmt(s.period, 2)} ${L('s')} · ${L('controller')} ≈ ${fmt(s.controllerPeriod, 1)} ${L('s')} · ${L('swing up to')} ${fmt(s.peakAngle, 0)}° · ${L('overshoot')} ${fmt(s.overshoot, 2)} ${L('m')} · ` +
      (s.calm !== null ? `${L('calm after')} ${fmt(s.calm, 1)} ${L('s')}` : L('still swinging after 20 s'));
    const v = $('v975SlingVerdict');
    v.hidden = false;
    v.dataset.tone = s.resonance || s.peakAngle > 45 ? 'danger' : s.peakAngle > 20 ? 'warning' : 'ok';
    v.textContent = s.resonance ? L('The swing period is close to the controller’s: the swing feeds itself. Change the cable length or brake much more gently.') :
      s.peakAngle > 45 ? L('The load swings very far: with the hard stop of the scene a load on a cable is dangerous. Brake gently.') :
      s.peakAngle > 20 ? L('The load swings noticeably; brake more gently with it.') : L('The swing stays small.');
    $('v975SlingCanvas').hidden = false;
    drawLineChart($('v975SlingCanvas'), {
      series: [{
        points: s.series.map(x => ({
          x: x.t,
          y: x.angle
        })),
        label: L('swing angle')
      }],
      xLabel: `${L('time')} · ${L('s')}`,
      yLabel: `${L('swing angle')} · °`,
      xFormat: x => fmt(x, 0),
      yFormat: y => fmt(y, 0),
      hLines: [{
        y: 0,
        label: ''
      }]
    });
  });

  // ---------- Two failed motors (plan medium 18) ----------
  $('v975FailRun').addEventListener('click', () => {
    const p = getParameters();
    const out = $('v975FailResult'),
      verdict = $('v975FailVerdict');
    out.hidden = false;
    verdict.hidden = false;
    const result = twoMotorFailures(p);
    if (!result) {
      out.textContent = L('This check is for drones with 6 or 8 motors.');
      verdict.dataset.tone = 'danger';
      verdict.textContent = L('With 4 motors, losing two means losing the attitude: the drone falls.');
      $('v975FailTable').innerHTML = '';
      return;
    }
    const names = {
      1: 'side by side',
      2: 'one motor between',
      3: 'two motors between',
      4: 'opposite'
    };
    const gapName = g => g.gap === p.rotors / 2 ? L('opposite') : L(names[g.gap] || 'apart');
    $('v975FailTable').innerHTML = table(['Failed pair', 'Pairs', 'Holds height', 'Holds attitude', 'Holds heading', 'Most loaded motor · × normal'],
      result.groups.map(g => [gapName(g), String(g.pairs), `${g.holds}/${g.pairs}`, `${g.level}/${g.pairs}`, `${g.heading}/${g.pairs}`, fmt(g.worstShare, 2)]));
    const all = result.groups.every(g => g.holds === g.pairs && g.level === g.pairs);
    const worst = Math.min(...result.groups.map(g => g.worstDeficit));
    out.textContent = `${L('Each motor can give')} ${fmt(result.cap, 1)}× ${L('its hover thrust')} · ${L('emergency descent')} ${fmt(result.descent, 1)} ${L('m/s')} · ${L('from 30 m in')} ${fmt(result.landingSeconds, 0)} ${L('s')}`;
    verdict.dataset.tone = all ? 'ok' : 'danger';
    verdict.textContent = all ?
      `${L('Any two motors can fail and the drone still holds its height and attitude. Land at once: the working motors carry up to')} ${fmt(Math.max(...result.groups.map(g => g.worstShare)), 1)}× ${L('their normal load and heat up.')}` :
      `${L('Some pairs leave too little thrust: the drone sinks at about')} ${fmt(result.sinkSpeed(worst), 1)} ${L('m/s')} ${L('(rough; the vortex ring state can make it worse).')}`;
  });
  return {
    refreshLanguage() {}
  };
}
