// What lies where: heights, water and land cover, from the tiles that have arrived and from the overview elsewhere.
// No three.js here: the worker in grower.js asks the same questions.
import {bilinear} from './geo.js';

// Kinds from this value on are water; the lower five bits are a code for its depth (see pipeline/waters.py).
export const WET = 128;
const DEPTH = Float32Array.from({length: 32}, (_, code) => .12 * code ** 1.35);

// Water cells arrive with the water level as height and a depth code: note the level, dig the bed.
// The level reaches one cell onto the shore, so that the surface can run into the bank.
export function flood(height, kind, w) {
  let level = null;
  const wet = [];
  for (let k = 0; k < kind.length; k++) if (kind[k] >= WET) wet.push(k);
  if (!wet.length) return level;
  level = new Float32Array(height.length).fill(NaN);
  for (const k of wet) {
    for (const o of [-w - 1, -w, -w + 1, -1, 1, w - 1, w, w + 1]) {
      const m = k + o;
      if (m >= 0 && m < kind.length && kind[m] < WET && !(level[m] >= height[k])) level[m] = height[k];
    }
  }
  for (const k of wet) {
    level[k] = height[k];
    height[k] -= DEPTH[kind[k] & 31];
  }
  return level;
}

// overview and tiles: {height, kind, more, level}. more: on fields the direction of the rows (0-255 for half a turn),
// elsewhere the height of the trees above the cell in metres. kinds: their names, in the order of their numbers.
export function createGround({cell, chunk, nx, ny, coarse, kinds}, overview) {
  const size = chunk * cell, width = nx * size, depth = ny * size, side = chunk + 3, {w: bw, h: bh} = overview;
  const tiles = new Array(nx * ny).fill(null), number = name => kinds.indexOf(name), field = Uint8Array.from({length: 256}, (_, k) => k >= number('wheat') && k <= number('arable') ? 1 : 0);

  const tileAt = (x, n) => x >= 0 && x < width ? tiles[Math.floor(n / size) * nx + Math.floor(x / size)] : null;
  // Exactly the triangles that are drawn: see index() in terrain.js for the alternating diagonals.
  function onMesh(grid, gx, gn) {
    const i = Math.min(side - 2, Math.floor(gx)), j = Math.min(side - 2, Math.floor(gn)), u = gx - i, v = gn - j, k = j * side + i;
    const a = grid[k], b = grid[k + 1], c = grid[k + side], d = grid[k + side + 1];
    if ((i + j) & 1) return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
    return u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
  }
  function at(plane, x, n) {
    const t = tileAt(x, n);
    if (t) return t[plane][Math.round((n - t.n) / cell + 1) * side + Math.round((x - t.x) / cell + 1)];
    const q = coarse * cell, i = Math.max(0, Math.min(bw - 1, Math.round(x / q))), j = Math.max(0, Math.min(bh - 1, Math.round(n / q)));
    return overview[plane][j * bw + i];
  }
  const ground = (x, n) => at('kind', x, n);
  return {size, width, depth, tiles, grown: 0, number, field, ground,
    // t: {x, n, height, kind, more, level} with one more sample on every side.
    add(i, j, t) { tiles[j * nx + i] = t; this.grown++; },
    // 0 the overview, 1 the tile itself.
    detail: (i, j) => tiles[j * nx + i] ? 1 : 0,
    height(x, n) {
      const t = tileAt(x, n);
      return t ? onMesh(t.height, (x - t.x) / cell + 1, (n - t.n) / cell + 1) : bilinear(overview.height, bw, bh, x / cell / coarse, n / cell / coarse);
    },
    // Level of the full lake at (x, n), also under its bank; -Infinity where there is none.
    level(x, n) {
      const t = tileAt(x, n), y = t ? t.level && onMesh(t.level, (x - t.x) / cell + 1, (n - t.n) / cell + 1) : overview.level && bilinear(overview.level, bw, bh, x / cell / coarse, n / cell / coarse);
      return y > 0 ? y : -Infinity;
    },
    // Metres of trees above the ground, 0 on fields and water.
    canopy(x, n) { const k = ground(x, n); return k >= WET || field[k] ? 0 : at('more', x, n); },
    // Direction of the rows of a field in radians from the east.
    rows: (x, n) => at('more', x, n) * Math.PI / 256};
}
