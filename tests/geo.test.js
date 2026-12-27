import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {unpackHeight, bilinear, lineDistance, sunDirection, hitTerrain} from '../src/geo.js';
import {areaIndex, decode, distanceIndex, FAR} from '../src/paths.js';
import {createGround, flood, WET} from '../src/ground.js';
import {WEATHER, createWeather, preset, localTime} from '../src/weather.js';
import {MONTHS} from '../src/season.js';
import {FLOWERS} from '../src/flowers.js';
import {look, isField, NAMES} from '../src/crops.js';
import {unpackTrees, SPECIES, TREES} from '../src/trees.js';
import {createGrowth, PLANTS} from '../src/growth.js';
import {album} from '../src/gallery.js';
import {createBridges} from '../src/bridges.js';
import {createPace} from '../src/pace.js';
import {SPEC, shaping} from '../src/quadruped.js';
import {finish} from '../src/creature.js';
import {CLIPS, STEPS, heard} from '../src/sound.js';
import {createNotice, whereabouts} from '../src/notice.js';
import {lakeGeometry} from '../src/water.js';
import {readWeirs} from '../src/weirs.js';

const data = new URL('../public/data/', import.meta.url), built = {skip: !existsSync(new URL('meta.json', data))};
const read = name => JSON.parse(readFileSync(new URL(name, data)));
const unpacked = name => { const raw = gunzipSync(readFileSync(new URL(name, data))); return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length); };
const KINDS = Object.keys(NAMES);

test('height unpacking undoes the two-way differences', () => {
  // 2 x 3 grid in steps of 2 cm, packed as in pipeline/build.py.
  const grid = [[1000, 1005, 1002], [2000, 1999, 9]], diff = [];
  grid.forEach((row, j) => row.forEach((v, i) => {
    const at = (a, b) => a < 0 || b < 0 ? 0 : grid[a][b];
    const d = v - at(j, i - 1) - at(j - 1, i) + at(j - 1, i - 1);
    diff.push((d << 1 ^ d >> 31) & 65535);
  }));
  const packed = new Uint8Array([...diff.map(z => z & 255), ...diff.map(z => z >> 8)]);
  assert.deepEqual([...unpackHeight(packed.buffer, 3)], grid.flat().map(v => Math.fround(v / 50)));
});

test('bilinear and the distance to a line', () => {
  assert.equal(bilinear(new Float32Array([0, 10, 20, 30]), 2, 2, .5, .5), 15);
  assert.equal(lineDistance(5, 3, [[0, 0], [10, 0]]), 3);
});

test('the sun rises and sets when it does in Dzierzgon', () => {
  // Middle of the month, to a quarter of an hour.
  for (const [month, sunrise, sunset] of [[1, 7.89, 15.82], [3, 6, 17.74], [6, 4.17, 21.25], [10, 7.14, 17.8], [12, 7.91, 15.35]]) {
    for (const h of [sunrise, sunset]) assert.ok(Math.abs(sunDirection(h, month)[1] + .0145) < .035, `month ${month}, ${h}`);
    assert.ok(sunDirection(sunset - .5, month)[1] > 0 && sunDirection(sunset + .5, month)[1] < 0);
  }
  assert.ok(sunDirection(7, 7)[0] > 0, 'morning sun in the east');
});

test('a ray finds the ground', () => {
  const hit = hitTerrain(() => 100, {x: 0, y: 200, z: 0}, {x: .707, y: -.707, z: 0});
  assert.ok(Math.abs(hit.x - 100) < 1);
});

