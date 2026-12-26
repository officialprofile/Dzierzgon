// Paving stones and the ruts of a track follow the road: the shader gets the nearest pieces of all of them.
// The broken line in the middle of the wider roads is a layer of its own, seen from far away.
import * as T from 'three';
import {segmentDistance} from './geo.js';
import {createPatches, material} from './patches.js';

const MOST = 24, REACH = 45, CELL = 32, STEP = 4;

// q: x and z relative to the camera; d: metres from the camera.
export const PAVING = `
  uniform vec4 paving[${MOST}]; uniform vec3 pavingMore[${MOST}]; uniform vec2 pavingFrom; uniform int pavingCount;
  // Metres along the nearest road (kind 0) or track of bare earth (kind 1) and to its side; z: 0 when there is none.
  vec3 along(vec2 q, float kind){
    q += pavingFrom;
    float best = 1e9; vec2 at = vec2(0.);
    for (int i = 0; i < pavingCount; i++) {
      if (pavingMore[i].z != kind) continue;
      vec2 a = paving[i].xy, s = paving[i].zw - a, v = q - a; float l = length(s); s /= l;
      float along = dot(v, s), gap = length(v - s * clamp(along, 0., l)) - pavingMore[i].y;
      if (gap < best) { best = gap; at = vec2(along + pavingMore[i].x, v.x * s.y - v.y * s.x); }
    }
    return vec3(at, step(best, 1e8));
  }
  // How much of a gap between two stones there is.
  float joint(vec2 q, float d){
    vec3 a = along(q, 0.); vec2 at = a.xy * vec2(4.5, 2.2); at.y += .5 * mod(floor(at.x), 2.);
    at = abs(fract(at) - .5);
    return smoothstep(.4, .48, max(at.x, at.y)) * exp(-d / 14.) * a.z;
  }
  `;

// streets, tracks: [{p: points, w: [width, width]}], squares: [[outline, holes...]].
export function createPaving(uniforms, streets, squares, tracks) {
  const buckets = new Map();
  const add = (a, b, run, half, kind) => {
    const piece = {a, b, run, half, kind};
    for (let j = Math.floor((Math.min(a[1], b[1]) - REACH) / CELL); j <= (Math.max(a[1], b[1]) + REACH) / CELL; j++) {
      for (let i = Math.floor((Math.min(a[0], b[0]) - REACH) / CELL); i <= (Math.max(a[0], b[0]) + REACH) / CELL; i++) {
        const key = `${i}_${j}`;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(piece);
      }
    }
  };
  const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (const [kind, list] of [streets, tracks].entries()) for (const {p, w} of list) {
    for (let i = 1, run = 0; i < p.length; i++) {
      const l = length(p[i - 1], p[i]);
      if (l > .05) add(p[i - 1], p[i], run, w[0] / 2, kind);
      run += l;
    }
  }
  // Squares are paved along their longest side.
  for (const [p] of squares) {
    let k = 1;
    for (let i = 2; i < p.length; i++) if (length(p[i - 1], p[i]) > length(p[k - 1], p[k])) k = i;
    add(p[k - 1], p[k], 0, 0, 0);
  }
  const lines = Array.from({length: MOST}, () => new T.Vector4()), more = Array.from({length: MOST}, () => new T.Vector3()), from = new T.Vector2(), count = {value: 0};
  Object.assign(uniforms, {paving: {value: lines}, pavingMore: {value: more}, pavingFrom: {value: from}, pavingCount: count});
  let x0 = 1e9, n0 = 1e9;
  return function update(eye) {
    const x = eye.x, n = -eye.z;
    if (Math.hypot(x - x0, n - n0) > STEP) {
      x0 = x;
      n0 = n;
      const near = (buckets.get(`${Math.floor(x / CELL)}_${Math.floor(n / CELL)}`) || [])
        .map(s => [s, segmentDistance(x, n, ...s.a, ...s.b)]).filter(([, d]) => d < REACH).sort((a, b) => a[1] - b[1]).slice(0, MOST);
      near.forEach(([{a, b, run, half, kind}], i) => { lines[i].set(a[0] - x0, n0 - a[1], b[0] - x0, n0 - b[1]); more[i].set(run, half, kind); });
      count.value = near.length;
    }
    from.set(x - x0, n0 - n);
  };
}

