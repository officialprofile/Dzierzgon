// Flowers of the fields, meadows and woods: every species in its own months and on its own kind of ground.
import * as T from 'three';
import {createPatches, material, random} from './patches.js';

const {sin, cos, PI, hypot} = Math, TAU = PI * 2;

// Collects coloured triangles; sizes in metres.
class Shape {
  position = []; normal = []; tint = [];
  tri(a, b, c, colours, n) {
    const [ca, cb, cc] = Array.isArray(colours) ? colours : [colours, colours, colours];
    if (!n) {
      const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
      n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = hypot(...n) || 1;
      n = n.map(v => v / l);
    }
    for (const [p, h] of [[a, ca], [b, cb], [c, cc]]) { this.position.push(...p); this.normal.push(...n); const q = new T.Color(h); this.tint.push(q.r, q.g, q.b); }
  }
  // A petal or a leaf from `at`, pointing away at angle a and lifted by `lift` radians; it widens, then narrows.
  petal(at, a, length, width, lift, inner, outer = inner, curl = 0) {
    const go = (s, l) => { const r = cos(l) * s; return [at[0] + sin(a) * r, at[1] + sin(l) * s, at[2] + cos(a) * r]; };
    const mid = go(length * .58, lift), end = go(length, lift - curl), x = cos(a) * width / 2, z = -sin(a) * width / 2, cup = width * .16;
    const left = [mid[0] - x, mid[1] + cup, mid[2] - z], right = [mid[0] + x, mid[1] + cup, mid[2] + z];
    this.tri(at, right, left, [inner, outer, outer]);
    this.tri(left, right, end, outer);
  }
  // A larger leaf with a rounded outline, arching over.
  blade(at, a, length, width, lift, dark, light, curl = .6) {
    let p = at, before = null;
    for (const [t, w] of [[.12, .35], [.32, .85], [.55, 1], [.8, .62], [1, 0]]) {
      const l = lift - curl * t, step = length * (before ? t - before.t : t), r = cos(l) * step;
      p = [p[0] + sin(a) * r, p[1] + sin(l) * step, p[2] + cos(a) * r];
      const x = cos(a) * width / 2 * w, z = -sin(a) * width / 2 * w, now = {t, m: p, l: [p[0] - x, p[1] + w * width * .12, p[2] - z], r: [p[0] + x, p[1] + w * width * .12, p[2] + z]};
      if (!before) { this.tri(at, now.m, now.l, [dark, dark, light]); this.tri(at, now.r, now.m, [dark, light, dark]); }
      else if (w) for (const e of ['l', 'r']) { this.tri(before.m, now.m, before[e], [dark, dark, light]); this.tri(now.m, now[e], before[e], [dark, light, light]); }
      else for (const e of ['l', 'r']) this.tri(before.m, now.m, before[e], [dark, light, light]);
      before = now;
    }
  }
  leaves(at, count, length, width, lift, turn, curl) { for (let i = 0; i < count; i++) this.blade(at, turn + i / count * TAU, length, width, lift, DARK, GREEN, curl); }
  ring(at, count, length, width, lift, inner, outer, {turn = 0, curl = 0} = {}) { for (let i = 0; i < count; i++) this.petal(at, turn + i / count * TAU, length, width, lift, inner, outer, curl); }
  stem(a, b, r, colour) {
    for (let i = 0; i < 3; i++) {
      const p = [i, i + 1].map(k => [sin(k / 3 * TAU) * r, 0, cos(k / 3 * TAU) * r]), at = (o, k) => o.map((v, m) => v + p[k][m]);
      this.tri(at(a, 0), at(a, 1), at(b, 0), colour);
      this.tri(at(a, 1), at(b, 1), at(b, 0), colour);
    }
  }
  // A bell or a trumpet: a cone from `at` along `dir` ending in pointed lobes.
  bell(at, dir, length, r0, r1, inner, outer, lobes = 5) {
    const l = hypot(...dir), d = dir.map(v => v / l), u = Math.abs(d[1]) > .9 ? [1, 0, 0] : [d[2] / hypot(d[0], d[2]), 0, -d[0] / hypot(d[0], d[2])];
    const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const p = (a, r, s) => at.map((v, i) => v + (u[i] * sin(a) + w[i] * cos(a)) * r + d[i] * s);
    for (let i = 0; i < lobes; i++) {
      const a = i / lobes * TAU, b = (i + 1) / lobes * TAU;
      this.tri(p(a, r0, 0), p(b, r0, 0), p(a, r1, length), [inner, inner, outer]);
      this.tri(p(b, r0, 0), p(b, r1, length), p(a, r1, length), [inner, outer, outer]);
      this.tri(p(a, r1, length), p(b, r1, length), p((a + b) / 2, r1 * 1.55, length * 1.22), outer);
    }
  }
  dome(at, r, colour, flat = .6) {
    for (let i = 0; i < 6; i++) { const [a, b] = [i / 6 * TAU, (i + 1) / 6 * TAU]; this.tri([at[0] + sin(a) * r, at[1], at[2] + cos(a) * r], [at[0] + sin(b) * r, at[1], at[2] + cos(b) * r], [at[0], at[1] + r * flat, at[2]], colour); }
  }
  // Several stalks side by side.
  clump(count, spread, grow) { for (let i = 0; i < count; i++) { const a = i * 2.4, r = spread * Math.sqrt(i / count); grow([sin(a) * r, 0, cos(a) * r], .82 + .36 * random(i, count), a, i); } }
  done() {
    const g = new T.BufferGeometry();
    for (const name of ['position', 'normal', 'tint']) g.setAttribute(name, new T.Float32BufferAttribute(this[name], 3));
    return g;
  }
}
const shift = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];
const GREEN = '#4c7330', DARK = '#2f5423', PALE = '#7f9b5c';

