// 0.97 checks. Run: node --experimental-vm-modules scripts/verify-v097.mjs
// Sections are added as the parts of 0.97 land: CAD import, imports hardening, terrain, propellers, logs, battery.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..'), mods = new Map();
async function load(name) {
  const file = path.resolve(root, 'dist', name + '.js');
  if (mods.has(file)) return mods.get(file);
  const pending = (async () => {
    const m = new vm.SourceTextModule(fs.readFileSync(file, 'utf8'));
    await m.link(s => load(s.replace('./', '').replace('.js', '')));
    return m;
  })();
  mods.set(file, pending);
  return pending;
}
async function ns(name) { const m = await load(name); if (m.status !== 'evaluated') await m.evaluate(); return m.namespace; }
const near = (a, b, t, msg = '') => assert(Math.abs(a - b) <= t, `${msg} ${a} versus ${b}`);
const report = { version: '0.9.7-beta' };
const only = process.argv[2];
const section = async (name, fn) => { if (only && only !== name) return; await fn(); console.log('ok', name); };

// A ZIP with several deflated entries, as 3MF archives are built.
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const n = Buffer.from(name), d = zlib.deflateRawSync(Buffer.isBuffer(text) ? text : Buffer.from(text));
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(d.length, 18); lh.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
    const local = Buffer.concat([lh, n, d]); locals.push(local); centrals.push(Buffer.concat([c, n])); offset += local.length;
  }
  const dir = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(entries.length, 8); e.writeUInt16LE(entries.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(offset, 16);
  const z = Buffer.concat([...locals, dir, e]);
  return z.buffer.slice(z.byteOffset, z.byteOffset + z.length);
}
const boxXml = (w, d, h, q = '"') => {
  const v = [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return `<mesh><vertices>${v.map(p => `<vertex x=${q}${p[0]}${q} y=${q}${p[1]}${q} z=${q}${p[2]}${q}/>`).join('')}</vertices><triangles>${f.map(t => `<triangle v1=${q}${t[0]}${q} v2=${q}${t[1]}${q} v3=${q}${t[2]}${q}/>`).join('')}</triangles></mesh>`;
};

await section('cad', async () => {
  const mesh = await ns('mesh-import');
  // Units: a 3MF in inches becomes millimetres.
  const inch = await mesh.parseMeshAsync(zip([['3D/3dmodel.model', `<model unit="inch"><resources><object id="1">${boxXml(4, 4, 0.8)}</object></resources><build><item objectid="1"/></build></model>`]]), 'inch.3mf');
  near(inch.sourceVolume / (4 * 4 * 0.8 * 25.4 ** 3), 1, 1e-6, 'inch volume'); near(Math.max(...inch.sourceDimensions), 101.6, 1e-4);
  // Bambu Studio style: the mesh lives in another model file, the build places two copies with transforms.
  const objectFile = `<model unit="millimeter"><resources><object id="1">${boxXml(100, 50, 20)}</object></resources></model>`;
  const rootFile = `<model unit="millimeter" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"><resources><object id="2"><components><component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/></components></object></resources><build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 100 0 0"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 300 0 0"/></build></model>`;
  const two = await mesh.parseMeshAsync(zip([['3D/3dmodel.model', rootFile], ['3D/Objects/object_1.model', objectFile]]), 'bambu.3mf');
  assert.equal(two.sourceTriangleCount, 24); near(two.sourceDimensions[0], 300, 1e-4, 'two copies 100 mm wide, 200 mm apart'); near(two.sourceVolume / (2 * 100 * 50 * 20), 1, 1e-6);
  // A rotation of 90° about Z swaps the footprint, a component transform is applied before the item transform.
  const rot = await mesh.parseMeshAsync(zip([['3D/3dmodel.model', `<model><resources><object id="1">${boxXml(100, 50, 20)}</object><object id="2"><components><component objectid="1" transform="0 1 0 -1 0 0 0 0 1 0 0 0"/></components></object></resources><build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 5"/></build></model>`]]), 'rot.3mf');
  near(rot.sourceDimensions[0], 50, 1e-6); near(rot.sourceDimensions[1], 100, 1e-6); near(rot.sourceBounds.min[2], 5, 1e-6);
  // Attributes in single quotes are valid XML and are read.
  const quoted = await mesh.parseMeshAsync(zip([['3D/3dmodel.model', `<model unit='millimeter'><resources><object id='1'>${boxXml(10, 10, 10, "'")}</object></resources><build><item objectid='1'/></build></model>`]]), 'q.3mf');
  near(quoted.sourceVolume, 1000, 1e-6);
  // A damaged archive and a "zip bomb" give a clear message instead of a crash.
  const broken = Buffer.from(zip([['3D/3dmodel.model', '<model/>']])); broken.writeUInt32LE(0xffffff, broken.length - 6);
  await assert.rejects(mesh.parseMeshAsync(broken.buffer.slice(broken.byteOffset, broken.byteOffset + broken.length), 'b.3mf'), /Повреждённый 3MF/);
  const bomb = Buffer.alloc(mesh.MAX_3MF_XML_BYTES + 1024 * 1024, 0x20);
  await assert.rejects(mesh.parseMeshAsync(zip([['3D/3dmodel.model', bomb]]), 'bomb.3mf'), /256 МБ/);
  await assert.rejects(mesh.parseMeshAsync(zip([['3D/3dmodel.model', `<model><resources><object id="1">${boxXml(1, 1, 1)}</object></resources><build><item objectid="9"/></build></model>`]]), 'm.3mf'), /несуществующий объект/);
  // A binary STL with a few extra bytes after the last triangle is still binary.
  const tris = [[0, 0, 0, 10, 0, 0, 0, 10, 0], [0, 0, 0, 0, 10, 0, 0, 0, 10], [0, 0, 0, 0, 0, 10, 10, 0, 0], [10, 0, 0, 0, 0, 10, 0, 10, 0]];
  const stl = new ArrayBuffer(84 + tris.length * 50 + 7), view = new DataView(stl);
  view.setUint32(80, tris.length, true);
  tris.forEach((t, i) => t.forEach((v, k) => view.setFloat32(84 + i * 50 + 12 + k * 4, v, true)));
  const padded = await mesh.parseMeshAsync(stl, 'padded.stl');
  assert.equal(padded.sourceTriangleCount, 4); assert(padded.closed);
  // Holes left after clustering are closed; the other fitting units are reported.
  const cube = [[0, 0, 0, 1, 1, 0, 1, 0, 0], [0, 0, 0, 0, 1, 0, 1, 1, 0], [0, 0, 1, 1, 0, 1, 1, 1, 1], [0, 0, 1, 1, 1, 1, 0, 1, 1], [0, 0, 0, 1, 0, 0, 1, 0, 1], [0, 0, 0, 1, 0, 1, 0, 0, 1], [1, 0, 0, 1, 1, 0, 1, 1, 1], [1, 0, 0, 1, 1, 1, 1, 0, 1], [1, 1, 0, 0, 1, 0, 0, 1, 1], [1, 1, 0, 0, 1, 1, 1, 1, 1], [0, 1, 0, 0, 0, 0, 0, 0, 1], [0, 1, 0, 0, 0, 1, 0, 1, 1]].flat();
  const holed = Float32Array.from(cube.slice(0, cube.length - 9));
  const filled = mesh.fillHoles(holed);
  assert(filled && filled.length === cube.length, 'one triangle added');
  near(mesh.meshMeasures(filled).volume, 1, 1e-6, 'filled cube volume');
  assert.deepEqual(mesh.unitCandidates(56), ['cm', 'in']); assert.deepEqual(mesh.unitCandidates(300), ['mm']);
  // The large closed ellipsoid from 0.95 is now simplified to a closed surface.
  const n = 245, all = [];
  const P = (i, j) => { const th = Math.PI * i / n, ph = 2 * Math.PI * j / n; return [150 * Math.sin(th) * Math.cos(ph), 150 * Math.sin(th) * Math.sin(ph), 40 * Math.cos(th)]; };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1); if (i > 0) all.push(...a, ...b, ...d); if (i < n - 1) all.push(...b, ...c, ...d); }
  const buffer = new ArrayBuffer(84 + all.length / 9 * 50), dv = new DataView(buffer);
  dv.setUint32(80, all.length / 9, true);
  for (let t = 0; t < all.length / 9; t++) for (let k = 0; k < 9; k++) dv.setFloat32(84 + t * 50 + 12 + k * 4, all[t * 9 + k], true);
  const big = await mesh.parseMeshAsync(buffer, 'body.stl');
  assert(big.simplified && big.closed && big.badEdges === 0, 'simplified ellipsoid is closed');
  near(mesh.meshMeasures(big.triangles).volume * 300 ** 3 / (4 / 3 * Math.PI * 150 * 150 * 40), 1, 0.03, 'volume of the simplified surface');
  report.cad = { simplifiedClosed: big.closed, badEdges: big.badEdges, kept: big.triangleCount, bambuTriangles: two.sourceTriangleCount, inchSpanMm: Math.max(...inch.sourceDimensions) };
});

