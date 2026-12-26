// The weirs of the Dzierzgoń: where the river falls over a sill.
const {hypot, max, min} = Math, CONCRETE = [.25, .245, .23], WET = [.075, .08, .06];
const THICK = .6, SIDE = 3;                         // metres: a wall beside the water; how far the lake mesh is cut finely around a fall

// Between the points [d, value] of a list.
const along = (list, d) => {
  const i = list.findIndex(q => q[0] >= d);
  if (i <= 0) return (i ? list.at(-1) : list[0])[1];
  const [a, b] = [list[i - 1], list[i]];
  return a[1] + (b[1] - a[1]) * (d - a[0]) / (b[0] - a[0]);
};

// marks: see weirs() in pipeline/marks.py. d: metres past the crest, down the river; s: metres from its left end.
export function readWeirs(marks) {
  return marks.filter(m => m.k === 'weir').map(m => {
    const metres = list => list.map(q => q.map(v => v / 10)), [a, b] = metres(m.l), wide = hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / wide, un = (b[1] - a[1]) / wide;
    const fall = metres(m.fall), walls = metres(m.walls);
    return {wide, walls, white: m.white, run: fall.at(-1)[0], ahead: [-un, ux],
      point: (d, s) => [a[0] + ux * s - un * d, a[1] + un * s + ux * d],
      place: (x, n) => [(n - a[1]) * ux - (x - a[0]) * un, (x - a[0]) * ux + (n - a[1]) * un],
      // Height of the water on its way from the level above to the one below.
      height: (d, up, low) => d <= 0 ? up : d >= fall.at(-1)[0] ? low : max(low, min(up, along(fall, d)))};
  });
}

// The weir beside or in the square of `cell` metres at (x, n), if any.
export const weirAt = (weirs, x, n, cell) => weirs.find(w => {
  const at = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => w.place(x + i * cell, n + j * cell)), d = at.map(q => q[0]), s = at.map(q => q[1]);
  return max(...d) > -SIDE && min(...d) < w.run + SIDE && max(...s) > -SIDE && min(...s) < w.wide + SIDE;
});

// The water levels above and below the fall.
export const levels = (w, terrain) => [-SIDE, w.run + SIDE].map(d => terrain.level(...w.point(d, w.wide / 2)));

// The sill under the water and the walls on both sides. solid: see solid.js; at(point, height) puts a point into its place.
export function buildWeir(solid, w, at, up, low) {
  const steps = Array.from({length: Math.ceil(w.run / .25) + 1}, (_, k) => min(w.run, k * .25)), under = d => w.height(d, up, low) - .6;      // deeper than the waves
  for (let k = 1; k < steps.length; k++) {
    const [c, d] = [steps[k - 1], steps[k]];
    solid.quad(at(w.point(c, 0), under(c)), at(w.point(c, w.wide), under(c)), at(w.point(d, w.wide), under(d)), at(w.point(d, 0), under(d)), WET);
  }
  for (let k = 1; k < w.walls.length; k++) {
    const [[c, y], [d, z]] = [w.walls[k - 1], w.walls[k]], foot = low - 1;
    for (const s of [-THICK, w.wide]) {
      const [p, q, r, t] = [w.point(c, s), w.point(c, s + THICK), w.point(d, s + THICK), w.point(d, s)];
      solid.quad(at(p, y), at(q, y), at(r, z), at(t, z), CONCRETE);
      solid.quad(at(p, foot), at(p, y), at(t, z), at(t, foot), CONCRETE);
      solid.quad(at(q, foot), at(r, foot), at(r, z), at(q, y), CONCRETE);
      if (k === 1) solid.quad(at(p, foot), at(q, foot), at(q, y), at(p, y), CONCRETE);
      if (k === w.walls.length - 1) solid.quad(at(t, foot), at(t, z), at(r, z), at(r, foot), CONCRETE);
    }
  }
}
