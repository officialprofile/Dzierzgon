// What stands in the open: wind turbines, pylons and wires, chimneys, masts, water towers, crosses, shrines, bus stops, silos.
import * as T from 'three';
import {Solid, solidMaterial} from './solid.js';
import {ropeGeometry, ropeMaterial} from './ropes.js';
import {LIGHT, AIR, PROJECT} from './shading.js';
import {buildWeir, levels, readWeirs} from './weirs.js';

const {sin, cos, PI, hypot, max, min, round, floor, tan} = Math, TAU = PI * 2;
const IRON = [.1, .1, .105], STEEL = [.24, .25, .26], WHITE = [.55, .55, .53], RED = [.45, .04, .03], WOOD = [.17, .11, .065];
const STONE = [.2, .195, .185], GRANITE = [.27, .265, .255], BRONZE = [.07, .075, .06], ROOF = [.12, .07, .045], PLASTER = [.52, .5, .45], PINE = [.46, .35, .24], SLATE = [.1, .095, .105], CONCRETE = [.3, .295, .285], BRICK = [.24, .08, .045], WATER = [.05, .08, .09];
const SQUARE = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const SMALL = 1800, FAR = 26000, KEY = 32, PLANK = .3;

// ---- parts; at(x, y, z) puts a point of the object into the scene ----
// A box girder: place(u, v, t) gives its corners (u, v = -1 or 1) along the way t from 0 to 1.
function girder(s, place, panels, leg, brace, tint) {
  const q = (c, k) => place(...SQUARE[c % 4], k / panels), paint = k => typeof tint === 'function' ? tint(k / panels) : tint;
  for (let k = 0; k < panels; k++) for (let c = 0; c < 4; c++) {
    s.beam(q(c, k), q(c, k + 1), leg, leg, paint(k));
    s.beam(q(c + k % 2, k), q(c + 1 - k % 2, k + 1), brace, brace, paint(k));
    s.beam(q(c, k + 1), q(c + 1, k + 1), brace, brace, paint(k));
  }
}
function tube(s, at, y0, y1, r0, r1, n, tint, glass) {
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU, b = (k + 1) / n * TAU;
    s.quad(at(cos(b) * r0, y0, sin(b) * r0), at(cos(a) * r0, y0, sin(a) * r0), at(cos(a) * r1, y1, sin(a) * r1), at(cos(b) * r1, y1, sin(b) * r1), tint, glass);
  }
}
const box = (s, at, x, y, z, wide, tall, deep, tint, glass) => s.beam(at(x, y + tall / 2, z - deep / 2), at(x, y + tall / 2, z + deep / 2), wide, tall, tint, glass);
function gable(s, at, y, wide, deep, tall, tint) {
  const w = wide / 2, d = deep / 2, top = [at(0, y + tall, -d), at(0, y + tall, d)];
  s.quad(at(-w, y, -d), at(-w, y, d), top[1], top[0], tint);
  s.quad(at(w, y, d), at(w, y, -d), top[0], top[1], tint);
  s.quad(at(-w, y, d), at(w, y, d), top[1], top[1], tint);
  s.quad(at(w, y, -d), at(-w, y, -d), top[0], top[0], tint);
}
function pyramid(s, at, y, half, tall, tint) {
  for (let c = 0; c < 4; c++) { const [a, b] = [SQUARE[c], SQUARE[(c + 1) % 4]]; s.quad(at(b[0] * half, y, b[1] * half), at(a[0] * half, y, a[1] * half), at(0, y + tall, 0), at(0, y + tall, 0), tint); }
}
function boulder(s, at, wide, tall, deep, seed) {
  const ball = new T.IcosahedronGeometry(1, 1).attributes.position, p = [];
  for (let i = 0; i < ball.count; i++) { const [x, y, z] = [ball.getX(i), ball.getY(i), ball.getZ(i)], k = 1 + .12 * sin(x * 4 + seed) * cos(z * 5 + seed * 2) + .07 * sin(y * 5 + seed); p.push(at(x * wide * k, tall * .42 + y * tall * .58 * k, z * deep * k)); }
  for (let i = 0; i < p.length; i += 3) s.quad(p[i], p[i + 1], p[i + 2], p[i + 2], GRANITE);
}
const cross = (s, at, h, thick, tint, arms = [[.74, .5]]) => {
  s.beam(at(0, -.8, 0), at(0, h, 0), thick, thick, tint);
  for (const [y, wide] of arms) s.beam(at(-h * wide / 2, h * y, 0), at(h * wide / 2, h * y, 0), thick, thick, tint);
};

