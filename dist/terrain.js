// 0.97: terrain around the flight point and what it does to the wind.
// Heights come from the Open-Meteo Elevation API (a 90 m digital elevation model). The wind estimate follows the
// Taylor and Lee (1984) guidelines for low hills and ridges: the largest fractional speed-up above a crest is
// ΔSmax = B·H/L (B = 2.0 for a long ridge, 1.6 for a round hill), it fades with height as exp(-A·z/L) (A = 3 for a
// ridge, 4 for a hill) and along the slope linearly from the upwind foot to the crest; behind the crest it fades as
// 1 - x/(μ·L) as in the ASCE 7 topographic factor (μ = 1.5, or 4 behind an escarpment: B = 0.8, A = 2.5). H is the crest
// height above the upwind foot, L the distance from the crest to the point at half that height. Above a slope
// steeper than H/L = 0.5 the guidelines no longer hold (the flow separates): H/L is capped there, L becomes 2H (as in
// ASCE 7) and the result is marked as rough. Below and behind a steep crest the point is in its lee: the flow there
// is turbulent and the guidelines say nothing, so the forecast wind is kept and the point is only marked.

export const GRID_POINTS = 31;
export const MIN_HILL_M = 20;
export const GRID_SPAN_M = 6000;
export const CHUNK = 100;
const EARTH_M_PER_DEG = 111320;

// A square of n × n points centred on the place, row 0 in the north, column 0 in the west.
export function gridAround(lat, lon, n = GRID_POINTS, spanM = GRID_SPAN_M) {
  if (!(Math.abs(lat) <= 89 && Math.abs(lon) <= 180) || !(n >= 3) || !(spanM > 0)) throw Error('terrain-grid');
  const spacing = spanM / (n - 1),
    points = [];
  const dLat = spacing / EARTH_M_PER_DEG,
    dLon = spacing / (EARTH_M_PER_DEG * Math.cos(lat * Math.PI / 180));
  const half = (n - 1) / 2;
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++) points.push([lat + (half - row) * dLat, lon + (col - half) * dLon]);
  return {
    lat,
    lon,
    n,
    spacing,
    points
  };
}

export function elevationUrls(points, chunk = CHUNK) {
  const urls = [];
  for (let i = 0; i < points.length; i += chunk) {
    const part = points.slice(i, i + chunk);
    urls.push(`https://api.open-meteo.com/v1/elevation?latitude=${part.map(p => p[0].toFixed(5)).join(',')}&longitude=${part.map(p => p[1].toFixed(5)).join(',')}`);
  }
  return urls;
}

// Joins the answers of the requests into one height grid. Every height must be a finite number.
export function assembleHeights(answers, n) {
  const heights = answers.flatMap(a => {
    if (!a || !Array.isArray(a.elevation)) throw Error('terrain-format');
    return a.elevation;
  });
  if (heights.length !== n * n || heights.some(h => typeof h !== 'number' || !Number.isFinite(h) || Math.abs(h) >
      9000)) throw Error('terrain-format');
  return Float64Array.from(heights);
}

// Height at (x east, y north) metres from the centre, bilinear between grid points; edges are held.
export function heightAt(grid, x, y) {
  const {
    n,
    spacing,
    heights
  } = grid;
  const half = (n - 1) / 2;
  const c = Math.min(n - 1, Math.max(0, x / spacing + half)),
    r = Math.min(n - 1, Math.max(0, half - y / spacing));
  const c0 = Math.min(n - 2, Math.floor(c)),
    r0 = Math.min(n - 2, Math.floor(r));
  const fc = c - c0,
    fr = r - r0;
  const h = (rr, cc) => heights[rr * n + cc];
  return (1 - fr) * ((1 - fc) * h(r0, c0) + fc * h(r0, c0 + 1)) + fr * ((1 - fc) * h(r0 + 1, c0) + fc * h(r0 + 1,
    c0 + 1));
}

