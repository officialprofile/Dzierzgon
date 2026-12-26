// What grows where: the measured trees, the crops of every field in their rows, grass and flowers. No three.js here:
// the worker in grower.js fills the patches with these functions, and the app asks the same ones what stands in the way.
import {noise, random} from './lattice.js';
import {WET} from './ground.js';
import {look} from './crops.js';
import {SPECIES, TREES} from './trees.js';

const smoothstep = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Plants of the fields (pictures in leaves.js): distance between the cards close by and further away, width of a card in metres.
export const PLANTS = {blades: [.42, .75], ears: [.42, .85], stubble: [.45, .8], rape: [.55, .9], pods: [.55, .9], maize: [.62, 1.1], leafy: [.48, .62], bean: [.5, .6], phacelia: [.5, .7], sunflower: [.7, .8], flax: [.42, .75], reed: [.6, 1.1]};
const FAMILIES = ['pine', 'spruce', 'leafy', 'bush'];
// The tracks of the tractor, the same as in terrain.js.
const inTrack = s => Math.abs(Math.abs(((s % 24) + 24) % 24 - 12) - .95) < .24;

// terrain: createGround() or the terrain itself; kinds: names of its kinds; trees: unpackTrees(). trail(x, n), stream(x, n): metres to the
// nearest path or road and to the nearest running water. now: {month}; flowers: FLOWERS in flowers.js.
export function createGrowth(terrain, kinds, trees, {trail, stream}, now, flowers) {
  const {height, ground, level: water, canopy, field} = terrain, number = name => kinds.indexOf(name);
  const buffers = n => ({slot: new Float32Array(n * 4), look: new Float32Array(n * 4), count: 0});
  const put = (o, x, y, n, size, turn, lx, lz, seed) => {
    if (o.count * 4 === o.slot.length) for (const k of ['slot', 'look']) { const a = new Float32Array(o.slot.length * 2); a.set(o[k]); o[k] = a; }
    o.slot.set([x, y, -n, size], o.count * 4);
    o.look.set([turn, lx, lz, seed], o.count++ * 4);
  };
  const yard = number('yard'), pit = number('pit'), sand = number('sand'), built = number('built'), conifer = number('conifer'), leafy = number('leafy'), mixed = number('mixed'), thicket = number('thicket');
  const isWood = k => k === conifer || k === leafy || k === mixed;

  // ---- trees: all of them close by, in the distance one of three in the woods, wider instead ----
  const family = Uint8Array.from(SPECIES, s => FAMILIES.indexOf(TREES[s].shape)), chance = k => random(Math.round(trees.x[k] * 3), Math.round(trees.n[k] * 3));
  const stand = (size, group, thin) => (i, j) => {
    const o = buffers(256);
    trees.within(i * size, j * size, (i + 1) * size, (j + 1) * size, k => {
      if (group !== null && family[trees.species[k]] !== group) return;
      const x = trees.x[k], n = trees.n[k], c = chance(k);
      let tall = trees.h[k] / 5, wide = trees.r[k] / 10 * 1.12;
      if (thin) {
        const wood = isWood(ground(x, n)), share = wood ? .34 : .7;
        if (c * 7.7 % 1 > share) return;
        wide *= wood ? 1.7 : 1.2;
      }
      put(o, x, height(x, n) - .15, n, tall, c * 40, wide / tall, trees.species[k], c);
    });
    return o;
  };

  // ---- crops: cards along the rows of the field ----
  // What stands at (x, n): {plant, tall, kind, turn, x, n} or null; the point moves onto the nearest row.
  const states = new Map();
  function state(kind) {
    const key = kind * 16 + now.month;
    if (!states.has(key)) states.set(key, look(kinds[kind], now.month));
    return states.get(key);
  }
  function crop(x, n, c) {
    const kind = ground(x, n);
    if (kind >= WET) return null;
    const s = state(kind), beside = !field[kind] && !isWood(kind) && kind !== yard && kind !== built ? stream(x, n) : 9;
    // Reeds stand in the ditches too.
    if (beside < 1.7) return beside > .35 && noise(x, n, 17) > .5 && c < .5 ? {plant: 'reed', kind: number('reed'), tall: 1 + c * 1.4, turn: c * 40, x, n} : null;
    if (!s.plant || s.plant === 'grass') return null;
    if (!field[kind]) return {plant: s.plant, kind, tall: s.tall * (.75 + .5 * c), turn: c * 40, x, n};
    if (c > .35 + s.cover) return null;
    const a = terrain.rows(x, n), across = [Math.sin(a), -Math.cos(a)], gap = s.gap || .25, at = x * across[0] + n * across[1], row = Math.round(at / gap) * gap;
    if (s.tracks > .4 && inTrack(row)) return null;
    x += (row - at) * across[0];
    n += (row - at) * across[1];
    return {plant: s.plant, kind, tall: s.tall * (.86 + .28 * c), turn: a + (s.gap ? .25 * (c - .5) : c * 7), x, n};
  }
  // far: the coarser lattice of the second level.
  const sown = (plant, size, far) => (i, j) => {
    const [gap, wide] = PLANTS[plant], cells = Math.round(size / (gap * (far ? 2.3 : 1))), step = size / cells, o = buffers(1024);
    let any = false;
    for (let v = 0; v <= 6 && !any; v++) for (let u = 0; u <= 6 && !any; u++) {
      const x = (i + u / 6) * size, n = (j + v / 6) * size, k = ground(x, n);
      any = k < WET && state(k).plant === plant || plant === 'reed' && stream(x, n) < size / 6;
    }
    if (!any) return o;
    for (let v = 0; v < cells; v++) for (let u = 0; u < cells; u++) {
      const I = i * cells + u, J = j * cells + v, c = random(I + 2, J + 6), s = crop((I + random(I, J + 3)) * step, (J + random(J, I + 9)) * step, c);
      if (!s || s.plant !== plant) continue;
      const h = height(s.x, s.n);
      const card = wide * (far ? 1.9 : 1) * (.8 + .4 * c);
      if (trail(s.x, s.n) < card / 2 || water(s.x, s.n) > h + .5) continue;
      put(o, s.x, h - .02, s.n, s.tall, s.turn, s.kind, card, c);
    }
    return o;
  };

  // ---- grass, sparse under the trees ----
  const low = (cells, gap) => (i, j) => {
    const o = buffers(cells * cells);
    for (let v = 0; v < cells; v++) {
      for (let u = 0; u < cells; u++) {
        const I = i * cells + u, J = j * cells + v, a = random(I, J + 3), b = random(J, I + 9), c = random(I + 2, J + 6);
        const x = (I + a) * gap, n = (J + b) * gap, kind = ground(x, n);
        if (kind >= WET || kind === yard || kind === pit || kind === sand || kind === built || field[kind]) continue;
        const s = state(kind), under = canopy(x, n) > 3;
        const tall = s.plant === 'grass' ? s.tall * (under ? .7 : 1) : kind === thicket || isWood(kind) ? .22 : 0;
        if (!tall || (isWood(kind) ? c < .8 : under && c < .45) || trail(x, n) < .2 || stream(x, n) < .2) continue;
        const h = height(x, n);
        if (water(x, n) > h) continue;
        const lx = -(height(x + 2, n) - height(x - 2, n)) / 4, lz = (height(x, n + 2) - height(x, n - 2)) / 4;
        put(o, x, h - .03, n, Math.max(.07, tall * (.6 + .7 * b)), a * 7, lx, lz, c);
      }
    }
    return o;
  };

  // ---- flowers ----
  function habitat(x, n) {
    const k = ground(x, n), name = k < WET ? kinds[k] : '', wood = isWood(k), s = k < WET ? state(k) : null;
    return {height: height(x, n), name, wood, grass: s?.plant === 'grass' && canopy(x, n) < 4, field: Boolean(field[k]), tall: s?.tall || 0, wet: stream(x, n) < 9 || name === 'marsh', trail: trail(x, n)};
  }
  // One plant of a kind, or nothing, in cell (I, J) of its lattice.
  function flower({s, gap, salt}, I, J) {
    const a = random(I + salt, J - 3), b = random(J + salt * 7, I + 5), x = (I + a) * gap, n = (J + b) * gap, [size, share] = s.drift;
    // Drifts with loose edges.
    const thick = noise(x + salt * 311, n, size) * .75 + noise(x, n + salt * 97, size / 4) * .25;
    if (random(I * 3 + salt, J) > smoothstep(thick, 1 - share - .12, 1 - share + .16)) return null;
    const e = habitat(x, n);
    if (!s.at(e) || e.trail < .35 || stream(x, n) < .25 || water(x, n) > e.height) return null;
    return {x, n, y: e.height, size: .85 + .4 * random(I, J + salt), turn: a * Math.PI * 2, seed: b};
  }
  const blooms = {}, meadow = k => {
    const s = flowers[k], cells = Math.round(32 / s.gap), kind = blooms[k] = {s, gap: 32 / cells, salt: Object.keys(flowers).indexOf(k) + 1};
    return (i, j) => {
      const o = buffers(256);
      for (let v = 0; v < cells; v++) for (let u = 0; u < cells; u++) {
        const p = flower(kind, i * cells + u, j * cells + v);
        if (p) put(o, p.x, p.y - .01, p.n, p.size, p.turn, -(height(p.x + 1, p.n) - height(p.x - 1, p.n)) / 2, (height(p.x, p.n + 1) - height(p.x, p.n - 1)) / 2, p.seed);
      }
      return o;
    };
  };

  // Every kind of patch: its size in metres and what it holds in square (i, j).
  const each = (names, size, make, tail = '') => Object.fromEntries(names.map(k => [k + tail, {size, fill: make(k)}]));
  return {flower, kinds: blooms, crop, patches: {
    ...each(FAMILIES, 40, f => stand(40, FAMILIES.indexOf(f), false), 'Close'), ...each(FAMILIES, 80, f => stand(80, FAMILIES.indexOf(f), false), 'Middle'),
    forest: {size: 160, fill: stand(160, null, false)}, woods: {size: 640, fill: stand(640, null, true)},
    grass: {size: 32, fill: low(58, 32 / 58)}, turf: {size: 16, fill: low(44, 16 / 44)},
    ...each(Object.keys(PLANTS), 16, p => sown(p, 16, false), 'Near'), ...each(Object.keys(PLANTS), 32, p => sown(p, 32, true), 'Far'),
    ...each(Object.keys(flowers), 32, meadow)}};
}