test('every kind of ground has a look for every month and a name', () => {
  for (const kind of built.skip ? KINDS : read('meta.json').kinds) {
    assert.ok(NAMES[kind], kind);
    for (let m = 1; m <= 12; m++) {
      const s = look(kind, m);
      assert.ok(s.colour.every(v => v > 0 && v < 1) && s.tall >= 0, `${kind} ${m}`);
      assert.ok(!s.plant || s.plant === 'grass' || PLANTS[s.plant], `${kind} ${m}: ${s.plant}`);
    }
  }
  assert.ok(isField('rape') && !isField('leafy'));
  // Rape blooms in May, ears stand in July and are cut in August.
  assert.ok(look('rape', 5).plant === 'rape' && look('wheat', 7).plant === 'ears' && look('wheat', 8).plant === 'stubble');
});

test('patches of trees and of crops do not share a name', () => {
  // A second one with the same name would take the place of the first.
  const trees = {x: [], n: [], h: [], r: [], species: [], within() {}}, ground = {height: () => 0, ground: () => 0, level: () => NaN, canopy: () => 0, field: []};
  const {patches} = createGrowth(ground, KINDS, trees, {trail: () => 99, stream: () => 99}, {month: 6}, FLOWERS);
  const shapes = new Set(SPECIES.map(s => TREES[s].shape));
  assert.equal(Object.keys(patches).length, shapes.size * 2 + 4 + Object.keys(PLANTS).length * 2 + Object.keys(FLOWERS).length);
});

test('heights of the hills in the app are those in the list of places', built, () => {
  const meta = read('meta.json'), size = meta.chunk * meta.cell, side = meta.chunk + 3, tiles = new Map();
  const height = (x, n) => {
    const i = Math.floor(x / size), j = Math.floor(n / size), key = `${i}_${j}`;
    if (!tiles.has(key)) tiles.set(key, unpackHeight(unpacked(`tiles/${key}.h.gz`), side));
    return bilinear(tiles.get(key), side, side, (x - i * size) / meta.cell + 1, (n - j * size) / meta.cell + 1) - meta.lift;
  };
  const places = read('places.json'), hills = places.filter(p => p.k === 'hill');
  assert.ok(hills.length > 8);
  for (const p of hills) assert.ok(Math.abs(height(p.x, p.y) - p.e) < 1.5, `${p.n}: ${height(p.x, p.y).toFixed(1)} m, not ${p.e} m`);
  // The castle hill rises over the town, the fens north of it lie near the level of the sea.
  assert.ok(places.find(p => p.n === 'Wzgórze Zamkowe').e > 35 && meta.min - meta.lift < 0);
  let up = 0, all = 0;
  for (const s of read('streams.json').filter((_, k) => k % 9 === 0)) {
    const y = decode(s.p).filter(([x, n]) => x > 0 && n > 0 && x < meta.nx * size && n < meta.ny * size).map(q => height(...q));
    for (let i = 1; i < y.length; i++) { all++; if (y[i] > y[i - 1] + .3) up++; }
  }
  assert.ok(all > 5000 && up / all < .02, `${up} of ${all} steps go up`);
});

test('trees come back as they were packed', built, () => {
  const trees = unpackTrees(unpacked('trees.gz')), meta = read('meta.json'), wide = meta.nx * meta.chunk * meta.cell, deep = meta.ny * meta.chunk * meta.cell;
  assert.deepEqual(SPECIES, meta.species);
  assert.ok(trees.x.length > 5e5);
  let odd = 0, count = 0;
  for (let k = 0; k < trees.x.length; k += 97) if (!(trees.x[k] >= 0 && trees.x[k] <= wide && trees.n[k] >= 0 && trees.n[k] <= deep && trees.h[k] / 5 < 50 && trees.species[k] < SPECIES.length)) odd++;
  assert.equal(odd, 0);
  trees.within(5000, 5000, 5400, 5300, k => { count++; assert.ok(trees.x[k] >= 5000 && trees.x[k] < 5400 && trees.n[k] >= 5000 && trees.n[k] < 5300); });
  let real = 0;
  for (let k = 0; k < trees.x.length; k++) if (trees.x[k] >= 5000 && trees.x[k] < 5400 && trees.n[k] >= 5000 && trees.n[k] < 5300) real++;
  assert.equal(count, real);
});