// Heights along the wind through the centre. s < 0 is upwind (where the wind comes from), s > 0 downwind.
export function profileAlongWind(grid, windFromDeg, step = 50) {
  const a = windFromDeg * Math.PI / 180,
    ux = Math.sin(a),
    uy = Math.cos(a);
  const reach = grid.spacing * (grid.n - 1) / 2;
  const out = [];
  for (let s = -reach; s <= reach + 1e-9; s += step) out.push({
    s,
    z: heightAt(grid, -s * ux, -s * uy)
  });
  return out;
}

// Taylor and Lee (1984): ΔSmax = B·H/L at the crest, fading with height as exp(-A·z/L). Downwind of a crest
// without separation the speed-up fades linearly to zero at μ·L (ASCE 7: μ = 1.5, 4 behind an escarpment).
export const SHAPES = {
  ridge: { B: 2.0, A: 3, mu: 1.5 },
  hill: { B: 1.6, A: 4, mu: 1.5 },
  escarpment: { B: 0.8, A: 2.5, mu: 4 }
};
// Lee slopes steeper than this (about 17°) make the flow separate (Taylor and Lee: about 0.3).
export const SEPARATION_SLOPE = 0.3;
const FLAT = 0.02;

// The crest ahead: walks downwind from index i while the terrain keeps rising and returns where it stops.
function crestAhead(profile, i) {
  const step = Math.abs(profile[1].s - profile[0].s);
  let j = i;
  while (profile[j + 1] && Math.abs(profile[j + 1].s) <= 1500 && profile[j + 1].z - profile[j].z > FLAT * step) j++;
  return j;
}

// The crest behind: walks upwind across level ground, then up while the terrain rises. On a plateau it stops at the
// plateau's upwind edge, below a cliff at the top of the cliff, on a lee slope at the top of the hill.
function crestBehind(profile, i) {
  const step = Math.abs(profile[1].s - profile[0].s);
  let j = i,
    climbed = false;
  while (profile[j - 1] && Math.abs(profile[j - 1].s) <= 1500) {
    const rise = profile[j - 1].z - profile[j].z;
    if (rise > FLAT * step) {
      climbed = true;
      j--;
    } else if (!climbed && rise >= -FLAT * step) j--;
    else break;
  }
  return j;
}

// Height H and half-length L of the crest at index c, from the terrain up to 3 km upwind of it.
function crestGeometry(profile, c) {
  const crest = profile[c];
  let footIndex = c;
  for (let j = c; j >= 0 && profile[j].s >= crest.s - 3000; j--)
    if (profile[j].z < profile[footIndex].z) footIndex = j;
  const foot = profile[footIndex];
  const H = crest.z - foot.z;
  let L = null;
  for (let j = c; j > footIndex; j--) {
    const a = profile[j - 1],
      b = profile[j];
    if (a.z <= foot.z + H / 2 && b.z > foot.z + H / 2) {
      // Linear interpolation between the two samples around the half height.
      L = crest.s - (a.s + (foot.z + H / 2 - a.z) / (b.z - a.z) * (b.s - a.s));
      break;
    }
  }
  return { crest, foot, H, L };
}

// Fractional speed-up at the flight point from one crest, without the shape (the caller chooses it).
function speedUpFrom(g, shape, heightAgl) {
  const { B, A, mu } = SHAPES[shape];
  let slope = g.H / g.L,
    L = g.L;
  const steep = slope > 0.5;
  if (steep) {
    slope = 0.5;
    L = 2 * g.H;
  }
  const x = 0 - g.crest.s;
  // Upwind of the crest: linear from the base, 2L upwind (0), to the crest (1), as Taylor and Lee suggest; the small
  // slowdown near the base is not credited. Downwind: ASCE 7.
  const along = x <= 0 ? Math.max(0, Math.min(1, 1 + x / (2 * L))) : Math.max(0, 1 - x / (mu * L));
  const speedUp = Math.min(1.2, B * slope * along * Math.exp(-A * Math.max(0, heightAgl) / L));
  return { speedUp, steep, x, L: g.L };
}

// Is the crest at profile index c an escarpment (the ground stays high behind it)?
function isEscarpment(profile, c, g) {
  const reach = Math.max(2 * g.L, 600);
  const behind = profile.filter(p => p.s > g.crest.s && p.s <= g.crest.s + reach);
  return behind.length > 0 && Math.min(...behind.map(p => p.z)) > g.crest.z - g.H / 2;
}