// months: when it blooms; at: where, from {height, name, wood, grass, field, wet, trail} (see habitat() in growth.js); drift: size of its patches (m) and how much of the ground they take.
export const FLOWERS = {
  coltsfoot: {n: 'Podbiał pospolity', latin: 'Tussilago farfara', months: [3, 4], drift: [14, .22], gap: .9,
    at: e => e.name === 'rough' || e.name === 'pit' || e.grass && e.wet, spot: '#f3c511',
    d: 'Kwitnie, zanim wypuści liście. Pierwszy żółty kwiat na skarpach i rowach, często już w marcu.',
    draw: s => s.clump(5, .15, (p, k, a) => {
      const top = shift(p, sin(a) * .01, .1 * k, cos(a) * .01);
      s.stem(p, top, .003, '#a88a6a');
      s.ring(top, 22, .016, .0024, .18, '#eab308', '#ffd92b', {turn: a});
      s.dome(top, .006, '#e0a008');
      for (let i = 0; i < 4; i++) s.petal(shift(p, 0, .02 + i * .018, 0), a + i * 2, .016, .006, 1.1, '#8a6a58');
    })},
  anemone: {n: 'Zawilec gajowy', latin: 'Anemone nemorosa', months: [4, 5], drift: [16, .5], gap: .55,
    at: e => e.name === 'leafy' || e.name === 'mixed' || e.wood && e.wet, spot: '#f4f4ee',
    d: 'Zakwita, zanim liście drzew zasłonią światło. Biały dywan w starym lesie rośnie powoli: kłącza przyrastają o kilka centymetrów rocznie.',
    draw: s => s.clump(4, .14, (p, k, a) => {
      const top = shift(p, sin(a) * .012, .14 * k, cos(a) * .012);
      s.stem(p, top, .0018, '#6a5a3c');
      s.ring(top, 6, .021, .012, .3, '#f3e9ee', '#ffffff', {turn: a});
      s.dome(top, .0055, '#e3c63a', 1);
      for (let i = 0; i < 3; i++) for (const e of [-.45, 0, .45]) s.petal(shift(p, 0, .09 * k, 0), a + i * TAU / 3 + e, .045, .014, .25, DARK, GREEN, .3);
    })},
  marigold: {n: 'Knieć błotna (kaczeniec)', latin: 'Caltha palustris', months: [4, 5], drift: [11, .42], gap: .75,
    at: e => e.wet && !e.field && !e.wood, spot: '#f6c70c',
    d: 'Rośnie w rowach i na mokrych łąkach. Liście i kwiaty lśnią, jakby były z wosku.',
    draw: s => s.clump(5, .15, (p, k, a) => {
      const top = shift(p, sin(a) * .04, .22 * k, cos(a) * .04);
      s.stem(p, top, .0036, GREEN);
      s.ring(top, 5, .022, .019, .42, '#e6a800', '#ffd21a', {turn: a, curl: -.3});
      s.dome(top, .007, '#d9a90c', 1);
      for (let i = 0; i < 3; i++) s.blade(shift(p, 0, .05 * k, 0), a + i * 2.1, .09, .09, .5, DARK, GREEN, .8);
    })},
  dandelion: {n: 'Mniszek lekarski', latin: 'Taraxacum officinale', months: [4, 5, 6], drift: [24, .5], gap: .8,
    at: e => e.grass && e.name !== 'marsh', spot: '#f5c60a',
    d: 'W maju żółkną od niego całe łąki. Jeden „kwiat” to około dwustu małych kwiatków; po przekwitnięciu zostaje dmuchawiec.',
    draw: s => {
      for (let i = 0; i < 8; i++) s.blade([0, .005, 0], i / 8 * TAU, .13, .026, .3, DARK, GREEN, .5);
      s.clump(3, .06, (p, k, a) => {
        const top = shift(p, sin(a) * .02, .13 * k, cos(a) * .02);
        s.stem(p, top, .0026, '#9a8a55');
        s.ring(top, 16, .02, .0042, .22, '#eaa806', '#ffd51f', {turn: a});
        s.ring(top, 12, .013, .004, .7, '#eaa806', '#ffcf14', {turn: a + .2});
      });
    }},
  lily: {n: 'Konwalia majowa', latin: 'Convallaria majalis', months: [5, 6], drift: [13, .34], gap: .6,
    at: e => e.wood && !e.wet, spot: '#f2f3ea',
    d: 'Pachnie mocno, ale jest trująca, razem z wodą, w której stała. Tworzy łany w suchszych lasach.',
    draw: s => s.clump(4, .13, (p, k, a) => {
      for (const e of [-.5, .6]) s.blade(p, a + e, .2 * k, .055, 1.15, DARK, '#4f8036', .7);
      const on = t => shift(p, sin(a + 2) * .06 * t * t, .19 * k * t, cos(a + 2) * .06 * t * t);
      for (let i = 0; i < 4; i++) s.stem(on(i / 4), on((i + 1) / 4), .0014, '#7fa05a');
      for (let i = 4; i < 10; i++) s.bell(shift(on(i / 10), sin(a + 2) * .009, -.002, cos(a + 2) * .009), [sin(a + 2) * .3, -1, cos(a + 2) * .3], .0075, .002, .0046, '#f6f6ee', '#ffffff');
    })},
  poppy: {n: 'Mak polny', latin: 'Papaver rhoeas', months: [5, 6, 7], drift: [21, .2], gap: .75,
    at: e => e.tall > .4 && ['wheat', 'spring', 'fallow', 'rough'].includes(e.name) && !e.wet, spot: '#d8230f',
    d: 'Chwast zbóż i nasypów. Kwiat żyje dzień lub dwa. Nasiona potrafią przeleżeć w ziemi kilkadziesiąt lat i kiełkują po orce.',
    draw: s => s.clump(4, .2, (p, k, a) => {
      const top = shift(p, sin(a) * .05, .62 * k, cos(a) * .05);
      s.stem(p, top, .0026, '#6b7a40');
      s.ring(top, 4, .042, .046, .5, '#7a0d06', '#e8290f', {turn: a, curl: .25});
      s.dome(shift(top, 0, .004, 0), .009, '#23221a', 1.2);
      for (let i = 0; i < 5; i++) s.petal(shift(p, sin(a) * .01 * i, .07 * i * k, cos(a) * .01 * i), a + i * 2.3, .1, .022, .6, DARK, GREEN, .4);
    })},
  cornflower: {n: 'Chaber bławatek', latin: 'Centaurea cyanus', months: [6, 7, 8], drift: [23, .24], gap: .7,
    at: e => e.tall > .4 && ['wheat', 'winterbarley', 'spring', 'fallow'].includes(e.name), spot: '#2f55d8',
    d: 'Przyszedł na te ziemie razem ze zbożem. Brzeżne kwiatki służą tylko do wabienia owadów, nasiona dają te w środku.',
    draw: s => s.clump(4, .2, (p, k, a) => {
      const top = shift(p, sin(a) * .06, .78 * k, cos(a) * .06);
      s.stem(p, top, .0023, '#74876a');
      s.dome(shift(top, 0, -.013, 0), .008, '#5a6b3c', 1.8);
      for (let i = 0; i < 9; i++) s.bell(top, [sin(a + i * .698), .75, cos(a + i * .698)], .021, .0014, .0062, '#3b5fe0', '#2148e6', 4);
      s.ring(top, 7, .011, .003, .9, '#5a2f9a', '#7a3fc0', {turn: a});
      for (let i = 0; i < 6; i++) s.petal(shift(p, sin(a) * .01 * i, .1 * i * k, cos(a) * .01 * i), a + i * 2.2, .1, .007, .9, '#64795a', '#7e9272', .3);
    })},
  daisy: {n: 'Jastrun właściwy (margaretka)', latin: 'Leucanthemum vulgare', months: [6, 7, 8, 9], drift: [18, .32], gap: .85,
    at: e => e.grass && ['rough', 'meadow', 'fallow', 'orchard', 'ley'].includes(e.name), spot: '#f5f3ea',
    d: 'Kwiat przydroży i łąk koszonych dwa razy w roku. Znika tam, gdzie łąkę nawożą.',
    draw: s => s.clump(5, .19, (p, k, a) => {
      const top = shift(p, sin(a) * .04, .46 * k, cos(a) * .04);
      s.stem(p, top, .0024, GREEN);
      s.ring(top, 17, .025, .0072, .08, '#f1efe4', '#ffffff', {turn: a});
      s.dome(top, .0092, '#e9b511', .5);
      for (let i = 0; i < 4; i++) s.petal(shift(p, 0, .06 * i * k, 0), a + i * 2.2, .06, .012, .6, DARK, GREEN, .3);
    })},
  yarrow: {n: 'Krwawnik pospolity', latin: 'Achillea millefolium', months: [7, 8, 9, 10], drift: [19, .3], gap: .95,
    at: e => e.grass && !e.wet && ['rough', 'meadow', 'fallow', 'orchard', 'lawn', 'garden'].includes(e.name), spot: '#efece0',
    d: 'Wytrzymuje suszę i koszenie. Dawniej przykładano go na rany, stąd nazwa.',
    draw: s => s.clump(4, .16, (p, k, a) => {
      const top = shift(p, sin(a) * .03, .4 * k, cos(a) * .03);
      s.stem(p, top, .0026, '#7d8a58');
      for (let i = 0; i < 12; i++) { const r = .032 * Math.sqrt(i / 12), at = shift(top, sin(i * 2.4) * r, .012, cos(i * 2.4) * r); s.stem(shift(top, 0, -.03, 0), at, .0011, '#7d8a58'); s.dome(at, .0085, '#f3f0e4', .3); }
      for (let i = 0; i < 6; i++) s.blade(shift(p, 0, .05 * i * k, 0), a + i * 2.3, .1, .017, .7, DARK, '#5d7f45', .5);
    })},
  chicory: {n: 'Cykoria podróżnik', latin: 'Cichorium intybus', months: [7, 8, 9], drift: [15, .34], gap: 1.1,
    at: e => e.grass && e.trail < 7 && !e.wet, spot: '#7f9be8',
    d: 'Stoi przy samych drogach. Błękitne kwiaty otwierają się rano i zwykle zamykają przed południem.',
    draw: s => s.clump(3, .16, (p, k, a) => {
      const on = t => shift(p, sin(a) * .12 * t, .78 * k * t, cos(a) * .12 * t);
      s.stem(p, on(1), .0034, '#667a48');
      for (let i = 0; i < 6; i++) {
        const b = a + i * 2.4, c = on(.35 + i * .12), end = shift(c, sin(b) * .03, .02, cos(b) * .03);
        s.stem(c, end, .0018, '#667a48');
        if (i % 2 || i > 3) s.ring(end, 13, .02, .0058, .2, '#8fa8f0', '#6b8cec', {turn: b});
      }
      s.leaves(p, 5, .15, .035, .5, a, .7);
    })},
  tansy: {n: 'Wrotycz pospolity', latin: 'Tanacetum vulgare', months: [8, 9, 10], drift: [14, .26], gap: 1,
    at: e => e.name === 'rough' || e.name === 'fallow', spot: '#eab711',
    d: 'Żółte guziki na skarpach i nasypach kwitną do pierwszych przymrozków. Mocny zapach odstrasza owady.',
    draw: s => s.clump(4, .17, (p, k, a) => {
      const top = shift(p, sin(a) * .05, .82 * k, cos(a) * .05);
      s.stem(p, top, .0038, '#5d6b3a');
      for (let i = 0; i < 13; i++) { const r = .05 * Math.sqrt(i / 13), at = shift(top, sin(i * 2.4) * r, .03, cos(i * 2.4) * r); s.stem(shift(top, 0, -.04, 0), at, .0013, '#5d6b3a'); s.dome(at, .0088, '#f0bc10', .5); }
      for (let i = 0; i < 9; i++) for (const e of [-.3, 0, .3]) s.petal(shift(p, sin(a) * .005 * i, .085 * i * k, cos(a) * .005 * i), a + i * 2.4 + e, .13, .016, .55, DARK, GREEN, .4);
    })}
};