test('coded lines and the distance to their edge', () => {
  const p = decode([100, 200, 300, 0, 0, -50]);
  assert.deepEqual(p, [[10, 20], [40, 20], [40, 15]]);
  const gap = distanceIndex([{p, w: [2, 2]}], 1000);
  assert.equal(gap(20, 25), 4);
  assert.equal(gap(20, 20), -1);
  assert.equal(gap(400, 400), FAR);
});

test('squares have holes, and two that overlap are one', () => {
  const box = (a, b, c, d) => [[a, b], [c, b], [c, d], [a, d], [a, b]];
  const at = areaIndex([[box(10, 10, 110, 90), box(40, 40, 60, 60).reverse()], [box(105, 10, 200, 90).reverse()]], 1000, 1000);
  for (const [x, n, inside] of [[20, 20, true], [50, 50, false], [39, 50, true], [107, 50, true], [150, 80, true], [205, 50, false], [150, 95, false], [5, 5, false]]) assert.equal(at(x, n) < 0, inside, `${x} ${n}`);
  assert.ok(Math.abs(at(9.2, 30) - .8) < 1e-9 && Math.abs(at(10.5, 30) + .5) < 1e-9 && at(600, 600) === FAR);
  // Edges at 45 degrees are common: this one once ran right through a corner of the index.
  const a = [11103.2, 8367.2], b = [11104.8, 8368.8];
  for (const ring of [[b, a, [11090, 8367.2], [11090, 8390], [11104.8, 8390], b], [a, b, [11130, 8368.8], [11130, 8350], [11103.2, 8350], a]]) {
    const one = areaIndex([[ring]], 20000, 24000);
    assert.ok(one(11110, 8380) > 0 && one(11118, 8370) > 0 && one(ring[2][0] < 11100 ? 11104.7 : 11110, ring[2][0] < 11100 ? 8380 : 8368.7) < 0);
  }
});

test('nothing grows on roads and squares', built, () => {
  const meta = read('meta.json'), {lines, areas} = read('roads.json'), side = meta.chunk + 3, trees = unpackTrees(unpacked('trees.gz')), now = {month: 7};
  const road = distanceIndex(Object.values(lines).flat().map(([w, ...p]) => ({p: decode(p), w: [w / 10, w / 10]})), 20000);
  const rings = Object.values(areas).flat().map(a => a.map(decode)), square = areaIndex(rings, 20000, 24000), stream = () => 99;
  const land = createGround(meta, {w: 2, h: 2, height: new Float32Array(4), kind: new Uint8Array(4), more: new Uint8Array(4)}), size = land.size, tiles = [[16, 12], [17, 20]];
  // The plain way to ask whether a point lies in a square, for the squares around the tiles that are looked at.
  const near = rings.filter(([p]) => tiles.some(([i, j]) => p.some(([x, n]) => Math.abs(x - (i + .5) * size) < size && Math.abs(n - (j + .5) * size) < size)));
  const within = (x, n) => near.some(a => a.reduce((odd, p) => p.reduce((o, [u, v], i) => { const [s, t] = p[(i || p.length) - 1]; return v > n !== t > n && x < (s - u) * (n - v) / (t - v) + u ? !o : o; }, odd), false));
  for (const [i, j] of tiles) {
    const height = unpackHeight(unpacked(`tiles/${i}_${j}.h.gz`), side), c = new Uint8Array(unpacked(`tiles/${i}_${j}.c.gz`)), kind = c.slice(0, side * side);
    land.add(i, j, {x: i * size, n: j * size, height, kind, more: c.slice(side * side), level: flood(height, kind, side)});
  }
  const {patches} = createGrowth(land, meta.kinds, trees, {trail: (x, n) => Math.min(road(x, n), square(x, n)), stream}, now, FLOWERS);
  let plants = 0, checked = 0;
  for (now.month of [5, 7, 10]) for (const [name, {size: s, fill}] of Object.entries(patches)) {
    if (/Far$|Middle$|^forest$|^woods$/.test(name)) continue;
    for (const [i, j] of tiles) for (let v = j * size / s; v < (j + 1) * size / s; v++) for (let u = i * size / s; u < (i + 1) * size / s; u++) {
      const {slot, count} = fill(u, v);
      for (let k = 0; k < count; k++, plants++) {
        const x = slot[k * 4], n = -slot[k * 4 + 2];
        assert.ok(road(x, n) > -.02, `${name} on a road at ${x} ${n}`);
        if (square(x, n) < 1 && checked++ % 499 === 0) assert.ok(square(x, n) > -.3 && (square(x, n) > -.02 || /Close$/.test(name)) && within(x, n) === square(x, n) < 0, `${name} on a square at ${x} ${n}`);
      }
    }
  }
  assert.ok(plants > 1e5);
});