await section('imports', async () => {
  const eng = await ns('engineering'), ps = await ns('power-system'), physics = await ns('physics');
  for (const chemistry of ['constructor', '__proto__', 'toString'])
    assert.throws(() => eng.buildPack({ chemistry, series: 6, parallel: 1, cellMah: 5000, cellOhm: .003, cellMass: .1, cRating: 20 }), /chemistry/);
  assert.equal(ps.chemistryCurve('constructor'), ps.curves.lipo);
  assert(Number.isFinite(physics.calculate({ ...physics.baseDefaults, batteryChemistry: 'constructor' }).flightMinutes));
  const csv = eng.csvText([['=1+1', '\t=cmd', '-5', -5, 'ok']]);
  assert(csv.includes(`"'=1+1"`) && csv.includes(`"'\t=cmd"`) && csv.includes(`"'-5"`) && csv.includes('"-5"'));
});

await section('terrain', async () => {
  const t = await ns('terrain'), w = await ns('lab-095');
  const base = t.gridAround(43.2, 76.9);
  const grid = f => ({ ...base, heights: Float64Array.from(base.points.map((_, i) => {
    const n = base.n, half = (n - 1) / 2;
    return f((i % n - half) * base.spacing, (half - Math.floor(i / n)) * base.spacing);
  })) });
  const sigma = 500 / Math.sqrt(2 * Math.log(2)); // half height 500 m from the crest
  const ridge = (x, dx = 0) => 500 + 100 * Math.exp(-((x - dx) ** 2) / (2 * sigma * sigma));
  // Taylor and Lee: ridge crest 1 + 2.0·H/L·exp(-3z/L), round hill 1 + 1.6·H/L·exp(-4z/L).
  const crest = t.terrainEstimate(grid(x => ridge(x)), 270, 30);
  near(crest.factor, 1 + 2 * 0.2 * Math.exp(-90 / 500), 0.01, 'ridge crest');
  assert.equal(crest.shape, 'ridge');
  const hill = t.terrainEstimate(grid((x, y) => 500 + 100 * Math.exp(-(x * x + y * y) / (2 * sigma * sigma))), 270, 30);
  near(hill.factor, 1 + 1.6 * 0.2 * Math.exp(-120 / 500), 0.01, 'round hill');
  assert.equal(hill.shape, 'hill');
  // Wind along the ridge, a point at the foot: no speed-up. Higher up the speed-up fades.
  assert.equal(t.terrainEstimate(grid(x => ridge(x)), 0, 30).factor, 1);
  assert.equal(t.terrainEstimate(grid(x => ridge(x, 1200)), 270, 30).factor, 1);
  assert(t.terrainEstimate(grid(x => ridge(x)), 270, 120).factor < crest.factor);
  // A steep ridge: H/L capped at 0.5, L = 2H, marked as rough.
  const steep = t.terrainEstimate(grid(x => 500 + 200 * Math.exp(-(x * x) / (2 * (200 / 1.1774) ** 2))), 270, 30);
  assert(steep.steep && steep.rough);
  near(steep.factor, 1 + 1.0 * Math.exp(-90 / 400), 0.01, 'steep ridge');
  // Below a cliff on its lee side: marked, and no shelter is credited.
  const lee = t.terrainEstimate(grid(x => 500 + 150 / (1 + Math.exp((x + 300) / 30))), 270, 30);
  assert(lee.lee && lee.kind === 'lee' && lee.factor === 1);
  // An escarpment: B = 0.8, and on the plateau behind it the speed-up lasts longer (μ = 4).
  const scarp = t.terrainEstimate(grid(x => 500 + 100 / (1 + Math.exp(-(x + 1000) / 150))), 270, 30);
  assert.equal(scarp.shape, 'escarpment');
  assert(scarp.factor > 1 && scarp.factor < 1.15);
  // Random terrain never gives NaN or a factor outside 1 … 2.2.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 400; k++) {
    const bumps = Array.from({ length: 4 }, () => [rnd() * 6000 - 3000, rnd() * 6000 - 3000, rnd() * 600 - 100, 100 + rnd() * 1500]);
    const e = t.terrainEstimate(grid((x, y) => 300 + bumps.reduce((s, [bx, by, bh, bw]) => s + bh * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * bw * bw)), 0)), rnd() * 360, 2 + rnd() * 498);
    assert(Number.isFinite(e.factor) && e.factor >= 1 && e.factor <= 2.2, `random terrain ${e.factor}`);
  }
  // Requests: 961 points in requests of at most 100; bad answers are refused.
  const urls = t.elevationUrls(base.points);
  assert.equal(urls.length, 10);
  assert(urls.every(u => new URL(u).searchParams.get('latitude').split(',').length <= 100));
  assert.throws(() => t.assembleHeights([{ elevation: [1, 2] }], base.n), /terrain-format/);
  assert.throws(() => t.assembleHeights(urls.map(() => ({ elevation: Array(100).fill('x') })), base.n), /terrain-format/);
  // The forecast hour: a saved forecast that does not reach the asked time is not used.
  const now = Date.UTC(2026, 11, 1, 12);
  const data = { utc_offset_seconds: 0, hourly: { time: Array.from({ length: 72 }, (_, i) => new Date(now + i * 3600e3).toISOString().slice(0, 16)) } };
  assert(w.hourCovered(data, 0, now) && w.hourCovered(data, 48, now));
  assert(!w.hourCovered(data, 0, now + 100 * 3600e3));
  report.terrain = { ridgeCrest30m: +crest.factor.toFixed(3), hillTop30m: +hill.factor.toFixed(3), steepRidge30m: +steep.factor.toFixed(3), leeMarked: lee.lee, escarpment: +scarp.factor.toFixed(3) };
});

