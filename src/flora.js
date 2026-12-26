// Trees, crops, grass and flowers.
import * as T from 'three';
import {createPatches, material, random} from './patches.js';
import {SWARD} from './shading.js';
import {createFlowers, FLOWERS} from './flowers.js';
import {createGrowth, PLANTS} from './growth.js';
import {createNursery} from './nursery.js';
import {look} from './crops.js';
import {MONTHS} from './season.js';
import {SPECIES, TREES} from './trees.js';
import {TWIGS, CUT, crossed, crown, spruce, shrub, tussock} from './leaves.js';

// How the crown sits on the trunk. base: where it begins, as a share of the height: x - y * radius / height, at least z, at most w
// (narrow crowns belong to trees in a dense wood, which are bare below). round: a and b in t^a (1 - t)^b, the outline from there up.
const SHAPES = {pine: {base: [.86, 1.7, .28, .74], round: [.42, .5]}, spruce: {base: [.5, 2.6, .05, .42], round: [.1, .92]}, leafy: {base: [.66, 1.7, .1, .56], round: [.42, .46]}, bush: {base: [0, 0, 0, 0], round: [.2, .5]}};

// The far trees: an egg or a cone whose outline the shader takes from the species. position: (x, share of the crown, z).
function lathe(rings, sides) {
  const p = [], ring = t => i => { const a = (i + t * 1.7) / sides * Math.PI * 2; return [Math.sin(a), t, Math.cos(a)]; };
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < sides; i++) {
    const [a, b] = [ring(rings[r]), ring(rings[r + 1])], q = [a(i), a(i + 1), b(i), b(i + 1)];
    p.push(...q[0], ...q[1], ...q[2]);
    if (rings[r + 1] < 1) p.push(...q[2], ...q[1], ...q[3]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  return g;
}

// ---- trees; look: turn, radius of the crown / height, species, seed ----
const TREE = `
  uniform vec4 form[${SPECIES.length}]; uniform vec2 round_[${SPECIES.length}]; uniform vec3 leafColour[${SPECIES.length}], barkColour[${SPECIES.length}]; uniform float keeps[${SPECIES.length}], wind;
  varying vec3 vWorld, vNormal, vColour, vBark; varying float vUp, vSeed, vLit, vBare;
  float dress(){
    int s = int(look.z + .5);
    vColour = leafColour[s] * (.78 + .44 * fract(look.w * 23.7)); vBark = barkColour[s]; vBare = 1. - max(keeps[s], leaves);
    vSeed = look.w; vLit = sunlit(slot.xyz);
    return clamp(form[s].x - form[s].y * look.y, form[s].z, form[s].w);
  }
  void swing(float up){ vWorld.xz += up * up * slot.w * .01 * wind * vec2(sin(time * 1.4 + slot.x * .07) + .5 * wind, cos(time * 1.1 + slot.z * .06) * .6); }`;
const nearVertex = `${TREE}
  attribute float leaf; varying float vLeaf; varying vec2 vUv;
  #ifdef CROWN
    attribute vec3 corner;
  #endif
  void main(){
    float size = slot.w * presence(), base = dress(), thick = .008 + .035 * look.y; vec3 p = position;
    #ifdef CROWN
      if (leaf < .25) p = vec3(position.xz * corner.x * thick, position.y * mix(base, 1., .9)).xzy;
      else {
        p = vec3(position.x * look.y, mix(base, 1., position.y), position.z * look.y);
        p += corner * (leaf < .9 ? thick * .45 : clamp(.5 + .62 * look.y * slot.w, .6, 3.4) / slot.w);
      }
    #elif defined(BUSH)
      p.xz *= look.y * 1.1;
    #else
      if (leaf > .2) { p.xz *= look.y / .165; p.y = mix(base, 1., (position.y - .07) / .93); }
    #endif
    vWorld = slot.xyz + turned(p) * size;
    swing(p.y);
    vUv = uv; if (leaf > .9) vWorld.y += uv.y * .05 * wind * sin(time * 2.6 + position.x * 40. + slot.x);
    vNormal = turned(normal); vUp = leaf < .25 ? p.y * .3 : clamp((p.y - base) / (1. - base), 0., 1.); vLeaf = leaf;
    gl_Position = project(vWorld);
  }`;
const SNOWY = 'vec3(.55, .59, .66)';
const nearFragment = `
  ${CUT}
  varying vec3 vWorld, vNormal, vColour, vBark; varying float vUp, vSeed, vLit, vBare, vLeaf;
  void main(){
    open_();
    vec3 n = normalize(vNormal), base; float alpha = 1., open = smoothstep(-.15, .8, vUp), tip = 0.;
    if (vLeaf > .9) {
      vec4 c = cut();
      // Buds open one after another in April.
      if (c.g < .5 && c.b < vBare - .02 && vBare < .95) discard;
      alpha = c.a; tip = smoothstep(.1, 1., vUv.y);
      base = mix(vColour * (.35 + 1.25 * c.r) * (.8 + .4 * c.b) * mix(.62, 1.3, tip), vBark * (.5 + .8 * c.r), c.g);
      // Snow lies on the upper side of the branches.
      float snow = smoothstep(snowLine - 100., snowLine + 200., vWorld.y) * smoothstep(.25, .6, n.y + c.r * .35 - .2 * c.b);
      base = mix(base, ${SNOWY}, snow * mix(.9, .55, c.g));
    } else {
      vec4 g = texture2D(grain, vec2(atan(n.x, n.z) * .5 + vSeed, vWorld.y * .4));
      base = vBark * (.4 + 1.1 * g.g);
      #ifdef PINE
        base = mix(vec3(.09, .068, .052) * (.4 + 1.1 * g.g), base * 1.15, smoothstep(.08, .2, vUp));
      #endif
      #ifdef SPRUCE
        if (vLeaf > .2) base = vColour * (.12 + .4 * g.b);
      #endif
    }
    float sun = max(dot(n, sunDir) * .7 + .3, 0.), through = pow(max(dot(normalize(vRel), sunDir), 0.), 4.) * .5 * tip;
    vec3 color = base * (sunColor * (sun + through) * vLit * mix(.3, 1.1, open) + ambient() * (.34 + .6 * open) * (.7 + .3 * n.y));
    gl_FragColor = vec4(air(color, vWorld), alpha);
    #include <colorspace_fragment>
  }`;
const farVertex = `${TREE}
  void main(){
    float size = slot.w * presence(), base = dress(), t = position.y; vec2 k = round_[int(look.z + .5)];
    float peak = k.x / (k.x + k.y), wide = pow(max(t, .0001), k.x) * pow(max(1. - t, .0), k.y) / (pow(peak, k.x) * pow(1. - peak, k.y));
    vec3 p = vec3(position.x * wide * look.y, mix(base, 1., t), position.z * wide * look.y);
    p.xz *= .9 + .25 * fract(look.w * 57. + position.x * 1.7);
    vWorld = slot.xyz + turned(p) * size;
    swing(p.y);
    vNormal = turned(normalize(vec3(position.x, (t - peak) * 1.7 + .25, position.z))); vUp = t;
    gl_Position = project(vWorld);
  }`;
const farFragment = `
  varying vec3 vWorld, vNormal, vColour, vBark; varying float vUp, vSeed, vLit, vBare;
  void main(){
    open_();
    vec3 n = normalize(vNormal);
    vec2 q = vec2(atan(n.x, n.z) * .9 + vSeed * 3., vWorld.y * .13);
    vec4 g = texture2D(grain, q * .4), twigs = texture2D(grain, q * 1.7);
    // Bare crowns let the light through.
    if (vBare > .5 && twigs.r + (dither() - .5) * .5 > .56) discard;
    vec3 base = mix(vColour * (.5 + .7 * g.b) * (.5 + 1. * twigs.r), vBark * .75 * (.6 + .8 * twigs.b), vBare);
    float snow = smoothstep(snowLine - 100., snowLine + 200., vWorld.y) * smoothstep(.1, .7, n.y + (g.r - .5) * .4 + (twigs.r - .5) * .7);
    base = mix(base, ${SNOWY}, snow * mix(.85, .4, vBare));
    float open = smoothstep(-.15, .8, vUp);
    float sun = max(dot(n, sunDir) * .7 + .3, 0.) * vLit * mix(.3, 1.1, open);
    vec3 color = base * (sunColor * sun + ambient() * (.34 + .6 * open) * (.7 + .3 * n.y));
    gl_FragColor = vec4(air(color, vWorld), 1.);
    #include <colorspace_fragment>
  }`;

// ---- crops; look: turn, kind, width in metres, seed ----
const cropVertex = `${SWARD}
  uniform float wind; uniform vec3 stalk[KINDS], tip[KINDS], above[KINDS];
  varying vec3 vWorld, vStalk, vTip, vField; varying vec2 vUv; varying float vSeed, vLit, vOver;
  void main(){
    int k = int(look.y + .5); float snow = smoothstep(snowLine - 60., snowLine + 100., slot.y), size = slot.w * presence() * (1. - snow * step(slot.w, .5));
    // From high above only the edges of the cards are seen: there they take the colour of the ground in terrain.js,
    // and they are narrower, so that they do not cover the wheel tracks.
    vOver = smoothstep(3., 12., cameraPosition.y - slot.y); float broad = look.z * (1. - .7 * vOver);
    vec3 p = turned(position * vec3(broad, 1., broad)); p.y *= size;
    vWorld = slot.xyz + p;
    // Waves of wind run over the field.
    float wave = sin(time * 1.3 - slot.x * .11 + slot.z * .05 + 2. * texture2D(grain, slot.xz / 90. - time * .01).r);
    vWorld.xz += uv.y * uv.y * size * .11 * wind * vec2(wave + .5 * wind, wave * .4 + .3 * cos(time * 2.1 + slot.z * .7));
    vUv = uv; vSeed = look.w; vLit = sunlit(slot.xyz) * overhung(slot.xyz + vec3(0., 1., 0.)); vStalk = stalk[k]; vTip = tip[k];
    vec2 one = vec2(1., 0.);
    vField = above[k] * (.45 + .3 * loose(grain, slot.xz, one, one.yx, 610., 0.).r + .4 * loose(grain, slot.xz, one, one.yx, 47., .13).r + .4 * loose(grain, slot.xz, one, one.yx, 6.1, .29).b);
    gl_Position = project(vWorld);
  }`;
const cropFragment = `
  ${CUT}
  varying vec3 vWorld, vStalk, vTip, vField; varying float vSeed, vLit, vOver;
  void main(){
    lens();
    vec4 c = cut();
    vec3 base = mix(vStalk * mix(.55, 1.2, vUv.y), vTip, c.g) * (.35 + .85 * c.r) * (.85 + .3 * vSeed);
    float through = pow(max(dot(normalize(vRel), sunDir), 0.), 3.) * .5 * vUv.y;
    vec3 color = base * (sunColor * (max(sunDir.y, 0.) * .85 + .12 + through) * vLit * mix(.45, 1.05, vUv.y) * uncovered(vRel) + ambient() * mix(.5, .95, vUv.y));
    color = mix(color, vField * (sunColor * max(sunDir.y, 0.) * vLit * uncovered(vRel) + ambient()), vOver * .96);
    gl_FragColor = vec4(air(color, vWorld), c.a);
    #include <colorspace_fragment>
  }`;
// Colour of what blooms or bears ears at the top; the others take the colour of the field.
const TIPS = {rape: [.6, .47, .015], phacelia: [.2, .15, .42], sunflower: [.62, .38, .015], flax: [.2, .29, .56], bean: [.42, .42, .36], maize: [.33, .25, .13], reed: [.17, .11, .075]}, BLOOMING = ['rape', 'phacelia', 'sunflower', 'flax'];

const grassVertex = `${SWARD}
  uniform float wind; varying vec3 vWorld; varying vec2 vUv; varying float vSeed, vLit; varying vec4 vPatches; varying float vTone;
  void main(){
    float snow = smoothstep(snowLine - 60., snowLine + 100., slot.y), size = slot.w * presence() * (1. - snow);
    // Short grass is still a tuft as wide as a hand.
    vec3 p = turned(position * vec3(vec2(max(slot.w, .17) / max(slot.w, .01) * (1. + .5 * fract(look.w * 17.3))), 1.).xzy);
    p.y -= dot(p.xz, look.yz);
    vWorld = slot.xyz + p * size;
    vWorld.xz += uv.y * uv.y * size * .16 * wind * vec2(sin(time * 2.3 + slot.x * .35) + .4 * wind, cos(time * 1.9 + slot.z * .3));
    vUv = uv; vSeed = look.w; vLit = sunlit(slot.xyz) * overhung(slot.xyz);
    // The colour of the ground it grows on.
    vec2 one = vec2(1., 0.); vec4 wide = loose(grain, slot.xz, one, one.yx, 610., 0.), mid = loose(grain, slot.xz, one, one.yx, 47., .13);
    vTone = .5 + .5 * wide.r + .5 * mid.r; vPatches = sward(slot.xyz, normalize(vec3(look.y, 1., look.z)), one, one.yx, wide, mid);
    gl_Position = project(vWorld);
  }`;
const grassFragment = `
  ${CUT}
  varying vec3 vWorld; varying float vSeed, vLit, vTone; varying vec4 vPatches;
  void main(){
    lens();
    vec4 c = cut();
    vec3 base = meadow(grown(vec3(.094, .148, .046) * vTone, vPatches), vWorld.y);
    // Some blades are always dry.
    base = mix(base, vec3(.2, .17, .09), .6 * step(.93, c.b) + .4 * c.g);
    base *= (.3 + .8 * c.r) * mix(.55, 1.15, vUv.y);
    float through = pow(max(dot(normalize(vRel), sunDir), 0.), 3.) * .5 * vUv.y;
    vec3 color = base * (sunColor * (max(sunDir.y, 0.) * .95 + through) * vLit * uncovered(vRel) + ambient() * .85);
    gl_FragColor = vec4(air(color, vWorld), c.a);
    #include <colorspace_fragment>
  }`;

// trees: unpackTrees(); trail(x, n), stream(x, n): metres to the nearest path or road and to the nearest running water.
// roads: the packed indexes behind these distances, for the worker (data in paths.js).
export function createFlora(scene, terrain, uniforms, trees, {trail, stream}, roads) {
  const {kinds} = terrain.meta, {height} = terrain, now = {month: 6};
  const table = read => ({value: SPECIES.map(s => read(TREES[s], SHAPES[TREES[s].shape]))}), colour = c => new T.Vector3(...c);
  const shared = {...uniforms, reach: {value: 1}, form: table((t, s) => new T.Vector4(...s.base)), round_: table((t, s) => new T.Vector2(...s.round)),
    leafColour: table(t => colour(t.leaf)), barkColour: table(t => colour(t.bark)), keeps: table(t => t.keeps ? 1 : 0),
    stalk: {value: kinds.map(() => new T.Vector3())}, tip: {value: kinds.map(() => new T.Vector3())}, above: {value: kinds.map(() => new T.Vector3())}};
  // The same places are known here, where things stand in the way, and to the worker that plants.
  const growth = createGrowth(terrain, kinds, trees, {trail, stream}, now, FLOWERS), nursery = createNursery(terrain, trees, roads, now);
  const patches = (name, levels, margin) => createPatches(scene, terrain, {size: growth.patches[name].size, name, nursery, levels, margin});
  const twigs = Object.fromEntries(Object.entries(TWIGS).map(([name, make]) => [name, {leafMap: {value: make()}}]));

  // ---- trees ----
  const cards = (geometry, range, own, define) => [{geometry, from: range[0], to: range[3], material: material(shared, {range, own, cut: true, vertex: `${define}\n${nearVertex}`, fragment: `${define}\n${nearFragment}`, side: T.DoubleSide})}];
  const far = (geometry, range, soft) => ({geometry, from: range[0], to: range[3], material: material(shared, {range, soft, vertex: farVertex, fragment: farFragment, side: T.DoubleSide})});
  // One model is complete before the other begins to fade: a crown never becomes a ghost.
  const NEAR = [0, 0, 38, 44], MIDDLE = [32, 38, 170, 200], foliage = {leafMap: {value: twigs.broad.leafMap.value}};      // one object for all broad-leaved trees: season() changes the picture
  const shapes = {
    pine: [crown(76, 7, random), crown(34, 4, random), twigs.pine, '#define CROWN\n#define PINE'], spruce: [spruce(24, 7, 2, random), spruce(17, 7, 1, random), twigs.spruce, '#define SPRUCE'],
    leafy: [crown(110, 9, random), crown(44, 5, random), foliage, '#define CROWN'], bush: [shrub(46, .7, 0, random), shrub(20, .95, 0, random), foliage, '#define BUSH']
  };
  const layers = Object.entries(shapes).flatMap(([name, [fine, plain, picture, define]]) => [patches(name + 'Close', cards(fine, NEAR, picture, define), 34), patches(name + 'Middle', cards(plain, MIDDLE, picture, define), 34)]);
  layers.push(patches('forest', [far(lathe([0, .3, .66, .9, 1], 6), [140, 170, 720, 850], 0)], 34),
    patches('woods', [far(lathe([0, .45, .86, 1], 5), [600, 720, 1800, 2200], 0), far(lathe([.05, .6, 1], 4), [1800, 2200, 4800, 5600], 150)], 34));

  // ---- grass and crops ----
  const lawn = [['grass', 70, 170, 60], ['turf', 30, 75, 30]].map(([name, near, end, soft]) => patches(name, [{geometry: tussock(3, 1.7), from: 0, to: end,
    material: material(shared, {range: [0, 0, near, end], soft, own: twigs.grass, cut: true, vertex: grassVertex, fragment: grassFragment, side: T.DoubleSide})}], 2));
  const crops = Object.fromEntries(Object.keys(PLANTS).map(plant => [plant, [['Near', [0, 0, 18, 27], 0], ['Far', [18, 27, 80, 140], 45]].map(([tail, range, soft]) => patches(plant + tail, [{geometry: crossed(plant === 'stubble' ? .35 : 1), from: range[0], to: range[3],
    material: material(shared, {range, soft, own: twigs[plant], cut: true, vertex: cropVertex.replaceAll('KINDS', kinds.length), fragment: cropFragment, side: T.DoubleSide})}], 3))]));
  let growing = [];

  const flowers = createFlowers(scene, terrain, shared, growth, nursery);

  // visit(k, x, n) for the trees within r metres of (x, n).
  const around = (x, n, r, visit) => trees.within(x - r, n - r, x + r, n + r, k => visit(trees.x[k], trees.n[k], trees.h[k] / 5, trees.r[k] / 10, SPECIES[trees.species[k]]));
  return {
    flowers,
    // Leaves, crops and flowers of a month (1-12).
    season(month) {
      now.month = month;
      const {fresh, gold, leaves} = MONTHS[month - 1], mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
      SPECIES.forEach((s, k) => {
        const t = TREES[s], light = mix(t.leaf, t.leaf.map((v, i) => v * [1.45, 1.5, .85][i]), t.keeps ? fresh * .3 : fresh);
        shared.leafColour.value[k].set(...(t.keeps ? light : leaves ? mix(light, t.gold, gold) : [.1, .075, .055]));
      });
      foliage.leafMap.value = twigs[leaves ? 'broad' : 'bare'].leafMap.value;
      kinds.forEach((kind, k) => {
        const s = look(kind, month), tip = TIPS[s.plant] || s.colour.map(v => v * 1.12);
        shared.stalk.value[k].set(...(BLOOMING.includes(s.plant) ? [.06, .115, .03] : s.colour));
        shared.tip.value[k].set(...tip);
        shared.above.value[k].set(...s.colour);
      });
      const plants = new Set(kinds.map(kind => look(kind, month).plant));
      for (const l of lawn) l.clear();
      for (const [plant, pair] of Object.entries(crops)) for (const l of pair) l.clear();
      growing = [...lawn, ...Object.keys(crops).filter(p => plants.has(p) || p === 'reed').flatMap(p => crops[p])];
      flowers.season(month);
    },
    // reach < 1 shortens every distance on slow machines.
    update(points, eye, reach, budget, speed) {
      shared.reach.value = reach;
      nursery.tend(performance.now() + budget);
      let missing = 0;
      for (const layer of [...layers, ...growing]) if (layer(points, eye, reach, 0, speed)) missing++;
      missing += flowers.update(points, eye, reach, 0, speed);
      nursery.order();
      return missing;
    },
    solid: height,
    // The first tree on the way from the eye in direction d (scene coordinates): its kind in trees.js and its height.
    timber(eye, d, far) {
      for (let s = 1; s < far; s += .5) {
        const x = eye.x + d.x * s, y = eye.y + d.y * s, n = -(eye.z + d.z * s), h = height(x, n);
        if (y < h) return null;
        let kind = null;
        if (y < h + 48) around(x, n, 9, (tx, tn, tall, wide, species) => {
          const t = (y - h) / tall, {base: [a, b, lo, hi]} = SHAPES[TREES[species].shape], low = Math.max(lo, Math.min(hi, a - b * wide / tall));
          if (t < 1 && Math.hypot(x - tx, n - tn) < (t < low ? .1 + tall * .012 : wide)) kind = {species, tall};
        });
        if (kind) return kind;
      }
      return null;
    },
    // Top of a tree near (x, n), if there is one.
    treetop(x, n) {
      let best = null;
      around(x, n, 8, (tx, tn, tall) => { if (!best || tall > best.tall) best = {x: tx, n: tn, tall}; });
      return best && {x: best.x, n: best.n, y: height(best.x, best.n) - .15 + best.tall * .97};
    },
    // Move a point out of tree trunks.
    push(p, gap, trunks) {
      if (trunks) around(p.x, p.n, 2, (tx, tn, tall, wide, species) => {
        const dx = p.x - tx, dn = p.n - tn, d = Math.hypot(dx, dn), r = tall * .011 + wide * .03 + gap;
        if (species !== 'bush' && d < r && d > .001) { p.x = tx + dx / d * r; p.n = tn + dn / d * r; }
      });
      return p;
    }
  };
}