test('the weather drifts without jumps and stands still when paused', () => {
  const w = createWeather('sun');
  let before = {...w.now};
  for (let k = 0; k < 20000; k++) {
    w.update(.1, false);
    for (const f of ['clouds', 'dim', 'rain', 'snow']) assert.ok(Math.abs(w.now[f] - before[f]) < .02, `${f} jumps`);
    before = {...w.now};
  }
  w.playing = false;
  while (w.update(.1, false));
  const {name} = w;
  for (let k = 0; k < 5000; k++) assert.equal(w.update(.1, false), false);
  assert.equal(w.name, name);
});

test('every kind of weather can be reached from the sun', () => {
  const seen = new Set(['sun']);
  for (const k of seen) for (const n of WEATHER[k].next) seen.add({cold: 'snow', calm: 'sea'}[n] || n);
  assert.deepEqual([...seen].sort(), Object.keys(WEATHER).sort());
});

test('the year has snow in winter, colours in autumn and flowers from spring to autumn', () => {
  assert.equal(MONTHS.length, 12);
  const [january, , , april, , , july, , september, october] = MONTHS;
  assert.ok(january.snow < april.snow && july.gold < september.gold && september.gold < october.gold);
  assert.ok(!january.leaves && july.leaves);
  for (let m = 4; m <= 9; m++) assert.ok(Object.values(FLOWERS).some(f => f.months.includes(m)), `nothing blooms in month ${m}`);
});

test('every recorded voice is there and its author is named', () => {
  const at = new URL('../public/voices/', import.meta.url), credits = readFileSync(new URL('autorzy.txt', at), 'utf8');
  for (const [kind, [count]] of Object.entries(CLIPS)) for (let k = 1; k <= count; k++) {
    assert.ok(existsSync(new URL(`${kind}${k}.mp3`, at)), `${kind}${k}`);
    assert.ok(credits.includes(`${kind}${k}.mp3`), `author of ${kind}${k}`);
  }
  for (const file of ['stream', ...Object.keys(STEPS).map(ground => `step_${ground}`)]) assert.ok(existsSync(new URL(`${file}.mp3`, at)) && credits.includes(`${file}.mp3`), file);
});

test('animals are heard where and when they call', () => {
  const who = (month, where, sun) => heard({month, sun, ...Object.fromEntries(where.map(k => [k, true]))}).map(([kind]) => kind);
  const all = new Set();
  for (let m = 1; m <= 12; m++) for (const where of [['forest'], ['field'], ['town'], ['field', 'wet'], ['forest', 'wet']]) for (const sun of [-.5, -.1, .1, .6]) for (const kind of who(m, where, sun)) all.add(kind);
  assert.deepEqual([...all].sort(), Object.keys(CLIPS).sort());
  assert.ok(who(5, ['field'], .4).includes('lark') && !who(5, ['forest'], .4).includes('lark') && !who(12, ['field'], .2).includes('lark'));
  assert.ok(who(6, ['field', 'wet'], -.4).includes('frog') && !who(8, ['field', 'wet'], -.4).includes('frog'));
  assert.ok(who(9, ['forest'], -.2).includes('deer') && !who(6, ['forest'], -.2).includes('deer'));
});