await section('bemt', async () => {
  const b = await ns('bemt'), { uiucProps } = await ns('uiuc-props'), physics = await ns('physics');
  const errors = {};
  for (const prop of uiucProps) {
    const blade = { diameterM: prop.diameter * 0.0254, blades: 2, stations: prop.geometry.map(([x, c, beta]) => ({ x, c, beta })) };
    const near5000 = prop.static.reduce((a, r) => Math.abs(r[0] - 5000) < Math.abs(a[0] - 5000) ? r : a);
    const s = b.rotorPerformance(blade, { rpm: near5000[0] });
    let ct = 0, cp = 0, k = 0;
    for (const [J, CT, CP] of prop.sweep.filter(r => r[1] > 0.02)) {
      const r = b.rotorPerformance(blade, { rpm: prop.sweepRpm, vAxial: J * prop.sweepRpm / 60 * prop.diameter * 0.0254 });
      ct += Math.abs(r.ct - CT) / CT; cp += Math.abs(r.cp - CP) / CP; k++;
    }
    errors[prop.id] = { staticCt: +(s.ct / near5000[1] - 1).toFixed(3), staticCp: +(s.cp / near5000[2] - 1).toFixed(3), sweepCt: +(ct / k).toFixed(3), sweepCp: +(cp / k).toFixed(3) };
  }
  // Three of the four propellers within 5% in the wind tunnel runs; the 9 × 4.7 is the known outlier.
  for (const id of ['apcsf-10x4.7', 'apcsf-10x7', 'apcsf-11x4.7']) assert(errors[id].sweepCt < 0.05 && errors[id].sweepCp < 0.05, id);
  for (const e of Object.values(errors)) assert(Math.abs(e.staticCt) < 0.2 && Math.abs(e.staticCp) < 0.2);
  // At rest the factors are exactly 1, and the default model is unchanged.
  const still = b.inflowFactors(0.35, 0, 0);
  near(still.thrust, 1, 1e-12); near(still.power, 1, 1e-12);
  const survey = { ...physics.baseDefaults, ...physics.dronePresets.survey, dronePreset: 'survey', gusts: 0 };
  near(physics.calculate({ ...survey, windSpeed: 0, rotorModel: 'bemt' }).electricalPower, physics.calculate({ ...survey, windSpeed: 0 }).electricalPower, 1e-6);
  // In moderate wind the rotor gains translational lift: less power than at rest.
  assert(physics.calculate({ ...survey, windSpeed: 6, rotorModel: 'bemt' }).electricalPower < physics.calculate({ ...survey, windSpeed: 0 }).electricalPower);
  // Bad geometry text is refused.
  assert.throws(() => b.parseGeometry('r/R c/R beta\n0.5 0.2'), /bemt-geometry/);
  report.bemt = errors;
});