// ---- shapes: near by, and for some a plain one for far away ----
const SHAPE = {
  cross(s, at, h) { boulder(s, at, .45, .35, .4, h * 7); cross(s, at, h, .055 * h ** .8, h > 3.5 ? STEEL : WOOD); },
  shrine(s, at, h) {
    box(s, at, 0, -.5, 0, .62, 1.75, .55, BRICK);
    box(s, at, 0, 1.25, 0, .74, .85, .62, PLASTER);
    box(s, at, 0, 1.38, .3, .44, .58, .06, [.05, .07, .13], .5);
    gable(s, at, 2.1, .98, .86, .42, ROOF);
    const top = (x, y, z) => at(x, y + 2.45, z);
    s.beam(top(0, 0, 0), top(0, max(.4, h - 2.3), 0), .04, .04, IRON);
    s.beam(top(-.13, .28, 0), top(.13, .28, 0), .035, .035, IRON);
  },
  stone(s, at, h) { box(s, at, 0, -.4, 0, 1.7, .6, 1.2, GRANITE); boulder(s, at, .75, h, .42, at(0, 0, 0)[0]); box(s, at, 0, h * .45, .3, .5, .36, .1, BRONZE); },
  mast(s, at, h) {
    const wide = max(.35, h * .042), slim = max(.2, h * .009), half = t => wide + (slim - wide) * min(1, t * 1.25), top = h * .92;
    girder(s, (u, v, t) => at(u * half(t), top * t - .5, v * half(t)), round(8 + h / 6), .07 + h * .002, .035 + h * .0009, h > 60 ? t => floor(t * 7) % 2 ? WHITE : RED : STEEL);
    s.beam(at(0, top, 0), at(0, h, 0), .1 + h * .002, .1 + h * .002, h > 60 ? RED : STEEL);
    box(s, at, 0, h, 0, .35, .35, .35, RED, 1);
    if (h < 15) return;
    for (let k = 0; k < 6; k++) { const a = k * TAU / 3 + (k > 2 ? .5 : 0), y = top * (k > 2 ? .84 : .95), r = half(y / top) + .35; box(s, at, cos(a) * r, y - 1, sin(a) * r, .32, 2, .2, WHITE); }
  },
  chimney(s, at, h) {
    const r = .5 + h * .022, tint = h > 40 ? PLASTER : h > 12 ? BRICK : STEEL;
    for (let k = 0; k < 6; k++) tube(s, at, k ? h * k / 6 : -2, h * (k + 1) / 6, r * (1.25 - k * .07), r * (1.18 - k * .07), 12, h > 40 && k > 2 ? k % 2 ? RED : WHITE : tint);
    tube(s, at, h, h, r * .83, 0, 12, IRON);
  },
  watertower(s, at, h) {
    const r = max(2.2, h * .12);
    tube(s, at, -2, h * .68, r * .82, r * .72, 14, BRICK);
    tube(s, at, h * .68, h * .72, r * .72, r * 1.12, 14, PLASTER);
    tube(s, at, h * .72, h * .9, r * 1.12, r * 1.12, 14, PLASTER);
    tube(s, at, h * .9, h, r * 1.25, .1, 14, ROOF);
    for (let k = 0; k < 7; k++) { const a = k / 7 * TAU; box(s, at, cos(a) * r * 1.1, h * .78, sin(a) * r * 1.1, .7, 1, .7, IRON, .5); }
  },
  // Tubular steel, the cabin on top; blades turn by themselves (see rotors below).
  turbine(s, at, h) {
    tube(s, at, -1, 0.3, 4.2, 4.2, 20, CONCRETE);
    for (let k = 0; k < 6; k++) tube(s, at, h * k / 6, h * (k + 1) / 6, 2.15 - k * .17, 1.98 - k * .17, 20, WHITE);
    box(s, at, 0, h - .4, -1.6, 3.6, 3.7, 10.5, WHITE);
    box(s, at, 0, .3, 2.1, 1, 2.2, .3, STEEL);
  },
  pylon(s, at, h) {
    if (h > 18) {
      const half = t => h * (.075 - .055 * min(1, t * 1.35));
      girder(s, (u, v, t) => at(u * half(t), h * t - .4, v * half(t)), 9, .16, .08, STEEL);
      for (const [y, w] of ARMS) s.beam(at(-w * h, y * h, 0), at(w * h, y * h, 0), .16, .28, STEEL);
      return;
    }
    // Two joined concrete posts, or one, with a crossarm.
    tube(s, at, -1, h, .17, .12, 7, CONCRETE);
    s.beam(at(-.95, h - .25, 0), at(.95, h - .25, 0), .09, .12, STEEL);
    for (const x of [-.9, 0, .9]) box(s, at, x, h - .2, 0, .07, .24, .07, BRICK);
  },
  fountain(s, at) { tube(s, at, -.3, .55, 2.6, 2.6, 18, CONCRETE); tube(s, at, .55, .55, 2.6, 2.3, 18, STONE); tube(s, at, .42, .42, 2.3, 0, 18, WATER, .7); tube(s, at, 0, 1.1, .3, .22, 10, STONE); tube(s, at, 1.1, 1.2, .9, .9, 14, STONE); },
  stop(s, at) {
    for (const x of [-1.5, 1.5]) for (const z of [-.6, .55]) s.beam(at(x, -.3, z), at(x, 2.35, z), .07, .07, STEEL);
    s.beam(at(0, 2.4, -.75), at(0, 2.4, .8), 3.4, .1, [.1, .15, .12]);
    s.quad(at(-1.5, .25, -.6), at(1.5, .25, -.6), at(1.5, 2.2, -.6), at(-1.5, 2.2, -.6), [.3, .36, .38], .6);
    s.quad(at(1.5, .25, -.6), at(1.5, .25, .4), at(1.5, 2.2, .4), at(1.5, 2.2, -.6), [.3, .36, .38], .6);
    s.beam(at(-1.2, .45, -.35), at(1.2, .45, -.35), .36, .06, WOOD);
    s.beam(at(2.4, -.3, .7), at(2.4, 2.7, .7), .06, .06, STEEL);
    box(s, at, 2.4, 2.3, .7, .5, .5, .05, [.05, .16, .42]);
  },
  silo(s, at, h) { const r = max(1.2, min(3.6, h * .22)); tube(s, at, -.5, h * .84, r, r, 16, STEEL.map(v => v * 1.5)); tube(s, at, h * .84, h, r * 1.03, .2, 16, STEEL); },
  hive(s, at) { for (let k = 0; k < 5; k++) { const p = (x, y, z) => at(x + (k - 2) * 1.3, y, z), tint = [[.5, .4, .08], [.12, .25, .4], [.45, .45, .4], [.3, .12, .05], [.14, .3, .14]][k]; box(s, p, 0, .2, 0, .5, .62, .5, tint); box(s, p, 0, .82, 0, .6, .08, .6, STEEL); box(s, p, 0, 0, 0, .4, .2, .4, WOOD); } }
};
const ARMS = [[.62, .16], [.76, .13], [.9, .1]];
const PLAIN = {
  mast(s, at, h) { tube(s, at, -3, h * .6, h * .03, h * .013, 4, STEEL); tube(s, at, h * .6, h, h * .013, h * .006, 4, h > 60 ? RED : STEEL); box(s, at, 0, h, 0, 1, 1, 1, RED, 1); },
  turbine(s, at, h) { tube(s, at, -3, h, 2.2, 1.15, 6, WHITE); box(s, at, 0, h - .4, -1.6, 3.6, 3.7, 10.5, WHITE); },
  watertower(s, at, h) { const r = max(2.2, h * .12); tube(s, at, -2, h * .7, r * .8, r * .72, 7, BRICK); tube(s, at, h * .7, h * .9, r * 1.12, r * 1.12, 7, PLASTER); tube(s, at, h * .9, h, r * 1.25, .1, 7, ROOF); }
};