test('the name of a place comes once, after a short stay, and again only after a journey', () => {
  const places = [{n: 'Dzierzgoń', k: 'village', x: 0, y: 0, m: 4628}, {n: 'Zamek', k: 'palace', x: 300, y: 0}, {n: 'Jezioro', k: 'lake', x: 5000, y: 0}];
  const where = whereabouts({places, rivers: [{n: 'Dzierzgoń (rzeka)', p: [[-900, 300], [900, 300]]}], streets: [{n: 'Zawadzkiego', p: [[-50, 50], [50, 50]]}]});
  assert.deepEqual([where(0, 100), where(0, 52), where(310, 0), where(0, 310), where(5110, 0), where(9000, 9000)], ['Dzierzgoń', 'Zawadzkiego', 'Zamek', 'Dzierzgoń (rzeka)', 'Jezioro', null]);
  const seen = [], notice = createNotice(where, name => seen.push(name));
  let t = 0;
  const stay = (x, seconds) => { for (const end = t + seconds; t < end; t += .35) notice(t, x, 0, 0); };
  stay(0, .9); assert.equal(seen.length, 0);
  stay(0, 400); assert.deepEqual(seen, ['Dzierzgoń']);
  stay(5000, 3); stay(0, 3); assert.deepEqual(seen, ['Dzierzgoń', 'Jezioro', 'Dzierzgoń']);
});

test('houses have the roofs that were measured', built, () => {
  const a = new Int32Array(unpacked('buildings.gz')), count = a.length / 9, col = (c, k) => a[c * count + k], all = Array.from({length: count}, (_, k) => k);
  assert.ok(count > 7000 && all.every(k => col(2, k) >= 5 && col(3, k) >= 5 && col(5, k) > 0 && col(6, k) >= 0 && (col(7, k) >> 3 & 7) < 3));
  const roofs = all.filter(k => (col(7, k) & 7) !== 5);
  assert.ok(count > roofs.length && roofs.filter(k => col(6, k)).length > .7 * roofs.length, 'chimneys, and most roofs are pitched');
  // The tower of the church of the Holy Trinity rises 30 m over the street.
  const tower = all.filter(k => (col(7, k) & 7) === 3 && Math.hypot(col(0, k) / 10 - 10636, col(1, k) / 10 - 8480) < 5).map(k => (col(5, k) + col(6, k)) / 10);
  assert.ok(Math.max(...tower) > 55, `${tower}`);
});

test('no building stands in the street', built, () => {
  const a = new Int32Array(unpacked('buildings.gz')), count = a.length / 9, {lines} = read('roads.json');
  const street = distanceIndex(['asphalt', 'paved'].flatMap(k => lines[k]).map(([w, ...p]) => ({p: decode(p), w: [w / 10, w / 10]})), 20000), wrong = [];
  for (let k = 0; k < count; k++) {
    const [x, n, w, l] = [0, 1, 2, 3].map(c => a[c * count + k] / 10), turn = a[4 * count + k] / 1000, c = Math.cos(turn), s = Math.sin(turn);
    let deep = 0;
    for (let u = -w / 2; u <= w / 2; u += Math.min(1, w / 2)) for (let v = -l / 2; v <= l / 2; v += Math.min(1, l / 2)) deep = Math.min(deep, street(x + u * c - v * s, n + u * s + v * c));
    if (deep < -.6) wrong.push([x, n, deep]);
  }
  // A path may lead to a door.
  assert.ok(wrong.length <= 3, JSON.stringify(wrong));
});