await section('cfd', async () => {
  const cfd = await ns('cfd-core');
  const base = { quality: 'fast', windSpeed: 3, windDirection: 0, verticalWind: 0, downwashSpeed: 0, rotors: 0, rotorThrusts: [], density: 1.225, worldScale: 0.35, frameSize: 504, emptyDomain: true, solverMode: 'trt' };
  // Measured at the end of every 20 iterations: a run of 100 steps is measured on step 100, and the first point is
  // not a fake residual of 1.
  const run = cfd.solveCFD({ ...base, maxSteps: 100 });
  assert.equal(run.stats.diagnosticIteration, 100);
  assert.equal(run.stats.residualHistory[0].iteration, 40);
  assert(run.stats.residualHistory.every(point => point.residual < 0.999));
  // The loop and the final check measure the same mass balance on the same last state.
  const inLoop = run.stats.residualHistory.at(-1).massImbalance,
    final = run.stats.massFlow.relativeImbalance;
  assert(Math.abs(inLoop - final) < 1e-4 + 1e-2 * final, `mass balance ${inLoop} vs ${final}`);
  // A propeller far smaller than a cell catches no node: before 0.9.7 this stopped the run.
  const tiny = cfd.solveCFD({ ...base, windSpeed: 0, emptyDomain: true, rotorCenters: [{ x: 0.05, z: 0.05, diskY: 0.03 }], propRadius: 0.04, rotorThrusts: [2], rotorTorques: [0.05], downwashSpeed: 4, maxSteps: 40 });
  assert.deepEqual(tiny.stats.relocatedDisks, [1]);
  near(tiny.stats.appliedThrust, 2, 1e-9);
  assert(tiny.velocityY.every(Number.isFinite));
  // Swirl needs at least 4 nodes spread around the hub; a relocated sparse disk gets thrust but no swirl blow-up.
  assert(tiny.stats.maxLatticeMach < 0.5);
  // LES: τ is limited, not fatal. Even an extreme coefficient finishes and counts the limited cells.
  const les = cfd.solveCFD({ ...base, windSpeed: 9, smagorinsky: 0.25, maxSteps: 40 });
  assert(Number.isInteger(les.stats.clampedCells) && les.velocityX.every(Number.isFinite));
  // Vorticity next to a wall is computed (the cell beside a solid is no longer left at zero).
  const wall = cfd.solveCFD({ ...base, emptyDomain: false, rotors: 0, flowObstacle: 'wall', obstacleSize: 1, windSpeed: 5, maxSteps: 60 });
  let besideWall = 0;
  const { nx, ny, nz, solid, vorticity } = wall;
  for (let iy = 1; iy < ny - 1; iy++)
    for (let iz = 1; iz < nz - 1; iz++)
      for (let ix = 1; ix < nx - 1; ix++) {
        const i = ix + nx * (iz + nz * iy);
        if (!solid[i] && (solid[i - 1] || solid[i + 1]) && vorticity[i] > 0) besideWall++;
      }
  assert(besideWall > 0, 'vorticity beside the wall');
  report.cfd = { diagnosticIteration: run.stats.diagnosticIteration, massBalanceLoop: inLoop, massBalanceFinal: final, relocatedDisks: tiny.stats.relocatedDisks, lesClampedCells: les.stats.clampedCells, wallCellsWithVorticity: besideWall };
});

