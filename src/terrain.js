// Streams the terrain: a 10 m overview everywhere, 2.5 m tiles near the camera, a coarse horizon around them.
import * as T from 'three';
import {bytes, unpackHeight} from './geo.js';
import {WET, createGround, flood} from './ground.js';
import {look} from './crops.js';
import {LIGHT, AIR, SOIL, PROJECT} from './shading.js';
import {PAVING} from './paving.js';
import {WATER, lakeGeometry, lakeMaterial} from './water.js';

const FAR = [[450, 1], [1100, 2], [2600, 4], [5600, 8], [Infinity, 16]];   // [distance, mesh step in cells]
const DETAIL = 2600, FORGET = 4600, DEEPEST = 14, TALL = 4;                // TALL: steps of the texture for one metre of trees
// Far away trees are not drawn one by one: from this mesh step on the ground itself rises to their tops.
const RAISED = 16;

const vertexShader = `
  ${PROJECT}
  uniform vec2 origin; uniform float size;
  varying vec3 vWorld; varying vec2 vUv;
  void main(){
    vWorld = position;
    vUv = (vec2(position.x, -position.z) - origin) / size;
    gl_Position = project(position);
  }`;

const fragmentShader = `
  ${LIGHT} ${AIR} ${SOIL} ${WATER.replace('reliefMap, slopes;', 'reliefMap;')} ${PAVING}
  uniform sampler2D relief, ground, tillage, trails, ways;
  uniform vec4 frame, lines; uniform vec3 film; uniform float trailsOn, trailsNear;
  varying vec3 vWorld; varying vec2 vUv;
  void main(){
    vec2 uv = vUv * frame.xy + frame.zw, lineUv = vUv * lines.xy + lines.zw;
    // g.a: 0 on grass, 1 on fields and bare ground, with colours of their own for every month.
    vec4 r = texture2D(relief, uv), g = texture2D(ground, uv);
    vec3 n = vec3(r.x * 2.008 - 1.004, 0., r.y * 2.008 - 1.004);
    n.y = sqrt(max(.02, 1. - dot(n, n)));
    n = normalize(n);
    vec3 p = vWorld;
    float d = distance(cameraPosition, p), canopy = r.b * ${(255 / TALL).toFixed(2)};
    vec2 ax = dFdx(vRel.xz), ay = dFdy(vRel.xz);
    vec4 wide = loose(grain, p.xz, ax, ay, 610., 0.), mid = loose(grain, p.xz, ax, ay, 47., .13), fine = loose(grain, p.xz, ax, ay, 6.1, .29);

    // Soil and plants.
    float grassy = 1. - g.a;
    vec3 base = g.rgb * (.45 + .3 * wide.r + .4 * mid.r + .4 * fine.b);
    if (grassy > .01) base = mix(base, meadow(grown(base, sward(p, n, ax, ay, wide, mid)), p.y), grassy);
    vec4 close = texture2D(grain, p.xz / .83);
    // Rows of plants, furrows, wheel tracks; streaks along them where the drill or the sprayer has missed a little.
    vec4 till = texture2D(tillage, uv);
    float tilled = step(.004, till.g) * smoothstep(.75, 1., g.a), ridge = 0.;
    vec2 across = vec2(0.);
    if (tilled > 0.) {
      float a = till.r * 3.1293; across = vec2(sin(a), cos(a));              // x east, z south; the row runs along (cos, -sin)
      float s = dot(p.xz, across), l = dot(p.xz, vec2(across.y, -across.x)), w = length(vec2(dot(ax, across), dot(ay, across)));
      float gap = till.g * 7.0, soil = 1. - till.b;
      base *= 1. + tilled * .22 * (textureGrad(grain, vec2(l / 190., s / 9.), vec2(dot(ax, vec2(across.y, -across.x)) / 190., dot(ax, across) / 9.), vec2(dot(ay, vec2(across.y, -across.x)) / 190., dot(ay, across) / 9.)).r - .5);
      ridge = cos(s / gap * 6.2832) * exp(-pow(w / gap * 2.6, 2.)) * tilled;
      base = mix(base, mix(vec3(.112, .083, .057) * (.5 + .6 * close.b + .4 * fine.b), base * 1.25, smoothstep(-.35, .45, ridge)), soil * smoothstep(0., .35, abs(ridge)) * tilled);
      // A pair of tracks every 24 m.
      float t = abs(abs(mod(s, 24.) - 12.) - .95), track = smoothstep(.24 + w, .24, t) * min(1., .5 / max(w, .25)) * till.a * tilled;
      base = mix(base, vec3(.1, .08, .055) * (.6 + .5 * fine.b), track * .75);
    }
    base *= mix(1., .55 + .55 * close.b + .35 * close.a, exp(-d / 22.)) * mix(1., .62, grassy * exp(-d / 26.));
    // Under the trees close by: litter and moss; from afar the woods keep the colour of their tops.
    float under = smoothstep(2.5, 7., canopy);
    base = mix(base, mix(vec3(.05, .062, .026), vec3(.1, .072, .045), smoothstep(.35, .65, fine.r + mid.b * .3)) * (.45 + 1. * fine.b), under * smoothstep(1500., 500., d));

    // brim: depth of the full lake, depth: what is left of it, full: is there any water left.
    float brim = r.a * r.a * ${DEEPEST.toFixed(1)}, wet = smoothstep(.0, .04, r.a), depth = max(brim - gone.x, 0.), full = gone.x > 0. ? smoothstep(0., .3, depth) : 1.;
    vec2 clod = (loose(slopes, p.xz, ax, ay, 47., .13).zw - .5) * .5 + (loose(slopes, p.xz, ax, ay, 6.1, .29).zw - .5) * .55 * mix(.3, 1., exp(-d / 250.));
    vec3 nr = rough(n, vec3(clod.x, 0., clod.y));
    float snow = smoothstep(snowLine - 120., snowLine + 160., p.y + (mid.r - .5) * 260. + (fine.r - .5) * 90. + ridge * 30.);
    base = mix(base, vec3(.55, .59, .66) * (.93 + .12 * mid.b), snow * (1. - .35 * under));
    vec3 nn = normalize(mix(nr, n, snow * .6));

    // Roads and water: see GROUND in lines.js.
    vec4 way = texture2D(ways, lineUv);
    float road = max(way.r, way.g), stream = way.b * (1. - road);
    if (road > .01) {
      // Red asphalt, green paving stones, both gravel; with blue: concrete slabs and tracks of bare earth.
      float loose = min(way.r, way.g) / road, hard = max(way.r - way.g, 0.) / road, stones = max(way.g - way.r, 0.) / road, blue = min(1., way.b / road);
      vec3 grit = vec3(.24, .205, .155) * (.45 + .4 * fine.b + .5 * close.a), earth = vec3(.17, .13, .088) * (.5 + .4 * fine.b + .5 * close.b);
      vec3 top = grit;
      if (blue < .5) top = mix(mix(vec3(.2, .188, .17) * (.75 + .3 * fine.b + .3 * close.b) * (1. - .45 * (d < 60. && stones > .5 ? joint(vRel.xz, d) : 0.)), vec3(.085, .087, .09) * (.8 + .25 * mid.r + .25 * close.b), hard), grit, loose);
      vec3 a = along(vRel.xz, blue > .5 && loose > .5 ? 1. : 0.);
      if (blue >= .5) {
        // Two ruts with grass between them.
        float rut = smoothstep(.62, .3, abs(abs(a.y) - .82)), green = 1. - rut;
        top = loose > .5 ? mix(mix(earth, base * .9 + .01, .35), mix(earth * .9, base, green * .85), a.z * smoothstep(80., 45., d)) : vec3(.29, .28, .255) * (.72 + .3 * fine.b + .2 * close.b);
        // Slabs of 1.5 x 3 m laid in two lanes.
        if (loose <= .5 && a.z > 0. && d < 90.) { vec2 k = abs(fract(vec2(a.x / 1., a.y / 1.5)) - .5); vec2 w = fwidth(vec2(a.x / 1., a.y / 1.5)); top *= 1. - .5 * max(smoothstep(.47 - w.x, .5, k.x), smoothstep(.485 - w.y, .5, k.y)) * smoothstep(90., 40., d); }
      } else if (hard > .5 && a.z > 0. && d < 260.) {
        // The middle line of wider roads, broken.
        float w = fwidth(a.y), half_ = pavingHalf(vRel.xz);
        float line = smoothstep(.07 + w, .07, abs(a.y)) * min(1., .1 / max(w, .02)) * step(2.7, half_) * step(fract(a.x / 6.), .34);
        top = mix(top, vec3(.5), line * .8 * smoothstep(260., 160., d));
      }
      float cover = mix(smoothstep(.3, .7, road), road, smoothstep(250., 900., d));
      base = mix(base, top, cover * (1. - snow * mix(.35, .8, max(loose, blue))));
      nn = normalize(mix(nn, n, cover * .8));
    }
    // Wet mud under a stream close by; from afar the painted line is the water.
    vec3 running = mix(base * .45, vec3(.045, .07, .075), smoothstep(450., 800., d));
    // Without water a bed of mud is left.
    running = mix(running, vec3(.13, .105, .07) * (.6 + .6 * fine.b), gone.y);
    base = mix(base, running, stream * .85 * (1. - snow));
    if (wet > 0.) {
      vec2 dance = vec2(texture2D(grain, p.xz / 7.3 + time * .013).g, texture2D(grain, p.zx / 6.1 - time * .017).g);
      float below = inLake.x > 0. ? max(inLake.x - p.y, 0.) : brim;
      vec3 silt = mix(vec3(.12, .1, .066), film, .5 * smoothstep(.3, .62, mid.r * .5 + fine.a * .3 + fine.b * .25)) * (.6 + .35 * fine.b + .3 * mid.r + .18 * close.b);
      base = mix(base, silt, wet);
      float web = smoothstep(1.2, 1.75, dance.x + dance.y);
      if (inLake.x > 0.) base *= 1. + 1.4 * exp(-below * .3) * web;
      else base *= mix(vec3(1.), exp(-depth * vec3(1.1, .6, .8)) * (1. + web * exp(-depth) * full), wet);
      nn = normalize(mix(nn, vec3(0., 1., 0.), wet * .6));
    }
    float lit = sunlit(p) * uncovered(vRel) * smoothstep(-.02, .12, dot(n, sunDir));
    // Shadows of trees and houses; in the distance the woods are lit from above.
    if (sunDir.y > 0. && d < 3500.) lit *= mix(overhung(p), 1., max(smoothstep(2200., 3500., d), under * smoothstep(500., 1500., d)));
    vec3 color = base * (sunColor * max(dot(nn, sunDir), 0.) * lit + ambient() * (.4 + .6 * nn.y) * (1. - .4 * under * smoothstep(1500., 500., d)));
    // The painted line of a trail; close up only a trace of it is left.
    vec4 trail = texture2D(trails, lineUv);
    float drawn = smoothstep(60., 450., d), worn = smoothstep(.4, .66, texture2D(grain, p.xz / 3.1).a * .6 + texture2D(grain, p.xz / 9.).a * .4);
    // trailsNear: 0 the colour fades from afar, 1 only a few steps away, 2 never.
    float shown = max(drawn, (trailsNear > 1.5 ? 1. : trailsNear * smoothstep(5., 25., d)) * (.15 + .7 * worn)) * trailsOn;
    color = mix(color, trail.rgb * mix(.45, 1., drawn) * (sunColor * .7 * mix(max(dot(n, sunDir), 0.) * lit, 1., shown) + skyColor * .8 + .04 * (1. - .8 * night)), mix(smoothstep(.84, 1., trail.a), trail.a, drawn) * shown);

    if (wet > 0. && d > 450. && inLake.x <= 0.) {
      vec4 w = lake(p, 4.);
      color = mix(color, w.rgb + color * (1. - w.a), wet * smoothstep(450., 800., d) * full);
    }
    gl_FragColor = vec4(air(color, p), 1.);
    #include <colorspace_fragment>
  }`;

