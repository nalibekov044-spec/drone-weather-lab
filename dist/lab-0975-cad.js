// 0.9.7.5 (plan 0.98.4, super-global 8): a drag table of the drone from the CFD for several wind directions and
// tilts, which the flight model can use instead of one drag coefficient and one area. The rotors are switched off for
// these runs, so the force on the solid parts is the drag of the airframe alone (momentum exchange on the walls).
import {
  calculate,
  dragAreas
} from './physics.js';
import {
  geometryFor
} from './drone-builder.js';
import {
  matchedViscosity
} from './cfd-diagnostics.js';
import {
  flightExtras
} from './flight-extras.js';

export const DRAG_DIRECTIONS = [0, 45, 90];
export const DRAG_TILTS = [0, 20];
export const DRAG_SPEED = 10;

// The CFD request of one run, like the airflow scene's, without thrust.
export function dragRunConfig(p, direction, tilt, quality = 'balanced', mesh = null) {
  const r = calculate({
    ...p,
    windSpeed: 0
  });
  const design = geometryFor(p);
  const t = tilt * Math.PI / 180;
  const config = {
    quality,
    dronePreset: p.dronePreset,
    rotors: p.rotors,
    frameSize: design.frameSize || p.frameSize,
    // A drone tilted nose-down into a horizontal wind sees the same flow as a level drone in a wind from below.
    windSpeed: DRAG_SPEED * Math.cos(t),
    windDirection: direction,
    verticalWind: DRAG_SPEED * Math.sin(t),
    turbulence: 0,
    downwashSpeed: 0,
    density: r.density,
    temperature: p.temperature,
    propRadius: p.diameter * 0.0254 / (2 * design.worldScale),
    flowObstacle: 'none',
    obstacleSize: 0,
    worldScale: design.worldScale,
    geometryParts: design.parts,
    rotorCenters: design.rotors,
    solverMode: 'trt',
    smagorinsky: 0,
    rotorTorques: Array(p.rotors).fill(0),
    rotorThrusts: Array(p.rotors).fill(0),
    iterationBudget: 'deep',
    modelRevision: 0,
    meshEnabled: Boolean(mesh)
  };
  config.kinematicViscosity = matchedViscosity(config);
  return {
    ...config,
    meshTriangles: mesh
  };
}

// Drag area (Cd × A, m²) from the mean force of a run: the force along the airflow over the dynamic pressure.
export function dragFromForce(force, direction, tilt, density) {
  const t = tilt * Math.PI / 180,
    d = direction * Math.PI / 180;
  const u = [Math.cos(d) * Math.cos(t), Math.sin(t), Math.sin(d) * Math.cos(t)];
  const along = force[0] * u[0] + force[1] * u[1] + force[2] * u[2];
  return along / (0.5 * density * DRAG_SPEED ** 2);
}

