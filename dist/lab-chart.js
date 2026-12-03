// 0.92: small line chart for the flight log, mission plan and altitude ceiling.
// Colours come from the active theme, so the charts follow theme changes like the main graph.
// 0.9.7.5 (plan small 29): light colours for printing and for the PNG export, whatever the theme of the page.
const LIGHT = {
  bg: '#ffffff',
  line: '#d5dcda',
  text: '#16201d',
  muted: '#5b6b66',
  accent: '#0f8a65',
  blue: '#2f55d4',
  warning: '#b7791f',
  danger: '#c53030'
};
let printing = false;
function palette() {
  if (printing) return LIGHT;
  const style = getComputedStyle(document.documentElement);
  const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  return {
    bg: read('--plot-bg', read('--bg', '#081310')),
    line: read('--line', '#223a35'),
    text: read('--text', '#edf8f4'),
    muted: read('--muted', '#91aaa3'),
    accent: read('--accent', '#75f3c8'),
    blue: read('--blue', '#6d8dff'),
    warning: read('--warning', '#ffd166'),
    danger: read('--danger', '#ff6b75')
  };
}

// Decimals that a tick step needs, e.g. 0.05 → 2.
export const stepDigits = step => Math.max(0, Math.min(4, -Math.floor(Math.log10(Math.abs(step) || 1) + 1e-9)));

// "Nice" axis ticks: 1, 2 or 5 times a power of ten.
export function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max - min < 1e-12) {
    const pad = Math.max(1, Math.abs(max) * .1);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, count),
    power = 10 ** Math.floor(Math.log10(raw)),
    step = [1, 2, 5, 10].map(f => f * power).find(s => s >= raw) || 10 * power;
  const ticks = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return ticks;
}

// 0.9.7: a fixed number of decimals can print the same label twice on a short range ("0, 1, 1, 2" for a 6 s log, or
// "23,4" twice for a battery that hardly sags). Then the labels take as many decimals as the tick step needs. Labels
// that are not plain numbers, such as clock times, are left as they are.
function axisLabels(ticks, format) {
  const labels = ticks.map(v => format(v));
  if (!labels.some((label, i) => i && label === labels[i - 1])) return labels;
  if (!labels.every(label => /^[-−+]?[\d\s.,\u00a0\u202f]+$/.test(label))) return labels;
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const language = globalThis.document?.documentElement?.lang;
  const locale = language === 'ru' ? 'ru-RU' : language === 'es' ? 'es-ES' : 'en-US';
  return ticks.map(v => Number(v).toLocaleString(locale, {
    maximumFractionDigits: stepDigits(step)
  }));
}