await section('errors', async () => {
  const e = await ns('errors');
  const user = new e.UserError('Calculate current flow first');
  assert.equal(e.describeError(user, 'Slice'), 'Calculate current flow first');
  const original = console.error;
  let logged = 0;
  console.error = () => logged++;
  try {
    assert.equal(e.describeError(new Error('index out of range'), 'Slice'), 'Slice: index out of range');
  } finally {
    console.error = original;
  }
  assert.equal(logged, 1);
  // fetchJson tells network, HTTP and format failures apart.
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(e.fetchJson('x'), error => error.kind === 'network');
    globalThis.fetch = async () => ({ ok: false, status: 429 });
    await assert.rejects(e.fetchJson('x'), error => error.kind === 'http' && error.status === 429);
    globalThis.fetch = async () => ({ ok: true, json: async () => { throw new SyntaxError('Unexpected token <'); } });
    await assert.rejects(e.fetchJson('x'), error => error.kind === 'format');
  } finally {
    globalThis.fetch = realFetch;
  }
});

await section('presets', async () => {
  const physics = await ns('physics'), validation = await ns('validation'), references = await ns('reference-data'), motor = await ns('motor-model');
  const air = { temperature: 20, altitude: 0, pressureMode: 'auto', temperatureMode: 'manual', humidity: 50 };
  const base = physics.baseDefaults;
  // Bug 17: the hexacopter propeller is the measured P21 × 6.3. Its table has torque, so thrust and shaft power are
  // compared without any motor model.
  const hex = { ...base, ...physics.dronePresets.industrialHex, dronePreset: 'industrialHex' };
  const p21 = references.benchReferences.find(s => s.id === 'mn6007ii-160-p21');
  const hexCheck = validation.compareBench(hex, p21.rows, { ...air, voltage: p21.voltage });
  const rho = hexCheck.density, D = 21 * 0.0254;
  const shaftErrors = p21.rows.map(r => hex.cp * rho * (r.rpm / 60) ** 3 * D ** 5 / r.shaftPower - 1);
  assert(hexCheck.thrustMAE < 2, `P21 thrust ${hexCheck.thrustMAE}`);
  assert(shaftErrors.every(e => Math.abs(e) < 0.03), `P21 shaft ${shaftErrors}`);
  // The general formula used before 0.9.7 for this propeller: far off.
  const generic = validation.compareBench({ ...hex, calibratedProps: false, propEfficiency: 84, pitch: 7 }, p21.rows, { ...air, voltage: p21.voltage });
  assert(generic.thrustMAE > 15);
  // The datasheet motor model with the measured propeller at the bench voltage: full throttle within 5% of the
  // published 5 716 RPM (MN6007II KV160, 47.31 V).
  const spec = motor.motorSpec({ motorKv: 160, motorResistance: 0.178, motorIdleCurrent: 0.5 });
  const fullRpm = motor.limitedRpm(spec, rpm => hex.cp * 1.204 * (rpm / 60) ** 3 * D ** 5, 47.31 * motor.ESC_MODULATION, Infinity, 25);
  near(fullRpm / 5716, 1, 0.05, 'MN6007II full throttle with the measured propeller');
  // The preset's speed cap is its own motor's full throttle with this propeller.
  const hexFull = physics.calculate({ ...hex, motorModel: 'datasheet', maxRpm: 99999, rpm: 99999, windSpeed: 0, gusts: 0 });
  near(hex.maxRpm / hexFull.rpmPowerLimit, 1, 0.02, 'hexacopter maxRpm');
  // Bug 16: the racer against the whole T5147 table, 20 to 100% throttle, with equal weight on every row.
  const racing = { ...base, ...physics.dronePresets.racing, dronePreset: 'racing' };
  const f60 = references.benchReferences.find(s => s.id.startsWith('f60'));
  assert.equal(f60.rows.length, 5);
  const racingCheck = validation.compareBench(racing, f60.rows, { ...air, voltage: 25.2 });
  assert(racingCheck.thrustMAE < 4 && racingCheck.powerMAE < 5, JSON.stringify([racingCheck.thrustMAE, racingCheck.powerMAE]));
  assert(racingCheck.rows.every(r => Math.abs(r.thrustError) < 8 && Math.abs(r.powerError) < 10));
  assert(Math.abs(racingCheck.rows.at(-1).thrustError) < 4, 'full throttle thrust');
  const hexHover = physics.calculate({ ...hex, windSpeed: 0, gusts: 0 });
  report.presets = {
    hexP21ThrustMAE: +hexCheck.thrustMAE.toFixed(2), hexP21ShaftMaxError: +Math.max(...shaftErrors.map(Math.abs)).toFixed(4), genericFormulaThrustMAE: +generic.thrustMAE.toFixed(1),
    mn6007FullThrottleRpm: Math.round(fullRpm), hexMaxRpm: hex.maxRpm, hexHoverPowerW: Math.round(hexHover.electricalPower), hexMinutes: +hexHover.flightMinutes.toFixed(1),
    racingRows: racingCheck.rows.map(r => ({ throttle: r.throttle, thrustError: +r.thrustError.toFixed(1), powerError: +r.powerError.toFixed(1) }))
  };
});

