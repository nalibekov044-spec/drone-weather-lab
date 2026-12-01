// 0.97: terrain in the weather section. Loads a 6 × 6 km height grid around the forecast place, draws a shaded
// map with the wind and a height profile along the wind, and scales the forecast wind by the terrain estimate.
import {
  gridAround,
  elevationUrls,
  assembleHeights,
  terrainEstimate,
  heightAt
} from './terrain.js';
import {
  windModifiers,
  forecastHooks
} from './lab-095.js';
import {
  fetchJson
} from './errors.js';

const CACHE = 'dwl-terrain';

export function installTerrain(h) {
  const {
    L,
    k,
    fmt
  } = h;
  const $ = id => document.getElementById(id);
  const status = $('v95WeatherStatus');
  if (!status) return {
    refreshLanguage() {}
  };
  status.insertAdjacentHTML('afterend',
    `<div class="v97-terrain"><label class="check-control essential"><input type="checkbox" id="v97Terrain"> <span>${k('Take the terrain into account (90 m heights)')}</span></label><canvas id="v97TerrainMap" width="480" height="480" hidden aria-label="${L('Terrain map')}"></canvas><canvas id="v97TerrainProfile" width="640" height="170" hidden aria-label="${L('Height profile along the wind')}"></canvas><p class="control-hint essential" id="v97TerrainStatus"></p><p class="control-hint essential v97-credit" id="v97TerrainCredit" hidden>${k('Heights: Copernicus DEM GLO-90 through Open-Meteo.')}</p></div>`
  );
  let grid = null,
    last = null,
    loading = false;
  const say = text => $('v97TerrainStatus').textContent = text;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE));
    if (cached?.heights?.length === cached.n * cached.n) grid = {
      ...cached,
      heights: Float64Array.from(cached.heights)
    };
  } catch {}

  // 0.9.7: what went wrong, in words: no internet, the service refused, or its answer did not fit.
  const failure = error => {
    if (error?.kind === 'network') return L('Could not load the terrain. Check the internet connection and try again.');
    if (error?.kind === 'http') return error.status === 429 ? L('The height service is busy (too many requests). Try again in a minute.') :
      `${L('The height service answered with an error')} (${error.status}).`;
    console.error(error);
    return `${L('The height data could not be used')}: ${error?.message || error}`;
  };
  const matches = (g, lat, lon) => g && Math.abs(g.lat - lat) < 1e-4 && Math.abs(g.lon - lon) < 1e-4;

  async function load(lat, lon) {
    if (matches(grid, lat, lon)) return grid;
    const base = gridAround(lat, lon);
    say(L('Loading the terrain…'));
    // The ten requests go out together (Open-Meteo takes up to 100 points per request).
    const answers = await Promise.all(elevationUrls(base.points).map(fetchJson));
    const next = {
      lat,
      lon,
      n: base.n,
      spacing: base.spacing,
      heights: assembleHeights(answers, base.n)
    };
    try {
      localStorage.setItem(CACHE, JSON.stringify({
        ...next,
        heights: [...next.heights]
      }));
    } catch {}
    return next;
  }

  windModifiers.push(lifted => {
    if (!$('v97Terrain').checked || !matches(grid, lifted.latitude, lifted.longitude)) return null;
    const estimate = terrainEstimate(grid, lifted.values.windDirection, lifted.height);
    last = {
      estimate,
      direction: lifted.values.windDirection,
      height: lifted.height
    };
    draw();
    const what = {
      crest: L('on a crest'),
      slope: L('on the windward slope'),
      beyond: L('behind a crest'),
      lee: L('in the lee of a steep crest: turbulence and downdrafts, the wind is kept as forecast'),
      flat: L('no hill shapes the wind here')
    } [estimate.kind];
    const shape = {
      ridge: L('ridge'),
      hill: L('hill'),
      escarpment: L('escarpment')
    } [estimate.shape];
    let text = estimate.kind === 'flat' || estimate.kind === 'lee' ? `${L('Terrain')}: ${what}.` :
      `${L('Terrain')}: ${what}${shape ? ` (${shape} ${fmt(estimate.H, 0)} ${L('m')})` : ''}, ${L('wind')} ×${fmt(estimate.factor, 2)}${estimate.steep ? `, ${L('rough estimate: the slope is steep, the flow may separate')}` : ''}.`;
    if (estimate.lee && estimate.kind !== 'lee') text += ' ' + L('A steep crest upwind: expect turbulence and downdrafts.');
    say(text);
    return {
      factor: estimate.factor,
      note: text
    };
  });

  $('v97Terrain').addEventListener('change', async () => {
    const on = $('v97Terrain').checked;
    $('v97TerrainMap').hidden = $('v97TerrainProfile').hidden = $('v97TerrainCredit').hidden = !on;
    if (!on) {
      say('');
      forecastHooks.reapply();
      return;
    }
    const where = forecastHooks.current();
    if (!where) {
      say(L('Get the forecast first: the terrain is taken around the forecast place.'));
      return;
    }
    if (loading) return;
    loading = true;
    try {
      grid = await load(where.lat, where.lon);
      forecastHooks.reapply();
    } catch (error) {
      say(failure(error));
    } finally {
      loading = false;
    }
  });
  // A new forecast place loads its own terrain.
  document.addEventListener('dwl-forecast', async () => {
    if (!$('v97Terrain').checked || loading) return;
    const where = forecastHooks.current();
    if (!where || matches(grid, where.lat, where.lon)) return;
    loading = true;
    try {
      grid = await load(where.lat, where.lon);
      forecastHooks.reapply();
    } catch (error) {
      say(failure(error));
    } finally {
      loading = false;
    }
  });

  let relief = null;

  // Shaded relief with 100 m contour lines, light from the north-west.
  function shade(g, W, H, reach, lo, hi, ctx) {
    const image = ctx.createImageData(W, H),
      span = Math.max(1, hi - lo);
    const m = 2 * reach / Math.min(W, H);
    for (let py = 0; py < H; py++)
      for (let px = 0; px < W; px++) {
        const x = (px - W / 2) * m,
          y = (H / 2 - py) * m;
        const z = heightAt(g, x, y),
          east = heightAt(g, x + m, y),
          south = heightAt(g, x, y - m);
        const dx = east - heightAt(g, x - m, y),
          dy = heightAt(g, x, y + m) - south;
        const nx = -dx / (2 * m),
          ny = -dy / (2 * m),
          len = Math.hypot(nx, ny, 1);
        const light = Math.max(0, (-nx * 0.5 + ny * 0.5 + 0.7071) / len);
        const t = (z - lo) / span;
        const contour = Math.floor(z / 100) !== Math.floor(east / 100) || Math.floor(z / 100) !== Math.floor(south / 100);
        const k2 = contour ? 0.55 : 0.45 + 0.75 * light;
        const i = (py * W + px) * 4;
        image.data[i] = Math.min(255, (60 + 120 * t) * k2);
        image.data[i + 1] = Math.min(255, (90 + 100 * t) * k2);
        image.data[i + 2] = Math.min(255, (80 + 110 * t) * k2);
        image.data[i + 3] = 255;
      }
    return image;
  }

  function colors() {
    const css = getComputedStyle(document.documentElement);
    return {
      text: css.getPropertyValue('--text').trim() || '#eee',
      muted: css.getPropertyValue('--muted').trim() || '#999',
      accent: css.getPropertyValue('--accent').trim() || '#7fc',
      warning: css.getPropertyValue('--warning').trim() || '#fd6',
      line: css.getPropertyValue('--line').trim() || '#345'
    };
  }

  function draw() {
    if (!grid || !last) return;
    const map = $('v97TerrainMap'),
      ctx = map.getContext?.('2d');
    if (!ctx) return;
    const c = colors(),
      W = map.width,
      H = map.height;
    const reach = grid.spacing * (grid.n - 1) / 2;
    let lo = Infinity,
      hi = -Infinity;
    for (const z of grid.heights) {
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    if (relief?.grid !== grid || relief.width !== W) relief = {
      grid,
      width: W,
      image: shade(grid, W, H, reach, lo, hi, ctx)
    };
    ctx.putImageData(relief.image, 0, 0);
    // Wind: arrow from the upwind side through the point.
    const a = last.direction * Math.PI / 180,
      ux = Math.sin(a),
      uy = -Math.cos(a);
    const cx = W / 2,
      cy = H / 2,
      len = Math.min(W, H) * 0.32;
    ctx.strokeStyle = c.accent;
    ctx.fillStyle = c.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + ux * len, cy + uy * len);
    ctx.lineTo(cx - ux * len * 0.25, cy - uy * len * 0.25);
    ctx.stroke();
    const tipX = cx - ux * len * 0.25,
      tipY = cy - uy * len * 0.25,
      back = Math.atan2(uy, ux);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX + 14 * Math.cos(back - 0.45), tipY + 14 * Math.sin(back - 0.45));
    ctx.lineTo(tipX + 14 * Math.cos(back + 0.45), tipY + 14 * Math.sin(back + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = c.warning;
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '600 20px ui-sans-serif, system-ui';
    ctx.fillStyle = '#fff';
    ctx.fillText(L('N'), W - 30, 30);
    ctx.font = '18px ui-sans-serif, system-ui';
    ctx.fillText(`${fmt(lo, 0)}…${fmt(hi, 0)} ${L('m')} · 6 × 6 ${L('km')}`, 14, H - 16);
    drawProfile(c);
  }

  function drawProfile(c) {
    const canvas = $('v97TerrainProfile'),
      ctx = canvas.getContext?.('2d');
    if (!ctx) return;
    const W = canvas.width,
      H = canvas.height,
      p = last.estimate.profile;
    ctx.clearRect(0, 0, W, H);
    const lo = Math.min(...p.map(q => q.z)),
      hi = Math.max(...p.map(q => q.z)) + last.height,
      span = Math.max(1, hi - lo);
    const X = s => 20 + (s - p[0].s) / (p.at(-1).s - p[0].s) * (W - 40),
      Y = z => H - 24 - (z - lo) / span * (H - 44);
    ctx.fillStyle = c.line;
    ctx.beginPath();
    ctx.moveTo(X(p[0].s), H - 24);
    for (const q of p) ctx.lineTo(X(q.s), Y(q.z));
    ctx.lineTo(X(p.at(-1).s), H - 24);
    ctx.closePath();
    ctx.fill();
    const ground = p.reduce((a, b) => Math.abs(b.s) < Math.abs(a.s) ? b : a);
    ctx.fillStyle = c.warning;
    ctx.beginPath();
    ctx.arc(X(0), Y(ground.z + last.height), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = c.muted;
    ctx.font = '18px ui-sans-serif, system-ui';
    ctx.fillText(L('← upwind'), 22, 22);
    ctx.fillText(L('downwind →'), W - 150, 22);
  }

  return {
    refreshLanguage() {
      draw();
    },
    grid: () => grid
  };
}