// ---------- 0.9.7.5: tools of every chart (plan small 26–29) ----------
// PNG export (light colours), zoom with the mouse wheel (double click resets), the source of the data under the
// chart, and light charts when the page is printed.
const charts = new Set();
function chartLabel(key) {
  const language = globalThis.document?.documentElement?.lang;
  const text = {
    png: ['PNG', 'PNG', 'PNG'],
    tip: ['Save the chart as a PNG picture (light colours)', 'Сохранить график картинкой PNG (светлые цвета)', 'Guardar el gráfico como imagen PNG (colores claros)'],
    zoom: ['Wheel: zoom · double click: whole chart', 'Колесо: масштаб · двойной щелчок: весь график', 'Rueda: zoom · doble clic: gráfico entero'],
    model: ['Source: Drone Weather Lab model calculation', 'Источник: расчёт модели Drone Weather Lab', 'Fuente: cálculo del modelo de Drone Weather Lab']
  } [key];
  return text[language === 'ru' ? 1 : language === 'es' ? 2 : 0];
}
function chartTools(canvas, options) {
  if (typeof document === 'undefined' || !canvas.parentNode || !canvas.insertAdjacentElement) return;
  let bar = canvas._tools;
  if (!bar) {
    bar = document.createElement('div');
    bar.className = 'chart-tools';
    const source = document.createElement('span');
    source.className = 'chart-source';
    const png = document.createElement('button');
    png.type = 'button';
    png.className = 'button chart-png';
    png.addEventListener('click', () => exportPng(canvas));
    bar.append(source, png);
    canvas.insertAdjacentElement('afterend', bar);
    canvas._tools = bar;
    canvas.addEventListener('wheel', event => {
      const chart = canvas._chart || canvas._last;
      if (!chart?.layout) return;
      event.preventDefault();
      const {
        xMin,
        xMax
      } = chart.layout;
      const at = chart.layout.toX(event.offsetX);
      const factor = event.deltaY > 0 ? 1.25 : 0.8;
      const full = chart.full || [xMin, xMax];
      let lo = at - (at - xMin) * factor,
        hi = at + (xMax - at) * factor;
      if (hi - lo >= full[1] - full[0]) {
        canvas._zoom = null;
      } else {
        lo = Math.max(full[0], lo);
        hi = Math.min(full[1], hi);
        canvas._zoom = [lo, hi];
      }
      drawLineChart(canvas, chart.options);
    }, {
      passive: false
    });
    canvas.addEventListener('dblclick', () => {
      if (!canvas._zoom) return;
      canvas._zoom = null;
      const chart = canvas._chart || canvas._last;
      if (chart) drawLineChart(canvas, chart.options);
    });
  }
  bar.hidden = canvas.hidden;
  bar.querySelector('.chart-source').textContent = options.source || chartLabel('model');
  const png = bar.querySelector('.chart-png');
  png.textContent = chartLabel('png');
  png.title = chartLabel('tip');
  canvas.title = chartLabel('zoom');
}
function exportPng(canvas) {
  const chart = canvas._chart || canvas._last;
  if (!chart) return;
  // Draw once more on a hidden canvas in light colours and save that.
  const copy = document.createElement('canvas');
  const box = canvas.getBoundingClientRect();
  copy.width = Math.max(480, Math.round(box.width || canvas.width));
  copy.height = Math.max(240, Math.round(box.height || canvas.height));
  copy.getBoundingClientRect = () => ({
    width: copy.width,
    height: copy.height
  });
  printing = true;
  try {
    drawLineChart(copy, {
      ...chart.options,
      hover: null
    }, true);
  } finally {
    printing = false;
  }
  const a = document.createElement('a');
  a.href = copy.toDataURL('image/png');
  a.download = `drone-weather-lab-${(canvas.id || 'chart').replace(/[^a-z0-9-]/gi, '').toLowerCase()}.png`;
  document.body.append(a);
  a.click();
  a.remove();
}
if (typeof window !== 'undefined' && window.addEventListener) {
  const redraw = () => {
    for (const canvas of charts) {
      if (!canvas.isConnected) {
        charts.delete(canvas);
        continue;
      }
      const chart = canvas._chart || canvas._last;
      if (chart && !canvas.hidden) drawLineChart(canvas, chart.options);
    }
  };
  window.addEventListener('beforeprint', () => {
    printing = true;
    redraw();
  });
  window.addEventListener('afterprint', () => {
    printing = false;
    redraw();
  });
}