const vertex = `
  attribute vec3 tint; uniform float wind; varying vec3 vWorld, vNormal, vTint; varying float vLit;
  void main(){
    float snow = smoothstep(snowLine - 40., snowLine + 40., slot.y), size = slot.w * presence() * (1. - snow);
    vec3 p = turned(position); p.y -= dot(p.xz, look.yz);
    vWorld = slot.xyz + p * size;
    vWorld.xz += position.y * position.y * .16 * wind * vec2(sin(time * 2.3 + slot.x * .35 + position.x * 5.) + .4 * wind, cos(time * 1.9 + slot.z * .3));
    vNormal = turned(normal); vTint = tint; vLit = sunlit(slot.xyz);
    gl_Position = project(vWorld);
  }`;
const fragment = `
  varying vec3 vWorld, vNormal, vTint; varying float vLit;
  void main(){
    lens();
    vec3 n = normalize(vNormal);
    // Petals are thin: light also comes through them.
    float facing = dot(n, sunDir) * sign(-dot(n, vRel));
    vec3 color = vTint * (sunColor * (.32 + .5 * max(facing, 0.) + .3 * max(-facing, 0.)) * vLit * uncovered(vRel) + ambient());
    gl_FragColor = vec4(air(color, vWorld), 1.);
    #include <colorspace_fragment>
  }`;