test('in the lakes stand piers, not sheds', built, () => {
  const a = new Int32Array(unpacked('buildings.gz')), count = a.length / 9, meta = read('meta.json'), {cell, chunk} = meta, side = chunk + 3, kinds = new Map(), wrong = [];
  for (let k = 0; k < count; k++) {
    const i = Math.round(a[k] / 10 / cell), j = Math.round(a[count + k] / 10 / cell), name = `tiles/${Math.floor(i / chunk)}_${Math.floor(j / chunk)}.c.gz`;
    if (!kinds.has(name)) kinds.set(name, new Uint8Array(unpacked(name)));
    if (kinds.get(name)[(j % chunk + 1) * side + i % chunk + 1] >= WET) wrong.push([a[k] / 10, a[count + k] / 10]);
  }
  assert.deepEqual(wrong, []);
  const piers = read('marks.json').filter(m => m.k === 'pier');
  assert.ok(piers.length > 35 && piers.every(({l}) => l.length > 3 && String(l[0]) === String(l.at(-1))));
});

test('the river breaks off at a weir and goes on lower', built, () => {
  const {cell, chunk} = read('meta.json'), side = chunk + 3, size = chunk * cell, weirs = readWeirs(read('marks.json')), drops = [];
  for (const w of weirs) {
    const [x, n] = w.point(0, w.wide / 2), i = Math.floor(x / size), j = Math.floor(n / size), kind = new Uint8Array(unpacked(`tiles/${i}_${j}.c.gz`), 0, side * side);
    const tile = {x: i * size, n: j * size, kind, height: unpackHeight(unpacked(`tiles/${i}_${j}.h.gz`), side)};
    tile.level = flood(tile.height, kind, side);
    const g = lakeGeometry(tile, chunk, cell, weirs), at = g.attributes.position, depth = g.attributes.depth, wet = {up: [], low: []};
    for (let k = 0; k < g.index.count; k += 3) {
      const corners = [0, 1, 2].map(c => g.index.getX(k + c)), [d, s] = w.place(at.getX(corners[0]), -at.getZ(corners[0])), y = corners.map(c => at.getY(c));
      if (d < -12 || d > w.run + 12 || s < 0 || s > w.wide || corners.every(c => depth.getX(c) < 0)) continue;
      assert.ok(Math.max(...y) - Math.min(...y) < .2, 'level');
      assert.ok(d < .1 || d > w.run - .1, 'nothing hangs over the fall');
      wet[d < .1 ? 'up' : 'low'].push(y[0]);
    }
    const up = Math.min(...wet.up), low = Math.max(...wet.low), way = Array.from({length: 40}, (_, k) => w.height(k / 39 * w.run, up, low));
    drops.push(up - low);
    assert.ok(way[0] === up && way.at(-1) === low && way.every((y, k) => !k || y <= way[k - 1]), 'only downwards');
  }
  assert.ok(drops.length === 2 && drops[0] > 2 && drops[1] > .9, `${drops}`);
});

test('on the beach of Lake Kuksy lies sand', built, () => {
  const {cell, chunk, kinds} = read('meta.json'), side = chunk + 3, trees = unpackTrees(unpacked('trees.gz')), paved = areaIndex(read('roads.json').areas.paved.map(a => a.map(decode)), 20000, 24000);
  for (const [u, v] of [[7910, 7150], [7922, 7168], [7940, 7185], [7950, 7208]]) {
    const i = Math.round(u / cell), j = Math.round(v / cell), kind = new Uint8Array(unpacked(`tiles/${Math.floor(i / chunk)}_${Math.floor(j / chunk)}.c.gz`));
    assert.equal(kinds[kind[(j % chunk + 1) * side + i % chunk + 1]], 'sand', `${u} ${v}`);
    assert.ok(paved(u, v) > 0);
    trees.within(u - 3, v - 3, u + 3, v + 3, k => assert.fail(`a tree at ${trees.x[k]} ${trees.n[k]}`));
  }
});