// Wind factor at the centre of the profile, at heightAgl above the local ground. shapeOf(c, g) can tell a long
// ridge from a round hill (the profile alone cannot); without it every crest counts as a ridge, the larger estimate.
export function terrainWind(profile, heightAgl, shapeOf = () => 'ridge') {
  const i0 = profile.reduce((best, p, i) => Math.abs(p.s) < Math.abs(profile[best].s) ? i : best, 0);
  const z0 = profile[i0].z;
  const step = Math.abs(profile[1].s - profile[0].s);
  const result = { factor: 1, speedUp: 0, kind: 'flat', shape: 'flat', H: 0, L: null, x: null, steep: false,
    rough: false, lee: false };
  const consider = (c, downwindOfCrest) => {
    const g = crestGeometry(profile, c);
    if (!(g.H >= MIN_HILL_M) || !(g.L > 0)) return;
    const shape = isEscarpment(profile, c, g) ? 'escarpment' : shapeOf(c, g);
    const r = speedUpFrom(g, shape, heightAgl);
    if (r.speedUp > result.speedUp || (result.kind === 'flat' && r.speedUp >= 0)) {
      Object.assign(result, {
        speedUp: r.speedUp,
        factor: 1 + r.speedUp,
        shape,
        H: g.H,
        L: r.L,
        x: r.x,
        steep: r.steep,
        rough: r.steep,
        kind: r.speedUp < 0.005 ? 'flat' : Math.abs(r.x) <= 0.15 * r.L ? 'crest' : downwindOfCrest ? 'beyond' : 'slope'
      });
    }
  };
  // The crest ahead: the point is on rising ground (or on the crest itself).
  const risingAhead = profile[i0 + 1] && profile[i0 + 1].z - z0 > FLAT * step;
  const roseBehind = profile[i0 - 1] && z0 - profile[i0 - 1].z > FLAT * step;
  if (risingAhead) consider(crestAhead(profile, i0), false);
  else if (roseBehind) consider(i0, false);
  // The crest behind: walking upwind, the ground rises (or stays level on a plateau) up to it.
  const back = crestBehind(profile, i0);
  if (back !== i0) {
    let c = back;
    // On a plateau the crest is its upwind edge; on a slope it is the top.
    const crest = profile[c];
    const drop = crest.z - z0;
    let steepest = 0;
    for (let j = c; j < i0; j++) steepest = Math.max(steepest, (profile[j].z - profile[j + 1].z) / step);
    if (drop >= MIN_HILL_M && steepest > SEPARATION_SLOPE && z0 + heightAgl < crest.z + drop / 2 &&
      -crest.s <= 10 * drop) {
      // Separated flow behind a steep crest: turbulence and downdrafts. No shelter is credited.
      result.lee = true;
      result.rough = true;
      if (result.kind === 'flat') Object.assign(result, { kind: 'lee', shape: 'lee', H: drop, x: -crest.s });
    } else if (c !== i0) consider(c, true);
  }
  return result;
}

// Is the crest a long ridge across the wind (true) or a round hill (false)? Heights at ±L across the wind.
export function isRidgeAcross(grid, windFromDeg, crestS, L, crestZ, H) {
  const a = windFromDeg * Math.PI / 180,
    ux = Math.sin(a),
    uy = Math.cos(a);
  const cx = -crestS * ux,
    cy = -crestS * uy;
  const side = [-1, 1].map(k => heightAt(grid, cx + k * L * uy, cy - k * L * ux));
  return side.every(z => z >= crestZ - H / 4);
}

// Everything the panel needs in one call.
export function terrainEstimate(grid, windFromDeg, heightAgl) {
  const profile = profileAlongWind(grid, windFromDeg);
  const r = terrainWind(profile, heightAgl, (c, g) => isRidgeAcross(grid, windFromDeg, g.crest.s, g.L, g.crest.z,
    g.H) ? 'ridge' : 'hill');
  return {
    ...r,
    profile
  };
}

// Shaded relief with 100 m contour lines, light from the north-west (0.97 terrain card; 0.9.7.5 route map too).
export function shadeRelief(g, W, H, reach, lo, hi, ctx) {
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