export function installCadDrag(api, h) {
  const {
    L,
    k,
    fmt,
    escape
  } = h;
  const {
    getParameters,
    invalidate
  } = api;
  const $ = id => document.getElementById(id);
  const view = $('airflowView');
  if (!view) return {
    refreshLanguage() {}
  };
  const html = `<div class="lab-card" id="v975DragCard"><h3>${k('Drag from the CFD for the flight')}</h3><p class="lab-note">${k('Six flow runs around the drone without the rotors: wind from the front, at 45° and from the side, with the drone level and tilted by 20°. The force on the airframe gives Cd × area for each case; the flight model can then take this table instead of one drag coefficient and one area. With the CAD mesh in the CFD switched on, the runs use your own body.')}</p>` +
    `<div class="lab-form"><label>${k('Grid')}<select id="v975DragQuality"><option value="balanced">${L('Balanced (about a minute)')}</option><option value="fast">${L('Fast (rough, may not settle)')}</option></select></label></div>` +
    `<div class="lab-actions"><button type="button" class="button button-primary" id="v975DragRun">${k('Calculate the drag table')}</button><button type="button" class="button" id="v975DragStop" disabled>${k('Stop')}</button></div>` +
    `<output id="v975DragResult" class="result-ribbon" hidden></output><div id="v975DragTable"></div><label class="check-control"><input type="checkbox" id="v975DragUse" disabled> <span>${k('Use this table in the flight model')}</span></label><p class="control-hint" id="v975DragNote"></p></div>`;
  // Below the solver tools, outside the 3D stage (whose canvas covers the stage).
  const anchor = view.querySelector(':scope > .solver-toolbar');
  if (anchor) anchor.insertAdjacentHTML('afterend', html);
  else view.insertAdjacentHTML('beforeend', html);

  let worker = null,
    running = false,
    table = null;
  const stopWorker = () => {
    worker?.terminate();
    worker = null;
  };
  const run = (config, key) => new Promise((resolve, reject) => {
    if (!worker) worker = new Worker(new URL("./cfd-worker.js", import.meta.url), {
      type: "module"
    });
    worker.onmessage = ({
      data
    }) => {
      if (data.key !== key) return;
      if (data.type === 'result') resolve(data.field.stats);
      else if (data.type === 'error') reject(Error(data.message));
    };
    worker.onerror = event => reject(Error(event.message || 'worker'));
    worker.postMessage({
      key,
      config
    });
  });
  const modelCdA = p => p.dragCoefficient * dragAreas({
    ...p,
    cfdDrag: null
  }, 0).frontal;

  function render(p) {
    if (!table) return;
    const head = ['Wind from', ...DRAG_TILTS.map(t => `${L('tilt')} ${t}°`)];
    const names = {
      0: L('the front'),
      45: '45°',
      90: L('the side')
    };
    $('v975DragTable').innerHTML =
      `<div class="table-scroll"><table class="lab-table"><thead><tr>${head.map(t => `<th>${escape(L(t))}</th>`).join('')}</tr></thead><tbody>${DRAG_DIRECTIONS.map((d, i) => `<tr><td>${escape(names[d])}</td>${table.cdA[i].map((v, j) => `<td>${fmt(v, 4)} ${escape(L('m²'))}${table.converged[i][j] ? '' : ' *'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    const front = table.cdA[0][0],
      model = modelCdA(p);
    $('v975DragResult').hidden = false;
    $('v975DragResult').textContent =
      `${L('CFD, wind from the front')}: Cd × A = ${fmt(front, 4)} ${L('m²')} · ${L('settings')}: ${fmt(model, 4)} ${L('m²')} (${front > model ? '+' : ''}${fmt((front / model - 1) * 100, 0)}%)`;
    $('v975DragNote').textContent = table.converged.flat().every(Boolean) ? L('All runs settled.') :
      L('* this run did not settle within its iterations: take its value as rough.');
  }

  $('v975DragRun').addEventListener('click', async () => {
    if (running) return;
    running = true;
    $('v975DragRun').disabled = true;
    $('v975DragStop').disabled = false;
    const p = getParameters();
    const quality = $('v975DragQuality').value;
    const mesh = flightExtras.mesh;
    const cdA = DRAG_DIRECTIONS.map(() => DRAG_TILTS.map(() => NaN)),
      converged = DRAG_DIRECTIONS.map(() => DRAG_TILTS.map(() => false));
    let done = 0;
    const total = DRAG_DIRECTIONS.length * DRAG_TILTS.length;
    try {
      for (let i = 0; i < DRAG_DIRECTIONS.length; i++)
        for (let j = 0; j < DRAG_TILTS.length; j++) {
          if (!running) throw Error('stopped');
          $('v975DragResult').hidden = false;
          $('v975DragResult').textContent = `${L('Flow run')} ${done + 1} / ${total}…`;
          const config = dragRunConfig(p, DRAG_DIRECTIONS[i], DRAG_TILTS[j], quality, mesh);
          const stats = await run(config, `drag-${i}-${j}-${Date.now()}`);
          cdA[i][j] = Math.max(1e-5, dragFromForce(stats.meanSurfaceForce, DRAG_DIRECTIONS[i], DRAG_TILTS[j], config.density));
          converged[i][j] = Boolean(stats.converged);
          done++;
        }
      table = {
        directions: DRAG_DIRECTIONS,
        tilts: DRAG_TILTS,
        cdA,
        converged,
        quality,
        mesh: Boolean(mesh)
      };
      flightExtras.cfdDrag = table;
      $('v975DragUse').disabled = false;
      render(p);
    } catch (error) {
      $('v975DragResult').hidden = false;
      $('v975DragResult').textContent = error?.message === 'stopped' ? L('Stopped.') : `${L('The flow run failed')}: ${error?.message || error}`;
    } finally {
      running = false;
      stopWorker();
      $('v975DragRun').disabled = false;
      $('v975DragStop').disabled = true;
    }
  });
  $('v975DragStop').addEventListener('click', () => {
    running = false;
    stopWorker();
  });
  $('v975DragUse').addEventListener('change', () => {
    flightExtras.useCfdDrag = $('v975DragUse').checked && Boolean(table);
    invalidate?.();
    flightExtras.refresh();
  });
  return {
    refreshLanguage() {
      if (table) render(getParameters());
    }
  };
}