test('roads, sights and photographs', built, () => {
  const roads = read('roads.json'), marks = read('marks.json'), places = read('places.json');
  for (const kind of ['asphalt', 'paved', 'gravel', 'dirt']) assert.ok(roads.lines[kind].length > 20, kind);
  assert.equal(marks.filter(m => m.k === 'turbine').length, 64);
  for (const kind of ['pylon', 'mast', 'cross', 'shrine', 'watertower', 'stop']) assert.ok(marks.some(m => m.k === kind), kind);
  assert.ok(places.filter(p => p.k === 'village').length > 60 && places.find(p => p.n === 'Dzierzgoń' && p.k === 'village').m > 4000);
  const shown = places.filter(p => p.i);
  assert.ok(shown.length > 40);
  for (const {n, i: [file, w, h, , licence]} of shown) assert.ok(file && w > 0 && h > 0 && licence, n);
});

test('the weather and the time that are there now', () => {
  for (const [code, cover, name] of [[0, 0, 'sun'], [2, 40, 'sun'], [3, 100, 'cloudy'], [45, 100, 'fog'], [61, 100, 'rain'], [81, 80, 'rain'], [75, 100, 'snow'], [86, 90, 'snow'], [95, 100, 'storm']]) {
    assert.equal(preset(code, cover), name, `code ${code}`);
  }
  assert.deepEqual(localTime(new Date('2026-07-01T10:30:00Z')), {month: 7, hour: 12.5});
  assert.deepEqual(localTime(new Date('2026-12-31T23:15:00Z')), {month: 1, hour: .25});
});

test('an album holds the photograph of the card and the free photographs of the article', () => {
  const page = (title, more = {}) => ({title, imageinfo: [{mime: 'image/jpeg', width: 2000, url: 'u', thumburl: 't', descriptionurl: 'd', extmetadata: {LicenseShortName: {value: 'CC BY-SA 4.0'}, Artist: {value: '<a href="x">Jan &amp; Ewa</a>'}}, ...more}]});
  const list = album(['Dwór_w_Bruku.jpg', 1200, 800, 'Anna', 'CC BY 3.0'], [page('Plik:Dwór w Bruku.jpg'), page('Plik:Zamek.jpg'), page('Plik:Mapa gminy.jpg'), page('Plik:Small.jpg', {width: 300}),
    page('Plik:Znak.svg', {mime: 'image/svg+xml'}), page('Plik:Own.jpg', {extmetadata: {LicenseShortName: {value: 'All rights reserved'}}}), {title: 'Plik:Missing.jpg'}]);
  assert.deepEqual(list.map(q => q.text), ['fot. Anna · CC BY 3.0', 'fot. Jan & Ewa · CC BY-SA 4.0']);
});

test('railings hold you on a bridge, and open where another bridge joins', () => {
  // [kind, width, heights, x, n, steps...] in decimetres: 40 m to the east, 1.4 m wide; a second one crosses it.
  const terrain = {size: 1000, height: () => 0, fine: () => true}, along = [0, 14, 50, 50, 1000, 1000, 400, 0], across = [0, 14, 50, 50, 1200, 800, 0, 400];
  const walk = (bridges, from, step, count = 100) => { let q = from; for (let i = 0; i < count; i++) q = bridges.rail(q, {x: q.x + step[0], n: q.n + step[1]}, .3, 5.1, 1.8); return q; };
  const one = createBridges(null, terrain, {}, [along], () => 99), two = createBridges(null, terrain, {}, [along, across], () => 99);
  assert.ok(Math.abs(one.deck(110, 100) - 5.1) < .01 && one.deck(110, 102) === -Infinity);
  for (const side of [-1, 1]) {
    assert.ok(Math.abs(walk(one, {x: 110, n: 100}, [0, side * .05]).n - 100) < .5, 'from the deck');
    assert.ok(Math.abs(walk(one, {x: 110, n: 100 + side * 4}, [0, -side * .05]).n - 100) > .8, 'from outside');
  }
  assert.ok(walk(one, {x: 98, n: 100}, [.1, 0], 440).x > 141.9, 'in at one end and out at the other');
  assert.ok(walk(two, {x: 101, n: 100}, [.1, 0], 380).x > 138.9, 'past the crossing');
});

