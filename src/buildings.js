// Every building of the map, with the eaves, the ridge and the colour of its roof as measured from the air (pipeline/buildings.py).
import * as T from 'three';
import {createPatches, material} from './patches.js';
import {bytes} from './geo.js';

// Kind of a chimney among the buildings, measured on its roof.
const STACK = 5;
// Each vertex: place = (across, level, along) on the unit house, kind = part and wall axis.
// Parts: 0 wall, 1 roof (its side in place of the axis), 2 chimney, 3 the triangle at the end: wall under a gable, roof where it is hipped.
function house() {
  const place = [], kind = [];
  const tri = (part, axis, ...pts) => pts.forEach(p => { place.push(...p); kind.push(part, axis); });
  const quad = (part, axis, a, b, c, d) => tri(part, axis, a, b, c, a, c, d);
  for (const s of [1, -1]) {
    quad(0, 1, [s, 0, s], [s, 0, -s], [s, 1, -s], [s, 1, s]);
    quad(0, 0, [-s, 0, s], [s, 0, s], [s, 1, s], [-s, 1, s]);
    tri(3, 0, [-s, 1, s], [s, 1, s], [0, 2, s]);
    quad(1, s, [s, 1, s], [s, 1, -s], [0, 2, -s], [0, 2, s]);
    quad(2, 0, [-s, 0, s], [s, 0, s], [s, 1, s], [-s, 1, s]);
    quad(2, 1, [s, 0, s], [s, 0, -s], [s, 1, -s], [s, 1, s]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(place, 3));
  g.setAttribute('kind', new T.Float32BufferAttribute(kind, 2));
  return g;
}

const vertex = `
  // door: number of its wall (-1: none), place along the wall, its sill below the eaves, half its width (the fraction)
  // and the height of a storey in centimetres.
  // roof: height of the ridge above the eaves, 1 if hipped (2 more where its chimneys are known), colour, 1 for a lean-to: its ridge is over the right wall.
  attribute vec2 kind; attribute vec4 door, roof;
  varying vec3 vWorld, vRoof; varying vec2 vFace; varying float vPart, vType, vSeed, vLit, vSpan, vRows; varying vec3 vFoot; varying vec4 vDoor; varying float vRow;
  // more: height of the ground at the four corners above slot.y.
  float footing(float x, float z){ return mix(mix(more.z, more.w, x), mix(more.x, more.y, x), z); }
  void main(){
    float type = mod(floor(look.w), 8.), part = kind.x, wall = slot.w, hw = look.y * .5, hl = look.z * .5;
    float ridge = roof.x, lean = roof.w, pitch = ridge / hw / (1. + lean), over = ridge < .2 ? .12 : min(hw * .25, .45), hipped = mod(roof.y, 2.), hip = hipped * min(hw, hl);
    vec3 p = position, q;
    vRow = floor(door.w) / 100.;
    bool slope = part > .5 && part < 1.5 && lean * kind.y < .5 || part > 2.5 && hipped > .5;
    vDoor = vec4(door.yz, fract(door.w), part < .5 && abs(door.x - (kind.y > .5 ? step(p.x, 0.) : 2. + step(p.z, 0.))) < .5 ? 1. : 0.);
    if (!slope && abs(part - 2.) > .5) {
      q = vec3((p.x + lean * max(p.y - 1., 0.)) * hw, min(p.y, 1.) * wall + max(p.y - 1., 0.) * ridge, p.z * hl);
      vFace = vec2(mix(q.x, q.z, kind.y), wall - q.y);
      vSpan = mix(hw, hl, kind.y);
      float sx = step(0., p.x), sz = step(0., p.z);
      // Ground at both ends of this wall and the height of its eaves.
      vFoot = kind.y < .5 ? vec3(footing(0., sz), footing(1., sz), wall) : vec3(footing(sx, 0.), footing(sx, 1.), wall);
    } else if (slope) {
      q = p.y < 1.5 ? vec3(p.x * (hw + over), wall - over * pitch + .15, p.z * (hl + over)) : vec3(lean * (hw + over), wall + ridge + lean * over * pitch + .15, p.z * (hl + over * (1. - hipped) - hip));
      vFace = part > 2.5 ? vec2(q.x, (hl - abs(q.z)) * sqrt(1. + pitch * pitch)) : vec2(q.z, abs(q.x - lean * hw) * sqrt(1. + pitch * pitch));
      vSpan = hl;
    } else {
      float has = step(3.5, hl) * step(type, .5) * step(.8, ridge) * (1. - lean) * step(roof.y, 1.5);
      q = vec3(hw * .25 + p.x * .3, wall + p.y * (ridge + .7) * has, hl * .35 + p.z * .42);
      vFace = q.xy; vSpan = 1.;
    }
    vRows = floor(look.w / 8.) * vRow;
    vec3 at = slot.xyz + turned(q * vec3(1., presence(), 1.));
    vWorld = at; vPart = slope ? 1. : abs(part - 2.) < .5 ? 2. : 0.; vRoof = pow(vec3(floor(roof.z / 65536.), mod(floor(roof.z / 256.), 256.), mod(roof.z, 256.)) / 255., vec3(2.2)); vType = type; vSeed = fract(look.w); vLit = sunlit(slot.xyz);
    gl_Position = project(at);
  }`;

const fragment = `
  varying vec3 vWorld, vRoof; varying vec2 vFace; varying float vPart, vType, vSeed, vLit, vSpan, vRows; varying vec3 vFoot; varying vec4 vDoor; varying float vRow;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float band(float x, float half_, float w){ return 1. - smoothstep(half_ - w, half_ + w, abs(x)); }
  void main(){
    vec3 n = normalize(cross(dFdx(vRel), dFdy(vRel)));
    vec4 g = texture2D(grain, vFace / 7. + vSeed);
    float barn = step(.5, vType) * step(vType, 1.5), shed = step(3.5, vType) * step(vType, 4.5), stack = step(4.5, vType), block = step(1.5, vType) * step(vType, 2.5), church = step(2.5, vType) * step(vType, 3.5);
    // Pixel size in metres, taken before the pattern repeats.
    vec2 px = fwidth(vFace);
    bool roof = abs(vPart - 1.) < .5;
    vec3 base, glow = vec3(0.);
    if (roof) {
      // Courses of tiles on red and brown roofs.
      float tiles = smoothstep(1.35, 1.8, vRoof.r / (vRoof.g + .01)) * step(n.y, .97);
      base = vRoof * .52 * (.75 + .5 * g.b) * (1. - .35 * tiles * band(fract(vFace.y / .33) - .5, .09, px.y / .33));
      float snow = smoothstep(snowLine - 100., snowLine + 200., vWorld.y);
      base = mix(base, vec3(.55, .59, .66), snow * smoothstep(.15, .4, n.y + (g.r - .5) * .2));
    } else if (abs(vPart - 2.) < .5) {
      base = vec3(.2, .15, .13) * (.6 + g.a * .7);
    } else {
      float own = fract(vSeed * 7.3);
      vec3 plaster = own < .35 ? vec3(.6, .57, .5) : own < .55 ? vec3(.56, .47, .3) : own < .7 ? vec3(.5, .5, .48) : own < .82 ? vec3(.52, .36, .26) : own < .92 ? vec3(.4, .45, .36) : vec3(.62, .62, .6);
      // Bricks: most barns and churches here, some of the houses.
      vec2 course = vec2(vFace.x / .26 + .5 * mod(floor(vFace.y / .077), 2.), vFace.y / .077), w0 = fwidth(vec2(vFace.x / .26, vFace.y / .077));
      vec3 brick = vec3(.23, .075, .042) * (.7 + .5 * g.r + .35 * (hash(floor(course)) - .5) * exp(-w0.x * 2.));
      brick = mix(brick, vec3(.3, .27, .23), .7 * max(band(fract(course.x) - .5, -.46, 0.), max(0., 1. - w0.y * 1.6) * step(.43, abs(fract(course.y) - .5))));
      vec3 planks = mix(vec3(.12, .08, .05), vec3(.2, .15, .1), g.r) * (.7 + .5 * g.b) * (1. - .45 * band(fract(vFace.x / .16) - .5, .06, px.x / .16));
      float red = max(max(church, stack), step(vSeed, barn * .62 + (1. - barn - block - shed) * .2)), wooden = step(.62, vSeed) * shed;
      base = mix(mix(plaster * (.8 + .3 * g.r), brick, red), planks, wooden);
      // Windows in rows counted down from the eaves; a plinth below the last row.
      float below = vFace.y, count = floor((vSpan * 2. - .8) / 2.3 + .004), rows = vRow, high = church > .5 ? rows * .36 : min(1., rows / 2.6);
      vec2 cell = vec2(vFace.x / 2.3 + mod(count, 2.) * .5, below / rows), id = floor(cell);
      vec2 w = (fract(cell) - .5) * vec2(2.3, rows);
      float inside = step(1., count) * step(abs(id.x + .5 - mod(count, 2.) * .5) , count * .5) * step(0., below) * step(below, vRows);
      inside *= (1. - shed * step(vSpan, 4.)) * mix(1., step(.55, hash(id + floor(vSeed * 577.))), barn);
      // No window reaches into the hillside.
      float middle = (id.x + .5 - mod(count, 2.) * .5) * 2.3 / vSpan * .5 + .5, sill = vFoot.z - (id.y + .5) * rows - .78 * high;
      inside *= step(mix(vFoot.x, vFoot.y, middle) + abs(vFoot.y - vFoot.x) / vSpan * .35 + .3, sill);
      // None where the door is.
      float tall = min(2.1, vDoor.y - .2);
      if (vDoor.w > .5 && abs((id.x + .5 - mod(count, 2.) * .5) * 2.3 - vDoor.x) < vDoor.z + .8 && vDoor.y - (id.y + .5) * rows - .78 * high < tall + .2) inside = 0.;
      float stone = smoothstep(-.1, .1, below - vRows) * (1. - red);
      base = mix(base, vec3(.24, .23, .215) * (.5 + .7 * texture2D(grain, vFace / 13.).a), stone);
      float frame = band(w.x, .62, px.x) * band(w.y, .78 * high, px.y) * inside * (1. - stone), glass = band(w.x, .48, px.x) * band(w.y, .64 * high, px.y) * inside * (1. - stone);
      glass *= 1. - .8 * band(w.x, .04, px.x);
      base = mix(base, vec3(.62, .61, .58), frame);
      float on = step(barn > .5 ? .97 : church > .5 ? .8 : .6, hash(id + floor(vSeed * 991.)));
      base = mix(base, mix(vec3(.03, .04, .05), skyColor * .35, .5), glass);
      glow = vec3(1.5, .78, .28) * glass * on * smoothstep(.35, .9, night);
      if (vDoor.w > .5) {
        // Boards in a frame; a lit pane in the doors of blocks and public buildings.
        vec2 q = vec2(vFace.x - vDoor.x, vDoor.y - vFace.y); float wide = vDoor.z;
        float border = band(q.x, wide + .13, px.x) * step(0., q.y) * (1. - smoothstep(tall + .13 - px.y, tall + .13 + px.y, q.y)), leaf = band(q.x, wide, px.x) * step(0., q.y) * (1. - smoothstep(tall - px.y, tall + px.y, q.y));
        vec3 wood = mix(vec3(.16, .085, .04), vSeed < .33 ? vec3(.045, .085, .06) : vSeed < .66 ? vec3(.2, .11, .05) : vec3(.09, .06, .045), .75) * (.65 + .6 * g.r) * (1. - .5 * band(fract(q.x / .14) - .5, .06, px.x / .14));
        wood *= 1. - .6 * band(q.x, .012, px.x) * step(.7, wide);
        float pane = band(abs(q.x) - (wide > .7 ? wide * .5 : 0.), min(wide * .55, .26), px.x) * band(q.y - tall * .68, .3, px.y) * block, knob = 1. - smoothstep(.02, .035 + px.x, length(vec2(abs(q.x) - (wide > .7 ? .1 : wide - .1), q.y - 1.)));
        base = mix(base, vec3(.5, .47, .42) * (.8 + .3 * g.r), border);
        base = mix(base, mix(wood, vec3(.05, .06, .07), pane) + knob * .35, leaf);
        glow = mix(glow, vec3(1.3, .7, .28) * pane * smoothstep(.35, .9, night), border);
      }
    }
    float lit = max(dot(n, sunDir), 0.) * vLit * uncovered(vRel);
    vec3 color = base * (sunColor * lit + ambient() * (.5 + .4 * n.y)) + glow;
    gl_FragColor = vec4(air(color, vWorld), 1.);
    #include <colorspace_fragment>
  }`;

export async function createBuildings(scene, terrain, uniforms, road, base = 'data/') {
  const a = new Int32Array(await bytes(base + 'buildings.gz')), count = a.length / 9;
  const col = (c, k) => a[c * count + k], lists = new Map(), size = terrain.size;
  for (let k = 0; k < count; k++) {
    const key = `${Math.floor(col(0, k) / 10 / size)}_${Math.floor(col(1, k) / 10 / size)}`;
    if (!lists.has(key)) lists.set(key, []);
    lists.get(key).push(k);
  }
  // The parts of one building have the same walls.
  const first = new Int32Array(count);
  for (let k = 1; k < count; k++) first[k] = col(7, k) & 128 ? first[k - 1] : k;
  // The same houses by squares of 40 m, each in every square it reaches with a gap of up to 14 m.
  const CELL = 40, cells = new Map(), cell = (i, j) => i * 4096 + j;
  for (let k = 0; k < count; k++) {
    if ((col(7, k) & 7) === STACK) continue;
    const x = col(0, k) / 10, n = col(1, k) / 10, r = Math.hypot(col(2, k), col(3, k)) / 20 + 20;
    for (let i = Math.floor((x - r) / CELL); i <= (x + r) / CELL; i++) for (let j = Math.floor((n - r) / CELL); j <= (n + r) / CELL; j++) {
      const list = cells.get(cell(i, j));
      if (list) list.push(k); else cells.set(cell(i, j), [k]);
    }
  }
  const shared = {...uniforms, reach: {value: 1}}, doors = new Map();
  // How house k stands on its ground.
  function plan(k) {
    const x = col(0, k) / 10, n = col(1, k) / 10, w = col(2, k) / 10, l = col(3, k) / 10, turn = col(4, k) / 1000, c = Math.cos(turn), s = Math.sin(turn);
    const at = (u, v) => terrain.height(x + u * w / 2 * c - v * l / 2 * s, n + u * w / 2 * s + v * l / 2 * c);
    const corners = [at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)], [p, q, r, t] = corners, low = Math.min(...corners);
    // Ground bulging between the corners counts for all of them.
    const bulge = Math.max(0, at(0, -1) - (p + q) / 2, at(0, 1) - (r + t) / 2, at(-1, 0) - (p + r) / 2, at(1, 0) - (q + t) / 2);
    // The eaves stay above the uphill side; only very wide plans on steep slopes are cut into the hill.
    const high = Math.min(low + 9, Math.max(...corners) + bulge);
    const code = col(7, k), type = code & 7, eaves = Math.max(col(5, k) / 10, high + 1.9), h = eaves - high, floors = type === 3 ? 1 : Math.max(1, Math.round(h / 2.9));
    return {k, x, n, w, l, turn, c, s, corners, bulge, low, high, base: low - .5, eaves, rise: col(6, k) / 10, hip: (code >> 3 & 7) === 1, lean: (code >> 3 & 7) === 2, bare: code & 64, type, colour: col(8, k), seed: (first[k] * .618034) % 1 * .998, floors, storey: h / floors};
  }
  // Metres of the house (across, along) to the map, and the columns of windows of a wall `span` long.
  const spread = (p, u, v) => [p.x + u * p.c - v * p.s, p.n + u * p.s + v * p.c];
  const columns = span => { const count = Math.floor((span - .8) / 2.3 + .004); return Array.from({length: Math.max(0, count)}, (_, i) => (i + .5 - count / 2) * 2.3); };
  // Its walls: the way out and the length; f runs along them as it does in the shader.
  const WALLS = [[1, 0], [-1, 0], [0, -1], [0, 1]], onWall = (p, [a, b], f, out) => spread(p, a * (p.w / 2 + out) + (b ? f : 0), b * (p.l / 2 + out) - (a ? f : 0));
  // The door is where the road is near, the ground level and nothing stands in front; null for sheds.
  function doorOf(k) {
    if (doors.has(k)) return doors.get(k);
    const p = plan(k);
    let best = null;
    if (Math.min(p.w, p.l) >= 2.8) WALLS.forEach((wall, side) => {
      const [a, b] = wall, span = a ? p.l : p.w, yaw = Math.atan2(a * p.c - b * p.s, a * p.s + b * p.c);
      for (const f of columns(span).filter(f => Math.abs(f) < 3.6 && Math.abs(f) < span / 2 - .8).concat(0)) {
        const [x, n] = onWall(p, wall, f, .25), [far, away] = onWall(p, wall, f, 1.7), y = terrain.height(x, n), other = within(far, away, .1);
        const cost = Math.min(road(far, away), 40) + 8 * Math.abs(terrain.height(far, away) - y) + 4 * (p.high - y) + (other && other.k !== k ? 200 : 0) + (p.type === 3 ? a ? 300 : 0 : b ? 4 : 0) + Math.abs(f) * .8;
        if (!best || cost < best.cost) { const [x0, n0] = onWall(p, wall, f, 0); best = {k, side, f, x: x0, n: n0, y: y + .04, yaw, half: p.type && p.w > 4 ? .85 : .5, cost}; }
      }
    });
    if (terrain.fine(Math.floor(p.x / size), Math.floor(p.n / size))) doors.set(k, best);
    return best;
  }
  const layer = createPatches(scene, terrain, {size, margin: 20,
    levels: [{geometry: house(), from: 0, to: 9000, material: material(shared, {range: [0, 0, 6000, 9000], soft: 300,
      vertex, fragment, side: T.DoubleSide})}],
    fill(i, j) {
      const list = lists.get(`${i}_${j}`) || [], [slot, look, more, door, roof] = [0, 0, 0, 0, 0].map(() => new Float32Array(list.length * 4));
      list.forEach((k, m) => {
        const {x, n, w, l, turn, corners, bulge, base, eaves, rise, hip, lean, bare, colour, type, seed, floors, storey} = plan(k), d = doorOf(k);
        slot.set([x, base, -n, eaves - base], m * 4);
        more.set(corners.map(q => q + bulge - base), m * 4);
        look.set([turn, w, l, 8 * floors + type + seed], m * 4);
        door.set(d ? [d.side, d.f, eaves - d.y, d.half + Math.round(storey * 100)] : [-1, 0, 0, Math.round(storey * 100)], m * 4);
        roof.set([rise, hip + (bare ? 2 : 0), colour, lean], m * 4);
      });
      return {slot, look, more, door, roof, count: list.length};
    }});
  function within(x, n, gap) {
    for (const k of cells.get(cell(Math.floor(x / CELL), Math.floor(n / CELL))) || []) {
      const dx = x - col(0, k) / 10, dn = n - col(1, k) / 10, w = col(2, k) / 20 + gap, l = col(3, k) / 20 + gap;
      if (Math.abs(dx) > w + l || Math.abs(dn) > w + l) continue;
      const c = Math.cos(col(4, k) / 1000), s = Math.sin(col(4, k) / 1000), u = dx * c + dn * s, v = dn * c - dx * s;
      if (Math.abs(u) < w && Math.abs(v) < l) return {k, u, v, w, l, c, s};
    }
    return null;
  }
  return {
    update(points, eye, reach, budget) {
      shared.reach.value = Math.max(.6, reach);
      return layer(points, eye, Math.max(.6, reach), performance.now() + budget);
    },
    // Move a point standing inside a house out through the nearest wall.
    push(p, gap) {
      const hit = within(p.x, p.n, gap);
      if (hit) {
        let {u, v, w, l, c, s, k} = hit;
        if (w - Math.abs(u) < l - Math.abs(v)) u = Math.sign(u || 1) * w; else v = Math.sign(v || 1) * l;
        p.x = col(0, k) / 10 + u * c - v * s;
        p.n = col(1, k) / 10 + u * s + v * c;
      }
      return p;
    },
    // Top of the roof at (x, n) above sea level, 0 where there is no house.
    roof(x, n, gap = 0) {
      const hit = within(x, n, gap);
      if (!hit) return 0;
      const p = plan(hit.k), half = p.w / 2, slope = p.lean ? Math.min(1, (hit.u / half + 1) / 2) : Math.min(half - Math.abs(hit.u), p.hip ? p.l / 2 - Math.abs(hit.v) : half) / half;
      return p.eaves + p.rise * Math.max(0, slope) + .15;
    },
    at(x, n, gap) { const hit = within(x, n, gap); return hit ? {k: hit.k} : null; },
    // Is there a house around this point?
    inside(x, y, n, gap) {
      const hit = within(x, n, gap);
      return Boolean(hit) && y < (col(5, hit.k) + col(6, hit.k)) / 10 + 1;
    }
  };
}