function dataTexture(data, w, h, sharp) {
  const t = new T.DataTexture(data, w, h);
  t.minFilter = sharp ? T.NearestFilter : T.LinearMipmapLinearFilter;
  t.magFilter = sharp ? T.NearestFilter : T.LinearFilter;
  t.generateMipmaps = !sharp;
  if (!sharp) t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Slopes, canopy and depth of water.
function shape({height, kind, more, level}, w, h, cell, field) {
  const relief = new Uint8Array(w * h * 4);
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k += 4) {
      const at = j * w + i, west = at - (i ? 1 : 0), east = at + (i < w - 1 ? 1 : 0), south = at - (j ? w : 0), north = at + (j < h - 1 ? w : 0);
      const dx = (height[east] - height[west]) / (east - west) / cell, dn = (height[north] - height[south]) / ((north - south) / w) / cell;
      const len = Math.sqrt(dx * dx + dn * dn + 1), wet = kind[at] >= WET;
      relief[k] = 127.5 - dx / len * 127;
      relief[k + 1] = 127.5 + dn / len * 127;
      relief[k + 2] = wet || field[kind[at]] ? 0 : Math.min(255, more[at] * TALL);
      relief[k + 3] = wet ? 255 * Math.sqrt(Math.min(1, (level[at] - height[at]) / DEEPEST)) : 0;
    }
  }
  return dataTexture(relief, w, h);
}
// What the month makes of every kind: colour of the ground, and how it is tilled. In the fens the soil is darker.
const FEN = 16, SHORE = [.085, .11, .045, 0];
function palette(kinds, month) {
  return Array.from({length: 256}, (_, k) => {
    const l = kinds[k] ? look(kinds[k], month) : null, c = l ? [...l.colour, l.grass ? 0 : 1] : SHORE;
    return {c: c.map(v => v * 255), till: l && l.gap ? [Math.max(1, l.gap / 7 * 255), l.cover * 255, l.tracks * 255] : [0, 255, 0], bare: l && !l.grass ? 1 - l.cover : 0};
  });
}
function paintGround({kind, more, height}, colours, out, till) {
  for (let k = 0, m = 0; k < kind.length; k++, m += 4) {
    const {c, till: t, bare} = colours[kind[k]], dark = bare && height[k] < FEN ? 1 - .42 * bare * Math.min(1, (FEN - height[k]) / 4) : 1;
    out[m] = c[0] * dark; out[m + 1] = c[1] * dark; out[m + 2] = c[2] * dark; out[m + 3] = c[3];
    till[m] = more[k]; till[m + 1] = t[0]; till[m + 2] = t[1]; till[m + 3] = t[2];
  }
}