test('a sloping deck has no steps, and road bridges lie level at the height of the road', built, () => {
  const slope = createBridges(null, {size: 1000, height: () => 0, fine: () => true}, {}, [[2, 60, 50, 80, 1000, 1000, 300, 0]], () => 99);
  for (let x = 100, last = slope.deck(100, 100); x < 130; x += .1) { const y = slope.deck(x, 100); assert.ok(y >= last && y - last < .02, `${x} ${last} ${y}`); last = y; }
  const list = read('roads.json').bridges.map(([kind, wide, a, b, ...p]) => ({kind, a: a / 10, b: b / 10, p: decode(p)}));
  for (const {kind, a, b, p} of list) if (kind === 2) assert.ok(Math.abs(a - b) <= .08 * Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]), `${p[0]}`);
  // The scan of 2022 has the deck beside the water mill at 28.7 m above the sea.
  const mill = list.find(({kind, p}) => kind === 2 && Math.hypot(p[0][0] - 9054, p[0][1] - 7450) < 12);
  assert.ok(Math.abs(mill.a - 38.7) < .15 && Math.abs(mill.b - 38.7) < .15, `${mill.a} ${mill.b}`);
});

test('every animal has a whole skin and ears above its skull', () => {
  for (const kind in SPEC) {
    const {geometry, eye, nose, ears} = finish(shaping(kind)), {position, normal, tint, skinWeight} = geometry.attributes;
    for (const {array} of [position, normal, tint, skinWeight]) assert.ok(array.every(Number.isFinite), kind);
    assert.ok(nose[2] > eye[2] && ears.length === 2 && ears.every(e => e.tip[1] > eye[1]), kind);
  }
});

test('quality drops only where that helps, and comes back', () => {
  // work: milliseconds of a frame for the two knobs; the browser shows a frame every `beat` milliseconds at best.
  const run = (work, beat, frames, state = {ratio: 1.75, reach: 1}) => {
    const pace = createPace([{get: () => state.ratio, set: v => { state.ratio = v; }, low: 1}, {get: () => state.reach, set: v => { state.reach = v; }, low: .32}]);
    let changes = 0, seen = JSON.stringify(state);
    for (let k = 0; k < frames; k++) {
      pace(Math.max(beat, work(state, k)));
      if (JSON.stringify(state) !== seen) { changes++; seen = JSON.stringify(state); }
    }
    return {...state, changes};
  };
  // Held at 30 frames a second with an idle machine: each knob is tried once and put back.
  assert.deepEqual(run(() => 8, 33.3, 20000), {ratio: 1.75, reach: 1, changes: 3});
  // A weak graphics card: fewer pixels are enough.
  const card = run(s => 12 * s.ratio ** 2, 16.7, 2000);
  assert.ok(card.ratio < 1.75 && card.reach === 1);
  // A weak processor: pixels change nothing and stay, distances shrink.
  const processor = run(s => 8 + 30 * s.reach, 16.7, 2000);
  assert.ok(processor.ratio === 1.75 && processor.reach < 1);
  // Another program slowed everything down for a minute.
  assert.deepEqual((({ratio, reach}) => ({ratio, reach}))(run((s, k) => (k < 1500 ? 25 : 4) * s.ratio ** 2, 16.7, 60000)), {ratio: 1.75, reach: 1});
  // At the limit the steps up get rarer and rarer.
  assert.ok(run(s => 10 * s.ratio ** 2, 16.7, 200000).changes < 24);
});