// growth: createGrowth() in growth.js, which knows where they grow.
export function createFlowers(scene, terrain, shared, growth, nursery) {
  const layers = new Map(), {size} = growth.patches[Object.keys(FLOWERS)[0]];

  function layer(name) {
    const s = FLOWERS[name], near = new Shape(), far = new Shape();
    s.draw(near);
    const shape = near.done();
    shape.computeBoundingBox();
    // From a distance only specks of colour.
    const top = shape.boundingBox.max.y, wide = Math.max(.05, Math.min(.12, shape.boundingBox.max.x * .55));
    for (let i = 0; i < 3; i++) far.ring([sin(i * 2.1) * wide * .8, top * (.72 + .1 * i), cos(i * 2.1) * wide * .8], 3, wide * .5, wide * .5, .5, s.spot, s.spot, {turn: i});
    const level = (geometry, range, soft) => ({geometry, from: range[0], to: range[3], material: material(shared, {range, soft, vertex, fragment, side: T.DoubleSide})});
    return createPatches(scene, terrain, {size, name, nursery, margin: 2, levels: [level(shape, [0, 0, 22, 32], 0), level(far.done(), [22, 32, 70, 130], 30)]});
  }

  let blooming = [];
  return {
    // Only what is in bloom this month is planted.
    season(month) {
      blooming = Object.keys(FLOWERS).filter(k => FLOWERS[k].months.includes(month));
      for (const l of layers.values()) l.clear();
      for (const k of blooming) if (!layers.has(k)) layers.set(k, layer(k));
    },
    get blooming() { return blooming; },
    update(points, eye, reach, until, speed) { let missing = 0; for (const k of blooming) if (layers.get(k)(points, eye, reach, until, speed)) missing++; return missing; },
    // The kind of flower next to (x, n), if any.
    near(x, n, within) {
      let best = null;
      for (const k of blooming) {
        const kind = growth.kinds[k], I = Math.floor(x / kind.gap), J = Math.floor(n / kind.gap);
        for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) {
          const p = growth.flower(kind, i, j), d = p && hypot(p.x - x, p.n - n);
          if (p && d < within && (!best || d < best.d)) best = {kind: k, d, ...p};
        }
      }
      return best;
    }
  };
}