export async function createTerrain(scene, uniforms, painter, base = 'data/') {
  const meta = await (await fetch(base + 'meta.json')).json();
  const {cell, chunk, nx, ny, coarse, kinds} = meta;
  const size = chunk * cell, width = nx * size, depth = ny * size, side = chunk + 3;
  const bw = nx * chunk / coarse + 1, bh = ny * chunk / coarse + 1;
  const [bHeight, bCover, tops] = await Promise.all(['base.h.gz', 'base.c.gz', 'tops.gz'].map(f => bytes(base + f)));
  const planes = (buffer, n) => ({kind: new Uint8Array(buffer, 0, n), more: new Uint8Array(buffer, n, n)});
  const overview = {height: unpackHeight(bHeight, bw), ...planes(bCover, bw * bh), w: bw, h: bh};
  const land = createGround(meta, overview), {tiles, height, level, ground, field} = land, loading = new Set();
  overview.level = flood(overview.height, overview.kind, bw);
  let far = 1, colours = palette(kinds, 7);

  // Trees and houses that throw shadows.
  const tw = nx * chunk / 2, th = ny * chunk / 2, high = new T.DataTexture(new Uint8Array(tops), tw, th, T.RedFormat);
  high.minFilter = high.magFilter = T.LinearFilter;
  high.unpackAlignment = 1;
  high.needsUpdate = true;
  uniforms.tops.value = high;

  // ---- meshes ----
  const indices = new Map();
  function index(n) {
    if (!indices.has(n)) {
      const s = n + 3, a = new Uint32Array((s - 1) ** 2 * 6);
      for (let r = 0, t = 0; r < s - 1; r++) {
        for (let c = 0; c < s - 1; c++, t += 6) {
          const k = r * s + c;
          // Alternate the diagonal: ridges do not turn into saw teeth.
          a.set((r + c) & 1 ? [k, k + 1, k + s, k + 1, k + s + 1, k + s] : [k, k + 1, k + s + 1, k, k + s + 1, k + s], t);
        }
      }
      indices.set(n, new T.BufferAttribute(a, 1));
    }
    return indices.get(n);
  }
  // n x n cells from (x, n0); at(u, v): the height of a node.
  function geometry(x, n0, n, spacing, skirt, at) {
    const s = n + 3, position = new Float32Array(s * s * 3);
    let lo = Infinity, hi = -Infinity;
    for (let r = 0, k = 0; r < s; r++) {
      const v = Math.max(0, Math.min(n, r - 1));
      for (let i = 0; i < s; i++, k += 3) {
        // The outer ring hangs under the edge and hides cracks between levels.
        const u = Math.max(0, Math.min(n, i - 1)), h = at(u, v);
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        position[k] = x + u * spacing;
        position[k + 1] = h - (i === 0 || r === 0 || i === s - 1 || r === s - 1 ? skirt : 0);
        position[k + 2] = -(n0 + v * spacing);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(position, 3));
    g.setIndex(index(n));
    const half = n * spacing / 2;
    g.boundingSphere = new T.Sphere(new T.Vector3(x + half, (lo + hi) / 2, -(n0 + half)), Math.hypot(half, half, (hi - lo) / 2 + skirt));
    return g;
  }
  const wooded = Uint8Array.from({length: 256}, (_, k) => ['leafy', 'conifer', 'mixed'].includes(kinds[k]) ? 1 : 0);
  function sheet(c, step) {
    const tile = tiles[c.j * nx + c.i], q = step / coarse, spacing = step * cell;
    const node = (u, v) => { const k = (c.j * chunk / coarse + v * q) * bw + c.i * chunk / coarse + u * q; return overview.height[k] + (step >= RAISED && wooded[overview.kind[k]] ? overview.more[k] * .8 : 0); };
    return geometry(c.x, c.n, chunk / step, spacing, step >= RAISED ? 30 : 2 + spacing * .4, q >= 1 ? node : tile ? (u, v) => tile.height[(v * step + 1) * side + u * step + 1] : (u, v) => height(c.x + u * spacing, c.n + v * spacing));
  }

  // The colours of a piece of ground, painted anew when the month changes.
  function dressed(t, w, h, spacing) {
    const out = new Uint8Array(w * h * 4), till = new Uint8Array(w * h * 4);
    paintGround(t, colours, out, till);
    return {relief: shape(t, w, h, spacing, field), ground: dataTexture(out, w, h), tillage: dataTexture(till, w, h, true)};
  }
  const whole = {...dressed(overview, bw, bh, coarse * cell), ...painter(0, 0, width, depth, 4096)};
  uniforms.extent.value.set(width, depth);
  // Relief with the forest on top, for the mirror images in the lakes.
  const crowns = new Uint16Array(bw * bh);
  for (let k = 0; k < crowns.length; k++) crowns[k] = T.DataUtils.toHalfFloat(overview.height[k] + (overview.kind[k] >= WET || field[overview.kind[k]] ? 0 : overview.more[k]));
  const heights = new T.DataTexture(crowns, bw, bh, T.RedFormat, T.HalfFloatType);
  heights.minFilter = heights.magFilter = T.LinearFilter;
  heights.unpackAlignment = 1;
  heights.needsUpdate = true;
  Object.assign(uniforms, {heights: {value: heights}, groundMap: {value: whole.ground}, reliefMap: {value: whole.relief}});
  const lakes = lakeMaterial(uniforms);
  const chunks = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const c = {i, j, x: i * size, n: j * size, step: 0, pixels: 0, look: 0, own: null, painted: null, lake: null};
      // The overview textures seen through this chunk's window.
      const scale = [size / (bw * coarse * cell), size / (bh * coarse * cell)];
      c.frame = new T.Vector4(...scale, (c.x / coarse / cell + .5) / bw, (c.n / coarse / cell + .5) / bh);
      c.lines = new T.Vector4(size / width, size / depth, c.x / width, c.n / depth);
      const material = new T.ShaderMaterial({vertexShader, fragmentShader, uniforms: {...uniforms,
        origin: {value: new T.Vector2(c.x, c.n)}, size: {value: size},
        relief: {value: whole.relief}, ground: {value: whole.ground}, tillage: {value: whole.tillage}, frame: {value: c.frame},
        trails: {value: whole.trails}, ways: {value: whole.ways}, lines: {value: c.lines}}});
      c.mesh = new T.Mesh(new T.BufferGeometry(), material);
      c.mesh.visible = false;
      c.mesh.matrixAutoUpdate = false;
      scene.add(c.mesh);
      chunks.push(c);
    }
  }
  const near = new T.Vector4(chunk / side, chunk / side, 1.5 / side, 1.5 / side), full = new T.Vector4(1, 1, 0, 0);

  async function load(c) {
    loading.add(c);
    try {
      const name = `${base}tiles/${c.i}_${c.j}`;
      const [h, cov] = await Promise.all([bytes(name + '.h.gz'), bytes(name + '.c.gz')]);
      const t = {x: c.x, n: c.n, height: unpackHeight(h, side), ...planes(cov, side * side)};
      t.level = flood(t.height, t.kind, side);
      land.add(c.i, c.j, t);
      api.arrived?.(c.i, c.j, t);
      const surface = t.level && lakeGeometry(t, chunk, cell);
      if (surface) {
        c.lake = new T.Mesh(surface, lakes);
        c.lake.renderOrder = 1;
        c.lake.matrixAutoUpdate = false;
        scene.add(c.lake);
      }
      c.fresh = true;
      api.grown = land.grown;
    } finally {
      loading.delete(c);
    }
  }

  // look: 0 the shared overview, 1 the chunk's own textures.
  function dress(c, own) {
    const u = c.mesh.material.uniforms;
    if (c.own) for (const t of Object.values(c.own)) t.dispose();
    c.own = own ? dressed(tiles[c.j * nx + c.i], side, side, cell) : null;
    for (const k of ['relief', 'ground', 'tillage']) u[k].value = (c.own || whole)[k];
    u.frame.value = own ? near : c.frame;
    c.look = own;
  }
  function paint(c, pixels) {
    const u = c.mesh.material.uniforms;
    c.painted?.trails.dispose();
    c.painted?.ways.dispose();
    c.painted = pixels ? painter(c.x, c.n, size, size, pixels) : null;
    u.trails.value = (c.painted || whole).trails;
    u.ways.value = (c.painted || whole).ways;
    u.lines.value = pixels ? full : c.lines;
    c.pixels = pixels;
  }

  // Call every frame with the points that matter (where you are, where you are going);
  // works for at most `budget` milliseconds.
  let busy = true;
  function update(points, above, budget) {
    const until = performance.now() + budget;
    const away = (x, n, s) => Math.min(...points.map(p => Math.hypot(Math.max(x - p.x, 0, p.x - x - s), Math.max(n - p.n, 0, p.n - n - s), Math.max(0, above - 250) * .6))) / far;
    for (const c of chunks) c.d = away(c.x, c.n, size);
    chunks.sort((a, b) => a.d - b.d);
    busy = false;
    for (const c of chunks) {
      const has = tiles[c.j * nx + c.i];
      if (c.lake) c.lake.visible = c.d < 1800;
      if (!has && c.d < DETAIL && !loading.has(c) && loading.size < 10 && !(c.rest > performance.now())) load(c).catch(error => { c.rest = performance.now() + 5000; console.error(error); });
      if (has && c.d > FORGET && !c.step) continue;
      const step = FAR.find(([d]) => c.d < d)[1], pixels = c.d < 90 ? 2048 : c.d < 450 ? 1024 : c.d < 1300 ? 512 : 0;
      const own = has && c.d < (c.own ? FORGET : DETAIL) ? 1 : 0;
      if (step === c.step && !c.fresh && pixels === c.pixels && own === c.look && !c.faded) continue;
      if (performance.now() > until) { busy = true; break; }
      if (step !== c.step || c.fresh) {
        c.mesh.geometry.dispose();
        c.mesh.geometry = sheet(c, step);
        c.mesh.visible = true;
      }
      c.step = step;
      c.fresh = false;
      if (own !== c.look) dress(c, own);
      else if (c.faded && c.own) recolour(c.own, has);
      c.faded = false;
      if (pixels !== c.pixels) paint(c, pixels);
    }
  }
  function recolour(textures, t) {
    paintGround(t, colours, textures.ground.image.data, textures.tillage.image.data);
    textures.ground.needsUpdate = textures.tillage.needsUpdate = true;
  }

  // Shadows of hills: sweep the 20 m grid away from the sun, carrying the shadow's edge along.
  const sw = (bw - 1) / 2 + 1, sh = (bh - 1) / 2 + 1, spacing = coarse * cell * 2, floor = new Float32Array(sw * sh);
  for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) floor[j * sw + i] = overview.height[j * 2 * bw + i * 2];
  const edge = new Float32Array(sw * sh), light = new Uint8Array(sw * sh);
  const shade = new T.DataTexture(light, sw, sh, T.RedFormat);
  shade.minFilter = shade.magFilter = T.LinearFilter;
  shade.unpackAlignment = 1;
  uniforms.shade.value = shade;
  function castShadows(sun) {
    const flat = Math.hypot(sun.x, sun.z) || 1e-6, sx = sun.x / flat, sn = -sun.z / flat, tan = sun.y / flat;
    const wide = Math.abs(sx) >= Math.abs(sn), major = wide ? sx : sn, minor = wide ? sn : sx;
    const length = wide ? sw : sh, across = wide ? sh : sw, a = wide ? 1 : sw, b = wide ? sw : 1;
    const dir = Math.sign(major), shift = minor / Math.abs(major), drop = spacing / Math.abs(major) * tan;
    for (let m = 0; m < length; m++) {
      const u = dir > 0 ? length - 1 - m : m;
      for (let v = 0; v < across; v++) {
        const k = u * a + v * b, q = v + shift, v0 = Math.floor(q), f = q - v0;
        let s = floor[k];
        if (m && v0 >= 0 && v0 + 1 < across) {
          const before = (u + dir) * a;
          s = Math.max(s, edge[before + v0 * b] * (1 - f) + edge[before + (v0 + 1) * b] * f - drop);
        }
        edge[k] = s;
        light[k] = 255 * (1 - T.MathUtils.smoothstep(s - floor[k], .4, 3));
      }
    }
    shade.needsUpdate = true;
  }

  // arrived(i, j, tile): called for every tile that has been loaded.
  const api = {deck: () => -Infinity, arrived: null,
    grown: 0, meta, width, depth, size, height, level, water: (x, n) => level(x, n) - uniforms.gone.value.x, overview, update, castShadows, chunks, field, number: land.number,
    // The fields and the woods as they are in this month (1-12).
    season(month) {
      colours = palette(kinds, month);
      recolour(whole, overview);
      for (const c of chunks) c.faded = true;
    },
    // Seen from inside a lake its surface hides all that is above.
    set sunk(on) { lakes.depthWrite = on; },
    // The highest of ground and water.
    top: (x, n) => Math.max(height(x, n), level(x, n)),
    ground, kind: (x, n) => { const k = ground(x, n); return k >= WET ? 'water' : kinds[k]; },
    // 0 in the shadow of a hill, 1 in the sun, at height y.
    light: (x, n, y) => 1 - T.MathUtils.smoothstep(edge[Math.min(sh - 1, Math.max(0, Math.round(n / spacing))) * sw + Math.min(sw - 1, Math.max(0, Math.round(x / spacing)))] - y, .4, 3),
    canopy: land.canopy, rows: land.rows, detail: land.detail, fine: (i, j) => Boolean(land.detail(i, j)),
    set reach(v) { far = v; },
    ready: () => !busy && !loading.size && chunks.every(c => c.step)};
  return api;
}
