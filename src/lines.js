// Streams and roads are painted into textures per terrain chunk, so they
// follow the ground exactly.
import * as T from 'three';

// Streams and roads share one texture: blue is water, red asphalt, green paving, red with green gravel, red with blue concrete slabs, all three bare earth.
const GROUND = {dirt: '#fff', gravel: '#ff0', slabs: '#f0f', paved: '#0f0', asphalt: '#f00'};

// roads: {lines: {kind: [{p, w}]}, areas: {kind: [[outline, holes...]]}}
export function createLinePainter(streams, roads) {
  const bounds = points => points.reduce((b, [x, n]) =>
    [Math.min(b[0], x), Math.min(b[1], n), Math.max(b[2], x), Math.max(b[3], n)], [1e9, 1e9, -1e9, -1e9]);
  const waySegs = [...streams.map(s => ({p: s.p, w: (s.w[0] + s.w[1]) / 2 + 1, c: '#00f', b: bounds(s.p)})),
    ...Object.entries(GROUND).flatMap(([kind, c]) => [...(roads.areas[kind] || []).map(rings => ({rings, c, b: bounds(rings[0])})), ...roads.lines[kind].map(r => ({p: r.p, w: r.w[0], c, b: bounds(r.p)}))])];

  return (x0, n0, width, depth, pixels) => {
    const canvas = document.createElement('canvas'), scale = pixels / width, rows = Math.round(depth * scale);
    canvas.width = pixels;
    canvas.height = rows;
    const g = canvas.getContext('2d', {alpha: false});
    g.fillRect(0, 0, pixels, rows);
    g.lineJoin = g.lineCap = 'round';
    for (const s of waySegs) {
      if (s.b[0] >= x0 + width + 20 || s.b[2] <= x0 - 20 || s.b[1] >= n0 + depth + 20 || s.b[3] <= n0 - 20) continue;
      g.strokeStyle = g.fillStyle = s.c;
      g.lineWidth = Math.max(.8, s.w * scale);
      g.beginPath();
      for (const p of s.rings || [s.p]) p.forEach(([x, n], i) => g[i ? 'lineTo' : 'moveTo']((x - x0) * scale, rows - (n - n0) * scale));
      if (s.rings) g.fill('evenodd'); else g.stroke();
    }
    const ways = new T.CanvasTexture(canvas);
    ways.anisotropy = 4;
    return {ways};
  };
}