// ---- blades of all turbines: one mesh; attribute spot: the hub, own: radius, phase, heading ----
const BLADE = [[.012, .034, .012], [.06, .03, .012], [.2, .062, .012], [.45, .042, .007], [.75, .026, .004], [1, .006, .002]];      // way along, chord, thickness, in shares of the radius
function rotors(list, uniforms) {
  const p = [], normal = [], tint = [], quad = (a, b, c, d, colour) => { const u = b.map((v, i) => v - a[i]), w = d.map((v, i) => v - a[i]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = hypot(...n) || 1; for (const q of [a, b, c, a, c, d]) { p.push(...q); normal.push(...n.map(v => v / l)); tint.push(...colour); } };
  for (let b = 0; b < 3; b++) {
    const t = b * TAU / 3, put = (r, x, z) => [x * cos(t) + r * sin(t), r * cos(t) - x * sin(t), z];
    for (let k = 1; k < BLADE.length; k++) {
      const [r0, c0, d0] = BLADE[k - 1], [r1, c1, d1] = BLADE[k], twist = r => .32 * (1 - r) ** 2, edge = (r, c, d, x, z) => { const a = twist(r), u = c * x, v = d * z; return put(r, u * cos(a) - v * sin(a), u * sin(a) + v * cos(a)); };
      const A = [[-.3, 0], [0, 1], [.7, 0], [0, -1]].map(([x, z]) => edge(r0, c0, d0, x, z)), B = [[-.3, 0], [0, 1], [.7, 0], [0, -1]].map(([x, z]) => edge(r1, c1, d1, x, z));
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(A[i], A[j], B[j], B[i], k === BLADE.length - 1 ? RED : WHITE); }
    }
  }
  const nose = (x, y, z) => [x, y, z];
  for (let i = 0; i < 10; i++) { const [a, b] = [i / 10 * TAU, (i + 1) / 10 * TAU], r = .026; quad(nose(cos(a) * r, sin(a) * r, -.02), nose(cos(b) * r, sin(b) * r, -.02), nose(cos(b) * r * .7, sin(b) * r * .7, .03), nose(cos(a) * r * .7, sin(a) * r * .7, .03), WHITE); quad(nose(cos(a) * r * .7, sin(a) * r * .7, .03), nose(cos(b) * r * .7, sin(b) * r * .7, .03), nose(0, 0, .045), nose(0, 0, .045), WHITE); }
  const g = new T.InstancedBufferGeometry(), put = (name, data, n) => g.setAttribute(name, new T.Float32BufferAttribute(data, n));
  put('position', p, 3); put('normal', normal, 3); put('tint', tint, 3);
  g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(list.flatMap(q => q.spot)), 3));
  g.setAttribute('own', new T.InstancedBufferAttribute(new Float32Array(list.flatMap((q, i) => [q.radius, i * 1.7 % TAU, q.turn, .85 + .3 * (i * .618 % 1)])), 4));
  const spin = {value: 0};
  const mesh = new T.Mesh(g, new T.ShaderMaterial({side: T.DoubleSide, uniforms: {...uniforms, spin}, vertexShader: `${LIGHT} ${PROJECT}
    attribute vec3 spot, tint; attribute vec4 own; uniform float spin; varying vec3 vWorld, vNormal, vTint;
    vec3 way(vec3 p){ float a = own.y - spin * own.w, c = cos(a), s = sin(a); p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c); c = cos(own.z); s = sin(own.z); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
    void main(){
      // From afar the blades are drawn a little wider, or they would flicker.
      vec3 q = position * own.x; float d = distance(cameraPosition, spot); q.z -= 4.6; q.z = -q.z;
      vWorld = spot + way(q) ; vNormal = way(normal * vec3(1., 1., -1.)); vTint = tint;
      gl_Position = project(vWorld);
    }`, fragmentShader: `${LIGHT} ${AIR} varying vec3 vRel, vWorld, vNormal, vTint;
    void main(){
      vec3 n = normalize(vNormal); n *= -sign(dot(n, vRel));
      vec3 color = vTint * (sunColor * max(dot(n, sunDir), 0.) * sunlit(vWorld) + ambient() * (.75 + .25 * n.y));
      gl_FragColor = vec4(air(color, vWorld), 1.);
      #include <colorspace_fragment>
    }`}));
  mesh.frustumCulled = mesh.matrixAutoUpdate = false;
  return {mesh, turn: v => { spin.value = v; }};
}
// The red lamps on top of what is tall; they blink together, as they do at night.
function lamps(spots, uniforms, pixel) {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(spots.flat()), 3));
  const mesh = new T.Mesh(g, new T.ShaderMaterial({transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: {...uniforms, pixel}, vertexShader: `${LIGHT} ${PROJECT}
    attribute vec3 spot; uniform float pixel; varying vec2 vAt; varying vec3 vWorld;
    void main(){
      vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      float d = distance(cameraPosition, spot), on = smoothstep(.45, .8, night) * smoothstep(-.1, .25, sin(time * 3.));
      vAt = position.xy; vWorld = spot + (right * position.x + up * position.y) * max(1.6, d * pixel * 3.2) * step(.01, on);
      gl_Position = project(vWorld);
    }`, fragmentShader: `${LIGHT} ${AIR} varying vec3 vRel, vWorld; varying vec2 vAt;
    void main(){
      float r = length(vAt), on = smoothstep(.45, .8, night) * smoothstep(-.1, .25, sin(time * 3.));
      float clear = 1. - clamp(length(air(vec3(0.), vWorld)) / (length(fogColor) + .0001), 0., 1.);
      gl_FragColor = vec4(vec3(1., .08, .03) * (smoothstep(1., 0., r) * .5 + smoothstep(.35, .1, r)) * on * clear, 1.);
    }`}));
  mesh.frustumCulled = mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 4;
  return mesh;
}

