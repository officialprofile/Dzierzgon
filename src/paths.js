// Trails, streams and squares: decoding, and quick answers to "how far is the nearest one?".
import {segmentDistance} from './geo.js';

// Decimetre steps (see coded() in pipeline/build.py) to points in metres.
export function decode(steps) {
  const out = [];
  let x = 0, n = 0;
  for (let i = 0; i < steps.length; i += 2) out.push([(x += steps[i]) / 10, (n += steps[i + 1]) / 10]);
  return out;
}

// lines: [{p: points, w: [width at the start, at the end]}]. The answer is the distance to
// the edge of the nearest line, or FAR when it is more than about 12 m away.
export const FAR = 99;
const CELL = 32, REACH = 12;
export function distanceIndex(lines, width) {
  const across = Math.ceil(width / CELL) + 1, count = lines.reduce((v, l) => v + l.p.length - 1, 0), seg = new Float64Array(count * 5), cells = [];
  let id = 0, most = 0;
  for (const {p, w} of lines) {
    for (let i = 1; i < p.length; i++, id++) {
      const [ax, an] = p[i - 1], [bx, bn] = p[i], half = (w[0] + (w[1] - w[0]) * i / p.length) / 2, r = REACH + half;
      seg.set([ax, an, bx, bn, half], id * 5);
      for (let j = Math.max(0, Math.floor((Math.min(an, bn) - r) / CELL)); j <= (Math.max(an, bn) + r) / CELL; j++) {
        for (let k = Math.max(0, Math.floor((Math.min(ax, bx) - r) / CELL)); k <= Math.min(across - 1, (Math.max(ax, bx) + r) / CELL); k++) {
          cells.push(j * across + k, id);
          most = Math.max(most, j * across + k);
        }
      }
    }
  }
  // The segments of cell c are list[start[c]] to list[start[c + 1] - 1].
  const start = new Uint32Array(most + 3), list = new Uint32Array(cells.length / 2);
  for (let k = 0; k < cells.length; k += 2) start[cells[k] + 2]++;
  for (let c = 2; c < start.length; c++) start[c] += start[c - 1];
  for (let k = 0; k < cells.length; k += 2) list[start[cells[k] + 1]++] = cells[k + 1];
  return distances({across, seg, start, list});
}

// The answers from the packed index, which can be sent to a worker as it is (data).
export function distances(data) {
  const {across, seg, start, list} = data;
  return Object.assign((x, n) => {
    const i = Math.floor(x / CELL), c = Math.floor(n / CELL) * across + i;
    let best = FAR;
    if (i < 0 || i >= across || !(c >= 0 && c < start.length - 2)) return best;
    for (let k = start[c]; k < start[c + 1]; k++) {
      const s = list[k] * 5;
      best = Math.min(best, segmentDistance(x, n, seg[s], seg[s + 1], seg[s + 2], seg[s + 3]) - seg[s + 4]);
    }
    return best;
  }, {data});
}

// areas: [[outline, holes...]], closed rings. The answer is the distance to the nearest edge, below zero inside;
// further than EDGE from any edge only its sign counts. No edge between points in decimetres runs through the corners of the squares.
const SQUARE = 16, EDGE = 1.5, EAST = Math.SQRT2 / 38, NORTH = Math.PI / 51;
export function areaIndex(areas, width, depth) {
  const across = Math.ceil(width / SQUARE) + 1, down = Math.ceil(depth / SQUARE) + 1, cells = [], ends = [];
  // How many outlines hold the corner of each square; parts of neighbouring areas may overlap.
  const inside = new Int8Array(across * down);
  areas.forEach(rings => rings.forEach((ring, hole) => {
    const area = ring.reduce((sum, [x, n], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * n; }, 0);
    // Outlines run against the clock, holes with it.
    const p = area > 0 === (hole === 0) ? ring : ring.slice().reverse();
    for (let i = 1; i < p.length; i++) {
      const [ax, an] = p[i - 1], [bx, bn] = p[i], id = ends.length / 4;
      ends.push(ax, an, bx, bn);
      for (let j = Math.max(0, Math.floor((Math.min(an, bn) - EDGE) / SQUARE - NORTH)); j <= Math.min(down - 1, (Math.max(an, bn) + EDGE) / SQUARE); j++) {
        for (let k = Math.max(0, Math.floor((Math.min(ax, bx) - EDGE) / SQUARE - EAST)); k <= Math.min(across - 1, (Math.max(ax, bx) + EDGE) / SQUARE); k++) cells.push(j * across + k, id);
      }
      const low = Math.min(an, bn), high = Math.max(an, bn);
      for (let j = Math.max(0, Math.ceil(low / SQUARE - NORTH)); j < down && (j + NORTH) * SQUARE < high; j++) {
        const n = (j + NORTH) * SQUARE;
        if (n < low) continue;
        const k = Math.min(across, Math.ceil((ax + (bx - ax) * (n - an) / (bn - an)) / SQUARE - EAST)) - 1;
        if (k >= 0) inside[j * across + k] += bn > an ? 1 : -1;
      }
    }
  }));
  for (let j = 0; j < down; j++) for (let k = across - 2; k >= 0; k--) inside[j * across + k] += inside[j * across + k + 1];
  const start = new Uint32Array(across * down + 2), list = new Uint32Array(cells.length / 2);
  for (let k = 0; k < cells.length; k += 2) start[cells[k] + 2]++;
  for (let c = 2; c < start.length; c++) start[c] += start[c - 1];
  for (let k = 0; k < cells.length; k += 2) list[start[cells[k] + 1]++] = cells[k + 1];
  return areaDistances({across, down, inside, start, list, ends: Float64Array.from(ends)});
}

export function areaDistances(data) {
  const {across, down, inside, start, list, ends} = data;
  return Object.assign((x, n) => {
    const i = Math.floor(x / SQUARE - EAST), j = Math.floor(n / SQUARE - NORTH), c = j * across + i;
    if (i < 0 || j < 0 || i >= across || j >= down) return FAR;
    // From the corner of the square to the point: every edge on the way leads in or out.
    const px = (i + EAST) * SQUARE, pn = (j + NORTH) * SQUARE, dx = x - px, dn = n - pn;
    let best = FAR * FAR, count = inside[c];
    for (let k = start[c]; k < start[c + 1]; k++) {
      const s = list[k] * 4, ax = ends[s], an = ends[s + 1], bx = ends[s + 2], bn = ends[s + 3];
      const u = bx - ax, v = bn - an, t = Math.max(0, Math.min(1, ((x - ax) * u + (n - an) * v) / (u * u + v * v || 1))), p = x - ax - t * u, q = n - an - t * v;
      best = Math.min(best, p * p + q * q);
      if (dx * (an - pn) - dn * (ax - px) > 0 === dx * (bn - pn) - dn * (bx - px) > 0) continue;
      const from = (bx - ax) * (pn - an) - (bn - an) * (px - ax) > 0, to = (bx - ax) * (n - an) - (bn - an) * (x - ax) > 0;
      if (from !== to) count += to ? 1 : -1;
    }
    return count > 0 ? -Math.sqrt(best) : Math.sqrt(best);
  }, {data});
}