// ---- the line in the middle ----
const WIDE = 5.4, DASH = 2, BEAT = 6, THIN = .14, PATCH = 320, SEEN = 900;       // metres

const vertex = `
  // slot: the middle of a dash; look: its direction and its slope.
  uniform vec4 sight; varying vec3 vWorld, vUp; varying float vInk;
  void main(){
    vec3 ahead = turned(normalize(vec3(0., look.y, -1.))), across = turned(vec3(1., 0., 0.)), view = normalize(slot.xyz - cameraPosition);
    float d = distance(slot.xyz, cameraPosition), pixel = d * 2. * sight.y / sight.w;
    // Never thinner than a pixel and a bit, but paler: a line that is too thin for the screen would flicker.
    vec2 least = .65 * pixel / sqrt(max(1. - vec2(pow(dot(across, view), 2.), pow(dot(ahead, view), 2.)), .0004));
    vec2 real = vec2(${THIN / 2}, ${(DASH / 2).toFixed(1)}), half_ = max(real, min(least, vec2(1.5, 3.)));
    vInk = presence() * sqrt(real.x / half_.x) * real.y / half_.y;
    vUp = cross(across, ahead);
    // Higher above the coarser ground further away.
    vWorld = slot.xyz + across * position.x * half_.x + ahead * -position.z * half_.y + vec3(0., .025 + max(d - 60., 0.) * .0007, 0.);
    gl_Position = project(vWorld);
  }`;

const fragment = `
  varying vec3 vWorld, vUp; varying float vInk;
  void main(){
    vec3 n = normalize(vUp);
    float lit = sunlit(vWorld) * uncovered(vRel) * overhung(vWorld), snow = smoothstep(snowLine - 120., snowLine + 160., vWorld.y);
    vec3 color = vec3(.48) * (sunColor * max(dot(n, sunDir), 0.) * lit + ambient());
    gl_FragColor = vec4(air(color, vWorld), vInk * (1. - .6 * snow) * (.7 + .3 * texture2D(grain, vWorld.xz / 2.3).r));
    #include <colorspace_fragment>
  }`;

// roads: [{p: points, w: [width, width]}]
export function createMarkings(scene, terrain, uniforms, roads) {
  const lists = new Map();
  for (const {p, w} of roads) if (w[0] >= WIDE) {
    const runs = [0];
    for (let i = 1; i < p.length; i++) runs.push(runs[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    let i = 1;
    const at = run => { while (i < p.length - 1 && runs[i] < run) i++; const t = (run - runs[i - 1]) / (runs[i] - runs[i - 1] || 1); return [0, 1].map(a => p[i - 1][a] + (p[i][a] - p[i - 1][a]) * t); };
    // None where a road ends: that is a crossing.
    for (let run = BEAT / 2 + 1; run + DASH < runs.at(-1) - BEAT / 2; run += BEAT) {
      const a = at(run), b = at(run + DASH), key = `${Math.floor((a[0] + b[0]) / 2 / PATCH)}_${Math.floor((a[1] + b[1]) / 2 / PATCH)}`;
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key).push([a, b]);
    }
  }
  const shown = {value: 1}, quad = new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), paint = material({...uniforms, reach: shown}, {range: [0, 0, SEEN * .8, SEEN], soft: 250, vertex, fragment});
  Object.assign(paint, {transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8});
  const layer = createPatches(scene, terrain, {size: PATCH, levels: [{geometry: quad, material: paint, from: 0, to: SEEN}],
    fill(i, j) {
      const list = lists.get(`${i}_${j}`) || [], slot = new Float32Array(list.length * 4), look = new Float32Array(list.length * 4);
      list.forEach(([a, b], k) => {
        const [y, z] = [a, b].map(q => terrain.height(...q)), l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        slot.set([(a[0] + b[0]) / 2, (y + z) / 2, -(a[1] + b[1]) / 2, 1], k * 4);
        look.set([Math.atan2(a[0] - b[0], b[1] - a[1]), (z - y) / l, 0, (k * .618034) % 1], k * 4);
      });
      return {slot, look, count: list.length};
    }});
  return (points, eye, reach, budget) => { shown.value = reach; layer(points, eye, reach, performance.now() + budget); };
}