export function drawLineChart(canvas, options, offscreen = false) {
  // 0.9.7: charts without their own pointer handling get a readout. The pointer position is kept on the canvas, so
  // a chart that the app redraws every moment keeps showing it.
  const auto = options.hover === undefined;
  if (auto && Number.isFinite(canvas._hoverX)) {
    const first = (options.series || []).find(s => s.points?.length);
    if (first) {
      const point = first.points.reduce((a, b) => Math.abs(b.x - canvas._hoverX) < Math.abs(a.x - canvas._hoverX) ? b :
        a);
      const fx = options.xFormat || (v => String(v)),
        fy = options.yFormat || (v => String(v));
      options = {
        ...options,
        hover: {
          x: point.x,
          y: point.y,
          label: `${fx(point.x)} · ${fy(point.y, 0)}`
        }
      };
    }
  }
  const rect = canvas.getBoundingClientRect(),
    dpr = Math.min(2, window.devicePixelRatio || 1),
    width = Math.max(240, rect.width || canvas.width),
    height = Math.max(120, rect.height || canvas.height);
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d'),
    c = palette(),
    font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, width, height);
  ctx.font = font;
  // 0.9.7.5: a zoomed chart shows only its window of x.
  const zoom = !offscreen && canvas._zoom;
  let series = (options.series || []).filter(s => s.points?.length);
  if (zoom) series = series.map(s => ({
    ...s,
    points: s.points.filter(p => p.x >= zoom[0] && p.x <= zoom[1])
  })).filter(s => s.points.length);
  const all = series.flatMap(s => s.points);
  if (!all.length) {
    if (canvas._tools) canvas._tools.hidden = true;
    ctx.fillStyle = c.muted;
    ctx.textBaseline = 'middle';
    ctx.fillText(options.empty || '', 16, height / 2);
    return null;
  }
  const margin = {
    top: 22,
    right: 16,
    bottom: 34,
    left: width < 480 ? 46 : 58
  };
  const plot = {
    x: margin.left,
    y: margin.top,
    w: width - margin.left - margin.right,
    h: height - margin.top - margin.bottom
  };
  let xMin = zoom ? zoom[0] : options.xMin ?? Math.min(...all.map(p => p.x)),
    xMax = zoom ? zoom[1] : options.xMax ?? Math.max(...all.map(p => p.x));
  if (xMax - xMin < 1e-9) xMax = xMin + 1;
  const extraY = (options.hLines || []).map(l => l.y);
  let yMin = options.yMin ?? Math.min(...all.map(p => p.y), ...extraY),
    yMax = options.yMax ?? Math.max(...all.map(p => p.y), ...extraY);
  if (options.yMin === undefined || options.yMax === undefined) {
    const pad = yMax - yMin > 1e-9 ? (yMax - yMin) * .08 : Math.max(1, Math.abs(yMax) * .1);
    if (options.yMin === undefined) yMin -= pad;
    if (options.yMax === undefined) yMax += pad;
  }
  const yTicks = niceTicks(yMin, yMax, Math.max(2, Math.floor(plot.h / 34)));
  if (options.yMin === undefined && yTicks.length) yMin = Math.min(yMin, yTicks[0]);
  if (options.yMax === undefined && yTicks.length) yMax = Math.max(yMax, yTicks.at(-1));
  const yStep = yTicks.length > 1 ? yTicks[1] - yTicks[0] : 1;
  const X = v => plot.x + (v - xMin) / (xMax - xMin) * plot.w,
    Y = v => plot.y + plot.h - (v - yMin) / Math.max(1e-12, yMax - yMin) * plot.h;
  const fx = options.xFormat || (v => String(v)),
    fy = options.yFormat || (v => String(v));
  for (const band of options.bands || []) {
    ctx.fillStyle = band.color || 'rgba(240,95,90,.12)';
    ctx.fillRect(X(band.x0), plot.y, X(band.x1) - X(band.x0), plot.h);
  }
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1;
  ctx.fillStyle = c.muted;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const yShown = yTicks.filter(v => v >= yMin - 1e-9 && v <= yMax + 1e-9),
    yLabels = axisLabels(yShown, v => fy(v, yStep));
  yShown.forEach((v, i) => {
    ctx.beginPath();
    ctx.moveTo(plot.x, Y(v));
    ctx.lineTo(plot.x + plot.w, Y(v));
    ctx.stroke();
    ctx.fillText(yLabels[i], plot.x - 8, Y(v));
  });
  const xTicks = options.xTicks || niceTicks(xMin, xMax, Math.max(2, Math.floor(plot.w / 90)));
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  const xShown = xTicks.filter(v => v >= xMin - 1e-9 && v <= xMax + 1e-9),
    xLabels = axisLabels(xShown, v => fx(v));
  xShown.forEach((v, i) => {
    ctx.beginPath();
    ctx.moveTo(X(v), plot.y + plot.h);
    ctx.lineTo(X(v), plot.y + plot.h + 4);
    ctx.stroke();
    ctx.fillText(xLabels[i], X(v), plot.y + plot.h + 8);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (options.yLabel) ctx.fillText(options.yLabel, plot.x, 13);
  if (options.xLabel) {
    ctx.textAlign = 'right';
    ctx.fillText(options.xLabel, plot.x + plot.w, 13);
  }
  // Vertical markers, e.g. mission stage boundaries.
  ctx.textAlign = 'left';
  for (const marker of options.vLines || []) {
    const x = X(marker.x);
    ctx.strokeStyle = c.line;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
    ctx.stroke();
    ctx.setLineDash([]);
    if (marker.label) {
      ctx.fillStyle = c.muted;
      ctx.fillText(marker.label, x + 4, plot.y + 12);
    }
  }
  for (const line of options.hLines || []) {
    ctx.strokeStyle = c[line.tone || 'warning'] || line.tone;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(plot.x, Y(line.y));
    ctx.lineTo(plot.x + plot.w, Y(line.y));
    ctx.stroke();
    ctx.setLineDash([]);
    if (line.label) {
      ctx.fillStyle = c[line.tone || 'warning'] || line.tone;
      ctx.textAlign = line.align === 'left' ? 'left' : 'right';
      ctx.fillText(line.label, line.align === 'left' ? plot.x + 6 : plot.x + plot.w - 4, Y(line.y) - 5);
      ctx.textAlign = 'left';
    }
  }
  for (const s of series) {
    ctx.strokeStyle = c[s.tone || 'accent'] || s.tone;
    ctx.lineWidth = s.width || 2;
    ctx.setLineDash(s.dashed ? [5, 4] : []);
    ctx.beginPath();
    s.points.forEach((p, i) => i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const p of s.points.filter(p => p.dot)) {
      ctx.fillStyle = c[s.tone || 'accent'] || s.tone;
      ctx.beginPath();
      ctx.arc(X(p.x), Y(p.y), 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const layout = {
    plot,
    xMin,
    xMax,
    yMin,
    yMax,
    X,
    Y,
    width,
    height,
    toX: offsetX => xMin + (offsetX - plot.x) / plot.w * (xMax - xMin)
  };
  // Hover crosshair.
  if (options.hover && Number.isFinite(options.hover.x)) {
    const hx = X(options.hover.x);
    ctx.strokeStyle = c.text;
    ctx.globalAlpha = .45;
    ctx.beginPath();
    ctx.moveTo(hx, plot.y);
    ctx.lineTo(hx, plot.y + plot.h);
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (Number.isFinite(options.hover.y)) {
      ctx.fillStyle = c.text;
      ctx.beginPath();
      ctx.arc(hx, Y(options.hover.y), 4, 0, Math.PI * 2);
      ctx.fill();
    }
    // 0.9.7: the values under the pointer.
    if (options.hover.label) {
      const text = options.hover.label,
        boxW = ctx.measureText(text).width + 12;
      const bx = Math.min(plot.x + plot.w - boxW, Math.max(plot.x, hx + 8)),
        by = plot.y + 4;
      ctx.fillStyle = c.bg;
      ctx.globalAlpha = .9;
      ctx.fillRect(bx, by, boxW, 18);
      ctx.globalAlpha = 1;
      ctx.fillStyle = c.text;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 6, by + 9);
      ctx.textBaseline = 'alphabetic';
    }
  }
  if (!offscreen && typeof canvas.addEventListener === 'function') {
    const everything = (options.series || []).flatMap(s => s.points || []);
    canvas._last = {
      options: {
        ...options,
        hover: auto ? undefined : options.hover
      },
      layout,
      full: [options.xMin ?? Math.min(...everything.map(p => p.x)), options.xMax ?? Math.max(...everything.map(p => p.x))]
    };
    charts.add(canvas);
    chartTools(canvas, options);
  }
  if (auto && !offscreen && typeof canvas.addEventListener === 'function') {
    canvas._chart = {
      full: canvas._last?.full,
      options: {
        ...options,
        hover: undefined
      },
      layout
    };
    if (!canvas._hoverReady) {
      canvas._hoverReady = true;
      canvas.addEventListener('pointermove', event => {
        const chart = canvas._chart;
        if (!chart) return;
        canvas._hoverX = chart.layout.toX(event.offsetX);
        drawLineChart(canvas, chart.options);
      });
      canvas.addEventListener('pointerleave', () => {
        canvas._hoverX = undefined;
        if (canvas._chart) drawLineChart(canvas, canvas._chart.options);
      });
    }
  }
  return layout;
}
