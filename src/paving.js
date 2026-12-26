// Paving stones, the line in the middle and the ruts of a track follow the road: the shader gets the nearest pieces of all of them.
import * as T from 'three';
import {segmentDistance} from './geo.js';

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
  // Half the width of the nearest road.
  float pavingHalf(vec2 q){
    q += pavingFrom; float best = 1e9, half_ = 0.;
    for (int i = 0; i < pavingCount; i++) {
      if (pavingMore[i].z != 0.) continue;
      vec2 a = paving[i].xy, s = paving[i].zw - a, v = q - a; float l = length(s); s /= l;
      float gap = length(v - s * clamp(dot(v, s), 0., l)) - pavingMore[i].y;
      if (gap < best) { best = gap; half_ = pavingMore[i].y; }
    }
    return half_;
  }
  // How much of a gap between two stones there is.
  float joint(vec2 q, float d){
    vec3 a = along(q, 0.); vec2 at = a.xy * vec2(4.5, 2.2); at.y += .5 * mod(floor(at.x), 2.);
    at = abs(fract(at) - .5);
    return smoothstep(.4, .48, max(at.x, at.y)) * exp(-d / 14.) * a.z;
  }
  `;

// streets, tracks: [{p: points, w: [width, width]}], squares: outlines.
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
  for (const p of squares) {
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