await section('components', async () => {
  const c = await ns('components'), v = await ns('validation'), physics = await ns('physics');
  const html = fs.readFileSync(path.join(root, 'dist', 'index.html'), 'utf8');
  const range = id => {
    const tag = html.match(new RegExp(`id="${id}"[^>]*`))[0];
    return { min: Number(tag.match(/min="([^"]+)"/)[1]), max: Number(tag.match(/max="([^"]+)"/)[1]), step: Number(tag.match(/step="([^"]+)"/)[1]) };
  };
  // Every database value fits its slider exactly (a slider silently rounds or clamps what does not fit; the racer's
  // Ct of 0.202 was clamped to 0.2 and its 5.1-inch propeller rounded to 5.0 before 0.9.7).
  const fits = (id, value) => {
    const r = range(id);
    const steps = (value - r.min) / r.step;
    return value >= r.min && value <= r.max && Math.abs(steps - Math.round(steps)) < 1e-6;
  };
  for (const prop of c.propellers) for (const [id, value] of Object.entries({ diameter: prop.diameter, pitch: prop.pitch, ct: prop.ct, cp: prop.cp })) assert(fits(id, value), `${prop.id} ${id} ${value}`);
  for (const motor of c.motors) for (const [id, value] of Object.entries({ motorKv: motor.kv, motorResistance: motor.resistance, motorIdleCurrent: motor.idleCurrent, motorMaxPower: motor.maxPower })) assert(fits(id, value), `${motor.id} ${id} ${value}`);
  for (const [name, preset] of Object.entries(physics.dronePresets)) for (const id of ['diameter', 'pitch', 'ct', 'cp']) if (preset[id] !== undefined) assert(fits(id, preset[id]), `${name} ${id} ${preset[id]}`);
  // Kv range: the hexacopter with its propeller on 12S; a higher thrust-to-weight needs a higher Kv.
  const hex = { hoverThrustN: 7 * 9.80665 / 6, ct: 0.0618, cp: 0.01685, diameterM: 21 * 0.0254, rho: 1.204, cells: 12, resistance: 0.178, idleCurrent: 0.5, kv: 160 };
  const two = c.kvRange(hex), three = c.kvRange({ ...hex, thrustToWeight: 3 });
  assert(two.kvMin < two.kvMax && three.kvMin > two.kvMin && two.hoverRpm < two.fullRpm);
  assert.throws(() => c.kvRange({ ...hex, ct: 0 }), /kv-input/);
  const map = c.efficiencyMap({ kv: 160, resistance: 0.178, idleCurrent: 0.5 }, 6000, 2, 20, 10);
  assert([...map.cells].every(e => e > 0 && e < 1));
  // Table import: a T-MOTOR table copied from the page (merged cells, a torque column, efficiency in g/W).
  const tmotor = 'Type\tPropeller\tThrottle\tVoltage (V)\tThrust (g)\tTorque (N*m)\tCurrent (A)\tRPM\tPower (W)\tEfficiency (g/W)\tOperating Temperature (℃)\nMN6007 KV160\tT-MOTOR P21*6.3 CF\t40%\t47.72\t1444\t0.33\t2.64\t2930\t126\t11.45\t55\n42%\t47.71\t1563\t0.36\t2.95\t3047\t141\t11.08\n44%\t47.72\t1760\t0.40\t3.38\t3226\t161\t10.93';
  const bench = v.parseMeasurementCSV(tmotor);
  assert.equal(bench.kind, 'bench');
  assert.deepEqual(bench.rows.map(r => r.rpm), [2930, 3047, 3226]);
  assert.deepEqual(bench.rows.map(r => r.electricalPower), [126, 141, 161]);
  near(bench.rows[0].shaftPower, 0.33 * 2930 * Math.PI / 30, 1e-9);
  // UIUC files are recognised by their header; impossible values are refused.
  assert.equal(v.parseMeasurementCSV('RPM         CT         CP\n2263     0.1170     0.0510\n4880     0.1223     0.0494').kind, 'uiuc-static');
  assert.equal(v.parseMeasurementCSV('  J       CT       CP       eta\n0.1 0.11 0.05 0.2\n0.2 0.10 0.05 0.4').kind, 'uiuc-sweep');
  assert.equal(v.parseMeasurementCSV('r/R   c/R   beta\n0.15 0.1 30\n0.3 0.2 25\n0.6 0.2 15\n1.0 0.05 8').kind, 'uiuc-geometry');
  assert.throws(() => v.parseMeasurementCSV('RPM CT CP\n5000 2 0.1\n6000 2 0.1'), /uiuc-values/);
  assert.deepEqual(v.sizeFromName('apcsf_10x4.7_static_kt0835.txt'), { diameter: 10, pitch: 4.7 });
  report.components = { propellers: c.propellers.map(p => p.id), motors: c.motors.map(m => m.id), hexKv: [Math.round(two.kvMin), Math.round(two.kvMax)], hexHoverThrottle: +two.hoverThrottle.toFixed(2) };
});

await section('battery', async () => {
  const b = await ns('lab-097-battery'), power = await ns('power-system'), physics = await ns('physics');
  // Charging: 10 Ah 6S from 20% to full at 1C takes a bit more than an hour; 2C is faster; a weak charger limits it.
  const base = { capacityAh: 10, cells: 6, fromSoc: 20, toSoc: 100, currentA: 10, chargerW: 1000 };
  const one = b.chargingTime(base), two = b.chargingTime({ ...base, currentA: 20 }), weak = b.chargingTime({ ...base, chargerW: 100 });
  assert(one.minutes > 55 && one.minutes < 90, `1C ${one.minutes}`);
  assert(two.minutes < one.minutes && weak.limitedByPower && weak.minutes > one.minutes * 2);
  near(one.ccMinutes, (85 - 20) / 100 * 60, 1e-9, 'constant current part at 1C');
  const storage = b.chargingTime({ ...base, toSoc: 60 });
  assert.equal(storage.cvMinutes, 0);
  assert.equal(b.chargingTime({ ...base, fromSoc: 90, toSoc: 80 }).minutes, 0);
  assert.throws(() => b.chargingTime({ ...base, currentA: 0 }), error => error.user);
  // Own curve: per cell or per pack, refused when it is too short or the voltages are impossible.
  const curve = b.parseCurve('SoC (%),Voltage (V)\n100,4.18\n80,3.98\n50,3.79\n20,3.66\n10,3.52\n0,3.25', 6);
  assert(curve.nominal > 3.6 && curve.nominal < 3.95 && curve.cells === 1);
  const pack = b.parseCurve('used (mAh);voltage (V)\n0;25.1\n2000;24.0\n5000;22.8\n8000;21.9\n10000;19.5', 6);
  assert.equal(pack.cells, 6);
  assert(pack.points[0][0] === 0 && pack.points.at(-1)[0] === 1);
  assert.throws(() => b.parseCurve('Voltage\n4.1\n3.9', 6), error => error.user);
  assert.throws(() => b.parseCurve('SoC,Voltage\n100,5.2\n50,4.9\n20,4.8\n0,4.7', 6), error => error.user);
  // The curve becomes a chemistry the flight model can use.
  power.setCustomCurve(curve.points, curve.nominal);
  near(power.openCircuitCellVoltage(50, 'custom'), 3.79, 1e-9);
  const survey = { ...physics.baseDefaults, ...physics.dronePresets.survey, dronePreset: 'survey', windSpeed: 0, gusts: 0 };
  const custom = physics.calculate({ ...survey, batteryChemistry: 'custom' });
  assert(custom.feasible && custom.flightMinutes > 0);
  delete power.curves.custom;
  report.battery = { charge1C: +one.minutes.toFixed(1), charge2C: +two.minutes.toFixed(1), chargeWeak: +weak.minutes.toFixed(1), customNominal: curve.nominal };
});

await section('logs', async () => {
  const logs = await ns('flight-logs'), v = await ns('validation'), power = await ns('power-system'), physics = await ns('physics');
  const samples = await import(pathToFileURL(path.join(root, 'scripts', 'log-samples.mjs')).href);
  const rows = samples.flightProfile();
  for (const [name, bytes] of [['ArduPilot', samples.dataflashLog(rows)], ['PX4', samples.ulogFile(rows)]]) {
    const log = logs.parseBinaryLog(bytes.buffer);
    assert.equal(log.source, name);
    assert.equal(log.rows.length, rows.length);
    for (const i of [0, 37, 100, rows.length - 1]) {
      near(log.rows[i].time, rows[i].time, 1e-6, `${name} time`);
      near(log.rows[i].voltage, rows[i].voltage, 1e-4, `${name} voltage`);
      near(log.rows[i].current, rows[i].current, 1e-4, `${name} current`);
      near(log.rows[i].speed, rows[i].speed, 1e-4, `${name} speed`);
      near(log.rows[i].altitude, rows[i].altitude, 1e-4, `${name} altitude`);
    }
    assert(Math.abs(log.rows[100].rpm - rows[100].rpm) <= 1, `${name} rpm`);
  }
  // Garbage between messages is skipped; a second battery monitor (instance 1) is not mixed in.
  assert(logs.parseDataflash(samples.dataflashLog(rows).buffer).skippedBytes > 0);
  // Older ArduPilot logs: time in milliseconds, no battery instance; newer ones may store a value as a half float.
  const older = logs.parseBinaryLog(samples.dataflashLog(rows, { old: true }).buffer);
  assert.equal(older.rows.length, rows.length);
  near(older.rows[100].time, rows[100].time, 1e-3, 'time from TimeMS');
  near(older.rows[100].speed, rows[100].speed, 2e-3 * Math.max(1, rows[100].speed), 'half-float speed');
  // No current sensor: PX4 writes -1 A, a voltage-only ArduPilot monitor writes 0 A. Both are told apart from a
  // missing battery message.
  const noCurrent = rows.map(r => ({ ...r, current: -1 }));
  assert.throws(() => logs.parseBinaryLog(samples.ulogFile(noCurrent).buffer), /log-current/);
  assert.throws(() => logs.parseBinaryLog(samples.dataflashLog(rows.map(r => ({ ...r, current: 0 }))).buffer), /log-current/);
  // A Betaflight log exported to CSV by Blackbox Explorer opens through the CSV reader.
  const betaflight = ['"loopIteration","time (us)","axisP[0]","vbatLatest (V)","amperageLatest (A)","energyCumulative (mAh)","eRPM (hz)[0]","GPS_speed (m/s)","motor[0]"',
    ...Array.from({ length: 8 }, (_, k) => [k, 1e6 + k * 5e5, 1, (24.8 - k * 0.05).toFixed(2), (8 + k).toFixed(1), k * 3, 300 + k, 4.2, 1400].join(','))].join('\n');
  const bf = v.parseMeasurementCSV(betaflight);
  assert.equal(bf.kind, 'log');
  assert.equal(bf.rows.length, 8);
  near(bf.rows[1].time, 0.5, 1e-9, 'Betaflight time in microseconds');
  near(bf.rows[1].voltage, 24.75, 1e-9, 'Betaflight voltage');
  near(bf.rows[1].current, 9, 1e-9, 'Betaflight current');
  assert.throws(() => logs.parseBinaryLog(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer), /log-format/);
  assert.throws(() => logs.parseBinaryLog(new Uint8Array([0xa3, 0x95, 1, 2, 3]).buffer), /log-format/);
  // The battery model on a flight it produced itself, with 30 mΩ: starting from 60 mΩ the fit finds 30 mΩ again.
  const p = { ...physics.baseDefaults, ...physics.dronePresets.survey, dronePreset: 'survey', batteryResistance: 0.03, stateOfCharge: 95, batteryTemp: 20, temperature: 20 };
  let state = { ...power.initialBattery(p), soc: 95 };
  const flight = [];
  for (let t = 0; t <= 300; t += 0.5) {
    const watts = t < 3 ? 0 : 320 + 80 * Math.sin(t / 11) + (t > 120 && t < 140 ? 250 : 0);
    const circuit = power.batteryCircuit(p, state, watts);
    flight.push({ time: t, voltage: circuit.terminalVoltage, current: circuit.current });
    state = power.stepBattery(state, p, circuit, 0, 1.2, 0.5);
  }
  // A log of another pack is refused with the cell counts it fits: 12.4 V at rest against a 6S drone.
  const small = flight.map(r => ({ ...r, voltage: r.voltage * 12.4 / flight[0].voltage }));
  assert.throws(() => v.batteryOnLog(p, small), e => e.message === 'log-cells' && e.user && e.cells === 6 && e.fit.includes(3) && !e.fit.includes(6));
  const fit = v.fitBatteryResistance({ ...p, batteryResistance: 0.06 }, flight);
  near(fit.resistance, 0.03, 0.05, 'fitted pack resistance');
  assert(fit.rmsAfter < 0.03 && fit.rmsAfter < fit.rmsBefore / 5, JSON.stringify(fit));
  report.logs = { formats: ['ArduPilot DataFlash', 'PX4 ULog'], rows: rows.length, fittedResistanceOhm: +fit.resistance.toFixed(4), rmsBeforeV: +fit.rmsBefore.toFixed(3), rmsAfterV: +fit.rmsAfter.toFixed(4) };
});

if (!only) fs.writeFileSync(path.join(root, 'verification-v097.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
