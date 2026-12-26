// The land beyond the area that was measured from the air: a coarse model with nothing on it but its colours.
import * as T from 'three';
import {bytes} from './geo.js';
import {look} from './crops.js';
import {LIGHT, AIR, PROJECT} from './shading.js';

// 0 fields, 1 forest, 2 grass, 3 town, 4 water, 5 marsh (see pipeline/horizon.py).
const LAND = ['arable', 'mixed', 'meadow', 'garden', null, 'marsh'], CROPS = ['wheat', 'rape', 'spring', 'maize', 'wheat', 'meadow'], WATER = [.05, .085, .1];

export async function createHorizon(scene, terrain, uniforms, base = 'data/') {
  const {step, x: x0, n: n0, count: w} = terrain.meta.horizon, h = w, buffer = await bytes(base + 'horizon.gz'), high = new Uint16Array(buffer, 0, w * h), kind = new Uint8Array(buffer, w * h * 2, w * h);
  const position = new Float32Array(w * h * 3), index = [], ground = new Uint8Array(w * h * 4), {width, depth} = terrain;
  // Under the main grid and its last cells there is a hole.
  const inside = (i, j, gap) => { const x = x0 + i * step, n = n0 + j * step; return x > gap && x < width - gap && n > gap && n < depth - gap; };
  for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) {
    // The curve of the Earth hides what is far.
    const x = x0 + i * step, n = n0 + j * step, away = Math.hypot(x - width / 2, n - depth / 2);
    position.set([x, high[k] / 10 - 100 - (inside(i, j, 0) ? 14 : 0) - Math.max(0, away - 12000) ** 2 / 15e6, -n], k * 3);
    if (i && j && !(inside(i, j, step * 1.5) && inside(i - 1, j - 1, step * 1.5))) index.push(k - w - 1, k - w, k, k - w - 1, k, k - 1);
  }
  const map = new T.DataTexture(ground, w, h);
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.generateMipmaps = true;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new T.Mesh(g, new T.ShaderMaterial({uniforms: {...uniforms, map: {value: map}, frame: {value: new T.Vector4(x0, n0, step * w, step * h)}},
    vertexShader: `${PROJECT} uniform vec4 frame; varying vec3 vWorld, vNormal; varying vec2 vUv;
      void main(){ vWorld = position; vNormal = normal; vUv = (vec2(position.x, -position.z) - frame.xy) / frame.zw + .5 / ${w}.; gl_Position = project(position); }`,
    fragmentShader: `${LIGHT} ${AIR} uniform sampler2D map; varying vec3 vRel, vWorld, vNormal; varying vec2 vUv;
      void main(){
        vec4 c = texture2D(map, vUv), a = texture2D(grain, vWorld.xz / 2300.), b = texture2D(grain, vWorld.xz / 610.);
        vec3 n = normalize(vNormal), base = c.rgb * (.55 + .4 * a.r + .5 * b.g);
        float snow = smoothstep(snowLine - 120., snowLine + 160., vWorld.y + (b.r - .5) * 260.);
        base = mix(base, vec3(.55, .59, .66), snow * (1. - .5 * c.a));
        vec3 color = base * (sunColor * max(dot(n, sunDir), 0.) + ambient() * (.6 + .4 * n.y));
        gl_FragColor = vec4(air(color, vWorld), 1.);
        #include <colorspace_fragment>
      }`}));
  mesh.frustumCulled = mesh.matrixAutoUpdate = false;
  scene.add(mesh);
  return {
    // Fields of 500 m with the crops of the area, each in the colour of the month.
    season(month) {
      for (let j = 0, k = 0; j < h; j++) for (let i = 0; i < w; i++, k++) {
        const name = kind[k] ? LAND[kind[k]] : CROPS[Math.abs(Math.imul(i >> 1, 73856093) ^ Math.imul(j >> 1, 19349663)) % CROPS.length], c = name ? look(name, month).colour : WATER;
        ground.set([...c.map(v => v * 255), kind[k] === 1 ? 255 : 0], k * 4);
      }
      map.needsUpdate = true;
    }
  };
}