// list: see marks() in pipeline/marks.py; wires: [[kV, x, north, x, north, ...]], a point for every pole, in decimetres.
export function createLandmarks(scene, terrain, uniforms, list, wires) {
  const pixel = {value: .001}, groups = new Map(), posts = new Map(), piers = [], {size} = terrain, NARROW = {mast: .6, shrine: .5, stone: .9, chimney: 1, cross: .3, watertower: 2.6, turbine: 4.2, pylon: .25, silo: 1.9, fountain: 2.6};
  const post = (x, n, r) => { const key = `${floor(x / KEY)}_${floor(n / KEY)}`; if (!posts.has(key)) posts.set(key, []); posts.get(key).push([x, n, r]); };
  const TALL = {1: 9, 15: 11.5, 110: 27, 220: 38}, spans = new Map();
  // Every pole faces along its wires; the wires of a chunk are one mesh.
  for (const [kv, ...rest] of wires) {
    const at = [], h = TALL[kv];
    for (let i = 0; i < rest.length; i += 2) at.push([rest[i] / 10, rest[i + 1] / 10]);
    const turn = i => { const a = at[max(0, i - 1)], b = at[min(at.length - 1, i + 1)]; return Math.atan2(b[0] - a[0], b[1] - a[1]) ; };
    at.forEach((q, i) => { q.push(turn(i)); list.push({k: 'pylon', p: [q[0] * 10, q[1] * 10, null, h * 10], t: (PI - q[2]) * 1000}); });
    for (let i = 1; i < at.length; i++) {
      const key = `${floor(at[i][0] / size)}_${floor(at[i][1] / size)}`;
      if (!spans.has(key)) spans.set(key, {i: floor(at[i][0] / size), j: floor(at[i][1] / size), list: []});
      spans.get(key).list.push([at[i - 1], at[i], h]);
    }
  }
  const turning = [], lights = [];
  for (const m of list) {
    const l = m.l?.map(q => q.map(v => v / 10)), p = (m.p || m.l[0]).map(v => v === null ? null : v / 10), i = floor(p[0] / size), j = floor(p[1] / size), alone = Boolean(PLAIN[m.k]) || m.k === 'chimney' && p[3] > 15;
    p[2] ??= terrain.height(p[0], p[1]);
    const key = alone ? groups.size : `${i}_${j}`;
    if (!groups.has(key)) groups.set(key, {i, j, alone, list: [], origin: [p[0], p[2], -p[1]], parts: null});
    const item = {k: m.k, p, l, turn: (m.t || 0) / 1000};
    groups.get(key).list.push(item);
    if (m.k === 'pier') piers.push(Object.assign(item, {high: m.h / 10, rail: m.rail, wood: m.new ? PINE : WOOD, roof: m.r, y: -Infinity, box: [0, 1].flatMap(c => [min(...l.map(q => q[c])), max(...l.map(q => q[c]))])}));
    if (m.k === 'weir') item.weir = readWeirs([m])[0];
    if (NARROW[m.k]) post(p[0], p[1], NARROW[m.k] * (m.k === 'pylon' && p[3] > 18 ? 6 : 1));
    if (m.k === 'turbine') turning.push({spot: [p[0], p[2] + p[3] + 1.4, -p[1]], radius: p[3] * .53, turn: m.t / 1000});
    if (m.k === 'turbine' || p[3] > 50) lights.push([p[0], p[2] + p[3] + 4, -p[1]]);
  }
  const blades = rotors(turning, uniforms);
  scene.add(blades.mesh, lamps(lights, uniforms, pixel));

  function add(s, shift) {
    const mesh = new T.Mesh(s.done(), solidMaterial(uniforms, shift));
    mesh.material.side = T.DoubleSide;          // roofs are seen from below too
    mesh.frustumCulled = mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  }
  // A pier runs level over the water: planks across its longest side, piles along the edge, over some a roof on posts.
  function pier(s, item, o) {
    const {l, high, wood, roof, rail} = item, wet = max(...l.map(q => terrain.level(...q))), y = item.y = (wet > 0 ? wet : max(...l.map(q => terrain.height(...q))) - high) + high;
    const at = ([x, n], up) => [x - o[0], y + up - o[1], -n - o[2]], sides = l.slice(1).map((b, i) => [l[i], b, hypot(b[0] - l[i][0], b[1] - l[i][1])]).filter(q => q[2] > .05);
    const [a, b, length] = sides.reduce((p, q) => q[2] > p[2] ? q : p), ux = (b[0] - a[0]) / length, un = (b[1] - a[1]) / length;
    // u along that side, v across. Between two cuts the deck is a row of four-cornered pieces.
    const turned = l.map(([x, n]) => [(x - a[0]) * ux + (n - a[1]) * un, (x - a[0]) * un - (n - a[1]) * ux]), us = turned.map(q => q[0]), cuts = [...us], back = (u, v) => at([a[0] + u * ux + v * un, a[1] + u * un - v * ux], 0);
    for (let k = Math.ceil(min(...us) / PLANK); k * PLANK < max(...us); k++) cuts.push(k * PLANK);
    cuts.sort((p, q) => p - q);
    for (let i = 1; i < cuts.length; i++) {
      const [c, d] = [cuts[i - 1], cuts[i]], tone = wood.map(v => v * (.86 + .28 * Math.abs(sin(floor((c + d) / 2 / PLANK) * 12.9898) * 43758.5 % 1)));
      if (d - c < .002) continue;
      const rows = [];
      for (let k = 1; k < turned.length; k++) {
        const [p, q] = [turned[k - 1], turned[k]], v = u => p[1] + (q[1] - p[1]) * (u - p[0]) / (q[0] - p[0]);
        if (min(p[0], q[0]) <= c + .001 && max(p[0], q[0]) >= d - .001) rows.push([v(c), v(d)]);
      }
      rows.sort((p, q) => p[0] + p[1] - q[0] - q[1]);
      for (let k = 1; k < rows.length; k += 2) s.quad(back(c, rows[k - 1][0]), back(c, rows[k][0]), back(d, rows[k][1]), back(d, rows[k - 1][1]), tone);
    }
    for (const [p, q, wide] of sides) {
      s.quad(at(p, -.22), at(q, -.22), at(q, 0), at(p, 0), wood.map(v => v * .8));
      const n = max(1, round(wide / 2.5));
      for (let k = 0; k < n; k++) {
        const t = (k + .5) / n, w = .15 / wide, z = [p[0] + (q[0] - p[0]) * t - (q[1] - p[1]) * w, p[1] + (q[1] - p[1]) * t + (q[0] - p[0]) * w];
        s.beam(at(z, min(-1, terrain.height(...z) - y - .5)), at(z, -.02), .16, .16, WOOD);
      }
    }
    for (const [p, q, wide] of rail ? sides.filter(q => q[2] > length / 2) : []) {
      const n = round(wide / 1.7), between = k => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n];
      for (let k = 0; k <= n; k++) s.beam(at(between(k), 0), at(between(k), 1.05), .05, .05, STEEL);
      for (const y of [.55, 1.05]) s.beam(at(p, y), at(q, y), .05, .05, STEEL);
    }
    if (!roof) return;
    const c = cos(roof[3] / 1000), z = sin(roof[3] / 1000), half = roof[2] / 20, put = (x, up, w) => at([roof[0] / 10 + x * c + w * z, roof[1] / 10 + x * z - w * c], up);
    for (const [x, w] of SQUARE) s.beam(put(x * half * .85, 0, w * half * .85), put(x * half * .85, 2.5, w * half * .85), .16, .16, WOOD);
    pyramid(s, put, 2.4, half, half * .55, SLATE);
  }
  function build(group) {
    const near = new Solid(), far = new Solid(), o = group.origin, shift = {value: new T.Vector3()};
    for (const item of group.list) {
      const {k, p, turn} = item;
      if (k === 'pier') { pier(near, item, o); continue; }
      if (k === 'weir') { buildWeir(near, item.weir, ([x, n], y) => [x - o[0], y - o[1], -n - o[2]], ...levels(item.weir, terrain)); continue; }
      const c = cos(turn), s = sin(turn), y = group.alone ? p[2] : terrain.height(p[0], p[1]), at = (x, up, z) => [p[0] - o[0] + x * c + z * s, y - o[1] + up, -p[1] - o[2] + z * c - x * s];
      SHAPE[k](near, at, p[3]);
      PLAIN[k]?.(far, at, p[3]);
    }
    const {k, p} = group.list[0];
    group.parts = {shift, near: add(near, shift), far: far.empty ? null : add(far, shift), change: group.alone && PLAIN[k] ? 250 + p[3] * 9 : 0};
  }
  // Three wires from pole to pole, hanging a little.
  function string(q) {
    const o = [q.list[0][0][0], terrain.height(...q.list[0][0]), -q.list[0][0][1]], lines = [], shift = {value: new T.Vector3()};
    for (const [a, b, h] of q.list) {
      const l = hypot(b[0] - a[0], b[1] - a[1]), sag = h > 18 ? l * .025 : l * .012 + .1, at = h > 18 ? ARMS.flatMap(([y, w]) => [[-w * h, y * h - 1.2], [w * h, y * h - 1.2]]) : [[-.9, h], [0, h], [.9, h]], n = max(4, round(l / 14));
      const ya = terrain.height(a[0], a[1]), yb = terrain.height(b[0], b[1]);
      for (const [x, y] of at) lines.push(Array.from({length: n + 1}, (_, i) => { const t = i / n, turn = a[2] + (b[2] - a[2]) * (Math.abs(b[2] - a[2]) > 3 ? 0 : t); return [a[0] + (b[0] - a[0]) * t + cos(turn) * x - o[0], ya + (yb - ya) * t + y - 4 * sag * t * (1 - t) - o[1], -(a[1] + (b[1] - a[1]) * t - sin(turn) * x) - o[2]]; }));
    }
    const mesh = new T.Mesh(ropeGeometry(lines), ropeMaterial(uniforms, shift, pixel, .016, [.1, .1, .105], .0));
    mesh.frustumCulled = mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 3;
    scene.add(mesh);
    q.parts = {mesh, shift, o};
  }

  let round_ = 0;
  return {
    update(dt, height, fov, eye, wind) {
      pixel.value = 2 * tan(fov * PI / 360) / height;
      // Ten turns a minute in a fair wind.
      blades.turn(round_ += dt * min(1.35, .55 + wind * .4));
      let one = true;
      for (const g of groups.values()) {
        const [x, y, z] = g.origin, away = hypot(x - eye.x, y - eye.y, z - eye.z), reach = g.alone ? FAR : SMALL + size;
        // Small things follow the ground, so they wait for its fine shape.
        if (!g.parts && one && away < reach && (g.alone || terrain.fine(g.i, g.j))) { build(g); one = false; }
        if (!g.parts) continue;
        const {near, far, shift, change} = g.parts, close = !far || away < change;
        near.visible = away < reach && close;
        if (far) far.visible = away < reach && !close;
        shift.value.set(x - eye.x, y - eye.y, z - eye.z);
      }
      for (const q of spans.values()) {
        const away = hypot((q.i + .5) * size - eye.x, (q.j + .5) * size + eye.z);
        if (!q.parts && one && away < SMALL && terrain.fine(q.i, q.j)) { string(q); one = false; }
        if (!q.parts) continue;
        const {mesh, shift, o} = q.parts;
        mesh.visible = away < SMALL + size;
        shift.value.set(o[0] - eye.x, o[1] - eye.y, o[2] - eye.z);
      }
    },
    // Height of the pier at (x, n), -Infinity where there is none.
    deck(x, n) {
      for (const {l, y, box: [x0, x1, n0, n1]} of piers) {
        if (x < x0 || x > x1 || n < n0 || n > n1) continue;
        let on = false;
        for (let i = 1; i < l.length; i++) { const [ax, an] = l[i - 1], [bx, bn] = l[i]; if (an > n !== bn > n && x < ax + (bx - ax) * (n - an) / (bn - an)) on = !on; }
        if (on) return y;
      }
      return -Infinity;
    },
    // Move a point out of whatever stands there.
    push(p, gap) {
      for (const [x, n, r] of posts.get(`${floor(p.x / KEY)}_${floor(p.n / KEY)}`) || []) {
        const dx = p.x - x, dn = p.n - n, d = hypot(dx, dn) || .01;
        if (d < r + gap) { p.x = x + dx / d * (r + gap); p.n = n + dn / d * (r + gap); }
      }
      return p;
    }
  };
}
